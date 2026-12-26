import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ShareButtons, { ShareButton } from '../ShareButtons'

describe('ShareButtons', () => {
  it('renders Twitter share link with encoded URL', () => {
    render(<ShareButtons url="https://example.com" lang="zh" />)
    const twitterLink = screen.getByTitle('Twitter')
    expect(twitterLink).toHaveAttribute('href', expect.stringContaining('twitter.com/intent/tweet'))
    expect(twitterLink).toHaveAttribute('href', expect.stringContaining(encodeURIComponent('https://example.com')))
  })

  it('renders Telegram share link with encoded URL', () => {
    render(<ShareButtons url="https://example.com" lang="zh" />)
    const telegramLink = screen.getByTitle('Telegram')
    expect(telegramLink).toHaveAttribute('href', expect.stringContaining('t.me/share/url'))
    expect(telegramLink).toHaveAttribute('href', expect.stringContaining(encodeURIComponent('https://example.com')))
  })

  it('uses default URL when none provided', () => {
    render(<ShareButtons lang="zh" />)
    const twitterLink = screen.getByTitle('Twitter')
    expect(twitterLink).toHaveAttribute('href', expect.stringContaining(encodeURIComponent('https://beihaili.github.io/Stories-about-Bitcoin/')))
  })

  it('renders copy link button', () => {
    render(<ShareButtons lang="zh" />)
    expect(screen.getByTitle('复制链接')).toBeInTheDocument()
  })

  it('copies link to clipboard on click', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      writable: true,
      configurable: true,
    })

    render(<ShareButtons url="https://example.com" lang="zh" />)
    await user.click(screen.getByTitle('复制链接'))
    expect(writeText).toHaveBeenCalledWith('https://example.com')
  })

  it('renders WeChat button', () => {
    render(<ShareButtons lang="zh" />)
    expect(screen.getByTitle('微信分享')).toBeInTheDocument()
  })

  it('opens links in new tab', () => {
    render(<ShareButtons lang="zh" />)
    const twitterLink = screen.getByTitle('Twitter')
    expect(twitterLink).toHaveAttribute('target', '_blank')
    expect(twitterLink).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('WeChat button copies once on open and closes cleanly on second press without re-copying', async () => {
    const user = userEvent.setup()
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      writable: true,
      configurable: true,
    })

    render(<ShareButtons url="https://example.com" lang="zh" />)
    const wechatBtn = screen.getByTitle('微信分享')
    await user.click(wechatBtn)
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/链接已复制/)).toBeInTheDocument()

    await user.click(wechatBtn)
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/链接已复制/)).not.toBeInTheDocument()
  })

  it('ShareButton popover opens on click and closes on Escape', async () => {
    const user = userEvent.setup()
    render(<ShareButton url="https://example.com" title="Test" lang="zh" />)

    const trigger = screen.getByTitle('分享')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')

    await user.click(trigger)
    expect(trigger).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByTitle('复制链接')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByTitle('复制链接')).not.toBeInTheDocument()
  })

  it('does not show false copied feedback when clipboard write and execCommand fallback both fail', async () => {
    const user = userEvent.setup()
    const origClipboard = navigator.clipboard
    const origExec = document.execCommand
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      writable: true,
      configurable: true,
    })
    document.execCommand = vi.fn().mockReturnValue(false)

    try {
      render(<ShareButtons url="https://example.com" lang="zh" />)
      await user.click(screen.getByTitle('复制链接'))
      expect(screen.queryByTitle('已复制链接')).not.toBeInTheDocument()

      await user.click(screen.getByTitle('微信分享'))
      expect(screen.queryByText(/链接已复制/)).not.toBeInTheDocument()
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: origClipboard,
        writable: true,
        configurable: true,
      })
      document.execCommand = origExec
    }
  })
})
