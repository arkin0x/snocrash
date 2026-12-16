/**
 * Bench.tsx — the workshop's 3D view.
 *
 * A grid at the current level, the shard drawn live in its mode, a handle on
 * every point, and a ghost of what the next tap would make. Taps do the work:
 * on the grid, STAMP lands a shape and ADD a vertex at the snapped point; on
 * a handle, SELECT picks it and FACE collects it; on a face, FACE selects it
 * and its corners, so the pad moves and turns it and DELETE can take it.
 * Dragging orbits on every tool but SELECT, and the orbit ball at the bottom
 * right orbits on every tool. In SELECT a drag is the box instead (arkinox,
 * 2026-10-10, ported from ONOSENDAI): each box adds the points inside it, so
 * several little boxes build a selection, and INVERT makes taps and boxes
 * take away. In SELECT and FACE nothing on the bench deselects by itself: a
 * tap on empty space is nothing, and DESELECT, the pad's hub and Esc let go.
 * In VIEW a tap on empty space lets go, since VIEW has none of those rows.
 * R3F reports how far the pointer travelled between down and up, and the
 * bench compares that with a dead zone that depends on what pressed
 * (deadZone.ts): wide for a finger or a pen, narrow for a mouse. Inside the
 * zone the orbit is held still and a lift is a tap, so a thumb that rolls
 * still picks the point it pressed; past it, the drag is an orbit from there.
 *
 * The ghost is the aim. A mouse hovers it into place; a finger presses and
 * slides it; either way you see where the thing will land before it lands,
 * which on a grid seen in perspective is the difference between placing and
 * guessing.
 */

import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AdditiveBlending, BufferGeometry, DoubleSide, EdgesGeometry, Float32BufferAttribute, Group, IcosahedronGeometry, Line, LineBasicMaterial, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, SphereGeometry, Vector3 } from 'three'
import { partMatrix } from 'sno-core/parts'
import { animOf, hasAnim } from 'sno-core/anim'
import type { ClockReading } from 'sno-core/animClock'
import { cycleSeconds } from 'sno-core/animEdit'
import { AnimClock, reducedMotionNow } from '../scene/animMotion'
import { useAnimPreview } from '../store/animPreview'
import { useNostr } from '../store/useNostr'
import { ACCENT, BG, WARN } from '../lib/palette'
import { glowTexture } from '../lib/glow'
import { GRID_HALF, TICKS_PER_UNIT, centroid, pointKey, rgbToHex, ticksOf, toRender, type Ref } from 'sno-core/shards'
import { BenchGrid } from './benchGrid'
import { BASE_FAR, BASE_NEAR, clipPlanes, fitDistance, gridReach, gridSphere, minDistanceFor, nextMaxDistance, nextMinDistance, reachFor, reachRadius, shardSphere, type Sphere } from './benchReach'
import { VIEW_DIRS, benchAxes, benchPose, frameOffset, frameZoom, nudgeFor, orbitOffset, reportHandles, planeAfter, sameAxes, setOrbitSink, useBenchView, type NudgeName } from './benchAxes'
import { useResolved } from '../lib/parts'
import { useBenchResolved } from '../store/heldSize'
import { landing, preview, type WorkPlane } from 'sno-core/stamps'
import { ShardMesh, faceOfHit } from '../scene/ShardMesh'
import { OVERLAY_ORDER } from '../scene/shardFaces'
import { ShardLights } from '../scene/shardLight'
import { hiddenIn, nextSelection, useWorkshop, type Tool } from '../store/useWorkshop'
import { hiddenSets, hiddenView } from '../lib/shardGroups'
import { Hold, noteGesture, tapSlop } from './deadZone'
import { HandleDots, dotCapacity, dotRadiusPx, perPixelAt1 } from './handleDots'
import { toolForKey } from './shell/Dock'
import { EYE_LABEL_OPACITY, EYE_LABEL_PX, eyeLabel, eyeMark, eyeMarkShown } from './eyeMark'

type P3 = [number, number, number]

/** The grid point a pointer over the plane means, at the level the store says. */
/**
 * The bench point (render units) to the nearest snap step, in model ticks, on
 * the current level. Model +Z is render -Z (shards.ts toRender), so the tap's
 * render z comes back negated.
 */
function snap(p: Vector3, level: number, step: number, plane: WorkPlane): P3 {
  const q = (v: number): number => Math.round((v * TICKS_PER_UNIT) / step) * step
  // The two coordinates in the plane snap; the one along its normal is the level.
  if (plane === 0) return [level, q(p.y), -q(p.z)]
  if (plane === 2) return [q(p.x), q(p.y), level]
  return [q(p.x), level, -q(p.z)]
}
/** Where the camera sits from its target when sent home: the bench's opening view. */
const HOME: P3 = [10, 9, 12]
/** Ticks to render units, one axis (for Y, which is not mirrored). */
const U = (t: number): number => t / TICKS_PER_UNIT
/** A model position as the bench draws it. */
const UP = toRender

/**
 * You, to scale, at the grid's centre. An avatar is one gibson wide, and a
 * grid unit is 2^multiplier gibsons, so this is the body the shard is being
 * built around: a whole unit at multiplier 0, a speck at 2^10, gone by 2^20,
 * which is the point. White, as another identity is drawn in the world.
 */
function ScaleAvatar(): JSX.Element {
  const unit = useWorkshop((s) => s.current()?.unit ?? 0)
  const geometry = useMemo(() => new EdgesGeometry(new IcosahedronGeometry(0.5, 1)), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  const k = Math.pow(2, -unit)
  return (
    <lineSegments geometry={geometry} scale={k} frustumCulled={false}>
      <lineBasicMaterial color="#ffffff" transparent opacity={0.85} toneMapped={false} />
    </lineSegments>
  )
}

/**
 * Whether a press on the bench has become a drag: true once the pointer has
 * left the press's dead zone (deadZone.ts), false again when it lifts. A tap
 * never sets it, so the eye marker does not flicker on every tap.
 */
function useBenchDragging(): boolean {
  const gl = useThree((s) => s.gl)
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    const canvas = gl.domElement
    let start: { x: number; y: number } | null = null
    const down = (e: PointerEvent): void => { start = { x: e.clientX, y: e.clientY } }
    const move = (e: PointerEvent): void => {
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > tapSlop()) { start = null; setDragging(true) }
    }
    const up = (): void => { start = null; setDragging(false) }
    canvas.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      canvas.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [gl])
  return dragging
}

/**
 * The object's avatar eye (DECK-0003 §1.17), while FIRST-PERSON EYE is on:
 * where a viewer wearing this object would look from, its chosen `eye` or
 * the automatic one, labelled CHOSEN or AUTO (eyeMark.ts). Half opaque, on
 * top of the shard and the same size at every zoom, as a handle is; gone
 * during a drag and while the object moves (eyeMarkShown). Nothing edits it.
 */
function EyeMark({ moving }: { moving: boolean }): JSX.Element | null {
  const on = useWorkshop((s) => s.showEye)
  const shard = useWorkshop((s) => s.current())
  const dragging = useBenchDragging()
  const shown = eyeMarkShown({ on, shard, dragging, moving: moving && !!shard && hasAnim(shard) })
  const mark = useMemo(() => (shard ? eyeMark(shard) : null), [shard])
  const label = shown && mark ? eyeLabel(mark.word) : null
  if (!mark || !label) return null
  return (
    <ScreenScale position={mark.at}>
      <sprite scale={[label.width, EYE_LABEL_PX, 1]} center-x={label.anchor} center-y={0.5} renderOrder={OVERLAY_ORDER}>
        <spriteMaterial map={label.texture} transparent opacity={EYE_LABEL_OPACITY} depthTest={false} depthWrite={false} toneMapped={false} />
      </sprite>
    </ScreenScale>
  )
}

