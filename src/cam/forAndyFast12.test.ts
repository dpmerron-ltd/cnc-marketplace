import { expect, it } from 'vitest'
import fixture from './fixtures/legacy-breakthrough.json'
import originalFixture from './fixtures/legacy-breakthrough-original-finishing.json'
import { createPartFromGCode } from '../gcode/importPart'
import { selectMaterialParts } from '../gcode/materialSelection'
import { simulateGCode } from '../gcode/simulator'
import { exportCombinedGCode, exportPhysicalSheetGCodes } from '../gcode/exporter'
import { defaultProgramSettings } from '../gcode/programSettings'
import { materialProfiles, type MaterialProfileId } from './materialProfiles'
import { generateCam } from './generate'
import { readDxf } from './dxf'
import { autoNest } from '../nesting/nestingEngine'
import type { Part } from '../models/Part'
import type { Sheet } from '../models/Sheet'

const first = '12-2pass-2mm-depth12p4'
const second = '12-2pass-2mm-ramp20-5deg'
function source(id: MaterialProfileId = first, data = fixture) {
  const profile = materialProfiles.find(p => p.id === id)!
  const code = id === first ? data.gcode : generateCam(readDxf(data.dxf, 'mm'), { thickness: profile.thickness, profilePasses: profile.profilePasses, drillDepthMm: profile.drillDepthMm, rampProfile: profile.rampProfile, units: 'mm', operations: {} }).gcode
  const part = createPartFromGCode('shelf.nc', code, data.dxf)
  part.metadata.materialVariants = { version: 1, primaryProfile: id, profiles: { [id]: { gcode: code, errors: [], warnings: [] } } } as never
  return part
}
function sheet(part: Part, id: MaterialProfileId = first): Sheet {
  return { name: 'Andy FAST', materialProfile: id, width: 1220, height: 1220, spacing: 30, borderSpacing: 22,
    screwMarkingEnabled: false, gcodeSettings: { ...defaultProgramSettings, safeZ: 20 },
    instances: [{ id: 'i', partId: part.id, sheetIndex: 0, x: 22, y: 22, rotation: 0, locked: false }], machineProfile: 'andy' }
}
function check(code: string) {
  const simulation = simulateGCode(code)
  expect(simulation.errors).toEqual([])
  expect(simulation.deepestCutMm).toBe(12.6)
  for (const depth of [3.15, 6.3, 9.45, 12.6]) expect(code).toContain(`(Pass depth ${depth} mm)`)
  const cuts = simulation.moves.filter(m => m.type !== 'rapid' && m.end.z < 0 && Math.hypot(m.end.x-m.start.x, m.end.y-m.start.y) > 0.001)
  expect(cuts.length).toBeGreaterThan(0)
  for (const move of cuts) {
    if (Math.abs(move.start.z-move.end.z) < 1e-6) expect(move.feedMmPerMinute).toBe(1500)
    else expect(move.feedMmPerMinute).toBe(1200)
  }
}
it.each([first, second] as const)('regenerates %s for Andy and leaves Dan and saved NC untouched', id => {
  const part = source(id), original = part.gcode, setup = sheet(part, id)
  const andy = selectMaterialParts([part], setup)
  expect(andy.errors).toEqual([])
  check(andy.parts[0].gcode)
  expect(andy.parts[0].gcode).toContain('/ cutter 6 mm')
  expect(andy.parts[0].gcode).toContain('G01 Z-2 F600')
  expect(andy.parts[0].gcode).toContain('(Finishing pass:')
  expect(andy.parts[0].gcode).toContain('(Tab 4)')
  expect(andy.parts[0].originalBounds).toEqual(part.originalBounds)
  const dan = selectMaterialParts([part], { ...setup, machineProfile: 'dan' })
  expect(dan.errors).toEqual([])
  expect(dan.parts[0].gcode).toBe(original)
  expect(part.gcode).toBe(original)
  expect(part.metadata.materialVariants?.profiles[id]?.gcode).toBe(original)
})
it('supports original finishing feeds and skip-finishing, without applying speed multipliers', () => {
  const part = source(first, originalFixture)
  const selected = selectMaterialParts([part], { ...sheet(part), skipFinishingPass: true, finishingFeedMultiplier: 2 })
  expect(selected.errors).toEqual([])
  check(selected.parts[0].gcode)
  expect(selected.parts[0].gcode).not.toContain('(Finishing pass:')
  expect(selected.parts[0].gcode).toContain('(Roughing: leave 0 mm on walls)')
})
it.each(['missing-dxf', 'edited-feed', 'wrong-cutter'] as const)('blocks unreproducible source: %s', change => {
  const part = source()
  if (change === 'missing-dxf') part.dxf = undefined
  else {
    const variant = part.metadata.materialVariants!.profiles[first]!
    variant.gcode = change === 'edited-feed' ? variant.gcode.replaceAll('F3000','F2700') : variant.gcode.replace('cutter 6 mm','cutter 8 mm')
    part.gcode = variant.gcode
  }
  const exported = exportPhysicalSheetGCodes([part], sheet(part))
  expect(exported[0].errors.length).toBeGreaterThan(0)
  expect(exported[0].gcode).toBe('')
})
it('preserves non-FAST profiles for Andy', () => {
  const part = source('12-4pass-2mm-ramp20-5deg')
  const selected = selectMaterialParts([part], sheet(part, '12-4pass-2mm-ramp20-5deg'))
  expect(selected.errors).toEqual([])
  expect(selected.parts[0].gcode).toBe(part.gcode)
})
it.each([false,true])('exports correct combined and separate files with V2=%s', shared => {
  const parts = [source(),source()]
  const setup = { ...sheet(parts[0]), nestingMethod: shared ? 'v2' as const : 'v1' as const }
  setup.instances.push({ ...setup.instances[0], id: 'other', partId: parts[1].id, x: 500 })
  if (shared) setup.instances = autoNest(parts, setup)
  const combined = exportCombinedGCode(parts, setup)
  expect(combined.errors).toEqual([])
  if (shared) expect(combined.gcode).toContain('V2 shared-edge nesting:')
  check(combined.gcode)
  expect(combined.gcode).toContain('Andy FAST 12 mm: 4 x 3.15 mm to 12.6 mm')
  const separate = exportPhysicalSheetGCodes(parts, setup)
  expect(separate[0].errors).toEqual([])
  check(separate[0].gcode)
})
