import { strToU8, zipSync } from 'fflate'
import { ncHash, type ExportSnapshot } from './exportSnapshot'
import { danDownloadFiles } from './danDownloads'
export async function machineArchive(snapshot: ExportSnapshot): Promise<Uint8Array> {
  const entries: Record<string, Uint8Array> = {}
  for (const file of danDownloadFiles(snapshot)) {
    if (await ncHash(file.gcode) !== file.sha256) throw new Error('Saved file integrity check failed. Do not run this file.')
    if (entries[file.filename]) throw new Error('Duplicate program filename.')
    entries[file.filename] = strToU8(file.gcode)
  }
  return zipSync(entries)
}
export function downloadMachineArchive(bytes: Uint8Array, name: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'application/zip' }))
  const link = document.createElement('a'); link.href = url; link.download = `${name}-Dan.zip`
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
