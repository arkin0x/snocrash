/**
 * Workshop.tsx - the object workshop's shell: the bench full-screen, and the
 * controls in five fixed places on it that never move. ONOSENDAI's workshop
 * (workshop/Workshop.tsx, its workshop redesign, phases 1, 2 and 5; arkinox,
 * 2026-11-14: "the new workbench looks amazing. ship it"), ported 2026-12-15
 * (arkinox: "the menu layout in onosendai's workshop is so much better"),
 * with this app's own parts: the feed, the app's menu and key, and PUBLISH.
 *
 *   1. The top bar (shell/TopBar): the app's menu (or the way back to the
 *      feed), the areas MENU, OBJECT, MOTION, AVATAR and GRID, then PUBLISH.
 *      One row, never wrapped, never hidden.
 *   2. The rail (shell/Rail), left under the top bar: UNDO, REDO, the
 *      grid LEVEL up, its value, and down, then GROUPS (sheets/GroupsSheet,
 *      G; Ctrl+G makes a group of what is held).
 *   3. The view ball (shell/ViewBall), top right: drag it to orbit, tap it
 *      for the view menu.
 *   4. The strip (shell/Strip), over the dock: the tool's options, or with
 *      anything held, the held bar's fixed slots (shell/HeldBar); MORE at
 *      its right end opens everything rarer (sheets/MoreSheet).
 *   5. The dock (shell/Dock), along the bottom: the tools in a fixed order,
 *      then the color in hand, which opens the palette.
 *
 * Each area opens its own sheet (shell/Sheet), one at a time, rising from the
 * bottom over the strip on a phone and standing as a column at the right on a
 * wide screen, never over the dock, the rail or the top bar.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { readCredit } from 'sno-core/feed'
import { importFitFor } from 'sno-core/meshToShard'
import { BUILT_IN } from 'sno-core/snoPalette'
import { importFiles } from '../lib/meshImport'
import { IMPORT_PICKER_ACCEPT } from '../lib/shardZip'
import { useRoute } from '../lib/route'
import { stackedSpots } from '../lib/weld'
import { decodeObjectAddress, useNostr } from '../store/useNostr'
import { routeImport, useShardImport } from '../store/useShardImport'
import { useWorkshop } from '../store/useWorkshop'
import { AnimEditor } from './AnimEditor'
import { Bench } from './Bench'
import { useBenchView } from './benchAxes'
import { Feed } from './Feed'
import { Guard } from './Guard'
import { LoginModal } from './LoginModal'
import { MenuOverlay } from './MenuOverlay'
import { PaletteModal } from './PaletteModal'
import { ZipImport } from './ZipImport'
import { closeAllPopups, closePopup, holding, letGo, popupOpen, typingIn, workshopEscape } from './escape'
import { Dock } from './shell/Dock'
import { Rail } from './shell/Rail'
import { Sheet } from './shell/Sheet'
import { Strip } from './shell/Strip'
import { TopBar, WayOut } from './shell/TopBar'
import { ViewBall } from './shell/ViewBall'
import { MoveHandles } from './shell/MoveHandles'
import { AREA_LABEL, AREA_REGION, isArea, type Area, type SheetKind } from './sheets/areas'
import { AvatarBody } from './sheets/AvatarSheet'
import { GridBody } from './sheets/GridSheet'
import { GroupsBody, GroupsSub, typingDevice } from './sheets/GroupsSheet'
import { MenuBody } from './sheets/MenuSheet'
import { MoreBody } from './sheets/MoreSheet'
import { ShardBody } from './sheets/ShardSheet'

const TOAST_MS = 4000

/** The bodies of the area sheets but MENU's (the workshop's import and paste) and OBJECT's (RETRACT's question). */
const BODY: Record<Exclude<Area, 'menu' | 'shard'>, () => JSX.Element | null> = { grid: GridBody, avatar: AvatarBody, motion: AnimEditor }

const INTRO_KEY = 'onosendai:workshop-intro'

