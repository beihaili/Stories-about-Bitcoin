import { renderHook, act } from '@testing-library/react'
import useAchievements, { ALL_ACHIEVEMENTS } from '../useAchievements'
import { chapters, periods } from '../../data/chapters'

describe('useAchievements', () => {
  it('derives badges dynamically for all 9 periods plus 5 milestones', () => {
    expect(ALL_ACHIEVEMENTS).toHaveLength(5 + periods.length)
    for (const p of periods) {
      expect(ALL_ACHIEVEMENTS.some((a) => a.id === `badge-${p.id}`)).toBe(true)
    }
  })

  it('notifies immediately on first chapter read without stale closure delay', () => {
    const { result, rerender } = renderHook(
      ({ read }) => useAchievements(read),
      { initialProps: { read: [] } }
    )

    expect(result.current.newAchievement).toBeNull()

    act(() => {
      result.current.checkAchievements([0])
    })
    rerender({ read: [0] })

    expect(result.current.newAchievement).not.toBeNull()
    expect(result.current.newAchievement.id).toBe('starter')
    expect(result.current.isPeriodComplete('prologue')).toBe(true)
    expect(result.current.unlockedIds).toContain('badge-prologue')
  })

  it('accurately detects completion for current periods like civil-war and special (id 38)', () => {
    const { result } = renderHook(() => useAchievements([20, 21, 22, 38]))
    expect(result.current.isPeriodComplete('civil-war')).toBe(true)
    expect(result.current.isPeriodComplete('special')).toBe(true)
    expect(result.current.isPeriodComplete('genesis')).toBe(false)
  })

  it('unlocks completionist only when all 39 chapters are read', () => {
    const thirtyThree = chapters.slice(0, 33).map((c) => c.id)
    const { result: partial } = renderHook(() => useAchievements(thirtyThree))
    expect(partial.current.unlockedIds).not.toContain('completionist')

    const allIds = chapters.map((c) => c.id)
    const { result: full } = renderHook(() => useAchievements(allIds))
    expect(full.current.unlockedIds).toContain('completionist')
  })

  it('supports resetAchievements and restoreAchievements for undoable clearing', () => {
    const { result } = renderHook(() => useAchievements([0]))

    act(() => {
      result.current.checkAchievements([0])
    })
    expect(JSON.parse(localStorage.getItem('achievements'))).toContain('starter')

    let snapshot
    act(() => {
      snapshot = result.current.resetAchievements()
    })
    expect(JSON.parse(localStorage.getItem('achievements'))).toEqual([])
    expect(result.current.newAchievement).toBeNull()

    act(() => {
      result.current.restoreAchievements(snapshot)
    })
    expect(JSON.parse(localStorage.getItem('achievements'))).toContain('starter')
  })
})
