/**
 * Pure utilities for inspecting verified Bitcoin on-chain historical artifacts
 * (Genesis coinbase, historic block hashes, transaction IDs, CompactSize varints,
 * and raw Bitcoin Script / coinbase hex payloads).
 */

const MAX_HEX_CHARS = 524288; // 256 KiB byte cap to guard UI/CPU against malformed multi-MB pastes
const INVISIBLE_CODEPOINT_REGEX = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const HEX_CLEAN_RE = /^[0-9a-fA-F]+$/;
const EXPLORER_BAD_CHAR_RE = /[\s\p{Cc}\p{Cf}\\]/u;
const IPV4_HOST_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

const HEX_NIBBLE = new Int8Array(128).fill(-1);
const HEX_LOWER_CODE = new Int16Array(128).fill(-1);
for (let c = 48; c <= 57; c += 1) {
  HEX_NIBBLE[c] = c - 48;
  HEX_LOWER_CODE[c] = c;
}
for (let c = 65; c <= 70; c += 1) {
  HEX_NIBBLE[c] = c - 55;
  HEX_LOWER_CODE[c] = c + 32;
}
for (let c = 97; c <= 102; c += 1) {
  HEX_NIBBLE[c] = c - 87;
  HEX_LOWER_CODE[c] = c;
}

const BYTE_TO_HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const REV64_SCRATCH = new Array(64);

const SCRIPT_OPCODES = {
  0x00: 'OP_0',
  0x4f: 'OP_1NEGATE',
  0x51: 'OP_1',
  0x52: 'OP_2',
  0x53: 'OP_3',
  0x54: 'OP_4',
  0x55: 'OP_5',
  0x56: 'OP_6',
  0x57: 'OP_7',
  0x58: 'OP_8',
  0x59: 'OP_9',
  0x5a: 'OP_10',
  0x5b: 'OP_11',
  0x5c: 'OP_12',
  0x5d: 'OP_13',
  0x5e: 'OP_14',
  0x5f: 'OP_15',
  0x60: 'OP_16',
  0x61: 'OP_NOP',
  0x63: 'OP_IF',
  0x64: 'OP_NOTIF',
  0x67: 'OP_ELSE',
  0x68: 'OP_ENDIF',
  0x69: 'OP_VERIFY',
  0x6a: 'OP_RETURN',
  0x75: 'OP_DROP',
  0x76: 'OP_DUP',
  0x87: 'OP_EQUAL',
  0x88: 'OP_EQUALVERIFY',
  0xa6: 'OP_RIPEMD160',
  0xa7: 'OP_SHA1',
  0xa8: 'OP_SHA256',
  0xa9: 'OP_HASH160',
  0xaa: 'OP_HASH256',
  0xac: 'OP_CHECKSIG',
  0xad: 'OP_CHECKSIGVERIFY',
  0xae: 'OP_CHECKMULTISIG',
  0xaf: 'OP_CHECKMULTISIGVERIFY',
  0xb1: 'OP_CHECKLOCKTIMEVERIFY',
  0xb2: 'OP_CHECKSEQUENCEVERIFY',
  0xba: 'OP_CHECKSIGADD',
};

function normalizeHex(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length > MAX_HEX_CHARS * 2) return '';
  const cleaned = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (
    !cleaned ||
    cleaned.length > MAX_HEX_CHARS ||
    cleaned.length % 2 !== 0 ||
    !HEX_CLEAN_RE.test(cleaned)
  ) {
    return '';
  }
  return cleaned.toLowerCase();
}

function isAsciiWs(c) {
  return c === 32 || (c >= 9 && c <= 13);
}

function parseHexToBytesFast(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length > MAX_HEX_CHARS * 2) return null;
  let start = 0;
  let end = hex.length;
  // Fast trim leading/trailing ASCII whitespace ONLY (never strip NUL or C0 controls!)
  while (start < end && isAsciiWs(hex.charCodeAt(start))) start += 1;
  while (end > start && isAsciiWs(hex.charCodeAt(end - 1))) end -= 1;
  if (
    end - start >= 2 &&
    hex.charCodeAt(start) === 48 &&
    (hex.charCodeAt(start + 1) === 120 || hex.charCodeAt(start + 1) === 88)
  ) {
    start += 2;
  }
  const len = end - start;
  if (len > 0 && len <= MAX_HEX_CHARS && (len & 1) === 0) {
    const half = len >>> 1;
    const bytes = new Uint8Array(half);
    let ok = true;
    for (let i = 0, p = start; i < half; i += 1, p += 2) {
      const c1 = hex.charCodeAt(p);
      const c2 = hex.charCodeAt(p + 1);
      if (c1 >= 128 || c2 >= 128) {
        ok = false;
        break;
      }
      const n1 = HEX_NIBBLE[c1];
      const n2 = HEX_NIBBLE[c2];
      if ((n1 | n2) < 0) {
        ok = false;
        break;
      }
      bytes[i] = (n1 << 4) | n2;
    }
    if (ok) return bytes;
  }
  // Slow path: embedded whitespace or Unicode whitespace
  const cleaned = normalizeHex(hex);
  if (!cleaned) return null;
  const half = cleaned.length >>> 1;
  const bytes = new Uint8Array(half);
  for (let i = 0, p = 0; i < half; i += 1, p += 2) {
    bytes[i] = (HEX_NIBBLE[cleaned.charCodeAt(p)] << 4) | HEX_NIBBLE[cleaned.charCodeAt(p + 1)];
  }
  return bytes;
}

