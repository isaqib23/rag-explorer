"""Single-service storage. Published revisions and their vectors commit together."""

import hashlib
import json
import os
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

import numpy as np
import psycopg
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException

from .index import Config, Index
from .ingest import Chunk, Document

passwords = PasswordHasher()
SESSION_SECONDS = 30 * 86400


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


class Storage:
    def __init__(self):
        url = os.getenv("DATABASE_URL")
        self.url = url
        self.pg = bool(url)
        self.lock = threading.RLock()
        if url:
            self.db = psycopg.connect(url, autocommit=True)
            self.db.execute("CREATE EXTENSION IF NOT EXISTS vector")
        else:
            path = os.getenv("RAG_DB", ".local/explorer.sqlite")
            Path(path).parent.mkdir(exist_ok=True, parents=True)
            self.db = sqlite3.connect(path, check_same_thread=False)
            self.db.execute("PRAGMA foreign_keys=ON")
        typ = "vector" if self.pg else "BLOB"
        blob = "BYTEA" if self.pg else "BLOB"
        with self.transaction():
            for ddl in [
                "users (id TEXT PRIMARY KEY, name TEXT UNIQUE, password TEXT)",
                "sessions (token TEXT PRIMARY KEY, owner TEXT REFERENCES users(id), expires BIGINT)",
                "spaces (id TEXT PRIMARY KEY, owner TEXT REFERENCES users(id), name TEXT, revision TEXT, config TEXT, elapsed REAL, created BIGINT, UNIQUE(owner,name))",
                f"documents (space TEXT REFERENCES spaces(id) ON DELETE CASCADE, pos INTEGER, metadata TEXT, pdf {blob}, PRIMARY KEY(space,pos))",
                f"vectors (space TEXT REFERENCES spaces(id) ON DELETE CASCADE, pos INTEGER, chunk TEXT, embedding {typ}, PRIMARY KEY(space,pos))",
                "chats (id TEXT PRIMARY KEY, space TEXT REFERENCES spaces(id) ON DELETE CASCADE, revision TEXT, source TEXT, title TEXT, updated BIGINT)",
                "turns (thread TEXT REFERENCES chats(id) ON DELETE CASCADE, created BIGINT, record TEXT, PRIMARY KEY(thread,created))",
                "experiments (space TEXT REFERENCES spaces(id) ON DELETE CASCADE, id TEXT PRIMARY KEY, created BIGINT, record TEXT)",
            ]:
                self.sql("CREATE TABLE IF NOT EXISTS " + ddl)
            self.sql("DELETE FROM sessions WHERE expires < ?", (int(time.time()),))

    @contextmanager
    def transaction(self):
        with self.lock:
            # Only replace connections at transaction boundaries. Never replay writes.
            if self.pg and self.db.closed:
                self.db = psycopg.connect(self.url, autocommit=True, connect_timeout=5)
            with self.db.transaction() if self.pg else self.db:
                yield

    def sql(self, statement, args=()):
        return self.db.execute(
            statement.replace("?", "%s") if self.pg else statement, args
        )

    def identify(self, token):
        with self.transaction():
            if token:
                row = self.sql(
                    "SELECT owner,name FROM sessions JOIN users ON owner=id WHERE token=? AND expires>?",
                    (digest(token), int(time.time())),
                ).fetchone()
                if row:
                    return (*row, None)
            owner = uuid4().hex
            self.sql("INSERT INTO users (id) VALUES (?)", (owner,))
            return owner, None, self.session(owner)

    def session(self, owner):
        token = secrets.token_urlsafe(32)
        self.sql(
            "INSERT INTO sessions VALUES (?,?,?)",
            (digest(token), owner, int(time.time()) + SESSION_SECONDS),
        )
        return token

    def account(self, owner, token, action, name, password):
        with self.transaction():
            if action == "register":
                if self.sql("SELECT id FROM users WHERE name=?", (name,)).fetchone():
                    raise ValueError("That username is already taken.")
                self.sql(
                    "UPDATE users SET name=?, password=? WHERE id=?",
                    (name, passwords.hash(password), owner),
                )
            elif action == "login":
                row = self.sql(
                    "SELECT id,password FROM users WHERE name=?", (name,)
                ).fetchone()
                if row is None:
                    raise ValueError("Incorrect username or password.")
                try:
                    passwords.verify(row[1], password)
                except VerifyMismatchError:
                    raise ValueError("Incorrect username or password.") from None
                owner = row[0]
            self.sql("DELETE FROM sessions WHERE token=?", (digest(token or ""),))
            return self.session(owner) if action != "logout" else None

    def spaces(self, owner):
        with self.transaction():
            return [
                dict(id=s, name=n)
                for s, n in self.sql(
                    "SELECT id,name FROM spaces WHERE owner=? ORDER BY created,id",
                    (owner,),
                ).fetchall()
            ]

    def save(self, space, owner, name, idx, previous=None):
        with self.transaction():
            if previous is None:
                if self.sql(
                    "SELECT id FROM spaces WHERE owner=? AND name=?", (owner, name)
                ).fetchone():
                    raise ValueError("A workspace with that name already exists.")
                self.sql(
                    "INSERT INTO spaces(id,owner,name,created) VALUES (?,?,?,?)",
                    (space, owner, name, time.time_ns()),
                )
            elif not self.sql(
                "SELECT id FROM spaces WHERE id=? AND owner=? AND revision=?",
                (space, owner, previous),
            ).fetchone():
                raise HTTPException(
                    409, "This workspace changed. Reload before making further changes."
                )
            self.sql(
                "UPDATE spaces SET revision=?,config=?,elapsed=? WHERE id=?",
                (idx.revision, idx.config.model_dump_json(), idx.elapsed, space),
            )
            self.sql("DELETE FROM documents WHERE space=?", (space,))
            self.sql("DELETE FROM vectors WHERE space=?", (space,))
            for i, d in enumerate(idx.docs):
                self.sql(
                    "INSERT INTO documents VALUES (?,?,?,?)",
                    (
                        space,
                        i,
                        json.dumps({k: v for k, v in vars(d).items() if k != "pdf"}),
                        d.pdf,
                    ),
                )
            statement = (
                "INSERT INTO vectors VALUES (%s,%s,%s,%s::vector)"
                if self.pg
                else "INSERT INTO vectors VALUES (?,?,?,?)"
            )
            with self.db.cursor() if self.pg else self.db_cursor() as cur:
                cur.executemany(
                    statement,
                    (
                        (
                            space,
                            c.id,
                            json.dumps(vars(c)),
                            str(vec.tolist())
                            if self.pg
                            else vec.astype("<f4").tobytes(),
                        )
                        for c, vec in zip(idx.chunks, idx.matrix, strict=True)
                    ),
                )

    @contextmanager
    def db_cursor(self):
        cur = self.db.cursor()
        try:
            yield cur
        finally:
            cur.close()

    def load(self, space, owner):
        with self.transaction():
            row = self.sql(
                "SELECT revision,config,elapsed FROM spaces WHERE id=? AND owner=?",
                (space, owner),
            ).fetchone()
            if not row:
                raise HTTPException(404, "Workspace not found.")
            docs = [
                Document(**json.loads(meta), pdf=pdf)
                for meta, pdf in self.sql(
                    "SELECT metadata,pdf FROM documents WHERE space=? ORDER BY pos",
                    (space,),
                ).fetchall()
            ]
            data = self.sql(
                "SELECT chunk,embedding FROM vectors WHERE space=? ORDER BY pos",
                (space,),
            ).fetchall()
        chunks = [Chunk(**json.loads(chunk)) for chunk, _ in data]
        matrix = np.array(
            [
                json.loads(raw) if self.pg else np.frombuffer(raw, dtype="<f4")
                for _, raw in data
            ],
            dtype=np.float32,
        )
        idx = Index(docs, Config.model_validate_json(row[1]), snapshot=(chunks, matrix))
        idx.revision, idx.elapsed = row[0], row[2]
        return idx

    def drop(self, space, owner):
        with self.transaction():
            if len(self.spaces(owner)) < 2:
                raise ValueError("Keep at least one workspace.")
            self.sql("DELETE FROM spaces WHERE id=? AND owner=?", (space, owner))

    def experiments(self, space, record=None):
        with self.transaction():
            if record:
                self.sql(
                    "INSERT INTO experiments VALUES (?,?,?,?)",
                    (space, uuid4().hex, time.time_ns(), json.dumps(record)),
                )
            return [
                dict(id=i, created=t // 1000000, **json.loads(r))
                for i, t, r in self.sql(
                    "SELECT id,created,record FROM experiments WHERE space=? ORDER BY created DESC LIMIT 50",
                    (space,),
                ).fetchall()
            ]

    def append_turn(self, space, revision, thread, reply):
        with self.transaction():
            if not self.sql(
                "SELECT 1 FROM spaces WHERE id=? AND revision=?", (space, revision)
            ).fetchone():
                raise HTTPException(
                    409, "Reload the workspace before saving this chat."
                )
            now = time.time_ns()
            if thread:
                if not self.sql(
                    "SELECT 1 FROM chats WHERE id=? AND space=? AND revision=? AND source=?",
                    (thread, space, revision, reply["request"]["source"]),
                ).fetchone():
                    raise HTTPException(
                        409, "This chat is no longer available. Start a new chat."
                    )
                self.sql("UPDATE chats SET updated=? WHERE id=?", (now, thread))
            else:
                thread = uuid4().hex
                self.sql(
                    "INSERT INTO chats VALUES (?,?,?,?,?,?)",
                    (
                        thread,
                        space,
                        revision,
                        reply["request"]["source"],
                        reply["request"]["question"][:100],
                        now,
                    ),
                )
            self.sql(
                "INSERT INTO turns VALUES (?,?,?)", (thread, now, json.dumps(reply))
            )
            return thread

    def chats(self, space):
        with self.transaction():
            return [
                dict(id=i, revision=r, source=s, title=t, updated=u // 1000000)
                for i, r, s, t, u in self.sql(
                    "SELECT id,revision,source,title,updated FROM chats WHERE space=? ORDER BY updated DESC",
                    (space,),
                ).fetchall()
            ]

    def turns(self, space, thread):
        with self.transaction():
            rows = self.sql(
                "SELECT record FROM turns JOIN chats ON chats.id=turns.thread WHERE chats.space=? AND chats.id=? ORDER BY turns.created",
                (space, thread),
            ).fetchall()
            if not rows:
                raise HTTPException(404, "Chat not found.")
            return [json.loads(r[0]) for r in rows]

    def forget_chat(self, space, thread):
        with self.transaction():
            self.sql("DELETE FROM chats WHERE id=? AND space=?", (thread, space))
