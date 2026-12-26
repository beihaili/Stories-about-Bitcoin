/**
 * Canonical Bitcoin wire transaction byte-level decoder, synchronous FIPS 180-4 SHA-256d
 * verifier, Runes LEB128 Runestone parser, and Tapscript Ordinals envelope inspector.
 *
 * Zero external dependencies. Every parsed transaction produces a strictly contiguous,
 * non-overlapping list of byte-range segments covering [0, bytes.length).
 */

import {
  decodeBitcoinScriptHex,
  decodeBytesToReadableText,
  decodeCoinbaseHex,
  readCompactSize,
} from './onChainArtifact';

const MAX_TX_HEX_CHARS = 524288; // 256 KiB cap matching onChainArtifact.js
const MAX_IO_COUNT = 50000;
const MAX_WITNESS_ITEMS = 10000;
const MAX_RUNE_LEB128_STEPS = 19; // uint128 max requires at most 19 LEB128 bytes
const MAX_UINT128 = (1n << 128n) - 1n;
const MAX_RUNE_DIVISIBILITY = 38n;
const MAX_MONEY_SATS = 2_100_000_000_000_000n; // 21,000,000 BTC in satoshis
const HEX_CLEAN_RE = /^[0-9a-fA-F]+$/;

const BYTE_TO_HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const UNKNOWN_OPS = Array.from({ length: 256 }, (_, i) => `OP_UNKNOWN_0x${BYTE_TO_HEX[i]}`);
const PUSHBYTES_OPS = Array.from({ length: 76 }, (_, i) => `OP_PUSHBYTES_${i}`);

const HEX_NIBBLE = new Int8Array(128).fill(-1);
for (let c = 48; c <= 57; c += 1) HEX_NIBBLE[c] = c - 48;
for (let c = 65; c <= 70; c += 1) HEX_NIBBLE[c] = c - 55;
for (let c = 97; c <= 102; c += 1) HEX_NIBBLE[c] = c - 87;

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

// FIPS 180-4 SHA-256 constants (stored as Int32 for zero-boxing V8 32-bit arithmetic)
const SHA256_K = new Int32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

// Reusable synchronous scratch buffers (safe because JS hashing runs synchronously without re-entrancy)
const SHA256_W16 = new Int32Array(16);
const SHA256_BLOCK = new Uint8Array(64);
const SHA256_STATE = new Int32Array(8);

function toByteView(data) {
  if (!ArrayBuffer.isView(data) || data.BYTES_PER_ELEMENT !== 1) {
    throw new TypeError('sha256Bytes expects a Uint8Array');
  }
  return data instanceof Uint8Array
    ? data
    : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

function sha256ResetState(state) {
  state[0] = 0x6a09e667;
  state[1] = 0xbb67ae85 | 0;
  state[2] = 0x3c6ef372;
  state[3] = 0xa54ff53a | 0;
  state[4] = 0x510e527f;
  state[5] = 0x9b05688c | 0;
  state[6] = 0x1f83d9ab;
  state[7] = 0x5be0cd19;
}

function sha256CompressBlock16(state, w) {
  const k = SHA256_K;
  let a = state[0];
  let b = state[1];
  let c = state[2];
  let d = state[3];
  let e = state[4];
  let f = state[5];
  let g = state[6];
  let h = state[7];

  for (let i = 0; i < 16; i += 1) {
    const wi = w[i];
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = g ^ (e & (f ^ g));
    const t1 = (h + S1 + ch + k[i] + wi) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) | (c & (a | b));
    const t2 = (S0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }
  for (let i = 16; i < 64; i += 1) {
    const x = w[(i + 1) & 15];
    const y = w[(i + 14) & 15];
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
    const slot = i & 15;
    const wi = (w[slot] = (w[slot] + s0 + w[(i + 9) & 15] + s1) | 0);
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = g ^ (e & (f ^ g));
    const t1 = (h + S1 + ch + k[i] + wi) | 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) | (c & (a | b));
    const t2 = (S0 + maj) | 0;
    h = g;
    g = f;
    f = e;
    e = (d + t1) | 0;
    d = c;
    c = b;
    b = a;
    a = (t1 + t2) | 0;
  }

  state[0] = (state[0] + a) | 0;
  state[1] = (state[1] + b) | 0;
  state[2] = (state[2] + c) | 0;
  state[3] = (state[3] + d) | 0;
  state[4] = (state[4] + e) | 0;
  state[5] = (state[5] + f) | 0;
  state[6] = (state[6] + g) | 0;
  state[7] = (state[7] + h) | 0;
}

