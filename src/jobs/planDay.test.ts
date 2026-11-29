import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { planDay } from './planDay'
import type { DailyPlanInput } from './dailyPlan'
const input = { parts: [], items: [], orders: [], owner: 'owner', baseSheet: { instances: [] }, workspace: { jobs: [] } } as unknown as DailyPlanInput
const worker = {
  onmessage: undefined as undefined | ((event: { data: unknown }) => void),
  onerror: undefined as undefined | (() => void),
  terminate: vi.fn(),
  postMessage: vi.fn()
}
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal(
    'Worker',
    vi.fn(function () {
      return worker
    })
  )
})
afterEach(() => vi.unstubAllGlobals())
it('forwards worker progress without resolving or terminating planning early', async () => {
  const progress = vi.fn(),
    finished = vi.fn()
  const result = planDay(input, new AbortController().signal, progress)
  void result.then(finished)
  worker.onmessage!({ data: { progress: { percent: 78, message: 'Checking sheet 1 of 3' } } })
  await Promise.resolve()
  expect(progress).toHaveBeenCalledWith({ percent: 78, message: 'Checking sheet 1 of 3' })
  expect(finished).not.toHaveBeenCalled()
  expect(worker.terminate).not.toHaveBeenCalled()
  const workspace = { activeId: 'job', jobs: [] }
  worker.onmessage!({ data: { workspace } })
  await expect(result).resolves.toBe(workspace)
  expect(worker.terminate).toHaveBeenCalledOnce()
})
it('can still cancel after receiving progress', async () => {
  const abort = new AbortController()
  const result = planDay(input, abort.signal, vi.fn())
  worker.onmessage!({ data: { progress: { percent: 70, message: 'Nesting' } } })
  abort.abort()
  await expect(result).rejects.toThrow('cancelled')
  expect(worker.terminate).toHaveBeenCalledOnce()
})

it('allows a progressing plan beyond three minutes and cleans up timers on success', async () => {
  vi.useFakeTimers()
  try {
    const result = planDay(input, new AbortController().signal)
    await vi.advanceTimersByTimeAsync(120000)
    worker.onmessage!({ data: { progress: { percent: 50, message: 'Nesting part 10 of 100' } } })
    await vi.advanceTimersByTimeAsync(120000)
    expect(worker.terminate).not.toHaveBeenCalled()
    worker.onmessage!({ data: { workspace: { activeId: 'job', jobs: [] } } })
    await expect(result).resolves.toEqual({ activeId: 'job', jobs: [] })
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})
it('times out a stalled stage and reports where it stopped, including repeated unchanged updates', async () => {
  vi.useFakeTimers()
  try {
    const result = planDay(input, new AbortController().signal)
    const rejected = expect(result).rejects.toThrow('Nesting part 10 of 100')
    worker.onmessage!({ data: { progress: { percent: 50, message: 'Nesting part 10 of 100' } } })
    await vi.advanceTimersByTimeAsync(120000)
    worker.onmessage!({ data: { progress: { percent: 50, message: 'Nesting part 10 of 100' } } })
    await vi.advanceTimersByTimeAsync(60000)
    await rejected
    expect(worker.terminate).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
  } finally { vi.useRealTimers() }
})
it('retains an absolute deadline even with continuing progress', async () => {
  vi.useFakeTimers()
  try {
    const result = planDay(input, new AbortController().signal)
    const rejected = expect(result).rejects.toThrow('exceeded 30 minutes')
    for (let minute = 1; minute <= 30; minute++) {
      worker.onmessage!({ data: { progress: { percent: 70, message: `Part ${minute}` } } })
      await vi.advanceTimersByTimeAsync(60000)
    }
    await rejected
    expect(worker.terminate).toHaveBeenCalledOnce()
  } finally { vi.useRealTimers() }
})
