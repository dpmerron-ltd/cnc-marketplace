import { materialProfiles } from '../cam/materialProfiles'
import { sheetMaterial, type SheetMaterial } from '../models/stockMaterial'
import type { Part } from '../models/Part'
import type { Sheet } from '../models/Sheet'
import { sheetCutSide, type SheetCutSide } from '../models/cutSide'

export function stockThickness(setup: SheetMaterial): number | undefined {
  return setup.stockMaterial?.thicknessMm
    ?? materialProfiles.find(profile => profile.id === setup.materialProfile)?.thickness
    ?? (Number(setup.material?.match(/\b(\d+(?:\.\d+)?)\s*mm\b/i)?.[1]) || undefined)
}

export function sheetProgramFilename(sheets: Array<{ index: number; thickness?: number; cutSide?: SheetCutSide }>): string {
  const ordered = [...sheets].sort((a, b) => a.index - b.index)
  const sheetNumbers = ordered.map(sheet => String(sheet.index + 1).padStart(2, '0'))
  const numbers = ordered.length > 1 ? `${sheetNumbers[0]}-${sheetNumbers.at(-1)}` : sheetNumbers[0]
  const thicknesses = new Set(ordered.map(sheet => sheet.thickness ?? 'unknown'))
  const thickness = thicknesses.size === 1 ? [...thicknesses][0] : 'mixed'
  const directions = new Set(ordered.flatMap(sheet => sheet.cutSide === 'mixed' ? ['up', 'down'] : [sheet.cutSide === 'non-pattern' ? 'down' : 'up']))
  const direction = directions.size > 1 ? 'up-down' : [...directions][0]
  return `${ordered.length > 1 ? 'sheets' : 'sheet'}${numbers}-${thickness}-${direction}.nc`
}

export function sheetGCodeFilename(parts: Part[], sheet: Sheet, index?: number): string {
  const indices = index === undefined ? [...new Set(sheet.instances.map(i => i.sheetIndex))] : [index]
  return sheetProgramFilename(indices.map(index => ({ index, thickness: stockThickness(sheetMaterial(sheet, index)), cutSide: sheetCutSide(parts, sheet, index) })))
}