/**
 * The axes, in the compass's colors: X red, Y green, Z blue. Not three's own
 * helper, whose blue points along render +Z: cyberspace +Z is drawn along
 * render -Z here as in the world, so the blue arrow goes that way.
 */
function BenchAxes({ reach }: { reach: number }): JSX.Element {
  const geometry = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, reach, 0, 0, 0, 0, 0, 0, reach, 0, 0, 0, 0, 0, 0, -reach], 3))
    g.setAttribute('color', new Float32BufferAttribute([1, 0.2, 0.2, 1, 0.2, 0.2, 0.2, 1, 0.2, 0.2, 1, 0.2, 0.2, 0.4, 1, 0.2, 0.4, 1], 3))
    return g
  }, [reach])
  useEffect(() => () => geometry.dispose(), [geometry])
  // A hair above the grid plane, or the grid's centre lines draw over the red and blue.
  return (
    <lineSegments geometry={geometry} position={[0, 0.004, 0]} frustumCulled={false}>
      <lineBasicMaterial vertexColors toneMapped={false} />
    </lineSegments>
  )
}

function Grid(): JSX.Element {
  const level = useWorkshop((s) => s.level)
  const plane = useWorkshop((s) => s.plane)
  const division = useWorkshop((s) => s.division)
  const extent = useWorkshop((s) => s.current()?.extent ?? GRID_HALF)
  const tool = useWorkshop((s) => s.tool)
  const places = tool === 'add' || tool === 'stamp'
  // One quad and a shader, whatever the division and the extent (benchGrid.ts).
  const grid = useMemo(() => new BenchGrid(), [])
  useEffect(() => () => grid.dispose(), [grid])
  useLayoutEffect(() => { grid.set(extent, division) }, [grid, extent, division])

  const onClick = (e: ThreeEvent<MouseEvent>): void => {
    if (e.delta > tapSlop()) return
    e.stopPropagation()
    // Read the store at tap time rather than from the render closure: a level
    // changed a moment ago must apply to this tap even if the bench has not
    // re-rendered yet.
    const w = useWorkshop.getState()
    const at = snap(e.point, w.level, w.step(), w.plane)
    if (w.tool === 'stamp') { if (w.stampMode === 'object') w.placeObject(at); else w.placeStamp(at) }
    else w.addVertex(at)
  }

  const onMove = (e: ThreeEvent<PointerEvent>): void => {
    const w = useWorkshop.getState()
    w.setAim(snap(e.point, w.level, w.step(), w.plane))
  }

  // A finger lifts and the ghost goes with it; a mouse keeps hovering.
  const onUp = (e: ThreeEvent<PointerEvent>): void => {
    if (e.pointerType !== 'mouse') useWorkshop.getState().setAim(null)
  }

  // The grid is drawn on the floor and turned to its plane: a quarter about Z
  // to face +X, a quarter about X to face +Z (render -Z is model +Z, so the
  // level along model Z sits at render -level).
  const position: P3 = plane === 0 ? [U(level), 0, 0] : plane === 2 ? [0, 0, -U(level)] : [0, U(level), 0]
  const rotation: P3 = plane === 0 ? [0, 0, -Math.PI / 2] : plane === 2 ? [Math.PI / 2, 0, 0] : [0, 0, 0]
  return (
    <group position={position} rotation={rotation}>
      {/* The visible lattice: a line for every unit and every division of one, so what you tap is what you get. */}
      <primitive object={grid.mesh} />
      {/*
        The surface taps land on, in the placing tools only. In select and face
        mode it carries no handler at all, so the raycaster ignores it: a raised
        grid plane must not sit in front of the vertex handles and swallow the
        taps meant for them. A tap on empty space there is nothing at all
        (arkinox, 2026-10-10: it used to deselect, and on a phone it kept doing
        so by accident).
      */}
      {places && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} onClick={onClick} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => useWorkshop.getState().setAim(null)}>
          <planeGeometry key={extent} args={[extent * 2 + 1, extent * 2 + 1]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}

/** What the next tap would make, drawn faint where it would land. */
function Ghost(): JSX.Element | null {
  const aim = useWorkshop((s) => s.aim)
  const tool = useWorkshop((s) => s.tool)
  const kind = useWorkshop((s) => s.stampKind)
  const size = useWorkshop((s) => s.stampSize)
  const facing = useWorkshop((s) => s.stampFacing)
  const color = useWorkshop((s) => s.color)
  const plane = useWorkshop((s) => s.plane)
  const mode = useWorkshop((s) => s.stampMode)
  const object = useWorkshop((s) => s.stampObject)
  const unit = useWorkshop((s) => s.current()?.unit ?? 0)
  // Built once per shape, color and plane; the aim only moves it. Built per cell, the
  // ghost cost a fresh geometry every time the pointer crossed a grid line.
  const model = useMemo(() => (tool === 'stamp' && mode === 'shape' ? preview(kind, size, facing, color, plane) : null), [tool, mode, kind, size, facing, color, plane])
  const extent = useWorkshop((s) => s.current()?.extent ?? GRID_HALF)
  if (!aim) return null
  if (tool === 'stamp' && mode === 'object') {
    if (!object) return null
    // Through the same placement a tap would make (store placeObject), so the
    // ghost is exactly where and how the object will stand.
    const m = new Matrix4().fromArray(partMatrix({ ref: 0, at: aim, turn: [0, (90 * facing) % 360, 0], step: 0 }, unit, object.shard.unit))
    return (
      <group matrix={m} matrixAutoUpdate={false}>
        <ShardMesh shard={object.shard} ghost still />
      </group>
    )
  }
  if (tool === 'add') return <GhostDot at={UP(aim)} color={rgbToHex(color)} />
  if (!model) return null
  return (
    <group position={UP(landing(kind, size, facing, aim, extent, plane))}>
      <ShardMesh shard={model} ghost />
    </group>
  )
}

/**
 * ADD's aim: the point the next tap makes, drawn faint where it lands. Sized
 * on screen like a handle, a quarter of one division cell round between
 * DOT_MIN_PX and GHOST_R (handleDots dotRadiusPx). It was a ball 0.1 units
 * round in the world, twelve 1/120 cells, which close in at that division
 * filled the screen (ONOSENDAI, arkinox 2026-11-29; review of #66). Now at
 * 1/120 it sits inside its own cell, and at a whole unit it is a little
 * bigger than a selected point, so the aim reads as the aim.
 */
const GHOST_R = 8
function GhostDot({ at, color }: { at: [number, number, number]; color: string }): JSX.Element {
  const ref = useRef<Mesh>(null)
  const division = useWorkshop((s) => s.division)
  useFrame((state) => {
    const m = ref.current
    if (!m) return
    const cam = state.camera as PerspectiveCamera
    // World units per CSS pixel where the aim is, then the radius that holds its pixels there.
    const perPixel = Math.max(1e-5, cam.position.distanceTo(m.position) * perPixelAt1(cam.fov, fieldHeight(cam, state.size.height)))
    m.scale.setScalar(perPixel * dotRadiusPx(1 / division / perPixel, GHOST_R))
  })
  return (
    <mesh ref={ref} position={at} renderOrder={OVERLAY_ORDER} scale={1e-5}>
      <sphereGeometry args={[1, 12, 12]} />
      <meshBasicMaterial color={color} transparent opacity={0.5} toneMapped={false} depthWrite={false} />
    </mesh>
  )
}

/**
 * Handle sizes in CSS pixels, not bench units.
 *
 * Each handle sits in a group scaled by its own distance from the camera
 * (`ScreenScale`), so a radius of 1 draws one pixel across whatever the zoom.
 * That is the whole point: a ball sized in the world is a good target when you
 * are looking at the whole shard and a screenful when you lean in to place two
 * points inside one gibson. Constant on screen, it is the same target at every
 * zoom, and zooming in spreads the points apart underneath it, which is what
 * makes close work possible.
 */
const DOT_R = 4.25
const DOT_ON_R = 6
const HALO_PX = 26
const RING_R = 11
const RING_OUT = 13
/**
 * The finger target, in CSS pixels of radius (the handle holds its size on
 * screen). Bigger than the dot everywhere. In ADD it is small, because a tap
 * beside a point means the plane, and places another point near it. In FACE
 * it is the largest of all: the corner is the thing being aimed at, three or
 * four times in a row, and at 5.5 it was the same eleven pixel circle as ADD,
 * which made joining corners into a face a matter of luck on a phone. A tap
 * on a drawn face away from its corners still selects the face.
 */
const HIT_R = 12
const HIT_FACE_R = 16
const HIT_NARROW_R = 5.5
/** Every hit target's material: never drawn, never compiled, one for all of them. */
const HIT_MATERIAL = new MeshBasicMaterial()
function hitRadiusFor(tool: Tool): number {
  if (tool === 'add') return HIT_NARROW_R
  if (tool === 'face') return HIT_FACE_R
  return HIT_R
}

/**
 * A group that holds its size on screen: scaled by its distance from the camera
 * and the view's pixels per world unit, so its children's units are CSS pixels.
 */
function ScreenScale({ position, children }: { position: [number, number, number]; children: React.ReactNode }): JSX.Element {
  const ref = useRef<Group>(null)
  useFrame((state) => {
    const g = ref.current
    if (!g) return
    const cam = state.camera as PerspectiveCamera
    const perPixel = 2 * Math.tan((cam.fov * Math.PI) / 360) / fieldHeight(cam, state.size.height)
    g.scale.setScalar(Math.max(1e-5, cam.position.distanceTo(g.position) * perPixel))
  })
  return <group ref={ref} position={position}>{children}</group>
}

/**
 * One handle per point. Several vertices can share a point once stamps have
 * landed on each other; they read and act as one, so they draw as one.
 *
 * The dots are drawn together, as one object (handleDots.ts): one a point,
 * each a mesh of its own beside a drawn hit sphere, was 3,462 objects in
 * three's render loop every frame for a 1,731 point Basilica nave, and over
 * a gigabyte of garbage a minute at 144 Hz (arkinox, 2026-10-23). The hit
 * targets are still one per point, so a tap knows its point, but they are
 * invisible: the raycaster finds them and the renderer skips them. They share
 * one geometry and one material. A selected or picked point keeps its halo
 * and ring as before; there are few of those.
 */
/**
 * GROUPS' HIDE: the shard as the bench draws it with the hidden groups left
 * out, and the way back from each drawn face and placed object to the
 * shard's own index (lib/shardGroups hiddenView). Null when nothing is hidden,
 * and in LOOK, which shows the shard as the world will: every group drawn.
 */
function useDrawnShard(): ReturnType<typeof hiddenView> {
  const shard = useWorkshop((s) => s.current())
  const look = useWorkshop((s) => s.tool === 'view')
  const hiddenKeys = useWorkshop((s) => s.hiddenGroups)
  return useMemo(() => (shard && !look ? hiddenView(shard, hiddenSets(shard, hiddenIn(hiddenKeys, shard))) : null), [shard, hiddenKeys, look])
}

function Handles(): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  const selection = useWorkshop((s) => s.selection)
  const facePick = useWorkshop((s) => s.facePick)
  const tool = useWorkshop((s) => s.tool)
  const previewing = useAnimPreview((s) => s.on)
  const scrubbed = useAnimPreview((s) => s.scrub !== null)
  const chosen = useMemo(() => new Set(selection), [selection])
  // GROUPS' HIDE: a spot whose every vertex is hidden has no dot; a stack with
  // one shown keeps its dot, shown vertex first, and what is hidden of it is
  // never taken (useWorkshop's hidden-never-held rule). LOOK hides nothing.
  const hiddenKeys = useWorkshop((s) => s.hiddenGroups)
  const hiddenVerts = useMemo(() => (shard && tool !== 'view' ? hiddenSets(shard, hiddenIn(hiddenKeys, shard))?.vertices ?? null : null), [shard, hiddenKeys, tool])
  const drawnShard = useDrawnShard()
  const groups = useMemo(() => {
    const m = new Map<string, number[]>()
    shard?.vertices.forEach((v, i) => { const k = pointKey(ticksOf(v)); m.set(k, [...(m.get(k) ?? []), i]) })
    const all = [...m.values()]
    return hiddenVerts ? all.filter((g) => g.some((i) => !hiddenVerts.has(i))).map((g) => [...g.filter((i) => !hiddenVerts.has(i)), ...g.filter((i) => hiddenVerts.has(i))]) : all
  }, [shard?.vertices, hiddenVerts])
  const hitRadius = hitRadiusFor(tool)
  const hitGeometry = useMemo(() => new SphereGeometry(hitRadius, 10, 10), [hitRadius])
  useEffect(() => () => hitGeometry.dispose(), [hitGeometry])
  // Made again only when the points outgrow it, so placing points one by one does not make one each time.
  const capacity = dotCapacity(groups.length)
  const dots = useMemo(() => new HandleDots(capacity), [capacity])
  useEffect(() => () => dots.dispose(), [dots])
  useLayoutEffect(() => {
    if (!shard) { dots.set([]); return }
    dots.set(groups.map((g) => {
      const v = shard.vertices[g[0]]
      const isSel = g.some((i) => chosen.has(i))
      const picked = facePick.some((i) => g.includes(i))
      return { at: UP(ticksOf(v)), radiusPx: isSel || picked ? DOT_ON_R : DOT_R, color: isSel ? WARN : picked ? ACCENT : rgbToHex(v.c) }
    }))
  }, [dots, groups, shard, chosen, facePick])
  useFrame((state) => { dots.update(state.camera as PerspectiveCamera, fieldHeight(state.camera as PerspectiveCamera, state.size.height)) })
  if (!shard) return null
  // A moving object (VIEW, or the MOTION preview) is drawn where its motion
  // has it: handles at its rest pose would hang in the air beside it. Under
  // reduced motion it stands at rest, unless scrubbed, and keeps its handles.
  if ((tool === 'view' || previewing) && hasAnim(shard) && (scrubbed || !reducedMotionNow())) return null
  const glow = glowTexture()

  const onClick = (first: number, isSel: boolean) => (e: ThreeEvent<MouseEvent>): void => {
    if (e.delta > tapSlop()) return
    e.stopPropagation()
    const w = useWorkshop.getState()
    if (tool === 'face') {
      // The sphere stands proud of the faces, so it meets the ray first even when
      // the tap was on a face beside the corner. If a face is under the tap and
      // the ray passes farther from the corner than its drawn dot, the face wins.
      const centre = new Vector3(...UP(ticksOf(shard.vertices[first])))
      // Either side of a face, the nearer first (ShardMesh faceOfHit).
      const hit = e.intersections.map(faceOfHit).find((f) => f !== null) ?? null
      // The drawn face, named as the shard's own (GROUPS' HIDE draws a shard without some faces).
      const face = hit !== null && drawnShard ? drawnShard.faceOf[hit] ?? null : hit
      // The dot's drawn radius in world units: its pixels times the group's own scale.
      const drawn = DOT_ON_R * (e.object.parent?.scale.x ?? 1)
      if (face !== null && e.ray.distanceToPoint(centre) > drawn) { w.selectFace(face); return }
      // Under INVERT a corner tap takes the point out of the selection, as the
      // key promises of every tap; it picks no corner for a face. Off INVERT
      // and the tap is the pick it always was.
      if (w.invert) w.toggleVertex(first)
      else w.pickForFace(first)
    }
    // In SELECT a tap adds or removes the point; elsewhere it picks that point alone.
    else if (tool === 'select') w.toggleVertex(first)
    else w.selectVertex(isSel ? null : first)
  }

  return (
    <>
      <primitive object={dots.mesh} />
      {groups.map((g) => {
        const first = g[0]
        const v = shard.vertices[first]
        const isSel = g.some((i) => chosen.has(i))
        const picked = facePick.some((i) => g.includes(i))
        return (
          <ScreenScale key={first} position={UP(ticksOf(v))}>
            {/* An invisible hit target wider than the handle, narrower in ADD so a tap
                beside a point lands on the plane and places another one near it.
                Not drawn (visible false): three's raycaster still meets it. */}
            <mesh visible={false} geometry={hitGeometry} material={HIT_MATERIAL} onClick={onClick(first, isSel)} />
            {/* A halo, so a small selected handle still stands out. */}
            {(isSel || picked) && glow && (
              <sprite scale={[HALO_PX, HALO_PX, 1]} renderOrder={OVERLAY_ORDER}>
                <spriteMaterial map={glow} color={isSel ? WARN : ACCENT} transparent opacity={0.85} blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
              </sprite>
            )}
            {picked && (
              <mesh>
                <ringGeometry args={[RING_R, RING_OUT, 24]} />
                <meshBasicMaterial color={ACCENT} toneMapped={false} side={2} />
              </mesh>
            )}
          </ScreenScale>
        )
      })}
    </>
  )
}

