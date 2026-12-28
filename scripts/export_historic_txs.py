#!/usr/bin/env python3
"""
Deterministic generator and verifier for Stories about Bitcoin's machine-readable
primary-source historic Bitcoin mainnet transaction dataset pack.

Reads directly from the single-source-of-truth repo fixtures (zero hand-typed numbers):
  - new-website/src/data/canonicalArtifacts.js (raw Bitcoin wire hex + curated metadata)
  - new-website/src/data/chapters.js           (canonical bilingual story chapter slugs/URLs)

Independently parses every raw transaction hex with a pure-Python Bitcoin wire decoder
and computes canonical SHA-256d TxID (non-witness), wTxID (full wire), raw SHA-256
checksum, byte sizes, BIP-141 weight/vsize, vin/vout counts, locktime, and exact
integer output satoshis. Cross-checks every derived value against fixture expectations.

Exports byte-for-byte deterministic static files under new-website/public/:
  - data/bitcoin-historic-txs.json  (CC BY 4.0 machine-readable dataset + summary)
  - data/bitcoin-historic-txs.csv   (RFC 4180 CRLF + CWE-1236 formula-safe CSV)
  - data/bitcoin-historic-txs.html  (Zero-JS static semantic HTML5 citation table)
  - data/datapackage.json           (Frictionless Data Package v2 descriptor, CC-BY-4.0)
  - llms.txt                        (Agent index linking dataset files and checksums)

Usage:
  python3 scripts/export_historic_txs.py          # Generate all outputs
  python3 scripts/export_historic_txs.py --check  # Verify outputs match byte-for-byte
"""

from __future__ import annotations

import argparse
import csv
import datetime as dt
import hashlib
import html
import io
import ipaddress
import json
import re
import struct
import sys
import unicodedata
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts import sync_site_feeds

ARTIFACTS_JS = REPO_ROOT / "new-website" / "src" / "data" / "canonicalArtifacts.js"
PUBLIC_DIR = REPO_ROOT / "new-website" / "public"
SITE_BASE_URL = sync_site_feeds.SITE_URL
REPO_URL = "https://github.com/beihaili/Stories-about-Bitcoin"
SOURCE_FIXTURE_REL = "new-website/src/data/canonicalArtifacts.js"

SCHEMA_VERSION = "1.0.0"
DATASET_ID = "stories-about-bitcoin-historic-txs"
CHECKED_DATE_UTC = "2026-12-26"
LICENSE_NAME = "CC BY 4.0"
SPDX_LICENSE_ID = "CC-BY-4.0"
LICENSE_FULL_TITLE = "Creative Commons Attribution 4.0 International"
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
DATAPACKAGE_SCHEMA_URL = "https://datapackage.org/profiles/2.0/datapackage.json"
BOOK_LICENSE_NAME = "CC BY-SA 4.0"
BOOK_LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/"
CODE_LICENSE_NAME = "MIT"

MAX_MONEY_SATS = 2_100_000_000_000_000
BIP34_ACTIVATION_HEIGHT = 227_836
MAX_IO_COUNT = 50_000
MAX_WITNESS_ITEMS = 10_000
ZERO_HASH_32 = b"\x00" * 32
UINT32_MAX = 0xFFFFFFFF

_HEX_ASCII_RE = re.compile(r"^[0-9a-fA-F]+\Z")
_HEX64_LOWER_RE = re.compile(r"^[0-9a-f]{64}\Z")
_SAFE_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*\Z")
_FORMULA_TRIGGER_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "\n")
_FORMULA_TRIGGER_AFTER_WS = ("=", "+", "-", "@")
_URL_BAD_CHAR_RE = re.compile(r"[\s\\]")
_DNS_LABEL_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\Z")
_IPV4_CANONICAL_OCTET_RE = re.compile(r"^(?:0|[1-9][0-9]{0,2})\Z")

DATASET_URL_JSON = f"{SITE_BASE_URL}/data/bitcoin-historic-txs.json"
DATASET_URL_CSV = f"{SITE_BASE_URL}/data/bitcoin-historic-txs.csv"
DATASET_URL_HTML = f"{SITE_BASE_URL}/data/bitcoin-historic-txs.html"
DATASET_URL_DATAPACKAGE = f"{SITE_BASE_URL}/data/datapackage.json"
LLMS_TXT_URL = f"{SITE_BASE_URL}/llms.txt"

CSV_COLUMNS = [
    "id",
    "index",
    "txid",
    "wtxid",
    "raw_hex_sha256",
    "block_height",
    "block_hash",
    "date_utc",
    "checked_date_utc",
    "version",
    "is_coinbase",
    "is_segwit",
    "raw_byte_size",
    "base_byte_size",
    "weight_wu",
    "vsize_vb",
    "input_count",
    "output_count",
    "total_output_sats",
    "total_output_btc",
    "locktime",
    "era",
    "chapter_id",
    "story_slug",
    "story_url_en",
    "story_url_zh",
    "lab_url",
    "primary_source_url",
    "title_en",
    "title_zh",
    "tag_en",
    "tag_zh",
    "license",
    "license_url",
]

CSV_TABLE_SCHEMA_FIELDS: list[dict[str, Any]] = [
    {"name": "id", "type": "string", "constraints": {"required": True, "unique": True}},
    {"name": "index", "type": "integer", "constraints": {"required": True, "minimum": 1}},
    {"name": "txid", "type": "string", "constraints": {"required": True, "unique": True, "pattern": "^[0-9a-f]{64}$"}},
    {"name": "wtxid", "type": "string", "constraints": {"required": True, "pattern": "^[0-9a-f]{64}$"}},
    {"name": "raw_hex_sha256", "type": "string", "constraints": {"required": True, "pattern": "^[0-9a-f]{64}$"}},
    {"name": "block_height", "type": "integer", "constraints": {"required": True, "minimum": 0}},
    {"name": "block_hash", "type": "string", "constraints": {"required": True, "pattern": "^[0-9a-f]{64}$"}},
    {"name": "date_utc", "type": "date", "constraints": {"required": True}},
    {"name": "checked_date_utc", "type": "date", "constraints": {"required": True}},
    {"name": "version", "type": "integer", "constraints": {"required": True}},
    {"name": "is_coinbase", "type": "boolean", "constraints": {"required": True}},
    {"name": "is_segwit", "type": "boolean", "constraints": {"required": True}},
    {"name": "raw_byte_size", "type": "integer", "constraints": {"required": True, "minimum": 1}},
    {"name": "base_byte_size", "type": "integer", "constraints": {"required": True, "minimum": 1}},
    {"name": "weight_wu", "type": "integer", "constraints": {"required": True, "minimum": 4}},
    {"name": "vsize_vb", "type": "integer", "constraints": {"required": True, "minimum": 1}},
    {"name": "input_count", "type": "integer", "constraints": {"required": True, "minimum": 1}},
    {"name": "output_count", "type": "integer", "constraints": {"required": True, "minimum": 1}},
    {
        "name": "total_output_sats",
        "type": "string",
        "description": "Exact integer satoshis encoded as decimal string to preserve precision.",
        "constraints": {"required": True, "pattern": "^[0-9]+$"},
    },
    {
        "name": "total_output_btc",
        "type": "string",
        "description": "Exact fixed-point 8-decimal BTC string.",
        "constraints": {"required": True, "pattern": "^[0-9]+\\.[0-9]{8}$"},
    },
    {"name": "locktime", "type": "integer", "constraints": {"required": True, "minimum": 0}},
    {"name": "era", "type": "string", "constraints": {"required": True}},
    {"name": "chapter_id", "type": "integer", "constraints": {"required": True, "minimum": 0}},
    {"name": "story_slug", "type": "string", "constraints": {"required": True}},
    {"name": "story_url_en", "type": "string", "format": "uri", "constraints": {"required": True}},
    {"name": "story_url_zh", "type": "string", "format": "uri", "constraints": {"required": True}},
    {"name": "lab_url", "type": "string", "format": "uri", "constraints": {"required": True}},
    {"name": "primary_source_url", "type": "string", "format": "uri", "constraints": {"required": True}},
    {"name": "title_en", "type": "string", "constraints": {"required": True}},
    {"name": "title_zh", "type": "string", "constraints": {"required": True}},
    {"name": "tag_en", "type": "string", "constraints": {"required": True}},
    {"name": "tag_zh", "type": "string", "constraints": {"required": True}},
    {"name": "license", "type": "string", "constraints": {"required": True}},
    {"name": "license_url", "type": "string", "format": "uri", "constraints": {"required": True}},
]