function bytesToHex(bytes) {
  const len = bytes.length;
  if (len === 0) return '';
  let out = '';
  for (let i = 0; i < len; i += 1) {
    out += BYTE_TO_HEX[bytes[i]];
  }
  return out;
}

function isSafePrintableCodePoint(cp) {
  // Fast safe ranges proven to contain zero Unicode Cc/Cf/Zl/Zp or noncharacters:
  // Latin/Greek/Cyrillic/Hebrew (0x00AE..0x05FF), Symbols/Math (0x2100..0x2FFF), CJK/Kana/Hangul (0x3000..0xD7FF)
  if (
    (cp >= 0x3000 && cp <= 0xd7ff) ||
    (cp >= 0x00ae && cp <= 0x05ff) ||
    (cp >= 0x2100 && cp <= 0x2fff)
  ) {
    return true;
  }
  if (
    cp < 0x20 ||
    cp === 0x7f ||
    (cp >= 0x80 && cp <= 0x9f) ||
    (cp >= 0xfdd0 && cp <= 0xfdef) ||
    (cp & 0xffff) === 0xfffe ||
    (cp & 0xffff) === 0xffff
  ) {
    return false;
  }
  return !INVISIBLE_CODEPOINT_REGEX.test(String.fromCodePoint(cp));
}

function decodeBytesWithStatus(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    return { text: '', hasReplacement: false };
  }

  const len = bytes.length;
  const codes = [];
  let output = '';
  let hasReplacement = false;
  let i = 0;

  while (i < len) {
    const b0 = bytes[i];

    // ASCII
    if (b0 < 0x80) {
      if (b0 >= 0x20 && b0 <= 0x7e) {
        codes.push(b0);
      } else {
        codes.push(0x00b7); // '·'
        hasReplacement = true;
      }
      i += 1;
    } else {
      // Determine expected UTF-8 byte length
      let seqLen = 0;
      let minCp = 0;
      let cp = 0;
      if (b0 >= 0xc2 && b0 <= 0xdf) {
        seqLen = 2;
        minCp = 0x80;
        cp = b0 & 0x1f;
      } else if (b0 >= 0xe0 && b0 <= 0xef) {
        seqLen = 3;
        minCp = 0x800;
        cp = b0 & 0x0f;
      } else if (b0 >= 0xf0 && b0 <= 0xf4) {
        seqLen = 4;
        minCp = 0x10000;
        cp = b0 & 0x07;
      }

      if (seqLen === 0 || i + seqLen > len) {
        codes.push(0x00b7);
        hasReplacement = true;
        i += 1;
      } else {
        let valid = true;
        for (let k = 1; k < seqLen; k += 1) {
          const bk = bytes[i + k];
          if ((bk & 0xc0) !== 0x80) {
            valid = false;
            break;
          }
          cp = (cp << 6) | (bk & 0x3f);
        }

        if (
          !valid ||
          cp < minCp ||
          cp > 0x10ffff ||
          (cp >= 0xd800 && cp <= 0xdfff)
        ) {
          codes.push(0x00b7);
          hasReplacement = true;
          i += 1;
        } else {
          if (isSafePrintableCodePoint(cp)) {
            if (cp <= 0xffff) {
              codes.push(cp);
            } else {
              const u = cp - 0x10000;
              codes.push(0xd800 | (u >> 10), 0xdc00 | (u & 0x3ff));
            }
          } else {
            codes.push(0x00b7);
            hasReplacement = true;
          }
          i += seqLen;
        }
      }
    }

    if (codes.length >= 4096) {
      output += String.fromCharCode.apply(null, codes);
      codes.length = 0;
    }
  }

  if (codes.length > 0) {
    output += String.fromCharCode.apply(null, codes);
  }

  return { text: output, hasReplacement };
}

