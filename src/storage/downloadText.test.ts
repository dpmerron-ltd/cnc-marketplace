import { afterEach, expect, it, vi } from 'vitest'
import { downloadText } from './projectStorage'
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
it('keeps the download URL alive while the browser starts saving the file, then releases it', () => {
  vi.useFakeTimers()
  const create = vi.fn(() => 'blob:download'), revoke = vi.fn()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: create, revokeObjectURL: revoke }))
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function(this: HTMLAnchorElement) {
    expect(this.download).toBe('Andy-sheet-1.nc')
    expect(this.href).toBe('blob:download')
    expect(document.body.contains(this)).toBe(true)
  })
  downloadText('Andy-sheet-1.nc', 'G21\nM30', 'application/x-gcode')
  expect(click).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1000)
  expect(revoke).not.toHaveBeenCalled()
  vi.advanceTimersByTime(59000)
  expect(revoke).toHaveBeenCalledWith('blob:download')
})
