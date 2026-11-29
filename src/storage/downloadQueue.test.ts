import { afterEach, expect, it, vi } from 'vitest'
import { downloadFilesSequentially } from './downloadQueue'
import { downloadText } from './projectStorage'
vi.mock('./projectStorage', () => ({ downloadText: vi.fn() }))
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks() })
it('starts Andy and Dan downloads in separate browser turns, preserving exact bytes', async () => {
  vi.useFakeTimers()
  const files = [{filename:'Andy-sheet-1.nc',gcode:'andy NC'}, {filename:'Dan-sheet-1.nc',gcode:'dan NC'}]
  const done = downloadFilesSequentially(files)
  expect(downloadText).toHaveBeenCalledTimes(1)
  expect(downloadText).toHaveBeenLastCalledWith('Andy-sheet-1.nc','andy NC','application/x-gcode')
  await vi.advanceTimersByTimeAsync(999)
  expect(downloadText).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(await done).toBe(true)
  expect(downloadText).toHaveBeenLastCalledWith('Dan-sheet-1.nc','dan NC','application/x-gcode')
})
it('stops pending downloads if the account changes', async () => {
  vi.useFakeTimers()
  let current=true
  const done=downloadFilesSequentially([{filename:'Andy.nc',gcode:'a'},{filename:'Dan.nc',gcode:'d'}],()=>current)
  current=false
  await vi.advanceTimersByTimeAsync(1000)
  expect(await done).toBe(false)
  expect(downloadText).toHaveBeenCalledTimes(1)
})