/** The face being picked, as a line through its corners so far, closing once it could. */
function PickLoop(): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  const facePick = useWorkshop((s) => s.facePick)
  const line = useMemo(() => {
    if (!shard || facePick.length < 2) return null
    const pts = facePick.map((i) => shard.vertices[i]).filter((v) => !!v).map((v) => UP(ticksOf(v)))
    if (pts.length >= 3) pts.push(pts[0])
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pts.flat(), 3))
    const l = new Line(g, new LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0.6, toneMapped: false }))
    l.frustumCulled = false
    l.renderOrder = OVERLAY_ORDER
    return l
  }, [shard, facePick])
  useEffect(() => () => { line?.geometry.dispose(); line?.material.dispose() }, [line])
  return line ? <primitive object={line} /> : null
}

/** The face tapped in FACE mode, lit in the selection color so DELETE FACE has a visible target. */
function FaceHighlight(): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  const face = useWorkshop((s) => s.selectedFace)
  const lit = useMemo(() => {
    const f = face === null ? undefined : shard?.faces[face]
    if (!shard || !f) return null
    const pts = f.map((i) => UP(ticksOf(shard.vertices[i])))
    // Four points: the mesh draws the first three as its one triangle, the line closes the loop.
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute([...pts, pts[0]].flat(), 3))
    // Transparent, at OVERLAY_ORDER like the fill: both draw after a
    // see-through shard's faces (order 1), or the face blends over them and
    // the highlight vanishes on a see-through shard (shardFaces.ts).
    const edge = new Line(g, new LineBasicMaterial({ color: WARN, toneMapped: false, transparent: true }))
    edge.frustumCulled = false
    edge.renderOrder = OVERLAY_ORDER
    return { g, edge }
  }, [shard, face])
  useEffect(() => () => { lit?.g.dispose(); lit?.edge.material.dispose() }, [lit])
  if (!lit) return null
  return (
    <>
      <mesh geometry={lit.g} frustumCulled={false} renderOrder={OVERLAY_ORDER}>
        <meshBasicMaterial color={WARN} transparent opacity={0.5} side={DoubleSide} forceSinglePass depthWrite={false} polygonOffset polygonOffsetFactor={-4} toneMapped={false} />
      </mesh>
      <primitive object={lit.edge} />
    </>
  )
}

