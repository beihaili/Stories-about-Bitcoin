import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import FiguresGallery from '../FiguresGallery'
import { figures } from '../../../data/figures'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

describe('FiguresGallery', () => {
  it('renders section with localized aria-label and titles', () => {
    const { rerender } = render(<FiguresGallery />)
    expect(screen.getByLabelText('关键人物展示')).toBeInTheDocument()
    expect(screen.getByText('👥 关键人物')).toBeInTheDocument()
    expect(screen.getByText('认识这场货币革命背后的先驱者和传奇人物')).toBeInTheDocument()

    rerender(<FiguresGallery lang="en" />)
    expect(screen.getByLabelText('Key Figures Gallery')).toBeInTheDocument()
    expect(screen.getByText('👥 Key Figures')).toBeInTheDocument()
    expect(screen.getByText('Meet the pioneers and legends behind this monetary revolution')).toBeInTheDocument()
  })

  it('displays the first figure initially in card heading, description, quote, and related chapters', () => {
    render(<FiguresGallery />)
    const firstFigure = figures[0]
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(firstFigure.name.zh)
    expect(screen.getByText(firstFigure.role.zh)).toBeInTheDocument()
    expect(screen.getByText(firstFigure.years)).toBeInTheDocument()
    expect(screen.getByText(firstFigure.description.zh)).toBeInTheDocument()
    expect(screen.getByText(`"${firstFigure.quote.zh}"`)).toBeInTheDocument()
    firstFigure.contributions.zh.forEach((c) => {
      expect(screen.getByText(c)).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: /第 1 章/ })).toBeInTheDocument()
  })

  it('displays counter as 1 / N initially and renders named selector tabs', () => {
    render(<FiguresGallery />)
    expect(screen.getByText(`1 / ${figures.length}`)).toBeInTheDocument()
    const tabs = screen.getAllByRole('tab')
    expect(tabs).toHaveLength(figures.length)
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[1]).toHaveAttribute('aria-selected', 'false')
    expect(screen.getByRole('tablist', { name: '人物选择' })).toBeInTheDocument()
  })

  it('navigates via next, prev, wrap-around, and named tab click', async () => {
    const user = userEvent.setup()
    render(<FiguresGallery />)

    await user.click(screen.getByLabelText('下一位人物'))
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[1].name.zh)
    expect(screen.getByText(`2 / ${figures.length}`)).toBeInTheDocument()

    await user.click(screen.getByLabelText('上一位人物'))
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[0].name.zh)

    await user.click(screen.getByLabelText('上一位人物'))
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[figures.length - 1].name.zh)

    const tabs = screen.getAllByRole('tab')
    await user.click(tabs[2])
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[2].name.zh)
    expect(tabs[2]).toHaveAttribute('aria-selected', 'true')
  })

  it('navigates via touch swipe and ignores short swipes', () => {
    render(<FiguresGallery />)
    const gallery = screen.getByLabelText('关键人物展示').querySelector('[aria-live="polite"]')

    fireEvent.touchStart(gallery, { touches: [{ clientX: 300 }] })
    fireEvent.touchEnd(gallery, { changedTouches: [{ clientX: 200 }] })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[1].name.zh)

    fireEvent.touchStart(gallery, { touches: [{ clientX: 200 }] })
    fireEvent.touchEnd(gallery, { changedTouches: [{ clientX: 300 }] })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[0].name.zh)

    fireEvent.touchStart(gallery, { touches: [{ clientX: 300 }] })
    fireEvent.touchEnd(gallery, { changedTouches: [{ clientX: 280 }] })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[0].name.zh)
  })

  it('navigates with arrow keys only when visible and not typing inside an input', () => {
    render(
      <div>
        <input aria-label="search" />
        <FiguresGallery />
      </div>
    )

    const gallery = document.getElementById('figures') ?? screen.getByLabelText('关键人物展示')
    gallery.id = 'figures'
    vi.spyOn(gallery, 'getBoundingClientRect').mockReturnValue({
      top: 0, bottom: 500, left: 0, right: 800, width: 800, height: 500,
    })

    // Ignored while typing inside input
    const input = screen.getByLabelText('search')
    fireEvent.keyDown(input, { key: 'ArrowRight' })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[0].name.zh)

    // Works on window
    fireEvent.keyDown(window, { key: 'ArrowRight' })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[1].name.zh)

    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent(figures[0].name.zh)
  })

  it('displays unique icons and calls onReadChapter when clicking related chapter', async () => {
    const user = userEvent.setup()
    const onReadChapter = vi.fn()
    render(<FiguresGallery onReadChapter={onReadChapter} />)

    const tabs = screen.getAllByRole('tab')
    const satoshiIndex = figures.findIndex((f) => f.id === 'satoshi')
    await user.click(tabs[satoshiIndex])
    expect(screen.getAllByText('🎭').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('link', { name: /第 3 章/ }))
    expect(onReadChapter).toHaveBeenCalledWith(3)
  })
})
