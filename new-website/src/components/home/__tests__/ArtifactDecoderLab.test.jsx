import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi } from 'vitest';
import ArtifactDecoderLab from '../ArtifactDecoderLab';
import { CANONICAL_ARTIFACTS } from '../../../data/canonicalArtifacts';

describe('ArtifactDecoderLab — 7 Classic On-Chain Artifacts Byte-Level Decoder Lab', () => {
  it('renders Genesis Coinbase verified live via SHA-256d with decoded Times headline and 50 BTC', () => {
    render(<ArtifactDecoderLab lang="en" />);

    expect(screen.getByRole('heading', { name: /On-Chain Artifact Byte Decoder Lab/ })).toBeInTheDocument();
    expect(screen.getByTestId('lab-sha256d-verified')).toHaveTextContent('SHA-256d Verified Live');
    expect(screen.getByTestId('lab-computed-txid')).toHaveTextContent(
      '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b'
    );
    expect(screen.getByTestId('lab-total-btc')).toHaveTextContent('50.00000000 BTC');
    expect(screen.getByTestId('lab-total-sats')).toHaveTextContent('5,000,000,000 sats');
    expect(screen.getByTestId('lab-decoded-banner')).toHaveTextContent(
      'The Times 03/Jan/2009 Chancellor on brink of second bailout for banks'
    );
  });

  it('switches cleanly across all 7 canonical artifacts and verifies exact TxIDs, satoshis, and decoded payloads', async () => {
    const user = userEvent.setup();
    render(<ArtifactDecoderLab lang="en" />);

    for (const artifact of CANONICAL_ARTIFACTS) {
      const tab = screen.getByRole('tab', { name: new RegExp(artifact.shortTitle.en) });
      await user.click(tab);

      expect(screen.getByTestId('lab-sha256d-verified')).toBeInTheDocument();
      expect(screen.getByTestId('lab-computed-txid')).toHaveTextContent(artifact.expectedTxid);
      if (artifact.expectedText) {
        expect(screen.getByTestId('lab-decoded-banner')).toHaveTextContent(artifact.expectedText);
      }
    }

    // Last artifact is Runes #1 + Ordinals Envelope (#840,000)
    expect(screen.getByTestId('lab-decoded-banner')).toHaveTextContent('Z•Z•Z•Z•Z•FEHU•Z•Z•Z•Z•Z');
    expect(screen.getByTestId('lab-decoded-banner')).toHaveTextContent('OP_FALSE OP_IF "ord"');
    expect(screen.getByTestId('inspector-runestone-box')).toHaveTextContent('Tag 4 (Name): ZZZZZFEHUZZZZZ');
  });

  it('supports interactive hover/click byte-range inspection, LE/BE endian flip, and step debugger', async () => {
    const user = userEvent.setup();
    render(<ArtifactDecoderLab lang="zh" />);

    // Select Block #170 Hal Finney tx
    await user.click(screen.getByRole('tab', { name: /哈尔·芬尼/ }));
    expect(screen.getByTestId('inspector-endian-box')).toHaveTextContent(
      '0437cd7f8525ceed2324359c2d0ba26006d92d856a9c20fa0241106ee5a597c9'
    );

    // Click output #0 value segment -> 10 BTC (1,000,000,000 聪)
    const valSeg = screen.getByTestId('hex-seg-vout-0-value');
    await user.click(valSeg);
    expect(screen.getByTestId('inspector-field-summary')).toHaveTextContent('10.00000000 BTC');
    expect(screen.getByTestId('inspector-field-summary')).toHaveTextContent('1,000,000,000');

    // Step next -> scriptPubKey length
    await user.click(screen.getByRole('button', { name: '下一字段' }));
    expect(screen.getByTestId('inspector-field-label')).toHaveTextContent('锁定脚本长度');
  });

  it('handles 23,620-byte 131-input Pizza tx cleanly without DOM bloat and exposes 10,000 BTC output', async () => {
    const user = userEvent.setup();
    render(<ArtifactDecoderLab lang="en" />);

    await user.click(screen.getByRole('tab', { name: /Pizza Tx/ }));
    expect(screen.getByTestId('lab-computed-txid')).toHaveTextContent(
      'a1075db55d416d3ca199f55b6084e2115b9345e16c5cf302fc80e9d5fbf5d48d'
    );
    expect(screen.getByTestId('lab-total-btc')).toHaveTextContent('10,000.00000000 BTC');
    expect(screen.getByTestId('lab-total-sats')).toHaveTextContent('1,000,000,000,000 sats');
    expect(screen.getByText(/Collapsed inputs #1–#129/)).toBeInTheDocument();
  });

  it('rejects malformed hex safely in the custom raw hex sandbox and recovers cleanly', async () => {
    const user = userEvent.setup();
    render(<ArtifactDecoderLab lang="en" />);

    await user.click(screen.getByRole('button', { name: /Try Custom Raw Tx Hex/ }));
    await user.click(screen.getByRole('button', { name: /Test malformed hex guard/ }));

    expect(screen.getByTestId('lab-parse-error')).toHaveTextContent('INVALID_SEGWIT_FLAG');

    await user.click(screen.getByRole('button', { name: /Back to artifact/ }));
    expect(screen.queryByTestId('lab-parse-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('lab-sha256d-verified')).toBeInTheDocument();
  });

  it('supports keyboard arrow navigation on tabs and inline ZH/EN language toggle', async () => {
    const user = userEvent.setup();
    const setLang = vi.fn();
    render(<ArtifactDecoderLab lang="zh" setLang={setLang} />);

    const firstTab = screen.getByRole('tab', { name: /创世区块/ });
    firstTab.focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByTestId('lab-computed-txid')).toHaveTextContent(
      'f4184fc596403b9d638783cf57adfe4c75c605f6356fbc91338530e9831e9e16'
    );

    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(setLang).toHaveBeenCalledWith('en');
  });

  it('hydrates artifact and field deep-link params from URL cleanly', () => {
    window.history.replaceState({}, '', '?lang=en&artifact=taproot-schnorr&field=locktime');
    try {
      render(<ArtifactDecoderLab lang="en" />);
      expect(screen.getByTestId('lab-computed-txid')).toHaveTextContent(
        '33e794d097969002ee05d336686fc03c9e15a597c1b9827669460fac98799036'
      );
      expect(screen.getByTestId('inspector-field-label')).toHaveTextContent('Locktime (nLockTime)');
      expect(screen.getByTestId('inspector-field-summary')).toHaveTextContent('#709,631');
    } finally {
      window.history.replaceState({}, '', '/');
    }
  });

  it('guards against prototype/XSS URL params, unhides deep-linked Pizza inputs, keeps ZH/EN pure, and resets sandbox on jump', async () => {
    const user = userEvent.setup();

    // 1. Prototype-pollution / XSS query params fall back safely
    window.history.replaceState({}, '', '?lang=en&artifact=constructor&field=__proto__&evil=<script>');
    try {
      const { container, unmount } = render(<ArtifactDecoderLab lang="en" />);
      expect(screen.getByTestId('lab-computed-txid')).toHaveTextContent(
        '4a5e1e4baab89f3a32518a88c31bc87f618f76673e2cc77ab2127b7afdeda33b'
      );
      // Strict EN purity: zero CJK characters anywhere in English mode
      expect(container.textContent).not.toMatch(/[\u4e00-\u9fff]/);
      unmount();
    } finally {
      window.history.replaceState({}, '', '/');
    }

    // 2. Deep-linked Pizza input #42 unhides vin-42 in left byte matrix AND inspector
    window.history.replaceState({}, '', '?lang=en&artifact=pizza-10000-btc&field=vin-42-txid');
    try {
      const { unmount } = render(<ArtifactDecoderLab lang="en" />);
      expect(screen.getByTestId('hex-seg-vin-42-txid')).toBeInTheDocument();
      expect(screen.getByTestId('inspector-field-label')).toHaveTextContent('Input #42');
      unmount();
    } finally {
      window.history.replaceState({}, '', '/');
    }

    // 3. Single-language ZH purity on Runes #840,000 (zero leaked "Locktime" / "Tag 4 (Name)")
    const { rerender } = render(
      <ArtifactDecoderLab lang="zh" selectedArtifactId="runes-ordinals-840000" inspectNonce={1} />
    );
    expect(screen.getByText(/时间锁 0/)).toBeInTheDocument();
    expect(screen.queryByText(/Locktime 0/)).not.toBeInTheDocument();
    expect(screen.getByTestId('inspector-runestone-box')).toHaveTextContent('Tag 4 (名称): ZZZZZFEHUZZZZZ');

    // 4. Jumping from Timeline while custom sandbox has malformed hex resets sandbox cleanly
    await user.click(screen.getByRole('button', { name: /粘贴自定义交易 Hex 试译/ }));
    await user.click(screen.getByRole('button', { name: /测试损坏 Hex 防护/ }));
    expect(screen.getByTestId('lab-parse-error')).toBeInTheDocument();

    rerender(<ArtifactDecoderLab lang="zh" selectedArtifactId="runes-ordinals-840000" inspectNonce={2} />);
    expect(screen.queryByTestId('lab-parse-error')).not.toBeInTheDocument();
    expect(screen.getByTestId('lab-sha256d-verified')).toBeInTheDocument();
  });
});