VERIFICATION_METHOD = (
    "Every txid, wtxid, raw_hex_sha256, raw_byte_size, base_byte_size, weight_wu, "
    "vsize_vb, input_count, output_count, total_output_sats, locktime, version, "
    "is_coinbase, and is_segwit field is parsed and SHA-256d-verified directly from "
    "the untruncated Bitcoin wire rawHex in new-website/src/data/canonicalArtifacts.js. "
    "Pure-Python wire parsing and byte-for-byte output verification run in "
    "scripts/export_historic_txs.py --check; independent JS/Node cross-verification "
    "against new-website/src/utils/txByteDecoder.js and node:crypto runs separately "
    "in new-website/src/data/__tests__/historicTxDataset.test.js (Vitest). "
    "BIP-141 formulas: weight_wu = base_byte_size * 3 + raw_byte_size; "
    "vsize_vb = ceil(weight_wu / 4). "
    "Wire bounds enforce single-tx MAX_MONEY (0..21,000,000 BTC per output and per-tx "
    "output sum), BIP-141 coinbase 32-byte witness reserved value, and BIP-34 coinbase "
    "height push when block_height >= 227836 is supplied; without full-block UTXO inputs, "
    "standalone wire parsing cannot prove fee totals or chain-level money supply."
)

TIMESTAMP_NOTE = (
    "Raw Bitcoin wire transactions do not contain block-header timestamps. "
    "date_utc holds the canonical UTC calendar date (YYYY-MM-DD) from the source "
    "fixture, and checked_date_utc (2026-12-26) records when the dataset was "
    "cryptographically verified. Exact second-precision block timestamps are "
    "available via each row's primary_source_url."
)

EXCLUSIONS_NOTE = (
    "This dataset excludes fiat price conversions, miner fee calculations and "
    "chain-level money-supply / non-inflation proofs (previous UTXO input values and "
    "full-block fee totals are not fetched), and any claims regarding Satoshi "
    "Nakamoto's identity."
)


class WireDecodeError(ValueError):
    """Raised when a raw Bitcoin transaction fails structural or consensus sanity checks."""


def _sha256d_reversed_hex(data: bytes) -> str:
    return hashlib.sha256(hashlib.sha256(data).digest()).digest()[::-1].hex()


def _format_sats_to_btc(sats: int) -> str:
    if not isinstance(sats, int) or isinstance(sats, bool) or sats < 0:
        raise ValueError(f"Invalid satoshi integer: {sats!r}")
    whole, frac = divmod(sats, 100_000_000)
    return f"{whole}.{frac:08d}"


def _read_exact(buf: bytes, pos: int, count: int) -> tuple[bytes, int]:
    if count < 0 or pos + count > len(buf):
        raise WireDecodeError(f"Truncated transaction at offset {pos}, need {count} bytes")
    return buf[pos : pos + count], pos + count


def _read_compact_size(buf: bytes, pos: int, field_name: str) -> tuple[int, bytes, int]:
    if pos >= len(buf):
        raise WireDecodeError(f"Truncated CompactSize for {field_name} at offset {pos}")
    first = buf[pos]
    if first < 0xFD:
        return first, buf[pos : pos + 1], pos + 1
    if first == 0xFD:
        raw, nxt = _read_exact(buf, pos + 1, 2)
        val = struct.unpack("<H", raw)[0]
        if val < 0xFD:
            raise WireDecodeError(f"Non-minimal CompactSize for {field_name}: {val}")
        return val, buf[pos:nxt], nxt
    if first == 0xFE:
        raw, nxt = _read_exact(buf, pos + 1, 4)
        val = struct.unpack("<I", raw)[0]
        if val <= 0xFFFF:
            raise WireDecodeError(f"Non-minimal CompactSize for {field_name}: {val}")
        return val, buf[pos:nxt], nxt
    raw, nxt = _read_exact(buf, pos + 1, 8)
    val = struct.unpack("<Q", raw)[0]
    if val <= 0xFFFFFFFF:
        raise WireDecodeError(f"Non-minimal CompactSize for {field_name}: {val}")
    return val, buf[pos:nxt], nxt


def block_subsidy_sats(block_height: int) -> int:
    """Return the Bitcoin consensus block subsidy in satoshis for block_height."""
    if not isinstance(block_height, int) or isinstance(block_height, bool) or block_height < 0:
        raise ValueError(f"Invalid block height: {block_height!r}")
    halvings = block_height // 210_000
    if halvings >= 64:
        return 0
    return 5_000_000_000 >> halvings


def _encode_bip34_height_push(height: int) -> bytes:
    """Encode a non-negative block height as a minimal BIP-34 CScriptNum push."""
    if height == 0:
        return b"\x00"
    if 1 <= height <= 16:
        return bytes([0x50 + height])
    num = height
    out = bytearray()
    while num > 0:
        out.append(num & 0xFF)
        num >>= 8
    if out[-1] & 0x80:
        out.append(0x00)
    return bytes([len(out)]) + bytes(out)


