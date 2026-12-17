# Local use and responsible disclosure

Run RAG Explorer on a trusted machine. Keep its HTTP endpoint on loopback. The standalone Docker launcher creates a separate database password in `.local/docker.env`. Keep it with the database volume. The app stores uploaded content locally, including original PDFs. Its masking controls do not anonymize stored files or exported traces.

Use synthetic data when sharing a bug. Remove document text, filenames, session cookies, access tokens and identifying details from screenshots, logs and trace exports. Use the repository's private vulnerability reporting option if enabled, or contact the maintainer privately. Avoid posting sensitive examples in public issues.

## Pre-release history check

On 17 December 2026 the baseline at `18fc524` contained 34 commits, 236 distinct file blobs and seven PNG versions. The checkout was complete and matched the only advertised remote branch. The review covered local Git objects including commit metadata, historical paths and deleted versions, plus a visual inspection of the seven images. It checked for credentials, personal contact details, private file references and machine paths.

Gitleaks v8.24.3 reported a single candidate. It matched the SHA-256 of the pinned public tokenizer in `backend/cross_encoder.py`. The local tokenizer file produced the same checksum. Only that original Git finding is excluded by fingerprint. The Git username and GitHub no-reply identity remain in history. The contact addresses in tests use example domains. No live secrets or private user documents were identified. A review can miss data, particularly inside binary files. It cannot cover other clones, unadvertised remote objects or third-party logs.

Repeat the check from a full checkout with Gitleaks installed. Review new binary files and any findings manually.

```sh
git fetch --all --tags
git rev-parse --is-shallow-repository
git fsck --full
gitleaks git --redact --log-opts="--all" .
git log --all --name-only --format= | sort -u
```

If a credential is exposed, revoke or rotate it before coordinating removal with the repository owner. A later deletion leaves prior commits readable.
