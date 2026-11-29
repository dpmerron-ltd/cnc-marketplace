import type { Part } from '../models/Part'
import { parseGCode } from './parser'
import { getProgramSegments } from './bounds'

// Daily planning runs in its own worker. Keep only a bounded working set of
// parsed programs there; the original NC and machining metadata remain intact.
let enabled = false
const programs = new Map<string, { parsed: Part['parsed']; preview?: Part['toolpathPreview'] }>()
function program(gcode: string) {
  let value = programs.get(gcode)
  if (!value) value = { parsed: parseGCode(gcode) }
  programs.delete(gcode)
  programs.set(gcode, value)
  while (programs.size > 8) programs.delete(programs.keys().next().value!)
  return value
}
export function planningParsed(gcode: string) {
  return enabled ? program(gcode).parsed : parseGCode(gcode)
}
export function memoryBoundPart<T extends Omit<Part, 'parsed' | 'toolpathPreview'>>(source: T): Part {
  const part = source as unknown as Part
  if (!enabled) return part
  Object.defineProperties(part, {
    parsed: { configurable: true, enumerable: true, get: () => program(part.gcode).parsed },
    toolpathPreview: { configurable: true, enumerable: true, get: () => {
      const value = program(part.gcode)
      return value.preview ??= getProgramSegments(value.parsed)
    } },
  })
  return part
}
export function withPlanningMemory<T>(run: () => T): T {
  if (enabled) return run()
  enabled = true
  try { return run() }
  finally { enabled = false; programs.clear() }
}