/**
 * Decode raw bytes into readable UTF-8 / printable ASCII text,
 * replacing invalid UTF-8 bytes, control bytes, and invisible/bidi characters with '·'.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeBytesToReadableText(bytes) {
  return decodeBytesWithStatus(bytes).text;
}

/**
 * Decode a hex string into readable UTF-8 / printable ASCII text,
 * replacing non-printable control or invalid UTF-8 bytes with dots for archival inspection.
 * @param {string} hex
 * @returns {string}
 */
export function decodeHexToAscii(hex) {
  const bytes = parseHexToBytesFast(hex);
  if (!bytes) return '';
  return decodeBytesWithStatus(bytes).text;
}

/**
 * Reverse byte order of an even-length hex string (Bitcoin internal LE <-> RPC BE display order).
 * @param {string} hex
 * @returns {string}
 */
export function reverseHexByteOrder(hex) {
  if (typeof hex !== 'string' || hex.length === 0 || hex.length > MAX_HEX_CHARS * 2) return '';
  let start = 0;
  let end = hex.length;
  while (start < end && isAsciiWs(hex.charCodeAt(start))) start += 1;
  while (end > start && isAsciiWs(hex.charCodeAt(end - 1))) end -= 1;
  if (
    end - start >= 2 &&
    hex.charCodeAt(start) === 48 &&
    (hex.charCodeAt(start + 1) === 120 || hex.charCodeAt(start + 1) === 88)
  ) {
    start += 2;
  }
  const len = end - start;
  if (len === 64) {
    let ok = true;
    for (let p = end - 2, j = 0; p >= start; p -= 2, j += 2) {
      const c1 = hex.charCodeAt(p);
      const c2 = hex.charCodeAt(p + 1);
      if (c1 >= 128 || c2 >= 128) {
        ok = false;
        break;
      }
      const l1 = HEX_LOWER_CODE[c1];
      const l2 = HEX_LOWER_CODE[c2];
      if ((l1 | l2) < 0) {
        ok = false;
        break;
      }
      REV64_SCRATCH[j] = l1;
      REV64_SCRATCH[j + 1] = l2;
    }
    if (ok) return String.fromCharCode.apply(null, REV64_SCRATCH);
  }
  if (len > 0 && len <= MAX_HEX_CHARS && (len & 1) === 0) {
    let out = '';
    let ok = true;
    for (let p = end - 2; p >= start; p -= 2) {
      const c1 = hex.charCodeAt(p);
      const c2 = hex.charCodeAt(p + 1);
      if (c1 >= 128 || c2 >= 128) {
        ok = false;
        break;
      }
      const n1 = HEX_NIBBLE[c1];
      const n2 = HEX_NIBBLE[c2];
      if ((n1 | n2) < 0) {
        ok = false;
        break;
      }
      out += BYTE_TO_HEX[(n1 << 4) | n2];
    }
    if (ok) return out;
  }
  const cleaned = normalizeHex(hex);
  if (!cleaned) return '';
  let out = '';
  for (let p = cleaned.length - 2; p >= 0; p -= 2) {
    out += cleaned.slice(p, p + 2);
  }
  return out;
}

/**
 * Read a Bitcoin CompactSize unsigned integer (varint) from bytes at offset.
 * @param {Uint8Array} bytes
 * @param {number} [offset=0]
 * @returns {{ ok: boolean, value?: bigint, size?: number, canonical?: boolean, error?: string }}
 */
export function readCompactSize(bytes, offset = 0) {
  if (!(bytes instanceof Uint8Array) || !Number.isInteger(offset) || offset < 0 || offset >= bytes.length) {
    return { ok: false, error: 'Offset out of range for CompactSize varint.' };
  }

  const prefix = bytes[offset];
  if (prefix < 0xfd) {
    return { ok: true, value: BigInt(prefix), size: 1, canonical: true };
  }

  const extraBytes = prefix === 0xfd ? 2 : prefix === 0xfe ? 4 : 8;
  if (offset + 1 + extraBytes > bytes.length) {
    return { ok: false, error: `Truncated CompactSize varint (expected ${extraBytes} LE byte(s)).` };
  }

  let value = 0n;
  for (let i = 0; i < extraBytes; i += 1) {
    value |= BigInt(bytes[offset + 1 + i]) << BigInt(8 * i);
  }

  const minCanonical = prefix === 0xfd ? 0xfdn : prefix === 0xfe ? 0x10000n : 0x100000000n;
  return {
    ok: true,
    value,
    size: 1 + extraBytes,
    canonical: value >= minCanonical,
  };
}