function sha256CompressAllBlocks(src, start, end, state, w) {
  let h0 = state[0];
  let h1 = state[1];
  let h2 = state[2];
  let h3 = state[3];
  let h4 = state[4];
  let h5 = state[5];
  let h6 = state[6];
  let h7 = state[7];
  const k = SHA256_K;

  let pos = start;
  const limit = end - 64;
  while (pos <= limit) {
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    // Fuse 16-word rolling message schedule directly into the 64-round compression loop
    for (let i = 0; i < 16; i += 1) {
      const p = pos + (i << 2);
      const wi = (w[i] = (src[p] << 24) | (src[p + 1] << 16) | (src[p + 2] << 8) | src[p + 3]);
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = g ^ (e & (f ^ g));
      const t1 = (h + S1 + ch + k[i] + wi) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) | (c & (a | b));
      const t2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    for (let i = 16; i < 64; i += 1) {
      const x = w[(i + 1) & 15];
      const y = w[(i + 14) & 15];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
      const slot = i & 15;
      const wi = (w[slot] = (w[slot] + s0 + w[(i + 9) & 15] + s1) | 0);
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = g ^ (e & (f ^ g));
      const t1 = (h + S1 + ch + k[i] + wi) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) | (c & (a | b));
      const t2 = (S0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
    pos += 64;
  }

  state[0] = h0;
  state[1] = h1;
  state[2] = h2;
  state[3] = h3;
  state[4] = h4;
  state[5] = h5;
  state[6] = h6;
  state[7] = h7;
  return pos;
}

function sha256FeedSlice(src, start, end, state, w, block, blockFill) {
  let pos = start;
  let fill = blockFill;
  if (fill > 0) {
    const need = 64 - fill;
    const avail = end - pos;
    if (avail < need) {
      block.set(src.subarray(pos, end), fill);
      return fill + avail;
    }
    block.set(src.subarray(pos, pos + need), fill);
    sha256CompressAllBlocks(block, 0, 64, state, w);
    pos += need;
    fill = 0;
  }
  pos = sha256CompressAllBlocks(src, pos, end, state, w);
  if (pos < end) {
    const rem = end - pos;
    for (let i = 0; i < rem; i += 1) {
      block[i] = src[pos + i];
    }
    fill = rem;
  }
  return fill;
}

function sha256Finalize(totalLen, state, w, block, blockFill) {
  let fill = blockFill;
  block[fill] = 0x80;
  fill += 1;
  if (fill > 56) {
    for (let i = fill; i < 64; i += 1) block[i] = 0;
    sha256CompressAllBlocks(block, 0, 64, state, w);
    fill = 0;
  }
  for (let i = fill; i < 56; i += 1) block[i] = 0;

  // 64-bit big-endian bit length
  const bitLenHi = Math.floor(totalLen / 0x20000000);
  const bitLenLo = (totalLen << 3) | 0;
  for (let i = 0, p = 0; i < 14; i += 1, p += 4) {
    w[i] = (block[p] << 24) | (block[p + 1] << 16) | (block[p + 2] << 8) | block[p + 3];
  }
  w[14] = bitLenHi | 0;
  w[15] = bitLenLo;
  sha256CompressBlock16(state, w);
}

function sha256SecondPassInPlace(state, w) {
  // Hash the 32-byte digest held directly in state[0..7] without intermediate byte serialization
  w[0] = state[0];
  w[1] = state[1];
  w[2] = state[2];
  w[3] = state[3];
  w[4] = state[4];
  w[5] = state[5];
  w[6] = state[6];
  w[7] = state[7];
  w[8] = -0x80000000;
  w[9] = 0;
  w[10] = 0;
  w[11] = 0;
  w[12] = 0;
  w[13] = 0;
  w[14] = 0;
  w[15] = 256;
  sha256ResetState(state);
  sha256CompressBlock16(state, w);
}

function stateToHexBE(state) {
  let out = '';
  for (let i = 0; i < 8; i += 1) {
    const x = state[i];
    out +=
      BYTE_TO_HEX[(x >>> 24) & 0xff] +
      BYTE_TO_HEX[(x >>> 16) & 0xff] +
      BYTE_TO_HEX[(x >>> 8) & 0xff] +
      BYTE_TO_HEX[x & 0xff];
  }
  return out;
}

function stateToHexLE(state) {
  let out = '';
  for (let i = 7; i >= 0; i -= 1) {
    const x = state[i];
    out +=
      BYTE_TO_HEX[x & 0xff] +
      BYTE_TO_HEX[(x >>> 8) & 0xff] +
      BYTE_TO_HEX[(x >>> 16) & 0xff] +
      BYTE_TO_HEX[(x >>> 24) & 0xff];
  }
  return out;
}

function sha256dReversedHexFromSlices(bytes, s1Start, s1End, s2Start, s2End, s3Start, s3End) {
  const state = SHA256_STATE;
  const w = SHA256_W16;
  const block = SHA256_BLOCK;
  sha256ResetState(state);
  let fill = sha256FeedSlice(bytes, s1Start, s1End, state, w, block, 0);
  fill = sha256FeedSlice(bytes, s2Start, s2End, state, w, block, fill);
  fill = sha256FeedSlice(bytes, s3Start, s3End, state, w, block, fill);
  const totalLen = (s1End - s1Start) + (s2End - s2Start) + (s3End - s3Start);
  sha256Finalize(totalLen, state, w, block, fill);
  sha256SecondPassInPlace(state, w);
  return stateToHexLE(state);
}

/**
 * Synchronous FIPS 180-4 SHA-256 over a Uint8Array.
 * @param {Uint8Array} data
 * @returns {Uint8Array} 32-byte digest
 */
export function sha256Bytes(data) {
  const bytes = toByteView(data);
  const state = SHA256_STATE;
  const w = SHA256_W16;
  const block = SHA256_BLOCK;
  sha256ResetState(state);
  const fill = sha256FeedSlice(bytes, 0, bytes.length, state, w, block, 0);
  sha256Finalize(bytes.length, state, w, block, fill);

  const out = new Uint8Array(32);
  for (let i = 0, p = 0; i < 8; i += 1, p += 4) {
    const x = state[i];
    out[p] = (x >>> 24) & 0xff;
    out[p + 1] = (x >>> 16) & 0xff;
    out[p + 2] = (x >>> 8) & 0xff;
    out[p + 3] = x & 0xff;
  }
  return out;
}

/**
 * Compute double-SHA256 (SHA256d) in internal byte order as lowercase hex.
 * @param {Uint8Array} data
 * @returns {string}
 */
export function sha256dHex(data) {
  const bytes = toByteView(data);
  const state = SHA256_STATE;
  const w = SHA256_W16;
  const block = SHA256_BLOCK;
  sha256ResetState(state);
  const fill = sha256FeedSlice(bytes, 0, bytes.length, state, w, block, 0);
  sha256Finalize(bytes.length, state, w, block, fill);
  sha256SecondPassInPlace(state, w);
  return stateToHexBE(state);
}

/**
 * Compute Bitcoin RPC display-order double-SHA256 (reversed byte order).
 * @param {Uint8Array} data
 * @returns {string}
 */
export function sha256dReversedHex(data) {
  const bytes = toByteView(data);
  const state = SHA256_STATE;
  const w = SHA256_W16;
  const block = SHA256_BLOCK;
  sha256ResetState(state);
  const fill = sha256FeedSlice(bytes, 0, bytes.length, state, w, block, 0);
  sha256Finalize(bytes.length, state, w, block, fill);
  sha256SecondPassInPlace(state, w);
  return stateToHexLE(state);
}

function isAsciiWs(c) {
  return c === 32 || (c >= 9 && c <= 13);
}

function bytesToHexSliceReversed(bytes, start, end) {
  let out = '';
  for (let i = end - 1; i >= start; i -= 1) {
    out += BYTE_TO_HEX[bytes[i]];
  }
  return out;
}

function formatHexUint32(val) {
  return (
    '0x' +
    BYTE_TO_HEX[(val >>> 24) & 0xff] +
    BYTE_TO_HEX[(val >>> 16) & 0xff] +
    BYTE_TO_HEX[(val >>> 8) & 0xff] +
    BYTE_TO_HEX[val & 0xff]
  );
}

function isNull32Bytes(bytes, offset) {
  for (let i = 0; i < 32; i += 4) {
    if ((bytes[offset + i] | bytes[offset + i + 1] | bytes[offset + i + 2] | bytes[offset + i + 3]) !== 0) {
      return false;
    }
  }
  return true;
}

/**
 * Parse hex string to bytes with strict validation and size guard.
 * @param {string} hex
 * @returns {{ ok: true, bytes: Uint8Array, normalizedHex: string } | { ok: false, errorCode: string, error: string }}
 */
export function hexToBytesStrict(hex) {
  if (typeof hex !== 'string') {
    return { ok: false, errorCode: 'INVALID_TYPE', error: 'Transaction hex must be a string.' };
  }
  if (hex.length > MAX_TX_HEX_CHARS * 2) {
    return { ok: false, errorCode: 'OVERSIZED', error: 'Transaction hex exceeds 256 KiB safety limit.' };
  }

  // Fast path: ASCII hex with optional leading/trailing ASCII whitespace and optional 0x prefix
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
  const fastLen = end - start;
  if (fastLen > 0 && fastLen <= MAX_TX_HEX_CHARS && (fastLen & 1) === 0) {
    const half = fastLen >>> 1;
    const bytes = new Uint8Array(half);
    let ok = true;
    // Valid lowercase hex chars ('0'-'9', 'a'-'f') all have bit 0x20 set; uppercase ('A'-'F') clear it
    let lowerBits = 0x20;
    for (let i = 0, p = start; i < half; i += 1, p += 2) {
      const c1 = hex.charCodeAt(p);
      const c2 = hex.charCodeAt(p + 1);
      if ((c1 | c2) >= 128) {
        ok = false;
        break;
      }
      const n1 = HEX_NIBBLE[c1];
      const n2 = HEX_NIBBLE[c2];
      if ((n1 | n2) < 0) {
        ok = false;
        break;
      }
      lowerBits &= c1 & c2;
      bytes[i] = (n1 << 4) | n2;
    }
    if (ok) {
      const trimmed = start === 0 && end === hex.length ? hex : hex.slice(start, end);
      return { ok: true, bytes, normalizedHex: (lowerBits & 0x20) === 0 ? trimmed.toLowerCase() : trimmed };
    }
  }

  // Slow path: embedded/Unicode whitespace and exact error classification
  const cleaned = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: false, errorCode: 'EMPTY', error: 'Transaction hex is empty.' };
  }
  if (cleaned.length > MAX_TX_HEX_CHARS) {
    return { ok: false, errorCode: 'OVERSIZED', error: 'Transaction hex exceeds 256 KiB safety limit.' };
  }
  if (cleaned.length % 2 !== 0) {
    return { ok: false, errorCode: 'ODD_LENGTH', error: 'Transaction hex must contain an even number of characters.' };
  }
  if (!HEX_CLEAN_RE.test(cleaned)) {
    return { ok: false, errorCode: 'NON_HEX', error: 'Transaction hex contains non-hexadecimal characters.' };
  }
  const normalizedHex = cleaned.toLowerCase();
  const len = normalizedHex.length >>> 1;
  const bytes = new Uint8Array(len);
  for (let i = 0, p = 0; i < len; i += 1, p += 2) {
    bytes[i] = (HEX_NIBBLE[normalizedHex.charCodeAt(p)] << 4) | HEX_NIBBLE[normalizedHex.charCodeAt(p + 1)];
  }
  return { ok: true, bytes, normalizedHex };
}

function readUint32LE(bytes, offset) {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

function readInt32LE(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  );
}

function readUint64LE(bytes, offset) {
  const lo = readUint32LE(bytes, offset);
  const hi = readUint32LE(bytes, offset + 4);
  return (BigInt(hi) << 32n) | BigInt(lo);
}

function readCompactSizeFast(bytes, offset) {
  if (offset < bytes.length) {
    const prefix = bytes[offset];
    if (prefix < 0xfd) {
      return { ok: true, value: prefix, size: 1, canonical: true };
    }
    if (prefix === 0xfd && offset + 3 <= bytes.length) {
      const value = bytes[offset + 1] | (bytes[offset + 2] << 8);
      if (value >= 0xfd) {
        return { ok: true, value, size: 3, canonical: true };
      }
    } else if (prefix === 0xfe && offset + 5 <= bytes.length) {
      const value = readUint32LE(bytes, offset + 1);
      if (value >= 0x10000) {
        return { ok: true, value, size: 5, canonical: true };
      }
    }
  }
  return readCompactSize(bytes, offset);
}

/**
 * Lightweight byte-level Bitcoin Script opcode disassembler for transaction hot paths.
 * Avoids re-parsing hex strings and decoding UTF-8/hex payloads when only opcodes and
 * token lengths are needed. Matches onChainArtifact.decodeBitcoinScriptHex token semantics.
 */
function disassembleScriptOpsBytes(bytes, start, end) {
  const ops = [];
  let offset = start;
  let truncated = false;
  let firstKindIsData = false;
  let firstByteLen = 0;
  let firstDataOffset = 0;
  let secondKindIsData = false;
  let secondByteLen = 0;
  let thirdKindIsData = false;
  let thirdByteLen = 0;

  while (offset < end) {
    const tokenIdx = ops.length;
    const opcode = bytes[offset];
    offset += 1;

    if (opcode >= 0x01 && opcode <= 0x4b) {
      const len = opcode;
      const available = end - offset;
      const readLen = len < available ? len : available;
      if (readLen < len) truncated = true;
      if (tokenIdx === 0) {
        firstKindIsData = true;
        firstByteLen = readLen;
        firstDataOffset = offset;
      } else if (tokenIdx === 1) {
        secondKindIsData = true;
        secondByteLen = readLen;
      } else if (tokenIdx === 2) {
        thirdKindIsData = true;
        thirdByteLen = readLen;
      }
      offset += readLen;
      ops.push(PUSHBYTES_OPS[len]);
    } else if (opcode === 0x4c || opcode === 0x4d || opcode === 0x4e) {
      const sizeBytes = opcode === 0x4c ? 1 : opcode === 0x4d ? 2 : 4;
      const opName =
        opcode === 0x4c ? 'OP_PUSHDATA1' : opcode === 0x4d ? 'OP_PUSHDATA2' : 'OP_PUSHDATA4';
      if (offset + sizeBytes > end) {
        truncated = true;
        if (tokenIdx === 0) {
          firstKindIsData = true;
          firstByteLen = 0;
          firstDataOffset = offset;
        } else if (tokenIdx === 1) {
          secondKindIsData = true;
          secondByteLen = 0;
        } else if (tokenIdx === 2) {
          thirdKindIsData = true;
          thirdByteLen = 0;
        }
        ops.push(opName);
        break;
      }
      let len = 0;
      for (let i = 0; i < sizeBytes; i += 1) {
        len += bytes[offset + i] * 256 ** i;
      }
      offset += sizeBytes;
      const available = end - offset;
      const readLen = len < available ? len : available;
      if (readLen < len) truncated = true;
      if (tokenIdx === 0) {
        firstKindIsData = true;
        firstByteLen = readLen;
        firstDataOffset = offset;
      } else if (tokenIdx === 1) {
        secondKindIsData = true;
        secondByteLen = readLen;
      } else if (tokenIdx === 2) {
        thirdKindIsData = true;
        thirdByteLen = readLen;
      }
      offset += readLen;
      ops.push(opName);
    } else {
      ops.push(SCRIPT_OPCODES[opcode] || UNKNOWN_OPS[opcode]);
    }
  }

  return {
    ops,
    truncated,
    firstKindIsData,
    firstByteLen,
    firstDataOffset,
    secondKindIsData,
    secondByteLen,
    thirdKindIsData,
    thirdByteLen,
  };
}