/**
 * The orbit's dead zone. OrbitControls starts turning on the first pixel of a
 * drag, so a thumb pressing a dot moved the view under itself. From the press
 * until it has travelled past the slop for its pointer type, the controls'
 * rotate speed is zero: the view holds still and a lift is a tap. Once past,
 * the speed comes back and the drag orbits from there with no jump, because
 * the controls measure each move from the last one. The press's pointer type
 * is noted here, in capture, before any tap handler runs, so tapSlop() is
 * right for the taps of this very press. A second finger means a pan, which
 * has its own speed and is never held.
 */
function OrbitHold(): null {
  const gl = useThree((s) => s.gl)
  const controls = useThree((s) => s.controls) as unknown as { rotateSpeed: number } | null
  useEffect(() => {
    if (!controls) return
    const canvas = gl.domElement
    const speed = controls.rotateSpeed
    const hold = new Hold(tapSlop)
    const release = (): void => { if (hold.holding) controls.rotateSpeed = speed; hold.up() }
    const down = (e: PointerEvent): void => {
      if (!e.isPrimary) { release(); return }
      noteGesture(e.pointerType)
      if (e.button !== 0) return
      hold.down(e.clientX, e.clientY)
      controls.rotateSpeed = 0
    }
    const move = (e: PointerEvent): void => {
      if (!hold.holding) return
      if (!hold.move(e.clientX, e.clientY)) controls.rotateSpeed = speed
    }
    canvas.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', release)
    return () => {
      canvas.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', release)
      controls.rotateSpeed = speed
    }
  }, [gl, controls])
  return null
}

/**
 * Aim the orbit at the shard's centre when you switch to it, and only then.
 * Re-aiming on every added vertex slid the whole view under your thumb each
 * time you tapped, which is exactly when you are looking at where to tap next.
 */
function Aim(): null {
  // Not currentId: an object opened from the feed has none until its first
  // edit copies it, and that copy must not re-aim the camera (see aimKey).
  const id = useWorkshop((s) => s.aimKey ?? s.currentId)
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void } | null
  const camera = useThree((s) => s.camera)
  const scene = useThree((s) => s.scene)
  useEffect(() => {
    // The browser harness projects handle positions through the camera to click them,
    // reaches the lights through the scene, and dollies the view through the controls
    // (setting the camera alone is undone on their next update).
    if (import.meta.env.DEV) Object.assign(window as unknown as Record<string, unknown>, { __benchCamera: camera, __benchScene: scene, __benchControls: controls })
  }, [camera, scene, controls])
  const target = useMemo(() => {
    const shard = useWorkshop.getState().current()
    return shard ? UP(centroid(shard)) : [0, 0, 0]
  }, [id])
  useEffect(() => {
    if (!controls) return
    controls.target.set(target[0], target[1], target[2])
    controls.update()
  }, [controls, target])
  return null
}

