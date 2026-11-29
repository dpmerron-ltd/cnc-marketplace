import { forAndyFast12 } from '../cam/forAndyFast12'
import { usesAndyFast12 } from '../cam/machineCutting'
import { memoryBoundPart } from './planningMemory'
import { withFastFinishing } from '../cam/withFastFinishing'
import { withoutFinishing } from '../cam/withoutFinishing'
import type { Part } from '../models/Part'
import type { Sheet } from '../models/Sheet'
import { materialProfiles, type MaterialProfileId } from '../cam/materialProfiles'
import { createPartFromGCode } from './importPart'

const cache = new WeakMap<Part, Map<MaterialProfileId, { gcode: string; part: Part }>>()

function selectSavedMaterialParts(parts: Part[], sheet: Pick<Sheet, 'materialProfile' | 'skipFinishingPass' | 'finishingFeedMultiplier' | 'machineProfile'> & { instances: ReadonlyArray<{ partId: string }> }) {
  const errors: string[] = []
  if (sheet.materialProfile === undefined) return { parts, errors }
  const profile = materialProfiles.find(profile => profile.id === sheet.materialProfile)
  if (!profile) return { parts, errors: ['Unknown sheet material thickness. Select a supported thickness.'] }
  const placed = new Set(sheet.instances.map(instance => instance.partId))
  const selected = parts.map(part => {
    if (!placed.has(part.id)) return part
    const variant = part.metadata.materialVariants?.profiles[profile.id]
    if (!variant || variant.errors.length || !variant.gcode) {
      if (placed.has(part.id)) errors.push(`${part.name}: ${profile.label} G-code unavailable. ${variant?.errors.join(' ') || 'Regenerate this component from its DXF before exporting at this thickness.'}`)
      return part
    }
    if (part.gcode === variant.gcode) return part
    let entries = cache.get(part)
    if (!entries) { entries = new Map(); cache.set(part, entries) }
    const cached = entries.get(profile.id)
    if (cached?.gcode === variant.gcode) return cached.part
    const filename = `${part.originalFilename.replace(/(?:-(?:6|12|13|14|15|18)mm(?:-[234]pass)?(?:-[29]mm-holes)?(?:-feed60)?(?:-ramp(?:10|20)-5deg)?(?:-depth12p4)?)?\.[^.]+$/, '')}-${profile.thickness}mm${'efficiencyTest' in profile ? '-TEST-finish100-fastpeck' : ''}${profile.profilePasses === 4 ? `-4pass-2mm-holes-ramp${profile.rampProfile === '20mm-s-5deg' ? 20 : 10}-5deg` : profile.id === '12-2pass-2mm-depth12p4' ? '-2pass-2mm-holes-depth12p4' : profile.profilePasses === 3 ? '-3pass-2mm-holes-feed60-ramp20-5deg' : profile.rampProfile ? `${profile.thickness === 12 && profile.profilePasses === 2 ? '-2pass' : ''}${profile.drillDepthMm !== undefined ? `-${profile.drillDepthMm}mm-holes` : ''}-ramp20-5deg` : profile.drillDepthMm !== undefined ? `-${profile.drillDepthMm}mm-holes` : profile.id === '12-2pass' ? '-2pass' : ''}.nc`
    const generated = createPartFromGCode(filename, variant.gcode, part.dxf, part.itemId)
    const resolved: Part = memoryBoundPart({ ...generated, stockMaterial: part.stockMaterial, defaultStockMaterial: part.defaultStockMaterial, cutSide: part.cutSide, id: part.id, ownerId: part.ownerId, name: part.name, sku: part.sku, dateImported: part.dateImported, metadata: { ...part.metadata, ...generated.metadata, materialVariants: part.metadata.materialVariants } })
    entries.set(profile.id, { gcode: variant.gcode, part: resolved })
    return resolved
  })
  return { parts: selected, errors }
}

export function selectMaterialParts(parts: Part[], sheet: Pick<Sheet, 'materialProfile' | 'skipFinishingPass' | 'finishingFeedMultiplier' | 'machineProfile'> & { instances: ReadonlyArray<{ partId: string }> }) {
  const selected = selectSavedMaterialParts(parts, sheet)
  if (usesAndyFast12(sheet.machineProfile, sheet.materialProfile) && !selected.errors.length) {
    const placed = new Set(sheet.instances.map(i => i.partId))
    return { errors: selected.errors, parts: selected.parts.map(part => {
      if (!placed.has(part.id)) return part
      try { return forAndyFast12(part, sheet.materialProfile!, sheet.skipFinishingPass) }
      catch (error) { selected.errors.push(`${part.name}: ${error instanceof Error ? error.message : 'Andy FAST regeneration failed.'}`); return part }
    }) }
  }
  if ((!sheet.skipFinishingPass && !sheet.finishingFeedMultiplier) || selected.errors.length) return selected
  const placed = new Set(sheet.instances.map(i => i.partId))
  return { errors: selected.errors, parts: selected.parts.map(part => {
    if (!placed.has(part.id)) return part
    try { return sheet.skipFinishingPass ? withoutFinishing(part, sheet.materialProfile) : withFastFinishing(part, sheet.finishingFeedMultiplier!, sheet.materialProfile) }
    catch (error) { selected.errors.push(`${part.name}: ${error instanceof Error ? error.message : 'Cannot apply finishing settings.'}`); return part }
  }) }
}
