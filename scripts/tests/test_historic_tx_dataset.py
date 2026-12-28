"""Pure-stdlib verification tests for Stories about Bitcoin's historic tx GEO dataset pack."""

from __future__ import annotations

import csv
import datetime as dt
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
            "\tplain-tab-leading",
            "\rplain-cr-leading",
            "\nplain-lf-leading",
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

        # Complete, otherwise-valid tx using non-minimal CompactSize encodings (0xFD / 0xFE / 0xFF)
        # must fail specifically on non-minimal CompactSize (not truncation or null prevout)
        valid_body = (
            "11" * 32
            + "00000000"
            + "0151"
            + "ffffffff"
            + "01"
            + (1000).to_bytes(8, "little").hex()
            + "0151"
            + "00000000"
        )
        # Positive control: minimal vin_count=0x01 decodes cleanly
        self.assertEqual(mod.decode_raw_transaction("0100000001" + valid_body)["input_count"], 1)
        for nonmin_prefix in (
            "fd0100",
            "fe01000000",
            "ff0100000000000000",
        ):
            with self.assertRaises(mod.WireDecodeError) as ctx:
                mod.decode_raw_transaction("01000000" + nonmin_prefix + valid_body)
            self.assertIn("Non-minimal CompactSize", str(ctx.exception))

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
            "data/datapackage.json",
            "llms.txt",
        ):
            text = (PUBLIC_DIR / rel).read_text("utf-8")
            for pat in forbidden_patterns:
                self.assertIsNone(pat.search(text), msg=f"Forbidden pattern {pat.pattern} in {rel}")

    @staticmethod
    def _build_coinbase_tx(
        script_sig: bytes = b"\xff\xff",
        output_sats: int = 0,
        witness_items: list[bytes] | None = None,
    ) -> str:
        def _cs(n: int) -> bytes:
            return bytes([n]) if n < 0xFD else b"\xfd" + n.to_bytes(2, "little")

        parts = [b"\x01\x00\x00\x00"]
        if witness_items is not None:
            parts.append(b"\x00\x01")
        parts.extend(
            [
                b"\x01",
                b"\x00" * 32,
                b"\xff\xff\xff\xff",
                _cs(len(script_sig)),
                script_sig,
                b"\xff\xff\xff\xff",
                b"\x01",
                output_sats.to_bytes(8, "little"),
                b"\x00",
            ]
        )
        if witness_items is not None:
            parts.append(_cs(len(witness_items)))
            for item in witness_items:
                parts.append(_cs(len(item)))
                parts.append(item)
        parts.append(b"\x00\x00\x00\x00")
        return b"".join(parts).hex()

    def test_bip141_segwit_coinbase_rejects_invalid_witness_stack(self) -> None:
        self.assertTrue(issubclass(mod.WireDecodeError, ValueError))

        # Corrected Astra W3-28 B1 PoC (Astra snippet duplicated script_len=02+0000 before ffff):
        # SegWit coinbase with a single 1-byte witness reserved value
        astra_b1_poc_fixed = (
            b"\x01\x00\x00\x00"
            b"\x00\x01"
            b"\x01"
            + b"\x00" * 32
            + b"\xff\xff\xff\xff"
            + b"\x02"
            + b"\xff\xff"
            + b"\xff\xff\xff\xff"
            + b"\x01"
            + (0).to_bytes(8, "little")
            + b"\x00"
            + b"\x01\x01\x00"
            + b"\x00\x00\x00\x00"
        )
        with self.assertRaises(mod.WireDecodeError) as ctx:
            mod.decode_raw_transaction(astra_b1_poc_fixed.hex())
        self.assertIn("BIP-141", str(ctx.exception))

        invalid_witness_stacks = [
            [],
            [b""],
            [b"\x00"],
            [b"\x00" * 31],
            [b"\x00" * 33],
            [b"\x00" * 32, b"\x00" * 32],
        ]
        for stack in invalid_witness_stacks:
            raw_hex = self._build_coinbase_tx(witness_items=stack)
            with self.assertRaises(
                mod.WireDecodeError, msg=f"Accepted invalid witness stack {stack!r}"
            ) as ctx:
                mod.decode_raw_transaction(raw_hex)
            self.assertIn("BIP-141", str(ctx.exception))

        valid_raw_hex = self._build_coinbase_tx(witness_items=[b"\x00" * 32])
        decoded = mod.decode_raw_transaction(valid_raw_hex)
        self.assertTrue(decoded["is_coinbase"])
        self.assertTrue(decoded["is_segwit"])

    def test_block_subsidy_schedule_and_max_money_bounds(self) -> None:
        cases = [
            (0, 5_000_000_000),
            (209_999, 5_000_000_000),
            (210_000, 2_500_000_000),
            (420_000, 1_250_000_000),
            (630_000, 625_000_000),
            (840_000, 312_500_000),
            (33 * 210_000, 0),
            (64 * 210_000, 0),
        ]
        for height, expected_subsidy in cases:
            self.assertEqual(mod.block_subsidy_sats(height), expected_subsidy)

        for bad_height in (-1, True, False, "840000"):
            with self.assertRaises(ValueError):
                mod.block_subsidy_sats(bad_height)  # type: ignore[arg-type]

        # Exact Astra W3-28 B2 PoC: 21M BTC coinbase output
        astra_b2_poc = (
            b"\x01\x00\x00\x00"
            b"\x01"
            + b"\x00" * 32
            + b"\xff\xff\xff\xff"
            + b"\x02\x00\x00"
            + b"\x00\x00"
            + b"\xff\xff\xff\xff"
            + b"\x01"
            + (2_100_000_000_000_000).to_bytes(8, "little")
            + b"\x00"
            + b"\x00\x00\x00\x00"
        )
        # Note: same duplicated script_len typo in Astra B2 snippet too; build canonical 21M BTC coinbase
        astra_b2_poc_fixed = self._build_coinbase_tx(
            script_sig=b"\x00\x00",
            output_sats=2_100_000_000_000_000,
        )
        with self.assertRaises(mod.WireDecodeError):
            mod.decode_raw_transaction(astra_b2_poc.hex())

        standalone = mod.decode_raw_transaction(astra_b2_poc_fixed)
        self.assertTrue(standalone["is_coinbase"])
        self.assertEqual(standalone["total_output_sats"], mod.MAX_MONEY_SATS)
        self.assertNotIn("block_subsidy_sats", standalone)

        at_genesis_height = mod.decode_raw_transaction(astra_b2_poc_fixed, block_height=0)
        self.assertEqual(at_genesis_height["block_subsidy_sats"], 5_000_000_000)

        # Post-BIP-34 height rejects 21M BTC coinbase because scriptSig lacks height 840000 push
        with self.assertRaises(mod.WireDecodeError) as ctx:
            mod.decode_raw_transaction(astra_b2_poc_fixed, block_height=840_000)
        self.assertIn("BIP-34", str(ctx.exception))

        over_cap = self._build_coinbase_tx(output_sats=mod.MAX_MONEY_SATS + 1)
        with self.assertRaises(mod.WireDecodeError) as ctx:
            mod.decode_raw_transaction(over_cap)
        self.assertIn("consensus range", str(ctx.exception))

        two_out_over_cap = (
            b"\x01\x00\x00\x00"
            b"\x01"
            + b"\x00" * 32
            + b"\xff\xff\xff\xff"
            + b"\x02\x00\x00"
            + b"\xff\xff\xff\xff"
            + b"\x02"
            + mod.MAX_MONEY_SATS.to_bytes(8, "little")
            + b"\x00"
            + (1).to_bytes(8, "little")
            + b"\x00"
            + b"\x00\x00\x00\x00"
        )
        with self.assertRaises(mod.WireDecodeError) as ctx:
            mod.decode_raw_transaction(two_out_over_cap.hex())
        self.assertIn("MAX_MONEY", str(ctx.exception))

        for bad_height in (-1, True, False, "0"):
            with self.assertRaises(ValueError):
                mod.decode_raw_transaction(astra_b2_poc_fixed, block_height=bad_height)  # type: ignore[arg-type]

    def test_coinbase_below_and_above_subsidy_not_falsely_rejected(self) -> None:
        # Block 124,724 burned 1 satoshi of the 50 BTC subsidy (valid mainnet block)
        burned = self._build_coinbase_tx(script_sig=b"\x04\x00\x00\x00", output_sats=4_999_999_999)
        decoded_burned = mod.decode_raw_transaction(burned, block_height=124_724)
        self.assertEqual(decoded_burned["total_output_sats"], 4_999_999_999)
        self.assertEqual(decoded_burned["block_subsidy_sats"], 5_000_000_000)

        # Block 840,000 included ~37.625 BTC in tx fees above the 3.125 BTC subsidy
        with_fees = self._build_coinbase_tx(
            script_sig=b"\x03\x40\xd1\x0c",
            output_sats=4_075_000_000,
        )
        decoded_fees = mod.decode_raw_transaction(with_fees, block_height=840_000)
        self.assertEqual(decoded_fees["total_output_sats"], 4_075_000_000)
        self.assertEqual(decoded_fees["block_subsidy_sats"], 312_500_000)

    def test_bip34_coinbase_height_push_validation(self) -> None:
        # Genesis fixture passes with block_height=0
        genesis = mod.parse_canonical_artifacts_js()[0]
        decoded_genesis = mod.decode_raw_transaction(
            genesis["rawHex"], block_height=genesis["blockHeight"]
        )
        self.assertTrue(decoded_genesis["is_coinbase"])
        self.assertEqual(decoded_genesis["block_subsidy_sats"], 5_000_000_000)

        # Height 227,835 (pre-BIP-34) does not require height push
        pre_bip34 = self._build_coinbase_tx(script_sig=b"\x00\x00", output_sats=2_500_000_000)
        decoded_pre = mod.decode_raw_transaction(pre_bip34, block_height=227_835)
        self.assertEqual(decoded_pre["block_subsidy_sats"], 2_500_000_000)

        # Height 227,836 (BIP-34 active) requires minimal CScriptNum push 03 fc 79 03
        good_227836 = self._build_coinbase_tx(script_sig=b"\x03\xfc\x79\x03", output_sats=2_500_000_000)
        self.assertEqual(
            mod.decode_raw_transaction(good_227836, block_height=227_836)["block_subsidy_sats"],
            2_500_000_000,
        )
        for bad_script in (b"\x00\x00", b"\x03\xfb\x79\x03", b"\x04\xfc\x79\x03\x00"):
            bad_tx = self._build_coinbase_tx(script_sig=bad_script, output_sats=2_500_000_000)
            with self.assertRaises(
                mod.WireDecodeError, msg=f"Accepted bad BIP-34 script {bad_script.hex()}"
            ) as ctx:
                mod.decode_raw_transaction(bad_tx, block_height=227_836)
            self.assertIn("BIP-34", str(ctx.exception))

        # Height 8,388,608 (0x800000) requires signed CScriptNum pad byte: 04 00 00 80 00
        good_sign_pad = self._build_coinbase_tx(script_sig=b"\x04\x00\x00\x80\x00", output_sats=0)
        mod.decode_raw_transaction(good_sign_pad, block_height=8_388_608)
        bad_unpadded = self._build_coinbase_tx(script_sig=b"\x03\x00\x00\x80", output_sats=0)
        with self.assertRaises(mod.WireDecodeError) as ctx:
            mod.decode_raw_transaction(bad_unpadded, block_height=8_388_608)
        self.assertIn("BIP-34", str(ctx.exception))

    def test_verification_method_provenance_is_honest(self) -> None:
        method = mod.VERIFICATION_METHOD
        self.assertNotIn("and cross-checked against the browser/Node decoder", method)
        self.assertIn("scripts/export_historic_txs.py --check", method)
        self.assertIn("new-website/src/data/__tests__/historicTxDataset.test.js", method)
        self.assertIn("new-website/src/utils/txByteDecoder.js", method)
        self.assertIn("MAX_MONEY", method)
        self.assertIn("BIP-141", method)
        self.assertIn("BIP-34", method)
        self.assertIn("227836", method)
        self.assertIn("chain-level money supply", method)

        payload = json.loads((PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_text("utf-8"))
        self.assertEqual(payload["verification_method"], method)
        self.assertIn("chain-level", payload["exclusions_note"])
        self.assertNotIn(
            "and cross-checked against the browser/Node decoder",
            (PUBLIC_DIR / "data" / "bitcoin-historic-txs.html").read_text("utf-8"),
        )
        self.assertNotIn(
            "and cross-checked against the browser/Node decoder",
            (PUBLIC_DIR / "llms.txt").read_text("utf-8"),
        )

    def test_astra_w3_35_b1_rejects_multi_input_coinbase_legacy_and_segwit(self) -> None:
        # Exact Astra W3-35 B-1 legacy 2-input null-prevout PoC (vin[0] null prevout)
        astra_legacy_idx0 = (
            "01000000"
            "02"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "11" * 32 + "00000000" + "00" + "ffffffff"
            + "01" + "0000000000000000" + "00"
            + "00000000"
        )
        # Multi-input legacy with null prevout at vin[1]
        legacy_idx1 = (
            "01000000"
            "02"
            + "11" * 32 + "00000000" + "00" + "ffffffff"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "01" + "0000000000000000" + "00"
            + "00000000"
        )
        # Multi-input legacy where both inputs are null prevouts
        legacy_both_null = (
            "01000000"
            "02"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "01" + "0000000000000000" + "00"
            + "00000000"
        )
        # Exact Astra W3-35 B-1 SegWit 2-input null-prevout PoC (two 32-byte witness items)
        astra_segwit_idx0 = (
            "01000000"
            "0001"
            "02"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "11" * 32 + "00000000" + "00" + "ffffffff"
            + "01" + "0000000000000000" + "00"
            + "0120" + "00" * 32
            + "0120" + "00" * 32
            + "00000000"
        )
        # Multi-input SegWit with null prevout at vin[1] and two 32-byte witness items
        segwit_idx1 = (
            "01000000"
            "0001"
            "02"
            + "11" * 32 + "00000000" + "00" + "ffffffff"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "01" + "0000000000000000" + "00"
            + "0120" + "00" * 32
            + "0120" + "00" * 32
            + "00000000"
        )
        # Multi-input with zero prevout hash and non-0xffffffff vout
        multi_zero_hash_non_cb_vout = (
            "01000000"
            "02"
            + "11" * 32 + "00000000" + "00" + "ffffffff"
            + "00" * 32 + "00000000" + "02ffff" + "ffffffff"
            + "01" + "0000000000000000" + "00"
            + "00000000"
        )
        for label, raw in (
            ("astra_legacy_idx0", astra_legacy_idx0),
            ("legacy_idx1", legacy_idx1),
            ("legacy_both_null", legacy_both_null),
            ("astra_segwit_idx0", astra_segwit_idx0),
            ("segwit_idx1", segwit_idx1),
            ("multi_zero_hash_non_cb_vout", multi_zero_hash_non_cb_vout),
        ):
            for height in (None, 0, 840_000):
                with self.assertRaises(
                    mod.WireDecodeError,
                    msg=f"Unexpectedly accepted multi-input null-prevout {label} (height={height})",
                ):
                    mod.decode_raw_transaction(raw, block_height=height)

        # Positive controls: valid 1-input legacy & SegWit coinbases remain accepted
        legacy_cb = mod.decode_raw_transaction(self._build_coinbase_tx(script_sig=b"\xff\xff"))
        self.assertTrue(legacy_cb["is_coinbase"])
        self.assertEqual(legacy_cb["input_count"], 1)

        segwit_cb = mod.decode_raw_transaction(
            self._build_coinbase_tx(script_sig=b"\xff\xff", witness_items=[b"\x00" * 32])
        )
        self.assertTrue(segwit_cb["is_coinbase"])
        self.assertTrue(segwit_cb["is_segwit"])
        self.assertEqual(segwit_cb["input_count"], 1)

    def test_astra_w3_44_a1_rejects_zero_input_and_zero_output_transactions(self) -> None:
        # Exact Astra W3-44 A-1 zero-input hex PoC (01000000 00 01 0000000000000000 00 00000000)
        astra_a1_poc = (
            "01000000"
            "00"
            "01"
            "0000000000000000"
            "00"
            "00000000"
        )
        # Explicit SegWit zero-input transaction
        segwit_zero_vin = (
            "01000000"
            "0001"
            "00"
            "01"
            "0000000000000000"
            "00"
            "00000000"
        )
        # Legacy zero-input with vout_count=2 (triggers invalid SegWit flag 0x02 at offset 4..5)
        legacy_zero_vin_two_out = (
            "01000000"
            "00"
            "02"
            + "0000000000000000" + "00"
            + "0000000000000000" + "00"
            + "00000000"
        )
        # Legacy zero-input with vout_count=0 (triggers invalid SegWit flag 0x00 at offset 4..5)
        legacy_zero_vin_zero_out = "01000000" "00" "00" "00000000"
        # Truncated version + vin_count=0 (bypasses 2-byte SegWit marker check)
        truncated_zero_vin = "01000000" "00"

        for label, raw, expected_substr in (
            ("astra_a1_poc", astra_a1_poc, "vin_count"),
            ("segwit_zero_vin", segwit_zero_vin, "vin_count"),
            ("legacy_zero_vin_two_out", legacy_zero_vin_two_out, "SegWit flag"),
            ("legacy_zero_vin_zero_out", legacy_zero_vin_zero_out, "SegWit flag"),
            ("truncated_zero_vin", truncated_zero_vin, "vin_count"),
        ):
            for height in (None, 0, 840_000):
                with self.assertRaises(
                    mod.WireDecodeError,
                    msg=f"Unexpectedly accepted zero-input {label} (height={height})",
                ) as ctx:
                    mod.decode_raw_transaction(raw, block_height=height)
                self.assertIn(expected_substr, str(ctx.exception))

        # Bitcoin consensus non-empty vout: reject vout_count == 0 (legacy, coinbase, SegWit)
        legacy_zero_vout = (
            "01000000"
            "01"
            + "11" * 32 + "00000000" + "0151" + "ffffffff"
            + "00"
            + "00000000"
        )
        coinbase_zero_vout = (
            "01000000"
            "01"
            + "00" * 32 + "ffffffff" + "02ffff" + "ffffffff"
            + "00"
            + "00000000"
        )
        segwit_zero_vout = (
            "01000000"
            "0001"
            "01"
            + "11" * 32 + "00000000" + "00" + "ffffffff"
            + "00"
            + "0101aa"
            + "00000000"
        )
        for label, raw in (
            ("legacy_zero_vout", legacy_zero_vout),
            ("coinbase_zero_vout", coinbase_zero_vout),
            ("segwit_zero_vout", segwit_zero_vout),
        ):
            with self.assertRaises(
                mod.WireDecodeError,
                msg=f"Unexpectedly accepted zero-output {label}",
            ) as ctx:
                mod.decode_raw_transaction(raw)
            self.assertIn("vout_count", str(ctx.exception))

    def test_datapackage_json_matches_frictionless_spec_and_disk_digests(self) -> None:
        dp_path = PUBLIC_DIR / "data" / "datapackage.json"
        self.assertTrue(dp_path.is_file(), "Missing new-website/public/data/datapackage.json")
        dp = json.loads(dp_path.read_text("utf-8"))

        self.assertEqual(dp["$schema"], mod.DATAPACKAGE_SCHEMA_URL)
        self.assertEqual(dp["profile"], "data-package")
        self.assertEqual(dp["name"], mod.DATASET_ID)
        self.assertEqual(dp["id"], mod.DATASET_URL_DATAPACKAGE)
        self.assertEqual(dp["version"], mod.SCHEMA_VERSION)
        self.assertNotIn("license", dp)
        self.assertEqual(dp["checked_date_utc"], "2026-12-26")
        self.assertEqual(dp["row_count"], 7)
        self.assertEqual(
            dp["licenses"],
            [
                {
                    "name": "CC-BY-4.0",
                    "title": mod.LICENSE_FULL_TITLE,
                    "path": mod.LICENSE_URL,
                }
            ],
        )

        resources = dp["resources"]
        self.assertEqual(len(resources), 3)
        expected_specs = [
            ("bitcoin-historic-txs.json", "application/json", "json"),
            ("bitcoin-historic-txs.csv", "text/csv", "csv"),
            ("bitcoin-historic-txs.html", "text/html", "html"),
        ]
        self.assertEqual([r["path"] for r in resources], [s[0] for s in expected_specs])

        for res, (rel_name, mediatype, fmt) in zip(resources, expected_specs):
            disk_bytes = (PUBLIC_DIR / "data" / rel_name).read_bytes()
            disk_sha256 = hashlib.sha256(disk_bytes).hexdigest()
            self.assertEqual(res["path"], rel_name)
            self.assertEqual(res["format"], fmt)
            self.assertEqual(res["mediatype"], mediatype)
            self.assertEqual(res["encoding"], "utf-8")
            self.assertEqual(res["bytes"], len(disk_bytes))
            self.assertEqual(res["hash"], f"sha256:{disk_sha256}")
            self.assertEqual(res["row_count"], 7)
            self.assertNotIn("license", res)
            self.assertEqual(res["licenses"], dp["licenses"])
            self.assertEqual(res["checked_date_utc"], "2026-12-26")
            self.assertEqual(mod.validate_https_url(res["url"]), res["url"])

        # Astra W3-44 A-2: CSV description explicitly documents CWE-1236 transformation rule
        csv_res = next(r for r in resources if r["path"] == "bitcoin-historic-txs.csv")
        self.assertIn("CWE-1236", csv_res["description"])
        self.assertIn("single quote", csv_res["description"])
        self.assertIn("NUL bytes", csv_res["description"])

    def test_index_html_static_geo_fallback_matches_generator(self) -> None:
        ok, msg = mod.sync_index_html_fallback(check_only=True)
        self.assertTrue(ok, msg=msg)

    def test_sync_index_and_citation_table_html_escaping_and_marker_integrity(self) -> None:
        # Astra W3-62 P1-F: _esc_url must apply html.escape(..., quote=True) after HTTPS validation
        escaped_url = mod._esc_url('https://example.org/tx?a=1&b="><script>alert(1)</script>\'x')
        self.assertNotIn('"', escaped_url)
        self.assertNotIn("'", escaped_url)
        self.assertNotIn("<script>", escaped_url)
        self.assertIn("&quot;", escaped_url)
        self.assertIn("&#x27;", escaped_url)
        self.assertIn("&amp;", escaped_url)
        self.assertIn("&lt;script&gt;", escaped_url)
        for bad_url in (
            "javascript:alert(1)",
            "JAVASCRIPT:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "vbscript:msgbox(1)",
            "//evil.example/a",
            "http://example.org/a",
            "https://u:p@example.org/a",
            "https://:443/a",
            "https://example.org:99999/a",
            "https://[bad/a",
        ):
            with self.assertRaises(ValueError):
                mod._esc_url(bad_url)

        # Synthetic XSS & comment-breakout payloads into render_index_geo_fallback (--sync-index)
        # and render_html_citation_table must be fully escaped
        payload = mod.build_dataset_payload()
        tainted_payload = json.loads(json.dumps(payload))
        xss_str = '<script>alert(1)</script>" onclick="x" <!-- END:STATIC_GEO_FALLBACK -->'
        tainted_payload["transactions"][0]["title_en"] = xss_str
        tainted_payload["transactions"][0]["raw_hex_sha256"] = "0123456789abcde<script>alert(9)</script>"
        tainted_payload["transactions"][0]["primary_source_url"] = (
            'https://mempool.space/tx/abc"onclick="alert(1)'
        )
        tainted_payload["summary"]["total_verified_txs"] = '7<img src=x onerror=alert(1)>'
        tainted_chapters = [
            {
                "id": 0,
                "title_en": f"En {xss_str}",
                "title_zh": f"中 {xss_str}",
                "link_en": "/en/00_test.html",
                "link_zh": "/zh/00_test.html",
            }
        ]

        fallback_html = mod.render_index_geo_fallback(tainted_payload, tainted_chapters)
        self.assertNotIn("<script>", fallback_html)
        self.assertNotIn('<img src=x', fallback_html)
        self.assertNotIn('"onclick="', fallback_html)
        self.assertEqual(fallback_html.count(mod.STATIC_GEO_START_MARKER), 1)
        self.assertEqual(fallback_html.count(mod.STATIC_GEO_END_MARKER), 1)
        self.assertIn("&lt;script&gt;alert(1)&lt;/script&gt;", fallback_html)
        self.assertIn("&quot;onclick=&quot;alert(1)", fallback_html)

        table_html = mod.render_html_citation_table(
            tainted_payload, "0" * 64, "1" * 64
        )
        self.assertNotIn("<script>", table_html)
        self.assertNotIn("<img src=x", table_html)
        self.assertNotIn('"onclick="', table_html)
        # Pre-escape [:16] slicing guarantees complete &lt; entity rather than truncated "&l"
        self.assertIn("<code>0123456789abcde&lt;…</code>", table_html)

        # sync_index_html_fallback rejects missing, reversed, or duplicated markers
        with tempfile.TemporaryDirectory(prefix="btc-sync-idx-") as tmp:
            idx_file = Path(tmp) / "index.html"
            idx_file.write_text("<html><body>no markers</body></html>", encoding="utf-8")
            with self.assertRaises(ValueError):
                mod.sync_index_html_fallback(index_path=idx_file, check_only=True)

            idx_file.write_text(
                f"<html><body>\n{mod.STATIC_GEO_START_MARKER}\n{mod.STATIC_GEO_START_MARKER}\n"
                f"{mod.STATIC_GEO_END_MARKER}\n</body></html>",
                encoding="utf-8",
            )
            with self.assertRaises(ValueError):
                mod.sync_index_html_fallback(index_path=idx_file, check_only=True)

            # Valid markers detect drift then sync cleanly
            idx_file.write_text(
                f"<html><body><div id=\"root\">\n      {mod.STATIC_GEO_START_MARKER}\n"
                f"      <p>stale</p>\n      {mod.STATIC_GEO_END_MARKER}\n</div></body></html>\n",
                encoding="utf-8",
            )
            ok_before, msg_before = mod.sync_index_html_fallback(index_path=idx_file, check_only=True)
            self.assertFalse(ok_before)
            self.assertIn("DRIFT", msg_before)
            ok_sync, _ = mod.sync_index_html_fallback(index_path=idx_file, check_only=False)
            self.assertTrue(ok_sync)
            ok_after, _ = mod.sync_index_html_fallback(index_path=idx_file, check_only=True)
            self.assertTrue(ok_after)

    def test_datapackage_csv_table_schema_matches_columns_and_validates_all_rows(self) -> None:
        dp = json.loads((PUBLIC_DIR / "data" / "datapackage.json").read_text("utf-8"))
        csv_res = next(r for r in dp["resources"] if r["path"] == "bitcoin-historic-txs.csv")
        self.assertEqual(csv_res["profile"], "tabular-data-resource")
        self.assertEqual(csv_res["dialect"]["lineTerminator"], "\r\n")
        self.assertEqual(csv_res["dialect"]["delimiter"], ",")
        self.assertEqual(csv_res["schema"]["primaryKey"], "id")

        fields = csv_res["schema"]["fields"]
        self.assertEqual([f["name"] for f in fields], mod.CSV_COLUMNS)

        csv_text = (PUBLIC_DIR / "data" / "bitcoin-historic-txs.csv").read_text("utf-8")
        rows = list(csv.DictReader(io.StringIO(csv_text, newline="")))
        self.assertEqual(len(rows), csv_res["row_count"])

        seen_unique: dict[str, set[str]] = {}
        for row in rows:
            for field in fields:
                name = field["name"]
                val = row[name]
                constraints = field.get("constraints", {})
                if constraints.get("required"):
                    self.assertNotEqual(val, "", msg=f"Empty required CSV cell {name}")
                if constraints.get("unique"):
                    seen_unique.setdefault(name, set())
                    self.assertNotIn(val, seen_unique[name], msg=f"Duplicate unique CSV cell {name}={val}")
                    seen_unique[name].add(val)
                ftype = field["type"]
                if ftype == "integer":
                    ival = int(val)
                    if "minimum" in constraints:
                        self.assertGreaterEqual(ival, constraints["minimum"])
                elif ftype == "boolean":
                    self.assertIn(val, ("true", "false"))
                elif ftype == "date":
                    dt.date.fromisoformat(val)
                elif ftype == "string":
                    if "pattern" in constraints:
                        self.assertIsNotNone(
                            re.match(constraints["pattern"], val),
                            msg=f"CSV field {name}={val!r} failed pattern {constraints['pattern']}",
                        )
                    if field.get("format") == "uri":
                        mod.validate_https_url(val)

    def test_datapackage_linked_from_llms_txt_html_json_and_index_html(self) -> None:
        dp_bytes = (PUBLIC_DIR / "data" / "datapackage.json").read_bytes()
        dp_sha = hashlib.sha256(dp_bytes).hexdigest()
        html_bytes = (PUBLIC_DIR / "data" / "bitcoin-historic-txs.html").read_bytes()
        html_sha = hashlib.sha256(html_bytes).hexdigest()

        llms_text = (PUBLIC_DIR / "llms.txt").read_text("utf-8")
        self.assertIn(mod.DATASET_URL_DATAPACKAGE, llms_text)
        self.assertIn(f"{len(dp_bytes)} bytes", llms_text)
        self.assertIn(dp_sha, llms_text)
        self.assertIn(html_sha, llms_text)
        self.assertIn("CC-BY-4.0", llms_text)

        payload = json.loads((PUBLIC_DIR / "data" / "bitcoin-historic-txs.json").read_text("utf-8"))
        self.assertEqual(payload["dataset_urls"]["datapackage"], mod.DATASET_URL_DATAPACKAGE)

        html_text = html_bytes.decode("utf-8")
        self.assertIn(mod.DATASET_URL_DATAPACKAGE, html_text)

        index_html = (REPO_ROOT / "new-website" / "index.html").read_text("utf-8")
        self.assertIn('href="/Stories-about-Bitcoin/data/datapackage.json"', index_html)

    def test_check_mode_detects_datapackage_drift_and_missing(self) -> None:
        with tempfile.TemporaryDirectory(prefix="btc-geo-dp-check-") as tmp:
            tmp_dir = Path(tmp)
            wrote = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(wrote.returncode, 0, msg=wrote.stderr)

            clean = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--check", "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertEqual(clean.returncode, 0, msg=clean.stderr)
            self.assertIn("CHECK OK: 5 files verified", clean.stdout)

            dp_path = tmp_dir / "data" / "datapackage.json"
            original = dp_path.read_bytes()
            dp_path.write_bytes(original + b"\n")
            drift = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--check", "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(drift.returncode, 0)
            self.assertIn("DRIFT", drift.stderr)
            self.assertIn("datapackage.json", drift.stderr)

            dp_path.unlink()
            missing = subprocess.run(
                [sys.executable, str(SCRIPT_PATH), "--check", "--public-dir", str(tmp_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            self.assertNotEqual(missing.returncode, 0)
            self.assertIn("MISSING", missing.stderr)
            self.assertIn("datapackage.json", missing.stderr)

    def test_astra_w3_86_a3_strict_https_url_validation(self) -> None:
        rejected_urls = (
            # Empty / blank / credentialed userinfo
            "https://@evil.example/",
            "https://:@evil.example/",
            "https://user@evil.example/",
            "https://user:pass@evil.example/",
            "https://evil.example@/",
            # Percent-encoded hostnames & IPv6 zone IDs
            "https://evil%2eexample/",
            "https://%65vil.example/",
            "https://good.example%2f.evil.example/",
            "https://[::1%25eth0]/",
            # Backslashes & control/invisible/surrogate/whitespace chars
            "https://evil.example\\foo",
            "https://evil.example/a\\b",
            "https://evil.example/\x00a",
            "https://evil.example/\x1fa",
            "https://evil.example/\x7fa",
            "https://evil.example/\u0085a",
            "https://evil.example/\u200ba",
            "https://evil.example/\u00a0a",
            "https://evil.example/\ud800",
            # Illegal host characters, malformed DNS labels, non-ASCII authority
            'https://evil.example"onclick="x/',
            "https://evil<x>.example/",
            "https://evil^x.example/",
            "https://evil|x.example/",
            "https://.evil.example/",
            "https://evil..example/",
            "https://evil.example./",
            "https://-evil.example/",
            "https://evil-.example/",
            "https://evil_host.example/",
            "https://evil.example\uff0f/",
            # Invalid / ambiguous ports
            "https://evil.example:0/",
            "https://evil.example:/",
            "https://evil.example:+443/",
            "https://evil.example:0443/",
            "https://evil.example:65536/",
            # WHATWG numeric-host / non-canonical IPv4 differentials & bad IPv6
            "https://127.1/",
            "https://2130706433/",
            "https://0177.0.0.1/",
            "https://0x7f.0.0.1/",
            "https://evil.0x1/",
            "https://[bad]/",
            "https://[::1]extra/",
        )
        for bad_url in rejected_urls:
            with self.assertRaises(ValueError, msg=f"validate_https_url accepted {bad_url!r}"):
                mod.validate_https_url(bad_url)
            with self.assertRaises(ValueError, msg=f"_esc_url accepted {bad_url!r}"):
                mod._esc_url(bad_url)

        # Positive controls: canonical HTTPS domains, percent-encoded UTF-8 paths, valid ports & IPv4/IPv6 literals
        for good_url in (
            "https://mempool.space/tx/abc",
            "https://beihaili.github.io/Stories-about-Bitcoin/zh/%E7%AC%AC01%E7%AB%A0.html",
            "https://example.org:443/path?a=1#frag",
            "https://127.0.0.1:8443/ok",
            "https://[2001:db8::1]:443/ok",
        ):
            self.assertEqual(mod.validate_https_url(good_url), good_url)
            self.assertTrue(mod._esc_url(good_url).startswith("https://"))


if __name__ == "__main__":
    unittest.main()