/**
 * A box dragged on the bench in SELECT: every point whose
 * projection falls inside is added to the selection, live as the box grows,
 * and the box's own additions shrink back as it does. Each box adds to what
 * was in hand when the finger touched, so several little boxes build a
 * selection (arkinox, 2026-10-10, decision A); under INVERT a box takes
 * away instead. Shift does nothing any more, and is harmless. The box is a
 * plain element over the canvas, drawn here without React. A tap (no drag)
 * is left to the handles; orbit is off in SELECT (Bench), so a one-finger
 * drag is the box's alone, and the orbit ball turns the view meanwhile. SELECT
 * only: FACE had the box for an evening and did not need it (arkinox,
 * 2026-10-10), so a drag there orbits as it always did. A second finger
 * means a pan: the box cancels and the selection is put back.
 */
function Marquee(): null {
  const gl = useThree((s) => s.gl)
  const camera = useThree((s) => s.camera)
  const tool = useWorkshop((s) => s.tool)
  useEffect(() => {
    if (tool !== 'select') return
    const canvas = gl.domElement
    const host = canvas.parentElement
    if (!host) return
    const box = document.createElement('div')
    box.className = 'bench__marquee'
    box.hidden = true
    host.appendChild(box)
    let start: { x: number; y: number } | null = null
    let base: number[] = []
    let baseParts: number[] = []
    let partsIn: number[] = []
    let invert = false
    let active = false
    // Written only when the box changes something: the store re-renders every
    // handle on each write, and a box over empty space wrote on every move.
    const same = (a: number[], b: number[]): boolean => a.length === b.length && a.every((n, i) => n === b[i])
    const local = (e: PointerEvent): { x: number; y: number } => {
      const r = canvas.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const v = new Vector3()
    const inside = (x0: number, y0: number, x1: number, y1: number): number[] => {
      const shard = useWorkshop.getState().current()
      if (!shard) return []
      const r = canvas.getBoundingClientRect()
      const out: number[] = []
      shard.vertices.forEach((vert, i) => {
        v.set(...UP(ticksOf(vert))).project(camera)
        if (v.z > 1) return
        const px = ((v.x + 1) / 2) * r.width
        const py = ((1 - v.y) / 2) * r.height
        if (px >= x0 && px <= x1 && py >= y0 && py <= y1) out.push(i)
      })
      // A placed object is in the box when where it stands is: it is taken
      // whole, never by its own points, which are not this object's.
      partsIn = []
      ;(shard.parts ?? []).forEach((q, i) => {
        v.set(...UP(q.at)).project(camera)
        if (v.z > 1) return
        const px = ((v.x + 1) / 2) * r.width
        const py = ((1 - v.y) / 2) * r.height
        if (px >= x0 && px <= x1 && py >= y0 && py <= y1) partsIn.push(i)
      })
      return out
    }
    const cancel = (): void => {
      // A second finger has landed: this is a pan, not a box. Put the
      // selection back as it was when the first finger touched.
      if (start && active) { useWorkshop.getState().setSelection(base); useWorkshop.getState().setPartSelection(baseParts) }
      start = null
      active = false
      box.hidden = true
    }
    const down = (e: PointerEvent): void => {
      if (!e.isPrimary) { cancel(); return }
      if (e.button !== 0) return
      start = local(e)
      const w = useWorkshop.getState()
      base = w.selection
      baseParts = w.partSel
      // Read at the press: INVERT toggled mid-drag applies to the next box.
      invert = w.invert
      active = false
    }
    const move = (e: PointerEvent): void => {
      if (!start) return
      const { x, y } = local(e)
      if (!active && Math.hypot(x - start.x, y - start.y) < tapSlop()) return
      active = true
      const x0 = Math.min(start.x, x), y0 = Math.min(start.y, y), x1 = Math.max(start.x, x), y1 = Math.max(start.y, y)
      box.hidden = false
      box.style.left = `${x0}px`; box.style.top = `${y0}px`; box.style.width = `${x1 - x0}px`; box.style.height = `${y1 - y0}px`
      const points = nextSelection(base, inside(x0, y0, x1, y1), invert)
      const parts = nextSelection(baseParts, partsIn, invert)
      const w = useWorkshop.getState()
      if (!same(points, w.selection)) w.setSelection(points)
      if (!same(parts, w.partSel)) w.setPartSelection(parts)
    }
    const up = (): void => { start = null; if (active) { active = false; box.hidden = true } }
    canvas.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      canvas.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      box.remove()
    }
  }, [tool, gl, camera])
  return null
}

/** Keyboard on the bench: undo, tools, nudge, fill, delete, level, turn. Escape is Workshop's (escape.ts). */
export function Keys(): null {
  const camera = useThree((s) => s.camera)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const w = useWorkshop.getState()
      if ((e.metaKey || e.ctrlKey) && !e.altKey) {
        if (e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) w.redo(); else w.undo() }
        if (e.code === 'KeyY') { e.preventDefault(); w.redo() }
        return
      }
      if (e.altKey) return
      // Shift+W/S tips the working grid a quarter about the screen's horizontal,
      // Shift+A/D rolls it about the line of sight; the geometry stays put.
      if (e.shiftKey && (e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD')) {
        e.preventDefault()
        w.setPlane(planeAfter(w.plane, useBenchView.getState().axes, e.code === 'KeyW' || e.code === 'KeyS' ? 'tip' : 'roll'))
        return
      }
      // Screen directions, as the cursor's keys are in the world: W up, S down,
      // A left, D right, R into the screen, F out of it, whatever way the bench
      // camera has been turned.
      const nudge: Record<string, NudgeName> = {
        ArrowRight: 'right', ArrowLeft: 'left', KeyD: 'right', KeyA: 'left',
        ArrowUp: 'up', ArrowDown: 'down', KeyW: 'up', KeyS: 'down',
        KeyR: 'away', KeyF: 'toward',
      }
      // BY SIZE steps what is held by its own size on that axis (moveStep).
      if (nudge[e.code]) { e.preventDefault(); const n = nudgeFor(benchAxes(camera), nudge[e.code]); w.moveSelected(n.axis, n.delta * w.moveStep(n.axis)); return }
      if (e.code === 'Delete' || e.code === 'Backspace') { e.preventDefault(); if (w.selectedFace !== null) w.deleteSelectedFace(); else w.deleteSelected(); return }
      if (e.code === 'Enter') { e.preventDefault(); if (w.facePick.length >= 3) w.fill(); else if (w.selection.length >= 3) w.fillSelection(); return }
      // Escape is not here: Workshop owns it, so the palette sheet and the
      // panels close before the selection is let go (ONOSENDAI's order).
      if (e.code === 'KeyC') { w.selectConnected(); return }
      // X: BY SIZE on or off (the switch on the move handles, shell/MoveHandles).
      if (e.code === 'KeyX') { if (w.tool !== 'view' && !e.repeat) w.setStepBySize(!w.stepBySize); return }
      // The dock's printed keys, in ONOSENDAI's numbering (shell/Dock.tsx DOCK).
      const keyed = toolForKey(e.code)
      if (keyed) w.setTool(keyed)
      // Q and E turn the selection a quarter turn while SELECT holds one; Q turns the stamp otherwise.
      if (e.code === 'KeyQ') { if ((w.tool === 'select' || w.tool === 'view') && (w.selection.length || w.partSel.length)) w.rotateSelected(-1); else w.turnStamp() }
      if (e.code === 'KeyE') { if ((w.tool === 'select' || w.tool === 'view') && (w.selection.length || w.partSel.length)) w.rotateSelected(1) }
      if (e.code === 'BracketRight') w.setLevel(w.level + w.step())
      if (e.code === 'BracketLeft') w.setLevel(w.level - w.step())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [camera])
  return null
}

