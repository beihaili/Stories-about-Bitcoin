import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Timeline from '../Timeline'
import { timelineEvents, categories } from '../../../data/timeline'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

const criticalEvents = timelineEvents.filter(e => e.importance === 'critical')

describe('Timeline', () => {
  describe('section title', () => {
    it('renders Chinese title by default', () => {
      render(<Timeline />)
      expect(screen.getByText('⏳ 历史时间轴')).toBeInTheDocument()
    })

    it('renders English title when lang is en', () => {
      render(<Timeline lang="en" />)
      expect(screen.getByText('⏳ Historical Timeline')).toBeInTheDocument()
    })

    it('renders Chinese subtitle by default', () => {
      render(<Timeline />)
      expect(screen.getByText('从哈耶克的预言到比特币的崛起，见证货币革命的每一个里程碑')).toBeInTheDocument()
    })

    it('renders English subtitle when lang is en', () => {
      render(<Timeline lang="en" />)
      expect(screen.getByText(/From Hayek's prophecy to Bitcoin's rise/)).toBeInTheDocument()
    })
  })

  describe('progressive disclosure & reversible expansion', () => {
    it('shows key turning points by default to prevent scroll fatigue', () => {
      render(<Timeline />)
      const items = screen.getAllByRole('listitem')
      expect(items).toHaveLength(criticalEvents.length)
    })

    it('expands to all timeline events on click and collapses back on second click', async () => {
      const user = userEvent.setup()
      render(<Timeline />)

      await user.click(screen.getByRole('button', { name: new RegExp(`全部节点 \\(${timelineEvents.length}\\)`) }))
      expect(screen.getAllByRole('listitem')).toHaveLength(timelineEvents.length)

      await user.click(screen.getByRole('button', { name: new RegExp(`关键转折点 \\(${criticalEvents.length}\\)`) }))
      expect(screen.getAllByRole('listitem')).toHaveLength(criticalEvents.length)
    })

    it('renders event dates and titles', () => {
      render(<Timeline />)
      expect(screen.getByText('2008-10-31')).toBeInTheDocument()
      expect(screen.getByText('2009-01-03')).toBeInTheDocument()
      expect(screen.getByText('比特币白皮书发布')).toBeInTheDocument()
      expect(screen.getByText('比特币创世区块')).toBeInTheDocument()
    })

    it('renders English event titles and descriptions when lang is en', () => {
      render(<Timeline lang="en" />)
      expect(screen.getByText('Bitcoin whitepaper published')).toBeInTheDocument()
      expect(screen.getByText('Satoshi Nakamoto publishes "Bitcoin: A Peer-to-Peer Electronic Cash System"')).toBeInTheDocument()
    })

    it('links milestones directly to their corresponding book chapters', async () => {
      const user = userEvent.setup()
      const onReadChapter = vi.fn()
      render(<Timeline lang="zh" onReadChapter={onReadChapter} />)

      const chapterLinks = screen.getAllByRole('link', { name: /阅读相关章节/ })
      expect(chapterLinks.length).toBe(criticalEvents.length)
      expect(chapterLinks[0]).toHaveAttribute('href', expect.stringContaining('/zh/03_'))

      await user.click(chapterLinks[0])
      expect(onReadChapter).toHaveBeenCalledWith(3)
    })

    it('renders category badges when expanded', async () => {
      const user = userEvent.setup()
      render(<Timeline lang="en" />)
      await user.click(screen.getByRole('button', { name: /All Events/ }))

      const techEvents = timelineEvents.filter(e => e.category === 'technology')
      const badges = screen.getAllByText(categories.technology.en)
      expect(badges.length).toBe(techEvents.length)
    })
  })

  describe('accessibility & layout', () => {
    it('has a list with localized aria-label', () => {
      render(<Timeline />)
      expect(screen.getByRole('list', { name: '历史事件列表' })).toBeInTheDocument()

      render(<Timeline lang="en" />)
      expect(screen.getByRole('list', { name: 'Historical events list' })).toBeInTheDocument()
    })

    it('alternates justify classes for left/right positioning', () => {
      render(<Timeline />)
      const items = screen.getAllByRole('listitem')
      expect(items[0].className).toContain('md:justify-start')
      expect(items[1].className).toContain('md:justify-end')
      expect(items[2].className).toContain('md:justify-start')
    })
  })
})
