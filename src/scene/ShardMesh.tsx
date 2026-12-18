/**
 * ShardMesh.tsx — a shard drawn in its mode, and how it arrives.
 *
 * SOLID draws the indexed triangles, LINES the vertex order as one line, and
 * every mode draws the vertices as points so a shard is visible at any size.
 * LINES draws every edge of every face once, so a shape reads as a wireframe;
 * with no faces there are no edges, and it falls back to one line through the
 * points in the order they were made.
 * The two geometries share one pair of attribute buffers.
 *
 * With a `birth`, the shard is one this client has just found, and it does not
 * simply appear: for SHARD_DECODE_MS its vertices sit scattered through the
 * volume the model occupies in cyan static, then settle into place and color
 * with an ease-out, jittering less as they land. Decryption made visible.
 *
 * In POINTS mode an object can say how wide its points are (`pointsize`) and
 * carry a LIGHT or FOG glow around each of them (`glow`), both drawn as
 * camera-facing quads (pointGlow.ts). The glow ignores the object's opacity:
 * at 0% the object draws nothing of its own, and its glow still shows.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import {
  FrontSide,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Line,
  LineBasicMaterial,
  BoxGeometry,
  EdgesGeometry,
  Matrix4,
} from 'three'
import { easeOutCubic, hash01, scrambleOffset, seedOf, SHARD_DECODE_MS } from '../lib/decode'
import { MAX_UNIT, expandFaceColors, flatten, type Part, type Ref, type ShardModel } from 'sno-core/shards'
import { linearColors } from './shardColors'
import { partMatrix, placedBounds, refKey, type Placed } from 'sno-core/parts'
import { animOf, type Motion } from 'sno-core/anim'
import { AnimGroups } from './animMotion'
import { useResolved, type Resolved } from '../lib/parts'
import { ACCENT, WARN } from '../lib/palette'
import { boxContains, clipMesh, clipPoints, type Box } from 'sno-core/clip'
import { faceEdges } from 'sno-core/outline'
import { SHARD_DOTS, SHARD_POINTS, createDiscMaterial, sizeDisc, withDiscColors } from './pointDisc'
import { BACK_SHADE_COLOR, SHARD_FACES_TONE_MAPPED } from './shardLight'
import { HALO_ORDER, createCoreMaterial, createHaloMaterial, fillPicked, haloCap, haloMaxScreen, haloPicks, onReducedMotion, quadGeometry, reducedMotion, setCoreOpacity, shardDraws, sizeQuads } from './pointGlow'
import { DOTS_ORDER, GHOST_OPACITY, basicFaceProps, benchOrders, lineProps, litFaceProps, shardOpacity, shardOrder } from './shardFaces'

interface Props {
  shard: ShardModel
  /** Render units per model unit. */
  scale?: number
  /** Dimmed, for a preview that is not yet real. */
  ghost?: boolean
  /**
   * Lit, as on the bench: faces shaded flat by the scene's lights, each one's
   * front as its winding gives it (DECK-0003 §1.4) and its back painted dark,
   * so a face that looks the wrong way is plain to see and FLIP can turn it.
   * Nothing is guessed here: the winding is the author's. The world draws
   * unlit under its bloom instead.
   */
  lit?: boolean
  /**
   * Drawn in the world, under its bloom. The bloom adds a blurred copy of
   * everything lit back onto the frame, and across a filled face that is
   * several times the face's own colour, so faces came out white with a
   * tint. Out there the faces write their colour with alpha 0, a tag the
   * scene's bloom is blind to (Scene.tsx WorldBloom), so they draw at their
   * own colours, as on the bench; points and lines are untagged and glow as
   * they always did. Not for a ghost, whose translucency needs real alpha.
   */
  world?: boolean
  /** performance.now() when this client opened the shard; runs the decode. */
  birth?: number
  /**
   * A tap on a SOLID face, with the shard's own index for it; the workshop's
   * FACE tool, through the face meshes' `faceOf` map (shardGeometry `drawn`).
   */
  onFaceClick?: (e: ThreeEvent<MouseEvent>, face: number) => void
  /**
   * Drawn as a placed object inside another (DECK-0003 §1.10): its own parts
   * already resolved by the object at the top, which resolves the whole tree
   * once so the depth and loop rules hold. A placed object's faces are not
   * the workshop's to pick, so they carry no face map.
   */
  nested?: Placed[]
  /** This object's own address, when it is published, so placing itself reads as the loop it is. */
  self?: Ref
  /** Whose keys of its table count (lib/parts.ts useResolved): said, never guessed from `self`. */
  author?: string | null
  /** A tap on a placed object, with its index in `parts`: the workshop's SELECT. */
  onPartClick?: (e: ThreeEvent<MouseEvent>, part: number) => void
  /** Placements drawn with the selection's box around them. */
  selectedParts?: number[]
  /**
   * Drawn in the workshop, for the object's author: a 0% object (and a 0%
   * placed object) shows its points as faint dots, so it can be found and
   * selected (DECK-0003 §1.11). Never in the feed.
   */
  editing?: boolean
  /**
   * The region the shard is sealed to, in this frame (lib/clip.ts regionBox).
   * What lies outside it is not drawn: faces are cut at the walls and points
   * beyond them dropped. Absent on the bench and for avatars, which are not
   * region-encrypted.
   */
  clip?: Box
  /**
   * The shard standing on the Earth where it is hidden, in the view frame
   * (lib/pose.ts drawPoseAt): the turn applied to every vertex before the
   * render mapping, so the bottom faces the ground and +Z faces its spin.
   * Absent for a shard lying on cyberspace axes as it was built, which is
   * every shard hidden before the pose existed and every one in cyberspace.
   */
  /**
   * Drawn at its rest pose, its `anim` (DECK-0003 §1.14) left out, and the
   * same for everything it places: the bench while an editing tool is in
   * hand, so the handles sit on the object. Otherwise an object with motion
   * moves on the world clock (scene/animMotion.tsx), and so does each object
   * it places, in its own frame, carried by the parent's motion.
   */
  still?: boolean
}