/**
 * What the placed objects on the bench resolve to, handed to the store for
 * BY SIZE (store/heldSize.ts), so a held object is measured as it is drawn.
 */
function HeldProbe(): null {
  const shard = useWorkshop((s) => s.current())
  // Resolved as the bench draws it (benchRefs), so BY SIZE measures what is on screen (review of #67).
  const me = useNostr((s) => s.pubkey)
  const refs = benchRefs(shard ?? null, me)
  const resolved = useResolved(shard ?? null, refs.self, refs.author)
  useEffect(() => { useBenchResolved.setState({ resolved }) }, [resolved])
  useEffect(() => () => useBenchResolved.setState({ resolved: new Map() }), [])
  return null
}

/**
 * Reports where the move handles stand (benchAxes reportHandles): the middle
 * of the held points and placed objects, and how far one unit along each
 * model axis reaches on screen from there. Measured each frame something is
 * held, since the camera or the selection may have moved; the middle itself
 * only when the object or what is held changes. LOOK has none, nor does an
 * object drawn moving (the MOTION preview): it has no rest pose on screen to
 * hang them from, as Handles has none. ONOSENDAI's, without SET EYE.
 */
function HandleProjector(): null {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const shard = useWorkshop((s) => s.current())
  const selection = useWorkshop((s) => s.selection)
  const partSel = useWorkshop((s) => s.partSel)
  const look = useWorkshop((s) => s.tool === 'view')
  const previewing = useAnimPreview((s) => s.on)
  const moving = previewing && !!shard && hasAnim(shard)
  const center = useMemo(() => {
    if (!shard || look || moving || (selection.length === 0 && partSel.length === 0)) return null
    const seen = new Set<string>()
    let x = 0, y = 0, z = 0, n = 0
    for (const i of selection) {
      const v = shard.vertices[i]
      if (!v) continue
      const t = ticksOf(v)
      const k = t.join(',')
      if (seen.has(k)) continue
      seen.add(k)
      const r = UP(t); x += r[0]; y += r[1]; z += r[2]; n++
    }
    for (const i of partSel) {
      const q = shard.parts?.[i]
      if (!q) continue
      const r = UP(q.at); x += r[0]; y += r[1]; z += r[2]; n++
    }
    return n ? new Vector3(x / n, y / n, z / n) : null
  }, [shard, look, moving, selection, partSel])
  // Held, or let go: a frame, so the handles come or go even on a still bench.
  useEffect(() => { if (!center) reportHandles(null); invalidate() }, [center, invalidate])
  useEffect(() => () => reportHandles(null), [])
  const v = useMemo(() => new Vector3(), [])
  // Model axes in render units: X and Y as they are, model +Z is render -Z.
  const dirs = useMemo(() => [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1)], [])
  useFrame(() => {
    if (!center) return
    const toPx = (p: Vector3): [number, number] | null => {
      v.copy(p).project(camera)
      if (v.z > 1 || v.z < -1) return null
      return [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height]
    }
    const c = toPx(center)
    if (!c) { reportHandles(null); return }
    // A unit's pixels along each axis, measured over a short step and scaled
    // up: a whole unit off the point is behind the camera once it comes in
    // close at a fine division (benchReach minDistanceFor), and its handle hid.
    const step = Math.min(1, camera.position.distanceTo(center) * 0.1)
    const perUnit = dirs.map((d) => {
      const e = toPx(v.copy(center).addScaledVector(d, step))
      return e ? [(e[0] - c[0]) / step, (e[1] - c[1]) / step] as [number, number] : [0, 0] as [number, number]
    }) as [[number, number], [number, number], [number, number]]
    reportHandles({ center: c, perUnit })
  })
  return null
}

/**
 * Turns the camera on request from the view ball's menu (benchAxes ViewKind):
 * HOME, the default oblique view with the target kept; TOP, FRONT and SIDE,
 * straight down an axis at the distance HOME would take; FIT, the whole
 * object from where the camera already looks. Shares the camera's
 * orientation with the view ball every frame.
 */
function ViewDriver({ sphere }: { sphere: { current: Sphere | null } }): null {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void } | null
  const request = useBenchView((s) => s.request)
  useFrame(() => { benchPose.copy(camera.quaternion) })
  useEffect(() => {
    if (!request || !controls) return
    const cam = camera as PerspectiveCamera
    if (request.kind === 'fit') {
      // The whole object, from the way the camera faces now: aimed at the
      // middle of what it draws, as far back as that needs.
      const s = sphere.current
      const dir = camera.position.clone().sub(controls.target)
      if (dir.lengthSq() === 0) dir.set(HOME[0], HOME[1], HOME[2])
      if (s) controls.target.set(s.center[0], s.center[1], s.center[2])
      dir.setLength(Math.max(minDistanceFor(useWorkshop.getState().division, cam.fov), fitDistance(s ? s.radius : reachRadius(null, controls.target), cam.fov, canvasAspect(size))))
      camera.position.copy(controls.target).add(dir)
      controls.update()
      return
    }
    // HOME is the opening view's direction, at its distance or farther: as far
    // as the whole object needs to fit from the target (benchReach.ts), so a
    // big object sent home is seen whole rather than from inside it. TOP,
    // FRONT and SIDE take the same distance down their own axis.
    const home = new Vector3(HOME[0], HOME[1], HOME[2])
    const length = Math.max(home.length(), fitDistance(reachRadius(sphere.current, controls.target), cam.fov, canvasAspect(size)))
    const dir = request.kind === 'home' ? home : new Vector3(...VIEW_DIRS[request.kind])
    dir.setLength(length)
    camera.position.copy(controls.target).add(dir)
    controls.update()
  }, [request]) // eslint-disable-line react-hooks/exhaustive-deps
  // The orbit ball (Workshop OrbitSphere) turns the camera about the controls'
  // target through this sink, outside React: a drag arrives at pointer rate.
  // OrbitControls rebuilds its own angles from the camera's position on every
  // update, so moving the camera and calling update keeps the two agreed.
  useEffect(() => {
    if (!controls) return
    setOrbitSink((dx, dy) => {
      const offset = camera.position.clone().sub(controls.target)
      camera.position.copy(controls.target).add(orbitOffset(offset, dx, dy))
      camera.lookAt(controls.target)
      controls.update()
    })
    return () => setOrbitSink(null)
  }, [camera, controls])
  return null
}

function AxesReporter(): null {
  const camera = useThree((s) => s.camera)
  useFrame(() => {
    const axes = benchAxes(camera)
    if (!sameAxes(axes, useBenchView.getState().axes)) useBenchView.setState({ axes })
  })
  return null
}

/**
 * Memoized: Bench takes no props, so its only legitimate reason to redraw is
 * its own store reads (useWorkshop, useBenchView, useThree). Workshop.tsx is
 * one large component with its own local state (menus, panels, pickers,
 * drag-and-drop); any one of those re-renders Workshop and, with Bench a
 * plain function component, re-executed Bench too, which re-executed every
 * child in its JSX (Grid, Ghost, Handles, ShardMesh) whether or not anything
 * they read had changed — ONOSENDAI's workshop measured this at roughly
 * 280-580 unneeded re-renders of that subtree from a single tap on the
 * canvas with a complex shard open (arkinox, 2026-10-23, ONOSENDAI #487).
 * Wrapping Bench lets React's default memo comparison (no props, always
 * equal) skip it on every parent-driven re-render that isn't Bench's own;
 * its internal store subscriptions still force a real re-render exactly as
 * before when something they read changes.
 */
