import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Footer from '../Footer'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

vi.mock('../ShareButtons', () => ({
  default: () => <div data-testid="share-buttons" />,
}))

describe('Footer', () => {
  it('renders brand title in Chinese', () => {
    render(<Footer lang="zh" />)
    expect(screen.getByText('比特币那些事儿')).toBeInTheDocument()
  })

  it('renders brand title in English', () => {
    render(<Footer lang="en" />)
    expect(screen.getByText('Stories about Bitcoin')).toBeInTheDocument()
  })

  it('renders GitHub link', () => {
    render(<Footer lang="zh" />)
    const githubLink = screen.getByText('GitHub').closest('a')
    expect(githubLink).toHaveAttribute('href', 'https://github.com/beihaili/Stories-about-Bitcoin')
  })

  it('renders Twitter link', () => {
    render(<Footer lang="zh" />)
    const twitterLink = screen.getByText('Twitter').closest('a')
    expect(twitterLink).toHaveAttribute('href', 'https://twitter.com/bhbtc1337')
  })

  it('renders language-aware RSS feed links opening in a new tab', () => {
    const { rerender } = render(<Footer lang="zh" />)
    const zhRssLink = screen.getByText('RSS').closest('a')
    expect(zhRssLink).toHaveAttribute('href', '/Stories-about-Bitcoin/feed.xml')
    expect(zhRssLink).toHaveAttribute('target', '_blank')

    rerender(<Footer lang="en" />)
    const enRssLink = screen.getByText('RSS').closest('a')
    expect(enRssLink).toHaveAttribute('href', '/Stories-about-Bitcoin/feed-en.xml')
    expect(enRssLink).toHaveAttribute('target', '_blank')
  })

  it('renders Nostr link', () => {
    render(<Footer lang="zh" />)
    const nostrLink = screen.getByText('Nostr').closest('a')
    expect(nostrLink).toHaveAttribute('href', expect.stringContaining('njump.me'))
  })

  it('renders BTC and Lightning donation sections with reversible QR toggles', async () => {
    const user = userEvent.setup()
    render(<Footer lang="zh" />)
    expect(screen.getByText('BTC 链上捐赠')).toBeInTheDocument()
    expect(screen.getByText('Lightning 打赏')).toBeInTheDocument()

    const qrButtons = screen.getAllByLabelText('显示二维码')
    expect(qrButtons).toHaveLength(2)

    await user.click(qrButtons[0])
    expect(screen.getByLabelText('收起二维码')).toBeInTheDocument()

    // Pressing again closes QR
    await user.click(screen.getByLabelText('收起二维码'))
    expect(screen.queryByLabelText('收起二维码')).not.toBeInTheDocument()
  })

  it('renders accurate bilingual license and ShareButtons', () => {
    render(<Footer lang="zh" />)
    expect(screen.getByText(/CC BY-SA 4.0/)).toBeInTheDocument()
    expect(screen.getByTestId('share-buttons')).toBeInTheDocument()
  })
})
