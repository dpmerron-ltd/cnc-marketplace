import { andyFast12Description, usesAndyFast12 } from '../cam/machineCutting'
import { machineArchive, downloadMachineArchive } from '../machine/machineArchive'
import { danDownloadFiles } from '../machine/danDownloads'
import { stockLabel } from '../models/stockMaterial'
import { materialProfiles } from '../cam/materialProfiles'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Copy, Download, Play, RefreshCw, ZoomIn, ZoomOut } from 'lucide-react'
import { machineStatusNames, ncHash, type MachineRun, type MachineRunSummary, type MachineStatus } from '../machine/exportSnapshot'
import { changeMachineRunStatus, listMachineRuns, loadMachineRun } from '../storage/machineRunsStore'
import { listRunRecuts, queueMachineRecut } from '../storage/machineRecutsStore'
import type { MachineRecut } from '../machine/recuts'
import { downloadText } from '../storage/projectStorage'
import './MachinePage.css'
import { sheetNeedsExport, type ProductionJob } from '../jobs/production'
import { PartLabelsDialog } from './PartLabelsDialog'

const mm = (value: number) => Number(value.toFixed(2)).toString()
const selectedId = (hash: string) => hash.match(/^#machine\/([0-9a-f-]{36})(?:\?.*)?$/i)?.[1]

export function MachinePage({ userId, jobs = [], onCurrentLabels, syncBlocked = false }: { userId: string; jobs?: ProductionJob[]; syncBlocked?: boolean; onCurrentLabels?: (jobId: string, index: number) => Promise<void> }) {
  const [locationHash, setLocationHash] = useState(() => window.location.hash)
  const id = selectedId(locationHash)
  const [runs, setRuns] = useState<MachineRunSummary[]>([])
  const [run, setRun] = useState<MachineRun>()
  const [filter, setFilter] = useState('waiting')
  const [offset, setOffset] = useState(0)
  const [revision, setRevision] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [sheetIndex, setSheetIndex] = useState(0)
  const [partNumber, setPartNumber] = useState<string>()
  const [recutState, setRecutState] = useState<{ key: string; entries: MachineRecut[]; error?: string }>({ key: '', entries: [] })
  const [recutRevision, setRecutRevision] = useState(0)
  const [recutNotice, setRecutNotice] = useState('')
  const [recutQueuing, setRecutQueuing] = useState(false)
  const recutPending = useRef(false)
  const runId = run?.id
  const recutKey = `${userId}:${runId ?? ''}:${revision}:${recutRevision}`
  const recutsReady = recutState.key === recutKey && !recutState.error
  const [zoom, setZoom] = useState(1)
  const [showTabs, setShowTabs] = useState(true)
  const [showScrews, setShowScrews] = useState(true)
  const mapContainer = useRef<HTMLDivElement>(null)
  const [mapWidth, setMapWidth] = useState(600)
  const lifetime = useRef(0)
  useEffect(() => {
    const update = () => setLocationHash(window.location.hash)
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])
  useEffect(() => {
    const abort = new AbortController()
    const epoch = ++lifetime.current
    setLoading(true); setError(''); setRun(undefined); setRuns([]); setCopied(false); setBusy(false)
    setSheetIndex(0); setPartNumber(undefined); setZoom(1)
    setRecutNotice(''); setRecutQueuing(false); recutPending.current = false
    void (async () => {
      try {
        if (id) {
          const loaded = await loadMachineRun(userId, id, abort.signal)
          if (!abort.signal.aborted) {
            const params = new URLSearchParams(locationHash.split('?')[1])
            const requestedSheet = Number(params.get('sheet')) - 1
            const occupied = [...new Set(loaded.snapshot.map.parts.map(part => part.sheetIndex))]
            const initialSheet = occupied.includes(requestedSheet) ? requestedSheet : occupied[0] ?? 0
            setRun(loaded); setSheetIndex(initialSheet)
            setPartNumber(loaded.snapshot.map.parts.find(part => part.sheetIndex === initialSheet && part.number === params.get('part'))?.number)
          }
        } else {
          const loaded = await listMachineRuns(userId, offset, filter, abort.signal)
          if (!abort.signal.aborted) setRuns(loaded)
        }
      } catch (cause) { if (!abort.signal.aborted) setError((cause as Error).message) }
      finally { if (lifetime.current === epoch && !abort.signal.aborted) setLoading(false) }
    })()
    return () => { abort.abort(); lifetime.current++ }
  }, [userId, id, locationHash, filter, offset, revision])
  useEffect(() => {
    if (!runId) return
    const abort = new AbortController()
    void listRunRecuts(userId, runId, abort.signal).then(entries => {
      if (!abort.signal.aborted) setRecutState({ key: recutKey, entries })
    }).catch(cause => {
      if (!abort.signal.aborted) setRecutState({ key: recutKey, entries: [], error: (cause as Error).message })
    })
    return () => abort.abort()
  }, [userId, runId, recutKey])
  useEffect(() => {
    const element = mapContainer.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(entries => setMapWidth(entries[0].contentRect.width || 600))
    observer.observe(element)
    return () => observer.disconnect()
  }, [run])

  function navigate(next?: string) {
    window.location.hash = next ? `machine/${next}` : 'machine'
    setLocationHash(window.location.hash)
  }
  async function action(callback: () => Promise<void>) {
    const epoch = lifetime.current
    setBusy(true); setError('')
    try { await callback() }
    catch (cause) { if (epoch === lifetime.current) setError((cause as Error).message) }
    finally { if (epoch === lifetime.current) setBusy(false) }
  }
  async function transition(status: MachineStatus) {
    if (!run) return
    if (status === 'cancelled' && !window.confirm('Cancel this exported job? This does not stop the machine.')) return
    const epoch = lifetime.current
    await action(async () => {
      await changeMachineRunStatus(userId, run, status)
      if (epoch === lifetime.current) setRun({ ...run, status })
    })
  }
  async function requestRecut() {
    if (!run || !selected || !recutsReady || alreadyQueued || busy || recutPending.current) return
    recutPending.current = true
    setRecutQueuing(true)
    const epoch = lifetime.current
    setRecutNotice('')
    try {
      await action(async () => {
        const entry = await queueMachineRecut(userId, run.id, selected.sheetIndex, selected.number)
        if (epoch === lifetime.current) {
          setRecutState(current => ({ ...current, entries: [...current.entries.filter(value => value.id !== entry.id), entry] }))
          setRecutNotice(`${selected.number} added to the re-cut queue.`)
        }
      })
    } finally { if (epoch === lifetime.current) { recutPending.current = false; setRecutQueuing(false) } }
  }
  const snapshot = run?.snapshot
  const map = snapshot?.map
  const sheet = snapshot?.sheets[sheetIndex]
  const parts = map?.parts.filter(part => part.sheetIndex === sheetIndex) ?? []
  const selected = parts.find(part => part.number === partNumber)
  const alreadyQueued = recutsReady && recutState.entries.some(entry => entry.sheet_index === sheetIndex && entry.part_number === partNumber)
  let downloadError = ''
  let downloadableFiles: NonNullable<typeof snapshot>['files'] = []
  try { if (snapshot) downloadableFiles = danDownloadFiles(snapshot) }
  catch (cause) { downloadError = (cause as Error).message }
  const files = downloadableFiles.filter((file, index) => file.sheetIndices ? file.sheetIndices.includes(sheetIndex) : snapshot?.mode === 'combined' || index === sheetIndex)

  const liveJob = jobs.find(job => job.id === snapshot?.jobId)
  const needsSync = Boolean(snapshot?.jobId && syncBlocked)
  const superseded = Boolean(liveJob && (liveJob.archived || sheetNeedsExport(liveJob, sheetIndex) || liveJob.sheets[sheetIndex]?.runId !== run?.id))
  // Keep labels readable at the overview scale, including narrow phone screens.
  const markerSize = map ? map.width * 12 / mapWidth : 10
  const warnings = [...new Set([...(snapshot?.warnings ?? []), ...parts.flatMap(part => part.warnings.map(warning => `${part.number}: ${warning}`))])]

  return <main className="machine-page">
    <header className="machine-heading">
      <div>{id && <button type="button" className="icon-text-button" onClick={() => navigate()}><ArrowLeft size={18} /> Cutting Jobs</button>}<h2>{run?.name ?? 'Previous exports'}</h2>{run && <p>Order {run.order_number} <span className={`machine-status machine-status-${run.status}`}>{machineStatusNames[run.status]}</span></p>}</div>
      <button type="button" className="icon-button" title="Refresh exported sheets" aria-label="Refresh exported sheets" disabled={loading || busy} onClick={() => setRevision(value => value + 1)}><RefreshCw size={19} /></button>
    </header>
    {error && <p role="alert" className="machine-error">{error}</p>}
    {loading ? <p role="status">Loading exported sheets...</p> : !id ? <>
      <div className="machine-list-controls"><label>Status<select value={filter} onChange={event => { setFilter(event.target.value); setOffset(0) }}><option value="">All exports</option>{Object.entries(machineStatusNames).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label><span>{runs.length} exports</span></div>
      <div className="machine-run-list">{runs.map(entry => <button type="button" key={entry.id} className="machine-run" onClick={() => navigate(entry.id)}><div><strong>{entry.name}</strong><span className={`machine-status machine-status-${entry.status}`}>{machineStatusNames[entry.status]}</span></div><span>Order {entry.order_number} · {entry.thickness} · {entry.material}</span><span>{entry.sheet_count} sheet{entry.sheet_count === 1 ? '' : 's'} · {entry.part_count} parts</span><small>{new Date(entry.created_at).toLocaleString()}</small></button>)}</div>
      {!error && !runs.length && <p>No exported sheets {filter === 'waiting' ? 'waiting to cut' : 'found'}.</p>}
      <div className="machine-pagination"><button type="button" className="icon-button" title="Previous exports" aria-label="Previous exports" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 25))}><ChevronLeft size={20} /></button><span>Page {offset / 25 + 1}</span><button type="button" className="icon-button" title="Next exports" aria-label="Next exports" disabled={runs.length < 25} onClick={() => setOffset(offset + 25)}><ChevronRight size={20} /></button></div>
    </> : run && snapshot && map && sheet ? <>
      <dl className="machine-facts"><div><dt>Stock thickness</dt><dd>{sheet.materialSetup?.stockMaterial ? `${sheet.materialSetup.stockMaterial.thicknessMm} mm` : snapshot.thickness}</dd></div><div><dt>Material</dt><dd>{sheet.materialSetup?.stockMaterial ? stockLabel(sheet.materialSetup.stockMaterial) : sheet.materialSetup?.material ?? snapshot.material}</dd></div><div><dt>Cutting preset</dt><dd>{usesAndyFast12(snapshot.machineProfile, sheet.materialSetup?.materialProfile ?? snapshot.materialProfile) ? andyFast12Description : materialProfiles.find(p => p.id === (sheet.materialSetup?.materialProfile ?? snapshot.materialProfile))?.label ?? 'Original NC'}</dd></div><div><dt>Cutting face</dt><dd>{sheet.cutSide ? cutSideLabel(sheet.cutSide) : 'Not recorded in this export'}</dd></div><div><dt>Bed / sheet</dt><dd>{mm(map.width)} × {mm(map.height)} mm</dd></div><div><dt>Deepest cut</dt><dd>{snapshot.deepestCutMm == null ? 'Not identified' : `${mm(snapshot.deepestCutMm)} mm`}</dd></div><div><dt>Clearance Z</dt><dd>{mm(snapshot.safeZ)} mm</dd></div><div><dt>Reach check X / Y</dt><dd>{mm(sheet.maxX)} / {mm(sheet.maxY)} mm</dd></div></dl>
      <section className="machine-bed-section" aria-label="Exported bed layout">
        <div className="machine-bed-controls"><label>Physical sheet<select aria-label="Physical sheet" value={sheetIndex} onChange={event => { setSheetIndex(Number(event.target.value)); setPartNumber(undefined); setZoom(1) }}>{snapshot.sheets.filter(value => map.parts.some(part => part.sheetIndex === value.index)).map(value => <option value={value.index} key={value.index}>Sheet {value.index + 1} of {map.sheetCount}</option>)}</select></label><div><button type="button" className="icon-button" title="Zoom out" aria-label="Zoom out" disabled={zoom === 1} onClick={() => setZoom(value => Math.max(1, value - 0.5))}><ZoomOut size={20} /></button><button type="button" className="icon-button" title="Zoom in" aria-label="Zoom in" disabled={zoom === 4} onClick={() => setZoom(value => Math.min(4, value + 0.5))}><ZoomIn size={20} /></button></div></div>
        <div className="machine-map-scroll" ref={mapContainer}><svg aria-label={`Sheet ${sheetIndex + 1} cutting paths and tab locations`} role="group" className="machine-map" viewBox={`${-markerSize * 2} ${-markerSize * 2} ${map.width + markerSize * 4} ${map.height + markerSize * 4}`} style={{ width: `${zoom * 100}%` }}>
          <rect x="0" y="0" width={map.width} height={map.height} fill="#fff" stroke="#6b7280" strokeWidth={markerSize / 6} />
          <g transform={`translate(0 ${map.height}) scale(1 -1)`}>
            <path d={`M0,0 H${sheet.maxX} V${sheet.maxY} H0 Z`} fill="none" stroke="#64748b" strokeDasharray={`${markerSize} ${markerSize}`} strokeWidth={markerSize / 8} />
            {parts.map((part, index) => <g key={part.number} role="button" tabIndex={0} aria-label={`Select ${part.number} ${part.name}`} aria-pressed={selected?.number === part.number} opacity={selected && selected.number !== part.number ? 0.3 : 1} onClick={() => setPartNumber(part.number)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setPartNumber(part.number) } }}>
              <rect x={part.bounds.minX} y={part.bounds.minY} width={part.bounds.maxX - part.bounds.minX} height={part.bounds.maxY - part.bounds.minY} fill={selected?.number === part.number ? '#dbeafe' : 'transparent'} stroke="none" />
              {part.paths.map((path, i) => <polyline key={i} points={path.map(point => `${point.x},${point.y}`).join(' ')} stroke={index % 2 ? '#5c4794' : '#1769aa'} strokeWidth={markerSize / 5} strokeLinecap="round" fill="none" />)}
              {showTabs && part.tabs.map((tab, i) => <g key={i}><polyline points={tab.points.map(point => `${point.x},${point.y}`).join(' ')} stroke="#b96c00" strokeWidth={markerSize * 0.7} fill="none" /><circle cx={tab.center.x} cy={tab.center.y} r={markerSize * 0.65} fill="#fff3ca" stroke="#805200" strokeWidth={markerSize / 8} /><text x={0} y={0} transform={`translate(${tab.center.x} ${tab.center.y}) scale(1 -1)`} textAnchor="middle" dominantBaseline="central" fontSize={markerSize * 0.85} fill="#422d00">{i + 1}</text></g>)}
              <text transform={`translate(${(part.bounds.minX + part.bounds.maxX) / 2} ${(part.bounds.minY + part.bounds.maxY) / 2}) scale(1 -1)`} textAnchor="middle" dominantBaseline="central" fontSize={markerSize * 1.3} fill="#111827" stroke="#fff" strokeWidth={markerSize / 5} paintOrder="stroke">{part.number}</text>
            </g>)}
            {showScrews && sheet.screws.map((point, index) => <path key={index} d={`M${point.x - markerSize / 2},${point.y - markerSize / 2} l${markerSize},${markerSize} m0,-${markerSize} l-${markerSize},${markerSize}`} stroke="#111827" strokeWidth={markerSize / 5} />)}
          </g>
          <text x="0" y={map.height + markerSize * 1.6} fontSize={markerSize} fill="#111827">X0 Y0</text>
          <text x={map.width} y={map.height + markerSize * 1.6} textAnchor="end" fontSize={markerSize} fill="#111827">X {mm(map.width)}</text>
          <text x="0" y={-markerSize * 0.6} fontSize={markerSize} fill="#111827">Y {mm(map.height)}</text>
        </svg></div>
        <div className="machine-map-legend"><label><input type="checkbox" checked={showTabs} onChange={event => setShowTabs(event.target.checked)} /><span className="machine-tab-key" /> Tabs ({parts.reduce((sum, part) => sum + part.tabs.length, 0)})</label><label><input type="checkbox" checked={showScrews} onChange={event => setShowScrews(event.target.checked)} /> × Screw marks ({sheet.screws.length})</label><span>Dashed: reach extent</span></div>
      </section>
      <section className="machine-parts"><h3>Parts on sheet {sheetIndex + 1}</h3><div className="machine-part-list">{parts.map(part => <button type="button" key={part.number} aria-label={`${part.number} ${part.name} ${part.tabs.length} tabs`} aria-pressed={selected?.number === part.number} onClick={() => setPartNumber(selected?.number === part.number ? undefined : part.number)}><strong>{part.number}</strong><span>{part.name}</span><small>{part.tabs.length} tabs</small></button>)}</div>
        {selected && <div className="machine-part-detail"><h4>{selected.number} · {selected.name}</h4>
          <div className="machine-recut-actions"><button type="button" className="primary icon-text-button" disabled={busy || !recutsReady || alreadyQueued} onClick={() => void requestRecut()}><RefreshCw size={18} />{alreadyQueued ? 'Queued for re-cut' : recutQueuing ? 'Queuing...' : 'Re-cut'}</button><a href="#queue/recuts">View re-cut queue</a></div>
          {recutState.key === recutKey && recutState.error && <p role="alert">Could not load the re-cut queue: {recutState.error} <button type="button" onClick={() => setRecutRevision(value => value + 1)}>Retry re-cut queue</button></p>}
          {!recutsReady && recutState.key !== recutKey && <p role="status">Checking re-cut queue...</p>}
          <p>Rotation {mm(selected.rotation)}° · Bounds X {mm(selected.bounds.minX)}–{mm(selected.bounds.maxX)}, Y {mm(selected.bounds.minY)}–{mm(selected.bounds.maxY)} mm</p>{selected.tabs.length > 0 && <table><thead><tr><th>Tab</th><th>X</th><th>Y</th><th>Z</th></tr></thead><tbody>{selected.tabs.map((tab, index) => <tr key={index}><td>{index + 1}{tab.inferred ? '*' : ''}</td><td>{mm(tab.center.x)}</td><td>{mm(tab.center.y)}</td><td>{mm(tab.z)}</td></tr>)}</tbody></table>}</div>}
        {recutNotice && <p role="status">{recutNotice}</p>}
      </section>
      <section className="machine-files"><h3>Dan exported program</h3>{snapshot.machineProfile === 'andy' && !downloadError && <p>This historical layout and setup were recorded for Andy. Downloads use the saved Dan program. Re-export the job to update the displayed setup for Dan.</p>}{downloadError && <p role="alert">{downloadError}</p>}{downloadableFiles.length > 1 && <button type="button" disabled={busy || superseded || needsSync} onClick={() => { const epoch = lifetime.current; void action(async () => { const archive = await machineArchive(snapshot); if (epoch === lifetime.current) downloadMachineArchive(archive, run.name) }) }}>Download all Dan sheets</button>}{needsSync && <p role="alert">Load and save the latest cutting plan before downloading this file.</p>}{superseded && <p role="alert">{liveJob?.archived ? 'This job is no longer active. Its saved layout is available for reference.' : 'This waiting layout has changed. Export its latest revision from Cutting Jobs before cutting.'}</p>}<button type="button" disabled={busy} onClick={() => { if (liveJob && !liveJob.archived && onCurrentLabels) void action(() => onCurrentLabels(liveJob.id, sheetIndex)); else setLabelsOpen(true) }}>Print labels</button><p>{snapshot.mode === 'combined' && map.sheetCount > 1 ? `Combined file: ${map.sheetCount} physical sheets, with a load-sheet pause between them.` : `Separate program for sheet ${sheetIndex + 1}.`}</p>{files.map(file => <div className="machine-file" key={file.filename}><strong>{file.filename}</strong><span>Estimated file time: {Math.ceil(file.estimatedSeconds / 60)} min, excluding operator pauses</span><button type="button" className="icon-text-button" disabled={busy || superseded || needsSync} onClick={() => { const epoch = lifetime.current; void action(async () => { if (await ncHash(file.gcode) !== file.sha256) throw new Error('Saved file integrity check failed. Do not run this file.'); if (epoch === lifetime.current) downloadText(file.filename, file.gcode, 'application/x-gcode') }) }}><Download size={18} /> Download NC</button><details><summary>File fingerprint (SHA-256)</summary><code>{file.sha256}</code></details></div>)}<p>Exported {new Date(run.created_at).toLocaleString()} · Reference {run.id.slice(0, 8)}</p><button type="button" className="icon-text-button" disabled={busy} onClick={() => void action(async () => { await navigator.clipboard.writeText(window.location.href); setCopied(true) })}>{copied ? <Check size={18} /> : <Copy size={18} />}{copied ? 'Link copied' : 'Copy sheet link'}</button></section>
      {labelsOpen && <PartLabelsDialog parts={[]} items={[]} sheet={{ name: map.name, orderNumber: map.order, material: snapshot.material, width: map.width, height: map.height, spacing: 0, borderSpacing: 0, instances: [], gcodeSettings: snapshot.programs }} sheetIndex={sheetIndex} onClose={() => setLabelsOpen(false)} labelsOverride={snapshot.labels ?? map.parts.map((part, i) => ({ instanceId: `${part.sheetIndex}-${part.number}`, partNumber: part.number, component: part.name, item: '', sku: '', job: map.name, order: map.order, material: snapshot.material, sheetNumber: part.sheetIndex + 1, cutOrder: i + 1, totalParts: map.parts.length, x: part.bounds.minX, y: part.bounds.minY, rotation: part.rotation, cutSide: part.cutSide }))} />}
      <section className="machine-setup"><h3>Program setup</h3><p>Z0 is the material surface. Origin X0 Y0 is shown at the lower-left of the layout.</p><p>{sheet.screws.length ? `${sheet.screws.length} screw marks, 2 mm deep, followed by a stop for fitting recessed screws.` : 'No screw marking on this sheet.'}</p><details><summary>Saved start / spindle / end programs</summary><h4>Start</h4><pre>{snapshot.programs.startGcode}</pre><h4>Spindle start</h4><pre>{snapshot.programs.spindleStartGcode || 'Manual spindle start'}</pre><h4>End</h4><pre>{snapshot.programs.endGcode}</pre></details></section>
      {warnings.length > 0 && <details className="machine-warnings" open><summary>Checks and warnings ({warnings.length})</summary><ul>{warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}
      <p className="machine-caution">Match the NC filename and stock before running. This layout is not a machine safety check; verify workholding, tooling, origin and clearance at the machine.</p>
      <div className="machine-actions">{snapshot.jobId ? <a href="#machine">Track each sheet in Cutting Jobs</a> : <>{run.status === 'waiting' && <button type="button" className="primary icon-text-button" disabled={busy} onClick={() => void transition('cutting')}><Play size={18} /> Mark cutting</button>}{run.status === 'cutting' && <button type="button" className="primary icon-text-button" disabled={busy} onClick={() => void transition('completed')}><Check size={18} /> Mark completed</button>}{['waiting', 'cutting'].includes(run.status) && <button type="button" disabled={busy} onClick={() => void transition('cancelled')}>Cancel export</button>}<small>Status only; does not control the CNC. Applies to all {map.sheetCount} sheet{map.sheetCount === 1 ? '' : 's'} in this export.</small></>}</div>
    </> : null}
  </main>
}
import { cutSideLabel } from '../models/cutSide'