function classifyScriptPubKeyBytes(dis) {
  const { ops, truncated } = dis;
  const len = ops.length;
  if (len === 0) return 'CUSTOM';
  if (ops[0] === 'OP_RETURN') return 'OP_RETURN';
  if (truncated) return 'CUSTOM';
  if (
    len === 5 &&
    ops[0] === 'OP_DUP' &&
    ops[1] === 'OP_HASH160' &&
    dis.thirdKindIsData &&
    ops[2] === 'OP_PUSHBYTES_20' &&
    dis.thirdByteLen === 20 &&
    ops[3] === 'OP_EQUALVERIFY' &&
    ops[4] === 'OP_CHECKSIG'
  ) {
    return 'P2PKH';
  }
  if (
    len === 3 &&
    ops[0] === 'OP_HASH160' &&
    dis.secondKindIsData &&
    ops[1] === 'OP_PUSHBYTES_20' &&
    dis.secondByteLen === 20 &&
    ops[2] === 'OP_EQUAL'
  ) {
    return 'P2SH';
  }
  if (len === 2 && ops[0] === 'OP_0' && dis.secondKindIsData) {
    if (ops[1] === 'OP_PUSHBYTES_20' && dis.secondByteLen === 20) return 'P2WPKH';
    if (ops[1] === 'OP_PUSHBYTES_32' && dis.secondByteLen === 32) return 'P2WSH';
  }
  if (
    len === 2 &&
    ops[0] === 'OP_1' &&
    dis.secondKindIsData &&
    ops[1] === 'OP_PUSHBYTES_32' &&
    dis.secondByteLen === 32
  ) {
    return 'P2TR';
  }
  if (
    len === 2 &&
    dis.firstKindIsData &&
    (dis.firstByteLen === 65 || dis.firstByteLen === 33) &&
    ops[1] === 'OP_CHECKSIG'
  ) {
    return 'P2PK';
  }
  return 'CUSTOM';
}

function hasOrdMarkerBytes(bytes, start, end) {
  const limit = end - 2;
  for (let i = start; i < limit; i += 1) {
    if (bytes[i] === 0x6f && bytes[i + 1] === 0x72 && bytes[i + 2] === 0x64) {
      return true;
    }
  }
  return false;
}

/**
 * Format a BigInt satoshi amount cleanly to BTC with 8 decimal places (or exact integer BTC when whole).
 * @param {bigint} sats
 * @returns {string}
 */
export function formatSatoshisToBtc(sats) {
  if (typeof sats !== 'bigint' || sats < 0n) return '0.00000000';
  const whole = sats / 100_000_000n;
  const frac = (sats % 100_000_000n).toString().padStart(8, '0');
  const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${wholeFormatted}.${frac}`;
}

export function formatSatsNumber(sats) {
  if (typeof sats !== 'bigint') return '0';
  return sats.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function decodeRuneBase26(num) {
  let n = num + 1n;
  const chars = [];
  let guard = 0;
  while (n > 0n && guard < 32) {
    n -= 1n;
    chars.push(String.fromCharCode(65 + Number(n % 26n)));
    n /= 26n;
    guard += 1;
  }
  return chars.reverse().join('');
}

function applyRuneSpacers(name, spacersMask) {
  if (!name || typeof spacersMask !== 'bigint' || spacersMask <= 0n) return name;
  let out = '';
  for (let i = 0; i < name.length; i += 1) {
    out += name[i];
    if (i < name.length - 1 && ((spacersMask >> BigInt(i)) & 1n) === 1n) {
      out += '•';
    }
  }
  return out;
}

/**
 * Decode a Runes Runestone from an OP_RETURN OP_13 (6a 5d) scriptPubKey hex.
 * Follows Casey Rodarmor's Runes specification (unsigned LEB128 integer stream, tag-value pairs).
 * @param {string} scriptHex
 */
export function decodeRunestoneScriptHex(scriptHex) {
  const parsed = hexToBytesStrict(scriptHex);
  if (!parsed.ok || parsed.bytes.length < 3) return null;
  const { bytes } = parsed;
  if (bytes[0] !== 0x6a || bytes[1] !== 0x5d) return null;

  // Collect all data push payloads after OP_RETURN OP_13
  const script = decodeBitcoinScriptHex(scriptHex);
  if (!script.ok || script.truncated) return null;
  const payloadChunks = [];
  for (let i = 2; i < script.tokens.length; i += 1) {
    const tok = script.tokens[i];
    if (tok.kind !== 'data') return null;
    const chunk = hexToBytesStrict(tok.hex);
    if (chunk.ok) payloadChunks.push(chunk.bytes);
  }
  const totalLen = payloadChunks.reduce((acc, c) => acc + c.length, 0);
  if (totalLen === 0) return null;
  const payload = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of payloadChunks) {
    payload.set(c, pos);
    pos += c.length;
  }

  // Decode unsigned LEB128 integers
  const ints = [];
  let i = 0;
  while (i < payload.length) {
    let val = 0n;
    let shift = 0n;
    let steps = 0;
    let terminated = false;
    while (i < payload.length && steps < MAX_RUNE_LEB128_STEPS) {
      const b = payload[i];
      i += 1;
      val |= BigInt(b & 0x7f) << shift;
      steps += 1;
      if ((b & 0x80) === 0) {
        terminated = true;
        break;
      }
      shift += 7n;
    }
    if (!terminated || val > MAX_UINT128) return null;
    ints.push(val);
  }

  // Parse tag-value fields until body tag 0 or end
  const fields = Object.create(null);
  let idx = 0;
  while (idx < ints.length) {
    const tag = ints[idx];
    idx += 1;
    if (tag === 0n) break; // Edicts body follows
    if (idx >= ints.length) return null; // Truncated tag without value (cenotaph)
    const val = ints[idx];
    idx += 1;
    const key = tag.toString();
    if (!fields[key]) fields[key] = [];
    fields[key].push(val);
  }

  const flags = fields['2']?.[0] ?? 0n;
  const runeInt = fields['4']?.[0] ?? null;
  const spacers = fields['3']?.[0] ?? 0n;
  const rawDivisibility = fields['1']?.[0] ?? null;
  if (rawDivisibility !== null && rawDivisibility > MAX_RUNE_DIVISIBILITY) {
    return null;
  }
  const divisibility = rawDivisibility !== null ? Number(rawDivisibility) : 0;
  const rawSymbol = fields['5']?.[0] ?? null;
  const symbolCp =
    rawSymbol !== null && rawSymbol <= 0x10ffffn ? Number(rawSymbol) : null;
  const premine = fields['6']?.[0] ?? null;
  const cap = fields['8']?.[0] ?? null;
  const amount = fields['10']?.[0] ?? null;

  const runeName = runeInt !== null ? decodeRuneBase26(runeInt) : null;
  const spacedRuneName = runeName ? applyRuneSpacers(runeName, spacers) : null;

  let symbol = null;
  if (symbolCp !== null && symbolCp >= 0x20 && symbolCp <= 0x10ffff && !(symbolCp >= 0xd800 && symbolCp <= 0xdfff)) {
    const symBytes = Uint8Array.from(new TextEncoder().encode(String.fromCodePoint(symbolCp)));
    const safeSym = decodeBytesToReadableText(symBytes);
    symbol = safeSym && safeSym !== '·' ? safeSym : null;
  }

  return {
    protocol: 'Runes (OP_RETURN OP_13)',
    runeName,
    spacedRuneName,
    symbol,
    symbolCodePoint: symbolCp !== null ? `U+${symbolCp.toString(16).toUpperCase().padStart(4, '0')}` : null,
    divisibility,
    flags: Number(flags & 0xffffffffn),
    flagsBinary: flags.toString(2),
    isEtching: (flags & 1n) === 1n,
    hasTerms: (flags & 2n) === 2n,
    isTurbo: (flags & 4n) === 4n,
    premine: premine !== null ? premine.toString() : null,
    cap: cap !== null ? cap.toString() : null,
    amount: amount !== null ? amount.toString() : null,
    leb128Count: ints.length,
  };
}

/**
 * Detect and parse an Ordinals inscription / commitment envelope inside a Tapscript hex
 * (`OP_0 OP_IF OP_PUSHBYTES_3 "ord" ... OP_ENDIF`).
 * @param {string} scriptHex
 */
export function decodeOrdinalsEnvelopeHex(scriptHex) {
  const script = decodeBitcoinScriptHex(scriptHex);
  if (!script.ok || script.truncated || !Array.isArray(script.tokens)) return null;
  const { tokens } = script;
  if (tokens.length < 4) return null;

  // Precompute matching OP_ENDIF positions in a single O(N) pass to guard against nested/unbalanced OP_IF DoS
  const matchEnd = new Int32Array(tokens.length).fill(-1);
  const ifStack = [];
  let hasEndIf = false;
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const op = tokens[idx].op;
    if (op === 'OP_IF' || op === 'OP_NOTIF') {
      ifStack.push(idx);
    } else if (op === 'OP_ELSE') {
      if (ifStack.length === 0) return null;
    } else if (op === 'OP_ENDIF') {
      if (ifStack.length === 0) return null;
      matchEnd[ifStack.pop()] = idx;
      hasEndIf = true;
    }
  }
  if (!hasEndIf || ifStack.length !== 0) return null;

  for (let i = 0; i <= tokens.length - 4; i += 1) {
    if (
      tokens[i].op === 'OP_0' &&
      tokens[i + 1].op === 'OP_IF' &&
      tokens[i + 2].kind === 'data' &&
      tokens[i + 2].hex === '6f7264' // ASCII "ord"
    ) {
      const endIdx = matchEnd[i + 1];
      if (endIdx === -1) continue;

      const inner = tokens.slice(i + 3, endIdx);
      const tags = [];
      let contentType = null;
      let bodyText = '';
      let k = 0;
      while (k < inner.length) {
        const t = inner[k];
        if (t.op === 'OP_0') {
          // Body pushes follow
          const bodyHexParts = [];
          for (let m = k + 1; m < inner.length; m += 1) {
            if (inner[m].kind === 'data') {
              bodyHexParts.push(inner[m].hex);
            }
          }
          const bodyParsed = hexToBytesStrict(bodyHexParts.join(''));
          if (bodyParsed.ok) {
            bodyText = decodeBytesToReadableText(bodyParsed.bytes);
          }
          break;
        }
        if (t.kind === 'data' && k + 1 < inner.length && inner[k + 1].kind === 'data') {
          const tagHex = t.hex;
          const valTok = inner[k + 1];
          tags.push({ tagHex, byteLength: valTok.byteLength, hex: valTok.hex, text: valTok.text });
          if (tagHex === '01') {
            contentType = valTok.text;
          }
          k += 2;
        } else {
          k += 1;
        }
      }

      return {
        protocol: 'Ordinals Envelope (OP_FALSE OP_IF "ord" ... OP_ENDIF)',
        marker: 'ord',
        contentType,
        bodyText: bodyText || null,
        tags,
        hasRuneCommitment: tags.some((tg) => tg.tagHex === '0d'),
      };
    }
  }
  return null;
}

function describeLocktime(locktime) {
  if (locktime === 0) {
    return {
      zh: '0（立即有效，无时间锁限制）',
      en: '0 (Immediately valid, no timelock)',
    };
  }
  if (locktime < 500_000_000) {
    const h = locktime.toLocaleString('en-US');
    return {
      zh: `区块高度 #${h}（防费率狙击 / Anti-Fee-Sniping）`,
      en: `Block height #${h} (Anti-fee-sniping timelock)`,
    };
  }
  const iso = new Date(locktime * 1000).toISOString().replace('.000Z', ' UTC');
  return {
    zh: `Unix 时间戳 ${locktime}（${iso}）`,
    en: `Unix timestamp ${locktime} (${iso})`,
  };
}

