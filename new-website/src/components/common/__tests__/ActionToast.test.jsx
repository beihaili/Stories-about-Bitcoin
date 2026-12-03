import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ActionToast from '../ActionToast'

vi.mock('framer-motion', async () => {
  return await import('../../../test/__mocks__/framer-motion.js')
})

describe('ActionToast', () => {
  it('renders nothing when toast is null', () => {
    const { container } = render(<ActionToast toast={null} onDismiss={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders message and calls onUndo and onDismiss when undo clicked', async () => {
    const user = userEvent.setup()
    const onUndo = vi.fn()
    const onDismiss = vi.fn()

    render(
      <ActionToast
        toast={{ message: '已清空阅读进度', onUndo }}
        lang="zh"
        onDismiss={onDismiss}
      />
    )

    expect(screen.getByRole('status')).toHaveTextContent('已清空阅读进度')
    await user.click(screen.getByRole('button', { name: '撤销' }))
    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('dismisses on Escape key', async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()

    render(
      <ActionToast
        toast={{ message: 'Saved' }}
        lang="en"
        onDismiss={onDismiss}
      />
    )

    await user.keyboard('{Escape}')
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
