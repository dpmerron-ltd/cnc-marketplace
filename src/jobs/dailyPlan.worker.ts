import { withPlanningMemory } from '../gcode/planningMemory'
import { unpackDailyPlan } from './dailyPlanTransport'
import { buildDailyPlan } from './dailyPlan'
self.onmessage = (event) => {
  try {
    self.postMessage({ workspace: withPlanningMemory(() => buildDailyPlan(unpackDailyPlan(event.data), (progress) => self.postMessage({ progress }))) })
  } catch (error) {
    self.postMessage({ error: (error as Error).message })
  }
}
