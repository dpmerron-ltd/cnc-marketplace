import { expect, it } from 'vitest'
import { sheetGCodeFilename } from './filenames'
import { defaultProgramSettings } from './programSettings'
import type { Sheet } from '../models/Sheet'
import { testParts } from '../test/jobFixtures'

function sheet(): Sheet {
  return { name: 'job-r2', width: 1220, height: 1220, spacing: 10, borderSpacing: 10,
    stockMaterial: { thicknessMm: 18, type: 'Plywood', finish: 'Black Hex' },
    gcodeSettings: { ...defaultProgramSettings, safeZ: 20 },
    instances: [{ id: 'copy', partId: testParts[0].id, sheetIndex: 0, x: 20, y: 20, rotation: 0, locked: false }],
  }
}
it.each([['pattern', 'up'], ['non-pattern', 'down'], ['either', 'up']] as const)('names %s sheets with the stock thickness and %s direction', (cutSide, direction) => {
  expect(sheetGCodeFilename([{ ...testParts[0], cutSide }], sheet(), 0)).toBe(`sheet01-18-${direction}.nc`)
})
it('uses actual per-sheet stock ahead of the cutting preset and retains sparse sheet numbers', () => {
  const setup = sheet()
  setup.instances[0].sheetIndex = 9
  setup.instances[0].materialSetup = { stockMaterial: { thicknessMm: 12.2, type: 'Plywood', finish: 'Black Hex' }, materialProfile: '13-4pass-2mm-ramp10-5deg' }
  expect(sheetGCodeFilename(testParts, setup, 9)).toBe('sheet10-12.2-up.nc')
  setup.instances[0].sheetIndex = 99
  expect(sheetGCodeFilename(testParts, setup, 99)).toBe('sheet100-12.2-up.nc')
})
it('defaults ignored pattern restrictions to up and falls back to known material thickness', () => {
  const setup = sheet()
  setup.ignorePatternSides = true
  delete setup.stockMaterial
  setup.materialProfile = '12-2pass-2mm-depth12p4'
  expect(sheetGCodeFilename([{ ...testParts[0], cutSide: 'non-pattern' }], setup, 0)).toBe('sheet01-12-up.nc')
  delete setup.materialProfile
  setup.material = '15 mm plywood'
  expect(sheetGCodeFilename(testParts, setup, 0)).toBe('sheet01-15-up.nc')
  delete setup.material
  expect(sheetGCodeFilename(testParts, setup, 0)).toBe('sheet01-unknown-up.nc')
})
it('identifies combined programs containing several thicknesses and pattern directions', () => {
  const setup = sheet()
  setup.instances.push({ ...setup.instances[0], id: 'second', partId: testParts[1].id, sheetIndex: 2, materialSetup: { materialProfile: '12' } })
  const parts = testParts.map((part, index) => ({ ...part, cutSide: index ? 'non-pattern' as const : 'pattern' as const }))
  expect(sheetGCodeFilename(parts, setup)).toBe('sheets01-03-mixed-up-down.nc')
})