def decode_raw_transaction(raw_hex: str, block_height: int | None = None) -> dict[str, Any]:
    """Parse raw Bitcoin wire transaction hex and compute SHA-256d TxID/wTxID.

    Enforces Bitcoin consensus non-empty vin and vout (rejects vin_count == 0
    and vout_count == 0 with WireDecodeError in both legacy and SegWit wire
    serializations). Validates single-tx MAX_MONEY output bounds (0..21,000,000
    BTC per output and per-tx output sum), NOT chain-level money supply or
    input-minus-output fees (UTXO inputs are absent from standalone wire hex).
    Enforces Bitcoin consensus coinbase uniqueness: a coinbase transaction MUST
    have vin_count == 1 with null prevout (00*32, 0xffffffff); any null prevout
    in a multi-input transaction is rejected with WireDecodeError. For SegWit
    coinbases, enforces BIP-141's single 32-byte witness reserved value. When
    block_height is supplied for a coinbase, attaches block_subsidy_sats
    (without falsely rejecting burned subsidies or fee-bearing coinbases) and
    enforces the BIP-34 minimal height push in scriptSig for block_height >=
    227836.
    """
    if not isinstance(raw_hex, str) or not raw_hex:
        raise WireDecodeError("rawHex must be a non-empty string")
    if len(raw_hex) % 2 != 0 or _HEX_ASCII_RE.match(raw_hex) is None:
        raise WireDecodeError("rawHex must be even-length ASCII hexadecimal")
    if block_height is not None and (
        not isinstance(block_height, int) or isinstance(block_height, bool) or block_height < 0
    ):
        raise ValueError(f"Invalid block_height: {block_height!r}")

    raw = bytes.fromhex(raw_hex)
    pos = 0
    non_wit_parts: list[bytes] = []

    version_bytes, pos = _read_exact(raw, pos, 4)
    version = struct.unpack("<i", version_bytes)[0]
    non_wit_parts.append(version_bytes)

    is_segwit = False
    if pos + 2 <= len(raw) and raw[pos] == 0x00:
        flag = raw[pos + 1]
        if flag != 0x01:
            raise WireDecodeError(f"Invalid SegWit flag byte: 0x{flag:02x}")
        is_segwit = True
        pos += 2

    vin_count, vin_varint, pos = _read_compact_size(raw, pos, "vin_count")
    if vin_count == 0 or vin_count > MAX_IO_COUNT:
        raise WireDecodeError(f"Invalid vin_count: {vin_count}")
    non_wit_parts.append(vin_varint)

    is_coinbase = False
    coinbase_script_sig: bytes | None = None
    for idx in range(vin_count):
        prev_txid, pos = _read_exact(raw, pos, 32)
        prev_vout_bytes, pos = _read_exact(raw, pos, 4)
        prev_vout = struct.unpack("<I", prev_vout_bytes)[0]
        script_len, script_varint, pos = _read_compact_size(raw, pos, f"vin[{idx}].scriptSig_len")
        script_sig, pos = _read_exact(raw, pos, script_len)
        seq_bytes, pos = _read_exact(raw, pos, 4)

        is_null_prevout = prev_txid == ZERO_HASH_32 and prev_vout == UINT32_MAX
        if is_null_prevout:
            if vin_count != 1 or idx != 0:
                raise WireDecodeError(
                    f"Null prevout allowed only as sole input of a coinbase tx "
                    f"(vin_count={vin_count}, idx={idx})"
                )
            if not (2 <= script_len <= 100):
                raise WireDecodeError(f"Coinbase scriptSig length {script_len} outside 2..100 bytes")
            is_coinbase = True
            coinbase_script_sig = script_sig
        elif prev_txid == ZERO_HASH_32:
            raise WireDecodeError(f"Zero prevout hash with non-coinbase vout {prev_vout}")

        non_wit_parts.extend((prev_txid, prev_vout_bytes, script_varint, script_sig, seq_bytes))

    if (
        is_coinbase
        and block_height is not None
        and block_height >= BIP34_ACTIVATION_HEIGHT
    ):
        expected_push = _encode_bip34_height_push(block_height)
        if coinbase_script_sig is None or not coinbase_script_sig.startswith(expected_push):
            raise WireDecodeError(
                f"BIP-34 coinbase scriptSig missing minimal height push {expected_push.hex()} "
                f"for block {block_height}"
            )

    vout_count, vout_varint, pos = _read_compact_size(raw, pos, "vout_count")
    if vout_count == 0 or vout_count > MAX_IO_COUNT:
        raise WireDecodeError(f"Invalid vout_count: {vout_count}")
    non_wit_parts.append(vout_varint)

    total_output_sats = 0
    for idx in range(vout_count):
        val_bytes, pos = _read_exact(raw, pos, 8)
        value_sats = struct.unpack("<q", val_bytes)[0]
        if value_sats < 0 or value_sats > MAX_MONEY_SATS:
            raise WireDecodeError(f"Output[{idx}] value out of consensus range: {value_sats}")
        total_output_sats += value_sats
        if total_output_sats > MAX_MONEY_SATS:
            raise WireDecodeError(
                f"Total output satoshis exceeds single-tx MAX_MONEY bound (21,000,000 BTC): {total_output_sats}"
            )
        spk_len, spk_varint, pos = _read_compact_size(raw, pos, f"vout[{idx}].scriptPubKey_len")
        spk, pos = _read_exact(raw, pos, spk_len)
        non_wit_parts.extend((val_bytes, spk_varint, spk))

    if is_segwit:
        any_witness_item = False
        for vin_idx in range(vin_count):
            wit_count, _, pos = _read_compact_size(raw, pos, f"witness[{vin_idx}].count")
            if wit_count > MAX_WITNESS_ITEMS:
                raise WireDecodeError(f"Excessive witness item count: {wit_count}")
            if is_coinbase and wit_count != 1:
                raise WireDecodeError(
                    f"BIP-141 SegWit coinbase witness stack must contain exactly 1 item, got {wit_count}"
                )
            if wit_count > 0:
                any_witness_item = True
            for item_idx in range(wit_count):
                item_len, _, pos = _read_compact_size(
                    raw, pos, f"witness[{vin_idx}][{item_idx}].len"
                )
                if is_coinbase and item_len != 32:
                    raise WireDecodeError(
                        f"BIP-141 SegWit coinbase witness reserved value must be 32 bytes, got {item_len}"
                    )
                _, pos = _read_exact(raw, pos, item_len)
        if not any_witness_item:
            raise WireDecodeError("SegWit marker/flag present but all input witness stacks are empty")

    locktime_bytes, pos = _read_exact(raw, pos, 4)
    locktime = struct.unpack("<I", locktime_bytes)[0]
    non_wit_parts.append(locktime_bytes)

    if pos != len(raw):
        raise WireDecodeError(f"Trailing bytes after locktime: {len(raw) - pos} extra bytes")

    non_wit_bytes = b"".join(non_wit_parts)
    raw_byte_size = len(raw)
    base_byte_size = len(non_wit_bytes)
    weight_wu = base_byte_size * 3 + raw_byte_size
    vsize_vb = (weight_wu + 3) // 4

    result: dict[str, Any] = {
        "version": version,
        "is_coinbase": is_coinbase,
        "is_segwit": is_segwit,
        "txid": _sha256d_reversed_hex(non_wit_bytes),
        "wtxid": _sha256d_reversed_hex(raw),
        "raw_hex_sha256": hashlib.sha256(raw).hexdigest(),
        "raw_byte_size": raw_byte_size,
        "base_byte_size": base_byte_size,
        "weight_wu": weight_wu,
        "vsize_vb": vsize_vb,
        "input_count": vin_count,
        "output_count": vout_count,
        "total_output_sats": total_output_sats,
        "total_output_btc": _format_sats_to_btc(total_output_sats),
        "locktime": locktime,
    }
    if is_coinbase and block_height is not None:
        result["block_subsidy_sats"] = block_subsidy_sats(block_height)
    return result


def validate_https_url(url: str) -> str:
    """Validate an external or canonical URL: strict HTTPS, canonical ASCII authority, no userinfo/percent-host/control/backslash."""
    if not isinstance(url, str) or not url.startswith("https://"):
        raise ValueError(f"URL must use https:// scheme: {url!r}")
    if _URL_BAD_CHAR_RE.search(url) is not None:
        raise ValueError(f"URL contains whitespace or backslash: {url!r}")
    for ch in url:
        code = ord(ch)
        if (
            code < 0x20
            or 0x7F <= code <= 0x9F
            or ch.isspace()
            or unicodedata.category(ch) in ("Cc", "Cf", "Cs", "Zl", "Zp", "Zs")
        ):
            raise ValueError(f"URL contains control, invisible, or whitespace char: {url!r}")

    authority_and_rest = url[len("https://") :]
    auth_end = len(authority_and_rest)
    for delim in ("/", "?", "#"):
        idx = authority_and_rest.find(delim)
        if idx != -1 and idx < auth_end:
            auth_end = idx
    authority = authority_and_rest[:auth_end]

    if not authority:
        raise ValueError(f"URL has empty authority: {url!r}")
    if not authority.isascii():
        raise ValueError(f"URL authority must be ASCII: {url!r}")
    if "@" in authority:
        raise ValueError(f"URL has disallowed userinfo ('@' in authority): {url!r}")
    if "%" in authority:
        raise ValueError(f"URL has disallowed percent-encoding in authority: {url!r}")

    port_str: str | None = None
    if authority.startswith("["):
        rb = authority.find("]")
        if rb == -1:
            raise ValueError(f"URL has unterminated IPv6 literal: {url!r}")
        host_inner = authority[1:rb]
        rest = authority[rb + 1 :]
        if "[" in host_inner or "]" in host_inner:
            raise ValueError(f"URL has malformed IPv6 brackets: {url!r}")
        if rest:
            if not rest.startswith(":"):
                raise ValueError(f"URL has unexpected chars after IPv6 literal: {url!r}")
            port_str = rest[1:]
        try:
            ipaddress.IPv6Address(host_inner)
        except ValueError as exc:
            raise ValueError(f"URL has invalid IPv6 host: {url!r}") from exc
        expected_host_lower = host_inner.lower()
    else:
        if "[" in authority or "]" in authority:
            raise ValueError(f"URL has stray brackets in authority: {url!r}")
        if authority.count(":") > 1:
            raise ValueError(f"URL has multiple ':' in non-IPv6 authority: {url!r}")
        if ":" in authority:
            host, port_str = authority.split(":", 1)
        else:
            host = authority
        if not host or len(host) > 253 or host.startswith(".") or host.endswith("."):
            raise ValueError(f"URL has invalid hostname: {url!r}")
        labels = host.split(".")
        for label in labels:
            if _DNS_LABEL_RE.match(label) is None:
                raise ValueError(f"URL has illegal DNS hostname label {label!r}: {url!r}")
        last_label = labels[-1]
        last_is_numeric = last_label.isdigit() or (
            len(last_label) >= 2
            and last_label[:2].lower() == "0x"
            and all(c in "0123456789abcdefABCDEF" for c in last_label[2:])
        )
        if last_is_numeric:
            is_canonical_ipv4 = len(labels) == 4 and all(
                _IPV4_CANONICAL_OCTET_RE.match(lbl) is not None and int(lbl) <= 255
                for lbl in labels
            )
            if not is_canonical_ipv4:
                raise ValueError(f"URL has ambiguous/non-canonical numeric host: {url!r}")
        expected_host_lower = host.lower()

    if port_str is not None:
        if not port_str or not port_str.isdigit() or port_str.startswith("0"):
            raise ValueError(f"URL has invalid port {port_str!r}: {url!r}")
        port_val = int(port_str)
        if not (1 <= port_val <= 65535):
            raise ValueError(f"URL port out of range 1..65535: {url!r}")

    parsed = urlsplit(url)
    if (
        parsed.scheme != "https"
        or parsed.netloc != authority
        or parsed.username is not None
        or parsed.password is not None
        or parsed.hostname != expected_host_lower
    ):
        raise ValueError(f"URL failed strict https parsing: {url!r}")
    parsed_port = parsed.port
    if port_str is not None and parsed_port != int(port_str):
        raise ValueError(f"URL port mismatch after urlsplit: {url!r}")
    return url


