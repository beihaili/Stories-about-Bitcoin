import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { CANONICAL_ARTIFACTS, BYTE_KIND_META } from '../../data/canonicalArtifacts';
import { getChapterById } from '../../data/chapters';
import { isSafeExplorerUrl, isValidHex64 } from '../onChainArtifact';
import {
  decodeOrdinalsEnvelopeHex,
  decodeRunestoneScriptHex,
  formatSatoshisToBtc,
  hexToBytesStrict,
  parseBitcoinTransactionHex,
  sha256Bytes,
  sha256dHex,
  sha256dReversedHex,
} from '../txByteDecoder';

function nodeSha256(buf) {
  return createHash('sha256').update(buf).digest();
}

function nodeSha256dReversed(buf) {
  const first = nodeSha256(buf);
  const second = nodeSha256(first);
  return Buffer.from(second).reverse().toString('hex');
}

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

describe('txByteDecoder — SHA-256d, 7 Classic Mainnet Artifacts, and Malformed-Hex Fuzzing', () => {
  describe('FIPS 180-4 synchronous SHA-256 / SHA-256d parity with node:crypto', () => {
    it('matches node:crypto across empty, NIST vectors, boundary block sizes, and all 7 canonical txs', () => {
      const encoder = new TextEncoder();
      const vectors = [
        new Uint8Array(0),
        encoder.encode('abc'),
        encoder.encode('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
        new Uint8Array(55).fill(0x61), // exact padding boundary
        new Uint8Array(56).fill(0x62), // spills to 2nd SHA-256 block
        new Uint8Array(64).fill(0x63),
        new Uint8Array(128).fill(0xfe),
      ];

      for (const vec of vectors) {
        const jsDigest = Buffer.from(sha256Bytes(vec)).toString('hex');
        const nodeDigest = nodeSha256(vec).toString('hex');
        expect(jsDigest).toBe(nodeDigest);
        expect(sha256dReversedHex(vec)).toBe(nodeSha256dReversed(vec));
      }

      for (const artifact of CANONICAL_ARTIFACTS) {
        const parsedBytes = hexToBytesStrict(artifact.rawHex);
        expect(parsedBytes.ok).toBe(true);
        expect(sha256dReversedHex(parsedBytes.bytes)).toBe(nodeSha256dReversed(parsedBytes.bytes));
        expect(sha256dReversedHex(parsedBytes.bytes)).toBe(artifact.expectedWtxid);
        expect(sha256dHex(parsedBytes.bytes).length).toBe(64);
      }

      // Extended padding boundaries, subarray views, and Int8Array parity
      for (const len of [1, 31, 32, 54, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129]) {
        const buf = new Uint8Array(len + 7);
        for (let i = 0; i < buf.length; i += 1) buf[i] = (i * 73 + 19) & 0xff;
        const sub = buf.subarray(3, 3 + len);
        expect(Buffer.from(sha256Bytes(sub)).toString('hex')).toBe(nodeSha256(sub).toString('hex'));
        expect(sha256dHex(sub)).toBe(nodeSha256(nodeSha256(sub)).toString('hex'));
        expect(sha256dReversedHex(sub)).toBe(nodeSha256dReversed(sub));
      }
      const signed = new Int8Array([-128, -1, 0, 1, 127]);
      const signedView = new Uint8Array(signed.buffer, signed.byteOffset, signed.byteLength);
      expect(Buffer.from(sha256Bytes(signed)).toString('hex')).toBe(nodeSha256(signedView).toString('hex'));
      expect(() => sha256Bytes(new DataView(new ArrayBuffer(4)))).toThrow(TypeError);
    });

    it('preserves 100% bit-exact serialized output SHA-256 parity across all 7 canonical artifacts and hex fast paths', () => {
      const goldenSerializedSha256 = {
        'genesis-coinbase': 'fab122e5193fc799fa24d51064d6c1eabab92be5b3483db63c4daa9ed6148c59',
        'block-170-hal-finney': 'b759cba14c3b362b7f41d822f3a4339c0b2a9575fdd575e3cf0f472eaf7c7b0f',
        'pizza-10000-btc': 'ef59199f918fdca1a6f56e8ed556c2ffc87f396bef337dbf4a6ca845cc4d5b06',
        'segwit-activation': '6d015592b6d2e8c0f6e4b46bc79308fbf3874b44dd57360a0acc64fd3a4e7ae9',
        'taproot-schnorr': '0e7d851d7eb7f5321b0501c6f9b673b981b6193ccccbada64829084892249b88',
        'op-return-666666': 'f482eb575f17ebbddf36555b250e7d3aee782bb661f8ee4f9fde4683c44b65a1',
        'runes-ordinals-840000': 'e704ed10ee221a7b9d64c3478947d60a453bfc888b17613e7c5bb6ad3db6dc18',
      };
      const goldenSha256dHex = {
        'genesis-coinbase': '3ba3edfd7a7b12b27ac72c3e67768f617fc81bc3888a51323a9fb8aa4b1e5e4a',
        'block-170-hal-finney': '169e1e83e930853391bc6f35f605c6754cfead57cf8387639d3b4096c54f18f4',
        'pizza-10000-btc': '8dd4f5fbd5e980fc02f35c6ce145935b11e284605bf599a13c6d415db55d07a1',
        'segwit-activation': 'ed5d7da30051f1c83d2e01248a5d34b47d8178238d5a84abeb3b7ef921d81761',
        'taproot-schnorr': '4df79583b49560f00ebb48ea79a771e7f0d29ea78759a6b2df0a27544cdc2faf',
        'op-return-666666': '85d2a1043dcad02ff10d89fc687e1beb98c86dbae9e62cd402a8d4c9a33f062b',
        'runes-ordinals-840000': 'dd5f539c03dcdb511187aeacef3169aff8d8d0a105e4a0ef0bcb467c11932879',
      };
      const stableStringify = (val) =>
        JSON.stringify(val, (_, v) => (typeof v === 'bigint' ? `__BIGINT__${v.toString()}` : v));

      for (const artifact of CANONICAL_ARTIFACTS) {
        const res = parseBitcoinTransactionHex(artifact.rawHex);
        const parsedHash = createHash('sha256').update(stableStringify(res)).digest('hex');
        expect(parsedHash, `${artifact.id} serialized SHA-256`).toBe(goldenSerializedSha256[artifact.id]);
        const rawBytes = hexToBytesStrict(artifact.rawHex).bytes;
        expect(sha256dHex(rawBytes), `${artifact.id} sha256dHex`).toBe(goldenSha256dHex[artifact.id]);
      }

      // hexToBytesStrict fast-path vs slow-path parity
      expect(hexToBytesStrict('  0X0aBc12  ')).toMatchObject({ ok: true, normalizedHex: '0abc12' });
      expect(Array.from(hexToBytesStrict('  0X0aBc12  ').bytes)).toEqual([0x0a, 0xbc, 0x12]);
      expect(hexToBytesStrict('0x 0a bc')).toMatchObject({ ok: true, normalizedHex: '0abc' });
      expect(hexToBytesStrict('00\u000011')).toMatchObject({ ok: false, errorCode: 'ODD_LENGTH' });
      expect(hexToBytesStrict('00\u0000\u000011')).toMatchObject({ ok: false, errorCode: 'NON_HEX' });
      expect(hexToBytesStrict('0x' + 'aa'.repeat(262144)).ok).toBe(true);
      expect(hexToBytesStrict('aa'.repeat(262145))).toMatchObject({ ok: false, errorCode: 'OVERSIZED' });
    });
  });

  describe('7 Classic Canonical On-Chain Artifacts — SHA256d, byte-offset continuity, satoshis & decoded payloads', () => {
    it('contains exactly 7 canonical artifacts with valid chapters, block hashes, and safe explorer URLs', () => {
      expect(CANONICAL_ARTIFACTS).toHaveLength(7);
      const ids = new Set(CANONICAL_ARTIFACTS.map((a) => a.id));
      expect(ids.size).toBe(7);

      for (const a of CANONICAL_ARTIFACTS) {
        expect(getChapterById(a.chapterId), `chapterId for ${a.id}`).toBeTruthy();
        expect(isValidHex64(a.blockHash), `blockHash for ${a.id}`).toBe(true);
        expect(isValidHex64(a.expectedTxid), `expectedTxid for ${a.id}`).toBe(true);
        expect(isValidHex64(a.expectedWtxid), `expectedWtxid for ${a.id}`).toBe(true);
        expect(isSafeExplorerUrl(a.explorerUrl), `explorerUrl for ${a.id}`).toBe(true);
      }
    });

    it('verifies strict SHA256d TxID/wTxID, byte-offset continuity, and exact totals for every artifact', () => {
      for (const artifact of CANONICAL_ARTIFACTS) {
        const res = parseBitcoinTransactionHex(artifact.rawHex);
        expect(res.ok, `${artifact.id} failed: ${res.error || ''}`).toBe(true);

        // Cryptographic SHA256d proof
        expect(res.txid, `${artifact.id} txid`).toBe(artifact.expectedTxid);
        expect(res.wtxid, `${artifact.id} wtxid`).toBe(artifact.expectedWtxid);
        expect(res.byteLength, `${artifact.id} byteLength`).toBe(artifact.expectedByteLength);
        expect(res.weight, `${artifact.id} weight`).toBe(artifact.expectedWeight);
        expect(res.vinCount, `${artifact.id} vinCount`).toBe(artifact.expectedVinCount);
        expect(res.voutCount, `${artifact.id} voutCount`).toBe(artifact.expectedVoutCount);
        expect(res.locktime, `${artifact.id} locktime`).toBe(artifact.expectedLocktime);
        expect(res.totalOutputSats, `${artifact.id} satoshis`).toBe(BigInt(artifact.expectedTotalSats));

        // Strict byte-offset continuity invariant: [0, byteLength) with zero gaps, zero overlaps, exact hex match
        expect(res.segments.length).toBeGreaterThan(0);
        expect(res.segments[0].start).toBe(0);
        let prevEnd = 0;
        let reconstructedHex = '';
        for (const seg of res.segments) {
          expect(seg.start, `${artifact.id} gap/overlap before ${seg.id}`).toBe(prevEnd);
          expect(seg.end, `${artifact.id} empty segment ${seg.id}`).toBeGreaterThan(seg.start);
          expect(seg.byteLength).toBe(seg.end - seg.start);
          expect(seg.hex.length).toBe(seg.byteLength * 2);
          expect(BYTE_KIND_META[seg.kind], `unknown kind ${seg.kind}`).toBeTruthy();
          expect(seg.label.zh).toBeTruthy();
          expect(seg.label.en).toBeTruthy();
          expect(seg.summary.zh).toBeTruthy();
          expect(seg.summary.en).toBeTruthy();
          expect(seg.detail.zh).toBeTruthy();
          expect(seg.detail.en).toBeTruthy();
          prevEnd = seg.end;
          reconstructedHex += seg.hex;
        }
        expect(prevEnd).toBe(res.byteLength);
        expect(reconstructedHex).toBe(artifact.rawHex);

        // Focus segment referenced by UI exists in parsed segments
        expect(res.segments.some((s) => s.id === artifact.focusSegmentId)).toBe(true);
      }
    });

    it('decodes exact historical text, satoshis, witness stacks, Runes, and Ordinals across all 7 artifacts', () => {
      const byId = Object.fromEntries(
        CANONICAL_ARTIFACTS.map((a) => [a.id, parseBitcoinTransactionHex(a.rawHex)])
      );

      // 1. Genesis Coinbase (#0)
      const genesis = byId['genesis-coinbase'];
      expect(genesis.isCoinbase).toBe(true);
      expect(genesis.isSegWit).toBe(false);
      expect(genesis.outputs[0].satoshis).toBe(5_000_000_000n);
      expect(genesis.outputs[0].btc).toBe('50.00000000');
      expect(genesis.outputs[0].scriptType).toBe('P2PK');
      expect(genesis.extractedTexts.join(' ')).toContain(
        'The Times 03/Jan/2009 Chancellor on brink of second bailout for banks'
      );

      // 2. Block #170 Hal Finney Tx
      const hal = byId['block-170-hal-finney'];
      expect(hal.isCoinbase).toBe(false);
      expect(hal.isSegWit).toBe(false);
      expect(hal.inputs[0].prevTxidBE).toBe(
        '0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9'
      );
      expect(hal.outputs[0].satoshis).toBe(1_000_000_000n); // 10 BTC to Hal Finney
      expect(hal.outputs[1].satoshis).toBe(4_000_000_000n); // 40 BTC change to Satoshi
      expect(hal.outputs[0].scriptType).toBe('P2PK');
      expect(hal.outputs[1].scriptType).toBe('P2PK');

      // 3. 10,000 BTC Pizza Tx (Full 131-input raw artifact)
      const pizza = byId['pizza-10000-btc'];
      expect(pizza.isSegWit).toBe(false);
      expect(pizza.vinCount).toBe(131);
      expect(pizza.voutCount).toBe(1);
      expect(pizza.outputs[0].satoshis).toBe(1_000_000_000_000n);
      expect(pizza.outputs[0].btc).toBe('10,000.00000000');
      expect(pizza.outputs[0].scriptType).toBe('P2PKH');

      // 4. SegWit Activation Block #481,824 Witness Tx
      const segwit = byId['segwit-activation'];
      expect(segwit.isSegWit).toBe(true);
      expect(segwit.txid).not.toBe(segwit.wtxid);
      expect(segwit.inputs[0].witness).toHaveLength(2);
      expect(segwit.outputs[0].satoshis).toBe(311_000n);
      expect(segwit.outputs[1].satoshis).toBe(0n);
      expect(segwit.outputs[1].scriptType).toBe('OP_RETURN');
      expect(segwit.outputs[1].opReturnText).toBe(
        'BIP141 \\o/ Hello SegWit :-) keep it strong! LLAP Bitcoin twitter.com/khs9ne'
      );

      // 5. Taproot Activation-Day Schnorr Key-Path Spend (#709,635)
      const taproot = byId['taproot-schnorr'];
      expect(taproot.isSegWit).toBe(true);
      expect(taproot.txid).not.toBe(taproot.wtxid);
      expect(taproot.inputs[0].scriptSigLen).toBe(0);
      expect(taproot.inputs[0].witness).toHaveLength(1);
      expect(taproot.inputs[0].witness[0].length).toBe(128); // 64-byte Schnorr signature
      expect(taproot.outputs[0].opReturnText).toBe(
        'I like Schnorr sigs and I cannot lie. @bitbug42'
      );
      expect(taproot.outputs[1].satoshis).toBe(67_230n);
      expect(taproot.outputs[1].scriptType).toBe('P2TR');
      expect(taproot.locktime).toBe(709_631);

      // 6. Block #666,666 OP_RETURN Message
      const opret = byId['op-return-666666'];
      expect(opret.isSegWit).toBe(true);
      expect(opret.outputs[0].satoshis).toBe(432_100n);
      expect(opret.outputs[1].satoshis).toBe(432_100n);
      expect(opret.outputs[2].satoshis).toBe(0n);
      expect(opret.outputs[2].opReturnText).toBe(
        'Do not be overcome by evil, but overcome evil with good - Romans 12:21'
      );

      // 7. Block #840,000 Rune #1 & Ordinals Taproot Witness Envelope
      const runes = byId['runes-ordinals-840000'];
      expect(runes.isSegWit).toBe(true);
      expect(runes.outputs[0].satoshis).toBe(1_797_928_002n);
      expect(runes.outputs[0].scriptType).toBe('P2TR');
      expect(runes.outputs[1].satoshis).toBe(0n);
      expect(runes.outputs[1].scriptType).toBe('OP_RETURN');
      expect(runes.runestone).toMatchObject({
        runeName: 'ZZZZZFEHUZZZZZ',
        spacedRuneName: 'Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z',
        symbol: 'ᚠ',
        symbolCodePoint: 'U+16A0',
        divisibility: 2,
        isEtching: true,
        hasTerms: true,
        isTurbo: true,
        premine: '11000000000',
        cap: '1111111',
        amount: '100',
      });
      expect(runes.ordinalsEnvelope).toMatchObject({
        marker: 'ord',
        hasRuneCommitment: true,
      });
      expect(runes.inputs[0].witness).toHaveLength(3);
      expect(runes.segments.some((s) => s.decoded?.role === 'taproot-control-block')).toBe(true);
    });

    it('formats satoshi amounts accurately across 0, small dust, 50 BTC, and 10,000 BTC', () => {
      expect(formatSatoshisToBtc(0n)).toBe('0.00000000');
      expect(formatSatoshisToBtc(546n)).toBe('0.00000546');
      expect(formatSatoshisToBtc(5_000_000_000n)).toBe('50.00000000');
      expect(formatSatoshisToBtc(1_000_000_000_000n)).toBe('10,000.00000000');
      expect(formatSatoshisToBtc(-1n)).toBe('0.00000000');
    });
  });

  describe('malformed hex, truncation, trailing bytes, Runestone/Ordinals edge cases & 3,500+ fuzz suite', () => {
    it('rejects every single prefix truncation and trailing-byte extension of canonical artifacts cleanly', () => {
      for (const artifact of CANONICAL_ARTIFACTS) {
        const len = artifact.rawHex.length / 2;
        if (len <= 500) {
          // Exhaustively test EVERY single byte boundary truncation 0..len-1
          for (let cut = 0; cut < len; cut += 1) {
            const prefix = artifact.rawHex.slice(0, cut * 2);
            const res = parseBitcoinTransactionHex(prefix);
            expect(res.ok, `${artifact.id} cut@${cut} unexpectedly passed`).toBe(false);
            expect(typeof res.error).toBe('string');
          }
        } else {
          // Sampled critical cuts on 23,620-byte Pizza tx (header, input boundaries, end)
          for (const cut of [0, 4, 5, 36, 41, 180, 1000, 12000, len - 40, len - 5, len - 1]) {
            const res = parseBitcoinTransactionHex(artifact.rawHex.slice(0, cut * 2));
            expect(res.ok).toBe(false);
          }
        }

        // Trailing garbage byte must be rejected
        const trailing = parseBitcoinTransactionHex(`${artifact.rawHex}00`);
        expect(trailing.ok).toBe(false);
        expect(trailing.errorCode).toBe('TRAILING_BYTES');
      }
    });

    it('rejects bad types, odd/non-hex, oversized hex, invalid SegWit flags, and non-canonical varints', () => {
      for (const bad of [
        null,
        undefined,
        12345,
        {},
        [],
        '',
        '   ',
        '0x',
        'abc',
        'zzzzzzzzzzzzzzzzzzzz',
        '01000000',
        '01000000000000000000', // SegWit marker 0x00 with bad flag 0x00
        '01000000000201000000', // SegWit marker 0x00 with bad flag 0x02
        '01000000fd0100' + '00'.repeat(45), // non-canonical vin_count varint (0xfd 0x01 0x00)
        '01000000ff' + 'ff'.repeat(16), // 0xff giant varint bomb
        'aa'.repeat(300000), // exceeds 256 KiB cap
      ]) {
        const res = parseBitcoinTransactionHex(bad);
        expect(res.ok).toBe(false);
        expect(typeof res.error).toBe('string');
      }
    });

    it('sanitizes XSS/bidi/control codepoints inside OP_RETURN, Runestone, and Ordinals envelopes', () => {
      // Unterminated LEB128 Runestone returns null cleanly
      expect(decodeRunestoneScriptHex('6a5d0480808080')).toBeNull();
      expect(decodeRunestoneScriptHex('6a04deadbeef')).toBeNull();
      expect(decodeOrdinalsEnvelopeHex('0063036f7264')).toBeNull(); // missing OP_ENDIF

      // Valid Ordinals text envelope with control/bidi bytes gets masked cleanly
      const evilBody = '001fe280ae3c7363726970743e'; // NUL + US + RLO + "<script>"
      const envHex = `0063036f726401010a746578742f706c61696e000d${evilBody}68`;
      const env = decodeOrdinalsEnvelopeHex(envHex);
      expect(env).not.toBeNull();
      expect(env.contentType).toBe('text/plain');
      expect(hasForbiddenDisplayCodePoint(env.bodyText)).toBe(false);
    });

    it('enforces Round 2 Bitcoin wire, SegWit, Runes 128-bit, and Ordinals DoS/nested-IF invariants', () => {
      // 1. Non-minimal CompactSize rejections across every wire position + odd-length hex errorCode
      const halArtifact = CANONICAL_ARTIFACTS.find((a) => a.id === 'block-170-hal-finney');
      const txNonMinVinCount = `${halArtifact.rawHex.slice(0, 8)}fd0100${halArtifact.rawHex.slice(10)}`;
      expect(parseBitcoinTransactionHex(txNonMinVinCount)).toMatchObject({ ok: false, errorCode: 'INVALID_VIN_COUNT' });

      expect(hexToBytesStrict('abc')).toMatchObject({ ok: false, errorCode: 'ODD_LENGTH' });
      expect(parseBitcoinTransactionHex(`${halArtifact.rawHex}a`)).toMatchObject({ ok: false, errorCode: 'ODD_LENGTH' });

      const txNonMinScriptSig = [
        '01000000', '01', '11'.repeat(32), '00000000', 'fd0000', 'ffffffff',
        '01', '0100000000000000', '00', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(txNonMinScriptSig)).toMatchObject({ ok: false, errorCode: 'INVALID_SCRIPTSIG_LEN' });

      const txNonMinVoutCount = [
        '01000000', '01', '11'.repeat(32), '00000000', '01', '51', 'ffffffff',
        'fd0100', '0100000000000000', '00', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(txNonMinVoutCount)).toMatchObject({ ok: false, errorCode: 'INVALID_VOUT_COUNT' });

      const txNonMinSpkLen = [
        '01000000', '01', '11'.repeat(32), '00000000', '01', '51', 'ffffffff',
        '01', '0100000000000000', 'fd0000', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(txNonMinSpkLen)).toMatchObject({ ok: false, errorCode: 'INVALID_SPK_LEN' });

      const txNonMinWitCount = [
        '01000000', '0001', '01', '11'.repeat(32), '00000000', '00', 'ffffffff',
        '01', '0100000000000000', '00', 'fd0100', '01', '51', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(txNonMinWitCount)).toMatchObject({ ok: false, errorCode: 'INVALID_WITNESS_COUNT' });

      const txNonMinWitItemLen = [
        '01000000', '0001', '01', '11'.repeat(32), '00000000', '00', 'ffffffff',
        '01', '0100000000000000', '00', '01', 'fd0100', '51', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(txNonMinWitItemLen)).toMatchObject({ ok: false, errorCode: 'INVALID_WITNESS_ITEM_LEN' });

      // 2. Witness-without-marker/flag must fail with TRAILING_BYTES
      const segwitArtifact = CANONICAL_ARTIFACTS.find((a) => a.id === 'segwit-activation');
      const strippedMarkerFlag = segwitArtifact.rawHex.slice(0, 8) + segwitArtifact.rawHex.slice(12);
      expect(parseBitcoinTransactionHex(strippedMarkerFlag)).toMatchObject({ ok: false, errorCode: 'TRAILING_BYTES' });

      // 3. SegWit marker/flag 00 01 with ALL-empty witnesses must fail, while mixed (one empty, one populated) succeeds
      const emptySegWit = [
        '01000000', '0001', '01', '11'.repeat(32), '00000000', '00', 'ffffffff',
        '01', '0100000000000000', '00', '00', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(emptySegWit)).toMatchObject({ ok: false, errorCode: 'EMPTY_SEGWIT_WITNESS' });

      const mixedSegWit = [
        '01000000', '0001', '02',
        '11'.repeat(32), '00000000', '01', '51', 'ffffffff',
        '22'.repeat(32), '01000000', '00', 'ffffffff',
        '01', '0100000000000000', '00',
        '00', '01', '01', 'aa', '00000000',
      ].join('');
      const mixedRes = parseBitcoinTransactionHex(mixedSegWit);
      expect(mixedRes.ok).toBe(true);
      expect(mixedRes.isSegWit).toBe(true);
      expect(mixedRes.txid).not.toBe(mixedRes.wtxid);
      expect(mixedRes.inputs[0].witness).toEqual([]);
      expect(mixedRes.inputs[1].witness).toEqual(['aa']);

      // Explicit non-witness SHA-256d check: stripping marker/flag + witness reproduces txid
      const mixedNonWitHex = [
        '01000000', '02',
        '11'.repeat(32), '00000000', '01', '51', 'ffffffff',
        '22'.repeat(32), '01000000', '00', 'ffffffff',
        '01', '0100000000000000', '00', '00000000',
      ].join('');
      expect(mixedRes.txid).toBe(nodeSha256dReversed(Buffer.from(mixedNonWitHex, 'hex')));

      // 4. Output satoshi MoneyRange (0..21,000,000 BTC) & non-coinbase null prevout & coinbase scriptSig 2..100B
      const maxMoneyLE = '0040075af0750700'; // 2,100,000,000,000,000 sats = 21,000,000 BTC
      const overMaxMoneyLE = '0140075af0750700'; // +1 sat over 21M BTC
      const negInt64LE = 'ffffffffffffffff';
      const mkSimpleTx = (valHex) =>
        ['01000000', '01', '11'.repeat(32), '00000000', '01', '51', 'ffffffff', '01', valHex, '00', '00000000'].join('');
      expect(parseBitcoinTransactionHex(mkSimpleTx(maxMoneyLE)).ok).toBe(true);
      expect(parseBitcoinTransactionHex(mkSimpleTx(overMaxMoneyLE))).toMatchObject({ ok: false, errorCode: 'OUTPUT_VALUE_OUT_OF_RANGE' });
      expect(parseBitcoinTransactionHex(mkSimpleTx(negInt64LE))).toMatchObject({ ok: false, errorCode: 'OUTPUT_VALUE_OUT_OF_RANGE' });

      const sumOverflowTx = [
        '01000000', '01', '11'.repeat(32), '00000000', '01', '51', 'ffffffff',
        '02', maxMoneyLE, '00', '0100000000000000', '00', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(sumOverflowTx)).toMatchObject({ ok: false, errorCode: 'OUTPUT_VALUE_OUT_OF_RANGE' });

      const nullPrevNonCb = ['01000000', '01', '00'.repeat(32), '00000000', '02', '5151', 'ffffffff', '01', '0100000000000000', '00', '00000000'].join('');
      expect(parseBitcoinTransactionHex(nullPrevNonCb)).toMatchObject({ ok: false, errorCode: 'INVALID_NULL_PREVOUT' });

      const nullPrevMultiIn = [
        '01000000', '02',
        '00'.repeat(32), 'ffffffff', '02', '5151', 'ffffffff',
        '11'.repeat(32), '00000000', '01', '51', 'ffffffff',
        '01', '0100000000000000', '00', '00000000',
      ].join('');
      expect(parseBitcoinTransactionHex(nullPrevMultiIn)).toMatchObject({ ok: false, errorCode: 'INVALID_NULL_PREVOUT' });

      const mkCoinbase = (lenHex, scriptHex) =>
        ['01000000', '01', '00'.repeat(32), 'ffffffff', lenHex, scriptHex, 'ffffffff', '01', '0100000000000000', '00', '00000000'].join('');
      expect(parseBitcoinTransactionHex(mkCoinbase('01', '51'))).toMatchObject({ ok: false, errorCode: 'INVALID_COINBASE_SCRIPTSIG_LEN' });
      expect(parseBitcoinTransactionHex(mkCoinbase('65', '51'.repeat(101)))).toMatchObject({ ok: false, errorCode: 'INVALID_COINBASE_SCRIPTSIG_LEN' });
      expect(parseBitcoinTransactionHex(mkCoinbase('02', '5151')).ok).toBe(true);
      expect(parseBitcoinTransactionHex(mkCoinbase('64', '51'.repeat(100))).ok).toBe(true);

      // 4b. Consensus non-empty vin and vout (Astra W3-44 A-1 zero-input PoC & zero-output txs)
      const astraA1ZeroVin = ['01000000', '00', '01', '0000000000000000', '00', '00000000'].join('');
      const segwitZeroVin = ['01000000', '0001', '00', '01', '0000000000000000', '00', '00000000'].join('');
      const legacyZeroVout = ['01000000', '01', '11'.repeat(32), '00000000', '01', '51', 'ffffffff', '00', '00000000'].join('');
      const coinbaseZeroVout = ['01000000', '01', '00'.repeat(32), 'ffffffff', '02', 'ffff', 'ffffffff', '00', '00000000'].join('');
      expect(parseBitcoinTransactionHex(astraA1ZeroVin)).toMatchObject({ ok: false, errorCode: 'INVALID_VIN_COUNT' });
      expect(parseBitcoinTransactionHex(segwitZeroVin)).toMatchObject({ ok: false, errorCode: 'INVALID_VIN_COUNT' });
      expect(parseBitcoinTransactionHex(legacyZeroVout)).toMatchObject({ ok: false, errorCode: 'INVALID_VOUT_COUNT' });
      expect(parseBitcoinTransactionHex(coinbaseZeroVout)).toMatchObject({ ok: false, errorCode: 'INVALID_VOUT_COUNT' });

      // 5. Runes LEB128 exact u128::MAX boundary, >128-bit overflow rejection, truncated odd field, divisibility > 38
      const maxU128Leb = 'ff'.repeat(18) + '03';
      const maxPremineScript = `6a5d1406${maxU128Leb}`; // Tag 6 (premine) = 2^128 - 1
      expect(decodeRunestoneScriptHex(maxPremineScript)).toMatchObject({
        premine: ((1n << 128n) - 1n).toString(),
      });
      expect(decodeRunestoneScriptHex(`6a5d1404${'80'.repeat(18)}04`)).toBeNull(); // 2^128 overflow
      expect(decodeRunestoneScriptHex(`6a5d1404${'ff'.repeat(18)}7f`)).toBeNull(); // 133-bit overflow
      expect(decodeRunestoneScriptHex(`6a5d1504${'80'.repeat(19)}00`)).toBeNull(); // 20-byte LEB128
      expect(decodeRunestoneScriptHex('6a5d0104')).toBeNull(); // odd tag without value
      expect(decodeRunestoneScriptHex('6a5d020127')).toBeNull(); // divisibility 39 > 38
      const badSym = decodeRunestoneScriptHex('6a5d06058080808001'); // codepoint 2^28 > 0x10ffff
      expect(badSym).toMatchObject({ symbol: null, symbolCodePoint: null });

      // 6. Ordinals malformed pushdata, O(N) unclosed DoS safety, and nested OP_IF balancing
      expect(decodeOrdinalsEnvelopeHex('0063036f726401010474657874684c1041')).toBeNull();
      expect(decodeOrdinalsEnvelopeHex('0063036f726401010a746578742f706c61696e004effffffff68')).toBeNull();

      const t0 = performance.now();
      expect(decodeOrdinalsEnvelopeHex('0063036f7264'.repeat(30000))).toBeNull();
      expect(decodeOrdinalsEnvelopeHex(`${'0063036f7264'.repeat(30000)}68`)).toBeNull();
      expect(performance.now() - t0).toBeLessThan(1000);

      // Nested OP_IF / OP_ENDIF inside envelope must NOT close outer envelope prematurely
      const nestedEnv = '0063036f7264636801010a746578742f706c61696e0002686968';
      expect(decodeOrdinalsEnvelopeHex(nestedEnv)).toMatchObject({
        contentType: 'text/plain',
        bodyText: 'hi',
      });
    });

    it('fuzzes parseBitcoinTransactionHex over 2,200 random & byte-mutated payloads with zero throws', () => {
      const rng = createRng(0x20261226);
      const compactHexes = CANONICAL_ARTIFACTS.filter((a) => a.expectedByteLength < 500).map((a) => a.rawHex);
      const hexAlphabet = '0123456789abcdefABCDEFgGzZ \n\t';

      for (let i = 0; i < 2200; i += 1) {
        let candidate = '';
        const mode = i % 4;
        if (mode === 0) {
          // Pure random bytes
          const byteLen = randInt(rng, 0, 220);
          const arr = new Uint8Array(byteLen);
          for (let k = 0; k < byteLen; k += 1) arr[k] = randInt(rng, 0, 255);
          candidate = Buffer.from(arr).toString('hex');
        } else if (mode === 1) {
          // Mutate 1..3 bytes in a real canonical tx
          const base = compactHexes[randInt(rng, 0, compactHexes.length - 1)];
          const buf = Buffer.from(base, 'hex');
          const flips = randInt(rng, 1, 3);
          for (let f = 0; f < flips; f += 1) {
            buf[randInt(rng, 0, buf.length - 1)] = randInt(rng, 0, 255);
          }
          candidate = buf.toString('hex');
        } else if (mode === 2) {
          // Random slice / splice of a canonical tx
          const base = compactHexes[randInt(rng, 0, compactHexes.length - 1)];
          const start = randInt(rng, 0, Math.max(0, base.length - 2));
          const end = randInt(rng, start, base.length);
          candidate = base.slice(start, end);
        } else {
          // Malformed characters & whitespace noise
          const len = randInt(rng, 0, 96);
          for (let k = 0; k < len; k += 1) {
            candidate += hexAlphabet[randInt(rng, 0, hexAlphabet.length - 1)];
          }
        }

        const res = parseBitcoinTransactionHex(candidate);
        expect(typeof res.ok).toBe('boolean');
        if (res.ok) {
          // Even if a mutated tx accidentally remains structurally valid, all invariants MUST hold
          let prevEnd = 0;
          let joined = '';
          for (const seg of res.segments) {
            expect(seg.start).toBe(prevEnd);
            expect(seg.end).toBeGreaterThan(seg.start);
            prevEnd = seg.end;
            joined += seg.hex;
          }
          expect(prevEnd).toBe(res.byteLength);
          expect(joined).toBe(res.normalizedHex);
          expect(isValidHex64(res.txid)).toBe(true);
          expect(isValidHex64(res.wtxid)).toBe(true);
          expect(res.wtxid).toBe(nodeSha256dReversed(Buffer.from(res.normalizedHex, 'hex')));
          for (const txt of res.extractedTexts) {
            expect(hasForbiddenDisplayCodePoint(txt)).toBe(false);
          }
        } else {
          expect(typeof res.error).toBe('string');
        }
      }
    });
  });
});