/**
 * Disassemble a raw hex Bitcoin Script (scriptPubKey / OP_RETURN / scriptSig) safely.
 * @param {string} hex
 */
export function decodeBitcoinScriptHex(hex) {
  const bytes = parseHexToBytesFast(hex);
  if (!bytes) {
    return { ok: false, error: 'Invalid or empty hexadecimal Bitcoin script.' };
  }

  const tokens = [];
  const extractedTexts = [];
  let offset = 0;
  let truncated = false;

  while (offset < bytes.length) {
    const opcode = bytes[offset];
    offset += 1;

    if (opcode >= 0x01 && opcode <= 0x4b) {
      const len = opcode;
      const slice = bytes.subarray(offset, offset + len);
      if (slice.length < len) truncated = true;
      offset += slice.length;
      const decoded = decodeBytesWithStatus(slice);
      if (slice.length >= 4 && !decoded.hasReplacement) {
        extractedTexts.push(decoded.text);
      }
      tokens.push({
        kind: 'data',
        op: `OP_PUSHBYTES_${len}`,
        byteLength: slice.length,
        hex: bytesToHex(slice),
        text: decoded.text,
      });
    } else if (opcode === 0x4c || opcode === 0x4d || opcode === 0x4e) {
      const sizeBytes = opcode === 0x4c ? 1 : opcode === 0x4d ? 2 : 4;
      const opName =
        opcode === 0x4c ? 'OP_PUSHDATA1' : opcode === 0x4d ? 'OP_PUSHDATA2' : 'OP_PUSHDATA4';
      if (offset + sizeBytes > bytes.length) {
        truncated = true;
        tokens.push({
          kind: 'data',
          op: opName,
          byteLength: 0,
          hex: '',
          text: '',
          truncatedHeader: true,
        });
        break;
      }
      let len = 0;
      for (let i = 0; i < sizeBytes; i += 1) {
        len += bytes[offset + i] * 256 ** i;
      }
      offset += sizeBytes;
      const available = bytes.length - offset;
      const readLen = Math.min(len, available);
      if (readLen < len) truncated = true;
      const slice = bytes.subarray(offset, offset + readLen);
      offset += readLen;
      const decoded = decodeBytesWithStatus(slice);
      if (slice.length >= 4 && !decoded.hasReplacement) {
        extractedTexts.push(decoded.text);
      }
      tokens.push({
        kind: 'data',
        op: opName,
        byteLength: slice.length,
        declaredLength: len,
        hex: bytesToHex(slice),
        text: decoded.text,
      });
    } else {
      const hexByte = BYTE_TO_HEX[opcode];
      tokens.push({
        kind: 'opcode',
        op: SCRIPT_OPCODES[opcode] || `OP_UNKNOWN_0x${hexByte}`,
        opcodeHex: `0x${hexByte}`,
      });
    }
  }

  let scriptType = 'CUSTOM';
  if (tokens[0]?.op === 'OP_RETURN') {
    scriptType = 'OP_RETURN';
  } else if (!truncated) {
    if (
      tokens.length === 5 &&
      tokens[0].op === 'OP_DUP' &&
      tokens[1].op === 'OP_HASH160' &&
      tokens[2].kind === 'data' &&
      tokens[2].op === 'OP_PUSHBYTES_20' &&
      tokens[2].byteLength === 20 &&
      tokens[3].op === 'OP_EQUALVERIFY' &&
      tokens[4].op === 'OP_CHECKSIG'
    ) {
      scriptType = 'P2PKH';
    } else if (
      tokens.length === 3 &&
      tokens[0].op === 'OP_HASH160' &&
      tokens[1].kind === 'data' &&
      tokens[1].op === 'OP_PUSHBYTES_20' &&
      tokens[1].byteLength === 20 &&
      tokens[2].op === 'OP_EQUAL'
    ) {
      scriptType = 'P2SH';
    } else if (tokens.length === 2 && tokens[0].op === 'OP_0' && tokens[1].kind === 'data') {
      if (tokens[1].op === 'OP_PUSHBYTES_20' && tokens[1].byteLength === 20) scriptType = 'P2WPKH';
      else if (tokens[1].op === 'OP_PUSHBYTES_32' && tokens[1].byteLength === 32) scriptType = 'P2WSH';
    } else if (
      tokens.length === 2 &&
      tokens[0].op === 'OP_1' &&
      tokens[1].kind === 'data' &&
      tokens[1].op === 'OP_PUSHBYTES_32' &&
      tokens[1].byteLength === 32
    ) {
      scriptType = 'P2TR';
    }
  }

  return {
    ok: true,
    byteLength: bytes.length,
    scriptType,
    tokens,
    extractedTexts,
    truncated,
  };
}