/** The first visit's card: three lines on how an object is made, put away for good with GOT IT. */
function Intro(): JSX.Element | null {
  const [show, setShow] = useState<boolean>(() => { try { return !localStorage.getItem(INTRO_KEY) } catch { return false } })
  if (!show) return null
  const done = (): void => { try { localStorage.setItem(INTRO_KEY, '1') } catch { /* private mode */ } setShow(false) }
  return (
    <div className="workshop__intro" role="note" aria-label="How to make an object">
      <h3 className="workshop__intro-title">MAKE AN OBJECT</h3>
      <ol className="workshop__intro-steps">
        <li><b>STAMP</b> a shape: pick STAMP at the bottom, tap the grid where the ghost shows.</li>
        <li>One finger <b>orbits</b>, or drag the ball at the top right (in SELECT one finger draws a box); two fingers <b>pan</b>. The arrows on the left raise the level to stack things.</li>
        <li><b>PUBLISH</b> sends it to the relays as one event, for anyone to find.</li>
      </ol>
      <button className="workshop__btn workshop__intro-ok" onClick={done}>GOT IT</button>
    </div>
  )
}

/**
 * Why the latest changes are not saved, for as long as they are not: the
 * toast goes after a moment, and this must not (store/workshopStorage.ts).
 */
function StorageWarning(): JSX.Element | null {
  const error = useWorkshop((s) => s.storageError)
  if (!error) return null
  return <div className="ws__storage" role="alert">{error}</div>
}

/** The store's one-line notice, shown for a moment at the top and then gone. */
function Toast(): JSX.Element | null {
  const notice = useWorkshop((s) => s.notice)
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    if (!notice) { setShown(null); return }
    setShown(notice)
    const t = window.setTimeout(() => setShown(null), TOAST_MS)
    return () => window.clearTimeout(t)
  }, [notice])
  if (!shown) return null
  return <div className="ws__toast" role="status">{shown}</div>
}

/**
 * Put the object a /workshop/naddr1... route names on the bench, and keep the
 * address bar honest about what is there.
 *
 * Your own object, still in this browser, opens as itself: a copy of it would
 * be a second object beside the one you published. Anything else opens as a
 * view (useWorkshop viewing), which becomes a copy in your objects the moment
 * it is changed.
 *
 * The other direction: once something else is put on the bench, by picking
 * another object or making a new one, the naddr no longer describes it, so the
 * route quietly becomes /workshop. That is watched as a transition in the
 * store's `address`, from set to cleared, rather than as a value, because at
 * load it is null before the object has resolved and that must not throw the
 * link away.
 */
function useOpenAddress(address: string | null): void {
  useEffect(() => {
    if (!address) return
    let cancelled = false
    void (async () => {
      // A beat, so the app's own start-up (which selects an object) runs first
      // and does not replace the one this link opens.
      await Promise.resolve()
      const n = useNostr.getState()
      const w = useWorkshop.getState()
      const where = decodeObjectAddress(address)
      if (!where) {
        n.say('That link does not point at an object.')
        useRoute.getState().go({ view: 'make', address: null }, { replace: true })
        return
      }
      const own = n.pubkey === where.pubkey
      if (own && w.shards.some((x) => x.id === where.d)) { w.select(where.d, address); return }
      const o = await n.fetchObject(address)
      if (cancelled || !o) return
      // The credit the copy an edit makes will carry: someone else's object
      // credits them, as REMIX does; your own keeps the credit it was
      // published with, which the model read back from the event does not
      // carry (review of parity #35).
      const mine = o.pubkey === useNostr.getState().pubkey
      const credit = mine ? readCredit(o.event.tags) ?? undefined : { address: o.address, relay: o.seen?.[0] }
      w.view(o.shard, { d: o.d, own: mine, address, credit })
    })()
    return () => { cancelled = true }
  }, [address])

  useEffect(() => useWorkshop.subscribe((next, prev) => {
    const r = useRoute.getState().route
    if (prev.address && !next.address && r.view === 'make' && r.address) {
      useRoute.getState().go({ view: 'make', address: null }, { replace: true })
    }
  }), [])
}

/**
 * Measures what the fixed places and an open sheet cover of the bench, from
 * the top and from the bottom (or, for a sheet standing as a column at the
 * right, from the right), and hands it to the bench to frame the object in
 * what is left (benchAxes BenchInsets, Bench Framer). Measured again whenever
 * any of them changes size, the window does, or a sheet comes or goes.
 * ONOSENDAI's useBenchInsets, without its tutorial card and SET EYE.
 */