const NO_MOTION: readonly Motion[] = Object.freeze([])

const STATIC = [0, 0.9, 1] as const

/** For the quads in POINTS mode, which are drawn where their points are and not where their geometry says. */
const noRaycast = (): void => {}

/** How faint a 0% object's dots are in the workshop. */
const FAINT_OPACITY = 0.3

/**
 * What a shard draws: its points in the render mapping, and every one of its
 * faces (DECK-0003 §1.4: a reader draws them all, both sides, whatever their
 * winding). `drawn` maps each drawn triangle to the shard's own face: the
 * identity, since every face is drawn and faces are triangles, kept so a
 * tap still lands on the right face if anything is ever left out again. On
 * the clip path it maps the cut pieces to themselves, so a clipped shard's
 * piece is not a face; nothing that clips takes taps.
 *
 * The bench once left out the faces sno-core's outward guess called buried
 * inside a join, by counting what rays from each face's middle crossed. That
 * count only holds for one closed solid, and a shard is seldom one: arkinox's
 * Stair run lost one triangle of each of risers 2 and 3, three whole risers
 * above them, and every face FILLed in such a spot was added and never seen
 * (2026-10-23). Every face is drawn now, on the bench as in the world.
 *
 * Cropped to its region (`clip`), the faces are cut at the walls, and the
 * points that are left are the vertices of the cut faces, or, for a shard
 * with no faces, its own points inside the walls.
 */
export function shardGeometry(shard: ShardModel, clip?: Box): { positions: Float32Array; colors: Float32Array; index: number[]; faces: number[][]; drawn: number[] } {
  // The model's colors are sRGB and three reads a vertex color as linear (shardColors.ts).
  const flat = flatten(shard)
  const f = { ...flat, colors: linearColors(flat.colors) }
  if (!clip || boxContains(clip, f.positions)) return { ...f, faces: shard.faces as number[][], drawn: shard.faces.map((_, i) => i) }
  if (shard.faces.length === 0) {
    const pts = clipPoints(f.positions, f.colors, clip)
    return { positions: pts.positions, colors: pts.colors, index: [] as number[], faces: [] as number[][], drawn: [] as number[] }
  }
  const cut = clipMesh(f, clip)
  const faces: number[][] = []
  for (let t = 0; t + 2 < cut.index.length; t += 3) faces.push([cut.index[t], cut.index[t + 1], cut.index[t + 2]])
  return { ...cut, faces, drawn: faces.map((_, i) => i) }
}

