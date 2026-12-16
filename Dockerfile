FROM node:24-slim AS frontend
WORKDIR /app
RUN npm install -g pnpm@10.11.0
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY src src
COPY public public
COPY index.html tsconfig.json vite.config.ts ./
RUN pnpm build

FROM python:3.13-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    poppler-utils tesseract-ocr tesseract-ocr-eng tesseract-ocr-ara \
    && apt-get clean
ENV OCR_LANG=eng+ara OMP_THREAD_LIMIT=1
COPY --from=ghcr.io/astral-sh/uv:0.9.18 /uv /usr/local/bin/uv
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
COPY backend/cross_encoder.py backend/step_limits.py backend/
RUN .venv/bin/python -m backend.cross_encoder
COPY backend backend
COPY --from=frontend /app/dist dist
USER 10001
EXPOSE 8000
CMD [".venv/bin/uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
