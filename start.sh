#!/bin/sh
# Isolate the standalone project, models and credentials from host-Ollama installs.
set -eu
cd "$(dirname "$0")"
umask 077
mkdir -p .local
envfile=.local/docker.env
if [ ! -e "$envfile" ]; then
    password=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
    [ "${#password}" = 64 ] || exit 1
    (set -C; printf 'POSTGRES_PASSWORD=%s\n' "$password" > "$envfile")
fi
grep -Eq '^POSTGRES_PASSWORD=[0-9a-f]{64}$' "$envfile" || {
    echo "Check the database password in $envfile before restarting." >&2
    exit 1
}
unset POSTGRES_PASSWORD GROQ_API_KEY
compose() {
    docker compose --env-file "$envfile" -p rag-explorer-local \
        -f compose.yaml -f compose.local.yaml "$@"
}
case "${1:-start}" in
    stop) compose down; exit ;;
    logs) compose logs --tail=100; exit ;;
    start) ;;
    *) echo "Usage: ./start.sh [start|stop|logs]" >&2; exit 2 ;;
esac
compose up -d --wait ollama
for model in all-minilm qwen2.5:1.5b; do
    if ! compose exec -T ollama ollama show "$model" >/dev/null 2>&1; then
        compose exec -T ollama ollama pull "$model"
    fi
done
compose up -d --build --wait
printf 'Open http://127.0.0.1:%s\n' "${RAG_PORT:-8792}"
