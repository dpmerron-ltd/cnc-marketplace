import { supabase } from './supabaseClient'
import { normalizePrograms, validatePrograms, type ProgramSettings } from '../gcode/programSettings'
export interface ExportProfile { key: 'dan'; label: string; isCurrent: boolean; programs: ProgramSettings }
export async function loadExportProfiles(ownerId: string): Promise<ExportProfile[]> {
  if (!supabase) throw new Error('Cloud connection is not configured.')
  const user = await supabase.auth.getUser()
  if (user.error || user.data.user?.id !== ownerId) throw new Error('The signed-in account changed.')
  const { data, error } = await supabase.rpc('load_cnc_export_profiles')
  if (error) throw new Error(error.message)
  if (!Array.isArray(data)) throw new Error('Machine profiles could not be loaded.')
  const rows = data.filter(row => row.machine_key === 'dan')
  if (rows.length !== 1) throw new Error('Dan machine programs must be configured before exporting sheets.')
  return rows.map(row => {
    const programs = normalizePrograms({ startGcode: row.start_gcode, spindleStartGcode: row.spindle_start_gcode, endGcode: row.end_gcode })
    const errors = validatePrograms(programs)
    if (errors.length) throw new Error(`Dan: ${errors.join(' ')}`)
    return { key: 'dan', label: 'Dan', isCurrent: true, programs }
  })
}