def sanitize_csv_cell(value: Any) -> str:
    """Convert cell to string and neutralize CWE-1236 spreadsheet formula injection."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    text = str(value)
    if "\x00" in text:
        raise ValueError(f"NUL byte disallowed in CSV cell: {text!r}")
    if not text:
        return ""
    if text.startswith(_FORMULA_TRIGGER_PREFIXES):
        return "'" + text
    stripped = text.lstrip()
    if stripped and stripped.startswith(_FORMULA_TRIGGER_AFTER_WS):
        return "'" + text
    return text


def parse_canonical_artifacts_js(path: Path = ARTIFACTS_JS) -> list[dict[str, Any]]:
    """Parse CANONICAL_ARTIFACTS JSON array literal from new-website/src/data/canonicalArtifacts.js."""
    text = path.read_text(encoding="utf-8")
    marker = "export const CANONICAL_ARTIFACTS ="
    marker_pos = text.index(marker)
    array_start = text.index("[", marker_pos + len(marker))
    data, _ = json.JSONDecoder().raw_decode(text, array_start)
    if not isinstance(data, list) or not data:
        raise ValueError(f"Expected non-empty artifact array in {path}")
    return data


def _extract_story_slug(link_en: str) -> str:
    filename = Path(link_en).name
    if not filename.endswith(".html"):
        raise ValueError(f"Unexpected English chapter link format: {link_en!r}")
    slug = filename[: -len(".html")]
    if not slug or "/" in slug or "\\" in slug or ".." in slug:
        raise ValueError(f"Invalid story slug derived from {link_en!r}")
    return slug


def build_dataset_payload(
    artifacts_js: Path = ARTIFACTS_JS,
    chapters_js: Path = sync_site_feeds.CHAPTERS_JS,
    checked_date_utc: str = CHECKED_DATE_UTC,
) -> dict[str, Any]:
    """Build and cryptographically verify the complete historic transaction dataset object."""
    dt.date.fromisoformat(checked_date_utc)
    artifacts = parse_canonical_artifacts_js(artifacts_js)
    chapters = sync_site_feeds.parse_chapters_js(chapters_js)
    chapters_by_id = {ch["id"]: ch for ch in chapters}

    rows: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    seen_txids: set[str] = set()

    for artifact in artifacts:
        art_id = artifact["id"]
        if not isinstance(art_id, str) or _SAFE_SLUG_RE.match(art_id) is None:
            raise ValueError(f"Invalid artifact id: {art_id!r}")
        if art_id in seen_ids:
            raise ValueError(f"Duplicate artifact id: {art_id!r}")
        seen_ids.add(art_id)

        date_utc = artifact["date"]
        dt.date.fromisoformat(date_utc)

        block_height = artifact["blockHeight"]
        if not isinstance(block_height, int) or isinstance(block_height, bool) or block_height < 0:
            raise ValueError(f"Invalid blockHeight for {art_id}: {block_height!r}")

        block_hash = artifact["blockHash"]
        if not isinstance(block_hash, str) or _HEX64_LOWER_RE.match(block_hash) is None:
            raise ValueError(f"Invalid blockHash for {art_id}: {block_hash!r}")

        decoded = decode_raw_transaction(artifact["rawHex"], block_height=block_height)

        # Cross-check independent wire parse & SHA-256d against curated fixture expectations
        checks = [
            ("txid", decoded["txid"], artifact["expectedTxid"]),
            ("wtxid", decoded["wtxid"], artifact["expectedWtxid"]),
            ("raw_byte_size", decoded["raw_byte_size"], artifact["expectedByteLength"]),
            ("weight_wu", decoded["weight_wu"], artifact["expectedWeight"]),
            ("input_count", decoded["input_count"], artifact["expectedVinCount"]),
            ("output_count", decoded["output_count"], artifact["expectedVoutCount"]),
            ("locktime", decoded["locktime"], artifact["expectedLocktime"]),
            ("total_output_sats", str(decoded["total_output_sats"]), str(artifact["expectedTotalSats"])),
        ]
        for label, actual, expected in checks:
            if actual != expected:
                raise ValueError(
                    f"Fixture mismatch for {art_id} ({label}): decoded={actual!r} != expected={expected!r}"
                )

        if decoded["txid"] in seen_txids:
            raise ValueError(f"Duplicate mainnet txid: {decoded['txid']}")
        seen_txids.add(decoded["txid"])

        chapter_id = artifact["chapterId"]
        if chapter_id not in chapters_by_id:
            raise ValueError(f"Artifact {art_id} references unknown chapterId {chapter_id}")
        chapter = chapters_by_id[chapter_id]

        story_url_en = validate_https_url(
            f"{SITE_BASE_URL}{sync_site_feeds.encode_url_path(chapter['link_en'])}"
        )
        story_url_zh = validate_https_url(
            f"{SITE_BASE_URL}{sync_site_feeds.encode_url_path(chapter['link_zh'])}"
        )
        story_slug = _extract_story_slug(chapter["link_en"])
        primary_source_url = validate_https_url(artifact["explorerUrl"])
        lab_url = validate_https_url(f"{SITE_BASE_URL}/?lang=en&artifact={art_id}#artifact-lab")

        row = {
            "id": art_id,
            "index": int(artifact["index"]),
            "txid": decoded["txid"],
            "wtxid": decoded["wtxid"],
            "raw_hex_sha256": decoded["raw_hex_sha256"],
            "block_height": block_height,
            "block_hash": block_hash,
            "date_utc": date_utc,
            "checked_date_utc": checked_date_utc,
            "version": decoded["version"],
            "is_coinbase": decoded["is_coinbase"],
            "is_segwit": decoded["is_segwit"],
            "raw_byte_size": decoded["raw_byte_size"],
            "base_byte_size": decoded["base_byte_size"],
            "weight_wu": decoded["weight_wu"],
            "vsize_vb": decoded["vsize_vb"],
            "input_count": decoded["input_count"],
            "output_count": decoded["output_count"],
            "total_output_sats": str(decoded["total_output_sats"]),
            "total_output_btc": decoded["total_output_btc"],
            "locktime": decoded["locktime"],
            "era": str(artifact["era"]),
            "chapter_id": int(chapter_id),
            "story_slug": story_slug,
            "story_url_en": story_url_en,
            "story_url_zh": story_url_zh,
            "lab_url": lab_url,
            "primary_source_url": primary_source_url,
            "title_en": str(artifact["title"]["en"]),
            "title_zh": str(artifact["title"]["zh"]),
            "tag_en": str(artifact["tag"]["en"]),
            "tag_zh": str(artifact["tag"]["zh"]),
            "license": LICENSE_NAME,
            "license_url": LICENSE_URL,
        }
        rows.append(row)

    total_output_sats_sum = sum(int(r["total_output_sats"]) for r in rows)
    dates = sorted(r["date_utc"] for r in rows)

    return {
        "schema_version": SCHEMA_VERSION,
        "dataset_id": DATASET_ID,
        "title": "Stories about Bitcoin — Verified Historic Mainnet Transactions",
        "description": (
            "Machine-readable dataset of cryptographically verified Bitcoin mainnet "
            "historic transactions derived directly from untruncated raw wire hex."
        ),
        "canonical_url": DATASET_URL_HTML,
        "source_repository": REPO_URL,
        "source_fixture": SOURCE_FIXTURE_REL,
        "verification_method": VERIFICATION_METHOD,
        "timestamp_note": TIMESTAMP_NOTE,
        "exclusions_note": EXCLUSIONS_NOTE,
        "checked_date_utc": checked_date_utc,
        "license": LICENSE_NAME,
        "license_url": LICENSE_URL,
        "dataset_urls": {
            "json": DATASET_URL_JSON,
            "csv": DATASET_URL_CSV,
            "html_table": DATASET_URL_HTML,
            "datapackage": DATASET_URL_DATAPACKAGE,
            "llms_txt": LLMS_TXT_URL,
        },
        "row_count": len(rows),
        "summary": {
            "total_verified_txs": len(rows),
            "segwit_tx_count": sum(1 for r in rows if r["is_segwit"]),
            "legacy_tx_count": sum(1 for r in rows if not r["is_segwit"]),
            "coinbase_tx_count": sum(1 for r in rows if r["is_coinbase"]),
            "total_inputs": sum(r["input_count"] for r in rows),
            "total_outputs": sum(r["output_count"] for r in rows),
            "total_raw_bytes": sum(r["raw_byte_size"] for r in rows),
            "total_output_sats": str(total_output_sats_sum),
            "total_output_btc": _format_sats_to_btc(total_output_sats_sum),
            "earliest_date_utc": dates[0],
            "latest_date_utc": dates[-1],
        },
        "transactions": rows,
    }


def render_json(payload: dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, indent=2) + "\n"


def render_csv(payload: dict[str, Any]) -> str:
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n", quoting=csv.QUOTE_MINIMAL)
    writer.writerow(CSV_COLUMNS)
    for row in payload["transactions"]:
        writer.writerow([sanitize_csv_cell(row[col]) for col in CSV_COLUMNS])
    return buf.getvalue()


def _esc(value: Any) -> str:
    return html.escape(str(value), quote=True)


def _esc_url(url: str) -> str:
    """Validate strict HTTPS scheme/authority (rejecting javascript:/data:/vbscript:////) then HTML-escape."""
    return html.escape(validate_https_url(url), quote=True)


def render_html_citation_table(payload: dict[str, Any], json_sha256: str, csv_sha256: str) -> str:
    s = payload["summary"]
    checked = _esc(payload["checked_date_utc"])
    row_html_parts: list[str] = []
    for row in payload["transactions"]:
        txid = _esc(row["txid"])
        wtxid = _esc(row["wtxid"])
        wtxid_line = (
            f'<div class="sub">wTxID: <code>{wtxid}</code></div>'
            if row["wtxid"] != row["txid"]
            else '<div class="sub">wTxID = TxID (legacy)</div>'
        )
        raw_sha_prefix = _esc(str(row["raw_hex_sha256"])[:16])
        story_url = _esc_url(row["story_url_en"])
        primary_url = _esc_url(row["primary_source_url"])
        lab_url = _esc_url(row["lab_url"])
        row_html_parts.append(
            "          <tr>\n"
            f'            <td><strong>{_esc(row["index"])}</strong></td>\n'
            f'            <td><div><strong>{_esc(row["title_en"])}</strong></div>'
            f'<div class="sub"><code>{_esc(row["id"])}</code> · {_esc(row["tag_en"])}</div></td>\n'
            f'            <td><code>{_esc(row["date_utc"])}</code>'
            f'<div class="sub">checked {_esc(row["checked_date_utc"])}</div></td>\n'
            f'            <td><code>#{row["block_height"]:,}</code>'
            f'<div class="sub"><code>{_esc(str(row["block_hash"])[:16])}…</code></div></td>\n'
            f'            <td class="mono-col"><code>{txid}</code>{wtxid_line}'
            f'<div class="sub">SHA-256(raw): <code>{raw_sha_prefix}…</code></div></td>\n'
            f'            <td class="num"><code>{row["raw_byte_size"]:,}</code> B'
            f'<div class="sub">{row["weight_wu"]:,} WU · {row["vsize_vb"]:,} vB</div></td>\n'
            f'            <td class="num"><code>{_esc(row["input_count"])}</code> / '
            f'<code>{_esc(row["output_count"])}</code></td>\n'
            f'            <td class="num"><code>{_esc(row["total_output_sats"])}</code> sats'
            f'<div class="sub">{_esc(row["total_output_btc"])} BTC</div></td>\n'
            f'            <td><a href="{story_url}"><code>{_esc(row["story_slug"])}</code></a>'
            f'<div class="sub"><a href="{lab_url}">Byte Lab</a></div></td>\n'
            f'            <td><a href="{primary_url}">mempool.space</a></td>\n'
            "          </tr>"
        )

    rows_block = "\n".join(row_html_parts)
    json_url = _esc_url(payload["dataset_urls"]["json"])
    csv_url = _esc_url(payload["dataset_urls"]["csv"])
    html_url = _esc_url(payload["dataset_urls"]["html_table"])
    datapackage_url = _esc_url(payload["dataset_urls"]["datapackage"])
    llms_url = _esc_url(payload["dataset_urls"]["llms_txt"])
    license_url = _esc_url(payload["license_url"])
    repo_url = _esc_url(payload["source_repository"])

    return (
        "<!doctype html>\n"
        '<html lang="en">\n'
        "  <head>\n"
        '    <meta charset="UTF-8" />\n'
        '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n'
        f"    <title>{_esc(payload['title'])} — Primary-Source Dataset</title>\n"
        f'    <meta name="description" content="{_esc(payload["description"])}" />\n'
        f'    <link rel="canonical" href="{html_url}" />\n'
        f'    <link rel="alternate" type="application/json" title="Historic Bitcoin Transactions (JSON)" href="{json_url}" />\n'
        f'    <link rel="alternate" type="text/csv" title="Historic Bitcoin Transactions (CSV)" href="{csv_url}" />\n'
        f'    <link rel="alternate" type="application/json" title="Frictionless Data Package (datapackage.json)" href="{datapackage_url}" />\n'
        f'    <link rel="alternate" type="text/markdown" title="llms.txt agent index" href="{llms_url}" />\n'
        "    <style>\n"
        "      :root { color-scheme: light dark; --bg: #fffbf0; --surface: #ffffff; --ink: #2b1d0e; "
        "--muted: #6e5840; --border: #e2d4be; --accent: #c96a04; --code-bg: #f6efe2; }\n"
        "      @media (prefers-color-scheme: dark) {\n"
        "        :root { --bg: #0f172a; --surface: #1e293b; --ink: #f8fafc; --muted: #94a3b8; "
        "--border: #334155; --accent: #f59e0b; --code-bg: #0b1220; }\n"
        "      }\n"
        "      * { box-sizing: border-box; }\n"
        "      body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; "
        "background: var(--bg); color: var(--ink); line-height: 1.5; padding: 24px 16px 48px; }\n"
        "      main { max-width: 1280px; margin: 0 auto; }\n"
        "      h1 { font-size: 1.75rem; margin: 0 0 8px; line-height: 1.25; }\n"
        "      h2 { font-size: 1.15rem; margin: 28px 0 8px; }\n"
        "      p, li { max-width: 82ch; }\n"
        "      a { color: var(--accent); text-decoration: none; }\n"
        "      a:hover { text-decoration: underline; }\n"
        "      code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85em; "
        "background: var(--code-bg); padding: 1px 4px; border-radius: 4px; word-break: break-all; }\n"
        "      .meta { background: var(--surface); border: 1px solid var(--border); border-radius: 10px; "
        "padding: 16px 20px; margin: 16px 0 20px; }\n"
        "      .links { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }\n"
        "      .pill { display: inline-block; padding: 6px 12px; border-radius: 999px; "
        "border: 1px solid var(--border); background: var(--code-bg); font-weight: 600; font-size: 0.875rem; }\n"
        "      .table-wrap { overflow-x: auto; background: var(--surface); border: 1px solid var(--border); "
        "border-radius: 10px; }\n"
        "      table { width: 100%; border-collapse: collapse; min-width: 980px; font-size: 0.875rem; }\n"
        "      th, td { text-align: left; vertical-align: top; padding: 10px 12px; border-bottom: 1px solid var(--border); }\n"
        "      th { background: var(--code-bg); font-weight: 700; white-space: nowrap; }\n"
        "      tbody tr:last-child td { border-bottom: none; }\n"
        "      .num { text-align: right; white-space: nowrap; }\n"
        "      .sub { font-size: 0.78rem; color: var(--muted); margin-top: 3px; }\n"
        "      .mono-col { max-width: 310px; }\n"
        "      footer { margin-top: 28px; font-size: 0.85rem; color: var(--muted); }\n"
        "    </style>\n"
        "  </head>\n"
        "  <body>\n"
        "    <main>\n"
        f"      <h1>{_esc(payload['title'])}</h1>\n"
        f"      <p>Static, zero-JavaScript citation table of <strong>{_esc(s['total_verified_txs'])} cryptographically verified "
        f"Bitcoin mainnet transactions</strong> ({_esc(s['earliest_date_utc'])} to {_esc(s['latest_date_utc'])}), "
        f"totaling <code>{s['total_raw_bytes']:,}</code> raw bytes, <code>{_esc(s['total_inputs'])}</code> inputs, "
        f"<code>{_esc(s['total_outputs'])}</code> outputs, and <code>{_esc(s['total_output_sats'])}</code> output satoshis "
        f"({_esc(s['total_output_btc'])} BTC). Last verified (UTC): <code>{checked}</code>.</p>\n"
        '      <section class="meta" aria-label="Methodology and downloads">\n'
        "        <h2>Methodology, Scope &amp; Downloads</h2>\n"
        f"        <p>{_esc(payload['verification_method'])}</p>\n"
        f"        <p><strong>Timestamp note:</strong> {_esc(payload['timestamp_note'])}</p>\n"
        f"        <p><strong>What this dataset is not:</strong> {_esc(payload['exclusions_note'])}</p>\n"
        f'        <p><strong>License:</strong> Dataset <a href="{license_url}">{_esc(payload["license"])}</a> '
        f'(schema <code>{_esc(payload["schema_version"])}</code>); source fixture '
        f'<code>{_esc(payload["source_fixture"])}</code>.</p>\n'
        '        <div class="links">\n'
        f'          <a class="pill" href="{json_url}">Download JSON</a>\n'
        f'          <a class="pill" href="{csv_url}">Download CSV (RFC 4180)</a>\n'
        f'          <a class="pill" href="{datapackage_url}">Data Package (datapackage.json)</a>\n'
        f'          <a class="pill" href="{llms_url}">llms.txt Index</a>\n'
        f'          <a class="pill" href="{_esc_url(SITE_BASE_URL + "/#artifact-lab")}">Interactive Byte Decoder Lab</a>\n'
        f'          <a class="pill" href="{repo_url}">Source Repository</a>\n'
        "        </div>\n"
        "      </section>\n"
        '      <h2>Verified Mainnet Transaction Table</h2>\n'
        f'      <p>Every row below matches <code>bitcoin-historic-txs.json</code> and '
        f'<code>bitcoin-historic-txs.csv</code> row-for-row ({_esc(s["legacy_tx_count"])} legacy, '
        f'{_esc(s["segwit_tx_count"])} SegWit, {_esc(s["coinbase_tx_count"])} coinbase). The CSV export '
        'applies CWE-1236 spreadsheet formula neutralization (prefixing leading '
        '<code>=</code>, <code>+</code>, <code>-</code>, <code>@</code>, tab, CR, or LF '
        'with <code>\'</code>); because none of the current rows begin with a formula trigger, '
        'CSV and JSON values currently match verbatim.</p>\n'
        '      <div class="table-wrap">\n'
        "        <table>\n"
        "          <thead>\n"
        "            <tr>\n"
        "              <th>#</th>\n"
        "              <th>Artifact</th>\n"
        "              <th>Date (UTC)</th>\n"
        "              <th>Block</th>\n"
        "              <th>Canonical TxID / Checksum</th>\n"
        "              <th>Size / Weight</th>\n"
        "              <th>In / Out</th>\n"
        "              <th>Total Output</th>\n"
        "              <th>Story Slug</th>\n"
        "              <th>Source</th>\n"
        "            </tr>\n"
        "          </thead>\n"
        "          <tbody>\n"
        f"{rows_block}\n"
        "          </tbody>\n"
        "        </table>\n"
        "      </div>\n"
        "      <h2>File Checksums (SHA-256)</h2>\n"
        "      <ul>\n"
        f"        <li><code>bitcoin-historic-txs.json</code>: <code>{_esc(json_sha256)}</code></li>\n"
        f"        <li><code>bitcoin-historic-txs.csv</code>: <code>{_esc(csv_sha256)}</code></li>\n"
        "      </ul>\n"
        "      <footer>\n"
        f'        Generated deterministically by <code>scripts/export_historic_txs.py</code> · '
        f'Verified UTC date <code>{checked}</code> · <a href="{license_url}">{_esc(payload["license"])}</a>.\n'
        "      </footer>\n"
        "    </main>\n"
        "  </body>\n"
        "</html>\n"
    )


def build_datapackage_payload(
    payload: dict[str, Any],
    json_bytes: bytes,
    csv_bytes: bytes,
    html_bytes: bytes,
    json_sha256: str,
    csv_sha256: str,
    html_sha256: str,
) -> dict[str, Any]:
    """Build a deterministic Frictionless Data Package descriptor for the dataset pack."""
    if [f["name"] for f in CSV_TABLE_SCHEMA_FIELDS] != CSV_COLUMNS:
        raise ValueError("CSV_TABLE_SCHEMA_FIELDS out of sync with CSV_COLUMNS")

    row_count = int(payload["row_count"])
    checked = str(payload["checked_date_utc"])
    dt.date.fromisoformat(checked)

    json_url = validate_https_url(payload["dataset_urls"]["json"])
    csv_url = validate_https_url(payload["dataset_urls"]["csv"])
    html_url = validate_https_url(payload["dataset_urls"]["html_table"])
    datapackage_url = validate_https_url(payload["dataset_urls"]["datapackage"])
    license_url = validate_https_url(payload["license_url"])
    homepage_url = validate_https_url(f"{SITE_BASE_URL}/")
    source_fixture_url = validate_https_url(f"{REPO_URL}/blob/main/{SOURCE_FIXTURE_REL}")

    canonical_licenses = [
        {
            "name": SPDX_LICENSE_ID,
            "title": LICENSE_FULL_TITLE,
            "path": license_url,
        }
    ]

    return {
        "$schema": validate_https_url(DATAPACKAGE_SCHEMA_URL),
        "profile": "data-package",
        "name": DATASET_ID,
        "id": datapackage_url,
        "title": payload["title"],
        "description": payload["description"],
        "version": payload["schema_version"],
        "homepage": homepage_url,
        "checked_date_utc": checked,
        "licenses": canonical_licenses,
        "row_count": row_count,
        "keywords": [
            "bitcoin",
            "mainnet",
            "transactions",
            "raw-tx",
            "sha256d",
            "segwit",
            "taproot",
            "runes",
            "ordinals",
            "primary-source",
        ],
        "sources": [
            {
                "title": "Stories about Bitcoin — Canonical Mainnet Raw Transaction Fixtures",
                "path": source_fixture_url,
            }
        ],
        "resources": [
            {
                "name": "bitcoin-historic-txs-json",
                "title": "Verified Historic Bitcoin Mainnet Transactions (JSON)",
                "description": (
                    "Structured JSON dataset envelope with summary totals, verification "
                    "methodology, and cryptographically verified mainnet transaction records."
                ),
                "path": "bitcoin-historic-txs.json",
                "url": json_url,
                "format": "json",
                "mediatype": "application/json",
                "encoding": "utf-8",
                "bytes": len(json_bytes),
                "hash": f"sha256:{json_sha256}",
                "row_count": row_count,
                "licenses": canonical_licenses,
                "checked_date_utc": checked,
            },
            {
                "name": "bitcoin-historic-txs-csv",
                "profile": "tabular-data-resource",
                "title": "Verified Historic Bitcoin Mainnet Transactions (CSV, RFC 4180)",
                "description": (
                    "RFC 4180 CRLF CSV export derived row-and-column 1:1 from "
                    "bitcoin-historic-txs.json with CWE-1236 spreadsheet formula-injection "
                    "neutralization (any string cell starting with =, +, -, @, tab, CR, or LF — "
                    "including after leading whitespace — is prefixed with a single quote '; "
                    "NUL bytes are rejected). Because the current 7 rows contain zero formula-"
                    "trigger prefixes, CSV cell values currently match bitcoin-historic-txs.json verbatim."
                ),
                "path": "bitcoin-historic-txs.csv",
                "url": csv_url,
                "format": "csv",
                "mediatype": "text/csv",
                "encoding": "utf-8",
                "bytes": len(csv_bytes),
                "hash": f"sha256:{csv_sha256}",
                "row_count": row_count,
                "licenses": canonical_licenses,
                "checked_date_utc": checked,
                "dialect": {
                    "delimiter": ",",
                    "lineTerminator": "\r\n",
                    "quoteChar": '"',
                    "doubleQuote": True,
                    "header": True,
                },
                "schema": {
                    "fields": CSV_TABLE_SCHEMA_FIELDS,
                    "primaryKey": "id",
                },
            },
            {
                "name": "bitcoin-historic-txs-html",
                "title": "Verified Historic Bitcoin Mainnet Transactions (Static HTML Citation Table)",
                "description": (
                    "Zero-JavaScript semantic HTML5 citation table rendering the same "
                    "cryptographically verified records as bitcoin-historic-txs.json and "
                    "bitcoin-historic-txs.csv."
                ),
                "path": "bitcoin-historic-txs.html",
                "url": html_url,
                "format": "html",
                "mediatype": "text/html",
                "encoding": "utf-8",
                "bytes": len(html_bytes),
                "hash": f"sha256:{html_sha256}",
                "row_count": row_count,
                "licenses": canonical_licenses,
                "checked_date_utc": checked,
            },
        ],
    }


def render_datapackage_json(datapackage: dict[str, Any]) -> str:
    return json.dumps(datapackage, ensure_ascii=False, indent=2) + "\n"


def render_llms_txt(
    payload: dict[str, Any],
    json_bytes: bytes,
    csv_bytes: bytes,
    html_bytes: bytes,
    datapackage_bytes: bytes,
    json_sha256: str,
    csv_sha256: str,
    html_sha256: str,
    datapackage_sha256: str,
) -> str:
    s = payload["summary"]
    tx_lines = "\n".join(
        f"- #{row['index']} {row['title_en']} (Block #{row['block_height']}, {row['date_utc']}): "
        f"`{row['txid']}` — {row['raw_byte_size']} B, {row['input_count']} in / {row['output_count']} out, "
        f"{row['total_output_sats']} sats ([explorer]({row['primary_source_url']}), "
        f"[story]({row['story_url_en']}))"
        for row in payload["transactions"]
    )
    return (
        "# Stories about Bitcoin\n\n"
        "> Open-source bilingual (ZH/EN) literary history of Bitcoin (1976-2025, 39 chapters) paired with "
        f"{s['total_verified_txs']} cryptographically verified Bitcoin mainnet raw transactions.\n\n"
        f"Checked date (UTC): {payload['checked_date_utc']}. "
        f"Dataset license: [{LICENSE_NAME}]({LICENSE_URL}) (`{SPDX_LICENSE_ID}`). "
        f"Book prose license: [{BOOK_LICENSE_NAME}]({BOOK_LICENSE_URL}). Code license: {CODE_LICENSE_NAME}. "
        "Note: This file is a navigation index for coding agents, not a search-ranking claim.\n\n"
        "## Primary-Source Datasets\n\n"
        f"- [Frictionless Data Package (`datapackage.json`)]({DATASET_URL_DATAPACKAGE}): "
        f"3 resources (JSON, CSV, HTML), {len(datapackage_bytes)} bytes, SHA-256 `{datapackage_sha256}`, "
        f"SPDX `{SPDX_LICENSE_ID}`\n"
        f"- [Verified Historic Bitcoin Transactions (JSON)]({DATASET_URL_JSON}): "
        f"{s['total_verified_txs']} rows, {len(json_bytes)} bytes, SHA-256 `{json_sha256}`\n"
        f"- [Verified Historic Bitcoin Transactions (CSV, RFC 4180)]({DATASET_URL_CSV}): "
        f"{s['total_verified_txs']} rows, {len(csv_bytes)} bytes, SHA-256 `{csv_sha256}`\n"
        f"- [Static Zero-JS HTML Citation Table]({DATASET_URL_HTML}): "
        f"{s['total_verified_txs']} rows, {len(html_bytes)} bytes, SHA-256 `{html_sha256}` — "
        "Full HTML table readable with JavaScript disabled, with checksums and methodology\n"
        f"- [Interactive Byte Decoder Lab]({SITE_BASE_URL}/#artifact-lab): "
        "Browser-side SHA-256d verifier and byte-range inspector for all 7 canonical artifacts\n\n"
        "## Methodology & Scope\n\n"
        f"- Source fixture: `{SOURCE_FIXTURE_REL}` (untruncated raw Bitcoin wire hex)\n"
        f"- Generator/verifier: `scripts/export_historic_txs.py --check` ({VERIFICATION_METHOD})\n"
        f"- Timestamp precision: {TIMESTAMP_NOTE}\n"
        f"- Exclusions: {EXCLUSIONS_NOTE}\n\n"
        "## Verified Mainnet Transactions\n\n"
        f"{tx_lines}\n\n"
        "## Book Editions & Feeds\n\n"
        f"- [Chinese Edition (39 chapters)]({SITE_BASE_URL}/zh/)\n"
        f"- [English Edition (39 chapters)]({SITE_BASE_URL}/en/)\n"
        f"- [RSS Feed (ZH)]({SITE_BASE_URL}/feed.xml)\n"
        f"- [RSS Feed (EN)]({SITE_BASE_URL}/feed-en.xml)\n"
        f"- [Sitemap]({SITE_BASE_URL}/sitemap.xml)\n"
        f"- [GitHub Repository]({REPO_URL})\n"
    )


def generate_outputs(
    artifacts_js: Path = ARTIFACTS_JS,
    chapters_js: Path = sync_site_feeds.CHAPTERS_JS,
    checked_date_utc: str = CHECKED_DATE_UTC,
) -> dict[str, bytes]:
    """Generate deterministic UTF-8 byte payloads keyed by path relative to PUBLIC_DIR."""
    payload = build_dataset_payload(
        artifacts_js=artifacts_js,
        chapters_js=chapters_js,
        checked_date_utc=checked_date_utc,
    )
    json_bytes = render_json(payload).encode("utf-8")
    csv_bytes = render_csv(payload).encode("utf-8")
    json_sha256 = hashlib.sha256(json_bytes).hexdigest()
    csv_sha256 = hashlib.sha256(csv_bytes).hexdigest()
    html_bytes = render_html_citation_table(payload, json_sha256, csv_sha256).encode("utf-8")
    html_sha256 = hashlib.sha256(html_bytes).hexdigest()
    datapackage = build_datapackage_payload(
        payload=payload,
        json_bytes=json_bytes,
        csv_bytes=csv_bytes,
        html_bytes=html_bytes,
        json_sha256=json_sha256,
        csv_sha256=csv_sha256,
        html_sha256=html_sha256,
    )
    datapackage_bytes = render_datapackage_json(datapackage).encode("utf-8")
    datapackage_sha256 = hashlib.sha256(datapackage_bytes).hexdigest()
    llms_bytes = render_llms_txt(
        payload=payload,
        json_bytes=json_bytes,
        csv_bytes=csv_bytes,
        html_bytes=html_bytes,
        datapackage_bytes=datapackage_bytes,
        json_sha256=json_sha256,
        csv_sha256=csv_sha256,
        html_sha256=html_sha256,
        datapackage_sha256=datapackage_sha256,
    ).encode("utf-8")
    return {
        "data/bitcoin-historic-txs.json": json_bytes,
        "data/bitcoin-historic-txs.csv": csv_bytes,
        "data/bitcoin-historic-txs.html": html_bytes,
        "data/datapackage.json": datapackage_bytes,
        "llms.txt": llms_bytes,
    }


INDEX_HTML_PATH = REPO_ROOT / "new-website" / "index.html"
STATIC_GEO_START_MARKER = "<!-- BEGIN:STATIC_GEO_FALLBACK -->"
STATIC_GEO_END_MARKER = "<!-- END:STATIC_GEO_FALLBACK -->"


def render_index_geo_fallback(
    payload: dict[str, Any],
    chapters: list[dict[str, Any]],
) -> str:
    """Render deterministic first-byte semantic HTML inside #root for non-JS crawlers."""
    s = payload["summary"]
    checked = _esc(payload["checked_date_utc"])
    site_home = _esc_url(f"{SITE_BASE_URL}/")
    zh_home = _esc_url(f"{SITE_BASE_URL}/zh/")
    en_home = _esc_url(f"{SITE_BASE_URL}/en/")
    json_url = _esc_url(payload["dataset_urls"]["json"])
    csv_url = _esc_url(payload["dataset_urls"]["csv"])
    html_url = _esc_url(payload["dataset_urls"]["html_table"])
    dp_url = _esc_url(payload["dataset_urls"]["datapackage"])
    llms_url = _esc_url(payload["dataset_urls"]["llms_txt"])
    feed_zh_url = _esc_url(f"{SITE_BASE_URL}/feed.xml")
    feed_en_url = _esc_url(f"{SITE_BASE_URL}/feed-en.xml")
    sitemap_url = _esc_url(f"{SITE_BASE_URL}/sitemap.xml")
    repo_url = _esc_url(payload["source_repository"])

    tx_rows = "\n".join(
        "            <tr>\n"
        f"              <td>{_esc(r['index'])}</td>\n"
        f"              <td>{_esc(r['title_en'])}</td>\n"
        f"              <td><code>{_esc(r['date_utc'])}</code></td>\n"
        f"              <td><code>#{r['block_height']:,}</code></td>\n"
        f"              <td><code>{_esc(r['txid'])}</code></td>\n"
        f"              <td><code>{r['raw_byte_size']:,}</code> B</td>\n"
        f"              <td><code>{_esc(r['total_output_btc'])}</code> BTC</td>\n"
        f'              <td><a href="{_esc_url(r["story_url_en"])}">Story</a> · '
        f'<a href="{_esc_url(r["primary_source_url"])}">mempool.space</a></td>\n'
        "            </tr>"
        for r in payload["transactions"]
    )

    en_chapter_items = "\n".join(
        f'            <li><a href="{_esc_url(SITE_BASE_URL + sync_site_feeds.encode_url_path(ch["link_en"]))}">'
        f'{_esc(ch["title_en"])}</a></li>'
        for ch in chapters
    )
    zh_chapter_items = "\n".join(
        f'            <li><a href="{_esc_url(SITE_BASE_URL + sync_site_feeds.encode_url_path(ch["link_zh"]))}">'
        f'{_esc(ch["title_zh"])}</a></li>'
        for ch in chapters
    )

    return (
        f"      {STATIC_GEO_START_MARKER}\n"
        '      <main class="geo-static-shell">\n'
        "        <header>\n"
        '          <h1><a href="' + site_home + '">比特币那些事儿 | Stories about Bitcoin</a></h1>\n'
        "          <p>An open-source bilingual (Chinese &amp; English) literary history of Bitcoin "
        f"spanning 1976 to 2025 across {len(chapters)} chapters and 9 historical periods — from "
        "Friedrich Hayek's currency denationalization and early cypherpunk cryptography to "
        "Satoshi Nakamoto's Genesis Block, SegWit, Taproot, Lightning, Ordinals, Runes, spot ETFs, "
        "and the $100,000 milestone. Book prose is licensed under CC BY-SA 4.0, the verified primary-"
        f"source transaction dataset is licensed under {_esc(payload['license'])} "
        f"(<code>{_esc(SPDX_LICENSE_ID)}</code>), and website source code is MIT-licensed.</p>\n"
        '          <nav aria-label="Primary reading and dataset links">\n'
        f'            <a href="{zh_home}">中文版电子书 ({len(chapters)} 章)</a> ·\n'
        f'            <a href="{en_home}">English Edition ({len(chapters)} Chapters)</a> ·\n'
        f'            <a href="{html_url}">Verified Historic Transactions Table (HTML)</a> ·\n'
        f'            <a href="{json_url}">JSON Dataset</a> ·\n'
        f'            <a href="{csv_url}">CSV (RFC 4180)</a> ·\n'
        f'            <a href="{dp_url}">datapackage.json</a> ·\n'
        f'            <a href="{llms_url}">llms.txt</a> ·\n'
        f'            <a href="{feed_zh_url}">RSS (ZH)</a> ·\n'
        f'            <a href="{feed_en_url}">RSS (EN)</a> ·\n'
        f'            <a href="{sitemap_url}">Sitemap</a> ·\n'
        f'            <a href="{repo_url}">GitHub</a>\n'
        "          </nav>\n"
        "        </header>\n"
        "        <section aria-label=\"Verified Historic Mainnet Transactions\">\n"
        f"          <h2>Verified Historic Bitcoin Mainnet Transactions ({_esc(s['total_verified_txs'])} Primary-Source Artifacts)</h2>\n"
        f"          <p>Every TxID, wTxID, byte length, BIP-141 weight, and exact integer satoshi "
        "output below is cryptographically SHA-256d verified directly from untruncated raw Bitcoin "
        f"wire hex ({s['total_raw_bytes']:,} total bytes, {_esc(s['total_inputs'])} inputs, "
        f"{_esc(s['total_outputs'])} outputs, {_esc(s['total_output_btc'])} BTC across "
        f"{_esc(s['earliest_date_utc'])} to {_esc(s['latest_date_utc'])}; verified UTC {checked}). "
        f'See the full <a href="{html_url}">zero-JavaScript citation table</a> with checksums and '
        "methodology.</p>\n"
        "          <table>\n"
        "            <thead>\n"
        "              <tr>\n"
        "                <th>#</th>\n"
        "                <th>Artifact</th>\n"
        "                <th>Date (UTC)</th>\n"
        "                <th>Block</th>\n"
        "                <th>Canonical TxID</th>\n"
        "                <th>Raw Size</th>\n"
        "                <th>Total Output</th>\n"
        "                <th>Links</th>\n"
        "              </tr>\n"
        "            </thead>\n"
        "            <tbody>\n"
        f"{tx_rows}\n"
        "            </tbody>\n"
        "          </table>\n"
        "        </section>\n"
        '        <section aria-label="Complete Bilingual Chapter Directory">\n'
        f"          <h2>English Chapters ({len(chapters)})</h2>\n"
        "          <ol>\n"
        f"{en_chapter_items}\n"
        "          </ol>\n"
        f"          <h2>中文目录 ({len(chapters)} 章)</h2>\n"
        "          <ol>\n"
        f"{zh_chapter_items}\n"
        "          </ol>\n"
        "        </section>\n"
        "      </main>\n"
        f"      {STATIC_GEO_END_MARKER}"
    )


def sync_index_html_fallback(
    index_path: Path = INDEX_HTML_PATH,
    artifacts_js: Path = ARTIFACTS_JS,
    chapters_js: Path = sync_site_feeds.CHAPTERS_JS,
    checked_date_utc: str = CHECKED_DATE_UTC,
    check_only: bool = False,
) -> tuple[bool, str]:
    """Update or check the deterministic static GEO fallback block inside new-website/index.html."""
    payload = build_dataset_payload(
        artifacts_js=artifacts_js,
        chapters_js=chapters_js,
        checked_date_utc=checked_date_utc,
    )
    chapters = sync_site_feeds.parse_chapters_js(chapters_js)
    expected_block = render_index_geo_fallback(payload, chapters)

    current_html = index_path.read_text(encoding="utf-8")
    if (
        current_html.count(STATIC_GEO_START_MARKER) != 1
        or current_html.count(STATIC_GEO_END_MARKER) != 1
    ):
        raise ValueError(
            f"Expected exactly 1 {STATIC_GEO_START_MARKER} and 1 {STATIC_GEO_END_MARKER} marker in {index_path}"
        )
    start_idx = current_html.find(STATIC_GEO_START_MARKER)
    end_idx = current_html.find(STATIC_GEO_END_MARKER)
    if end_idx < start_idx:
        raise ValueError(
            f"Invalid marker order ({STATIC_GEO_START_MARKER} after {STATIC_GEO_END_MARKER}) in {index_path}"
        )

    line_start = current_html.rfind("\n", 0, start_idx)
    replace_start = line_start + 1 if line_start != -1 else start_idx
    replace_end = end_idx + len(STATIC_GEO_END_MARKER)
    updated_html = current_html[:replace_start] + expected_block + current_html[replace_end:]

    if check_only:
        if current_html != updated_html:
            return False, f"DRIFT: {index_path} static GEO fallback out of sync"
        return True, f"INDEX GEO FALLBACK OK: {index_path}"

    index_path.write_text(updated_html, encoding="utf-8")
    return True, f"SYNCED static GEO fallback in {index_path}"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify generated files on disk match deterministic output byte-for-byte.",
    )
    parser.add_argument(
        "--public-dir",
        type=Path,
        default=PUBLIC_DIR,
        help="Target static public directory (defaults to new-website/public).",
    )
    parser.add_argument(
        "--sync-index",
        action="store_true",
        help="Also sync (or verify under --check) the static GEO fallback block in new-website/index.html.",
    )
    args = parser.parse_args(argv)

    outputs = generate_outputs()
    public_dir: Path = args.public_dir

    if args.check:
        mismatches: list[str] = []
        for rel_path, expected in outputs.items():
            target = public_dir / rel_path
            if not target.is_file():
                mismatches.append(f"MISSING: {target}")
                continue
            actual = target.read_bytes()
            if actual != expected:
                mismatches.append(
                    f"DRIFT: {target} (disk={len(actual)}B sha256={hashlib.sha256(actual).hexdigest()[:12]} "
                    f"!= expected={len(expected)}B sha256={hashlib.sha256(expected).hexdigest()[:12]})"
                )
        if args.sync_index:
            ok, msg = sync_index_html_fallback(check_only=True)
            if not ok:
                mismatches.append(msg)
        if mismatches:
            for line in mismatches:
                print(line, file=sys.stderr)
            return 1
        print(
            f"CHECK OK: {len(outputs)} files verified byte-for-byte in {public_dir} "
            f"(7 mainnet transactions SHA-256d verified)"
        )
        return 0

    for rel_path, content in outputs.items():
        target = public_dir / rel_path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    print(f"WROTE {len(outputs)} deterministic dataset files to {public_dir}")
    if args.sync_index:
        _, msg = sync_index_html_fallback(check_only=False)
        print(msg)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
