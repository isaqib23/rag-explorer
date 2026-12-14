"""Passage-backed links between names and concepts. Edges denote co-mentions."""

import re
from collections import Counter, defaultdict

from .index import tokens

NAMES = re.compile(
    r"\b(?:[A-Z][\w'-]+(?:\s+(?:of |and )?[A-Z][\w'-]+){1,4}|[A-Z]{2,}[\d-]*)\b"
)
COMMON = set(
    "this those will should source which their they have using used than when each them over such more then after make document documents other these first there from before about without were into every also page table with results answer answers query question questions passage passages".split()
)


def graph_data(idx, source):
    labels = {}
    references = defaultdict(set)
    counts = Counter()
    for c in idx.chunks:
        if source and c.source != source:
            continue
        for name in NAMES.findall(c.text):
            if name.lower() in COMMON or len(name) > 48:
                continue
            key = name.casefold()
            labels[key] = name
            references[key].add(c.id)
            counts[key] += 3
        for term, n in tokens(c.text).items():
            if len(term) < 5 or len(term) > 32 or not term.isalpha() or term in COMMON:
                continue
            labels.setdefault(term, term)
            references[term].add(c.id)
            counts[term] += min(n, 3)
    keys = [k for k, _ in counts.most_common(60)]
    nodes = [
        dict(label=labels[k], count=len(references[k]), hits=sorted(references[k])[:12])
        for k in keys
    ]
    links = []
    for i, k in enumerate(keys):
        for j in range(i):
            refs = references[k] & references[keys[j]]
            if refs:
                links.append(dict(a=i, b=j, count=len(refs), hits=sorted(refs)[:12]))
    return dict(nodes=nodes, edges=sorted(links, key=lambda e: -e["count"]))
