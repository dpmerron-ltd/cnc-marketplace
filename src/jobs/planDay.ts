import { packDailyPlan, type DailyPlanPayload } from './dailyPlanTransport'
import type { ReportPlanningProgress } from './planningProgress'
import type { DailyPlanInput } from './dailyPlan'
import type { SheetWorkspace } from './production'
export function planDay(
  input: DailyPlanInput | DailyPlanPayload,
  signal: AbortSignal,
  onProgress?: ReportPlanningProgress
): Promise<SheetWorkspace> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./dailyPlan.worker.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      clearTimeout(timer)
      clearTimeout(deadline)
      signal.removeEventListener('abort', cancel)
      worker.terminate()
    }
    const cancel = () => {
      finish()
      reject(new Error('Planning cancelled.'))
    }
    let lastProgress = 'Preparing layouts'
    const stalled = () => {
      finish()
      reject(new Error(`Planning made no progress for three minutes at: ${lastProgress}. No changes were saved.`))
    }
    let timer = setTimeout(stalled, 180000)
    // A progressing large batch may take longer than three minutes overall.
    // Keep an absolute ceiling as well as the inactivity watchdog.
    const deadline = setTimeout(() => {
      finish()
      reject(new Error(`Planning exceeded 30 minutes at: ${lastProgress}. No changes were saved.`))
    }, 30 * 60 * 1000)
    signal.addEventListener('abort', cancel, { once: true })
    worker.onmessage = (event) => {
      if (event.data.progress) {
        const progress = event.data.progress
        if (typeof progress.message === 'string' && progress.message !== lastProgress) {
          lastProgress = progress.message
          clearTimeout(timer)
          timer = setTimeout(stalled, 180000)
        }
        onProgress?.(progress)
        return
      }
      finish()
      if (event.data.error) reject(new Error(event.data.error))
      else if (event.data.workspace) resolve(event.data.workspace)
      else reject(new Error('Planning returned no result. No changes were saved.'))
    }
    worker.onerror = (event) => {
      finish()
      reject(new Error(`Planning worker stopped at: ${lastProgress}.${event.message ? ` ${event.message}` : ''} No changes were saved.`))
    }
    worker.onmessageerror = () => {
      finish()
      reject(new Error(`Planning returned unreadable data at: ${lastProgress}. No changes were saved.`))
    }
    try { worker.postMessage(packDailyPlan(input)) }
    catch (error) { finish(); reject(error) }
  })
}
