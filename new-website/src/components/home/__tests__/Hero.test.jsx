import { render, screen } from '@testing-library/react'
import Hero from '../Hero'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

vi.mock('../ParticleBackground', () => ({
  default: () => <div data-testid="particle-bg" />,
}))

vi.mock('../TypewriterQuotes', () => ({
  default: () => <div data-testid="typewriter" />,
}))

describe('Hero', () => {
  it('renders Chinese title and up-to-date 2025 copy', () => {
    render(<Hero lang="zh" />)
    expect(screen.getByText('比特币那些事儿')).toBeInTheDocument()
    expect(screen.getByText(/2025 年十万美元/)).toBeInTheDocument()
  })

  it('renders English title', () => {
    render(<Hero lang="en" />)
    expect(screen.getByText('Stories about Bitcoin')).toBeInTheDocument()
  })

  it('renders stats: 39 chapters', () => {
    render(<Hero lang="zh" />)
    expect(screen.getByText('39')).toBeInTheDocument()
    expect(screen.getByText('章节')).toBeInTheDocument()
  })

  it('renders stats: 1976-2025', () => {
    render(<Hero lang="zh" />)
    expect(screen.getByText('1976-2025')).toBeInTheDocument()
    expect(screen.getByText('跨越49年')).toBeInTheDocument()
  })

  it('renders stats: 9 periods', () => {
    render(<Hero lang="zh" />)
    expect(screen.getByText('9')).toBeInTheDocument()
    expect(screen.getByText('历史时期')).toBeInTheDocument()
  })

  it('renders CTA button linking to book for new readers', () => {
    render(<Hero lang="zh" />)
    const cta = screen.getByText('开始阅读').closest('a')
    expect(cta).toHaveAttribute('href', 'https://beihaili.github.io/Stories-about-Bitcoin/zh/')
  })

  it('automatically switches CTA to Continue Reading when nextChapter is provided', () => {
    const nextChapter = {
      id: 4,
      period: 'first-steps',
      title: { zh: '初出茅庐：第一个信徒', en: 'First Steps: The First Believer' },
      link: { zh: '/zh/04_ch.html', en: '/en/04_ch.html' },
    }
    render(<Hero lang="zh" readCount={4} nextChapter={nextChapter} />)
    const cta = screen.getByText('继续阅读').closest('a')
    expect(cta).toHaveAttribute('href', 'https://beihaili.github.io/Stories-about-Bitcoin/zh/04_ch.html')
    expect(screen.getByText(/第 4 章/)).toBeInTheDocument()
  })

  it('renders GitHub and unified ebook download buttons', () => {
    render(<Hero lang="zh" />)
    expect(screen.getByText('GitHub').closest('a')).toHaveAttribute('href', 'https://github.com/beihaili/Stories-about-Bitcoin')
    expect(screen.getByText('下载电子书').closest('a')).toHaveAttribute('href', 'https://github.com/beihaili/Stories-about-Bitcoin/releases/latest')
  })
})
