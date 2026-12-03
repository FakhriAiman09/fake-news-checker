"""The benchmark's own scoring logic (no API calls)."""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("run_benchmark", ROOT / "benchmark" / "run_benchmark.py")
bench = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bench)


def test_sample_claims_file_is_valid():
    rows = bench.load_claims(ROOT / "benchmark" / "claims.csv")
    assert len(rows) >= 30
    assert len({r["id"] for r in rows}) == len(rows)
    assert {r["expected"] for r in rows} <= set(bench.VERDICTS)


def test_lenient_match_treats_false_and_misleading_as_close():
    assert bench.lenient_match("FALSE", "MISLEADING")
    assert bench.lenient_match("TRUE", "TRUE")
    assert not bench.lenient_match("TRUE", "FALSE")


def test_check_one_reads_first_claim_and_survives_errors():
    ok = bench.check_one({"claim": "x"}, lambda text: {"claims": [
        {"verdict": "false", "confidence": 80, "breakdown": {"factCheckers": "agrees"}}]})
    assert ok["got"] == "FALSE" and ok["factCheckers"] == "agrees"
    assert bench.check_one({"claim": "x"}, lambda text: {"claims": []})["got"] == "NO_CLAIM"

    def boom(text):
        raise RuntimeError("down")
    assert bench.check_one({"claim": "x"}, boom)["got"] == "ERROR"
