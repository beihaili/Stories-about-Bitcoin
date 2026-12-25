/**
 * Pure utilities for inspecting verified Bitcoin on-chain historical artifacts
 * (Genesis coinbase, historic block hashes, transaction IDs, CompactSize varints,
 * and raw Bitcoin Script / coinbase hex payloads).
 */

const MAX_HEX_CHARS = 524288; // 256 KiB byte cap to guard UI/CPU against malformed multi-MB pastes
const INVISIBLE_CODEPOINT_REGEX = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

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
  if (typeof hex !== 'string' || hex.length > MAX_HEX_CHARS * 2) return '';
  const cleaned = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (
    !cleaned ||
    cleaned.length > MAX_HEX_CHARS ||
    cleaned.length % 2 !== 0 ||
    !/^[0-9a-fA-F]+$/.test(cleaned)
  ) {
    return '';
  }
  return cleaned.toLowerCase();
}

function hexToBytes(cleanedHex) {
  const bytes = new Uint8Array(cleanedHex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(cleanedHex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function isSafePrintableCodePoint(cp) {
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

  let output = '';
  let hasReplacement = false;
  let i = 0;

  while (i < bytes.length) {
    const b0 = bytes[i];

    // ASCII
    if (b0 < 0x80) {
      if (b0 >= 0x20 && b0 <= 0x7e) {
        output += String.fromCharCode(b0);
      } else {
        output += '·';
        hasReplacement = true;
      }
      i += 1;
      continue;
    }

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

    if (seqLen === 0 || i + seqLen > bytes.length) {
      output += '·';
      hasReplacement = true;
      i += 1;
      continue;
    }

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
      output += '·';
      hasReplacement = true;
      i += 1;
      continue;
    }

    if (isSafePrintableCodePoint(cp)) {
      output += String.fromCodePoint(cp);
    } else {
      output += '·';
      hasReplacement = true;
    }
    i += seqLen;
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
  const cleaned = normalizeHex(hex);
  if (!cleaned) return '';
  return decodeBytesToReadableText(hexToBytes(cleaned));
}

/**
 * Reverse byte order of an even-length hex string (Bitcoin internal LE <-> RPC BE display order).
 * @param {string} hex
 * @returns {string}
 */
export function reverseHexByteOrder(hex) {
  const cleaned = normalizeHex(hex);
  if (!cleaned) return '';
  const bytes = hexToBytes(cleaned);
  bytes.reverse();
  return bytesToHex(bytes);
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
  const cleaned = normalizeHex(hex);
  if (!cleaned) {
    return { ok: false, error: 'Invalid or empty hexadecimal Bitcoin script.' };
  }

  const bytes = hexToBytes(cleaned);
  const tokens = [];
  const extractedTexts = [];
  let offset = 0;
  let truncated = false;

  while (offset < bytes.length) {
    const opcode = bytes[offset];
    offset += 1;

    if (opcode >= 0x01 && opcode <= 0x4b) {
      const len = opcode;
      const slice = bytes.slice(offset, offset + len);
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
      const slice = bytes.slice(offset, offset + readLen);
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
      tokens.push({
        kind: 'opcode',
        op: SCRIPT_OPCODES[opcode] || `OP_UNKNOWN_0x${opcode.toString(16).padStart(2, '0')}`,
        opcodeHex: `0x${opcode.toString(16).padStart(2, '0')}`,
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
  const cleaned = normalizeHex(hex);
  if (!cleaned) {
    return { ok: false, error: 'Invalid or empty coinbase hex payload.' };
  }

  const bytes = hexToBytes(cleaned);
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
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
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
  if (typeof url !== 'string' || !url.trim()) return false;
  if (/[\s\p{Cc}\p{Cf}\\]/u.test(url)) return false;
  const schemeIdx = url.indexOf('://');
  if (schemeIdx === -1) return false;
  const rest = url.slice(schemeIdx + 3);
  const authorityEnd = rest.search(/[/?#]/);
  const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd);
  if (!authority || authority.includes('@')) return false;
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
