# Sheet Builder

Local-first MVP for arranging pre-generated Estlcam CNC G-code files on a sheet and exporting one combined G-code program.

The app treats individual `.nc`, `.tap`, `.gcode`, or `.cnc` files as reusable machining assets. The sheet workflow preserves their existing CAM toolpaths, normalizes the part footprint, transforms XY coordinates for placement and rotation (including automatic edge-aligned straightening), and exports combined programs with safe Z transitions. The separate **Generate** page creates new component G-code from DXF using 6 mm, 12 mm, 15 mm or 18 mm material presets, reviewed operation assignments, cutter compensation, ramps, and holding tabs. See [DXF generator settings and limitations](docs/CAM.md).

Each account configures its own start, spindle-start and end programs under **Profile > CNC Program Settings**. Settings are stored in an owner-isolated, MFA-protected table and apply to DXF/API generation. Browser sheet downloads use Dan's saved programs. Dan's existing programs are retained only for his account; other users must save their own settings before DXF/API generation. Queued job files remain immutable snapshots. See [program settings and validation](docs/API.md#account-program-settings).

## Large export saves

Machine exports use `save_cnc_machine_run` to store the immutable snapshot and return only its ID. This authenticated, MFA-protected RPC has a bounded 60-second transaction timeout for large multi-sheet payloads; unrelated API requests retain the normal timeout. Export snapshots upload in bounded chunks with an end-to-end SHA-256 check, so large jobs do not require a single oversized PostgREST request. Only a complete verified upload creates a machine run; retries preserve the same ID and programs. Completed exports retain immutable text chunks with a small searchable manifest, avoiding a full JSONB expansion of detailed tab-map geometry. Readers fetch bounded batches and verify the payload checksum before showing programs or maps. Successful saves return the inserted ID without reading the large snapshot back into memory. Retries compare snapshots inside SQL and return only a boolean match. Retries use the same ID and exact snapshot, never overwrite a saved program or reset its status. A reused ID with different content is rejected. Apply `supabase/schema.sql` before deploying this client.

## Sheet downloads

Sheet exports and previews always use Dan's saved machine programs. Individual NC files use `sheet01-18-up.nc`, `sheet02-12-down.nc`, and so on: the physical sheet number, stock thickness in millimetres, and pattern direction. Sheets with no face restriction use `up`. Thickness comes from the sheet's stock, then the selected cutting preset or explicit material thickness; unspecified thickness remains `unknown`.

**Export G-code** downloads one NC file for a single sheet or a flat ZIP for multiple sheets. **Download individual sheets** saves and downloads each sheet separately. Combined programs show their physical sheet range (for example `sheets01-02-18-up.nc`), with `mixed` for different thicknesses and `up-down` for both directions. Job and revision references remain in Cutting Jobs and the NC headers.

## Ignore pattern sides

In the Sheet toolbar, tick **Ignore pattern sides** to allow either face up throughout the current sheet project. Existing placements stay in place; use **Auto-nest** to combine parts that were previously separated by face. The setting is saved with the sheet and applies to manual additions, item/order nesting, validation, NC, labels and export snapshots. Catalogue component settings and existing exports are unchanged. Untick it to restore face restrictions; mixed layouts must be re-nested before export. The toggle is disabled once a physical sheet in that job has started or been cut, preserving its recorded settings.

## Run

The **Items** page is a shared grid library for all signed-in users with item photos (or toolpath thumbnails), name/SKU/component search, sorting, and empty-item filtering. New and existing items support image upload, replacement and removal. Open an item to edit its details, upload or remove components, and add individual components or **Add all to sheet**. Adding a complete item nests one of each component without moving existing placements, with overflow on additional sheets. The **Sheet** page keeps a compact item selector; sheet machining and export controls stay out of the item library. The [API](docs/API.md#items-and-images) can create items with an image and retrieve, replace or remove shared item images.

Each item also has a [stacked flat-pack estimate](docs/PACKING.md), capped at five components per box and 120 cm outside, with overflow boxes, internal size ranges, stack layouts and editable packing measurements.

For patterned or single-faced stock, open an item and set each component's **Cutting side** to **Either side**, **Pattern side up**, or **Non-pattern side up**. The selected face points up toward the cutter. Existing components default to either side. Item/order additions and auto-nesting put opposite-facing components on separate physical sheets; unrestricted components can share either. Manual additions use a compatible sheet, and conflicting layouts block export. Sheet review, NC files, labels, job plans and Cutting Jobs show the required face.

For mixed-material items, use **Materials and finishes** to set the item's actual stock thickness, material type and finish, with overrides for individual parts. **Add all to sheet** and order additions preview the allocation by stock, cutting face and preset. Allocate the entire item within the active job, or add only matching parts and keep the rest in **Awaiting material allocation**. Use **Allocate remaining parts** later. The **Re-plan waiting sheets** button combines compatible waiting work across jobs; cutting and cut sheets stay fixed.

Every physical sheet has its own actual stock and separate **Cutting preset**. For example, 12 mm plywood can use the 13 mm four-pass preset. Thickness and finish must match the component requirements; unavailable machining variants block allocation/export. Labels, NC filenames and machine records carry the physical sheet's stock and face. Recuts retain the source sheet's stock and preset. Material edits create a new item version, preserving requirements in existing jobs. Legacy items without structured requirements keep their existing behavior until stock is specified.

Cutting-side edits create a new item version. Existing sheets and queued/exported programs retain their original version; remove and re-add the item to use the revised requirements. NC geometry is preserved, so source programs must already machine the component from the chosen face. This setting does not mirror geometry or generate a two-sided machining operation.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite, usually:

```text
http://127.0.0.1:5173/
```

## Verify

```bash
npm test
npm run lint
npm run build
```

## Supabase Setup

Sign-in and MFA use Supabase. All signed-in accounts use the same item catalogue. Browser backups and cutting sheets remain account-specific.

1. Open Supabase SQL Editor.
2. Run `supabase/schema.sql`, `supabase/api.sql`, `supabase/orders.sql`, `supabase/printables.sql`, `supabase/item-documents.sql` and `supabase/item-versions.sql`, in that order.
3. Restart the app.

For local development, copy `.env.example` to `.env.local` and set:

```bash
VITE_SUPABASE_URL=https://bsnndtwbvgrthddmbhoa.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

The current MVP stores G-code and optional DXF text in Postgres rows. Row-level security shares items, components, images and machining profiles between authenticated users; anonymous access remains blocked. Creator IDs are retained as attribution, not access boundaries. New components can be added to any shared item. Sheet projects, history, presets, jobs, API keys and CNC program settings remain private to their accounts. Catalogue metadata saves send only locally changed items and compare the previous metadata before writing; stale edits report a conflict instead of overwriting another user’s work.

Browser backups are keyed by account ID. The old shared browser cache is never automatically loaded. Explicit project-file imports create independent copies with new IDs in the importing account. Saved placements can reference any shared component; only missing component references are removed.

The item grid loads a lightweight, shared component index, not NC/DXF files
or full material variants. Opening an item loads and caches its programs for the
current account session. Saved sheets and order additions fetch the components
they need on demand. Counts, search and packing estimates use the index; unloaded
components are not treated as deleted. Failed downloads have a retry state and
cannot enable a partial item export. Export Project explicitly loads the complete
catalogue before downloading a self-contained backup. Partial catalogues never
overwrite the last complete browser backup; sheet autosaves still go to the cloud.

The Pages deployment applies the schema files listed above before publishing the frontend, using the `SUPABASE_DB_URL` repository secret. A failed schema migration blocks publication.

Startup loads item metadata separately from images. Current images load in serial
batches of five; historical images load only when opened. Project exports fetch
deferred images, and incomplete browser backups never replace complete backups.

## Item Documents

Open a catalogue item and use **Documents** to upload pre-generated PDF user instructions or packing lists (20 MB and 200 pages per file). Documents are shared with MFA-authenticated catalogue users; only the uploader can remove a document.

On **Orders**, choose **Print documents**. Items match by SKU; missing or ambiguous matches require selection. Choose documents and copies, then **Prepare print PDF** and **Open / print PDF** to print from the PDF viewer. Copies default to current order quantities; refunded lines are excluded. Original page sizes are preserved. Missing documents are listed, and failed downloads do not produce partial packets. Print packets are limited to 500 pages and 100 MB of source files.

## MVP Features

- Import individual Estlcam-style G-code files.
- Optionally import same-stem DXF files alongside G-code; DXF text is associated and stored, with polygon parsing reserved for Phase 2.
- Build a reusable in-browser part library.
- Place multiple independent instances of the same part.
- Drag, select, duplicate, delete, lock, and set exact X/Y/rotation values.
- Default 1220 x 1220 mm sheet with editable width, height, and spacing.
- Shape-aware auto-nesting with edge-aligned straightening for unlocked parts.
- SVG preview generated from the same transformed representation used for export.
- Collision and out-of-sheet validation.
- Automatic spindle-off maximum X/Y reach check for the parts on each physical sheet.
- Optional screw-position marks, off by default, with a spindle-off pause before component machining.
- Safe Z clearance override enabled at 20 mm by default, without changing source cutting depths or feeds.
- Export one combined `.nc` program.
- Save/load from browser local storage.
- Export/import a JSON project backup.

## Architecture

- `src/gcode/parser.ts`: word-level parser with modal motion tracking for Estlcam-style G-code.
- `src/gcode/state.ts`: machine state model for G90/G91, units, plane, modal motion, and position.
- `src/gcode/bounds.ts`: machining-footprint and preview segment extraction.
- `src/gcode/transform.ts`: normalization, translation, rotation, and arc I/J vector transformation.
- `src/gcode/validator.ts`: sheet bounds, collisions, finite coordinate, and transform safety checks.
- `src/gcode/exporter.ts`: combined program generation with comments and safe Z transitions.
- `src/gcode/preparationBounds.ts`: machining extents for reach checks and screw clearance, including drilling and arc extremes.
- `src/gcode/screwPositions.ts`: sparse screw-mark planning outside complete part bounds.
- `src/nesting/nestingEngine.ts`: conservative polygon nesting, spacing, and orientation selection.
- `src/models`: typed part, instance, sheet, project, and geometry models.
- `src/ui`: React panels and SVG sheet editor.

## Safety Notes

- G90 absolute positioning is the supported MVP export mode.
- G91 incremental positioning is parsed but blocks export.
- G18/G19 non-XY arc planes block export.
- Z depths, feeds, spindle speeds, and machining order inside each part are preserved.
- Rotation transforms X/Y endpoints and I/J arc center vectors together.
- Lines with omitted modal X or Y are reconstructed to include both axes when rotation requires it.
- Export is blocked when parts overlap or leave the sheet.
- Always inspect the preview and air-cut or simulate exported programs before running a CNC machine.

## Sheet Preparation

Each physical sheet starts with a spindle-off move at safe Z to the maximum machining X/Y of its placed components. This exercises the required travel; it does not detect the controller's configured travel limits or verify machine homing.

**Override safe Z** defaults to on at **20 mm** above the material surface. New sheets and older sheets without a saved override use this default; saved heights and an explicitly unticked choice are retained. Set **Safe Z (mm)** to choose a different height. This applies to preparation, screw-mark retracts, inter-component moves, finishing, and above-surface rapid clearance in imported components. The exporter lifts vertically before above-surface lateral rapids. Source cutting depths, feeds, below-surface tab moves, and vertical approach moves such as Z0.5 are preserved. With the override unticked, source clearance is unchanged. The value must be finite and positive (at least 0.5 mm with screw marking). Verify clearance above clamps and available machine Z travel; the app cannot measure either.

New sheets default to **30 mm part spacing**, a **10 mm border**, and **Screw marks** enabled. Untick **Screw marks** on the sheet toolbar to disable marking. Existing sheets retain their saved settings; older sheets without a saved marking choice use the enabled default. The planner assumes a 6 mm cutter and recessed screw heads. It selects up to eight waste-area positions, at least 10 mm from each complete machining bounding box and 10 mm from the sheet edges. Positions never extend beyond the components' maximum X/Y travel. Part interiors and pockets are excluded. If no position fits, export is blocked until the layout is changed or marking is switched off.

Marks plunge to Z-2 at F300 (5 mm/s), with Z0 at the material surface. Each mark is followed by a separate safe-Z retract before XY travel. The program then stops the spindle, parks at X0 Y0, and pauses with M00. After the recessed screws are fitted, START resumes the spindle and original component machining. This runs independently for each physical sheet in combined and separate-file exports. The [DDCS 4.1 manual](https://www.hlt-cnc.com/uploads/38006/files/DDCS-V4.1-English-manual.pdf) documents M0 as program pause and M5 as spindle stop.

The sheet preview shows the same planned mark positions as the exporter. Clearance checks identify waste areas; they do not establish how many screws are needed to secure a particular material or job.

## Known Limitations

- DXF files are associated but not yet parsed into polygon outlines.
- Auto nesting uses conservative convex machining envelopes. Diagonal bounding-box corners can be reused, but holes and concavities remain reserved. Ambiguous/open geometry falls back to rectangular bounds. Straightening tests major outline edges as well as quarter-turns; nesting is heuristic, not globally optimal or grain-aware. Locked placements remain unchanged. Saved source programs and previously queued jobs are not rewritten.
- Arc preview is currently line-based in SVG; export still preserves transformed arc commands.
- Start/end section detection is conservative; exported jobs use the saved machine start/end blocks and safe Z.
- Automatic sheet preparation requires G21/G90 programs and explicit X/Y with I/J arc geometry; radius-only and implicit-endpoint arcs block export.
- Unsupported G-code constructs are surfaced as warnings or errors rather than guessed.
# Programmatic Jobs API

The account-scoped jobs API accepts item quantities, auto-nests their components, and queues an immutable job for operator review. It generates a sheet-plan/cutting-list PDF, custom-size labels (50 x 25 mm by default), a JSON manifest, and per-sheet G-code. Manage account API keys and review jobs in **Queue**.

See [API reference and deployment instructions](docs/API.md) for authentication, request examples, retry rules, limits, files, and queue transitions.

The optional **18 mm (9 mm holes)** cutting profile uses the 6 mm cutter and
exactly 9 mm-deep fixing holes, while retaining the normal 18 mm through cuts.
See [API instructions](docs/API.md) for the `drillDepthMm: 9` selector.

Plan multiple material batches in automatically saved job tabs. **Cutting Jobs** tracks each physical sheet as waiting, cutting or cut, provides current labels and replacement requests, and offers an explicit **Re-plan waiting sheets** action to fill compatible stock without moving work already cut. See [Cutting Jobs workflow](docs/AT-MACHINE.md).

The optional **TEST 18 mm — 100 mm/s finish, fast peck return** profile (`18-9mm-finish100-fastpeck-test`) retains the 6 mm cutter, 9.2/18.4 mm roughing depths, 3,000 mm/min roughing, 1,200 mm/min ramps and 0.3 mm finishing allowance. Its finishing strokes run at 6,000 mm/min. Blind drills retain 2 mm pecks and 600 mm/min cutting feed, but rapidly return to 0.5 mm above the previous drilled bottom after clearing chips. Travel clearance remains Z20. API generation selects it explicitly with `efficiencyTest: true`, 18 mm thickness, 9 mm drills and `20mm-s-5deg`. Existing profiles and saved NC remain unchanged; regenerate test variants from the source DXFs before selecting this profile.

The **FAST 12 mm (2 passes, 2 mm drills, ramp 20 mm/s at 5 deg)** profile keeps ID `12-2pass-2mm-ramp20-5deg`. It retains 6/12.2 mm cutting passes, 2 mm drill depth, 3,000 mm/min roughing, 1,200 mm/min ramps at 5 degrees, Z20 travel and a 0.3 mm finishing allowance; finishing now runs at 6,000 mm/min, including V2 shared faces. Fast same-hole return applies only where recorded drill-depth overrides require multiple pecks. Other 12 mm presets are unchanged. Saved variants must be regenerated from DXF; previous exports are not modified.

The cutting-job **Skip finishing pass** checkbox defaults off. When enabled, source-verified CAM cuts directly to size with zero finishing allowance and retains the profile depths, holes and tabs. V2 shared slots use the 6 mm cutter width without separate face finishing. Auto-nest again after changing the checkbox; files already exported remain unchanged. The FAST 12 mm 12.4 mm breakthrough preset uses 6.2/12.4 mm contour passes, 2 mm drills, its original 3-degree F600 ramp, and F6000 finishing.
