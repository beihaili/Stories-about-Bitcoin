---
name: verify-bitcoin-stories
description: Run end-to-end verification checks for Stories-about-Bitcoin covering on-chain Bitcoin hex/BIP34/CompactSize/Script decoders, Timeline ArtifactInspector UI, feed.xsl safety, HonKit images, and dual-viewport visual QA.
---

# Verify Stories-about-Bitcoin

Use this skill after changing `new-website/src/utils/onChainArtifact.js`, `Timeline.jsx`, `timeline.js`, `feed.xsl`, bilingual Markdown chapters, or HonKit deploy workflow.

## Core Gate Sequence

```bash
export PATH="/Users/beihai/.nvm/versions/node/v22.21.1/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd new-website && npm run lint && npm run test:run && npm run build
cd .. && /usr/local/bin/python3.12 -m pytest scripts/tests/ -q
```

## Protocol & Security Invariants

1. **BIP34 coinbase height (`decodeCoinbaseHex`)**:
   - Strictly enforces minimal positive little-endian CScriptNum encoding (`1..4` bytes): rejects `0x0100`, `0x0180`, `0x0181`, `0x0101..0x0110`, non-minimal trailing `0x00` (`027f00`, `04ef9c0900`), and negative values.
   - Correctly decodes 4-byte minimal heights `>= 8,388,608` (`0400008000` -> `8388608`).
   - Genesis `#0` (`04ffff001d...`) returns `bip34Height: null`.
2. **CompactSize varint (`readCompactSize`)**:
   - Validates `0xfd`/`0xfe`/`0xff` LE lengths, returns `BigInt`, flags `canonical: false` on overlong encodings, and rejects truncated buffers without throwing.
3. **Script disassembly & UTF-8 safety (`decodeBitcoinScriptHex`, `decodeBytesToReadableText`)**:
   - Clamps `OP_PUSHDATA4` length against remaining bytes (no OOM) and emits a `truncatedHeader: true` token when push length bytes themselves are truncated.
   - Masks all `/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u` control/format/bidi/separator/tag-smuggling codepoints while preserving emoji (`🐟` in block `#629,999`) and tracking replacements separately so literal `·` (`U+00B7`) stays intact in `extractedTexts`.
4. **URL & XSL safety**:
   - `isSafeExplorerUrl` requires `https://` with no embedded credentials or whitespace/control/format characters.
   - `new-website/public/feed.xsl` permits only `https://` / `http://` item links (verified via `xsltproc`) and checks `document.execCommand('copy')` return value before showing copied state.
5. **HonKit image parity**:
   - `.github/workflows/deploy.yml` symlinks both `zh/img` and `en/img` to `../img`, and all Markdown / `chapters.js` assets exist in `img/`, `img_800px/`, and `img_webp/`.

## Headless Browser Visual QA

Serve `new-website/dist` with `npx vite preview --host 127.0.0.1 --port 41733 --strictPort` (always killing the PID in a `trap` on exit), and verify `1440×900` + `390×844` in both light and dark modes with `On-Chain Artifacts` expanded (`Block Hash`, `TxID`, `Copy` feedback, `🐟NYTimes`, `BIP34 Height #629,999 ✓`, `Raw Hex Bytes` toggle, `feed.xml` / `feed-en.xml` XSL preview, 0 console/page/HTTP errors, 0px overflow).
