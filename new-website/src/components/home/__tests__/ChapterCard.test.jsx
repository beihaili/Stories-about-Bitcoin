import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ChapterCard from '../ChapterCard'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

vi.mock('../../common/ShareButtons', () => ({
  ShareButton: () => <button type="button">Share</button>,
}))

const mockChapter = {
  id: 1,
  period: 'genesis',
  title: { zh: '创世区块', en: 'Genesis Block' },
  summary: { zh: '中本聪的故事', en: 'The story of Satoshi' },
  icon: '🔥',
  year: '2009',
  readingTime: 15,
  link: { zh: '/zh/ch01.html', en: '/en/ch01.html' },
}

describe('ChapterCard', () => {
  it('renders chapter title in Chinese', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} />)
    expect(screen.getByText('创世区块')).toBeInTheDocument()
  })

  it('renders chapter title in English', () => {
    render(<ChapterCard chapter={mockChapter} lang="en" index={0} />)
    expect(screen.getByText('Genesis Block')).toBeInTheDocument()
  })

  it('renders summary text', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} />)
    expect(screen.getAllByText('中本聪的故事').length).toBeGreaterThan(0)
  })

  it('renders year badge and chapter number', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} />)
    expect(screen.getByText('2009')).toBeInTheDocument()
    expect(screen.getByText('第 1 章')).toBeInTheDocument()
  })

  it('renders reading time', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} />)
    expect(screen.getByText(/15.*分钟/)).toBeInTheDocument()
  })

  it('shows read badge when isRead is true', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} isRead={true} />)
    expect(screen.getByText('已读')).toBeInTheDocument()
  })

  it('does not show read badge when isRead is false and toggleRead is omitted', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} isRead={false} />)
    expect(screen.queryByText('已读')).not.toBeInTheDocument()
  })

  it('renders a real anchor link and calls markAsRead on click', async () => {
    const user = userEvent.setup()
    const markAsRead = vi.fn()

    render(
      <ChapterCard chapter={mockChapter} lang="zh" index={0} markAsRead={markAsRead} />
    )

    const link = screen.getByRole('link', { name: '创世区块' })
    expect(link).toHaveAttribute('href', 'https://beihaili.github.io/Stories-about-Bitcoin/zh/ch01.html')
    expect(link).toHaveAttribute('target', '_blank')

    await user.click(link)
    expect(markAsRead).toHaveBeenCalledWith(1)
  })

  it('supports reversible read status toggle without triggering navigation', async () => {
    const user = userEvent.setup()
    const toggleRead = vi.fn()
    const markAsRead = vi.fn()

    render(
      <ChapterCard
        chapter={mockChapter}
        lang="zh"
        index={0}
        isRead={true}
        markAsRead={markAsRead}
        toggleRead={toggleRead}
      />
    )

    const readBtn = screen.getByRole('button', { name: '已读' })
    expect(readBtn).toHaveAttribute('aria-pressed', 'true')
    await user.click(readBtn)
    expect(toggleRead).toHaveBeenCalledWith(1)
    expect(markAsRead).not.toHaveBeenCalled()
  })

  it('supports bookmark toggle independently of chapter link', async () => {
    const user = userEvent.setup()
    const toggleBookmark = vi.fn()
    const markAsRead = vi.fn()

    render(
      <ChapterCard
        chapter={mockChapter}
        lang="zh"
        index={0}
        isBookmarked={false}
        markAsRead={markAsRead}
        toggleBookmark={toggleBookmark}
      />
    )

    const bookmarkBtn = screen.getByLabelText('收藏')
    expect(bookmarkBtn).toHaveAttribute('aria-pressed', 'false')
    await user.click(bookmarkBtn)
    expect(toggleBookmark).toHaveBeenCalledWith(1)
    expect(markAsRead).not.toHaveBeenCalled()
  })

  it('has proper aria-label', () => {
    render(<ChapterCard chapter={mockChapter} lang="zh" index={0} />)
    expect(screen.getByRole('article')).toHaveAttribute('aria-label', '第1章：创世区块')
  })
})
