import legacyFast from './cam/fixtures/legacy-breakthrough.json'
import { createPartFromGCode } from './gcode/importPart'
import { simulateGCode } from './gcode/simulator'
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { unzipSync, strFromU8 } from 'fflate'
import { testItem, testParts } from './test/jobFixtures'
import { defaultProgramSettings } from './gcode/programSettings'

const mock = vi.hoisted(() => ({ profiles: vi.fn(), archive: vi.fn(), saveRun: vi.fn(), download: vi.fn(), load: vi.fn(), loadRun: vi.fn(), recuts: vi.fn(), completeRecuts: vi.fn() }))
vi.mock('./storage/exportProfilesStore', () => ({ loadExportProfiles: (...args: unknown[]) => mock.profiles(...args) }))
vi.mock('./machine/machineArchive', async original => ({ ...await original<typeof import('./machine/machineArchive')>(), downloadMachineArchive: (...args: unknown[]) => mock.archive(...args) }))
vi.mock('./storage/exportNamesStore', () => ({ reserveExportName: vi.fn(async () => '2026-10-29-001') }))
vi.mock('./storage/machineRecutsStore', () => ({ listMachineRecuts: (...args: unknown[]) => mock.recuts(...args), listRunRecuts: async () => [], queueMachineRecut: vi.fn(), changeMachineRecutStatus: vi.fn(), completeSheetRecuts: (...args: unknown[]) => mock.completeRecuts(...args) }))
vi.mock('./storage/useBoxStock', () => ({ useBoxStock: () => ({ boxes: [], loading: false, reload: vi.fn() }) }))
vi.mock('./storage/machineRunsStore', () => ({ saveMachineRun: (...args: unknown[]) => mock.saveRun(...args), loadMachineRun: (...args: unknown[]) => mock.loadRun(...args) }))
vi.mock('./storage/supabaseClient', () => ({ supabaseUrl: 'https://test.supabase.co', supabase: { auth: {
  getSession: async () => ({ data: { session: { user: { id: 'alice', email: 'alice@example.com' } } } }),
  onAuthStateChange: (callback: (event: string, session: unknown) => void) => { queueMicrotask(() => callback('INITIAL_SESSION', { user: { id: 'alice', email: 'alice@example.com' } })); return { data: { subscription: { unsubscribe() {} } } } },
  mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2' } }), listFactors: async () => ({ data: { totp: [] } }) },
} } }))
vi.mock('./storage/supabaseProjectStore', () => ({ canUseSupabase: () => true, loadRemoteProject: (...args: unknown[]) => mock.load(...args), loadRemoteItemComponents: vi.fn(async () => []), saveRemoteProject: vi.fn(async () => ({ ok: true })), saveRemoteSheetHistory: vi.fn(async () => ({ ok: true })), deleteRemoteComponent: vi.fn(), deleteRemoteItem: vi.fn(), deleteRemoteSheetHistory: vi.fn(), saveRemoteComponent: vi.fn() }))
vi.mock('./storage/programSettingsStore', () => ({ loadProgramSettings: async () => defaultProgramSettings, saveProgramSettings: vi.fn() }))
vi.mock('./storage/projectStorage', async original => ({ ...await original<typeof import('./storage/projectStorage')>(), downloadText: (...args: unknown[]) => mock.download(...args) }))

