import { expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { danDownloadFiles } from './danDownloads'
import { machineArchive } from './machineArchive'
import { ncHash, type ExportSnapshot } from './exportSnapshot'
import { defaultProgramSettings } from '../gcode/programSettings'
async function fixture() {
  const file = { filename: 'sheet-1.nc', gcode: 'G21\nM30', sheetIndices: [0], estimatedSeconds: 0, sha256: await ncHash('G21\nM30') }
  return { mode: 'sheets', thickness: '18 mm', sheets: [{ index: 0, cutSide: 'non-pattern' }], files: [file], machineVariants: ['andy', 'dan'].map(key => ({ key, label: key, programs: defaultProgramSettings, files: [{ ...file }] })) } as ExportSnapshot
}
it('refuses corrupt saved programs', async () => {
  const snapshot = await fixture(); snapshot.machineVariants![1].files[0].gcode = 'changed'
  await expect(machineArchive(snapshot)).rejects.toThrow('integrity')
})
it('rejects missing sheet coverage and derives safe paths from saved sheet metadata', async () => {
  const snapshot = await fixture(); snapshot.machineVariants![1].files[0].sheetIndices = [1]
  await expect(machineArchive(snapshot)).rejects.toThrow('coverage')
  snapshot.machineVariants![1].files[0].sheetIndices = [0]
  snapshot.machineVariants![1].files[0].filename = '../outside.nc'
  expect(Object.keys(unzipSync(await machineArchive(snapshot)))).toEqual(['sheet01-18-down.nc'])
})

it('selects only the exact saved Dan bytes from an old paired export, without changing the record', async () => {
  const snapshot = await fixture()
  snapshot.machineProfile = 'andy'
  snapshot.files[0].gcode = 'Andy program'
  const original = structuredClone(snapshot)
  const files = danDownloadFiles(snapshot)
  expect(files).toHaveLength(1)
  expect(files[0]).toMatchObject({ filename: 'sheet01-18-down.nc', gcode: 'G21\nM30' })
  expect(files[0].sha256).toBe(await ncHash(files[0].gcode))
  const entries = unzipSync(await machineArchive(snapshot))
  expect(Object.keys(entries)).toEqual(['sheet01-18-down.nc'])
  expect(strFromU8(entries['sheet01-18-down.nc'])).toBe('G21\nM30')
  expect(snapshot).toEqual(original)
})
it('supports Dan-only snapshots and refuses Andy-only programs', async () => {
  const snapshot = await fixture()
  delete snapshot.machineVariants
  snapshot.machineProfile = 'dan'
  expect(Object.keys(unzipSync(await machineArchive(snapshot)))).toEqual(['sheet01-18-down.nc'])
  snapshot.machineProfile = 'andy'
  await expect(machineArchive(snapshot)).rejects.toThrow('no saved Dan program')
})
