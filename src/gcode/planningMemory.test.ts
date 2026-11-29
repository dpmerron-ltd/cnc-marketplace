import { expect, it } from 'vitest'
import { createPartFromGCode } from './importPart'
import { withPlanningMemory } from './planningMemory'
import { parseGCode } from './parser'
import { getProgramSegments } from './bounds'

it('recreates exact parsed NC and previews after eviction without holding them in every part', () => {
  withPlanningMemory(() => {
    const parts = Array.from({ length: 20 }, (_, i) => createPartFromGCode(`${i}.nc`, `G21 G90\nG00 X0 Y0 Z5\nG01 Z-2 F100\nG01 X${i+20} Y20 F3000\nG00 Z5`))
    for (const part of parts) {
      expect(Object.getOwnPropertyDescriptor(part, 'parsed')?.get).toBeTypeOf('function')
      expect(part.parsed).toEqual(parseGCode(part.gcode))
      expect(part.toolpathPreview).toEqual(getProgramSegments(parseGCode(part.gcode)))
    }
  })
  const editor = createPartFromGCode('editor.nc', 'G21 G90\nG00 Z5')
  expect(Object.getOwnPropertyDescriptor(editor, 'parsed')?.get).toBeUndefined()
})
