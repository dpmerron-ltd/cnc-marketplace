import { sheetProgramFilename, stockThickness } from '../gcode/filenames'
import type { ExportSnapshot, MachineFile } from './exportSnapshot'

/** Select saved Dan bytes; never relabel or regenerate an Andy toolpath. */
export function danDownloadFiles(snapshot: ExportSnapshot): MachineFile[] {
  const variants = snapshot.machineVariants?.filter(variant => variant.key === 'dan')
  if ((variants && variants.length !== 1) || (!variants && snapshot.machineProfile === 'andy')) {
    throw new Error('This export has no saved Dan program. Re-export the sheet for Dan from Cutting Jobs.')
  }
  const files = variants?.[0].files ?? snapshot.files
  if (files.length !== snapshot.files.length || files.some((file, index) => JSON.stringify(file.sheetIndices) !== JSON.stringify(snapshot.files[index].sheetIndices))) {
    throw new Error('Machine profile sheet coverage differs.')
  }
  return files.map((file, position) => {
    const indices = file.sheetIndices ?? (snapshot.mode === 'combined' ? [...new Set(snapshot.map.parts.map(part => part.sheetIndex))] : [position])
    return { ...file, filename: sheetProgramFilename(indices.map(index => {
      const sheet = snapshot.sheets.find(sheet => sheet.index === index)
      return { index, cutSide: sheet?.cutSide, thickness: stockThickness(sheet?.materialSetup ?? { materialProfile: snapshot.materialProfile, material: snapshot.thickness }) }
    })) }
  })
}
