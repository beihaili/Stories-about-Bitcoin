import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { CANONICAL_ARTIFACTS } from '../canonicalArtifacts';
import { getChapterById } from '../chapters';
import { isSafeExplorerUrl } from '../../utils/onChainArtifact';
import { getChapterUrl } from '../../utils/site';
import { hexToBytesStrict, parseBitcoinTransactionHex } from '../../utils/txByteDecoder';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(TEST_DIR, '../../../public');
const INDEX_HTML_PATH = resolve(TEST_DIR, '../../../index.html');

const CSV_COLUMNS = [
  'id',
  'index',
  'txid',
  'wtxid',
  'raw_hex_sha256',
  'block_height',
  'block_hash',
  'date_utc',
  'checked_date_utc',
  'version',
  'is_coinbase',
  'is_segwit',
  'raw_byte_size',
  'base_byte_size',
  'weight_wu',
  'vsize_vb',
  'input_count',
  'output_count',
  'total_output_sats',
  'total_output_btc',
  'locktime',
  'era',
  'chapter_id',
  'story_slug',
  'story_url_en',
  'story_url_zh',
  'lab_url',
  'primary_source_url',
  'title_en',
  'title_zh',
  'tag_en',
  'tag_zh',
  'license',
  'license_url',
];

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function sha256dReversedHex(buf) {
  const first = createHash('sha256').update(buf).digest();
  const second = createHash('sha256').update(first).digest();
  return Buffer.from(second).reverse().toString('hex');
}

function formatSatsToBtcPlain(sats) {
  const whole = sats / 100_000_000n;
  const frac = (sats % 100_000_000n).toString().padStart(8, '0');
  return `${whole.toString()}.${frac}`;
}

function parseRfc4180Csv(text) {
  expect(text.endsWith('\r\n')).toBe(true);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
    } else if (ch === '"') {
      expect(field).toBe('');
      inQuotes = true;
      i += 1;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
    } else if (ch === '\r') {
      expect(text[i + 1]).toBe('\n');
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      i += 2;
    } else {
      expect(ch).not.toBe('\n');
      field += ch;
      i += 1;
    }
  }
  expect(inQuotes).toBe(false);
  expect(field).toBe('');
  expect(row).toHaveLength(0);
  return rows;
}

