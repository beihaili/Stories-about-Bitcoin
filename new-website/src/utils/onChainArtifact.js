/**
 * Pure utilities for inspecting verified Bitcoin on-chain historical artifacts
 * (Genesis coinbase, historic block hashes, transaction IDs, and raw hex payloads).
 */

/**
 * Decode a hex string into readable UTF-8 / printable ASCII text,
 * replacing non-printable control bytes with dots for archival inspection.
 * @param {string} hex
 * @returns {string}
 */
export function decodeHexToAscii(hex) {
  if (typeof hex !== 'string') return '';
  const cleaned = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    return '';
  }

  const bytes = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }

  let output = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      output += String.fromCharCode(b);
    } else {
      output += '·';
    }
  }
  return output;
}

/**
 * Validate a 64-character lowercase Bitcoin block hash or transaction ID.
 * @param {string} hash
 * @returns {boolean}
 */
export function isValidHex64(hash) {
  return typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash);
}

/**
 * Format a 64-char hash into a compact readable fingerprint (first 12 + last 10).
 * @param {string} hash
 * @returns {string}
 */
export function formatHashShort(hash) {
  if (typeof hash !== 'string' || hash.length <= 24) return hash || '';
  return `${hash.slice(0, 12)}…${hash.slice(-10)}`;
}

/**
 * Format a Bitcoin block height with locale-friendly thousand separators.
 * @param {number} height
 * @returns {string}
 */
export function formatBlockHeight(height) {
  if (typeof height !== 'number' || !Number.isFinite(height)) return '';
  return `#${height.toLocaleString('en-US')}`;
}
