import { describe, it, expect } from 'vitest';
import {
  decodeBitcoinScriptHex,
  decodeCoinbaseHex,
  decodeHexToAscii,
  formatBlockHeight,
  formatHashShort,
  isSafeExplorerUrl,
  isValidHex64,
  readCompactSize,
  reverseHexByteOrder,
} from '../onChainArtifact';

describe('onChainArtifact adversarial & protocol tests', () => {
  describe('decodeHexToAscii', () => {
    it('decodes Genesis coinbase and preserves UTF-8 fish emoji in block #629,999', () => {
      const genesis =
        '04ffff001d0104455468652054696d65732030332f4a616e2f32303039204368616e63656c6c6f72206f6e206272696e6b206f66207365636f6e64206261696c6f757420666f722062616e6b73';
      expect(decodeHexToAscii(genesis)).toContain(
        'The Times 03/Jan/2009 Chancellor on brink of second bailout for banks'
      );

      const block629999 =
        '03ef9c0952f09f909f4e5954696d65732030392f4170722f3230323020576974682024322e335420496e6a656374696f6e2c20466564277320506c616e2046617220457863656564732032303038205265736375652020144d696e6564200500ba5e4800';
      const decoded = decodeHexToAscii(block629999);
      expect(decoded).toContain('🐟NYTimes 09/Apr/2020');
    });

    it('replaces control bytes, invalid UTF-8, and bidi/zero-width/tag spoofing chars with dots', () => {
      // C0 (2) + AB (2) + DEL (1) + C1 (2B->1) + RLO (3B->1) + ZWSP (3B->1) + truncated f0 9f (2B->2)
      const payload = '001f41427fc280e280aee2808bf09f';
      expect(decodeHexToAscii(payload)).toBe('··AB······');

      // U+00AD, U+061C, U+180E, U+2060, U+2028, U+2029, U+E0041 (tag smuggling), U+FFF9
      const spoofing = 'c2add89ce1a08ee281a0e280a8e280a9f3a08181efbfb94f4b';
      expect(decodeHexToAscii(spoofing)).toBe('········OK');

      // Overlong UTF-8 (c0af, e080af, f08080af), UTF-16 surrogate (eda080), >U+10FFFF (f4908080), bad continuation (f09f4142)
      expect(decodeHexToAscii('c0af41')).toBe('··A');
      expect(decodeHexToAscii('e080af41')).toBe('···A');
      expect(decodeHexToAscii('f08080af41')).toBe('····A');
      expect(decodeHexToAscii('eda08041')).toBe('···A');
      expect(decodeHexToAscii('f490808041')).toBe('····A');
      expect(decodeHexToAscii('f09f4142')).toBe('··AB');
    });

    it('handles malformed, odd-length, empty, 0x-only, non-string, and oversized hex safely', () => {
      expect(decodeHexToAscii(null)).toBe('');
      expect(decodeHexToAscii(undefined)).toBe('');
      expect(decodeHexToAscii(12345)).toBe('');
      expect(decodeHexToAscii('')).toBe('');
      expect(decodeHexToAscii('0x')).toBe('');
      expect(decodeHexToAscii('  0X4869  ')).toBe('Hi');
      expect(decodeHexToAscii('abc')).toBe('');
      expect(decodeHexToAscii('zzzz')).toBe('');
      expect(decodeHexToAscii('aa'.repeat(300000))).toBe('');
    });
  });

  describe('reverseHexByteOrder (endianness)', () => {
    it('reverses internal Bitcoin little-endian hashes to RPC display order and back', () => {
      const genesisDisplay = '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f';
      const genesisInternal = '6fe28c0ab6f1b372c1a6a246ae63f74f931e8365e15a089c68d6190000000000';
      expect(reverseHexByteOrder(`0x${genesisInternal}`)).toBe(genesisDisplay);
      expect(reverseHexByteOrder(genesisDisplay)).toBe(genesisInternal);
      expect(reverseHexByteOrder('odd')).toBe('');
    });
  });

  describe('readCompactSize (Bitcoin varint)', () => {
    it('parses 1-byte, uint16 LE, uint32 LE, and uint64 LE varints accurately', () => {
      expect(readCompactSize(Uint8Array.of(0xfc))).toEqual({
        ok: true,
        value: 252n,
        size: 1,
        canonical: true,
      });
      expect(readCompactSize(Uint8Array.of(0xfd, 0xfd, 0x00))).toEqual({
        ok: true,
        value: 253n,
        size: 3,
        canonical: true,
      });
      expect(readCompactSize(Uint8Array.of(0xfd, 0x01, 0x00))).toEqual({
        ok: true,
        value: 1n,
        size: 3,
        canonical: false,
      });
      expect(readCompactSize(Uint8Array.of(0xfd, 0xfc, 0x00))).toEqual({
        ok: true,
        value: 252n,
        size: 3,
        canonical: false,
      });
      expect(readCompactSize(Uint8Array.of(0xfe, 0xff, 0xff, 0x00, 0x00))).toEqual({
        ok: true,
        value: 65535n,
        size: 5,
        canonical: false,
      });
      expect(readCompactSize(Uint8Array.of(0xfe, 0x00, 0x00, 0x01, 0x00))).toEqual({
        ok: true,
        value: 65536n,
        size: 5,
        canonical: true,
      });
      expect(
        readCompactSize(Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00))
      ).toEqual({
        ok: true,
        value: 4294967295n,
        size: 9,
        canonical: false,
      });
      expect(
        readCompactSize(Uint8Array.of(0xff, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00))
      ).toEqual({
        ok: true,
        value: 4294967296n,
        size: 9,
        canonical: true,
      });
      expect(readCompactSize(Uint8Array.of(0xff, 0x01, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00))).toEqual({
        ok: true,
        value: 4294967297n,
        size: 9,
        canonical: true,
      });
    });

    it('rejects truncated CompactSize buffers without throwing', () => {
      expect(readCompactSize(Uint8Array.of())).toMatchObject({ ok: false });
      expect(readCompactSize(Uint8Array.of(0xfd, 0x01))).toMatchObject({ ok: false });
      expect(readCompactSize(Uint8Array.of(0xfe, 0x01, 0x02))).toMatchObject({ ok: false });
      expect(readCompactSize(Uint8Array.of(0xff, 0x01, 0x02, 0x03))).toMatchObject({ ok: false });
    });
  });

  describe('decodeBitcoinScriptHex & decodeCoinbaseHex', () => {
    it('disassembles P2PKH, P2WPKH, P2TR, OP_RETURN, and OP_PUSHDATA2 LE scripts', () => {
      expect(decodeBitcoinScriptHex('76a91489abcdefabbaabbaabbaabbaabbaabbaabbaabba88ac').scriptType).toBe('P2PKH');
      expect(decodeBitcoinScriptHex('0014751e76e8199196d454941c45d1b3a323f1433bd6').scriptType).toBe('P2WPKH');
      expect(decodeBitcoinScriptHex('5120a60869f0dbcf1dc659c9cecbaf8050135ea9e8cdc487053f1dc6880949dc684c').scriptType).toBe('P2TR');

      const utf8Bytes = new TextEncoder().encode('比特币');
      const utf8Hex = Array.from(utf8Bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      const opReturn = decodeBitcoinScriptHex(`6a4c${(utf8Hex.length / 2).toString(16).padStart(2, '0')}${utf8Hex}`);
      expect(opReturn.ok).toBe(true);
      expect(opReturn.scriptType).toBe('OP_RETURN');
      expect(opReturn.extractedTexts).toContain('比特币');

      // OP_PUSHDATA2 (0x4d) with 2-byte LE length = 4 ('test')
      const pushdata2 = decodeBitcoinScriptHex('6a4d040074657374');
      expect(pushdata2.ok).toBe(true);
      expect(pushdata2.truncated).toBe(false);
      expect(pushdata2.extractedTexts).toContain('test');
    });

    it('handles truncated OP_PUSHDATA4 / 0xffffffff length safely without OOM', () => {
      const giantPush = decodeBitcoinScriptHex('4effffffff616263');
      expect(giantPush.ok).toBe(true);
      expect(giantPush.truncated).toBe(true);
      expect(giantPush.tokens[0].declaredLength).toBe(0xffffffff);
      expect(giantPush.tokens[0].byteLength).toBe(3);

      const truncatedHeader = decodeBitcoinScriptHex('4d01');
      expect(truncatedHeader.ok).toBe(true);
      expect(truncatedHeader.truncated).toBe(true);
      expect(truncatedHeader.tokens[0]).toMatchObject({
        op: 'OP_PUSHDATA2',
        truncatedHeader: true,
        byteLength: 0,
      });

      // Literal middle dot U+00B7 (c2 b7) must not be confused with invalid-byte replacement
      const literalDot = decodeBitcoinScriptHex('6a06c2b741424344');
      expect(literalDot.ok).toBe(true);
      expect(literalDot.extractedTexts).toEqual(['·ABCD']);

      // Truncated and non-minimal push opcodes must never be misclassified as valid standard templates
      const truncWpkh = decodeBitcoinScriptHex(`0015${'aa'.repeat(20)}`);
      expect(truncWpkh.truncated).toBe(true);
      expect(truncWpkh.scriptType).toBe('CUSTOM');

      const truncTr = decodeBitcoinScriptHex(`5121${'aa'.repeat(32)}`);
      expect(truncTr.truncated).toBe(true);
      expect(truncTr.scriptType).toBe('CUSTOM');

      expect(decodeBitcoinScriptHex(`004c14${'aa'.repeat(20)}`).scriptType).toBe('CUSTOM');
      expect(decodeBitcoinScriptHex(`a94c14${'aa'.repeat(20)}87`).scriptType).toBe('CUSTOM');
      expect(decodeBitcoinScriptHex(`76a94c14${'aa'.repeat(20)}88ac`).scriptType).toBe('CUSTOM');
    });

    it('decodes minimal BIP34 heights including 4-byte >= 8,388,608 and rejects non-minimal/negative encodings', () => {
      const cb629999 = decodeCoinbaseHex(
        '03ef9c0952f09f909f4e5954696d65732030392f4170722f3230323020576974682024322e335420496e6a656374696f6e2c20466564277320506c616e2046617220457863656564732032303038205265736375652020144d696e6564200500ba5e4800'
      );
      expect(cb629999.ok).toBe(true);
      expect(cb629999.bip34Height).toBe(629999);
      expect(cb629999.readableText).toContain('🐟NYTimes');

      // Genesis #0 nBits push
      const cb0 = decodeCoinbaseHex('04ffff001d0104455468652054696d6573');
      expect(cb0.ok).toBe(true);
      expect(cb0.bip34Height).toBeNull();

      // Valid minimal CScriptNum boundaries
      expect(decodeCoinbaseHex('0111').bip34Height).toBe(17);
      expect(decodeCoinbaseHex('017f').bip34Height).toBe(127);
      expect(decodeCoinbaseHex('028000').bip34Height).toBe(128);
      expect(decodeCoinbaseHex('03008000').bip34Height).toBe(32768);
      expect(decodeCoinbaseHex('03ffff7f').bip34Height).toBe(8388607);
      expect(decodeCoinbaseHex('0400008000').bip34Height).toBe(8388608);
      expect(decodeCoinbaseHex('0480969800').bip34Height).toBe(10000000);

      // Non-minimal, out-of-range, truncated, and negative encodings must return null
      for (const badHex of [
        '0100',
        '0180',
        '0181',
        '0101',
        '0110',
        '020000',
        '020100',
        '027f00',
        '03ff7f00',
        '04ef9c0900',
        '0400000080',
        '04ffffff7f',
        '04000080',
        '050000000001',
      ]) {
        expect(decodeCoinbaseHex(badHex).bip34Height).toBeNull();
      }
    });
  });

  describe('hash, url, and height validators', () => {
    it('validates lowercase 64-char hex, safe https explorer URLs, and non-negative integer heights', () => {
      expect(isValidHex64('a'.repeat(64))).toBe(true);
      expect(isValidHex64('A'.repeat(64))).toBe(false);
      expect(isSafeExplorerUrl('https://mempool.space/block/0')).toBe(true);
      expect(isSafeExplorerUrl('https://user:pass@mempool.space/block/0')).toBe(false);
      expect(isSafeExplorerUrl('https://mempool.space/block/0\n')).toBe(false);
      expect(isSafeExplorerUrl('https://mempool.space/\u200bblock/0')).toBe(false);
      expect(isSafeExplorerUrl('https://mempool.space/\u202eblock/0')).toBe(false);
      expect(isSafeExplorerUrl('https://mempool.space/\u{e0041}block/0')).toBe(false);
      expect(isSafeExplorerUrl('https://mempool.space/\x01block/0')).toBe(false);
      expect(isSafeExplorerUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeExplorerUrl('http://mempool.space')).toBe(false);
      expect(formatBlockHeight(0)).toBe('#0');
      expect(formatBlockHeight(840000)).toBe('#840,000');
      expect(formatBlockHeight(-1)).toBe('');
      expect(formatBlockHeight(1.5)).toBe('');
      expect(formatHashShort('a'.repeat(64))).toBe('aaaaaaaaaaaa…aaaaaaaaaa');
    });
  });
});