function useBenchInsets(root: React.RefObject<HTMLDivElement>, sheet: SheetKind | null, picker: boolean, open: boolean, making: boolean, hasShard: boolean): void {
  useLayoutEffect(() => {
    const el = root.current
    if (!open || !making || !el || typeof ResizeObserver === 'undefined') return
    const measure = (): void => {
      const box = el.getBoundingClientRect()
      const top = el.querySelector('.ws__topbar')?.getBoundingClientRect().bottom ?? box.top
      const strip = el.querySelector('.ws__strip')?.getBoundingClientRect().top ?? box.bottom
      // A sheet is a sheet over the bottom, or (landscape phone, desktop) a
      // column at the right, which covers the side and not the bottom: told
      // apart by where the CSS fixes it.
      const sheetEl = el.querySelector('.ws__sheet')
      const sheetBox = sheetEl?.getBoundingClientRect()
      const side = !!sheetEl && getComputedStyle(sheetEl).position === 'fixed'
      const edge = (!side && sheetBox ? sheetBox.top : undefined) ?? strip
      const right = side && sheetBox ? Math.max(0, Math.round(box.right - sheetBox.left)) : 0
      const insets = { top: Math.max(0, Math.round(top - box.top)), bottom: Math.max(0, Math.round(box.bottom - edge)), rest: Math.max(0, Math.round(box.bottom - strip)), right }
      const now = useBenchView.getState().insets
      if (now.top !== insets.top || now.bottom !== insets.bottom || now.rest !== insets.rest || now.right !== insets.right) useBenchView.setState({ insets })
    }
    const ro = new ResizeObserver(measure)
    for (const sel of ['.ws__topbar', '.ws__bottom', '.ws__sheet']) { const n = el.querySelector(sel); if (n) ro.observe(n) }
    window.addEventListener('resize', measure)
    measure()
    return () => { ro.disconnect(); window.removeEventListener('resize', measure) }
  // hasShard: a sheet that only draws with an object open (MENU) mounts when the object arrives, and is measured then (review of #66).
  }, [root, sheet, picker, open, making, hasShard])
  // Shut, or on the feed, the bench frames nothing: the next opening starts from the middle.
  useEffect(() => { if (!open || !making) useBenchView.setState({ insets: { top: 0, bottom: 0, rest: 0, right: 0 } }) }, [open, making])
}