/**
 * The shard's own face index for a ray's hit on either side of a face, or
 * null for a hit on anything else. Both face meshes carry `faceOf`, the map
 * from a drawn triangle to its face (shardGeometry `drawn`). A face must answer a tap
 * from behind as well as from in front; each mesh is hit only on the
 * triangles that face the ray, so the outsides alone let a tap pass through
 * a face seen from behind to the next front beyond (arkinox's Disco Floor,
 * 2026-09-25).
 */
export function faceOfHit(i: { object: { userData: { faceOf?: number[] } }; faceIndex?: number | null }): number | null {
  const map = i.object.userData.faceOf
  const k = i.faceIndex
  return map && k != null && map[k] !== undefined ? map[k] : null
}


export function ShardMesh({ shard: given, scale = 1, ghost = false, birth, onFaceClick, world = false, lit = false, clip, nested, self, author, onPartClick, selectedParts, still = false, editing = false }: Props): JSX.Element | null {
  // Its own motion (DECK-0003 §1.14): a group above everything it draws, its
  // placed objects included, so a parent's motion carries what it places. No
  // caller here crops a moving object to a region (`clip`), so the crop stays
  // the one made at rest.
  const motions = still ? NO_MOTION : animOf(given)
  const motion = (node: ReactNode): ReactNode => (motions.length > 0 ? <AnimGroups motions={motions}>{node}</AnimGroups> : node)
  // What everything below is drawn at: the object's own opacity (DECK-0003
  // §1.11, 0 to 100 with no floor), times a ghost's. A placed object reaches
  // here with its own model, so it never takes its parent's (§1.10). See
  // shardFaces.ts for how see-through faces blend. At 0 the object draws
  // nothing of its own: no faces, lines or points. Its glow is not its own
  // opacity's to hide (owner, 2026-11-15) and still shows.
  const opacity = shardOpacity(given, { ghost })
  // Point size and glow, in POINTS mode only (sno-core drawnPointSize and
  // drawnGlow return nothing in SOLID and LINES); its own, never a parent's.
  const draws = shardDraws(given, opacity, { ghost, ghostOpacity: GHOST_OPACITY, editing })
  const { own, coreSize, halo: look } = draws
  const order = shardOrder(opacity, ghost)
  const bench = benchOrders(opacity, ghost)
  // The object at the top resolves every reference in the tree once; a placed
  // object is handed its own parts already resolved.
  const byRef = useResolved(nested ? null : given, self, author)
  // A face that carries its own colour needs three corners of its own, or the
  // colour would bleed across every edge it shares. Expanded here and nowhere
  // else, so the rest of this file never learns about face colours. Not in
  // POINTS mode, which draws no faces: there each vertex is one point at its
  // own colour (§1.5), with one halo, and none is lost for being in no face.
  const shard = useMemo(() => (given.mode === 'points' ? given : expandFaceColors(given)), [given])
  // Keyed on the points and faces rather than the whole model, so a parent
  // that hands over a fresh copy of the same shard does not rebuild it
  // (unless it has face colours: the expansion above makes new arrays).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { positions, colors, index, faces, drawn } = useMemo(() => shardGeometry(shard, clip), [shard.vertices, shard.faces, clip])

  // Live copies: the decode writes into these, the targets stay untouched.
  const posAttr = useMemo(() => new Float32BufferAttribute(positions.slice(), 3), [positions])
  const colAttr = useMemo(() => new Float32BufferAttribute(colors.slice(), 3), [colors])

  const plain = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', posAttr)
    g.setAttribute('color', colAttr)
    // The same colours under the name the disc shader reads (scene/pointDisc).
    return withDiscColors(g, colAttr)
  }, [posAttr, colAttr])

  const indexed = useMemo(() => {
    const g = new BufferGeometry()
    g.setAttribute('position', posAttr)
    g.setAttribute('color', colAttr)
    g.setIndex(index)
    g.computeVertexNormals()
    return g
  }, [posAttr, colAttr, index])

  // The inside of every face as a front face of its own: the same triangles
  // wound the other way. Flat shading takes a face's normal from the screen,
  // and a back face's points away from the viewer, so drawn as back faces the
  // insides could only ever be ambient; drawn as front faces they take the
  // lights like the outsides do.
  const inside = useMemo(() => {
    if (!lit) return null
    const g = new BufferGeometry()
    g.setAttribute('position', posAttr)
    g.setAttribute('color', colAttr)
    const flipped: number[] = []
    for (let i = 0; i + 2 < index.length; i += 3) flipped.push(index[i], index[i + 2], index[i + 1])
    g.setIndex(flipped)
    return g
  }, [posAttr, colAttr, index, lit])

  // The points, drawn as the terrain field draws its gibsons: a feathered disc
  // with a bright core for the bloom, sized in pixels between a floor and a cap.
  // A 0% object in the workshop: the small dots, faint, for its author.
  const pointMaterial = useMemo(() => {
    if (draws.faint) return createDiscMaterial(SHARD_DOTS, FAINT_OPACITY)
    return createDiscMaterial(shard.mode === 'points' ? SHARD_POINTS : SHARD_DOTS, shard.mode === 'points' ? opacity : opacity * 0.55)
  }, [shard.mode, opacity, draws.faint])
  useEffect(() => () => pointMaterial.dispose(), [pointMaterial])

  // POINTS mode with a `pointsize`: the points as camera-facing quads that
  // many ticks across, on the same live buffers the decode writes. 0 draws no
  // points at all.
  const hasCores = coreSize !== null
  const cores = useMemo(() => (hasCores ? quadGeometry(posAttr.array as Float32Array, colAttr.array as Float32Array) : null), [hasCores, posAttr, colAttr])
  useEffect(() => () => { cores?.dispose() }, [cores])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const coreMaterial = useMemo(() => createCoreMaterial(coreSize ?? 0, opacity), [])
  useEffect(() => () => coreMaterial.dispose(), [coreMaterial])
  coreMaterial.uniforms.uSize.value = coreSize ?? 0
  setCoreOpacity(coreMaterial, opacity)

  // The glow: one halo per point up to the device's cap (pointGlow haloCap),
  // in the point's own colour. Its own copies of the picked points, refreshed
  // while the decode runs.
  const cap = useMemo(() => haloCap(), [])
  const halo = useMemo(() => {
    if (!look) return null
    const picks = haloPicks(positions.length / 3, cap)
    const pos = new Float32Array(picks.length * 3)
    const col = new Float32Array(picks.length * 3)
    fillPicked(posAttr.array as ArrayLike<number>, picks, pos)
    fillPicked(colAttr.array as ArrayLike<number>, picks, col)
    return { picks, geometry: quadGeometry(pos, col), pos, col }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [look !== null, positions, posAttr, colAttr, cap])
  useEffect(() => () => { halo?.geometry.dispose() }, [halo])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const haloMaterial = useMemo(() => (look ? createHaloMaterial(look) : null), [look !== null])
  useEffect(() => () => { haloMaterial?.dispose() }, [haloMaterial])
  if (look && haloMaterial) {
    // Set on every render, so a slider in the workshop moves the halo live without a rebuild.
    haloMaterial.uniforms.uRadius.value = look.radius
    haloMaterial.uniforms.uStrength.value = look.strength
    haloMaterial.uniforms.uLight.value = look.light
  }
  // Reduced motion holds the halo's noise still, and follows the setting live.
  const [noiseStill, setNoiseStill] = useState(reducedMotion)
  useEffect(() => onReducedMotion(setNoiseStill), [])

  /**
   * LINES mode: every edge of every face, each drawn once.
   *
   * Built from the shard's own faces rather than the triangulated index, so a
   * polygon shows its outline and not the diagonals its triangles were cut
   * along, and an edge two faces share is drawn once rather than twice.
   */
  const outline = useMemo(() => {
    if (faces.length === 0) return null
    const idx = faceEdges(faces)
    if (idx.length === 0) return null
    const g = new BufferGeometry()
    g.setAttribute('position', posAttr)
    g.setAttribute('color', colAttr)
    g.setIndex(idx)
    return g
  }, [posAttr, colAttr, faces])

  useEffect(() => () => { outline?.dispose() }, [outline])

  const line = useMemo(() => {
    const l = new Line(plain, new LineBasicMaterial({ vertexColors: true, toneMapped: false, ...lineProps(opacity, ghost) }))
    l.frustumCulled = false
    l.renderOrder = shardOrder(opacity, ghost)
    return l
  }, [plain, opacity, ghost])

  // A rebuild replaces these; nothing else lets the GPU buffers go. The line
  // is a primitive, which R3F never disposes, so its material is ours too.
  useEffect(() => () => { plain.dispose() }, [plain])
  useEffect(() => () => { indexed.dispose() }, [indexed])
  useEffect(() => () => { inside?.dispose() }, [inside])
  useEffect(() => () => { line.material.dispose() }, [line])

  // The scrambled start: each vertex thrown somewhere in the model's extent.
  const noise = useMemo(() => {
    if (birth === undefined) return null
    const seed = seedOf(shard.id)
    let extent = 1
    for (let i = 0; i < positions.length; i++) extent = Math.max(extent, Math.abs(positions[i]))
    const pos = new Float32Array(positions.length)
    const col = new Float32Array(colors.length)
    for (let v = 0; v < positions.length / 3; v++) {
      const o = scrambleOffset(v, seed, extent)
      pos[v * 3] = positions[v * 3] + o[0]
      pos[v * 3 + 1] = positions[v * 3 + 1] + o[1]
      pos[v * 3 + 2] = positions[v * 3 + 2] + o[2]
      const b = 0.35 + 0.65 * hash01(v * 5, seed)
      col[v * 3] = STATIC[0] * b
      col[v * 3 + 1] = STATIC[1] * b
      col[v * 3 + 2] = STATIC[2] * b
    }
    return { pos, col, extent, seed }
  }, [birth, positions, colors, shard.id])

  const done = useRef(false)
  const frame = useRef(0)

  useFrame((state) => {
    // The disc is sized in pixels, so it needs the canvas it is drawn on.
    sizeDisc(pointMaterial, state.gl.getPixelRatio(), state.size.height)
    sizeQuads(coreMaterial, state.gl.getPixelRatio(), state.size.height)
    if (haloMaterial && halo) {
      sizeQuads(haloMaterial, state.gl.getPixelRatio(), state.size.height)
      // The largest halo, and this object's share of the screen (HALO_SCREENS).
      haloMaterial.uniforms.uMaxScreen.value = haloMaxScreen(halo.picks.length, state.size.width / Math.max(state.size.height, 1))
      if (!noiseStill) haloMaterial.uniforms.uTime.value = state.clock.elapsedTime
    }
    if (birth === undefined || noise === null || done.current) return
    const t = Math.min(1, (performance.now() - birth) / SHARD_DECODE_MS)
    const e = easeOutCubic(t)
    const jitter = (1 - t) ** 2 * 0.12 * noise.extent
    frame.current++
    const p = posAttr.array as Float32Array
    const c = colAttr.array as Float32Array
    for (let i = 0; i < p.length; i++) {
      const j = t < 1 ? (hash01(i * 13 + frame.current, noise.seed) - 0.5) * jitter : 0
      p[i] = noise.pos[i] + (positions[i] - noise.pos[i]) * e + j
      c[i] = noise.col[i] + (colors[i] - noise.col[i]) * e
    }
    posAttr.needsUpdate = true
    colAttr.needsUpdate = true
    if (cores) {
      cores.getAttribute('iPos').needsUpdate = true
      cores.getAttribute('iColor').needsUpdate = true
    }
    if (halo) {
      fillPicked(p, halo.picks, halo.pos)
      fillPicked(c, halo.picks, halo.col)
      halo.geometry.getAttribute('iPos').needsUpdate = true
      halo.geometry.getAttribute('iColor').needsUpdate = true
    }
    if (t >= 1) done.current = true
  })

  const placements = (
    <Placements shard={given} byRef={byRef} nested={nested} lit={lit} ghost={ghost} world={world} still={still} editing={editing} onPartClick={onPartClick} selected={selectedParts} />
  )
  if (shard.vertices.length === 0) return (given.parts?.length ?? 0) > 0 ? <group scale={scale}>{motion(placements)}</group> : null
  // The nearest hit is on whichever side faces the tap; it answers and stops it
  // there. A placed object's faces carry no map: they are not the workshop's.
  const pick = nested ? {} : { userData: { faceOf: drawn }, ...(onFaceClick ? { onClick: (e: ThreeEvent<MouseEvent>) => { const f = faceOfHit(e); if (f !== null) onFaceClick(e, f) } } : {}) }

  return (
    <group scale={scale}>
      {motion(<>
      {placements}
      {own && shard.mode === 'solid' && index.length > 0 && (
        <group>
          <mesh name="shard-faces" geometry={indexed} frustumCulled={false} renderOrder={lit ? bench.front : order} {...pick}>
            {/* forceSinglePass: three draws a transparent DoubleSide material
                in two passes, flipping its side and looking the program up
                again twice per object per frame, which is pure garbage at a
                high refresh rate (ONOSENDAI's 10 GB desktop tabs, 2026-10-14).
                These faces write depth at opacity 1, so one pass draws the
                same picture, and a see-through shard (its own opacity) keeps
                one pass too: one colour blends the same in either order. A
                ghost keeps two passes: its back must sort behind. The props
                are basicFaceProps (shardFaces.ts), which sets forceSinglePass. */}
            {lit
              ? <meshLambertMaterial vertexColors flatShading side={FrontSide} toneMapped={SHARD_FACES_TONE_MAPPED} {...litFaceProps(opacity, ghost)} />
              // `transparent forceSinglePass` repeat basicFaceProps so singlePass.test.ts's source scan sees this material.
              : <meshBasicMaterial vertexColors side={DoubleSide} toneMapped={SHARD_FACES_TONE_MAPPED} transparent forceSinglePass={!ghost} {...basicFaceProps(opacity, { ghost, world })} />}
          </mesh>
          {lit && inside && (
            <mesh geometry={inside} frustumCulled={false} renderOrder={bench.inside} {...pick}>
              {/* The inside of a face: lit like the outside, at BACK_SHADE of it, so it still reads as inside (shardLight). */}
              <meshLambertMaterial vertexColors flatShading color={BACK_SHADE_COLOR} side={FrontSide} toneMapped={SHARD_FACES_TONE_MAPPED} {...litFaceProps(opacity, ghost)} />
            </mesh>
          )}
        </group>
      )}
      {/* Faces as outlines. A shard with no faces has no edges to draw, so it
          keeps the old single line through its points, which is all there is. */}
      {own && shard.mode === 'lines' && outline && (
        <lineSegments geometry={outline} frustumCulled={false} renderOrder={order}>
          <lineBasicMaterial vertexColors toneMapped={false} {...lineProps(opacity, ghost)} />
        </lineSegments>
      )}
      {own && shard.mode === 'lines' && !outline && shard.vertices.length > 1 && <primitive object={line} />}
      {/* The points: the default disc, or at the object's own `pointsize` in
          POINTS mode (none at 0). The dots under SOLID and LINES keep the
          default size and never glow. */}
      {own && (shard.mode === 'points' || shard.mode === 'solid' || shard.mode === 'lines') && draws.defaultPoints && (
        <points geometry={plain} material={pointMaterial} frustumCulled={false} renderOrder={DOTS_ORDER} />
      )}
      {/* Neither takes taps: a ray would meet the bare quad at the origin, not the points. */}
      {own && cores && <mesh name="shard-point-cores" geometry={cores} material={coreMaterial} frustumCulled={false} renderOrder={DOTS_ORDER} raycast={noRaycast} />}
      {/* A 0% object in the workshop: faint dots, so its author can find it. */}
      {draws.faint && <points name="shard-faint" geometry={plain} material={pointMaterial} frustumCulled={false} renderOrder={DOTS_ORDER} />}
      {/* Unseen, but still what a tap meets: the points whenever the default
          disc is not drawn, and the faces at 0%. A placed object stays one tap
          away however it draws, and FACE still picks a 0% face. */}
      {draws.hitPoints && !draws.faint && <points name="shard-hit-points" geometry={plain} material={pointMaterial} frustumCulled={false} visible={false} />}
      {draws.hitFaces && index.length > 0 && <mesh name="shard-hit-faces" geometry={indexed} frustumCulled={false} visible={false} {...pick}><meshBasicMaterial side={DoubleSide} /></mesh>}
      {halo && haloMaterial && <mesh name="shard-glow" geometry={halo.geometry} material={haloMaterial} frustumCulled={false} renderOrder={HALO_ORDER} raycast={noRaycast} />}
      </>)}
    </group>
  )
}