describe('Primary-source historic Bitcoin transactions GEO dataset pack', () => {
  const jsonBytes = readFileSync(resolve(PUBLIC_DIR, 'data/bitcoin-historic-txs.json'));
  const csvBytes = readFileSync(resolve(PUBLIC_DIR, 'data/bitcoin-historic-txs.csv'));
  const htmlBytes = readFileSync(resolve(PUBLIC_DIR, 'data/bitcoin-historic-txs.html'));
  const htmlText = htmlBytes.toString('utf8');
  const datapackageBytes = readFileSync(resolve(PUBLIC_DIR, 'data/datapackage.json'));
  const datapackage = JSON.parse(datapackageBytes.toString('utf8'));
  const llmsText = readFileSync(resolve(PUBLIC_DIR, 'llms.txt'), 'utf8');
  const dataset = JSON.parse(jsonBytes.toString('utf8'));

  it('ships valid dataset envelope, CC BY 4.0 license metadata, and verified summary totals', () => {
    expect(dataset.schema_version).toBe('1.0.0');
    expect(dataset.license).toBe('CC BY 4.0');
    expect(dataset.license_url).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(dataset.checked_date_utc).toBe('2026-12-26');
    expect(dataset.row_count).toBe(CANONICAL_ARTIFACTS.length);
    expect(dataset.transactions).toHaveLength(CANONICAL_ARTIFACTS.length);

    const parsedAll = CANONICAL_ARTIFACTS.map((a) => parseBitcoinTransactionHex(a.rawHex));
    const totalSats = parsedAll.reduce((acc, p) => acc + p.totalOutputSats, 0n);
    expect(dataset.summary).toMatchObject({
      total_verified_txs: CANONICAL_ARTIFACTS.length,
      segwit_tx_count: parsedAll.filter((p) => p.isSegWit).length,
      legacy_tx_count: parsedAll.filter((p) => !p.isSegWit).length,
      coinbase_tx_count: parsedAll.filter((p) => p.isCoinbase).length,
      total_inputs: parsedAll.reduce((acc, p) => acc + p.vinCount, 0),
      total_outputs: parsedAll.reduce((acc, p) => acc + p.voutCount, 0),
      total_raw_bytes: parsedAll.reduce((acc, p) => acc + p.byteLength, 0),
      total_output_sats: totalSats.toString(),
      total_output_btc: formatSatsToBtcPlain(totalSats),
    });
  });

  it('matches live node:crypto SHA-256d(rawHex) and raw SHA-256 checksums for every transaction', () => {
    for (let i = 0; i < CANONICAL_ARTIFACTS.length; i += 1) {
      const artifact = CANONICAL_ARTIFACTS[i];
      const row = dataset.transactions[i];
      const parsed = parseBitcoinTransactionHex(artifact.rawHex);
      const rawBytes = hexToBytesStrict(artifact.rawHex).bytes;

      expect(parsed.ok).toBe(true);
      expect(row.id).toBe(artifact.id);
      expect(row.txid).toBe(parsed.txid);
      expect(row.wtxid).toBe(parsed.wtxid);
      expect(row.wtxid).toBe(sha256dReversedHex(rawBytes));
      expect(row.raw_hex_sha256).toBe(sha256Hex(rawBytes));
    }
  });

  it('matches every structural and numeric field derived by txByteDecoder.js', () => {
    for (let i = 0; i < CANONICAL_ARTIFACTS.length; i += 1) {
      const artifact = CANONICAL_ARTIFACTS[i];
      const row = dataset.transactions[i];
      const parsed = parseBitcoinTransactionHex(artifact.rawHex);

      expect(row.block_height).toBe(artifact.blockHeight);
      expect(row.block_hash).toBe(artifact.blockHash);
      expect(row.date_utc).toBe(artifact.date);
      expect(row.checked_date_utc).toBe('2026-12-26');
      expect(row.version).toBe(parsed.version);
      expect(row.is_coinbase).toBe(parsed.isCoinbase);
      expect(row.is_segwit).toBe(parsed.isSegWit);
      expect(row.raw_byte_size).toBe(parsed.byteLength);
      expect(row.base_byte_size).toBe(parsed.baseSize);
      expect(row.weight_wu).toBe(parsed.weight);
      expect(row.vsize_vb).toBe(parsed.vsize);
      expect(row.input_count).toBe(parsed.vinCount);
      expect(row.output_count).toBe(parsed.voutCount);
      expect(row.total_output_sats).toBe(parsed.totalOutputSats.toString());
      expect(row.total_output_btc).toBe(formatSatsToBtcPlain(parsed.totalOutputSats));
      expect(row.locktime).toBe(parsed.locktime);
    }
  });

  it('maintains 1:1 RFC 4180 CSV parity with JSON and zero formula-trigger prefixes', () => {
    const csvRows = parseRfc4180Csv(csvBytes.toString('utf8'));
    expect(csvRows[0]).toEqual(CSV_COLUMNS);
    expect(csvRows.slice(1)).toHaveLength(dataset.transactions.length);

    for (let r = 0; r < dataset.transactions.length; r += 1) {
      const jrow = dataset.transactions[r];
      const crow = csvRows[r + 1];
      expect(crow).toHaveLength(CSV_COLUMNS.length);

      for (let c = 0; c < CSV_COLUMNS.length; c += 1) {
        const col = CSV_COLUMNS[c];
        const cell = crow[c];
        const val = jrow[col];
        const expected = typeof val === 'boolean' ? (val ? 'true' : 'false') : String(val);
        expect(cell, `row ${r} col ${col}`).toBe(expected);
        expect(/^[=+\-@\t\r\n]/.test(cell), `formula trigger in ${col}: ${cell}`).toBe(false);
      }
    }
  });

  it('links valid story slugs, canonical chapter URLs, and safe HTTPS explorer URLs', () => {
    for (let i = 0; i < CANONICAL_ARTIFACTS.length; i += 1) {
      const artifact = CANONICAL_ARTIFACTS[i];
      const row = dataset.transactions[i];
      const chapter = getChapterById(artifact.chapterId);

      expect(chapter).toBeTruthy();
      expect(row.chapter_id).toBe(chapter.id);
      const expectedSlug = chapter.link.en.split('/').pop().replace(/\.html$/, '');
      expect(row.story_slug).toBe(expectedSlug);
      expect(row.story_url_en).toBe(getChapterUrl(chapter, 'en'));
      expect(decodeURIComponent(row.story_url_zh)).toBe(getChapterUrl(chapter, 'zh'));
      expect(isSafeExplorerUrl(row.primary_source_url)).toBe(true);
      expect(row.lab_url).toBe(
        `https://beihaili.github.io/Stories-about-Bitcoin/?lang=en&artifact=${artifact.id}#artifact-lab`
      );
    }
  });

  it('renders a static zero-JS HTML5 citation table covering all 7 verified transactions', () => {
    const doc = new DOMParser().parseFromString(htmlText, 'text/html');
    expect(doc.querySelectorAll('script')).toHaveLength(0);
    expect(doc.querySelectorAll('h1')).toHaveLength(1);
    expect(doc.querySelectorAll('table')).toHaveLength(1);
    expect(doc.querySelectorAll('tbody tr')).toHaveLength(CANONICAL_ARTIFACTS.length);
    expect(htmlText).toContain('CC BY 4.0');
    expect(htmlText).toContain('2026-12-26');
    for (const row of dataset.transactions) {
      expect(htmlText).toContain(row.txid);
      expect(htmlText).toContain(row.story_slug);
      expect(htmlText).toContain(row.primary_source_url);
      expect(htmlText).toContain(row.date_utc);
    }
  });

  it('publishes /llms.txt with verified SHA-256 digests and stable dataset URLs', () => {
    expect(llmsText).toContain('https://beihaili.github.io/Stories-about-Bitcoin/data/bitcoin-historic-txs.json');
    expect(llmsText).toContain('https://beihaili.github.io/Stories-about-Bitcoin/data/bitcoin-historic-txs.csv');
    expect(llmsText).toContain('https://beihaili.github.io/Stories-about-Bitcoin/data/bitcoin-historic-txs.html');
    expect(llmsText).toContain(sha256Hex(jsonBytes));
    expect(llmsText).toContain(sha256Hex(csvBytes));
    expect(llmsText).toContain('CC BY 4.0');
    expect(llmsText).toContain('2026-12-26');
    expect(llmsText).toContain('#artifact-lab');
  });

  it('contains zero secrets, local paths, or unsafe URI schemes across all generated files', () => {
    const files = [
      ['json', jsonBytes.toString('utf8')],
      ['csv', csvBytes.toString('utf8')],
      ['html', htmlText],
      ['datapackage.json', datapackageBytes.toString('utf8')],
      ['llms.txt', llmsText],
    ];
    const forbidden = [
      /\/Users\//,
      /\/tmp\//,
      /\bsk-[A-Za-z0-9_-]{12,}/,
      /AKIA[0-9A-Z]{16}/,
      /-----BEGIN [A-Z ]+PRIVATE KEY-----/,
      /javascript:/i,
      /data:text\/html/i,
      /http:\/\//,
      /\b(?:TODO|FIXME)\b/,
    ];
    for (const [name, content] of files) {
      for (const re of forbidden) {
        expect(re.test(content), `${re} matched in ${name}`).toBe(false);
      }
    }
  });

  it('advertises JSON, CSV, HTML citation table, datapackage.json, and llms.txt alternates in index.html', () => {
    const indexHtml = readFileSync(INDEX_HTML_PATH, 'utf8');
    expect(indexHtml).toContain('href="/Stories-about-Bitcoin/data/bitcoin-historic-txs.json"');
    expect(indexHtml).toContain('href="/Stories-about-Bitcoin/data/bitcoin-historic-txs.csv"');
    expect(indexHtml).toContain('href="/Stories-about-Bitcoin/data/bitcoin-historic-txs.html"');
    expect(indexHtml).toContain('href="/Stories-about-Bitcoin/data/datapackage.json"');
    expect(indexHtml).toContain('href="/Stories-about-Bitcoin/llms.txt"');
  });

  it('ships a valid Frictionless datapackage.json matching exact disk bytes, SHA-256 hashes, mediatypes, and row counts', () => {
    expect(datapackage.$schema).toBe('https://datapackage.org/profiles/2.0/datapackage.json');
    expect(datapackage.profile).toBe('data-package');
    expect(datapackage.name).toBe('stories-about-bitcoin-historic-txs');
    expect(datapackage).not.toHaveProperty('license');
    expect(datapackage.checked_date_utc).toBe('2026-12-26');
    expect(datapackage.row_count).toBe(CANONICAL_ARTIFACTS.length);
    expect(datapackage.licenses).toEqual([
      {
        name: 'CC-BY-4.0',
        title: 'Creative Commons Attribution 4.0 International',
        path: 'https://creativecommons.org/licenses/by/4.0/',
      },
    ]);

    const expectedResources = [
      { path: 'bitcoin-historic-txs.json', mediatype: 'application/json', format: 'json', buf: jsonBytes },
      { path: 'bitcoin-historic-txs.csv', mediatype: 'text/csv', format: 'csv', buf: csvBytes },
      { path: 'bitcoin-historic-txs.html', mediatype: 'text/html', format: 'html', buf: htmlBytes },
    ];
    expect(datapackage.resources).toHaveLength(expectedResources.length);

    for (let i = 0; i < expectedResources.length; i += 1) {
      const expected = expectedResources[i];
      const res = datapackage.resources[i];
      expect(res.path).toBe(expected.path);
      expect(res.mediatype).toBe(expected.mediatype);
      expect(res.format).toBe(expected.format);
      expect(res.bytes).toBe(expected.buf.length);
      expect(res.hash).toBe(`sha256:${sha256Hex(expected.buf)}`);
      expect(res.row_count).toBe(CANONICAL_ARTIFACTS.length);
      expect(res).not.toHaveProperty('license');
      expect(res.licenses).toEqual(datapackage.licenses);
      expect(res.checked_date_utc).toBe('2026-12-26');
      expect(res.url).toBe(`https://beihaili.github.io/Stories-about-Bitcoin/data/${expected.path}`);
    }

    const csvRes = datapackage.resources.find((r) => r.path === 'bitcoin-historic-txs.csv');
    expect(csvRes.description).toContain('CWE-1236');
    expect(csvRes.description).toContain('single quote');
    expect(csvRes.description).toContain('NUL bytes');
  });

  it('declares a Frictionless Table Schema for CSV covering all 34 columns and validating every row', () => {
    const csvRes = datapackage.resources.find((r) => r.path === 'bitcoin-historic-txs.csv');
    expect(csvRes).toBeTruthy();
    expect(csvRes.profile).toBe('tabular-data-resource');
    expect(csvRes.dialect).toMatchObject({
      delimiter: ',',
      lineTerminator: '\r\n',
      quoteChar: '"',
      doubleQuote: true,
      header: true,
    });
    expect(csvRes.schema.primaryKey).toBe('id');
    expect(csvRes.schema.fields.map((f) => f.name)).toEqual(CSV_COLUMNS);

    const csvRows = parseRfc4180Csv(csvBytes.toString('utf8'));
    const dataRows = csvRows.slice(1);
    expect(dataRows).toHaveLength(csvRes.row_count);
    for (const row of dataRows) {
      for (let c = 0; c < CSV_COLUMNS.length; c += 1) {
        const field = csvRes.schema.fields[c];
        const cell = row[c];
        expect(cell.length, `${field.name} required`).toBeGreaterThan(0);
        if (field.type === 'integer') {
          expect(/^-?\d+$/.test(cell), `${field.name}=${cell}`).toBe(true);
        } else if (field.type === 'boolean') {
          expect(['true', 'false']).toContain(cell);
        } else if (field.type === 'date') {
          expect(/^\d{4}-\d{2}-\d{2}$/.test(cell), `${field.name}=${cell}`).toBe(true);
        } else if (field.constraints?.pattern) {
          expect(new RegExp(field.constraints.pattern).test(cell), `${field.name}=${cell}`).toBe(true);
        }
        if (field.format === 'uri') {
          expect(cell.startsWith('https://'), `${field.name}=${cell}`).toBe(true);
        }
      }
    }
  });

  it('links datapackage.json with exact byte size and SHA-256 digest from llms.txt, JSON, and HTML', () => {
    const dpUrl = 'https://beihaili.github.io/Stories-about-Bitcoin/data/datapackage.json';
    expect(dataset.dataset_urls.datapackage).toBe(dpUrl);
    expect(htmlText).toContain(dpUrl);
    expect(llmsText).toContain(dpUrl);
    expect(llmsText).toContain(`${datapackageBytes.length} bytes`);
    expect(llmsText).toContain(sha256Hex(datapackageBytes));
    expect(llmsText).toContain(sha256Hex(htmlBytes));
    expect(llmsText).toContain('CC-BY-4.0');
  });

  it('rejects Astra W3-35 B-1 2-input null-prevout coinbase PoCs (legacy and SegWit) in txByteDecoder.js', () => {
    const astraLegacyIdx0 =
      '01000000' +
      '02' +
      '00'.repeat(32) + 'ffffffff' + '02ffff' + 'ffffffff' +
      '11'.repeat(32) + '00000000' + '00' + 'ffffffff' +
      '01' + '0000000000000000' + '00' +
      '00000000';
    const astraSegwitIdx0 =
      '01000000' +
      '0001' +
      '02' +
      '00'.repeat(32) + 'ffffffff' + '02ffff' + 'ffffffff' +
      '11'.repeat(32) + '00000000' + '00' + 'ffffffff' +
      '01' + '0000000000000000' + '00' +
      '0120' + '00'.repeat(32) +
      '0120' + '00'.repeat(32) +
      '00000000';
    const segwitIdx1 =
      '01000000' +
      '0001' +
      '02' +
      '11'.repeat(32) + '00000000' + '00' + 'ffffffff' +
      '00'.repeat(32) + 'ffffffff' + '02ffff' + 'ffffffff' +
      '01' + '0000000000000000' + '00' +
      '0120' + '00'.repeat(32) +
      '0120' + '00'.repeat(32) +
      '00000000';

    for (const raw of [astraLegacyIdx0, astraSegwitIdx0, segwitIdx1]) {
      const res = parseBitcoinTransactionHex(raw);
      expect(res.ok).toBe(false);
      expect(res.errorCode).toBe('INVALID_NULL_PREVOUT');
    }
  });

  it('rejects Astra W3-44 A-1 zero-input and zero-output transactions in txByteDecoder.js', () => {
    // Exact Astra W3-44 A-1 zero-input hex PoC: 01000000 00 01 0000000000000000 00 00000000
    const astraA1Poc = '01000000' + '00' + '01' + '0000000000000000' + '00' + '00000000';
    const segwitZeroVin = '01000000' + '0001' + '00' + '01' + '0000000000000000' + '00' + '00000000';
    const legacyZeroVinTwoOut =
      '01000000' + '00' + '02' + '0000000000000000' + '00' + '0000000000000000' + '00' + '00000000';
    const legacyZeroVinZeroOut = '01000000' + '00' + '00' + '00000000' + '0000';

    expect(parseBitcoinTransactionHex(astraA1Poc)).toMatchObject({ ok: false, errorCode: 'INVALID_VIN_COUNT' });
    expect(parseBitcoinTransactionHex(segwitZeroVin)).toMatchObject({ ok: false, errorCode: 'INVALID_VIN_COUNT' });
    expect(parseBitcoinTransactionHex(legacyZeroVinTwoOut)).toMatchObject({ ok: false, errorCode: 'INVALID_SEGWIT_FLAG' });
    expect(parseBitcoinTransactionHex(legacyZeroVinZeroOut)).toMatchObject({ ok: false, errorCode: 'INVALID_SEGWIT_FLAG' });

    // Bitcoin consensus non-empty vout: reject vout_count == 0 (legacy, coinbase, SegWit)
    const legacyZeroVout =
      '01000000' + '01' + '11'.repeat(32) + '00000000' + '0151' + 'ffffffff' + '00' + '00000000';
    const coinbaseZeroVout =
      '01000000' + '01' + '00'.repeat(32) + 'ffffffff' + '02ffff' + 'ffffffff' + '00' + '00000000';
    const segwitZeroVout =
      '01000000' + '0001' + '01' + '11'.repeat(32) + '00000000' + '00' + 'ffffffff' + '00' + '0101aa' + '00000000';

    for (const raw of [legacyZeroVout, coinbaseZeroVout, segwitZeroVout]) {
      expect(parseBitcoinTransactionHex(raw)).toMatchObject({ ok: false, errorCode: 'INVALID_VOUT_COUNT' });
    }
  });
});