/**
 * The bench's own clock for moving objects (scene/animMotion.tsx AnimClock):
 * the MOTION panel's preview (store/animPreview.ts). Playing, it is the world
 * clock; paused, the moment it was paused at; scrubbed, a share of the
 * longest motion's cycle, a time chosen by hand and so drawn under reduced
 * motion too.
 */
const benchReading: ClockReading = { t: 0, version: 0, nowS: 0, chosen: false }
export function benchClock(shared: ClockReading): ClockReading {
  const p = useAnimPreview.getState()
  benchReading.version = shared.version
  benchReading.nowS = shared.nowS
  benchReading.chosen = p.scrub !== null
  if (p.scrub !== null) {
    const cur = useWorkshop.getState().current()
    benchReading.t = p.scrub * cycleSeconds(cur ? animOf(cur) : [])
  } else if (p.on && !p.playing) benchReading.t = p.frozen
  else benchReading.t = shared.t
  return benchReading
}

/**
 * A path's points on the bench while its motion shows (VIEW, or the MOTION
 * preview): a dot for each and the loop through them, where the object's
 * origin travels, the point being edited larger. A motion's frame is the
 * render frame (sno-core/anim), so a point is drawn at its ticks over 120.
 * The path's own points: other motions on the same object move it further.
 */
function PathMarks({ show }: { show: boolean }): JSX.Element | null {
  const shard = useWorkshop((s) => s.current())
  const point = useAnimPreview((s) => s.point)
  const paths = useMemo(() => (shard ? animOf(shard).map((m, i) => ({ m, i })).filter(({ m }) => m.word === 'path') : []), [shard])
  const lines = useMemo(() => paths.map(({ m }) => {
    const pts: number[] = []
    for (let k = 0; k < m.pts.length; k += 4) pts.push(m.pts[k] / TICKS_PER_UNIT, m.pts[k + 1] / TICKS_PER_UNIT, m.pts[k + 2] / TICKS_PER_UNIT)
    pts.push(pts[0], pts[1], pts[2])
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(pts, 3))
    const l = new Line(g, new LineBasicMaterial({ color: WARN, transparent: true, opacity: 0.8, depthTest: false, toneMapped: false }))
    l.renderOrder = OVERLAY_ORDER
    return l
  }), [paths])
  useEffect(() => () => { for (const l of lines) { l.geometry.dispose(); (l.material as LineBasicMaterial).dispose() } }, [lines])
  if (!show || paths.length === 0) return null
  return (
    <group renderOrder={OVERLAY_ORDER}>
      {paths.map(({ m, i }, n) => (
        <group key={i}>
          <primitive object={lines[n]} />
          {Array.from({ length: m.pts.length / 4 }, (_, k) => {
            const on = point !== null && point[0] === i && point[1] === k
            return (
              <mesh key={k} position={[m.pts[k * 4] / TICKS_PER_UNIT, m.pts[k * 4 + 1] / TICKS_PER_UNIT, m.pts[k * 4 + 2] / TICKS_PER_UNIT]} renderOrder={OVERLAY_ORDER}>
                <sphereGeometry args={[on ? 0.16 : 0.09, 12, 12]} />
                <meshBasicMaterial color={on ? ACCENT : WARN} depthTest={false} toneMapped={false} />
              </mesh>
            )
          })}
        </group>
      ))}
    </group>
  )
}

/**
 * The canvas height the camera's field of view spans, in CSS pixels: the
 * canvas's own, or the taller virtual view Framer frames the object in.
 * What keeps a handle or a dot its size on screen divides by this.
 */
function fieldHeight(camera: PerspectiveCamera, height: number): number {
  const v = camera.view
  return (v && v.enabled && v.height > 0 ? v.fullHeight * (height / v.height) : height) * camera.zoom
}

/**
 * The canvas's own shape. The camera's aspect is the virtual view's while
 * Framer offsets it, which is not what fits an object on the screen.
 */
function canvasAspect(size: { width: number; height: number }): number {
  return size.height > 0 ? size.width / size.height : 1
}

/** How far the framing moves toward where it is going, per frame. */
const FRAME_EASE = 0.25

/**
 * Frames the object into the part of the bench nothing covers (ONOSENDAI's
 * Framer, workshop redesign phase 1): the top bar above, the strip and dock
 * below, a sheet risen over them, or a sheet standing as a column at the
 * right. The canvas stays the whole screen, so nothing under a finger moves
 * or resizes; the camera's view offset (benchAxes frameOffset) puts the
 * middle of its picture in the middle of the uncovered part, eased there over
 * a few frames, and the camera's zoom keeps the scale (frameZoom): as it
 * always was at rest, smaller by the share a sheet takes. Both are part of
 * the projection, so taps, the box and the handles all read them as they
 * read the camera.
 */
function Framer(): null {
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const size = useThree((s) => s.size)
  const invalidate = useThree((s) => s.invalidate)
  const now = useRef({ top: 0, bottom: 0, rest: 0, right: 0 })
  const applied = useRef('')
  useEffect(() => useBenchView.subscribe((s, prev) => { if (s.insets !== prev.insets) invalidate() }), [invalidate])
  useEffect(() => () => { camera.clearViewOffset(); camera.zoom = 1; camera.updateProjectionMatrix() }, [camera])
  useFrame(() => {
    const goal = useBenchView.getState().insets
    const n = now.current
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    const ease = (a: number, b: number): number => (still || Math.abs(b - a) < 0.5 ? b : a + (b - a) * FRAME_EASE)
    n.top = ease(n.top, goal.top)
    n.bottom = ease(n.bottom, goal.bottom)
    n.rest = goal.rest ?? goal.bottom
    n.right = ease(n.right, goal.right ?? 0)
    const o = frameOffset(size.width, size.height, n)
    const zoom = frameZoom(size.height, o ? o.fullHeight : size.height, n, size.width)
    // The aspect is in the key because R3F puts its own back on a resize.
    const keyOf = (): string => `${o ? `${o.fullWidth}:${o.fullHeight}:${o.x}:${o.y}` : 'none'}:${zoom.toFixed(4)}:${camera.aspect}`
    if (keyOf() !== applied.current) {
      camera.zoom = zoom
      if (o) camera.setViewOffset(o.fullWidth, o.fullHeight, o.x, o.y, o.width, o.height)
      else {
        camera.clearViewOffset()
        camera.aspect = canvasAspect(size)
        camera.updateProjectionMatrix()
      }
      applied.current = keyOf()
    }
    if (n.top !== goal.top || n.bottom !== goal.bottom || n.right !== (goal.right ?? 0)) invalidate()
  })
  return null
}

/**
 * How the bench resolves the object's placed objects (lib/parts useResolved),
 * one rule for what draws them (ShardMesh) and what measures them (Reach):
 * `self` is your own address for the object, so a placement of itself is seen
 * as a loop; `author` is whose objects table counts, the signer's for an
 * object viewed from the feed and yours for one of yours (a copy here carries
 * yours only: useWorkshop asYours).
 */
function benchRefs(shard: { id: string; author?: string | null } | null, me: string | null): { self: Ref | undefined; author: string | null } {
  return { self: me && shard ? ['a', `33331:${me}:${shard.id}`] : undefined, author: shard?.author ?? me ?? null }
}

