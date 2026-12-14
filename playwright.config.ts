import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://127.0.0.1:18791",
    channel: process.env.CHROME_CHANNEL || undefined,
  },
  webServer: {
    command:
      'RAG_DB=:memory: DATABASE_URL="" EMBED_MODEL=local-tfidf GROQ_API_KEY="" .venv/bin/uvicorn backend.main:app --port 18791',
    url: "http://127.0.0.1:18791/health",
    reuseExistingServer: false,
  },
});