function describeSequence(seq, hex) {
  if (seq === 0xffffffff) {
    return {
      zh: `${hex}（最终确定，禁用 RBF 与 nLockTime）`,
      en: `${hex} (Final, disables RBF and nLockTime)`,
    };
  }
  if (seq === 0xfffffffe) {
    return {
      zh: `${hex}（启用 nLockTime，禁用 BIP125 RBF）`,
      en: `${hex} (Enables nLockTime, disables BIP125 RBF)`,
    };
  }
  return {
    zh: `${hex}（启用 BIP125 手续费替换 RBF / 相对时间锁）`,
    en: `${hex} (Signals BIP125 Replace-By-Fee / BIP68 relative locktime)`,
  };
}

/**
 * Parse a canonical Bitcoin wire transaction hex into strictly contiguous,
 * color-coded byte segments with live SHA-256d TxID/wTxID verification.
 *
 * @param {string} rawHex
 */
export function parseBitcoinTransactionHex(rawHex) {
  const parsedHex = hexToBytesStrict(rawHex);
  if (!parsedHex.ok) {
    return { ok: false, errorCode: parsedHex.errorCode, error: parsedHex.error };
  }

  const { bytes, normalizedHex } = parsedHex;
  const totalBytes = bytes.length;
  if (totalBytes < 10) {
    return {
      ok: false,
      errorCode: 'TOO_SHORT',
      error: `Transaction is too short (${totalBytes} bytes; minimum canonical tx is 10+ bytes).`,
    };
  }

  const segments = [];
  const inputs = [];
  const outputs = [];
  const extractedTexts = [];
  let runestone = null;
  let ordinalsEnvelope = null;

  let offset = 0;

  const pushSeg = (spec) => {
    const { start, end } = spec;
    if (end <= start || start < 0 || end > totalBytes) return;
    spec.byteLength = end - start;
    spec.hex = normalizedHex.slice(start * 2, end * 2);
    segments.push(spec);
  };

  // 1. Version (4 bytes LE int32)
  const version = readInt32LE(bytes, 0);
  pushSeg({
    id: 'version',
    kind: 'version',
    group: 'header',
    start: 0,
    end: 4,
    label: { zh: '交易版本号 (nVersion)', en: 'Transaction Version (nVersion)' },
    summary: { zh: `v${version}`, en: `v${version}` },
    detail: {
      zh:
        version === 2
          ? '4 字节小端序整数，版本 2 激活 BIP68 相对时间锁语义，常见于 SegWit 与 Taproot 交易。'
          : `4 字节小端序整数（版本 ${version}），标识该交易遵循的比特币协议规则集。`,
      en:
        version === 2
          ? '4-byte little-endian integer. Version 2 enables BIP68 relative locktime semantics, standard for SegWit and Taproot transactions.'
          : `4-byte little-endian integer (v${version}) specifying the Bitcoin consensus rule set for this transaction.`,
    },
    decoded: { version },
  });
  offset = 4;

  // 2. Optional BIP144 SegWit Marker (0x00) + Flag (0x01)
  let isSegWit = false;
  if (offset + 2 <= totalBytes && bytes[offset] === 0x00) {
    if (bytes[offset + 1] !== 0x01) {
      return {
        ok: false,
        errorCode: 'INVALID_SEGWIT_FLAG',
        error: `Invalid SegWit marker/flag: 0x00 0x${BYTE_TO_HEX[bytes[offset + 1]]} (expected flag 0x01).`,
      };
    }
    isSegWit = true;
    pushSeg({
      id: 'segwit-marker-flag',
      kind: 'marker-flag',
      group: 'header',
      start: offset,
      end: offset + 2,
      label: { zh: '隔离见证标记与标志 (BIP144)', en: 'SegWit Marker & Flag (BIP144)' },
      summary: { zh: 'marker=0x00, flag=0x01', en: 'marker=0x00, flag=0x01' },
      detail: {
        zh: '0x00 标记位绝不会与合法旧交易的输入数量冲突（旧交易至少有 1 个输入）；0x01 声明交易尾部附带 Witness 见证栈。计算 TxID 时会剥离这 2 字节与见证数据。',
        en: 'Marker 0x00 can never collide with a valid legacy input count (>=1). Flag 0x01 signals trailing witness stacks. Both bytes and witness data are stripped when hashing the TxID.',
      },
      decoded: { marker: 0x00, flag: 0x01 },
    });
    offset += 2;
  }

  const nonWitnessBodyStart = offset;

  // 3. vin_count (CompactSize varint)
  const vinCountRes = readCompactSizeFast(bytes, offset);
  if (!vinCountRes.ok || !vinCountRes.canonical) {
    return {
      ok: false,
      errorCode: 'INVALID_VIN_COUNT',
      error: vinCountRes.error || 'Non-canonical CompactSize for vin count.',
    };
  }
  const vinCount = Number(vinCountRes.value);
  if (vinCount <= 0 || vinCount > MAX_IO_COUNT) {
    return {
      ok: false,
      errorCode: 'INVALID_VIN_COUNT',
      error: `Invalid transaction input count: ${vinCountRes.value.toString()}.`,
    };
  }
  pushSeg({
    id: 'vin-count',
    kind: 'varint',
    group: 'inputs',
    start: offset,
    end: offset + vinCountRes.size,
    label: { zh: '输入数量 (CompactSize Varint)', en: 'Input Count (CompactSize Varint)' },
    summary: { zh: `${vinCount} 笔输入`, en: `${vinCount} input${vinCount > 1 ? 's' : ''}` },
    detail: {
      zh: `比特币 CompactSize 变长整数，指示本交易共花费 ${vinCount} 个前置 UTXO（未花费交易输出）。`,
      en: `Bitcoin CompactSize variable-length integer declaring ${vinCount} previous UTXO input${vinCount > 1 ? 's' : ''} spent by this transaction.`,
    },
    decoded: { value: vinCount, canonical: vinCountRes.canonical },
  });
  offset += vinCountRes.size;

  let isCoinbase = false;

  // 4. Inputs loop
  for (let i = 0; i < vinCount; i += 1) {
    if (offset + 36 > totalBytes) {
      return {
        ok: false,
        errorCode: 'TRUNCATED_INPUT',
        error: `Truncated outpoint in input #${i} at byte ${offset}.`,
      };
    }

    const prevTxidStart = offset;
    const prevTxidEnd = offset + 32;
    const prevTxidLE = normalizedHex.slice(prevTxidStart * 2, prevTxidEnd * 2);
    const prevTxidBE = bytesToHexSliceReversed(bytes, prevTxidStart, prevTxidEnd);
    offset = prevTxidEnd;

    const prevVoutStart = offset;
    const prevVoutEnd = offset + 4;
    const prevVout = readUint32LE(bytes, prevVoutStart);
    offset = prevVoutEnd;

    const isNullPrevout = isNull32Bytes(bytes, prevTxidStart);
    const inputIsCoinbase = vinCount === 1 && i === 0 && isNullPrevout && prevVout === 0xffffffff;
    if (isNullPrevout && !inputIsCoinbase) {
      return {
        ok: false,
        errorCode: 'INVALID_NULL_PREVOUT',
        error: `Non-coinbase input #${i} cannot reference an all-zero prevout TxID.`,
      };
    }
    if (inputIsCoinbase) isCoinbase = true;

    pushSeg({
      id: `vin-${i}-txid`,
      kind: 'txid',
      group: 'inputs',
      inputIndex: i,
      start: prevTxidStart,
      end: prevTxidEnd,
      label: inputIsCoinbase
        ? { zh: '输入 #0 · 空前序哈希 (Coinbase)', en: 'Input #0 · Null Prevout Hash (Coinbase)' }
        : { zh: `输入 #${i} · 前序交易哈希 (LE/BE)`, en: `Input #${i} · Previous TxID (LE/BE)` },
      summary: inputIsCoinbase
        ? { zh: '32 字节全零（铸币交易无父 UTXO）', en: '32 zero bytes (newly minted coins)' }
        : { zh: `BE: ${prevTxidBE.slice(0, 12)}…${prevTxidBE.slice(-8)}`, en: `BE: ${prevTxidBE.slice(0, 12)}…${prevTxidBE.slice(-8)}` },
      detail: inputIsCoinbase
        ? {
            zh: '区块首笔 Coinbase 铸币交易没有前置 UTXO，因此 32 字节前序哈希全部填 0x00，凭空按共识规则铸造新比特币。',
            en: 'A block coinbase transaction spends no prior UTXO, so its 32-byte prevout hash is all 0x00 bytes—minting new BTC per consensus rules.',
          }
        : {
            zh: '比特币网络底层按小端序（Little-Endian）存储 32 字节前序 TxID；区块浏览器展示的大端序（Big-Endian）需将全部 32 字节逐字节反转。',
            en: 'Bitcoin wire format serializes the 32-byte prevout TxID in internal Little-Endian byte order; explorers reverse all 32 bytes for Big-Endian RPC display.',
          },
      decoded: {
        txidLE: prevTxidLE,
        txidBE: prevTxidBE,
        isNullOutpoint: isNullPrevout,
      },
    });

    pushSeg({
      id: `vin-${i}-vout`,
      kind: 'vout-index',
      group: 'inputs',
      inputIndex: i,
      start: prevVoutStart,
      end: prevVoutEnd,
      label: { zh: `输入 #${i} · 输出索引 (vout)`, en: `Input #${i} · Output Index (vout)` },
      summary: inputIsCoinbase
        ? { zh: '0xffffffff (Coinbase 哨兵值)', en: '0xffffffff (Coinbase sentinel)' }
        : { zh: `索引 #${prevVout}`, en: `Index #${prevVout}` },
      detail: inputIsCoinbase
        ? {
            zh: '4 字节小端序 0xffffffff（十进制 4294967295），与 32 字节全零哈希共同标识这是一笔 Coinbase 铸币输入。',
            en: '4-byte LE 0xffffffff (4,294,967,295), paired with the 32-byte null hash to mark a coinbase input.',
          }
        : {
            zh: `4 字节小端序整数，指向前序交易中的第 #${prevVout} 号输出（从 0 开始计数）。`,
            en: `4-byte little-endian uint32 selecting output #${prevVout} (0-indexed) of the referenced previous transaction.`,
          },
      decoded: { voutIndex: prevVout, isCoinbaseSentinel: prevVout === 0xffffffff },
    });

    // scriptSig length varint
    const scriptLenRes = readCompactSizeFast(bytes, offset);
    if (!scriptLenRes.ok || !scriptLenRes.canonical) {
      return {
        ok: false,
        errorCode: 'INVALID_SCRIPTSIG_LEN',
        error: scriptLenRes.error || `Non-canonical scriptSig length in input #${i}.`,
      };
    }
    const scriptLen = Number(scriptLenRes.value);
    if (inputIsCoinbase && (scriptLen < 2 || scriptLen > 100)) {
      return {
        ok: false,
        errorCode: 'INVALID_COINBASE_SCRIPTSIG_LEN',
        error: `Coinbase scriptSig length must be 2–100 bytes (got ${scriptLen}).`,
      };
    }
    const scriptLenStart = offset;
    const scriptLenEnd = offset + scriptLenRes.size;
    offset = scriptLenEnd;

    if (offset + scriptLen > totalBytes) {
      return {
        ok: false,
        errorCode: 'TRUNCATED_SCRIPTSIG',
        error: `Truncated scriptSig in input #${i}: declared ${scriptLen} bytes, only ${totalBytes - offset} remain.`,
      };
    }

    pushSeg({
      id: `vin-${i}-script-len`,
      kind: 'varint',
      group: 'inputs',
      inputIndex: i,
      start: scriptLenStart,
      end: scriptLenEnd,
      label: { zh: `输入 #${i} · ScriptSig 长度`, en: `Input #${i} · ScriptSig Length` },
      summary:
        scriptLen === 0
          ? { zh: '0 字节（原生隔离见证 / Taproot 签名已移入 Witness）', en: '0 bytes (Native SegWit / Taproot moved sig to Witness)' }
          : { zh: `${scriptLen} 字节`, en: `${scriptLen} bytes` },
      detail:
        scriptLen === 0
          ? {
              zh: '长度 0x00 表示旧式 scriptSig 完全留空——原生 SegWit（P2WPKH）与 Taproot（P2TR）将解锁签名彻底迁入尾部 Witness 见证栈，从根源消除交易延展性。',
              en: 'Length 0x00 leaves legacy scriptSig empty—native SegWit (P2WPKH) and Taproot (P2TR) move signatures to the trailing witness stack, eliminating txid malleability.',
            }
          : {
              zh: `CompactSize 变长整数，声明紧随其后的解锁脚本（scriptSig）占 ${scriptLen} 字节。`,
              en: `CompactSize varint declaring a ${scriptLen}-byte unlocking script (scriptSig) immediately following.`,
            },
      decoded: { value: scriptLen },
    });

    const scriptStart = offset;
    const scriptEnd = offset + scriptLen;
    const scriptHex = normalizedHex.slice(scriptStart * 2, scriptEnd * 2);
    offset = scriptEnd;

    let scriptMeta = null;
    if (scriptLen > 0) {
      if (inputIsCoinbase) {
        const cb = decodeCoinbaseHex(scriptHex);
        const dis = decodeBitcoinScriptHex(scriptHex);
        const readable = cb.ok ? cb.readableText : '';
        if (dis.ok && dis.extractedTexts.length > 0) {
          extractedTexts.push(...dis.extractedTexts);
        }
        scriptMeta = {
          kind: 'coinbase',
          bip34Height: cb.ok ? cb.bip34Height : null,
          readableText: readable,
          extractedTexts: dis.ok ? dis.extractedTexts : [],
        };
        pushSeg({
          id: `vin-${i}-scriptsig`,
          kind: 'script-sig',
          group: 'inputs',
          inputIndex: i,
          start: scriptStart,
          end: scriptEnd,
          label: { zh: '输入 #0 · Coinbase 任意数据脚本 (scriptSig)', en: 'Input #0 · Coinbase ScriptSig Payload' },
          summary: dis.ok && dis.extractedTexts[0]
            ? { zh: `内嵌文本：「${dis.extractedTexts[0].slice(0, 42)}${dis.extractedTexts[0].length > 42 ? '…' : ''}」`, en: `Embedded text: "${dis.extractedTexts[0].slice(0, 42)}${dis.extractedTexts[0].length > 42 ? '…' : ''}"` }
            : { zh: `${scriptLen} 字节矿工 Coinbase 负载`, en: `${scriptLen}-byte miner coinbase payload` },
          detail: {
            zh: 'Coinbase scriptSig 可携带 2–100 字节任意数据。创世区块在此刻下难度目标 nBits（04ffff001d）、extranonce 与《泰晤士报》头版标题。',
            en: 'Coinbase scriptSig carries 2–100 bytes of arbitrary data. In Genesis Block #0, Satoshi packed nBits (04ffff001d), extranonce, and The Times front-page headline here.',
          },
          decoded: scriptMeta,
        });
      } else {
        const dis = disassembleScriptOpsBytes(bytes, scriptStart, scriptEnd);
        const isNestedP2wpkh =
          dis.ops.length === 1 &&
          dis.firstKindIsData &&
          dis.firstByteLen === 22 &&
          dis.firstDataOffset + 2 <= scriptEnd &&
          bytes[dis.firstDataOffset] === 0x00 &&
          bytes[dis.firstDataOffset + 1] === 0x14;
        scriptMeta = {
          kind: isNestedP2wpkh ? 'P2SH-P2WPKH' : 'legacy-scriptsig',
          tokenCount: dis.ops.length,
          ops: dis.ops,
          isNestedP2wpkh,
        };
        pushSeg({
          id: `vin-${i}-scriptsig`,
          kind: 'script-sig',
          group: 'inputs',
          inputIndex: i,
          start: scriptStart,
          end: scriptEnd,
          label: isNestedP2wpkh
            ? { zh: `输入 #${i} · 兼容隔离见证赎回脚本 (P2SH-P2WPKH)`, en: `Input #${i} · Nested SegWit RedeemScript (P2SH-P2WPKH)` }
            : { zh: `输入 #${i} · 解锁脚本 (scriptSig)`, en: `Input #${i} · Unlocking Script (scriptSig)` },
          summary: isNestedP2wpkh
            ? { zh: 'OP_0 + 20 字节公钥哈希（签名位于尾部 Witness）', en: 'OP_0 + 20-byte pubkey hash (sig lives in Witness)' }
            : { zh: `${scriptLen} 字节（含 DER 签名${dis.ops.length >= 2 ? ' + 公钥' : ''}）`, en: `${scriptLen} bytes (DER signature${dis.ops.length >= 2 ? ' + pubkey' : ''})` },
          detail: isNestedP2wpkh
            ? {
                zh: '2017 年 SegWit 激活初期的兼容封装：scriptSig 仅推送 22 字节嵌套见证程序（0014 + hash160），真实 ECDSA 签名和公钥放在尾部 Witness 栈中，让旧钱包也能向其转账。',
                en: 'Early SegWit compatibility wrapper: scriptSig only pushes the 22-byte witness program (0014 + hash160) while the actual signature and pubkey live in the trailing witness stack.',
              }
            : {
                zh: '旧式交易（P2PK / P2PKH）将 DER 编码的 ECDSA 签名（及可选公钥）直接塞入 scriptSig；由于签名参与 TxID 哈希计算，2017 年前存在交易延展性隐患。',
                en: 'Legacy P2PK/P2PKH transactions embed DER-encoded ECDSA signatures (and optional pubkey) directly in scriptSig, which gets hashed into TxID—causing pre-SegWit malleability.',
              },
          decoded: scriptMeta,
        });
      }
    }

    // sequence (4 bytes uint32 LE)
    if (offset + 4 > totalBytes) {
      return {
        ok: false,
        errorCode: 'TRUNCATED_SEQUENCE',
        error: `Truncated nSequence in input #${i} at byte ${offset}.`,
      };
    }
    const seqStart = offset;
    const seqEnd = offset + 4;
    const sequence = readUint32LE(bytes, seqStart);
    const seqHex = formatHexUint32(sequence);
    const seqDesc = describeSequence(sequence, seqHex);
    offset = seqEnd;

    pushSeg({
      id: `vin-${i}-sequence`,
      kind: 'sequence',
      group: 'inputs',
      inputIndex: i,
      start: seqStart,
      end: seqEnd,
      label: { zh: `输入 #${i} · 序列号 (nSequence)`, en: `Input #${i} · Sequence (nSequence)` },
      summary: seqDesc,
      detail: {
        zh: '4 字节小端序字段，原用于交易替换，如今控制 nLockTime 生效、BIP125 手续费替换（RBF）与 BIP68 相对时间锁。',
        en: '4-byte little-endian field controlling nLockTime activation, BIP125 Replace-By-Fee (RBF), and BIP68 relative timelocks.',
      },
      decoded: { sequence, hex: seqHex },
    });

    inputs.push({
      index: i,
      prevTxidLE,
      prevTxidBE,
      prevVout,
      isCoinbase: inputIsCoinbase,
      scriptSigHex: scriptHex,
      scriptSigLen: scriptLen,
      sequence,
      witness: [],
    });
  }

  // 5. vout_count (CompactSize varint)
  const voutCountRes = readCompactSizeFast(bytes, offset);
  if (!voutCountRes.ok || !voutCountRes.canonical) {
    return {
      ok: false,
      errorCode: 'INVALID_VOUT_COUNT',
      error: voutCountRes.error || 'Non-canonical CompactSize for vout count.',
    };
  }
  const voutCount = Number(voutCountRes.value);
  if (voutCount <= 0 || voutCount > MAX_IO_COUNT) {
    return {
      ok: false,
      errorCode: 'INVALID_VOUT_COUNT',
      error: `Invalid transaction output count: ${voutCountRes.value.toString()}.`,
    };
  }
  pushSeg({
    id: 'vout-count',
    kind: 'varint',
    group: 'outputs',
    start: offset,
    end: offset + voutCountRes.size,
    label: { zh: '输出数量 (CompactSize Varint)', en: 'Output Count (CompactSize Varint)' },
    summary: { zh: `${voutCount} 笔输出`, en: `${voutCount} output${voutCount > 1 ? 's' : ''}` },
    detail: {
      zh: `CompactSize 变长整数，声明本交易创建 ${voutCount} 个新的输出（UTXO 或不可花费的 OP_RETURN 数据输出）。`,
      en: `CompactSize varint declaring ${voutCount} new output${voutCount > 1 ? 's' : ''} (spendable UTXOs or provably unspendable OP_RETURN outputs).`,
    },
    decoded: { value: voutCount },
  });
  offset += voutCountRes.size;

  let totalOutputSats = 0n;

  // 6. Outputs loop
  for (let o = 0; o < voutCount; o += 1) {
    if (offset + 8 > totalBytes) {
      return {
        ok: false,
        errorCode: 'TRUNCATED_OUTPUT_VALUE',
        error: `Truncated satoshi value in output #${o} at byte ${offset}.`,
      };
    }

    const valStart = offset;
    const valEnd = offset + 8;
    const sats = readUint64LE(bytes, valStart);
    totalOutputSats += sats;
    if (sats > MAX_MONEY_SATS || totalOutputSats > MAX_MONEY_SATS) {
      return {
        ok: false,
        errorCode: 'OUTPUT_VALUE_OUT_OF_RANGE',
        error: `Output #${o} / total value (${totalOutputSats.toString()} sats) exceeds 21,000,000 BTC money range.`,
      };
    }
    const btcStr = formatSatoshisToBtc(sats);
    const satsStr = formatSatsNumber(sats);
    offset = valEnd;

    pushSeg({
      id: `vout-${o}-value`,
      kind: 'value',
      group: 'outputs',
      outputIndex: o,
      start: valStart,
      end: valEnd,
      label: { zh: `输出 #${o} · 金额 (Satoshis)`, en: `Output #${o} · Value (Satoshis)` },
      summary: {
        zh: `${btcStr} BTC（${satsStr} 聪）`,
        en: `${btcStr} BTC (${satsStr} sats)`,
      },
      detail: {
        zh:
          sats === 0n
            ? '8 字节小端序 64 位无符号整数（全零 = 0 聪），常用于 OP_RETURN 数据/符文输出，避免永久销毁比特币。'
            : `8 字节小端序 64 位无符号整数，比特币底层不存浮点数，全部按最小单位「聪（satoshi）」记账（1 BTC = 100,000,000 聪），此处精确等于 ${satsStr} 聪。`,
        en:
          sats === 0n
            ? '8-byte little-endian uint64 (all zero = 0 satoshis), standard for OP_RETURN data/Runes outputs so no BTC is burned.'
            : `8-byte little-endian uint64 integer. Bitcoin never uses floating point on the wire; all amounts are exact satoshis (1 BTC = 100,000,000 sats). Here: exactly ${satsStr} sats.`,
      },
      decoded: { satoshis: sats.toString(), btc: btcStr },
    });

    // scriptPubKey length varint
    const spkLenRes = readCompactSizeFast(bytes, offset);
    if (!spkLenRes.ok || !spkLenRes.canonical) {
      return {
        ok: false,
        errorCode: 'INVALID_SPK_LEN',
        error: spkLenRes.error || `Non-canonical scriptPubKey length in output #${o}.`,
      };
    }
    const spkLen = Number(spkLenRes.value);
    const spkLenStart = offset;
    const spkLenEnd = offset + spkLenRes.size;
    offset = spkLenEnd;

    if (offset + spkLen > totalBytes) {
      return {
        ok: false,
        errorCode: 'TRUNCATED_SPK',
        error: `Truncated scriptPubKey in output #${o}: declared ${spkLen} bytes, only ${totalBytes - offset} remain.`,
      };
    }

    pushSeg({
      id: `vout-${o}-spk-len`,
      kind: 'varint',
      group: 'outputs',
      outputIndex: o,
      start: spkLenStart,
      end: spkLenEnd,
      label: { zh: `输出 #${o} · 锁定脚本长度`, en: `Output #${o} · ScriptPubKey Length` },
      summary: { zh: `${spkLen} 字节`, en: `${spkLen} bytes` },
      detail: {
        zh: `CompactSize 变长整数，声明输出 #${o} 的锁定脚本（scriptPubKey）长度为 ${spkLen} 字节。`,
        en: `CompactSize varint specifying the ${spkLen}-byte locking script (scriptPubKey) for output #${o}.`,
      },
      decoded: { value: spkLen },
    });

    const spkStart = offset;
    const spkEnd = offset + spkLen;
    const spkHex = normalizedHex.slice(spkStart * 2, spkEnd * 2);
    offset = spkEnd;

    const spkDis = spkLen > 0 ? disassembleScriptOpsBytes(bytes, spkStart, spkEnd) : null;
    const scriptType = spkDis ? classifyScriptPubKeyBytes(spkDis) : 'UNKNOWN';

    let outputOpReturnText = null;
    let outputRunestone = null;

    if (spkLen > 0) {
      if (scriptType === 'OP_RETURN') {
        const dis = decodeBitcoinScriptHex(spkHex);
        if (spkLen >= 3 && bytes[spkStart] === 0x6a && bytes[spkStart + 1] === 0x5d) {
          outputRunestone = decodeRunestoneScriptHex(spkHex);
        }
        if (outputRunestone) {
          runestone = outputRunestone;
        } else {
          // Extract clean readable UTF-8 from all push tokens after OP_RETURN
          const dataTokens = dis.tokens.filter((t) => t.kind === 'data');
          if (dis.extractedTexts.length > 0) {
            outputOpReturnText = dis.extractedTexts.join(' ');
            extractedTexts.push(...dis.extractedTexts);
          } else if (dataTokens.length > 0) {
            outputOpReturnText = dataTokens.map((t) => t.text).join(' ');
          }
        }

        pushSeg({
          id: `vout-${o}-spk`,
          kind: 'op-return',
          group: 'outputs',
          outputIndex: o,
          start: spkStart,
          end: spkEnd,
          label: outputRunestone
            ? { zh: `输出 #${o} · Runes 符文石 (OP_RETURN OP_13)`, en: `Output #${o} · Runes Runestone (OP_RETURN OP_13)` }
            : { zh: `输出 #${o} · OP_RETURN 链上留言 (UTF-8)`, en: `Output #${o} · OP_RETURN Payload (UTF-8)` },
          summary: outputRunestone
            ? {
                zh: `蚀刻符文 ${outputRunestone.spacedRuneName || 'Runestone'}${outputRunestone.symbol ? ` (${outputRunestone.symbol})` : ''}`,
                en: `Etches ${outputRunestone.spacedRuneName || 'Runestone'}${outputRunestone.symbol ? ` (${outputRunestone.symbol})` : ''}`,
              }
            : {
                zh: outputOpReturnText ? `「${outputOpReturnText}」` : 'OP_RETURN 不可花费数据负载',
                en: outputOpReturnText ? `"${outputOpReturnText}"` : 'Provably unspendable OP_RETURN payload',
              },
          detail: outputRunestone
            ? {
                zh: '0x6a（OP_RETURN）后紧跟 0x5d（OP_13）是 Runes 协议的魔数标识。其后数据由无符号 LEB128 变长整数对编码，携带符文名称、分隔点位掩码、Unicode 符号、精度与预挖条款，节点可从 UTXO 集安全剪枝。',
                en: '0x6a (OP_RETURN) followed by 0x5d (OP_13) is the Runes protocol magic tag. The payload encodes unsigned LEB128 tag-value integers for rune name, spacer bitmask, symbol, divisibility, and mint terms—keeping the UTXO set clean.',
              }
            : {
                zh: '操作码 0x6a（OP_RETURN）立即令脚本执行失败，因此该输出在数学上不可花费，节点无需将其存入 UTXO 集合，成为永久刻录 UTF-8 文本与哈希承诺的标准通道。',
                en: 'Opcode 0x6a (OP_RETURN) immediately marks the output provably unspendable so nodes prune it from the UTXO set, making it the standard channel for permanent UTF-8 messages and cryptographic commitments.',
              },
          decoded: {
            scriptType,
            utf8Text: outputOpReturnText,
            runestone: outputRunestone,
            ops: spkDis.ops,
          },
        });
      } else {
        const typeDescMap = {
          P2PK: {
            zh: '早期「支付到公钥（Pay-to-Public-Key）」锁定脚本：直接裸露 65 字节未压缩公钥 + OP_CHECKSIG（0xac），中本聪与哈尔·芬尼早期均使用此格式。',
            en: 'Early Pay-to-Public-Key locking script exposing a raw 65-byte uncompressed public key followed by OP_CHECKSIG (0xac)—used by Satoshi and Hal Finney in 2009.',
          },
          P2PKH: {
            zh: '经典「支付到公钥哈希（P2PKH）」：OP_DUP (76) OP_HASH160 (a9) <20 字节地址哈希> OP_EQUALVERIFY (88) OP_CHECKSIG (ac)，对应 1 开头传统地址。',
            en: 'Classic Pay-to-Public-Key-Hash (P2PKH): OP_DUP (76) OP_HASH160 (a9) <20-byte hash160> OP_EQUALVERIFY (88) OP_CHECKSIG (ac), corresponding to legacy "1..." addresses.',
          },
          P2SH: {
            zh: 'BIP16「支付到脚本哈希（P2SH）」：OP_HASH160 (a9) <20 字节脚本哈希> OP_EQUAL (87)，对应 3 开头地址，常用于多签或兼容隔离见证。',
            en: 'BIP16 Pay-to-Script-Hash (P2SH): OP_HASH160 (a9) <20-byte script hash> OP_EQUAL (87), powering "3..." multisig and nested SegWit addresses.',
          },
          P2WPKH: {
            zh: 'BIP141 原生隔离见证 v0（P2WPKH）：OP_0 (00) + 20 字节公钥哈希，对应 bc1q 开头 Bech32 地址，大幅降低手续费并消除延展性。',
            en: 'BIP141 Native SegWit v0 (P2WPKH): OP_0 (00) + 20-byte pubkey hash, producing "bc1q..." Bech32 addresses with lower fees and zero malleability.',
          },
          P2WSH: {
            zh: 'BIP141 原生隔离见证脚本哈希（P2WSH）：OP_0 (00) + 32 字节 SHA-256 脚本哈希，用于闪电网络通道与多签合约。',
            en: 'BIP141 Native SegWit Script Hash (P2WSH): OP_0 (00) + 32-byte SHA-256 script hash, powering Lightning channels and multisig vaults.',
          },
          P2TR: {
            zh: 'BIP341 Taproot 见证版本 v1（P2TR）：OP_1 (51) + OP_PUSHBYTES_32 (20) + 32 字节仅 X 坐标公钥（x-only pubkey），对应 bc1p 开头 Bech32m 地址，单签与复杂脚本树外观完全一致。',
            en: 'BIP341 Taproot witness v1 (P2TR): OP_1 (51) + OP_PUSHBYTES_32 (20) + 32-byte x-only public key ("bc1p..." Bech32m), making single-sig and complex MAST trees indistinguishable on-chain.',
          },
          CUSTOM: {
            zh: `自定义比特币脚本（${spkLen} 字节），通过逆波兰堆栈虚拟机求值。`,
            en: `Custom Bitcoin Script (${spkLen} bytes) evaluated on Bitcoin's stack-based VM.`,
          },
        };

        pushSeg({
          id: `vout-${o}-spk`,
          kind: 'script-pubkey',
          group: 'outputs',
          outputIndex: o,
          start: spkStart,
          end: spkEnd,
          label: { zh: `输出 #${o} · 锁定脚本 (${scriptType})`, en: `Output #${o} · Locking Script (${scriptType})` },
          summary: {
            zh: `${scriptType} · ${spkDis.ops.join(' ')}`,
            en: `${scriptType} · ${spkDis.ops.join(' ')}`,
          },
          detail: Object.hasOwn(typeDescMap, scriptType) ? typeDescMap[scriptType] : typeDescMap.CUSTOM,
          decoded: {
            scriptType,
            ops: spkDis.ops,
          },
        });
      }
    }

    outputs.push({
      index: o,
      satoshis: sats,
      btc: btcStr,
      scriptPubKeyHex: spkHex,
      scriptType,
      opReturnText: outputOpReturnText,
      runestone: outputRunestone,
    });
  }

  const nonWitnessBodyEnd = offset;

  // 7. Witness Stacks (BIP144, only if isSegWit)
  if (isSegWit) {
    for (let i = 0; i < vinCount; i += 1) {
      const itemCountRes = readCompactSizeFast(bytes, offset);
      if (!itemCountRes.ok || !itemCountRes.canonical) {
        return {
          ok: false,
          errorCode: 'INVALID_WITNESS_COUNT',
          error: itemCountRes.error || `Non-canonical witness stack count for input #${i}.`,
        };
      }
      const itemCount = Number(itemCountRes.value);
      if (itemCount > MAX_WITNESS_ITEMS) {
        return {
          ok: false,
          errorCode: 'INVALID_WITNESS_COUNT',
          error: `Witness stack item count exceeds cap (${itemCount}).`,
        };
      }
      pushSeg({
        id: `wit-${i}-count`,
        kind: 'varint',
        group: 'witness',
        inputIndex: i,
        start: offset,
        end: offset + itemCountRes.size,
        label: { zh: `输入 #${i} · 见证栈元素数`, en: `Input #${i} · Witness Stack Count` },
        summary: { zh: `${itemCount} 项见证数据`, en: `${itemCount} witness item${itemCount !== 1 ? 's' : ''}` },
        detail: {
          zh: `CompactSize 变长整数，声明输入 #${i} 在 BIP141 见证区携带 ${itemCount} 个堆栈元素。见证区按 1/4 折扣计入区块权重（Weight）。`,
          en: `CompactSize varint declaring ${itemCount} witness stack element${itemCount !== 1 ? 's' : ''} for input #${i}. Witness bytes receive the 75% BIP141 weight discount.`,
        },
        decoded: { value: itemCount },
      });
      offset += itemCountRes.size;

      for (let w = 0; w < itemCount; w += 1) {
        const itemLenRes = readCompactSizeFast(bytes, offset);
        if (!itemLenRes.ok || !itemLenRes.canonical) {
          return {
            ok: false,
            errorCode: 'INVALID_WITNESS_ITEM_LEN',
            error: itemLenRes.error || `Non-canonical witness item length for input #${i} item #${w}.`,
          };
        }
        const itemLen = Number(itemLenRes.value);
        const itemLenStart = offset;
        const itemLenEnd = offset + itemLenRes.size;
        offset = itemLenEnd;

        if (offset + itemLen > totalBytes) {
          return {
            ok: false,
            errorCode: 'TRUNCATED_WITNESS_ITEM',
            error: `Truncated witness item #${w} for input #${i}: declared ${itemLen} bytes, only ${totalBytes - offset} remain.`,
          };
        }

        pushSeg({
          id: `wit-${i}-${w}-len`,
          kind: 'varint',
          group: 'witness',
          inputIndex: i,
          start: itemLenStart,
          end: itemLenEnd,
          label: { zh: `见证栈 [${i}.${w}] · 长度`, en: `Witness [${i}.${w}] · Item Length` },
          summary: { zh: `${itemLen} 字节`, en: `${itemLen} bytes` },
          detail: {
            zh: `声明第 ${w + 1} 个见证堆栈元素的字节长度（${itemLen} B）。`,
            en: `Declares the byte length (${itemLen} B) of witness stack item #${w}.`,
          },
          decoded: { value: itemLen },
        });

        const itemStart = offset;
        const itemEnd = offset + itemLen;
        const itemHex = normalizedHex.slice(itemStart * 2, itemEnd * 2);
        offset = itemEnd;

        inputs[i].witness.push(itemHex);

        if (itemLen > 0) {
          const ordEnv = hasOrdMarkerBytes(bytes, itemStart, itemEnd)
            ? decodeOrdinalsEnvelopeHex(itemHex)
            : null;
          if (ordEnv && !ordinalsEnvelope) {
            ordinalsEnvelope = ordEnv;
          }

          const firstByte = bytes[itemStart];
          const isSchnorr = (itemLen === 64 || itemLen === 65) && (itemCount === 1 || w === 0);
          const isDerEcdsa = !isSchnorr && firstByte === 0x30 && itemLen >= 68 && itemLen <= 73;
          const isCompressedPubkey = itemLen === 33 && (firstByte === 0x02 || firstByte === 0x03) && w === itemCount - 1 && !ordEnv;
          const isTaprootControlBlock =
            itemCount >= 2 &&
            w === itemCount - 1 &&
            itemLen >= 33 &&
            (firstByte & 0xfe) === 0xc0 &&
            (itemLen - 1) % 32 === 0;

          let role = 'witness-item';
          let label = { zh: `见证栈 [${i}.${w}] · 见证数据`, en: `Witness [${i}.${w}] · Stack Item` };
          let summary = { zh: `${itemLen} 字节见证数据`, en: `${itemLen}-byte witness element` };
          let detail = {
            zh: '存储在 BIP141 见证区的解锁数据，不参与 TxID 哈希计算，仅参与 wTxID 哈希。',
            en: 'Unlocking data stored in the BIP141 witness area—excluded from TxID hashing and hashed only into wTxID.',
          };

          if (ordEnv) {
            role = 'ordinals-tapscript';
            label = {
              zh: `见证栈 [${i}.${w}] · Ordinals 铭文信封 Tapscript`,
              en: `Witness [${i}.${w}] · Ordinals Envelope Tapscript`,
            };
            summary = ordEnv.hasRuneCommitment
              ? {
                  zh: `OP_FALSE OP_IF "ord" … OP_ENDIF（含 Rune 提交承诺，${itemLen} B）`,
                  en: `OP_FALSE OP_IF "ord" … OP_ENDIF (with Rune commitment, ${itemLen} B)`,
                }
              : {
                  zh: `OP_FALSE OP_IF "ord" ${ordEnv.contentType || ''} … OP_ENDIF (${itemLen} B)`,
                  en: `OP_FALSE OP_IF "ord" ${ordEnv.contentType || ''} … OP_ENDIF (${itemLen} B)`,
                };
            detail = {
              zh: 'Taproot 脚本路径花费中的典型 Ordinals「不可执行信封」：通过 OP_FALSE (0x00) OP_IF (0x63) 跳过执行，在栈外安全封装 "ord" (6f7264) 魔数、铭文内容或 Runes 防抢注提交承诺，并以 OP_ENDIF (0x68) 闭合。',
              en: 'Canonical Ordinals Tapscript "envelope": OP_FALSE (0x00) OP_IF (0x63) creates an unexecuted branch carrying the "ord" (6f7264) protocol tag, inscription MIME/payload or Runes anti-front-running commitment, closed by OP_ENDIF (0x68).',
            };
          } else if (isTaprootControlBlock) {
            role = 'taproot-control-block';
            const leafVersion = firstByte & 0xfe;
            const parity = firstByte & 1;
            label = {
              zh: `见证栈 [${i}.${w}] · Taproot 控制块 (Control Block)`,
              en: `Witness [${i}.${w}] · Taproot Control Block`,
            };
            summary = {
              zh: `leafVersion=0x${leafVersion.toString(16)}, parity=${parity}, 32B 内部公钥`,
              en: `leafVersion=0x${leafVersion.toString(16)}, parity=${parity}, 32B internal key`,
            };
            detail = {
              zh: 'BIP341 脚本路径花费的最后一个见证项：首字节编码 Tapscript 叶子版本（0xc0）与公钥奇偶性，后 32 字节为内部公钥（及可选默克尔证明路径），向全网证明该脚本确实承诺在输出公钥内。',
              en: 'Final witness item of a BIP341 script-path spend: byte 0 encodes leaf version (0xc0) + parity bit, followed by the 32-byte internal key (and optional MAST Merkle proof) proving the revealed script matches the output key.',
            };
          } else if (isSchnorr) {
            role = 'schnorr-sig';
            label = {
              zh: `见证栈 [${i}.${w}] · BIP340 Schnorr 签名`,
              en: `Witness [${i}.${w}] · BIP340 Schnorr Signature`,
            };
            summary = {
              zh: `${itemLen} 字节定长 Schnorr 签名（无 DER 冗余）`,
              en: `${itemLen}-byte fixed Schnorr signature (no DER overhead)`,
            };
            detail = {
              zh: 'Taproot 引入的 BIP340 椭圆曲线 Schnorr 签名：严格 64 字节（默认 SIGHASH_DEFAULT），相比 71–73 字节的旧式 DER ECDSA 签名更紧凑、支持线性聚合与批量验证。',
              en: 'BIP340 Schnorr signature introduced by Taproot: compact fixed 64 bytes (SIGHASH_DEFAULT) vs 71–73-byte DER ECDSA, enabling key aggregation and batch verification.',
            };
          } else if (isDerEcdsa) {
            role = 'ecdsa-sig';
            label = {
              zh: `见证栈 [${i}.${w}] · ECDSA 签名 (Witness)`,
              en: `Witness [${i}.${w}] · ECDSA Signature (Witness)`,
            };
            summary = {
              zh: `${itemLen} 字节 DER 编码 ECDSA 签名 + SIGHASH 字节`,
              en: `${itemLen}-byte DER ECDSA signature + SIGHASH byte`,
            };
            detail = {
              zh: '放置在 SegWit 见证栈中的 DER 编码 ECDSA 签名（以 0x30 开头），与交易主体隔离，第三方无法篡改签名来改变 TxID。',
              en: 'DER-encoded ECDSA signature (starting with 0x30) segregated into the witness stack so third parties can no longer malleate the signature to alter the TxID.',
            };
          } else if (isCompressedPubkey) {
            role = 'compressed-pubkey';
            label = {
              zh: `见证栈 [${i}.${w}] · 33 字节压缩公钥`,
              en: `Witness [${i}.${w}] · 33-Byte Compressed Pubkey`,
            };
            summary = {
              zh: `前缀 0x${BYTE_TO_HEX[firstByte]} + 32 字节 X 坐标`,
              en: `Prefix 0x${BYTE_TO_HEX[firstByte]} + 32-byte X coordinate`,
            };
            detail = {
              zh: '33 字节 secp256k1 压缩公钥（0x02/0x03 标识 Y 坐标奇偶性），其 HASH160 必须精确匹配输入对应的 20 字节公钥哈希。',
              en: '33-byte secp256k1 compressed public key (0x02/0x03 denotes Y parity) whose HASH160 must match the input’s 20-byte witness pubkey hash.',
            };
          }

          pushSeg({
            id: `wit-${i}-${w}`,
            kind: 'witness',
            group: 'witness',
            inputIndex: i,
            start: itemStart,
            end: itemEnd,
            label,
            summary,
            detail,
            decoded: {
              role,
              byteLength: itemLen,
              ordinalsEnvelope: ordEnv,
            },
          });
        }
      }
    }
  }

  // 8. Locktime (4 bytes uint32 LE)
  if (offset + 4 !== totalBytes) {
    return {
      ok: false,
      errorCode: offset + 4 > totalBytes ? 'TRUNCATED_LOCKTIME' : 'TRAILING_BYTES',
      error:
        offset + 4 > totalBytes
          ? `Truncated nLockTime at byte ${offset} (expected 4 bytes, got ${totalBytes - offset}).`
          : `Unexpected trailing data: ${totalBytes - (offset + 4)} unparsed byte(s) after nLockTime.`,
    };
  }

  const locktimeStart = offset;
  const locktimeEnd = offset + 4;
  const locktime = readUint32LE(bytes, locktimeStart);
  const locktimeDesc = describeLocktime(locktime);

  pushSeg({
    id: 'locktime',
    kind: 'locktime',
    group: 'footer',
    start: locktimeStart,
    end: locktimeEnd,
    label: { zh: '时间锁 (nLockTime)', en: 'Locktime (nLockTime)' },
    summary: locktimeDesc,
    detail: {
      zh: '4 字节小端序无符号整数：0 表示立即生效；小于 500,000,000 表示最早打包区块高度（现代钱包常设为当前高度以防矿工费率狙击）；大于等于 5 亿表示 Unix 时间戳。',
      en: '4-byte little-endian uint32: 0 means immediately valid; < 500,000,000 specifies earliest block height (used by modern wallets for anti-fee-sniping); >= 500,000,000 specifies a Unix timestamp.',
    },
    decoded: { locktime },
  });

  if (isSegWit && !inputs.some((inp) => inp.witness.length > 0)) {
    return {
      ok: false,
      errorCode: 'EMPTY_SEGWIT_WITNESS',
      error: 'SegWit transaction declares marker/flag 0x00 0x01 with no witness stack items.',
    };
  }

  // Runtime invariant: segments must partition [0, totalBytes) with zero gaps or overlaps
  let expectedStart = 0;
  for (let sIdx = 0; sIdx < segments.length; sIdx += 1) {
    const seg = segments[sIdx];
    if (seg.start !== expectedStart || seg.end <= seg.start) {
      return {
        ok: false,
        errorCode: 'SEGMENT_CONTINUITY_ERROR',
        error: `Internal byte-segment continuity failure at byte ${expectedStart}.`,
      };
    }
    expectedStart = seg.end;
  }
  if (expectedStart !== totalBytes) {
    return {
      ok: false,
      errorCode: 'SEGMENT_CONTINUITY_ERROR',
      error: `Internal byte-segment coverage mismatch: expected ${totalBytes}, got ${expectedStart}.`,
    };
  }

  // 9. Compute canonical wTxID & TxID via live SHA-256d
  const wtxid = sha256dReversedHex(bytes);
  let txid = wtxid;
  let baseSize = totalBytes;

  if (isSegWit) {
    const bodyLen = nonWitnessBodyEnd - nonWitnessBodyStart;
    baseSize = 4 + bodyLen + 4;
    txid = sha256dReversedHexFromSlices(
      bytes,
      0,
      4,
      nonWitnessBodyStart,
      nonWitnessBodyEnd,
      locktimeStart,
      locktimeEnd
    );
  }

  const weight = baseSize * 3 + totalBytes;
  const vsize = Math.ceil(weight / 4);

  return {
    ok: true,
    normalizedHex,
    byteLength: totalBytes,
    baseSize,
    weight,
    vsize,
    version,
    locktime,
    isSegWit,
    isCoinbase,
    txid,
    wtxid,
    vinCount,
    voutCount,
    inputs,
    outputs,
    totalOutputSats,
    totalOutputBtc: formatSatoshisToBtc(totalOutputSats),
    extractedTexts,
    runestone,
    ordinalsEnvelope,
    segments,
  };
}
