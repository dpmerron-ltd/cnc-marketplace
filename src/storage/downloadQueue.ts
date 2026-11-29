import { downloadText } from './projectStorage'

/** Give the browser time to start each file instead of replacing a same-tick download. */
export async function downloadFilesSequentially(
  files: Array<{ filename: string; gcode: string }>,
  isCurrent: () => boolean = () => true,
  onFile?: (filename: string) => void,
): Promise<boolean> {
  for (let index = 0; index < files.length; index++) {
    if (index) await new Promise<void>(resolve => window.setTimeout(resolve, 1000))
    if (!isCurrent()) return false
    onFile?.(files[index].filename)
    downloadText(files[index].filename, files[index].gcode, 'application/x-gcode')
  }
  return true
}
