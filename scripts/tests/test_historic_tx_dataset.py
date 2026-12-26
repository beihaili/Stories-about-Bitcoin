"""Pure-stdlib verification tests for Stories about Bitcoin's historic tx GEO dataset pack."""

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import subprocess
import sys
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

from scripts import export_historic_txs as mod

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
PUBLIC_DIR = REPO_ROOT / "new-website" / "public"
SCRIPT_PATH = REPO_ROOT / "scripts" / "export_historic_txs.py"


class _CitationTableParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.h1_count = 0
        self.script_count = 0
        self.table_count = 0
        self.in_tbody = False
        self.tbody_rows = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "h1":
            self.h1_count += 1
        elif tag == "script":
            self.script_count += 1
        elif tag == "table":
            self.table_count += 1
        elif tag == "tbody":
            self.in_tbody = True
        elif tag == "tr" and self.in_tbody:
            self.tbody_rows += 1

    def handle_endtag(self, tag: str) -> None:
        if tag == "tbody":
            self.in_tbody = False


class HistoricTxDatasetTests(unittest.TestCase):
    def test_generated_files_match_check_mode_byte_for_byte(self) -> None:
        res = subprocess.run(
            [sys.executable, str(SCRIPT_PATH), "--check"],
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(res.returncode, 0, msg=res.stderr)
        self.assertIn("CHECK OK", res.stdout)

    def test_check_mode_detects_single_byte_drift_and_missing_files(self) -> None:
        with tempfile.TemporaryDirectory(prefix="btc-geo-check-") as tmp:
            tmp_dir = Path(tmp)
            # Missing files must fail
            missing = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--check", "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(missing.returncode, 0)
            self.assertIn("MISSING", missing.stderr)

            # Write clean outputs -> check passes
            wrote = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(wrote.returncode, 0, msg=wrote.stderr)

            clean_check = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--check", "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(clean_check.returncode, 0, msg=clean_check.stderr)

            # Flip 1 byte in CSV -> check must fail
            csv_path = tmp_dir / "data" / "bitcoin-historic-txs.csv"
            csv_path.write_bytes(csv_path.read_bytes() + b" ")
            drift = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--check", "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(drift.returncode, 0)
            self.assertIn("DRIFT", drift.stderr)

    def test_every_txid_and_wtxid_recomputed_from_raw_hex_in_json_and_csv(self) -> None:
        artifacts = mod.parse_canonical_artifacts_js()
        self.assertEqual(len(artifacts), 7)

        payload = json.loads((PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_text("utf-8"))
        self.assertEqual(payload["row_count"], 7)
        self.assertEqual(len(payload["transactions"]), 7)
        self.assertEqual(payload["license"], "CC BY 4.0")
        self.assertEqual(payload["checked_date_utc"], "2026-12-26")

        csv_bytes = (PUBLIC_DIR / "data" / "bitcoin-historic-txs.csv").read_bytes()
        csv_rows = list(csv.DictReader(io.StringIO(csv_bytes.decode("utf-8"), newline="")))
        self.assertEqual(len(csv_rows), 7)

        for artifact, jrow, crow in zip(artifacts, payload["transactions"], csv_rows):
            raw_bytes = bytes.fromhex(artifact["rawHex"])
            expected_wtxid = hashlib.sha256(hashlib.sha256(raw_bytes).digest()).digest()[::-1].hex()
            expected_raw_sha = hashlib.sha256(raw_bytes).hexdigest()
            decoded = mod.decode_raw_transaction(artifact["rawHex"])

            self.assertEqual(jrow["wtxid"], expected_wtxid)
            self.assertEqual(crow["wtxid"], expected_wtxid)
            self.assertEqual(jrow["txid"], decoded["txid"])
            self.assertEqual(crow["txid"], decoded["txid"])
            self.assertEqual(jrow["raw_hex_sha256"], expected_raw_sha)
            self.assertEqual(crow["raw_hex_sha256"], expected_raw_sha)
            self.assertEqual(jrow["raw_byte_size"], len(raw_bytes))
            self.assertEqual(int(crow["raw_byte_size"]), len(raw_bytes))
            self.assertEqual(jrow["total_output_sats"], str(decoded["total_output_sats"]))
            self.assertEqual(crow["total_output_sats"], str(decoded["total_output_sats"]))

    def test_json_and_csv_have_exact_1_to_1_parity(self) -> None:
        payload = json.loads((PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_text("utf-8"))
        csv_raw = (PUBLIC_DIR / "data" / "bitcoin-historic-txs.csv").read_bytes()
        # RFC 4180 CRLF line endings
        self.assertTrue(csv_raw.endswith(b"\r\n"))
        self.assertNotIn(b"\n", csv_raw.replace(b"\r\n", b""))

        reader = csv.reader(io.StringIO(csv_raw.decode("utf-8"), newline=""))
        header = next(reader)
        self.assertEqual(header, mod.CSV_COLUMNS)
        data_rows = list(reader)
        self.assertEqual(len(data_rows), len(payload["transactions"]))

        for jrow, raw_row in zip(payload["transactions"], data_rows):
            self.assertEqual(len(raw_row), len(mod.CSV_COLUMNS))
            for col, cell in zip(mod.CSV_COLUMNS, raw_row):
                expected = mod.sanitize_csv_cell(jrow[col])
                self.assertEqual(cell, expected, msg=f"Mismatch in {jrow['id']}.{col}")

    def test_summary_totals_match_rows_exactly(self) -> None:
        payload = json.loads((PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_text("utf-8"))
        rows = payload["transactions"]
        summary = payload["summary"]

        self.assertEqual(summary["total_verified_txs"], len(rows))
        self.assertEqual(summary["segwit_tx_count"], sum(1 for r in rows if r["is_segwit"]))
        self.assertEqual(summary["legacy_tx_count"], sum(1 for r in rows if not r["is_segwit"]))
        self.assertEqual(summary["coinbase_tx_count"], sum(1 for r in rows if r["is_coinbase"]))
        self.assertEqual(summary["total_inputs"], sum(r["input_count"] for r in rows))
        self.assertEqual(summary["total_outputs"], sum(r["output_count"] for r in rows))
        self.assertEqual(summary["total_raw_bytes"], sum(r["raw_byte_size"] for r in rows))
        sats_sum = sum(int(r["total_output_sats"]) for r in rows)
        self.assertEqual(summary["total_output_sats"], str(sats_sum))
        self.assertEqual(summary["earliest_date_utc"], min(r["date_utc"] for r in rows))
        self.assertEqual(summary["latest_date_utc"], max(r["date_utc"] for r in rows))

    def test_csv_rfc4180_and_cwe1236_formula_safe_escaping(self) -> None:
        dangerous = [
            "=CMD|' /C calc'!A0",
            "+1+1",
            "-2+3",
            "@SUM(1+1)",
            "\t=1",
            "\r=1",
            "\n=1",
            "   =HYPERLINK(\"https://evil.example\")",
        ]
        for val in dangerous:
            escaped = mod.sanitize_csv_cell(val)
            self.assertTrue(escaped.startswith("'"), msg=f"Did not neutralize {val!r}: {escaped!r}")

        self.assertEqual(mod.sanitize_csv_cell(True), "true")
        self.assertEqual(mod.sanitize_csv_cell(False), "false")
        self.assertEqual(mod.sanitize_csv_cell(1000000000000), "1000000000000")
        self.assertEqual(mod.sanitize_csv_cell(None), "")
        with self.assertRaises(ValueError):
            mod.sanitize_csv_cell("bad\x00value")

        # Verify RFC 4180 quoting roundtrip for commas, quotes, newlines
        sample = {
            "transactions": [
                {
                    col: (
                        '=1, "quoted"\nline2'
                        if col == "title_en"
                        else "safe"
                    )
                    for col in mod.CSV_COLUMNS
                }
            ]
        }
        rendered = mod.render_csv(sample)
        self.assertTrue(rendered.endswith("\r\n"))
        parsed = list(csv.reader(io.StringIO(rendered, newline="")))
        title_idx = mod.CSV_COLUMNS.index("title_en")
        self.assertEqual(parsed[1][title_idx], '\'=1, "quoted"\nline2')

    def test_wire_decoder_rejects_malformed_transactions(self) -> None:
        genesis = mod.parse_canonical_artifacts_js()[0]["rawHex"]
        segwit = next(
            a["rawHex"] for a in mod.parse_canonical_artifacts_js() if a["id"] == "segwit-activation"
        )
        bad_cases = [
            "",
            "abc",
            "zz",
            genesis[:-2],  # truncated
            genesis + "00",  # trailing byte
            "01000000000201000000",  # invalid SegWit flag 0x02
            "01000000000101" + "11" * 32 + "0000000000ffffffff010100000000000000000000000000",  # empty SegWit witness
            "01000000fd0100" + "00" * 45,  # non-minimal CompactSize
            # Output value > 21,000,000 BTC
            "0100000001" + "11" * 32 + "000000000151ffffffff010140075af07507000000000000",
            # Non-coinbase null prevout
            "0100000001" + "00" * 32 + "00000000025151ffffffff0101000000000000000000000000",
            # Coinbase scriptSig shorter than 2 bytes
            "0100000001" + "00" * 32 + "ffffffff0151ffffffff0101000000000000000000000000",
            # SegWit tx with marker/flag stripped leaves trailing witness bytes
            segwit[:8] + segwit[12:],
        ]
        for bad in bad_cases:
            with self.assertRaises(mod.WireDecodeError, msg=f"Unexpectedly accepted {bad[:24]}..."):
                mod.decode_raw_transaction(bad)

    def test_url_validator_and_static_html_citation_table(self) -> None:
        for bad_url in (
            "http://example.com/a",
            "javascript:alert(1)",
            "//evil.example/a",
            "https://user:pass@evil.example/a",
            "https://evil.example\\foo",
            "https://evil.example/a\nb",
            "https://",
        ):
            with self.assertRaises(ValueError):
                mod.validate_https_url(bad_url)

        html_text = (PUBLIC_DIR / "data" / "bitcoin-historic-txs.html").read_text("utf-8")
        parser = _CitationTableParser()
        parser.feed(html_text)
        self.assertEqual(parser.script_count, 0)
        self.assertEqual(parser.h1_count, 1)
        self.assertEqual(parser.table_count, 1)
        self.assertEqual(parser.tbody_rows, 7)

        payload = json.loads((PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_text("utf-8"))
        self.assertIn("CC BY 4.0", html_text)
        self.assertIn("2026-12-26", html_text)
        for row in payload["transactions"]:
            self.assertIn(row["txid"], html_text)
            self.assertIn(row["story_slug"], html_text)
            self.assertIn(row["primary_source_url"], html_text)
            self.assertIn(row["date_utc"], html_text)

    def test_llms_txt_links_and_checksums_match_disk(self) -> None:
        llms_text = (PUBLIC_DIR / "llms.txt").read_text("utf-8")
        json_sha = hashlib.sha256(
            (PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_bytes()
        ).hexdigest()
        csv_sha = hashlib.sha256(
            (PUBLIC_DIR / "data" / "bitcoin-historic-txs.csv").read_bytes()
        ).hexdigest()

        for expected in (
            mod.DATASET_URL_JSON,
            mod.DATASET_URL_CSV,
            mod.DATASET_URL_HTML,
            "CC BY 4.0",
            "2026-12-26",
            json_sha,
            csv_sha,
            "#artifact-lab",
        ):
            self.assertIn(expected, llms_text)

    def test_zero_secrets_or_internal_leaks_across_generated_files(self) -> None:
        forbidden_patterns = [
            re.compile(r"/Users/"),
            re.compile(r"/tmp/"),
            re.compile(r"\bsk-[A-Za-z0-9_-]{12,}"),
            re.compile(r"AKIA[0-9A-Z]{16}"),
            re.compile(r"-----BEGIN [A-Z ]+PRIVATE KEY-----"),
            re.compile(r"javascript:", re.IGNORECASE),
            re.compile(r"data:text/html", re.IGNORECASE),
            re.compile(r"http://"),
            re.compile(r"\b(?:TODO|FIXME)\b"),
        ]
        for rel in (
            "data/bitcoin-historic-txs.json",
            "data/bitcoin-historic-txs.csv",
            "data/bitcoin-historic-txs.html",
            "llms.txt",
        ):
            text = (PUBLIC_DIR / rel).read_text("utf-8")
            for pat in forbidden_patterns:
                self.assertIsNone(pat.search(text), msg=f"Forbidden pattern {pat.pattern} in {rel}")


if __name__ == "__main__":
    unittest.main()
