# Contributing to RAG Explorer

A small reproducible failure is a useful contribution. Examples include a missing passage, two correctly cited facts that belong to different subjects, and a correct answer that the verifier rejected.

## Report a problem

1. Try it in a fresh guest workspace using a synthetic example. Share the minimum text and question needed to reproduce the problem.
2. Include the model tags, retrieval method, chunk size, overlap, hits per search and search limit. Say what you expected and which step first differed.
3. Review the trace before sharing it. Keep private files, cookies, API keys, model weights and raw browser state out of issues and commits. See [security and privacy](SECURITY.md).

## Make a change

Use a short branch off `main`. Follow the [developer setup](docs/guide.md#development) to install Python and frontend dependencies. Run these checks from the repository root with Google Chrome installed.

```sh
uv run ruff check backend tests scripts
uv run pytest -q
pnpm build
CHROME_CHANNEL=chrome pnpm test:e2e
```

For changes to live model calls, also run `CHROME_CHANNEL=chrome TEST_OLLAMA=1 pnpm test:e2e` with the local models installed. For UI changes, include a desktop and a phone screenshot made with synthetic data.

## Review criteria

- Keep the change focused. Explain the observable behavior, verification steps, and remaining limitations. Include a regression test for a bug.
- Preserve workspace isolation, citation IDs, cancellation, search budgets and trace visibility. Check missing and contradictory evidence as well as successful examples.
- For retrieval changes, record the starting revision, data source, settings and comparison results. Count errors and unanswered questions in the denominator. Report retrieval and answer quality separately. See the [benchmark notebook](benchmarks/README.md).
- Include only material you can share under its stated license. Contributions to the codebase use the project's [MIT license](LICENSE).