/**
 * Decode a Bitcoin coinbase scriptSig hex payload, extracting BIP34 block height (if present)
 * and UTF-8 readable text without crashing on arbitrary miner extranonce bytes.
 * @param {string} hex
 */
export function decodeCoinbaseHex(hex) {
  const bytes = parseHexToBytesFast(hex);
  if (!bytes) {
    return { ok: false, error: 'Invalid or empty coinbase hex payload.' };
  }

  let bip34Height = null;

  // BIP34 (post-block 227,835): minimal positive little-endian CScriptNum height push (1..4 bytes)
  if (bytes.length >= 2 && bytes[0] >= 1 && bytes[0] <= 4 && 1 + bytes[0] <= bytes.length) {
    const len = bytes[0];
    let val = 0;
    for (let i = 0; i < len; i += 1) {
      val += bytes[1 + i] * 256 ** i;
    }
    const lastByte = bytes[len];
    const isPositive = (lastByte & 0x80) === 0;
    // Reject non-minimal trailing 0x00 padding (unless required to keep MSB 0x80 positive)
    const isMinimalZeroPad = len === 1 || lastByte !== 0x00 || (bytes[len - 1] & 0x80) !== 0;
    // Heights 1..16 must use OP_1..OP_16 in minimal CScriptNum encoding
    const isMinimalSmallInt = len > 1 || val > 16;
    if (isPositive && isMinimalZeroPad && isMinimalSmallInt && val > 0 && val < 50_000_000) {
      bip34Height = val;
    }
  }

  return {
    ok: true,
    byteLength: bytes.length,
    bip34Height,
    readableText: decodeBytesToReadableText(bytes),
  };
}

/**
 * Validate a 64-character lowercase Bitcoin block hash or transaction ID.
 * @param {string} hash
 * @returns {boolean}
 */
export function isValidHex64(hash) {
  return typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash);
}

function isBlockedExplorerHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return true;
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1);
    if (
      inner === '::1' ||
      inner === '::' ||
      inner.startsWith('fe80:') ||
      inner.startsWith('fc') ||
      inner.startsWith('fd') ||
      inner.startsWith('::ffff:')
    ) {
      return true;
    }
    return false;
  }
  const m = IPV4_HOST_RE.exec(host);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Validate an external block explorer URL (must use https:// and a public host).
 * @param {string} url
 * @returns {boolean}
 */
export function isSafeExplorerUrl(url) {
  if (typeof url !== 'string' || url.length < 9) return false;
  // Fast case-insensitive check for leading "https://" before running regex or URL parser
  if (
    (url.charCodeAt(0) | 32) !== 104 || // h
    (url.charCodeAt(1) | 32) !== 116 || // t
    (url.charCodeAt(2) | 32) !== 116 || // t
    (url.charCodeAt(3) | 32) !== 112 || // p
    (url.charCodeAt(4) | 32) !== 115 || // s
    url.charCodeAt(5) !== 58 || // :
    url.charCodeAt(6) !== 47 || // /
    url.charCodeAt(7) !== 47 // /
  ) {
    return false;
  }
  if (EXPLORER_BAD_CHAR_RE.test(url)) return false;
  // Find end of authority without allocating sliced substrings on fast path
  let authEnd = url.length;
  for (let i = 8; i < url.length; i += 1) {
    const c = url.charCodeAt(i);
    if (c === 47 || c === 63 || c === 35) {
      authEnd = i;
      break;
    }
    if (c === 64 /* @ */) return false;
  }
  if (authEnd <= 8) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      !isBlockedExplorerHost(parsed.hostname)
    );
  } catch {
    return false;
  }
}

/**
 * Format a 64-char hash into a compact readable fingerprint (first 12 + last 10).
 * @param {string} hash
 * @returns {string}
 */
export function formatHashShort(hash) {
  if (typeof hash !== 'string') return '';
  if (hash.length <= 24) return hash;
  return `${hash.slice(0, 12)}…${hash.slice(-10)}`;
}

/**
 * Format a Bitcoin block height with locale-friendly thousand separators.
 * @param {number} height
 * @returns {string}
 */
export function formatBlockHeight(height) {
  if (typeof height !== 'number' || !Number.isSafeInteger(height) || height < 0) return '';
  const clean = height === 0 ? 0 : height;
  return `#${clean.toLocaleString('en-US')}`;
}
