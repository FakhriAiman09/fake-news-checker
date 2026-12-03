"""Measure how often the fact-check pipeline gets known claims right.

Usage (from the repo root, with the backend's Python environment):
    python benchmark/run_benchmark.py                 # all claims in benchmark/claims.csv
    python benchmark/run_benchmark.py --limit 5       # first 5 only (cheap smoke test)
    python benchmark/run_benchmark.py --ids 14,15,28  # specific claims
    python benchmark/run_benchmark.py --dry-run       # show what would run and the rough cost, spend nothing

It calls the real pipeline (Claude + Google Fact Check), so it uses your API keys from backend/.env and costs
money: roughly 1-3 US cents per claim with claude-haiku-5-5 (more when web search runs). Results are written to
benchmark/results/ (git-ignored).

claims.csv columns: id, claim, expected (TRUE | FALSE | MISLEADING | UNVERIFIABLE), category, reference.
Check every `expected` value against the reference yourself before trusting the score.
"""
import argparse
import csv
import json
import sys
import time
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent / "backend"))

VERDICTS = ["TRUE", "FALSE", "MISLEADING", "UNVERIFIABLE"]
COST_PER_CLAIM = (0.01, 0.03)  # USD, rough


def load_claims(path, ids=None, limit=None):
    with open(path, newline="", encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if (r.get("claim") or "").strip()]
    for r in rows:
        r["expected"] = r["expected"].strip().upper()
        if r["expected"] not in VERDICTS:
            raise SystemExit(f"Row {r.get('id')}: expected must be one of {VERDICTS}, got {r['expected']!r}")
    if ids:
        rows = [r for r in rows if r["id"].strip() in ids]
    return rows[:limit] if limit else rows


def lenient_match(expected, got):
    """FALSE and MISLEADING both mean 'do not believe this as stated', so count them as close."""
    close = {"FALSE", "MISLEADING"}
    return expected == got or (expected in close and got in close)


def check_one(row, run_fact_check):
    started = time.time()
    try:
        result = run_fact_check(row["claim"])
    except Exception as err:  # keep going; one failure should not end the run
        return {"got": "ERROR", "confidence": None, "error": str(err), "seconds": round(time.time() - started, 1)}
    claims = result.get("claims") or []
    if not claims:
        return {"got": "NO_CLAIM", "confidence": None, "seconds": round(time.time() - started, 1)}
    first = claims[0]
    return {
        "got": (first.get("verdict") or "UNVERIFIABLE").upper(),
        "confidence": first.get("confidence"),
        "trustScore": first.get("trustScore"),
        "extracted": first.get("claim"),
        "sources": len(first.get("sources") or []),
        "webSearched": first.get("webSearched"),
        "factCheckers": (first.get("breakdown") or {}).get("factCheckers"),
        "seconds": round(time.time() - started, 1),
    }


def report(rows):
    total = len(rows)
    strict = sum(r["expected"] == r["got"] for r in rows)
    lenient = sum(lenient_match(r["expected"], r["got"]) for r in rows)
    print("\n=== Results ===")
    print(f"Claims checked : {total}")
    print(f"Strict accuracy: {strict}/{total} = {strict / total:.0%}")
    print(f"Lenient (FALSE ~ MISLEADING): {lenient}/{total} = {lenient / total:.0%}")

    labels = VERDICTS + sorted({r["got"] for r in rows} - set(VERDICTS))
    matrix = defaultdict(Counter)
    for r in rows:
        matrix[r["expected"]][r["got"]] += 1
    print("\nConfusion table (rows = expected, columns = app said):")
    print("".ljust(14) + "".join(l[:12].ljust(13) for l in labels))
    for exp in VERDICTS:
        if matrix[exp]:
            print(exp.ljust(14) + "".join(str(matrix[exp][l]).ljust(13) for l in labels))

    per_cat = defaultdict(lambda: [0, 0])
    for r in rows:
        per_cat[r.get("category") or "other"][1] += 1
        per_cat[r.get("category") or "other"][0] += r["expected"] == r["got"]
    print("\nBy category (strict):")
    for cat, (ok, n) in sorted(per_cat.items()):
        print(f"  {cat:<14}{ok}/{n}")

    misses = [r for r in rows if r["expected"] != r["got"]]
    if misses:
        print("\nMisses:")
        for r in misses:
            extra = f" ({r['error']})" if r.get("error") else ""
            print(f"  #{r['id']}: expected {r['expected']}, got {r['got']} (conf {r.get('confidence')}) - {r['claim']}{extra}")
    return strict / total if total else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--file", default=str(ROOT / "claims.csv"))
    parser.add_argument("--limit", type=int)
    parser.add_argument("--ids", help="comma-separated ids, e.g. 1,14,28")
    parser.add_argument("--sleep", type=float, default=1.0, help="seconds between claims (gentle on rate limits)")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    ids = {i.strip() for i in args.ids.split(",")} if args.ids else None
    rows = load_claims(args.file, ids, args.limit)
    if not rows:
        raise SystemExit("No claims to run.")

    low, high = (len(rows) * c for c in COST_PER_CLAIM)
    print(f"{len(rows)} claims. Rough cost: ${low:.2f}-${high:.2f}.")
    if args.dry_run:
        for r in rows:
            print(f"  #{r['id']} [{r['expected']}] {r['claim']}")
        return

    import config
    if not config.get_anthropic_api_key():
        raise SystemExit("ANTHROPIC_API_KEY is missing from backend/.env")
    from pipeline import run_fact_check

    results = []
    for n, row in enumerate(rows, 1):
        outcome = check_one(row, run_fact_check)
        merged = {**row, **outcome}
        results.append(merged)
        mark = "OK  " if row["expected"] == outcome["got"] else ("~   " if lenient_match(row["expected"], outcome["got"]) else "MISS")
        print(f"[{n}/{len(rows)}] {mark} #{row['id']} expected {row['expected']:<12} got {outcome['got']:<12} {outcome['seconds']}s")
        if n < len(rows):
            time.sleep(args.sleep)

    accuracy = report(results)
    out_dir = ROOT / "results"
    out_dir.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    out = out_dir / f"benchmark-{stamp}.json"
    out.write_text(json.dumps({
        "ranAt": stamp, "model": config.FACTCHECK_MODEL, "accuracy": accuracy, "results": results,
    }, indent=2), encoding="utf-8")
    print(f"\nSaved details to {out}")


if __name__ == "__main__":
    main()