describe('export saves a machine snapshot before downloading', () => {
  beforeEach(() => {
    configure({ asyncUtilTimeout: 5000 })
    mock.profiles.mockReset().mockResolvedValue([]); mock.archive.mockReset()
    localStorage.clear(); window.history.replaceState({}, '', '/')
    mock.recuts.mockReset().mockResolvedValue([]); mock.completeRecuts.mockReset().mockResolvedValue(undefined)
    mock.saveRun.mockReset().mockResolvedValue(undefined); mock.download.mockReset()
    mock.load.mockResolvedValue({ items: [{ ...testItem, ownerId: 'alice' }], parts: testParts.map(part => ({ ...part, ownerId: 'alice' })), sheetHistory: [], gcodePresets: [], sheet: {
      name: 'Machine snapshot', width: 1220, height: 1220, spacing: 30, borderSpacing: 10, screwMarkingEnabled: false, safeZOverrideMm: 20,
      gcodeSettings: { ...defaultProgramSettings, safeZ: 20 }, instances: [{ id: 'copy', partId: testParts[0].id, sheetIndex: 0, x: 10, y: 10, rotation: 0, locked: false }],
    } })
  })
  afterEach(() => { cleanup(); configure({ asyncUtilTimeout: 1000 }) })
  it.each([{ current: 'andy', mode: 'sheets' }, { current: 'dan', mode: 'sheets' }, { current: 'andy', mode: 'combined' }] as const)('exports FAST programs with $current as current machine in $mode mode', async ({ current, mode }) => {
    const remote = await mock.load()
    const part = { ...remote.parts[0], ...createPartFromGCode('fast.nc', legacyFast.gcode, legacyFast.dxf, testItem.id), id: testParts[0].id, ownerId: 'alice' }
    part.metadata.materialVariants = { version: 1, primaryProfile: '12-2pass-2mm-depth12p4', profiles: {
      '12-2pass-2mm-depth12p4': { gcode: legacyFast.gcode, errors: [], warnings: [] },
    } } as never
    remote.parts = [part]
    remote.sheet.materialProfile = '12-2pass-2mm-depth12p4'
    mock.load.mockResolvedValue(remote)
    mock.profiles.mockResolvedValue([
      { key: 'andy', label: 'Andy', isCurrent: current === 'andy', programs: { ...defaultProgramSettings, spindleStartGcode: '' } },
      { key: 'dan', label: 'Dan', isCurrent: current === 'dan', programs: defaultProgramSettings },
    ])
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    if (mode === 'combined') {
      fireEvent.click(await screen.findByRole('button', { name: 'Preview' }))
      expect(await screen.findByRole('heading', { name: 'Combined G-code Preview' })).toBeInTheDocument()
    }
    fireEvent.click(await screen.findByRole('button', { name: mode === 'sheets' ? 'Export Sheets' : 'Export Combined' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mode === 'sheets' ? mock.archive : mock.download).toHaveBeenCalledTimes(1))
    const snapshot = mock.saveRun.mock.calls[0][2]
    if (mode === 'combined') {
      expect(snapshot.machineProfile).toBe('andy')
      expect(snapshot.deepestCutMm).toBe(12.6)
      expect(snapshot.files[0].gcode).toContain('(Pass depth 3.15 mm)')
      expect(simulateGCode(snapshot.files[0].gcode).deepestCutMm).toBe(12.6)
      expect(snapshot.machineVariants).toBeUndefined()
      return
    }
    const andy = snapshot.machineVariants.find((v: { key: string }) => v.key === 'andy').files[0].gcode
    const dan = snapshot.machineVariants.find((v: { key: string }) => v.key === 'dan').files[0].gcode
    expect(simulateGCode(andy).deepestCutMm).toBe(12.6)
    expect(andy).toContain('(Pass depth 3.15 mm)')
    expect(andy).toContain('F1500')
    expect(andy).not.toContain('M03')
    expect(simulateGCode(dan).deepestCutMm).toBe(12.4)
    expect(dan).not.toContain('Pass depth 3.15')
    expect(snapshot.machineProfile).toBe(current)
    expect(snapshot.deepestCutMm).toBe(current === 'andy' ? 12.6 : 12.4)
    expect(snapshot.files[0].gcode).toBe(current === 'andy' ? andy : dan)
  })
  it('saves both independent profiles once and downloads both folders only after a successful retry', async () => {
    const remote = await mock.load()
    remote.sheet.instances.push({ ...remote.sheet.instances[0], id: 'second', sheetIndex: 1 })
    mock.load.mockResolvedValue(remote)
    mock.profiles.mockResolvedValue([
      { key: 'andy', label: 'Andy', isCurrent: false, programs: { ...defaultProgramSettings, spindleStartGcode: 'S16000 M03' } },
      { key: 'dan', label: 'Dan', isCurrent: true, programs: defaultProgramSettings },
    ])
    mock.saveRun.mockRejectedValueOnce(new Error('Offline'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    expect(mock.profiles).not.toHaveBeenCalled()
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(mock.archive).not.toHaveBeenCalled()
    const first = mock.saveRun.mock.calls[0]
    expect(first[2].files).toHaveLength(2)
    expect(first[2].machineVariants).toHaveLength(2)
    expect(first[2].map.sheetCount).toBe(2)
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mock.archive).toHaveBeenCalledTimes(1))
    expect(mock.profiles).toHaveBeenCalledTimes(1)
    expect(mock.saveRun.mock.calls[1]).toEqual(first)
    expect(mock.download).not.toHaveBeenCalled()
    const entries = unzipSync(mock.archive.mock.calls[0][0])
    expect(Object.keys(entries).filter(path => path.startsWith('Andy/'))).toHaveLength(2)
    expect(Object.keys(entries).filter(path => path.startsWith('Dan/'))).toHaveLength(2)
    for (const [path, data] of Object.entries(entries)) {
      if (path.startsWith('Andy/')) expect(strFromU8(data)).toContain('S16000 M03')
      if (path.startsWith('Dan/')) expect(strFromU8(data)).toContain('S18000 M03')
    }
  })
  it('recovers from an oversized batch by saving and downloading one sheet with its original identities', async () => {
    const remote = await mock.load()
    remote.sheet.instances.push({ ...remote.sheet.instances[0], id: 'second', partId: testParts[1].id, sheetIndex: 1 })
    mock.load.mockResolvedValue(remote)
    mock.profiles.mockResolvedValue([
      { key: 'andy', label: 'Andy', isCurrent: false, programs: { ...defaultProgramSettings, spindleStartGcode: 'S16000 M03' } },
      { key: 'dan', label: 'Dan', isCurrent: true, programs: defaultProgramSettings },
    ])
    mock.saveRun.mockRejectedValueOnce(new Error('Export exceeds 128 MiB. Export fewer sheets at a time.'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('128 MiB')
    const batch = mock.saveRun.mock.calls[0][2]
    fireEvent.click(screen.getByRole('button', { name: 'Download Dan sheet 2' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(1))
    const [id, owner, saved] = mock.saveRun.mock.calls[1]
    expect(owner).toBe('alice')
    expect(saved.files).toEqual([batch.files[1]])
    expect(saved.map.parts).toEqual(batch.map.parts.filter((part: {sheetIndex: number}) => part.sheetIndex === 1))
    expect(saved.labels).toHaveLength(1)
    expect(saved.labels[0].partNumber).toBe(batch.labels[1].partNumber)
    expect(saved.labels[0].sheetNumber).toBe(2)
    expect(saved.machineVariants.every((profile: {files: unknown[]}) => profile.files.length === 1)).toBe(true)
    expect(mock.download.mock.calls[0][0]).toMatch(/^Dan-.*sheet-2/)
    expect(mock.download.mock.calls[0][1]).toBe(batch.machineVariants[1].files[1].gcode)
    expect(mock.archive).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Download Andy sheet 2' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(2))
    expect(mock.saveRun.mock.calls[2][0]).toBe(id)
    expect(mock.download.mock.calls[1][0]).toMatch(/^Andy-.*sheet-2/)
    expect(mock.download.mock.calls[1][1]).toBe(batch.machineVariants[0].files[1].gcode)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByRole('button', { name: 'Cutting Jobs' }))
    expect(await screen.findByText('Waiting · needs export')).toBeInTheDocument()
    expect(screen.getByText('Waiting · ready')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Start cutting' }).filter(button => !(button as HTMLButtonElement).disabled)).toHaveLength(1)
  })

  it('retries an individual sheet under the same ID without downloading on save failure', async () => {
    mock.saveRun.mockRejectedValueOnce(new Error('Offline'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Download sheet 1' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(mock.download).not.toHaveBeenCalled()
    const first = mock.saveRun.mock.calls[0]
    fireEvent.click(screen.getByRole('button', { name: 'Download sheet 1' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(1))
    expect(mock.saveRun.mock.calls[1]).toEqual(first)
  })

  it('downloads all sheets sequentially and resumes a failed sheet without repeating completed downloads', async () => {
    const remote = await mock.load()
    remote.sheet.instances.push(...[1, 2].map(sheetIndex => ({ ...remote.sheet.instances[0], id: `copy-${sheetIndex}`, sheetIndex })))
    mock.load.mockResolvedValue(remote)
    mock.profiles.mockResolvedValue([
      { key: 'andy', label: 'Andy', isCurrent: false, programs: { ...defaultProgramSettings, spindleStartGcode: 'S16000 M03' } },
      { key: 'dan', label: 'Dan', isCurrent: true, programs: defaultProgramSettings },
    ])
    mock.saveRun.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Offline'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    const download = await screen.findByRole('button', { name: 'Download individual sheets' })
    fireEvent.click(download); fireEvent.click(download)
    expect(await screen.findByRole('alert')).toHaveTextContent('at sheet 2: Offline')
    expect(mock.saveRun).toHaveBeenCalledTimes(2)
    expect(mock.download).toHaveBeenCalledTimes(2)
    expect(mock.download.mock.calls.map(call => call[0])).toEqual([expect.stringMatching(/^Andy-.*sheet-1/), expect.stringMatching(/^Dan-.*sheet-1/)])
    const failedId = mock.saveRun.mock.calls[1][0]
    fireEvent.click(screen.getByRole('button', { name: 'Resume individual downloads' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(6))
    expect(mock.saveRun).toHaveBeenCalledTimes(4)
    expect(mock.saveRun.mock.calls[2][0]).toBe(failedId)
    expect(mock.saveRun.mock.calls.map(call => call[2].files[0].sheetIndices)).toEqual([[0], [1], [1], [2]])
    expect(mock.saveRun.mock.calls.every(call => call[2].files.length === 1)).toBe(true)
    expect(mock.archive).not.toHaveBeenCalled()
    expect(mock.download.mock.calls[4][0]).toMatch(/^Andy-.*sheet-3/)
    expect(mock.download.mock.calls[5][0]).toMatch(/^Dan-.*sheet-3/)
    await screen.findByText('All sheets downloaded individually and saved to Cutting Jobs, waiting to cut.')
  }, 15_000)

  it('blocks sheet export when paired profiles cannot be loaded', async () => {
    mock.profiles.mockRejectedValue(new Error('Both machine profiles are required'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    expect(await screen.findByText(/Export blocked: Both machine profiles/)).toBeInTheDocument()
    expect(mock.saveRun).not.toHaveBeenCalled(); expect(mock.archive).not.toHaveBeenCalled()
  })
  it('keeps V1 as the default and offers V2 with its retained-waste spacing', async () => {
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    const method = await screen.findByRole('combobox', { name: 'Nesting method' })
    expect(method).toHaveValue('v1')
    fireEvent.change(method, { target: { value: 'v2' } })
    expect(method).toHaveValue('v2')
    expect(await screen.findByText('V2 shared-edge nesting')).toBeInTheDocument()
    expect(screen.getByText(/the border is 13 mm/)).toBeInTheDocument()
    fireEvent.change(method, { target: { value: 'v1' } })
    expect(method).toHaveValue('v1')
    expect(screen.queryByText('V2 shared-edge nesting')).not.toBeInTheDocument()
  })

  it('lets an existing V2 sheet recover from the old 22 mm minimum without moving parts', async () => {
    const remote = await mock.load()
    remote.sheet = { ...remote.sheet, nestingMethod: 'v2', borderSpacing: 22 }
    mock.load.mockResolvedValue(remote)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Use 13 mm V2 border' }))
    expect(screen.getByRole('spinbutton', { name: 'Border' })).toHaveValue(13)
    expect(screen.getByText(/Click Auto Nest to rebuild the layout/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Use 13 mm V2 border' })).not.toBeInTheDocument()
    expect(screen.getByText(/V2 matches straight sections on rectangular, shaped and notched parts/)).toBeInTheDocument()
  })

  it('lets the operator override pattern faces for the sheet and restores the restriction when unticked', async () => {
    const remote = await mock.load()
    remote.parts = remote.parts.map((part: typeof testParts[number], i: number) => ({ ...part, cutSide: i ? 'non-pattern' : 'pattern' }))
    remote.sheet.instances.push({ ...remote.sheet.instances[0], id: 'second', partId: testParts[1].id, x: 150 })
    mock.load.mockResolvedValue(remote)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    const toggle = await screen.findByRole('checkbox', { name: 'Ignore pattern sides' })
    expect(toggle).not.toBeChecked()
    fireEvent.click(toggle)
    expect(toggle).toBeChecked()
    fireEvent.click(await screen.findByRole('button', { name: 'Export Combined' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(1))
    expect(mock.download.mock.calls[0][1]).toContain('(Load material: Either side)')
    expect(mock.saveRun.mock.calls[0][2].sheets[0].cutSide).toBe('either')
    fireEvent.click(screen.getByRole('checkbox', { name: 'Ignore pattern sides' }))
    expect(screen.getByRole('checkbox', { name: 'Ignore pattern sides' })).not.toBeChecked()
    expect(screen.getAllByText(/mixes pattern-side-up and non-pattern-side-up/).length).toBeGreaterThan(0)
  })

  it('preserves a machine link through sign-in and does not require the catalogue to load', async () => {
    const id = '00000000-0000-4000-8000-000000000001'
    window.history.replaceState({}, '', `#machine/${id}`)
    mock.load.mockReturnValue(new Promise(() => {}))
    mock.loadRun.mockRejectedValue(new Error('Export not found'))
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Export not found')
    expect(mock.loadRun).toHaveBeenCalledWith('alice', id, expect.any(AbortSignal))
    expect(screen.getByRole('heading', { name: 'Previous exports' })).toBeInTheDocument()
  })
  it('blocks download on cloud failure, retries the same ID, and saves exact NC bytes', async () => {
    mock.saveRun.mockRejectedValueOnce(new Error('Offline'))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Combined' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Offline')
    expect(mock.download).not.toHaveBeenCalled()
    const savedId = mock.saveRun.mock.calls[0][0]
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(1))
    expect(mock.saveRun.mock.calls[1][0]).toBe(savedId)
    expect(mock.saveRun.mock.calls[1][1]).toBe('alice')
    expect(mock.saveRun.mock.calls[1][2].files[0].gcode).toBe(mock.download.mock.calls[0][1])
    expect(mock.saveRun.mock.calls[1][2].map.parts[0].number).toBe('P001')
    await screen.findByText(/saved to Cutting Jobs, waiting to cut/)
  })
  it('uses a new revision for waiting sheets and excludes sheets already marked cut', async () => {
    const remote = await mock.load()
    remote.parts = remote.parts.map((part: typeof testParts[number], i: number) => ({ ...part, cutSide: i ? 'non-pattern' : 'pattern' }))
    remote.sheet.instances.push({ ...remote.sheet.instances[0], id: 'second', partId: testParts[1].id, sheetIndex: 1 })
    mock.load.mockResolvedValue(remote)
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(2))
    expect(mock.download.mock.calls.map(call => call[0])).toEqual(['2026-10-29-001-sheet-1-pattern-side-up.nc', '2026-10-29-001-sheet-2-non-pattern-side-up.nc'])
    fireEvent.click(screen.getByRole('button', { name: 'Cutting Jobs' }))
    fireEvent.click((await screen.findAllByRole('button', { name: 'Mark cut' }))[0])
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Mark cut' })).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open job' })).toBeEnabled())
    fireEvent.click(screen.getByRole('button', { name: 'Open job' }))
    fireEvent.click(screen.getByRole('button', { name: 'Export Sheets' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(3))
    expect(mock.download.mock.calls[2][0]).toBe('2026-10-29-001-r2-sheet-2-non-pattern-side-up.nc')
    expect(mock.saveRun.mock.calls[1][2].map.parts).toHaveLength(1)
    expect(mock.saveRun.mock.calls[1][2].map.parts[0].sheetIndex).toBe(1)
    expect(mock.saveRun.mock.calls[1][2].labels).toHaveLength(1)
  })

  it('places the exact queued replacement once and completes it when its new sheet is cut', async () => {
    const remote = await mock.load()
    remote.sheet.material = 'Ply'
    mock.load.mockResolvedValue(remote)
    const entry = { id: 'replacement', owner_id: 'alice', source_run_id: 'original-export', sheet_index: 0, part_number: 'P001', part_name: testParts[0].name, job_name: 'Original job', order_number: 'ORDER-77', material: 'Ply', thickness: 'Original NC', status: 'queued', created_at: '2026-10-29T09:00:00Z' }
    mock.recuts.mockResolvedValue([entry])
    mock.loadRun.mockResolvedValue({ snapshot: { material: 'Ply', thickness: 'Original NC', map: { parts: [{ partId: testParts[0].id, itemId: testItem.id, sheetIndex: 0, number: 'P001' }] } } })
    window.history.replaceState({}, '', '#queue/recuts')
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Add to sheet' }))
    await screen.findByText('Added replacement P001 to Sheet 1. Review and export the updated layout.')
    fireEvent.click(screen.getByRole('button', { name: 'Queue' }))
    expect(await screen.findByRole('button', { name: 'Added to job' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Sheet' }))
    fireEvent.click(screen.getByRole('button', { name: 'Export Sheets' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export G-code' }))
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(1))
    const snapshot = mock.saveRun.mock.calls[0][2]
    expect(snapshot.map.parts.map((part: { partId: string }) => part.partId)).toEqual([testParts[0].id, testParts[0].id])
    expect(snapshot.labels[1].order).toBe('ORDER-77')
    fireEvent.click(screen.getByRole('button', { name: 'Cutting Jobs' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mark cut' }))
    await waitFor(() => expect(mock.completeRecuts).toHaveBeenCalledWith('alice', ['replacement']))
  })

  it('ignores double confirmation while the cloud save is pending', async () => {
    let resolve!: () => void
    mock.saveRun.mockImplementation(() => new Promise<void>(done => { resolve = done }))
    render(<App />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sheet' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Export Sheets' }))
    const confirm = await screen.findByRole('button', { name: 'Export G-code' })
    fireEvent.click(confirm); fireEvent.click(confirm)
    await waitFor(() => expect(mock.saveRun).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: 'Saving export...' })).toBeDisabled()
    expect(mock.download).not.toHaveBeenCalled()
    await act(async () => resolve())
    await waitFor(() => expect(mock.download).toHaveBeenCalledTimes(1))
  })
})