export function Workshop(): JSX.Element | null {
  const open = useWorkshop((s) => s.open)
  const shard = useWorkshop((s) => s.current())
  // WELD's count, shown on MORE while points stand on one another.
  const stacked = useMemo(() => (shard ? stackedSpots(shard).spots : 0), [shard])
  // The one sheet that is open, if any: an area, or MORE.
  const [sheet, setSheet] = useState<SheetKind | null>(null)
  const area = isArea(sheet) ? sheet : null
  // The palette, opened from the color in hand: a sheet of its own (PaletteModal), never with another.
  const [pickerOpen, setPickerOpen] = useState(false)
  const retracting = useNostr((s) => s.retracting)
  const nostrNotice = useNostr((s) => s.notice)
  // Where you are is the address bar's business (lib/route), so a link can
  // land on the feed or on one object, and the phone's back gesture works.
  const route = useRoute((s) => s.route)
  const go = useRoute((s) => s.go)
  const view: 'make' | 'feed' = route.view
  const openedAddress = route.view === 'make' ? route.address : null
  const setView = (v: 'make' | 'feed'): void => go(v === 'feed' ? { view: 'feed' } : { view: 'make', address: null })
  useOpenAddress(openedAddress)
  // The bench frames the object clear of the bars and an open sheet.
  const root = useRef<HTMLDivElement>(null)
  useBenchInsets(root, sheet, pickerOpen, open, view === 'make', !!shard)
  // Choosing an object for OBJECT lasts only while the feed is open for it:
  // back on the bench by any road, a later tap on a tile opens it again.
  useEffect(() => { if (view === 'make' && useWorkshop.getState().picking) useWorkshop.getState().setPicking(false) }, [view])
  const [loginOpen, setLoginOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // RETRACT asks first (OBJECT's sheet), so the asking is state here, where
  // Esc can answer it; the yes goes to the store (ONOSENDAI's split). It goes
  // with the object, the view and the sheet it was asked in, and with the
  // workshop itself (review of parity #36).
  const [retractAsk, setRetractAsk] = useState<string | null>(null)
  const asking = retractAsk !== null && retractAsk === shard?.id
  // One place things are said: publishing speaks through the workshop's toast
  // rather than opening a second channel beside it.
  useEffect(() => {
    if (nostrNotice) { useWorkshop.setState({ notice: nostrNotice }); useNostr.getState().say(null) }
  }, [nostrNotice])
  // The view ball's menu, shut by a tap anywhere else, and by a sheet rising.
  const [viewOpen, setViewOpen] = useState(false)
  useEffect(() => { if (sheet || pickerOpen) setViewOpen(false) }, [sheet, pickerOpen])
  useEffect(() => {
    if (!viewOpen) return
    const shut = (e: PointerEvent): void => {
      const el = e.target as HTMLElement | null
      if (el?.closest('.ws__view')) return
      setViewOpen(false)
    }
    document.addEventListener('pointerdown', shut, true)
    return () => document.removeEventListener('pointerdown', shut, true)
  }, [viewOpen])
  useEffect(() => { setRetractAsk(null) }, [shard?.id, view, sheet, open])
  // Off to the feed, nothing stays open for the way back but what is held.
  useEffect(() => { if (view !== 'make') { setSheet(null); setViewOpen(false); setPickerOpen(false) } }, [view])
  // MENU's paste box, kept here so it survives MENU closing and opening.
  const [paste, setPaste] = useState<{ open: boolean; text: string }>({ open: false, text: '' })
  // IMPORT: the file input it opens, whether a file is being read, and
  // whether files are being dragged over the workshop.
  const fileInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState(false)
  const [dropping, setDropping] = useState(false)
  // Esc, in ONOSENDAI's order (escape.ts): the import's list, the palette
  // sheet (which folds itself, its own confirmations first), a confirmation,
  // the key, the app's menu; then on the bench a question on the strip, the
  // open sheet, the view menu, and what is in hand. Never the workshop itself.
  const escape = useRef<(typing: boolean) => void>(() => {})
  escape.current = (typing) => {
    const imp = useShardImport.getState()
    const step = workshopEscape({
      importing: imp.open, importBusy: imp.phase === 'running' || imp.ran,
      sheet: pickerOpen, confirm: asking, confirmBusy: retracting,
      login: loginOpen, loginBusy: useNostr.getState().loggingIn, menu: menuOpen,
      making: view === 'make', typing,
      popup: popupOpen(), panel: sheet !== null, viewOpen, holding: holding(),
    })
    if (step === 'import') imp.close()
    else if (step === 'confirm') setRetractAsk(null)
    else if (step === 'login') setLoginOpen(false)
    else if (step === 'menu') setMenuOpen(false)
    else if (step === 'popup') closePopup()
    else if (step === 'panel') setSheet(null)
    else if (step === 'view') setViewOpen(false)
    else if (step === 'selection') letGo()
  }
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => { if (e.code === 'Escape') escape.current(typingIn(e.target)) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  // GROUPS (sheets/GroupsSheet): a group made from outside the sheet (Ctrl+G,
  // MORE's NEW GROUP), handed to it to glow and, with a keyboard, to be named
  // at once. LOOK holds nothing and shows every group, so it puts GROUPS away.
  const [made, setMade] = useState<{ id: string; rename: boolean } | null>(null)
  const madeSeen = useCallback(() => setMade(null), [])
  const look = useWorkshop((s) => s.tool === 'view')
  useEffect(() => { if (look) setSheet((cur) => (cur === 'groups' ? null : cur)) }, [look])
  const groupMade = useCallback((id: string | null): void => {
    if (!id) return
    closeAllPopups()
    setPickerOpen(false)
    setSheet('groups')
    setMade({ id, rename: typingDevice() })
  }, [])
  // G opens and closes GROUPS; Ctrl+G (Cmd+G) makes a group of what is held
  // and opens it. The bench keys' guards: not while typing, not over a
  // question, not in LOOK, only on the bench. With nothing held, createGroup
  // says so itself.
  const pickerUp = useRef(false)
  pickerUp.current = pickerOpen
  useEffect(() => {
    if (!open || view !== 'make') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.code !== 'KeyG' || e.altKey || e.shiftKey || e.repeat) return
      if (typingIn(e.target)) return
      // Ctrl+G is find-next in Chrome and Firefox: never that here, whatever else happens.
      if (e.ctrlKey || e.metaKey) e.preventDefault()
      // A question on screen (DELETE CONTENTS, any confirmation) keeps the keys.
      if (document.querySelector('[aria-modal="true"]')) return
      const ws = useWorkshop.getState()
      if (ws.tool === 'view') return
      if (e.ctrlKey || e.metaKey) { groupMade(ws.createGroup()); return }
      // Not over the palette: G never throws away a choice half made.
      if (pickerUp.current) return
      closeAllPopups()
      setSheet((cur) => (cur === 'groups' ? null : 'groups'))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, view, groupMade])
  // Every hook above this line, none below it: the early return that follows
  // changes which hooks run, and React counts them (ONOSENDAI, 2026-09-24).

  if (!open) return null
  const w = useWorkshop.getState
  const say = (notice: string): void => {
    // The toast shows when the notice changes: the same words a second time
    // (a second try at the same file) are cleared first, so they show again.
    if (useWorkshop.getState().notice !== notice) { useWorkshop.setState({ notice }); return }
    useWorkshop.setState({ notice: null })
    window.setTimeout(() => useWorkshop.setState({ notice }), 0)
  }
  const closeSheet = (): void => setSheet(null)
  // One sheet at a time: an area or MORE puts the palette away, and the palette puts them away.
  const toggle = (s: SheetKind): void => { closeAllPopups(); setPickerOpen(false); setSheet((cur) => (cur === s ? null : s)) }
  // The view menu and a sheet are never up together: Esc closes one at a time, in sight.
  const toggleView = (): void => { if (!viewOpen) { setSheet(null); setPickerOpen(false) } setViewOpen(!viewOpen) }
  const tapColor = (): void => { if (pickerOpen) { setPickerOpen(false); return } closeAllPopups(); setSheet(null); setPickerOpen(true) }

  /**
   * IMPORT: a 3D file picked or dropped, read off the main thread
   * (lib/meshImport), fitted to half this object's grid (sno-core
   * importFitFor) with its lowest point on the working plane, and put down
   * selected, one UNDO from gone. In an empty object it becomes the object.
   * The line it leaves says what happened, simplified or not. A zip, or a
   * .json SNO object (with whatever was picked beside it), goes to bulk
   * import instead (store/useShardImport routeImport). A drop on the feed
   * opens the bench first.
   */
  const importFromFiles = async (list: FileList | File[] | null): Promise<void> => {
    const files = list ? Array.from(list) : []
    // Nothing picked: the picker was closed, and there is nothing to say.
    if (!files.length) return
    // While the import's list is open, a drop on it (React carries a portal's events here) changes nothing.
    if (useShardImport.getState().open) return
    if (importing) { say('Still reading the last import. Try again in a moment.'); return }
    if (view !== 'make') setView('make')
    // READING from the moment the files are sniffed, so a second pick or drop meanwhile is not a second import.
    setImporting(true)
    try {
      const route = await routeImport(files)
      // A zip, or an SNO object (a .json or .sno.json), is bulk import: every shard file a new object of yours (ZipImport).
      if (route.to === 'none') { say(route.error); return }
      if (route.to === 'zip') { void useShardImport.getState().openZip(route.file); return }
      if (route.to === 'shards') { void useShardImport.getState().openFiles(route.files); return }
      // Sized and colored for the shard it lands in (target), not the copy on
      // view: your own object can differ from what the relay returned.
      const s = w().target()
      if (!s) { say('Open an object first, then import into it.'); return }
      say(`Reading ${files.find((f) => !/\.(mtl|bin)$/i.test(f.name))?.name ?? files[0].name}…`)
      const res = await importFiles(files, { fit: importFitFor(s.extent), unit: s.unit, palette: s.palette ?? BUILT_IN, color: w().color })
      if (!res.ok) { say(res.error); return }
      w().insertImport(res.shard, `${res.report.summary}.`)
    } finally {
      setImporting(false)
    }
  }
  const draggingFiles = (e: React.DragEvent): boolean => Array.from(e.dataTransfer.types).includes('Files')

  const making = view === 'make'
  const Body = area && area !== 'menu' && area !== 'shard' ? BODY[area] : null

  return (
    <div
      ref={root}
      className="workshop"
      role="dialog"
      aria-label="Object workshop"
      onDragOver={(e) => { if (!draggingFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (!dropping) setDropping(true) }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false) }}
      onDrop={(e) => { if (!draggingFiles(e)) return; e.preventDefault(); setDropping(false); void importFromFiles(e.dataTransfer.files) }}
    >
      <div className="workshop__bench">
        {making
          ? <Bench />
          : (
            <Guard where="the feed" fallback={(retry) => <p className="empty">The feed could not be drawn. <button className="btn" onClick={retry}>TRY AGAIN</button></p>}>
              <Feed onOpen={() => setView('make')} />
            </Guard>
          )}
      </div>
      {/* IMPORT's picker, kept mounted so a sheet closing cannot drop its answer. */}
      <input ref={fileInput} type="file" accept={IMPORT_PICKER_ACCEPT} multiple hidden aria-hidden tabIndex={-1} onChange={(e) => { const list = e.currentTarget.files; void importFromFiles(list ? Array.from(list) : null); e.currentTarget.value = '' }} />
      {dropping && <div className="workshop__drop" aria-hidden>DROP TO IMPORT</div>}
      {/* A zip of objects, or a .json SNO object, picked or dropped: the list to review, then each one a new object of yours. */}
      <ZipImport />
      {making && <Intro />}
      <Toast />
      <StorageWarning />
      {loginOpen && <LoginModal onClose={() => setLoginOpen(false)} />}
      {menuOpen && <MenuOverlay view={view} setView={setView} onClose={() => setMenuOpen(false)} onLogin={() => setLoginOpen(true)} />}

      {making
        ? <TopBar open={area} onArea={toggle} menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} backToFeed={openedAddress !== null} />
        : (
          // On the feed only the app's menu stays, the way back out.
          <header className="ws__topbar ws__topbar--feed" role="toolbar" aria-label="Feed">
            <WayOut menuOpen={menuOpen} onMenu={() => setMenuOpen(true)} backToFeed={false} />
          </header>
        )}
      {making && <Rail groupsOpen={sheet === 'groups'} onGroups={() => toggle('groups')} />}
      {making && <ViewBall open={viewOpen} onToggle={toggleView} onClose={() => setViewOpen(false)} />}
      {/* The move handles, on what is held, in any tool but LOOK. */}
      {making && <MoveHandles />}

      {making && (
        <div className="ws__bottom">
          {area === 'menu' && shard && (
            <Sheet name={AREA_REGION.menu} title={AREA_LABEL.menu} sub={shard.name} onClose={closeSheet}>
              <MenuBody currentId={shard.id} onOpen={closeSheet} onImport={() => fileInput.current?.click()} importing={importing} paste={paste} setPaste={setPaste} say={say} />
            </Sheet>
          )}
          {area === 'shard' && shard && (
            <Sheet name={AREA_REGION.shard} title={AREA_LABEL.shard} sub={shard.name} onClose={closeSheet}>
              <ShardBody retractAsk={retractAsk} setRetractAsk={setRetractAsk} />
            </Sheet>
          )}
          {area && Body && shard && (
            <Sheet name={AREA_REGION[area]} title={AREA_LABEL[area]} sub={shard.name} onClose={closeSheet}>
              <Body />
            </Sheet>
          )}
          {sheet === 'more' && (
            <Sheet name="More" title="MORE" sub={shard?.name} onClose={closeSheet}>
              <MoreBody onNewGroup={groupMade} />
            </Sheet>
          )}
          {/* GROUPS stands on the strip (phone upright), so the held bar stays in sight under it. */}
          {sheet === 'groups' && shard && (
            <Sheet name="Groups" title="GROUPS" sub={<GroupsSub />} className="ws__sheet--onstrip" onClose={closeSheet}>
              <GroupsBody made={made} onMadeSeen={madeSeen} />
            </Sheet>
          )}
          {pickerOpen && <PaletteModal onClose={() => setPickerOpen(false)} />}
          <Strip onMore={() => toggle('more')} moreBadge={stacked} />
          <Dock onColor={tapColor} colorOpen={pickerOpen} />
        </div>
      )}
    </div>
  )
}
