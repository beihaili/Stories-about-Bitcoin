import { describe, expect, it } from 'vitest';
import {
  decodeBitcoinScriptHex,
  decodeBytesToReadableText,
  decodeCoinbaseHex,
  decodeHexToAscii,
  isSafeExplorerUrl,
  reverseHexByteOrder,
} from '../onChainArtifact';

const REF_INVISIBLE_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

function refIsSafeCodePoint(cp) {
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
  return !REF_INVISIBLE_RE.test(String.fromCodePoint(cp));
}

function refReverseHex(hex) {
  if (typeof hex !== 'string' || hex.length > 524288 * 2) return '';
  const cleaned = hex.trim().replace(/^0x/i, '').replace(/\s+/g, '');
  if (!cleaned || cleaned.length > 524288 || cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
    return '';
  }
  const low = cleaned.toLowerCase();
  const pairs = [];
  for (let i = low.length - 2; i >= 0; i -= 2) {
    pairs.push(low.slice(i, i + 2));
  }
  return pairs.join('');
}

describe('onChainArtifact performance optimization bit-for-bit equivalence', () => {
  it('matches Unicode Cc/Cf/Zl/Zp & noncharacter filtering exhaustively across all 1,114,112 codepoints', () => {
    const encoder = new TextEncoder();
    // Batch all valid scalar values into a single buffer to verify every single codepoint rapidly
    const chunkCodePoints = [];
    const checkBatch = () => {
      const expected = chunkCodePoints
        .map((cp) => (refIsSafeCodePoint(cp) ? String.fromCodePoint(cp) : '·'))
        .join('');
      const rawStr = chunkCodePoints.map((cp) => String.fromCodePoint(cp)).join('');
      const decoded = decodeBytesToReadableText(new Uint8Array(encoder.encode(rawStr)));
      expect(decoded).toBe(expected);
      chunkCodePoints.length = 0;
    };

    for (let cp = 0; cp <= 0x10ffff; cp += 1) {
      if (cp >= 0xd800 && cp <= 0xdfff) continue;
      chunkCodePoints.push(cp);
      if (chunkCodePoints.length === 8192) checkBatch();
    }
    if (chunkCodePoints.length > 0) checkBatch();
  });

  it('matches reverseHexByteOrder, decodeHexToAscii, scripts, coinbase, and explorer URL guards across edge cases', () => {
    const hexCases = [
      '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f',
      '0x000000000019D6689C085AE165831E934FF763AE46A2A6C172B3F1B60A8CE26F',
      '  0Xdead beef 0102  ',
      '\u3000aabbccdd\u3000',
      'aabbcc',
      'abc', // odd length -> ''
      'zz00', // invalid hex -> ''
      '',
    ];
    for (const h of hexCases) {
      expect(reverseHexByteOrder(h)).toBe(refReverseHex(h));
    }

    const utf8ToHex = (s) =>
      Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, '0')).join('');

    // UTF-8 multi-byte + surrogate/overlong/truncated byte sequences
    const utf8Hex = utf8ToHex('比特币 2009 — Hello 🚀');
    expect(decodeHexToAscii(utf8Hex)).toBe('比特币 2009 — Hello 🚀');
    expect(decodeHexToAscii(`0x${utf8Hex.toUpperCase()}`)).toBe('比特币 2009 — Hello 🚀');
    expect(decodeHexToAscii('c0af80ff41')).toBe('····A');

    // Script disassembly with zero-copy subarray
    const msgHex = utf8ToHex('Satoshi 2009');
    const script = decodeBitcoinScriptHex(`6a0c${msgHex}`);
    expect(script.ok).toBe(true);
    expect(script.scriptType).toBe('OP_RETURN');
    expect(script.extractedTexts).toEqual(['Satoshi 2009']);
    expect(script.tokens[1]?.hex).toBe(msgHex);

    // Coinbase BIP34 height decoding
    const cb = decodeCoinbaseHex('032a4b0c' + utf8ToHex('/TestPool/'));
    expect(cb.ok).toBe(true);
    expect(cb.bip34Height).toBe(0x0c4b2a);
    expect(cb.readableText).toContain('/TestPool/');

    // Explorer URL fast-path vs slow-path parity
    expect(isSafeExplorerUrl('https://mempool.space/tx/abc')).toBe(true);
    expect(isSafeExplorerUrl('HTTPS://mempool.space/tx/abc')).toBe(true);
    expect(isSafeExplorerUrl('http://mempool.space/tx/abc')).toBe(false);
    expect(isSafeExplorerUrl('https://user@mempool.space/tx/abc')).toBe(false);
    expect(isSafeExplorerUrl('https://127.0.0.1/tx/abc')).toBe(false);
    expect(isSafeExplorerUrl('https://[::1]/tx/abc')).toBe(false);
    expect(isSafeExplorerUrl('https://mempool.space\\@evil.com')).toBe(false);
    expect(isSafeExplorerUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExplorerUrl('https://')).toBe(false);
  });
});
