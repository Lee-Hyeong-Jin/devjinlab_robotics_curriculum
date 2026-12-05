import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

import { AutoRefresh } from './AutoRefresh'

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

it('refreshes on demand and only auto-refreshes an opted-in, visible tab', () => {
  vi.useFakeTimers()
  try {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const { unmount } = render(<AutoRefresh refreshLabel="Refresh" autoLabel="Auto-refresh" />)
    const checkbox = screen.getByRole('checkbox', { name: 'Auto-refresh' })

    act(() => vi.advanceTimersByTime(30_000))
    expect(refresh).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(refresh).toHaveBeenCalledTimes(1)

    fireEvent.click(checkbox)
    act(() => vi.advanceTimersByTime(30_000))
    expect(refresh).toHaveBeenCalledTimes(2)
    visibility.mockReturnValue('hidden')
    act(() => vi.advanceTimersByTime(30_000))
    expect(refresh).toHaveBeenCalledTimes(2)

    visibility.mockReturnValue('visible')
    fireEvent.click(checkbox)
    act(() => vi.advanceTimersByTime(30_000))
    expect(refresh).toHaveBeenCalledTimes(2)
    unmount()
  } finally {
    vi.useRealTimers()
  }
})