/**
 * The orbit's reach and the camera's depth for the object on the bench
 * (benchReach.ts). The sphere round everything the object draws, its placed
 * objects resolved as ShardMesh resolves them, is measured when the object or
 * what it places changes; each frame then sets how far the controls may pull
 * back to see it whole from where they aim, as well as the whole grid (GRID
 * SIZE runs to 4,096 units, DECK-0003 §1.8), and pulls the far plane out past
 * both and the near plane out with the distance. How close the controls may
 * come follows the snap, so a 1/120 cell is big enough to aim at
 * (minDistanceFor). A small object and grid keep the 60 and the planes the
 * bench always had. VIEW's FIT and HOME read the same sphere.
 */
function Reach({ sphere }: { sphere: { current: Sphere | null } }): null {
  const shard = useWorkshop((s) => s.current())
  const size = useThree((s) => s.size)
  // Resolved as the bench draws it (benchRefs), so FIT and HOME frame what is on screen (review of #66).
  const me = useNostr((s) => s.pubkey)
  const refs = benchRefs(shard ?? null, me)
  const resolved = useResolved(shard ?? null, refs.self, refs.author)
  const camera = useThree((s) => s.camera) as PerspectiveCamera
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; maxDistance: number; minDistance: number } | null
  const invalidate = useThree((s) => s.invalidate)
  const division = useWorkshop((s) => s.division)
  const measured = useMemo(() => (shard ? shardSphere(shard, resolved) : null), [shard, resolved])
  useLayoutEffect(() => { sphere.current = measured; invalidate() }, [sphere, measured, invalidate])
  const extent = shard?.extent ?? GRID_HALF
  const plane = useWorkshop((s) => s.plane)
  const level = useWorkshop((s) => s.level)
  const grid = useMemo(() => gridSphere(extent, plane, U(level)), [extent, plane, level])
  useFrame(() => {
    if (!controls) return
    const distance = camera.position.distanceTo(controls.target)
    const r = reachRadius(sphere.current, controls.target)
    const g = reachRadius(grid, controls.target)
    const aspect = canvasAspect(size)
    controls.maxDistance = nextMaxDistance(Math.max(reachFor(r, camera.fov, aspect), gridReach(g, camera.fov, aspect)), distance)
    controls.minDistance = nextMinDistance(minDistanceFor(division, camera.fov), distance)
    const { near, far } = clipPlanes(distance, Math.max(r, g))
    // Only on a real change: a still bench must not rebuild its projection every frame.
    if (Math.abs(near - camera.near) > camera.near * 0.05 || Math.abs(far - camera.far) > camera.far * 0.05) {
      camera.near = near
      camera.far = far
      camera.updateProjectionMatrix()
    }
  })
  return null
}

function BenchImpl(): JSX.Element {
  const shard = useWorkshop((s) => s.current())
  const tool = useWorkshop((s) => s.tool)
  // VIEW draws an object's motion; so does the MOTION preview, whatever the tool.
  const previewing = useAnimPreview((s) => s.on)
  const moving = tool === 'view' || previewing
  const extent = shard?.extent ?? GRID_HALF
  const showAvatar = useWorkshop((s) => s.showAvatar)
  const partSel = useWorkshop((s) => s.partSel)
  const me = useNostr((s) => s.pubkey)
  // The sphere round what the bench draws: Reach measures it, VIEW's FIT and HOME read it.
  const sphere = useRef<Sphere | null>(null)
  // GROUPS' HIDE: the bench draws the shard without the hidden groups, and a
  // tap on what it draws still names the shard's own face or object. LOOK
  // shows the shard as the world will: every group drawn.
  const view = useDrawnShard()
  const drawnSel = useMemo(() => (view ? partSel.map((i) => view.partOf.indexOf(i)).filter((i) => i >= 0) : partSel), [view, partSel])
  const first = useRef(true)
  useEffect(() => { first.current = false }, [])

  // A tap on a drawn face in FACE mode selects it. Corners still win: their hit
  // spheres stand proud of the face, so the raycast meets them first.
  const onFace = (e: ThreeEvent<MouseEvent>, face: number): void => {
    if (e.delta > tapSlop()) return
    e.stopPropagation()
    useWorkshop.getState().selectFace(view ? view.faceOf[face] : face)
  }

  // A placed object is one whole thing (DECK-0003 §1.10). In SELECT and in
  // VIEW a tap puts it in or out of the selection, so the pad can move, turn
  // and delete a stamped object with the tool put down (arkinox, 2026-10-10,
  // ported from ONOSENDAI); in FACE it is caught here, so a tap on it never
  // selects a face of this object hidden behind it. In the placing tools it
  // lets the tap through, to the grid it stands on.
  const onPart = (e: ThreeEvent<MouseEvent>, part: number): void => {
    if (e.delta > tapSlop()) return
    e.stopPropagation()
    const t = useWorkshop.getState().tool
    if (t === 'select' || t === 'view') useWorkshop.getState().togglePart(view ? view.partOf[part] : part)
  }

  // A tap that hits nothing lets go only in VIEW (arkinox, 2026-10-10): there
  // a tap on a stamped object or a point selects it and VIEW has no DESELECT
  // row, so empty space is the way out. In SELECT and FACE empty space is
  // nothing, because a thumb that missed a point by a hair used to lose the
  // whole selection; DESELECT, the pad's hub and Esc let go there.

  return (
    <Canvas
      camera={{ fov: 50, position: [10, 9, 12], near: BASE_NEAR, far: BASE_FAR }}
      dpr={[1, 2]}
      gl={{ antialias: true }}
      style={{ background: BG }}
      onPointerMissed={(e) => {
        if ((e as PointerEvent).button !== 0) return
        const w = useWorkshop.getState()
        if (w.tool === 'view' && (w.selection.length || w.partSel.length)) w.selectVertex(null)
      }}
    >
      {/* Lit near a face's own color, as ONOSENDAI's bench and the world are,
          with a key high to one side and a fill from behind so faces read by
          their tilt, and the darker backs show through any hole (shardLight). */}
      <ShardLights />
      {/* One finger or left drag orbits, except in SELECT where that drag is
          the marquee's and the orbit ball turns the view (arkinox,
          2026-10-10). Two fingers, or the right button, pan the view in the
          screen plane; pinch or the wheel dollies. These are the controls' own
          bindings. How far out and how close in it may go is Reach's (close
          enough for the snap: a 1/120 cell big enough to aim at): no prop
          here, or every re-render of the bench would put it back. */}
      <OrbitControls makeDefault enablePan screenSpacePanning panSpeed={0.9} enableRotate={tool !== 'select'} dampingFactor={0.12} />
      <Reach sphere={sphere} />
      <Framer />
      <OrbitHold />
      <Marquee />
      <Aim />
      <Keys />
      <AxesReporter />
      <HandleProjector />
      <HeldProbe />
      <ViewDriver sphere={sphere} />
      {/* Axes, in the compass's colors, so X is red here and out there. */}
      <BenchAxes reach={extent + 1} />
      <Grid />
      {showAvatar && <ScaleAvatar />}
      {shard && (
        <AnimClock.Provider value={benchClock}>
        <ShardMesh
          shard={view?.shard ?? shard}
          lit
          editing
          still={!moving}
          onFaceClick={tool === 'face' ? onFace : undefined}
          onPartClick={tool === 'view' || tool === 'select' || tool === 'face' ? onPart : undefined}
          selectedParts={drawnSel}
          self={benchRefs(shard, me).self}
          author={benchRefs(shard, me).author}
        />
        </AnimClock.Provider>
      )}
      <PathMarks show={moving} />
      <EyeMark moving={moving} />
      <Ghost />
      <PickLoop />
      <FaceHighlight />
      <Handles />
    </Canvas>
  )
}

export const Bench = memo(BenchImpl)
