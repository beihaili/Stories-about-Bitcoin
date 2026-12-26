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
import { getChapterImageSources, getChapterLabel, getChapterUrl } from '../site';

function createRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick(rng, arr) {
  return arr[randInt(rng, 0, arr.length - 1)];
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hasForbiddenDisplayCodePoint(str) {
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    if (
      cp < 0x20 ||
      cp === 0x7f ||
      (cp >= 0x80 && cp <= 0x9f) ||
      (cp >= 0xfdd0 && cp <= 0xfdef) ||
      (cp & 0xffff) === 0xfffe ||
      (cp & 0xffff) === 0xffff
    ) {
      return true;
    }
    if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch)) {
      return true;
    }
  }
  return false;
}

describe('10,500-case deterministic fuzz suite for onChainArtifact & site URL utils', () => {
  it('fuzzes readCompactSize over 3,000 adversarial varint & boundary cases', () => {
    const rng = createRng(0x20261225);

    // Non-Uint8Array & bad offset guards
    for (const badBuf of [null, undefined, 'ff', [], {}, 123, new Uint8Array(0)]) {
      expect(readCompactSize(badBuf, 0).ok).toBe(false);
    }
    for (const badOff of [-1, 1.5, NaN, Infinity, -Infinity, '0', null, 5]) {
      expect(readCompactSize(Uint8Array.of(0x01, 0x02), badOff).ok).toBe(false);
    }

    // Explicit max uint64 (0xffffffffffffffff) & boundary vectors
    const max64 = readCompactSize(
      Uint8Array.of(0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff)
    );
    expect(max64).toEqual({
      ok: true,
      value: 0xffffffffffffffffn,
      size: 9,
      canonical: true,
    });

    for (let i = 0; i < 3000; i += 1) {
      const mode = i % 5;
      if (mode === 0) {
        // 1-byte canonical 0..252
        const v = randInt(rng, 0, 252);
        const pad = randInt(rng, 0, 4);
        const buf = new Uint8Array(pad + 1 + randInt(rng, 0, 3));
        buf[pad] = v;
        const r = readCompactSize(buf, pad);
        expect(r).toEqual({ ok: true, value: BigInt(v), size: 1, canonical: true });
      } else if (mode === 1) {
        // 0xfd uint16 LE (canonical >= 253, non-canonical < 253)
        const v = rng() < 0.5 ? randInt(rng, 0, 252) : randInt(rng, 253, 65535);
        const buf = Uint8Array.of(0xfd, v & 0xff, (v >> 8) & 0xff);
        const r = readCompactSize(buf, 0);
        expect(r).toEqual({
          ok: true,
          value: BigInt(v),
          size: 3,
          canonical: v >= 253,
        });
      } else if (mode === 2) {
        // 0xfe uint32 LE
        const v = rng() < 0.5 ? randInt(rng, 0, 65535) : randInt(rng, 65536, 0xffffffff);
        const buf = Uint8Array.of(
          0xfe,
          v & 0xff,
          (v >>> 8) & 0xff,
          (v >>> 16) & 0xff,
          (v >>> 24) & 0xff
        );
        const r = readCompactSize(buf, 0);
        expect(r).toEqual({
          ok: true,
          value: BigInt(v >>> 0),
          size: 5,
          canonical: BigInt(v >>> 0) >= 0x10000n,
        });
      } else if (mode === 3) {
        // 0xff uint64 LE (random 8 bytes)
        const buf = new Uint8Array(9);
        buf[0] = 0xff;
        let expected = 0n;
        for (let k = 0; k < 8; k += 1) {
          const b = randInt(rng, 0, 255);
          buf[1 + k] = b;
          expected |= BigInt(b) << BigInt(8 * k);
        }
        const r = readCompactSize(buf, 0);
        expect(r).toEqual({
          ok: true,
          value: expected,
          size: 9,
          canonical: expected >= 0x100000000n,
        });
      } else {
        // Truncated varints must fail cleanly without throwing
        const prefix = pick(rng, [0xfd, 0xfe, 0xff]);
        const needed = prefix === 0xfd ? 2 : prefix === 0xfe ? 4 : 8;
        const actual = randInt(rng, 0, needed - 1);
        const buf = new Uint8Array(1 + actual);
        buf[0] = prefix;
        for (let k = 0; k < actual; k += 1) buf[1 + k] = randInt(rng, 0, 255);
        const r = readCompactSize(buf, 0);
        expect(r.ok).toBe(false);
        expect(typeof r.error).toBe('string');
      }
    }
  });

  it('fuzzes decodeBitcoinScriptHex & decodeCoinbaseHex over 3,000 adversarial script/coinbase cases', () => {
    const rng = createRng(0x20261226);

    // Targeted Unicode noncharacter regression (U+FDD0, U+FDEF, U+FFFE, U+FFFF)
    expect(decodeHexToAscii('efb790efb7afefbfbeefbfbf41')).toBe('····A');

    // Targeted huge whitespace DoS cap
    const hugeWs = `${' '.repeat(1200000)}4869`;
    expect(decodeHexToAscii(hugeWs)).toBe('');

    const xssSamples = [
      '<script>alert(1)</script>',
      '"><img src=x onerror=alert(1)>',
      'javascript:alert(1)',
      '<?xml version="1.0"?><!DOCTYPE foo>',
      ']]>]]><svg/onload=alert(1)>',
    ];

    for (let i = 0; i < 3000; i += 1) {
      const mode = i % 5;
      if (mode === 0) {
        // Random raw script bytes (truncated pushes, OP_PUSHDATA1/2/4, OP_RETURN, unknown opcodes)
        const len = randInt(rng, 1, 96);
        const bytes = new Uint8Array(len);
        for (let k = 0; k < len; k += 1) bytes[k] = randInt(rng, 0, 255);
        const hex = bytesToHex(bytes);
        const res = decodeBitcoinScriptHex(hex);
        expect(res.ok).toBe(true);
        expect(res.byteLength).toBe(len);
        expect(Array.isArray(res.tokens)).toBe(true);
        for (const t of res.tokens) {
          if (t.kind === 'data') {
            expect(hasForbiddenDisplayCodePoint(t.text)).toBe(false);
          }
        }
        for (const txt of res.extractedTexts) {
          expect(hasForbiddenDisplayCodePoint(txt)).toBe(false);
        }
      } else if (mode === 1) {
        // OP_RETURN with XSS + control + bidi + noncharacters
        const payloadStr = pick(rng, xssSamples);
        const rawTextBytes = new TextEncoder().encode(payloadStr);
        const prefixNoise = Uint8Array.of(0x00, 0x1f, 0x7f, 0xe2, 0x80, 0xae, 0xef, 0xb7, 0x90, 0xef, 0xbf, 0xbe);
        const merged = new Uint8Array(prefixNoise.length + rawTextBytes.length);
        merged.set(prefixNoise, 0);
        merged.set(rawTextBytes, prefixNoise.length);
        const hex = `6a4c${merged.length.toString(16).padStart(2, '0')}${bytesToHex(merged)}`;
        const res = decodeBitcoinScriptHex(hex);
        expect(res.ok).toBe(true);
        expect(res.scriptType).toBe('OP_RETURN');
        expect(res.truncated).toBe(false);
        expect(hasForbiddenDisplayCodePoint(res.tokens[1].text)).toBe(false);
        // Replaced noise -> hasReplacement=true so extractedTexts excludes noisy payload
        expect(res.extractedTexts).toEqual([]);
      } else if (mode === 2) {
        // Giant declared OP_PUSHDATA4 / OP_PUSHDATA2 length must never OOM
        const op = pick(rng, [0x4c, 0x4d, 0x4e]);
        const hdrLen = op === 0x4c ? 1 : op === 0x4d ? 2 : 4;
        const tailLen = randInt(rng, 0, 12);
        const buf = new Uint8Array(1 + hdrLen + tailLen);
        buf[0] = op;
        for (let k = 0; k < hdrLen; k += 1) buf[1 + k] = 0xff;
        for (let k = 0; k < tailLen; k += 1) buf[1 + hdrLen + k] = 0x41 + (k % 26);
        const res = decodeBitcoinScriptHex(bytesToHex(buf));
        expect(res.ok).toBe(true);
        expect(res.truncated).toBe(true);
        expect(res.tokens[0].byteLength).toBe(tailLen);
      } else if (mode === 3) {
        // Coinbase BIP34 height decoding with random valid heights (17..10,000,000) vs arbitrary noise
        const h = randInt(rng, 17, 10_000_000);
        const le = [];
        let tmp = h;
        while (tmp > 0) {
          le.push(tmp & 0xff);
          tmp >>>= 8;
        }
        if (le[le.length - 1] & 0x80) {
          le.push(0x00);
        }
        const extra = new Uint8Array(randInt(rng, 0, 24));
        for (let k = 0; k < extra.length; k += 1) extra[k] = randInt(rng, 0, 255);
        const full = new Uint8Array(1 + le.length + extra.length);
        full[0] = le.length;
        full.set(le, 1);
        full.set(extra, 1 + le.length);
        const res = decodeCoinbaseHex(bytesToHex(full));
        expect(res.ok).toBe(true);
        expect(res.bip34Height).toBe(h);
        expect(hasForbiddenDisplayCodePoint(res.readableText)).toBe(false);
      } else {
        // Arbitrary random coinbase bytes never crash and produce clean printable text
        const len = randInt(rng, 1, 80);
        const buf = new Uint8Array(len);
        for (let k = 0; k < len; k += 1) buf[k] = randInt(rng, 0, 255);
        const res = decodeCoinbaseHex(bytesToHex(buf));
        expect(res.ok).toBe(true);
        expect(hasForbiddenDisplayCodePoint(res.readableText)).toBe(false);
        if (res.bip34Height !== null) {
          expect(Number.isSafeInteger(res.bip34Height)).toBe(true);
          expect(res.bip34Height).toBeGreaterThan(16);
          expect(res.bip34Height).toBeLessThan(50_000_000);
        }
      }
    }
  });

  it('fuzzes endianness, hex64, formatHashShort & formatBlockHeight over 2,500 cases', () => {
    const rng = createRng(0x20261227);

    // Targeted regressions
    expect(formatHashShort(12345)).toBe('');
    expect(formatHashShort({ a: 1 })).toBe('');
    expect(formatHashShort(true)).toBe('');
    expect(formatBlockHeight(-0)).toBe('#0');
    expect(formatBlockHeight(1e21)).toBe('');
    expect(formatBlockHeight(Number.MAX_SAFE_INTEGER + 2)).toBe('');

    const hexChars = '0123456789abcdefABCDEF';
    for (let i = 0; i < 2500; i += 1) {
      const mode = i % 4;
      if (mode === 0) {
        // Endianness involution reverse(reverse(h)) === h.toLowerCase()
        const byteLen = randInt(rng, 1, 64);
        let h = '';
        for (let k = 0; k < byteLen * 2; k += 1) h += hexChars[randInt(rng, 0, hexChars.length - 1)];
        const rev1 = reverseHexByteOrder(h);
        const rev2 = reverseHexByteOrder(rev1);
        expect(rev2).toBe(h.toLowerCase());
        expect(isValidHex64(rev2)).toBe(byteLen === 32);
      } else if (mode === 1) {
        // Odd/malformed/non-string hex rejected cleanly
        const bad = pick(rng, [
          null,
          undefined,
          0,
          {},
          [],
          '',
          '0x',
          'a',
          'abc',
          '0xzz',
          '4869\u200b',
          '4869\x00',
        ]);
        expect(reverseHexByteOrder(bad)).toBe('');
        expect(decodeHexToAscii(bad)).toBe('');
        expect(decodeBitcoinScriptHex(bad).ok).toBe(false);
        expect(decodeCoinbaseHex(bad).ok).toBe(false);
      } else if (mode === 2) {
        // formatHashShort ALWAYS returns a string (never crashes React with non-string!)
        const val = pick(rng, [
          null,
          undefined,
          0,
          12345,
          true,
          false,
          {},
          [],
          'short',
          'a'.repeat(randInt(rng, 0, 80)),
        ]);
        const out = formatHashShort(val);
        expect(typeof out).toBe('string');
      } else {
        // formatBlockHeight rejects unsafe/negative/NaN/Inf/non-numbers and normalizes -0
        const val = pick(rng, [
          -0,
          0,
          1,
          840000,
          -1,
          1.5,
          NaN,
          Infinity,
          -Infinity,
          1e21,
          Number.MAX_SAFE_INTEGER + 1,
          '840000',
          null,
          undefined,
          {},
        ]);
        const out = formatBlockHeight(val);
        expect(typeof out).toBe('string');
        expect(out).not.toBe('#-0');
        if (typeof val === 'number' && Number.isSafeInteger(val) && val >= 0) {
          expect(out.startsWith('#')).toBe(true);
        } else {
          expect(out).toBe('');
        }
      }
    }
  });

  it('fuzzes isSafeExplorerUrl & site URL/image helpers over 2,000 adversarial URL cases', () => {
    const rng = createRng(0x20261228);

    // Targeted regressions
    for (const badExplorer of [
      'https://@mempool.space/block/0',
      'https://evil.com\\@mempool.space/block/0',
      'https://127.0.0.1/block/0',
      'https://localhost/block/0',
      'https://localhost./block/0',
      'https://[::1]/block/0',
      'https://0.0.0.0/block/0',
      'https://169.254.169.254/latest/meta-data',
      'https://10.0.0.1/admin',
      'https://192.168.1.1/admin',
      'https://172.16.0.1/admin',
      'https://mempool.space/block/0\u2028',
      'https://mempool.space/block/0\x80',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      null,
      123,
    ]) {
      expect(isSafeExplorerUrl(badExplorer)).toBe(false);
    }

    expect(isSafeExplorerUrl('https://mempool.space/block/0')).toBe(true);
    expect(getChapterUrl({ link: { zh: 'javascript:alert(1)' } }, 'zh')).toBeNull();
    expect(getChapterUrl({ link: { zh: '//evil.com/x' } }, 'zh')).toBeNull();
    expect(getChapterUrl({ link: { zh: '/zh/../../etc/passwd' } }, 'zh')).toBeNull();
    expect(getChapterUrl({ link: { zh: '/zh/01_test.html' } }, 'zh')).toBe(
      'https://beihaili.github.io/Stories-about-Bitcoin/zh/01_test.html'
    );
    expect(getChapterImageSources({ image: '../../../etc/passwd.png' })).toBeNull();
    expect(getChapterImageSources({ image: 'img/ch01.png' })).toEqual({
      webp: expect.stringContaining('img_webp/ch01.webp'),
      png: expect.stringContaining('img_800px/ch01.png'),
    });

    const schemes = ['https:', 'http:', 'javascript:', 'data:', 'vbscript:', 'file:', 'ftp:'];
    const hosts = [
      'mempool.space',
      'blockstream.info',
      'localhost',
      '127.0.0.1',
      '[::1]',
      '10.0.0.1',
      '169.254.169.254',
      '0.0.0.0',
      '@mempool.space',
      'user:pass@mempool.space',
      'evil.com\\@mempool.space',
    ];
    const badChars = ['', '\n', '\r', '\t', ' ', '\x00', '\x80', '\u200b', '\u202e', '\u2028', '\\'];

    for (let i = 0; i < 2000; i += 1) {
      const mode = i % 3;
      if (mode === 0) {
        const sc = pick(rng, schemes);
        const ho = pick(rng, hosts);
        const bc = pick(rng, badChars);
        const url = `${sc}//${ho}/tx/${'a'.repeat(16)}${bc}`;
        const safe = isSafeExplorerUrl(url);
        const shouldReject =
          sc !== 'https:' ||
          ho.includes('@') ||
          ho.includes('\\') ||
          ['localhost', '127.0.0.1', '[::1]', '10.0.0.1', '169.254.169.254', '0.0.0.0'].includes(ho) ||
          bc !== '';
        if (shouldReject) {
          expect(safe).toBe(false);
        } else {
          expect(safe).toBe(true);
        }
      } else if (mode === 1) {
        const link = pick(rng, [
          `/zh/ch_${i}.html`,
          `/en/ch_${i}.html`,
          'javascript:alert(1)',
          '//evil.example/x',
          '/zh/../secret.html',
          '/zh/a\\b.html',
          '/zh/a\nb.html',
          'relative.html',
          null,
          123,
        ]);
        const url = getChapterUrl({ link: { zh: link } }, 'zh');
        if (typeof link === 'string' && (link.startsWith('/zh/ch_') || link.startsWith('/en/ch_'))) {
          expect(url).toBe(`https://beihaili.github.io/Stories-about-Bitcoin${link}`);
        } else {
          expect(url).toBeNull();
        }
      } else {
        const img = pick(rng, [
          `img/cover_${i}.png`,
          '../secret.png',
          'img/../../secret.png',
          'img/.hidden.png',
          'img/bad\\name.png',
          'img/bad\nname.png',
          null,
          123,
        ]);
        const res = getChapterImageSources({ image: img });
        if (typeof img === 'string' && img.startsWith('img/cover_')) {
          expect(res).not.toBeNull();
          expect(res.webp).toContain(`cover_${i}.webp`);
        } else {
          expect(res).toBeNull();
        }
        expect(typeof getChapterLabel({ id: i % 5, period: i % 7 === 0 ? 'special' : 'early' }, i % 2 ? 'zh' : 'en')).toBe('string');
      }
    }
  });
});
