import { memoryBoundPart } from '../gcode/planningMemory'
import type { Part } from '../models/Part'
import { matchOrderItems } from '../orders/addOrderToSheet'
import { parseGCode } from '../gcode/parser'
import { getProgramSegments } from '../gcode/bounds'
import type { DailyPlanInput } from './dailyPlan'

export type PlanningPart = Omit<Part, 'parsed' | 'toolpathPreview'>
export type DailyPlanPayload = Omit<DailyPlanInput, 'parts'> & { parts: PlanningPart[] }

/** Do not structured-clone millions of parsed words and preview points into a
 * second JS heap. Preserve source programs and geometry metadata exactly. */
export function packDailyPlan(input: DailyPlanInput | DailyPlanPayload): DailyPlanPayload {
  const itemIds = new Set(input.orders.flatMap(order => Object.values(matchOrderItems(order, input.items, input.owner))).filter(Boolean))
  const partIds = new Set([...input.baseSheet.instances, ...input.workspace.jobs.flatMap(job => [...job.sheet.instances, ...(job.sheet.pendingParts ?? [])])].map(instance => instance.partId))
  return {
    ...input,
    items: input.items.map(({ image: _image, packing: _packing, ...item }) => ({ ...item, description: '' })),
    parts: input.parts.filter(part => partIds.has(part.id) || (part.itemId && itemIds.has(part.itemId))).map(source => { const { parsed: _parsed, toolpathPreview: _preview, ...part } = source as Part; return part }),
  }
}

export function unpackDailyPlan(payload: DailyPlanPayload): DailyPlanInput {
  return { ...payload, parts: payload.parts.map(source => {
    let parsed: Part['parsed'] | undefined
    let preview: Part['toolpathPreview'] | undefined
    const part = { ...source } as Part
    Object.defineProperties(part, {
      parsed: { configurable: true, enumerable: true, get: () => parsed ??= parseGCode(source.gcode) },
      toolpathPreview: { configurable: true, enumerable: true, get: () => preview ??= getProgramSegments(part.parsed) },
    })
    return memoryBoundPart(part)
  }) }
}
