import { readDxf } from './dxf'
import { generateCam } from './generate'
import { materialProfiles, type MaterialProfileId } from './materialProfiles'
import { recordedOperations } from './sourceOperations'
import { machiningSignature, noFinishingMarker, withoutFinishing } from './withoutFinishing'
import { camPreset, type CamSettings } from './types'
import { createPartFromGCode } from '../gcode/importPart'
import { memoryBoundPart } from '../gcode/planningMemory'
import type { Part } from '../models/Part'

const cache = new WeakMap<Part, Map<string, Part>>()
/** Reproduce the saved source before changing depth/passes. Never edit compensated NC words. */
export function forAndyFast12(part: Part, id: MaterialProfileId, skipFinishingPass = false): Part {
  const key = `${id}:${skipFinishingPass}`
  const cached = cache.get(part)?.get(key)
  if (cached) return cached
  const cutter = Number(part.gcode.match(/\(Material[^\n]*\/ cutter ([\d.]+) mm/i)?.[1])
  if (cutter !== camPreset.diameter) throw new Error(`Andy FAST requires saved machining for the ${camPreset.diameter} mm cutter. Regenerate from DXF.`)
  const profile = materialProfiles.find(p => p.id === id)
  if (!profile || !part.dxf) throw new Error('Andy FAST requires the source DXF and a saved cutting preset.')
  const drawing = readDxf(part.dxf, 'mm')
  const operations = recordedOperations(part.gcode, drawing)
  if (drawing.errors.length || !operations) throw new Error('Cannot recover the saved machining for Andy FAST. Regenerate from DXF.')
  const settings: CamSettings = { thickness: profile.thickness, profilePasses: profile.profilePasses, drillDepthMm: profile.drillDepthMm, rampProfile: profile.rampProfile, units: 'mm', operations }
  if (part.gcode.includes(noFinishingMarker)) {
    const original = generateCam(drawing, { ...settings, skipFinishingPass: true })
    if (original.errors.length || machiningSignature(original.gcode) !== machiningSignature(part.gcode)) throw new Error('Saved machining could not be reproduced for Andy FAST. Regenerate this component.')
  } else {
    // This verifies every machining word, including known legacy ramp/finish presets.
    withoutFinishing(part, id)
  }
  const next = generateCam(drawing, { ...settings, machineProfile: 'andy', skipFinishingPass })
  if (next.errors.length) throw new Error(next.errors.join(' '))
  const generated = createPartFromGCode(part.originalFilename, next.gcode, part.dxf, part.itemId)
  const result = memoryBoundPart({ ...part, ...generated, id: part.id, name: part.name, sku: part.sku, ownerId: part.ownerId, dateImported: part.dateImported,
    metadata: { ...part.metadata, ...generated.metadata, warnings: [...generated.metadata.warnings, ...next.warnings] } })
  let entries = cache.get(part)
  if (!entries) { entries = new Map(); cache.set(part, entries) }
  entries.set(key, result)
  return result
}
