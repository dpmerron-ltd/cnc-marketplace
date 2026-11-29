import { andyFast12Description, usesAndyFast12 } from '../cam/machineCutting'
import type { ProgramSettings } from '../gcode/programSettings'
import { physicalSheet, sheetMaterial, stockLabel, stockErrors, type SheetMaterial } from '../models/stockMaterial'
import { buildPartLabels, type PartLabel } from '../labels/partLabels'
import type { MarketplaceItem } from '../models/Item'
import type { Part } from '../models/Part'
import type { Sheet } from '../models/Sheet'
import type { Point } from '../models/geometry'
import { buildTabMap, type TabMap } from '../printing/tabMap'
import { selectMaterialParts } from '../gcode/materialSelection'
import { effectiveSafeZ } from '../gcode/safeZ'
import { preparationBounds } from '../gcode/preparationBounds'
import { planScrewPositions } from '../gcode/screwPositions'
import { materialProfiles } from '../cam/materialProfiles'
import { cutSideErrors, sheetCutSide, type SheetCutSide } from '../models/cutSide'

export type MachineStatus = 'waiting' | 'cutting' | 'completed' | 'cancelled'
export const machineStatusNames: Record<MachineStatus, string> = { waiting: 'Waiting to cut', cutting: 'Cutting', completed: 'Completed', cancelled: 'Cancelled' }
export interface MachineFile { sheetIndices?: number[]; filename: string; gcode: string; sha256: string; estimatedSeconds: number }
export interface MachineVariant { key: 'andy' | 'dan'; label: string; programs: ProgramSettings; files: MachineFile[] }
export interface ExportSnapshot {
  machineProfile?: Sheet['machineProfile']
  machineVariants?: MachineVariant[]
  skipFinishingPass?: boolean
  version: 1
  jobId?: string
  labels?: PartLabel[]
  materialProfile?: Sheet['materialProfile']
  mode: 'combined' | 'sheets'
  map: TabMap
  material: string
  thickness: string
  safeZ: number
  deepestCutMm?: number
  warnings: string[]
  programs: Sheet['gcodeSettings']
  files: MachineFile[]
  sheets: Array<{ materialSetup?: SheetMaterial; index: number; cutSide?: SheetCutSide; maxX: number; maxY: number; screws: Point[] }>
}
export interface MachineRunSummary {
  id: string; owner_id: string; name: string; order_number: string
  material: string; thickness: string; sheet_count: number; part_count: number
  status: MachineStatus; created_at: string
}
export interface MachineRun extends MachineRunSummary { snapshot: ExportSnapshot }

export async function ncHash(gcode: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(gcode))
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function buildExportSnapshot(input: {
  machineVariants?: Array<Omit<MachineVariant, 'files'> & { files: Array<{ sheetIndices?: number[]; filename: string; gcode: string; simulation: { estimatedSeconds: number } }> }>
  jobId?: string
  items?: MarketplaceItem[]
  mode: ExportSnapshot['mode']; parts: Part[]; sheet: Sheet
  files: Array<{ sheetIndices?: number[]; filename: string; gcode: string; simulation: { estimatedSeconds: number } }>
  summary: { deepestCutMm?: number; exportWarnings: string[] }
}): Promise<ExportSnapshot> {
  // Detach before the first await: later editor changes must never alter a saved export.
  const variants = structuredClone(input.machineVariants)
  const sheet = structuredClone(input.sheet)
  const sideErrors = [...cutSideErrors(input.parts, sheet), ...stockErrors(input.parts, sheet)]
  if (sideErrors.length) throw new Error(sideErrors.join(' '))
  const map = buildTabMap(input.parts, sheet)
  const safeZ = effectiveSafeZ(sheet)
  const preparedSheet = { ...sheet, gcodeSettings: { ...sheet.gcodeSettings, safeZ } }
  const sheets = Array.from({ length: map.sheetCount }, (_, index) => {
    const selected = selectMaterialParts(input.parts, physicalSheet(sheet, index))
    if (selected.errors.length) throw new Error(selected.errors.join(' '))
    const bounds = sheet.instances.filter(instance => instance.sheetIndex === index).map(instance => {
      const part = selected.parts.find(part => part.id === instance.partId)!
      const result = preparationBounds(part, instance, safeZ)
      if (result.errors.length) throw new Error(result.errors.join(' '))
      return result.bounds
    })
    const screws = planScrewPositions(selected.parts, preparedSheet, index)
    if (screws.errors.length) throw new Error(screws.errors.join(' '))
    return { index, materialSetup: sheetMaterial(sheet, index), cutSide: sheetCutSide(selected.parts, sheet, index), maxX: Math.max(0, ...bounds.map(bound => bound.maxX)), maxY: Math.max(0, ...bounds.map(bound => bound.maxY)), screws: screws.points }
  })
  if (input.files.length !== (input.mode === 'combined' ? 1 : new Set(sheet.instances.map(i => i.sheetIndex)).size)) throw new Error('Export file count does not match the sheet layout.')
  const files: MachineFile[] = []
  for (const file of input.files) files.push({ sheetIndices: file.sheetIndices, filename: file.filename, gcode: file.gcode, sha256: await ncHash(file.gcode), estimatedSeconds: file.simulation.estimatedSeconds })
  const machineVariants: MachineVariant[] | undefined = variants ? [] : undefined
  for (const variant of variants ?? []) {
    if (variant.files.length !== files.length || variant.files.some((file, index) => JSON.stringify(file.sheetIndices) !== JSON.stringify(files[index].sheetIndices))) throw new Error('Machine profile sheet coverage differs.')
    const variantFiles: MachineFile[] = []
    for (const file of variant.files) variantFiles.push({ sheetIndices: file.sheetIndices, filename: file.filename, gcode: file.gcode, sha256: await ncHash(file.gcode), estimatedSeconds: file.simulation.estimatedSeconds })
    machineVariants!.push({ ...variant, files: variantFiles })
  }
  return {
    ...(machineVariants ? { machineVariants } : {}),
    version: 1, machineProfile: sheet.machineProfile, skipFinishingPass: sheet.skipFinishingPass, jobId: input.jobId, labels: buildPartLabels(input.parts, input.items ?? [], sheet), materialProfile: sheet.materialProfile, mode: input.mode, map, sheets, files, safeZ,
    material: [...new Set(sheets.filter(s => sheet.instances.some(i => i.sheetIndex === s.index)).map(s => s.materialSetup?.stockMaterial ? stockLabel(s.materialSetup.stockMaterial) : s.materialSetup?.material?.trim() || 'Not specified'))].join('; '),
    thickness: [...new Set(sheets.filter(s => sheet.instances.some(i => i.sheetIndex === s.index)).map(s => usesAndyFast12(sheet.machineProfile, s.materialSetup?.materialProfile) ? andyFast12Description : materialProfiles.find(profile => profile.id === s.materialSetup?.materialProfile)?.label ?? 'Original NC - verify stock thickness'))].join('; '),
    deepestCutMm: input.summary.deepestCutMm, warnings: [...input.summary.exportWarnings], programs: sheet.gcodeSettings,
  }
}
