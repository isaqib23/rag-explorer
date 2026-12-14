"""Compare retrieval methods on an independent in-memory sample index."""

import argparse
import json

from backend.evaluation import GOLD, Evaluation, evaluate
from backend.index import Config, Index
from backend.main import sample


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--model",
        choices=["all-minilm", "embeddinggemma", "local-tfidf"],
        default="all-minilm",
    )
    parser.add_argument("--k", type=int, default=5)
    parser.add_argument("--size", type=int, default=64)
    parser.add_argument("--overlap", type=int, default=12)
    parser.add_argument(
        "--strategy", choices=["sections", "window", "semantic"], default="sections"
    )
    args = parser.parse_args()
    config = Config(**{k: v for k, v in vars(args).items() if k != "k"})
    index = Index(sample(), config)
    results = {}
    for method in ("cosine", "bm25", "hybrid"):
        report = evaluate(index, Evaluation(cases=GOLD, k=args.k, method=method))
        results[method] = {
            key: value
            for key, value in report["scores"].items()
            if key != "faithfulness"
        }
    print(
        json.dumps(
            {
                "config": config.model_dump(),
                "k": args.k,
                "chunks": len(index.chunks),
                "questions": len(GOLD),
                "results": results,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