/** A unit cube's twelve edges, centred on the origin: the placeholder, and the box a selection draws. */
const CUBE_EDGES = new EdgesGeometry(new BoxGeometry(1, 1, 1))

/**
 * Each placed object where its placement stands, or a placeholder there
 * (§1.10): a wireframe cube one unit on a side, in the accent, for anything
 * not fetched, not valid, too deep, a loop, or scaled out of range. Nothing is
 * drawn for a reference still being fetched, so opening an object does not
 * flash cubes before its parts arrive.
 */
function Placements({ shard, byRef, nested, lit, ghost, world, still, editing, onPartClick, selected }: {
  shard: ShardModel
  byRef: Map<string, Resolved>
  nested?: Placed[]
  lit: boolean
  ghost: boolean
  world: boolean
  still: boolean
  editing: boolean
  onPartClick?: (e: ThreeEvent<MouseEvent>, part: number) => void
  selected?: number[]
}): JSX.Element | null {
  const list: Array<{ part: Part; r: Resolved | undefined }> = nested
    ? nested.map((p) => ({ part: p.part, r: p }))
    : (shard.parts ?? []).map((part) => ({ part, r: shard.refs?.[part.ref] ? byRef.get(refKey(shard.refs[part.ref])) : undefined }))
  if (list.length === 0) return null
  return (
    <>
      {list.map(({ part, r }, i) => {
        if (!r) return null
        const model = r.model && r.model.unit + part.step >= 0 && r.model.unit + part.step <= MAX_UNIT ? r.model : null
        const matrix = new Matrix4().fromArray(partMatrix(part, shard.unit, model ? model.unit : shard.unit))
        const box = selected?.includes(i) ? (model ? placedBounds(model, r.children) : null) ?? { min: [-0.5, -0.5, -0.5], max: [0.5, 0.5, 0.5] } : null
        let body: ReactNode = <lineSegments geometry={CUBE_EDGES}><lineBasicMaterial color={ACCENT} toneMapped={false} transparent opacity={ghost ? 0.45 : 0.8} /></lineSegments>
        // The part's own model, so its own opacity, never the parent's (§1.10).
        if (model) body = <ShardMesh shard={model} nested={r.children} lit={lit} ghost={ghost} world={world} still={still} editing={editing} />
        return (
          <group key={i} matrix={matrix} matrixAutoUpdate={false} {...(onPartClick ? { onClick: (e: ThreeEvent<MouseEvent>) => onPartClick(e, i) } : {})}>
            {body}
            {box && (
              <lineSegments
                geometry={CUBE_EDGES}
                position={[(box.min[0] + box.max[0]) / 2, (box.min[1] + box.max[1]) / 2, (box.min[2] + box.max[2]) / 2]}
                scale={[Math.max(box.max[0] - box.min[0], 0.05) + 0.1, Math.max(box.max[1] - box.min[1], 0.05) + 0.1, Math.max(box.max[2] - box.min[2], 0.05) + 0.1]}
              >
                <lineBasicMaterial color={WARN} toneMapped={false} />
              </lineSegments>
            )}
          </group>
        )
      })}
    </>
  )
}
