"""Exact key lookup over intact two-column CSV rows in one workspace revision."""

import re
from collections import defaultdict
from dataclasses import dataclass

from .generation import protect


@dataclass(frozen=True)
class Row:
    chunk: int
    key: str
    field: str
    value: str


def identifiers(text):
    # Keep hyphenated identifiers intact, e.g. A-12 must not match A-123 or A.
    return re.findall(r"(?<![\w-])[\w]+(?:-[\w]+)*(?![\w-])", text.casefold())


def mentions(text, value):
    return bool(
        re.search(
            r"(?<![\w-])" + re.escape(value.casefold()) + r"(?![\w-])", text.casefold()
        )
    )


class Lookup:
    def __init__(self, docs, chunks):
        self.rows = defaultdict(list)
        self.sources = {d.name for d in docs if d.name.lower().endswith(".csv")}
        self.valid = bool(self.sources)
        by_location = {
            (c.source, c.location): c
            for c in chunks
            if c.source in self.sources and c.start == 0
        }
        for doc in docs:
            if doc.name not in self.sources:
                continue
            for location, raw in doc.sections:
                chunk = by_location.get((doc.name, location))
                text = " ".join(raw.split())
                fields = [cell.partition(": ") for cell in text.split(" | ")]
                if (
                    not chunk
                    or chunk.text != text
                    or len(text) > 850
                    or len(fields) != 2
                    or not all(k and sep and v for k, sep, v in fields)
                    or protect(text, True) != text
                ):
                    self.valid = False
                    continue
                key = fields[0][2]
                field, _, value = fields[1]
                if not re.fullmatch(r"[\w]+(?:[- ][\w]+)*", key) or len(value) > 160:
                    self.valid = False
                    continue
                self.rows[key.casefold()].append(Row(chunk.id, key, field, value))
        self.widths = {len(k.split()) for k in self.rows}

    def match(self, question):
        if not self.valid:
            return None, "Use intact two-column CSV rows with a key and a linked value."
        words = identifiers(question)
        keys = {
            key
            for width in self.widths
            for i in range(len(words) - width + 1)
            if (key := " ".join(words[i : i + width])) in self.rows
            and mentions(question, key)
        }
        if not keys:
            return None, "No exact CSV key in the question."
        if len(keys) != 1:
            return None, "Multiple CSV keys found. Ask about one key at a time."
        matches = self.rows[next(iter(keys))]
        if len(matches) != 1:
            return None, "The CSV key matches more than one row."
        return matches[0], ""
