import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ChapterGrid from '../ChapterGrid'
import { chapters, periods } from '../../../data/chapters'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

vi.mock('../../common/ShareButtons', () => ({
  ShareButton: () => <button type="button">Share</button>,
}))

describe('ChapterGrid', () => {
  it('renders all chapters by default', () => {
    render(<ChapterGrid lang="zh" />)
    const articles = screen.getAllByRole('article')
    expect(articles.length).toBe(chapters.length)
  })

  it('renders section title in Chinese', () => {
    render(<ChapterGrid lang="zh" />)
    expect(screen.getByText(/章节目录/)).toBeInTheDocument()
  })

  it('renders section title in English', () => {
    render(<ChapterGrid lang="en" />)
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/Chapters/)
  })

  it('renders period filter buttons with chapter counts', () => {
    render(<ChapterGrid lang="zh" />)
    const buttons = screen.getAllByRole('button')
    const buttonTexts = buttons.map(b => b.textContent)
    expect(buttonTexts.some(t => t.startsWith('全部'))).toBe(true)
    for (const period of periods) {
      expect(buttonTexts.some(t => t.includes(period.name.zh))).toBe(true)
    }
  })

  it('hides status filter pills when user has 0 bookmarks and 0 read chapters', () => {
    render(<ChapterGrid lang="zh" readCount={0} bookmarkCount={0} />)
    expect(screen.queryByRole('button', { name: /^收藏/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^未读/ })).not.toBeInTheDocument()
  })

  it('shows bookmark and read/unread filters once relevant', () => {
    render(<ChapterGrid lang="zh" readCount={3} bookmarkCount={2} />)
    expect(screen.getByRole('button', { name: /收藏 \(2\)/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /未读/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /已读 \(3\)/ })).toBeInTheDocument()
  })

  it('filters chapters by period and toggles back to all when clicked again', async () => {
    const user = userEvent.setup()
    render(<ChapterGrid lang="zh" />)

    const genesisBtn = screen.getByRole('button', { name: /创世纪/ })
    await user.click(genesisBtn)

    const filteredCount = screen.getAllByRole('article').length
    expect(filteredCount).toBeLessThan(chapters.length)
    expect(filteredCount).toBeGreaterThan(0)

    // Clicking active period again returns to all chapters
    await user.click(genesisBtn)
    expect(screen.getAllByRole('article').length).toBe(chapters.length)
  })

  it('searches chapters instantly and recovers cleanly on empty result', async () => {
    const user = userEvent.setup()
    render(<ChapterGrid lang="zh" />)

    const input = screen.getByLabelText('搜索章节')
    await user.type(input, 'Mt.Gox')
    const matches = screen.getAllByRole('article')
    expect(matches.length).toBeGreaterThan(0)
    expect(matches.length).toBeLessThan(chapters.length)

    await user.clear(input)
    await user.type(input, 'definitely-not-a-chapter-xyz')
    expect(screen.queryAllByRole('article')).toHaveLength(0)

    await user.click(screen.getByRole('button', { name: /查看全部 39 章/ }))
    expect(screen.getAllByRole('article')).toHaveLength(chapters.length)
  })

  it('shows reading stats when readCount > 0 and requires 2-step confirmation to reset', async () => {
    const user = userEvent.setup()
    const resetProgress = vi.fn()
    render(<ChapterGrid lang="zh" readCount={5} resetProgress={resetProgress} />)
    expect(screen.getByText(/已读 5/)).toBeInTheDocument()

    // First click reveals inline confirmation rather than wiping immediately
    await user.click(screen.getByRole('button', { name: '重置阅读进度' }))
    expect(resetProgress).not.toHaveBeenCalled()
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()

    // Confirm clears progress
    await user.click(screen.getByRole('button', { name: '确认清空' }))
    expect(resetProgress).toHaveBeenCalledTimes(1)
  })

  it('hides reading stats when readCount is 0', () => {
    render(<ChapterGrid lang="zh" readCount={0} />)
    expect(screen.queryByText(/已读 0/)).not.toBeInTheDocument()
  })

  it('expands and collapses the achievements drawer on click', async () => {
    const user = userEvent.setup()
    const badges = [
      { id: 'starter', icon: '🚀', name: { zh: '启程者', en: 'Starter' }, description: { zh: '阅读第 1 章', en: 'Read first chapter' } },
    ]
    render(
      <ChapterGrid
        lang="zh"
        readCount={1}
        unlockedIds={['starter']}
        unlockedCount={1}
        totalAchievements={1}
        allAchievements={badges}
      />
    )

    const toggle = screen.getByRole('button', { name: /成就徽章/ })
    await user.click(toggle)
    expect(screen.getByText('启程者')).toBeInTheDocument()

    await user.click(toggle)
    expect(screen.queryByText('启程者')).not.toBeInTheDocument()
  })
})
