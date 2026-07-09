# threej — Engine Notes & Roadmap

> **This is a living document. Read it before working on this repo, and update it
> whenever you add or change something meaningful.** It is the source of truth for
> how this project is built and where it's going. See the *Update protocol* at the
> bottom — keeping this current is part of every change, not an afterthought.

**Last updated:** 2026-07-09 (`menu.ts`: optional screen-anchored `MenuDef.anchor` — backflowed from LastSac3D's click-to-target raid-combat popup)

---

## 1. What this is

`threej` started as a single-file Three.js robot demo. We are deliberately growing
it into a **small reusable real-time 3D engine** — not a throwaway project stitched
together. The robot/jail scene is the *content*; the reusable scaffolding under
`src/engine/` is the *engine* and is meant to be lifted into other projects.

Every change should ask: *"Is this a reusable engine capability, project-specific
content, or glue?"* and live in the right place.

---

## 2. Principles

- **Modular, three layers:**
  - `src/engine/` — generic, reusable, knows nothing about robots or ghosts.
  - `src/robot/`, `src/jail/` — project content (the figure, animations, themes,
    ghosts, locations).
  - `src/main.js` + `src/ui.js` — glue / composition root. Wires engine + content
    together; owns no reusable logic.
- **Vite + TypeScript.** Graduated from no-build/CDN once we added npm libs
  (Rapier WASM) and wanted type safety. `npm install` then `npm run dev`. Imports
  use `.js` specifiers that Vite resolves to the `.ts` files. `tsconfig` is lenient
  to start (strict off) and tightened incrementally; `npm run typecheck` stays at 0
  errors. (History: the project began as a single no-build HTML file — that era is
  preserved in the early changelog.)
- **Efficiency is a feature, not an afterthought:**
  - Clamp frame delta (no time-jumps after a backgrounded tab).
  - No per-frame allocations on the hot path (index iteration, not fresh iterators).
  - Share materials across meshes (one `M.body`, etc.) — themes recolor one object,
    and the GPU batches better.
  - Dispose geometries when swapping meshes (part variants) to avoid GPU leaks.
- **Fixed skeleton + swappable variants.** Animatable structure (pivots) stays
  constant; only visual meshes swap. This pattern lets content vary wildly without
  breaking the systems that drive it (animations, theming).
- **Registries over hardcoding.** Animations, themes, locations, ghost forms, part
  variants, and frame callbacks are all data/maps the UI is generated from. Adding
  one is a one-place edit.
- **Verify in the browser, commit clean.** Screenshot-verify changes; squash the
  auto-commit hook's noise into one meaningful commit before pushing (see Gotchas).

---

## 3. Architecture at a glance

```
package.json          deps + scripts (dev/build/preview/typecheck/unpack)
vite.config.ts        Vite config (honors PORT; excludes rapier from pre-bundle)
tsconfig.json         TypeScript (bundler resolution, lenient)
index.html            markup + <script type=module src=/src/main.ts>
styles.css            all UI styling
src/
  main.ts             composition root — builds the world, wires UI, registers frame callbacks
  ui.ts               robot button/swatch DOM wiring (no Three.js knowledge)
  dialogueUI.ts       wires engine/dialogue.ts to the #dialogue box (presentation)
  types/global.d.ts   ambient globals (window.threej)
  engine/             ♻ REUSABLE — copy into any project
    scene.ts            renderer · camera · OrbitControls · resize
    lighting.ts         ambient · sun (shadows) · fill · rim lights · ground bounce
    environment.ts      floor · two-layer grid · glow disc · ground ring
    cameraZoom.ts       one-shot "fly to a target, hold, return" camera move
    followCamera.ts     third-person follow cam: trails a target, damped, aims above it
    particles.ts        one-Points pool, soft procedural sprites; burst/stream/update
    level.ts            data-driven level loader: factories + triggers + spawn; load/unload
    hud.ts              HUD overlay: screen-anchored text/bars + world-anchored markers
    save.ts             localStorage save slots: capture/apply + versioning + list
    bloom.ts            UnrealBloom post-processing (EffectComposer)
    loop.ts             render-loop registry: onFrame(t, dt) + setRender, clamped dt
    assets.ts           GLTF/FBX/OBJ/texture loader (deduped, lazy, skinning-safe clone)
    state.ts            URL-hash build codes: encode/decode + createUrlState
    physics.ts          Rapier (WASM) wrapper: world, ground, addDynamic, step+sync
    audio.ts            Howler wrapper + procedural WAV generator (no asset files)
    ecs.ts              miniplex World + a frame-system registry
    animator.ts         AnimationMixer crossfade controller (named clips, play(name))
    rootMotion.ts       extract planar root-bone displacement → move the character
    stateMachine.ts     tiny FSM (states + transitions) — drives the animator
    blendSpace.ts       1D animation blend ("blend tree"): set(x) weights clips
    input.ts            keyboard + gamepad: axis(), down(code), consume(code)
    dialogue.ts         Ink (inkjs) wrapper: lines/choices/variables, presentation-agnostic
    cutscene.ts         GSAP-backed director: async script of awaitable engine actions
    trigger.ts          flat (XZ) volume zone: update(point) fires onEnter/onExit
    sceneManager.ts     named scenes + cross-fade transitions; boot-reveal + go(name)
    events.ts           typed pub/sub bus: on/once/off/emit/clear/count
    timer.ts            game-loop timers: after/every/tween; pauses with the loop
    shake.ts            trauma-model camera shake: addTrauma(0..1), decays each frame
    pool.ts             generic object pool: acquire/release; zero GC on the hot path
    raycast.ts          click-on-3D: pick/pickAll/pickNDC/onClick/onHover + drag guard
    postfx.ts           one-pass post-FX: vignette · color grade · chromatic abbr · grain
    minimap.ts          top-down minimap via scissor/viewport (zero CPU readback) + dot markers
    settings.ts         typed persistent game settings (localStorage) + graphics quality presets
    menu.ts             stack-based in-game menus: main menu · pause overlay · options submenus
    grid.ts             square-cell grid: world↔cell coords, A*, LoS, range, highlights, plane picking
    behaviorTree.ts     composable AI decision trees: sequence/selector/parallel + decorators + A* ticks
    turnManager.ts      turn-based game skeleton: actor queue, phases, round loop, events, reorder
    inventory.ts        slot-based item storage: stacking, equipment slots, events, item registry
    stats.ts            stat block: named numeric attributes (HP/MP/ATK/DEF), modifiers, regen, events
    fogOfWar.ts         grid-integrated visibility mask: LoS reveal, explored state, shader overlay
    ability.ts          ability / skill set: cooldown tracking, use(), ready events, per-ability ctx
    waypoint.ts         path follower: world-space waypoints, speed, loop/pingPong, reach events
    quest.ts            quest log: multi-task objectives, advance/complete, questComplete events
    platformer.ts       kinematic jump controller: coyote time, jump buffer, variable height, events
    projectile.ts       pooled projectile system: spawn/TTL/gravity, sphere hit detection, events
    deck.ts             card deck (draw/hand/discard/reshuffle) + weighted loot table
    branchDialogue.ts   branching dialogue runner: flags, conditions, once-choices, dynamic text
    dialogueBox.ts      HTML/CSS dialogue box: typewriter, choice buttons (1-9), speaker + portrait
    noise.ts            seeded Perlin noise: noise2/3, fbm, fbm3, heightmap
    statusEffect.ts     timed/stackable status effects (buff/debuff/tick) on a StatBlock
    steering.ts         autonomous AI movement: seek/flee/arrive/wander/pursue/evade/separate
    collision.ts        static AABB world + circle-vs-box SLIDE resolve (+ grid-wall helper); dep-free
    mapMarkers.ts       typed minimap marker layer: quest/npc/enemy/waypoint/item + pulse
    tweens.ts           GSAP preset tweens: popIn/Out, flyIn/Out, fadeIn/Out, shake, stagger, timeline
    portraitStore.ts    speaker-id → image URL map; canvas avatar generator for prototyping
    debugPanel.ts       lil-gui panel + composable bloom/light control helpers
    easing.ts           easing helpers
    video.ts            FMV overlay (skippable, full-screen) + in-world VideoTexture wrapper
  robot/              the figure (content)
    robot.ts            fixed skeleton + swappable part variants → rig + parts API
    animations.ts       9 pose fns (rig, t) + ANIM_COLORS + ZOOM_TARGETS
    themes.ts           6 themes + applyTheme()
  jail/               ghost + location graphics (ported from GhostJail3D)
    ghostMesh.ts        8 procedural ghost forms + float/glow/blink
    locationBuilder.ts  9 prison locations from primitives
    jailScene.ts        active location + ghosts + period/mood light + GSAP transitions
tools/                node-side utilities (run with `node`, not in the browser)
    unpack-unitypackage.mjs   lift assets out of .unitypackage files (no Unity, no deps)
    build-vendor-manifest.mjs scan public/vendor/ → manifest.json for the in-app picker
```

**Composition flow (`main.ts`):** `createScene()` → `addLighting()` /
`addEnvironment()` → `createGrid(scene, opts)` (hidden by default) → `buildRobot()` →
mood light → `createBloom()` → `createPostFX(bloom.composer)` →
`await createPhysics()` + `createAudio()` + `createECS()` → `createJail()` →
`createMinimap()` → `createSettings()` → `createSceneManager()` +
`createMenuSystem()` → menu definitions + scene registration → theme/UI wiring →
`createLoop()` registers frame callbacks + render → `loop.start()` →
`scenes.go('title')` (which pushes the main menu).
The render loop runs (in order): robot pose · ghosts · `physics.step` · `ecs.update`
· lights · camera zoom · `sceneManager.update` · `postfx.update(t)` ·
`bloom.render()` + `minimap.render()`.

---

## 4. Engine module catalog (the reusable API)

Each is framework-free Three.js and has no dependency on robot/jail content.

| Module | Entry | Returns / shape |
|---|---|---|
| `scene.ts` | `createScene({ fov, cameraPos, target, background, fog })` | `{ renderer, scene, camera, controls, BASE_CAM }` (+ wires resize) |
| `lighting.ts` | `addLighting(scene)` | `{ ambient, sun, fill, rimL, rimR, bounce }` |
| `environment.ts` | `addEnvironment(scene)` | `{ floor, gridFine, gridCoarse, glowDisc, groundRing }` |
| `sky.ts` | `createSky(scene, { radius, lights, horizon, followCamera, ease })` | `{ object, setPalette(p, {lerp?}), update(dt), dispose() }` — gradient BackSide dome (horizon→zenith `ShaderMaterial`, `fog:false`, `depthWrite:false`, renderOrder −1000); `SkyPalette` = `{ zenith, horizon, ground?, sunColor, sunIntensity, ambientColor, ambientIntensity, sunDirection?, fogColor? }`. `setPalette` sets a TARGET; `update(dt)` EASES the live palette toward it and each frame writes dome colors + `scene.fog.color` (=horizon) + (if `lights` given) drives the passed-in `{ambient, sun}` color/intensity/direction. Optional `horizon: HorizonSilhouette[]` — dark unlit billboards (mountain/treeline profiles) seated at the dome edge. Game-agnostic: no clock/day-phase knowledge — the caller supplies palettes. |
| `cameraZoom.ts` | `createCameraZoom(camera, controls, { base, lookAt, zoomIn, hold, zoomOut })` | `{ trigger(targetVec3), update(dt, applyLookAt), freeze(), unfreeze(), setDemo(px,py,pz,tx,ty,tz) }` |
| `followCamera.ts` | `createFollowCamera(camera, { target, offset, lookHeight, stiffness, rotateWithTarget, getYaw, obstacles })` | `{ update(dt), snap(), enabled, setTarget(t), target, stiffness, offset }` |
| `particles.ts` | `createParticles(scene, { max, gravity, drag, blending, sizeScale })` | `{ burst(origin, n, opts), stream(origin, dt, rate, opts), update(dt), dispose(), points, count }` |
| `level.ts` | `createLevelLoader(scene, { factories, onTrigger })` | `{ load(data), unload(), update(point), registry, current, spawn }` |
| `hud.ts` | `createHUD(camera, { root, className })` | `{ text(opts), bar(opts), marker(worldPos, opts), update(), layer, dispose() }` |
| `save.ts` | `createSaveSystem({ key, version, capture, apply, storage })` | `{ save(slot), load(slot), has, remove, list(), exportSlot, importSlot }` |
| `bloom.ts` | `createBloom(renderer, scene, camera, { strength, radius, threshold })` | `{ composer, bloomPass, render(), setSize(w, h) }` |
| `loop.ts` | `createLoop(renderer, { maxDelta })` | `{ onFrame((t,dt)=>…)→disposer, setRender(fn), start, stop, elapsed, running }` |
| `assets.ts` | `createAssets({ basePath, onProgress, onLoad, onError })` | `{ loadGLTF, loadModel, loadTexture, loadAll, enableDraco, manager, clear }` |
| `state.ts` | `createUrlState({ debounce })` · `encodeState(obj)` · `decodeState(str)` | `{ read(), write(obj), encode, decode }` |
| `physics.ts` | `await createPhysics({ gravity })` | `{ world, step(dt), addGround, addStaticBox, addDynamic(mesh,shape,{link}), addCharacter(mesh,{radius,half}), remove, links }` |
| `audio.ts` | `createAudio({ volume })` · `toneWav(params)` | `{ load, tone, play, play3D, setListener, setVolume, mute, sounds, Howler }` |
| `ecs.ts` | `createECS()` | `{ world, system(fn), update(dt, t) }` (miniplex `world`) |
| `animator.ts` | `createAnimator(root)` | `{ add(name, clip), play(name, {fade,loop,timeScale}), update(dt), has, stop, current, currentAction }` |
| `rootMotion.ts` | `createRootMotion(target, { bone, getTime })` | `{ apply(), reset(), bone }` |
| `stateMachine.ts` | `createStateMachine(spec, ctx)` | `{ update(dt), set(name), state, time, ctx }` |
| `blendSpace.ts` | `createBlend1D(mixer, stops, { syncPhase })` | `{ set(x), setMaster(w), master, items }` |
| `input.ts` | `createInput({ target, deadzone })` | `{ axis(), down(code), consume(code), gamepadPressed(b), dispose }` |
| `dialogue.ts` | `compileInk(src)` · `createDialogue(story)` | `{ onUpdate(fn), start(knot), advance(), choose(i), run(knot), cancel(), command(name,fn), variable, active }` |
| `cutscene.ts` | `createDirector(extras)` | `{ play(asyncScript), skip(), cx, active }` |
| `trigger.ts` | `createTrigger({ position, radius, once, onEnter, onExit })` | `{ update(point), reset(), inside, position, radius }` |
| `sceneManager.ts` | `createSceneManager({ transition: { duration, color } })` | `{ register(name, def), go(name, opts?), update(dt,t), dispose(), current, busy }` |
| `events.ts` | `createEvents<Schema>()` | `{ on(name, fn)→unsub, once(name, fn)→unsub, off(name, fn), emit(name, payload?), clear(name?), count(name?) }` |
| `timer.ts` | `createTimers()` | `{ after(s, fn)→handle, every(s, fn, {times?})→handle, tween(s, fn(p), {ease?,onComplete?})→handle, cancel(h), cancelAll(), update(dt), pending }` |
| `shake.ts` | `createShake(camera, { maxOffset, maxRoll, traumaDecay })` | `{ addTrauma(amount), update(dt), reset(), trauma, enabled }` |
| `pool.ts` | `createPool<T>(factory, { size, reset, warn })` | `{ acquire()→T, release(obj), releaseAll(), forEach(fn), active, available, size }` |
| `raycast.ts` | `createRaycaster(camera, renderer)` | `{ pick(e, objects, opts?)→hit\|null, pickAll, pickNDC, onClick(objects, fn, opts?)→off, onHover(objects, fn, opts?)→off, raycaster }` |
| `postfx.ts` | `createPostFX(composer)` | `{ pass, uniforms, update(t), vignette:{strength,softness}, colorGrade:{brightness,contrast,saturation}, chromatic:{strength}, grain:{strength} }` |
| `minimap.ts` | `createMinimap(scene, renderer, opts)` | `{ render(), addMarker(obj,opts)→off, setFollow(obj), setRange(r), dispose(), cam, enabled }` |
| `settings.ts` | `createSettings<T>({ defaults, key?, storage? })` · `applyGraphicsQuality(quality, modules)` | `{ get(k), set(k,v), watch(k,fn)→off, reset(k?), all(), defaults }` |
| `menu.ts` | `createMenuSystem({ container?, sounds?, onOpen?, onClose? })` | `{ push(def), pop(), close(), replace(def), refresh(), active, current, depth, layer }` |
| `grid.ts` | `createGrid(scene, { cols, rows, cellSize?, origin?, y?, lineColor?, lineOpacity? })` | `{ worldToCell, cellToWorld, inBounds, setBlocked, getBlocked, setData, getData, neighbors, inRange, distance, lineOfSight, findPath, highlight, clearHighlights, pick, pickNDC, mesh, visible, cols, rows, cellSize, origin, dispose }` |
| `behaviorTree.ts` | `createBehaviorTree<T>(root)` · leaves: `action(fn)` `condition(fn)` `wait(s)` · composites: `sequence(...nodes)` `selector(...nodes)` `parallel(nodes[], opts?)` · decorators: `invert` `repeat(n?)` `repeatUntilFail` `cooldown(s)` `timeout(s)` `alwaysSucceed` `log(label)` | `{ tick(ctx, dt): BtStatus, reset(), root }` |
| `turnManager.ts` | `createTurnManager({ actors, phases?, loop? })` | `{ start, stop, update(dt), advance, skipTurn, skipRound, addActor, removeActor, reorder(fn), on(event, fn)→off, state, active, round, actors, phases }` |
| `inventory.ts` | `createInventory(capacity?)` · `createItemRegistry()` | inventory: `{ add, remove, move, equip, clear, count, has, find, findTag, getSlotByTag, getSlot, setSlotTag, on, slots, capacity }` · registry: `{ define, get, list }` |
| `stats.ts` | `createStatBlock<K>(defs: Record<K, StatDef>)` | `{ get, getBase, getMax, pct, set, setMax, modify, restore, buff, debuff, clearBuff, clearAllBuffs, update(dt), snapshot, on(event, key, fn) }` |
| `fogOfWar.ts` | `createFogOfWar(scene, grid, opts?)` | `{ update(viewer, range?), revealAll, hideAll, isVisible, isExplored, visible, dispose }` |
| `ability.ts` | `createAbilitySet()` | `{ add(def), remove(id), use(id, ctx?)→bool, update(dt), get(id), all(), on(event, fn) }` |
| `waypoint.ts` | `createWaypointFollower(points, opts?)` | `{ update(dt)→bool, setSpeed, goto(i), add, remove, pause, resume, reverse, on(event, fn), position, index, progress, paused, done, points }` |
| `quest.ts` | `createQuestLog()` | `{ add(def)→Quest, remove, get, all, active, completed, advance(qId, taskId, n?), complete(qId, taskId?), on(event, fn) }` |
| `platformer.ts` | `createPlatformerController(opts?)` | `{ update(dt, isGrounded), jump(), releaseJump(), setVelocityX/Z, land(), velocity, grounded, jumping, on(event, fn) }` |
| `projectile.ts` | `createProjectileSystem(capacity?)` | `{ spawn(pos, dir, def, data?)→Projectile\|null, update(dt), check(targets), active(), count, capacity, on(event, fn) }` |
| `deck.ts` | `createDeck<T>(cards)` · `createLootTable<T>(entries)` | deck: `{ shuffle, draw(n), play(id, toDiscard?), discard(id), reshuffle, reset, reinit(cards), inject(card), shelve(card), drawPile, hand, discardPile, isEmpty, on }` · loot: `{ roll(n?, withReplacement?), add, remove, totalWeight }` |
| `branchDialogue.ts` | `createDialogueRunner<C>()` | `{ start(conv, ctx), advance(choiceIdx?), goto(id), end(), setFlag, clearFlag, hasFlag, setFlags, flags, active, running, conversation, on('node'\|'end', fn) }` |
| `dialogueBox.ts` | `createDialogueBox(runner, opts?)` | `{ show(), hide(), complete(), visible, on('open'\|'close', fn), dispose() }` · opts: `typewriterSpeed`, `container`, `position`, `width` |
| `noise.ts` | `createNoise(seed?)` | `{ noise2(x,y), noise3(x,y,z), fbm(x,y,opts?), fbm3(x,y,z,opts?), heightmap(cols,rows,opts?), seed(n) }` |
| `statusEffect.ts` | `createStatusEffectSet()` | `{ apply(def, stats, stacks?), remove(id, stats), has, get, all, clear(stats), update(dt), on(event, fn) }` |
| `steering.ts` | `createSteeringAgent(opts?)` | `{ seek, flee, arrive, wander, pursue, evade, separate, update(dt)→bool, reset, position, velocity, maxSpeed, maxForce }` |
| `combatBehavior.ts` | `createCombatBehavior(opts)` · `createAttackArbiter(slots?)` | behavior: `{ update(dt, ctx), notifyHit(), release(), state, canBeHitReacting }` (states: approach/strafe/windup/commit/recover/stagger/retreat/idle; composes a `SteeringAgent`; game owns damage+clips via `onCommit`/`onEnter`; `movement: 'steer'` (default, the module moves `position`) or `'external'` (a player positions the unit — the module runs only the attack rhythm); optional `resolve?(from,to)→to'` collision hook — in `'steer'` mode every steered position write is slid out of solid geometry (see `collision.ts`), `'external'`/no-hook unchanged) · arbiter: `{ acquire(id)→bool, release(id) }` (per-target token cap so a swarm takes turns) |
| `collision.ts` | `createCollisionWorld()` · `collisionWorldFromGrid(grid)` | `{ addBox(cx,cz,hx,hz), clear(), resolve(fromX,fromZ,toX,toZ,radius)→{x,z}, overlaps(x,z,radius)→bool, count }` — static AABB world (XZ) with circle-vs-box SLIDE resolution: `resolve` applies the desired move then ejects the circle out of every penetrated box along its MIN-penetration axis, so movement parallel to a face survives (glide, not hard-stop); a few fixed iterations settle corners. Robust by contract: never NaN, never teleports, never ends inside a box (falls back to the from-position if a target is fully boxed-in). `collisionWorldFromGrid` builds one wall box per blocked cell (dungeon/tile walls). Dependency-free (no three) — reads plain `{x,z}`. |
| `separation.ts` | `separateBodies(bodies, iterations?)` | body-vs-body non-overlap: given a small set of `{ position: Vector3, radius, weight? }` circles (XZ), gently push every overlapping pair apart along their centre line by the penetration, split by INVERSE weight (Infinity/large = immovable, lighter yields fully, equal = 50/50). Mutates `position` in place; `iterations` (default 2) damped passes keep it SOFT so a crowd settles into a ring instead of vibrating/flinging. Coincident centres get a deterministic nudge (never NaN, y untouched). Does NOT handle walls — the caller re-resolves each nudged body against its `collision.ts` world afterward (order: move → separate → wall-resolve). O(n²), built for a melee (~10 bodies). Complements `combatBehavior`'s in-state `separate` steering with a hard per-frame global pass over EVERY unit (cross-side + player included). |
| `mapMarkers.ts` | `createMapMarkerLayer(minimap)` | `{ add(cat, obj, label?, style?)→handle, addAt(cat, x, z, label?)→handle, integrate(questLog), update(t), removeAll }` |
| `tweens.ts` | named functions | `fadeIn/Out(obj)`, `popIn/Out(obj)`, `flyIn/Out(obj)`, `shake(obj)`, `tweenTo(target,vars)`, `stagger(targets,opts)`, `runSequence(...fns)`, `runParallel(...fns)`, `createTimeline(opts?)` |
| `portraitStore.ts` | `createPortraitStore()` | `{ register(id, src), get(id), autoCanvas(id, color, initials?, size?), preload(ids?) }` |
| `debugPanel.ts` | `createDebugPanel({ title, closed })` · `addBloomControls(gui, bloom, renderer)` · `addLightControls(gui, lights)` | a lil-gui `GUI` + folders |
| `easing.ts` | `easeInOut(t)` | number |
| `firstPersonCamera.ts` | `createFirstPersonCamera(camera, domElement, { sensitivity, minPitch, maxPitch, eyeHeight })` | `{ enable(), disable(), dispose(), requestLock(), updateLook(), placeCamera(pos), enabled, locked, yaw, pitch, sensitivity, forward, right, eyeHeight }` |
| `video.ts` | `createVideoPlayer({ container, fit, skippable, skipDelay, skipHint })` · `createVideoTexture(source, { loop, muted, autoplay, colorSpace })` | player: `{ play(source, opts)→Promise<'ended'\|'skipped'\|'error'>, skip(), stop(), unmute(), playing, el, dispose() }` · texture: `{ texture, video, play(), pause(), unmute(), playing, mutedFallback, dispose() }` |

**Notes for reuse:**
- `bloom.js`: when rendering through the composer, leave `renderer.outputColorSpace`
  at default — `OutputPass` does the sRGB conversion (don't double-convert).
- `loop.js`: `setRender` runs once after all `onFrame` callbacks. `dt` is clamped;
  `t` is accumulated (monotonic, pause-safe), **not** wall-clock.
- `assets.js`: Promise-based + URL-deduped (failed loads evict so retries work).
  `loadModel` dispatches by extension (`.glb/.gltf`, `.fbx`, `.obj`) or a `type`
  override and returns `{ scene, animations }` — `scene` is a **skinning-safe
  clone** (so the same asset can be instanced; uses lazily-imported SkeletonUtils),
  shadows enabled. `loadTexture` handles `.tga` (and the usual web formats). FBX,
  OBJ, TGA, DRACO loaders and the clone util are all lazy-imported — zero cost
  until used. Animating a rigged model:
  ```js
  const { scene, animations } = await assets.loadModel('character.glb');
  root.add(scene);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(animations[0]).play();
  loop.onFrame((t, dt) => mixer.update(dt));
  ```
- `state.js` is generic — it serializes any flat `{ key: string|number }`. The app
  owns the schema: `currentConfig()` reads the live look, `applyConfig()` applies a
  decoded one. `write()` is debounced `replaceState` (no history spam, no reload);
  `read()` parses `location.hash`. In `main.js` every control calls `syncUrl()` on
  change, and `applyConfig(urlState.read())` runs once at boot. Guard re-entrancy
  with an `applying` flag so applying a code doesn't write back mid-load.
- `physics.ts` (Rapier): `await createPhysics()` (WASM init). `addDynamic(mesh,
  shape, { link })` links a mesh to a body — `link:false` lets something else
  (e.g. ECS) own the sync. `step(dt)` clamps the timestep so a stall can't explode
  the integrator. Match `addGround(y)` to your visible floor's y. `addStaticBox`
  makes invisible walls. `addCharacter(mesh, { radius, half })` is a capsule on
  Rapier's KinematicCharacterController: `move(dx, dz)` does move-and-slide
  (blocked by static colliders, shoves dynamic ones via
  `setApplyImpulsesToDynamicBodies`) and follows the mesh. The vendor bot routes
  its locomotion (root motion or scripted) through it — so it collides with the
  cell walls and pushes dropped crates.
- `audio.ts` (Howler): a named sound registry + `toneWav()` so you can ship
  **without audio files** (synthesize blips/thuds). `play()` needs a user gesture
  (browser autoplay policy) — fine when triggered from clicks.
- `animator.ts`: a crossfade layer over `AnimationMixer`. `add(name, clip)` then
  `play(name, { fade })` fades from the current action to the next (the base of a
  state machine). The vendor gallery uses it: switching the Animation dropdown
  crossfades on the same model.
- `rootMotion.ts`: drives the character FROM the animation. Each frame it reads the
  root bone's local horizontal delta, converts it through the bone parent's world
  rotation+scale (unit/orientation correct), adds it to the target's world
  position, and pins the bone's horizontal back so the mesh doesn't double-move.
  Loop wrap is detected via `getTime()` decreasing — so it's unit-independent (no
  magnitude threshold). The vendor "Root motion" toggle uses it for `W Root` clips;
  otherwise a scripted circle. Next: a state machine (Idle↔Walk↔Run) + a Rapier
  capsule so the vendor bot collides.
- `dialogue.ts` (Ink): wraps inkjs and owns story logic only — `onUpdate(s)` emits
  `{ speaker, text, tags, choices }` (or `null` at end); render it however (we use
  a DOM box, `dialogueUI.ts`). `advance()` for a line, `choose(i)` for a branch,
  `run(knot)` resolves at the end (await it in a cutscene), `variable.get/set`.
  Authoring convention: write `"Speaker: text"` and the speaker is split out.
  `compileInk()` compiles `.ink` at runtime (dev); ship precompiled JSON to drop
  the heavier `inkjs/full` compiler. **Tag-driven actions:** register
  `dialogue.command('anim', (arg) => …)` and tag a line `#anim:wave` — the handler
  fires as the line shows (multiple tags per line all fire). The demo registers
  `anim` (robot plays a clip) and `look` (`#look:warden` punches the camera to a
  named framing by reusing `cameraZoom.trigger`; no-op during a cutscene, which owns
  the camera). The DOM presentation (`dialogueUI.ts`) reveals text with a
  typewriter; first click completes the reveal, the next advances.
  **Conditional choices** are pure Ink — `* { talked } [ … ]` only shows when the
  variable holds; the runtime filters them, so nothing extra is needed app-side.
  Variables persist across knots in one `Story`, so a later scene can react to an
  earlier one (the yard inmate's choices change based on whether you talked).
- `cutscene.ts`: a director where a cutscene is an async script —
  `play(async (cx) => { await cx.to(camera.position, {...}); await cx.say('knot'); })`.
  `cx` gives GSAP-backed awaitables (`to`, `wait`, `parallel`) + `say` (runs the
  dialogue); pass domain objects via `createDirector({ camera, dialogue })`. While
  `director.active`, the main loop hands the camera over (skips `zoom.update`).
  `skip()` kills tweens and resolves pending awaits so the script finishes at once.
- `trigger.ts`: a flat XZ zone — `update(point)` each frame fires `onEnter`/`onExit`
  on the edges (`once` latches). Reusable for NPC talk zones, doors, checkpoints,
  hazards. The vendor drive demo puts an NPC ring on the floor; driving into it
  brightens the ring and shows a "press E to talk" prompt — pressing E starts the
  conversation (drive holds still while `dialogue.active`).
- `followCamera.ts`: a third-person camera that trails a `target` with frame-rate-
  independent damping (`1 - exp(-stiffness·dt)`) and aims `lookHeight` above it.
  `rotateWithTarget` swings it behind as the target turns; `snap()` teleports on
  enable (no swoop); pass `obstacles` for raycast wall pull-in. Pass `getYaw` to
  decouple the orbit angle from `target.rotation.y` — e.g. a mouse-drag yaw, so
  the camera orbits independently while the target still turns to face movement
  (LastSac3D's mouse-look rig: right-drag orbits, wheel zooms via `offset.z`).
  **Camera ownership
  is a strict hierarchy** (one driver at a time): cutscene **director** > **follow
  cam** > one-shot **zoom**/OrbitControls. The render loop picks the active owner
  (`if director.active → return; else if followCam.enabled → follow.update; else
  zoom.update`), and `#look` tags no-op unless zoom owns the camera. Enabling follow
  sets `controls.enabled = false`; the vendor "Follow cam" toggle (auto-on with
  Drive) flips it back on release.
- `particles.ts`: one `THREE.Points` pool (one draw call), soft round sprites drawn
  *procedurally* in the fragment shader (no texture). CPU integrates pos/vel/life and
  recycles a ring buffer; colour + size are per-particle so one system covers many
  looks. `burst(origin, n, opts)` for one-shots, `stream(origin, dt, rate, opts)` for
  continuous. The drive demo kicks up dust on footfalls/jump/land at the feet; the
  "VFX" GUI folder has Sparkle/Poof bursts. Additive blending feeds the bloom pass.
- `level.ts`: instantiates a scene from a plain data object — `objects` (each a
  `type` resolved against a factory registry: built-in `box`/`sphere`/`light`/
  `marker` + app-registered ones), `triggers` (flat zones reusing `trigger.ts`,
  fire `onTrigger(t, edge)`), and a `spawn`. `load(data)` tracks everything;
  `unload()`/swapping tears it down. A factory returns an `Object3D` *or* `{ object,
  dispose }` when it owns extra resources — the demo `crate` factory adds a matching
  static physics collider and disposes it on unload (so swapping levels doesn't leak
  colliders). `src/levels.ts` holds demo levels; the "Level" GUI folder swaps them.
- `hud.ts`: a full-screen DOM overlay above the canvas with two element kinds —
  **screen-anchored** `text()`/`bar()` (pinned to a corner/edge/centre via an anchor
  string) and **world-anchored** `marker(worldPos)` that projects to screen every
  `update()` (nameplates, quest markers, floating numbers; auto-hides behind the
  camera). Styling is CSS (`.hud-text`/`.hud-bar`/`.hud-marker`). The demo shows a
  Stamina meter (drains while sprinting in drive) and a "UNIT-07" nameplate over the
  driven robot.
- `save.ts`: named save slots in `localStorage`. State-agnostic — you give it
  `capture()` (return a JSON-serializable snapshot) and `apply(state, meta)`; it owns
  slots, `version`, timestamps, `list()` (newest first), and import/export of the raw
  JSON. Complements `state.ts` (which encodes state into the URL for *sharing*); this
  *persists* across reloads. The demo captures the scene config (reusing
  `currentConfig`) + the active level + the driven robot's pose, and a "Save / Load"
  GUI folder writes/reads slot `slot1` with a HUD toast for feedback.
- `input.ts`: `axis()` gives a movement vector from WASD/arrows + the gamepad left
  stick (deadzoned, clamped to unit). `down(code)` is held-state; `consume(code)`
  is a one-shot edge read for actions (jump on Space). The full character-control
  stack the vendor "Drive (WASD/Space)" toggle assembles:
  **clip → `animator` (crossfade) → `stateMachine` (Idle/Walk/Run/Jump) →
  `input`/`rootMotion` → `physics.addCharacter` (gravity + move-and-slide + jump)
  → world.** `addCharacter().move(dx, dz, dt)` integrates gravity (snap-to-ground
  off while ascending) and returns `{ grounded, vy }`; `jump()` adds vertical
  velocity when grounded.
- `blendSpace.ts`: a 1D blend tree over the mixer. Place clips at parameter values
  (`Idle@0, Walk@1, Run@2`); `set(x)` weights the two bracketing clips so motion
  blends continuously (no threshold pop). `setMaster(w)` scales the whole blend —
  the drive mode fades it out and a jump clip in while airborne. `syncPhase` lines
  the active clips' footfalls up so walk↔run doesn't slide. Pairs with
  `stateMachine` (locomotion blend tree *inside* a movement state).
- `stateMachine.ts`: a generic FSM — states with `enter/exit/update` hooks and
  `transitions: [{ to, when(ctx, timeInState) }]`. `update(dt)` runs the current
  state then takes the first satisfied transition. A shared `ctx` carries inputs +
  the animator. The vendor "Wander (AI)" toggle uses it (Idle↔Walk on random
  timers); pair it with `animator` for Idle↔Walk↔Run character control.
- `ecs.ts` (miniplex): `world.add({...components})`, query with
  `world.with('a','b')`, `system((world, dt, t) => …)`, drive with
  `ecs.update(dt, t)` from the loop. The demo's dropped props are entities
  `{ mesh, body, ttl }` with a sync system (mesh ← body) and a ttl despawn system.
  Iterate a snapshot (`[...world.with('ttl')]`) when removing during iteration.
- `events.ts`: a typed pub/sub bus. Define an event schema for your game —
  `type GameEvents = { 'player:died': { score: number }; 'level:change': { name: string } }`
  — then `createEvents<GameEvents>()` gives fully typed `emit`/`on`/`once`. Without
  the generic, payloads are `any`. `on()` returns an unsubscribe function (no string
  token needed). Handlers that throw are caught and logged so they don't block other
  listeners. `once()` is self-removing, race-safe (fires at most once even under
  concurrent calls). Use this to decouple scenes, systems, and UI: the HUD listens
  for `'player:died'` without knowing about the physics system; the scene manager
  listens for `'level:complete'` without knowing about the game loop.
- `timer.ts`: game-loop-integrated timers that run on the loop's accumulated `dt`.
  Unlike `setTimeout` or GSAP, they pause automatically when the loop stops (tab
  hidden, scene paused). `after(s, fn)` fires once; `every(s, fn, { times })` fires
  repeatedly (forever or N times); `tween(s, fn(progress), { ease, onComplete })`
  drives a 0→1 progress value over `s` seconds — wire it to a health bar, fade,
  or lerp. Every call returns a `{ cancel(), active }` handle. The `while`-loop in
  `every` handles large `dt` spikes (fires each missed interval) without exploding,
  thanks to `loop.ts` clamping dt at 0.1 s. Pairs naturally with `events` and
  `shake` (`timer.after(0.5, () => shake.addTrauma(0.6))`). Used in the demo to
  drive the HUD save toast and the "escalating shakes" VFX demo.
- `shake.ts`: trauma-model camera shake (Jan Bitters, *Game Feel*). `addTrauma(0..1)`
  accumulates; multiple hits sum naturally (capped at 1). Each frame trauma decays at
  `traumaDecay` units/sec; the actual displacement is `trauma²` (squared = punchy
  onset, fast trailing-off). Offset is applied in camera-local space (right + up axes
  via `camera.quaternion`, zero per-frame allocation), plus a roll offset on
  `camera.rotation.z`. Since `lookAt` resets roll to ~0 each frame, roll accumulation
  naturally clears. **Call `shake.update(dt)` LAST** in your camera frame callback —
  after OrbitControls / followCam / zoom have positioned the camera. `reset()` zeros
  trauma instantly (use on scene transitions so shake doesn't carry across). Trauma
  guide: 0.15–0.25 subtle · 0.3–0.45 medium · 0.5–0.7 strong · 0.75–1.0 maximum.
- `sceneManager.ts`: named scenes with async lifecycle hooks — `enter(prev)`,
  `update(dt, t)`, `exit(next)`. `go(name)` cross-fades: a full-screen DOM overlay
  fades to the transition color (default `#000`), the outgoing `exit` runs, the
  incoming `enter` runs, then it fades back out. The overlay starts at `opacity:1`
  so the very first `go()` is a "boot reveal" (no preceding flash). Call
  `sceneManager.update(dt, t)` each frame (routes to the active scene's `update`).
  Register chainably: `sm.register('title', {...}).register('game', {...})`. Check
  `sm.busy` to skip redundant transitions (e.g. the title "click to start" guard).
  The demo uses a title scene (full-screen DOM overlay, blinking "PRESS ENTER",
  Enter/click starts) and a game scene (existing content). A "↩ Main menu" GUI
  button and `window.threej.scenes.go('title')` both return to the title.
- `pool.ts`: generic object pool for any `T`. `createPool(factory, { size, reset })`
  pre-warms `size` objects via `factory()` at startup (one allocation burst, then
  zero allocations on the hot path). `acquire()` returns a free object or grows
  with a console warning if exhausted. `release(obj)` calls your `reset()` (hide,
  remove from scene, zero velocity — whatever "blank slate" means for `T`) then
  returns it. `releaseAll()` returns everything at once (good for level-clear).
  `forEach(fn)` iterates all currently active objects — use this for per-frame
  updates instead of your own Set. Pairs with `timer.after` for auto-return:
  `timer.after(2, () => pool.release(bullet))`. Demo: 12 pre-allocated orb meshes,
  "Pool: orb burst" button in the VFX GUI fires 5 in a ring, each released after 1.5 s.
- `raycast.ts`: wraps `THREE.Raycaster` with mouse/pointer helpers and a drag-
  distance guard. `pick(e, objects, { recursive })` returns the closest
  `THREE.Intersection` or `null`. `pickAll` returns every hit. `pickNDC(x, y, objects)`
  picks from NDC coordinates — use this for crosshair / controller reticles (pass
  `0, 0` for screen centre). `onClick(objects | () => objects, fn, { recursive, maxDrag })`
  attaches a click listener to the renderer canvas; if the pointer moved more than
  `maxDrag` pixels (default 5) between mousedown and click, it skips the handler
  (orbit drags don't accidentally trigger picks). `onHover` does the same for
  `pointermove`. Both return cleanup functions. The demo wires `onClick([robot.rig],
  hit => { audio.play('blip'); shake.addTrauma(0.12); vfx.burst(hit.point, …) },
  { recursive: true })` — clicking any part of the static robot fires a tactile response.
- `audio.ts` (spatial audio): `play3D(name, pos, { rate, volume, refDistance,
  rolloffFactor })` plays a sound at a world-space `{x,y,z}` position — Howler sets
  up a Web Audio `PannerNode`. The sound attenuates with distance from the listener.
  `setListener(pos, forwardVec, upVec)` updates `Howler.pos()` / `Howler.orientation()`
  (the Web Audio `AudioListener`). Call it once per frame after positioning the camera:
  ```ts
  const fwd = new THREE.Vector3(), up = new THREE.Vector3()
  loop.onFrame(() => {
    fwd.set(0,0,-1).applyQuaternion(camera.quaternion)
    up.set(0,1,0).applyQuaternion(camera.quaternion)
    audio.setListener(camera.position, fwd, up)
  })
  ```
  Raise `refDistance` (default 1) for room-scale scenes where the default drop-off
  is too aggressive. Demo: physics prop `thud` is now `play3D` (panned from where
  it lands); the listener syncs to the camera each frame.
- `firstPersonCamera.ts`: pointer-lock mouselook (Chrome's Pointer Lock API), split into two
  pieces so movement and camera placement stay decoupled: `updateLook()` recomputes
  `camera.quaternion` from yaw/pitch AND the planar (yaw-only, pitch ignored) unit
  `forward`/`right` vectors used for movement — call it once per frame before
  reading them. `placeCamera(pos)` sets `camera.position` to `pos + (0,eyeHeight,0)`
  — call it AFTER moving the character, so the eye sits at the just-resolved
  position with zero lag. Same ownership rule as `followCamera.js`: set
  `controls.enabled = false` (and, if driving the camera fully outside the
  zoom/followCam/shake pipeline like a demo scene does, `zoom.freeze()` too) while
  enabled. `requestLock()` must be called from a real user gesture (click); the
  demo's `fpsDemo.ts` treats the first click as "arm pointer lock", not "shoot", so
  the click that engages the mouse doesn't also fire a shot. **Gotcha:** if your
  own per-frame callback sets `camera.position`/`quaternion` directly (as this one
  does), register it AFTER any code that calls `shake.update(dt)` — `loop.onFrame`
  callbacks run in registration order, so a scene-level callback added during
  `enter()` runs after the early-registered global camera/shake callback and would
  silently overwrite its offset every frame. `fpsDemo.ts` sidesteps this by using a
  screen-flash overlay for hit-feedback instead of `shake`.
- `video.ts`: real video playback, two independent pieces. `createVideoPlayer(opts)`
  is a full-screen `<video>` overlay (self-contained CSS, injected once) for FMV
  cutscenes — `play(source, { muted, loop })` accepts either a URL string (a real
  `.mp4`/`.webm` file) or a `MediaStream`, and resolves `'ended' | 'skipped' |
  'error'` (never rejects, so it's always safe to `await`). Skippable by default
  (Esc/Space/click) after `skipDelay` seconds, so a hard cut can't be insta-
  skipped by a stray keypress. **Autoplay-with-sound gotcha:** browsers block
  unmuted `video.play()` outside a fresh user gesture; `play()` catches the
  rejection, retries muted, and shows a "🔇 Click for sound" affordance —
  `unmute()` is also exposed for a manual GUI/HUD button. `createVideoTexture
  (source, opts)` wraps a `<video>` in a `THREE.VideoTexture` for in-world
  screens/monitors — three.js re-samples the current frame every render
  automatically, so there's no per-frame `update()` call to wire up; just set
  `material.map = handle.texture`. It has the same unmuted-autoplay-blocked
  fallback as the player (retries muted, sets `mutedFallback = true`) — but
  since an in-world screen has no overlay to put a "click for sound" hint on,
  the caller decides how to surface `unmute()` (a GUI button, a HUD prompt,
  whatever fits the scene). Both accept a `MediaStream`, not just a URL
  — `canvas.captureStream()` (or a webcam via `getUserMedia`) works directly,
  which is how the demo shows real playback with zero video *asset* files: an
  animated `<canvas>` redrawn every frame feeds BOTH the in-world monitor and
  the FMV overlay live via one shared `MediaStream` (see the Gotchas note below
  on why the demo doesn't bake it into a file via `MediaRecorder` first).
  **Composes with `cutscene.ts` for free**: `createDirector`
  spreads its `extras` object directly onto `cx` (`cx = { ...extras, ... }`), so
  `createDirector({ camera, dialogue, video: videoPlayer })` makes `await
  cx.video.play(url)` work inside a cutscene script with zero changes to
  `cutscene.ts` — no video-specific hardcoding needed there, unlike `cx.say()`
  which IS hardcoded to `extras.dialogue` (that one's baked in because every
  cutscene needs dialogue; video is opt-in per project).
- `postfx.ts`: one `ShaderPass` appended AFTER `OutputPass` so effects run in sRGB
  space. All four effects share one extra draw call. GLSL uniforms default to
  "no effect" (0): `uVigStr=0` → no vignette; `uChroma=0` → no aberration; `uGrain=0`
  → no noise; color grade at (0,0,0) → identity. Wire to lil-gui by passing the
  uniform object directly: `gui.add(postfx.uniforms.uVigStr, 'value', 0, 1)`. Call
  `postfx.update(t)` each frame to animate film grain. `applyGraphicsQuality` in
  `settings.ts` sets vignette + saturation to match the quality preset.
- `minimap.ts`: uses `renderer.setScissor` + `renderer.setViewport` to paint an
  `OrthographicCamera` (top-down, `up=(0,0,-1)`) into a corner of the existing canvas
  — zero CPU readback, zero extra WebGL contexts. A `position:fixed` CSS div sits on
  top for the circular border/glow ring. A Canvas2D overlay draws coloured dot markers.
  `render()` must be called AFTER `bloom.render()` (or the main render), since it
  composites on top of the already-drawn frame. `setFollow(obj)` recenters the view on
  a moving character. `addMarker(obj, { color, label })` returns a cleanup fn.
  Coordinate math: `mx = (rel.x/range)*size/2 + size/2`, `my = (rel.z/range)*size/2 + size/2`
  (GL's `up=(0,0,-1)` maps -Z to canvas top → positive z increases downward on the dot canvas).
- `settings.ts`: generic typed settings via `createSettings<T>({ defaults })`. On
  construction, loads from `localStorage` (type-guarded: stored key ignored if its
  `typeof` changed). `set(k, v)` saves + fires watchers synchronously; `reset(k?)`
  restores one key or all. Wire startup state by calling `get()` + `applyGraphicsQuality`
  immediately after creation, then register `watch()` for future changes.
  `applyGraphicsQuality(quality, { bloom, renderer, postfx })` applies one of four
  presets (low/medium/high/ultra): bloom strength/radius/threshold, renderer pixel
  ratio, and postfx vignette/saturation. Pass only the modules you have.
- `menu.ts`: a stack-based menu system — `push(MenuDef)` displays a card;
  `pop()` returns to the previous menu; `close()` clears the stack. A `MenuDef`
  is a plain object with `title`, `items`, `backdrop` (`'none'|'dim'|'blur'`),
  `closeable` (false = Escape disabled, good for title-screen roots), an
  optional `anchor` (`{x, y}` plain SCREEN pixels — e.g. a clicked object
  projected through your own camera; the module has no camera/3D knowledge of
  its own), and `onEnter`/`onExit` lifecycle hooks. Omit `anchor` and the card
  centers exactly as before (the default, unaffected); set it and the card
  renders near that point instead, clamped so it's never partially off-screen
  at any viewport size — good for a contextual popup next to whatever was
  clicked, not just full-screen modals. Item types: `button` (label + action +
  optional `disabled()`), `slider` (get/set + min/max/step + optional `format`),
  `toggle` (get/set), `select` (get/set + options array or `{Label: value}` map),
  `header` (decorative section label), `separator` (ruled line), `back`
  (shorthand for `pop()`). CSS is injected once into `<head>` (matches the engine's
  dark blue-purple palette). Keyboard: ↑↓ navigate, ←→ adjust sliders/selects,
  Enter/Space confirm, Escape pop (if `closeable !== false`). Mouse: hover
  highlights, click activates, native range input for sliders. `refresh()` re-reads
  all get() values into the current card (call if settings changed externally while
  open). `menus.active` is the frame-check for blocking game input.
  ```ts
  // Typical wiring:
  const menus = createMenuSystem({ sounds: { navigate: () => audio.play('blip') } })
  const pauseMenu: MenuDef = {
    title: 'Paused', backdrop: 'blur',
    items: [
      { type: 'button', label: 'Resume', action: () => menus.close() },
      { type: 'button', label: 'Options', action: () => menus.push(optionsMenu) },
    ],
  }
  // In game loop:
  loop.onFrame(() => { if (!menus.active && input.consume('Escape')) menus.push(pauseMenu) })
  // Block game input while menu is open:
  loop.onFrame((t, dt) => { if (menus.active) return; /* game logic */ })
  ```
- `grid.ts`: a square-cell tactical grid for strategy/tactics games. Default
  `origin` centers the grid at world origin (cell (0,0) at the bottom-left corner);
  all cells are 1 world-unit squares by default. `mesh` (a `THREE.LineSegments`)
  is added to the scene automatically — toggle `grid.visible`. Coordinate helpers:
  `worldToCell(x, z)` returns `{ col, row }` or null if outside bounds;
  `cellToWorld(col, row)` returns the world-center of a cell. Cell state:
  `setBlocked(col, row, true)` marks a cell impassable (A* skips it); `setData`/
  `getData` attach arbitrary game objects (units, terrain type, etc.). Queries:
  `neighbors(col, row, diagonal?)` returns adjacent cells; `inRange(col, row, N, mode)`
  returns cells within N steps (`'manhattan'` = diamond, `'chebyshev'` = square,
  `'euclidean'` = circle) — geometric, ignores blocked state; `lineOfSight(a, b)`
  walks Bresenham's line and returns false if any cell is blocked; `findPath(from, to,
  { diagonal? })` runs A* with a binary min-heap (returns `Cell[]` path or null if
  unreachable). Visual: `highlight(cells, color, alpha)` builds a merged-quad
  `BufferGeometry` (one draw call per layer) and returns a cleanup function; stack
  multiple layers freely; `clearHighlights()` removes all. Picking: `pick(event,
  camera, renderer)` converts a `PointerEvent` to a `Cell` by intersecting the grid
  plane (no mesh in the scene needed); `pickNDC(nx, ny, camera)` does the same from
  NDC — use for crosshair / controller reticle.
  ```ts
  const grid = createGrid(scene, { cols: 12, rows: 12, cellSize: 1 })
  grid.visible = true

  // Highlight movement range (diamond) + selected cell
  const offMove = grid.highlight(grid.inRange(col, row, 4), 0x3366ff, 0.28)
  const offSel  = grid.highlight([{ col, row }], 0xffcc00, 0.75)

  // A* path around a blocked wall
  grid.setBlocked(6, 4, true)
  const path = grid.findPath({ col: 2, row: 6 }, { col: 10, row: 6 })
  if (path) grid.highlight(path, 0x44ff88, 0.50)

  // Click-to-pick (add drag guard in your app)
  canvas.addEventListener('pointerup', e => {
    const cell = grid.pick(e, camera, renderer)
    if (cell) console.log(cell.col, cell.row)
  })
  ```
- `turnManager.ts`: turn-based game skeleton. `actors` is the queue; `phases`
  (default `['action']`) is a list of named sub-steps each actor goes through
  per turn. `advance()` steps to the next phase, then next actor, then next
  round — one call does the right thing at every stage. `skipTurn()` jumps the
  current actor past all remaining phases. `skipRound()` advances past all
  remaining actors in the round. `reorder(fn)` re-sorts the queue without
  interrupting the in-flight turn — call it inside `on('roundStart')` to apply
  initiative/speed order each round. Events fire in order:
  `roundStart → turnStart → phaseChange → … → turnEnd → roundEnd → roundStart …`
  AI actors: in `on('turnStart')` check `s.actor.team !== 'heroes'` and
  schedule `timer.after(delay, () => turns.advance())` for each phase. The
  player's turn is just waiting for input that calls `turns.advance()`.
  ```ts
  const turns = createTurnManager({
    actors: [{ id: 'player', team: 'pc' }, { id: 'goblin', team: 'ai' }],
    phases: ['move', 'attack'],
  })
  turns.on('turnStart', s => {
    if (s.actor.team === 'ai')
      runAI(s.actor).then(() => turns.advance())
  })
  loop.onFrame((_, dt) => turns.update(dt))
  turns.start()
  ```
- `inventory.ts`: slot-based item storage. `createInventory(capacity)` returns
  an inventory of fixed size; `createItemRegistry()` is a shared item-template
  store (define once, instance as many times as needed). Each slot holds an
  `ItemStack | null` plus an optional `tag` string for equipment slots
  (`'weapon'`, `'head'`, etc.). `add(item, n)` fills partial stacks first
  (if `item.stackSize > 1`), then opens new slots; returns
  `{ added, overflow }` — check overflow to know if items were lost. `equip(item,
  tag)` places the item in the tagged slot and returns the displaced item so
  the caller can re-add it to the main bag. `on('add'|'remove'|'move', fn)`
  hooks are useful for HUD pickups and quest tracking. Slot tags are the
  lightweight alternative to a separate "equipment screen" inventory.
  ```ts
  const items = createItemRegistry()
  items.define({ id: 'sword', name: 'Iron Sword', data: { atk: 10 } })
  items.define({ id: 'potion', name: 'Potion', stackSize: 10 })

  const bag = createInventory(20)
  bag.setSlotTag(0, 'weapon')
  bag.on('add', ev => hud.toast(`+ ${ev.item.name}`))

  bag.add(items.get('sword')!)
  const displaced = bag.equip(items.get('sword')!, 'weapon')   // → null or old item
  bag.add(items.get('potion')!, 5)
  console.log(bag.count('potion'))   // 5
  ```
- `behaviorTree.ts`: stateful behavior trees for NPC/unit AI. Nodes are plain
  objects `{ tick(ctx, dt): BtStatus, reset() }` — compose with factory functions
  or implement your own. **Stateful resume**: composites track which child was
  Running and resume from it on the next tick (don't restart from scratch).
  `createBehaviorTree<T>(root)` wraps the root with a named `tick(ctx, dt)` and
  `reset()`. Pass your game-state as `ctx` — it flows to every node; define its
  shape with a TypeScript generic for type-safe leaf functions.
  Node guide:
  - `sequence`: AND — advances child-by-child; fails fast on first failure;
    succeeds when all children succeed.
  - `selector`: OR — tries children in order; succeeds on the first success;
    fails only when all children fail. Use selector-of-sequences to build
    priority-ordered AI branches (attack → flee → patrol).
  - `parallel`: runs ALL children every tick; configurable success/fail thresholds
    (`succeed: N` / `fail: N`). Good for concurrent behaviours (aim AND move).
  - `condition`: instant predicate — success or failure, never running. Pair with
    `sequence` to gate a branch: `sequence(condition(ctx => ctx.hp > 0), ...)`.
  - `action`: the workhorse leaf — return 'success'/'failure'/'running'. Long-
    running actions hold 'running' across multiple frames.
  - `wait(s)`: holds 'running' for s seconds then returns 'success'. Use inside
    sequences for delays (`action → wait(1) → action → ...`).
  - `repeat(child, n?)`: loops child N times then 'success' (0 = forever, always
    'running'). Returns 'failure' immediately if child fails.
  - `cooldown(child, s)`: rate-limits an action; returns 'failure' for s seconds
    after the action completes. Timer persists across tree resets.
  - `timeout(child, s)`: forces 'failure' if child takes longer than s seconds.
  - `log(label, child)`: logs status transitions — development/debugging tool.
  ```ts
  type GuardCtx = { canSeePlayer: boolean; attack(): void; patrol(dt: number): BtStatus }
  const tree = createBehaviorTree<GuardCtx>(
    selector(
      sequence(
        condition(ctx => ctx.canSeePlayer),
        action(ctx => { ctx.attack(); return 'success' }),
        wait(0.5),          // brief pause between attacks
      ),
      action((ctx, dt) => ctx.patrol(dt)),
    )
  )
  loop.onFrame((_, dt) => tree.tick(guardCtx, dt))
  ```
- `debugPanel.ts` helpers are composable — add only the folders a project needs,
  or call `gui.add(...)` directly for anything bespoke.
- `stats.ts`: named numeric attributes for any entity (player, enemy, item). Each
  stat has a `base`, optional `min`/`max` clamp, and optional `regen` (units/sec).
  **Modifiers** (`buff`/`debuff`) are named and additive: effective = clamp(base + Σmods).
  Replace the same `id` to update a buff rather than stack it. `on('depleted', 'hp', fn)`
  fires when the stat first reaches its minimum. `on('recovered', …)` fires when it
  rises above minimum. `update(dt)` applies regen — call from `loop.onFrame`.
  ```ts
  const stats = createStatBlock({
    hp:  { base: 100, max: 100, regen: 2 },
    atk: { base: 15 },
  })
  stats.on('depleted', 'hp', () => die())
  stats.buff('atk', 'haste', 10)    // +10 attack
  stats.clearBuff('atk', 'haste')   // remove it
  loop.onFrame((_, dt) => stats.update(dt))
  ```
- `fogOfWar.ts`: visibility mask over a `Grid`. Creates a shader-based overlay (one
  draw call, per-cell opacity via `fogOpacity` vertex attribute). Three states per cell:
  **visible** (0 opacity), **explored** (dim `exploredOpacity`), **unseen** (full
  `unseenOpacity`). Call `update(viewerCell, range?)` each time the viewer moves —
  it clears the previous LoS, marks the viewer's own cell, then recomputes via
  `grid.inRange` + `grid.lineOfSight`. Blocked cells naturally occlude vision.
  Note: `grid.inRange` excludes the origin cell, so the viewer's own cell is handled
  separately inside `update()`.
  ```ts
  const fog = createFogOfWar(scene, grid, { sightRange: 5 })
  fog.visible = true
  loop.onFrame(() => fog.update(viewerCell))
  if (fog.isVisible(enemy.col, enemy.row)) renderEnemy()
  ```
- `ability.ts`: cooldown-tracked named actions. `use(id, ctx)` calls the ability's
  `use(ctx)` function if the cooldown is zero, starts the timer, and fires `'use'`.
  If the ability function returns `false` the cooldown is NOT started (ability
  cancelled itself — useful for "not enough mana" guards). `on('ready', fn)` fires
  when a cooldown reaches zero. Pair with `stats.ts` for resource costs:
  ```ts
  abilities.add({ id: 'heal', cooldown: 8,
    use(ctx) {
      if (ctx.stats.get('mp') < 10) return false   // cancel — mp too low
      ctx.stats.modify('mp', -10)
      ctx.stats.modify('hp', +30)
    }
  })
  loop.onFrame((_, dt) => abilities.update(dt))
  ```
- `waypoint.ts`: follows a list of `THREE.Vector3Like` world-space points at a fixed
  speed. Interpolates `position` between segments each frame. `loop: true` wraps,
  `pingPong: true` reverses at each end. `on('reach', i)` fires when each waypoint is
  reached; `on('complete', i)` fires at the end of a non-looping path. `goto(index)`
  teleports the follower to a specific waypoint and resumes. Sync to a mesh in your
  frame handler — the follower owns no Three.js object.
  ```ts
  const patrol = createWaypointFollower(corners, { speed: 4, loop: true })
  loop.onFrame((_, dt) => { patrol.update(dt); guard.position.copy(patrol.position) })
  ```
- `platformer.ts`: kinematic jump controller. The caller owns position and ground detection;
  the controller owns velocity and timing state. Pattern each frame:
  1. Check if character touches ground → `isGrounded: boolean`
  2. `ctrl.update(dt, isGrounded)` — applies gravity, advances timers
  3. `mesh.position.addScaledVector(ctrl.velocity, dt)` — integrate position
  4. Clamp `mesh.position.y` to floor if needed; call `ctrl.land()` on first touch.

  **Coyote time**: after walking off a ledge, `jump()` still fires for `coyoteTime` seconds
  (default 0.12 s). Timer starts the moment ground contact is lost.
  **Jump buffer**: if `jump()` is pressed `jumpBuffer` seconds before landing (default 0.15 s),
  the jump fires automatically the instant the character lands.
  **Variable height**: call `releaseJump()` on button-up to multiply `vel.y` by `cutoffFactor`
  (default 0.35) for shorter arcs.
  Horizontal velocity (`vel.x`, `vel.z`) is never touched by the controller — set it via
  `setVelocityX/Z` or by directly setting `ctrl.velocity.x/z` from your input system.

- `projectile.ts`: pooled projectile logic. `createProjectileSystem(capacity)` pre-allocates
  `capacity` projectile slots (default 64) — zero allocations on the hot path.
  `spawn(pos, dir, def)` claims a free slot and launches it; returns null if the pool is full.
  `update(dt)` ticks age, applies optional gravity, integrates position, and expires TTL-dead
  projectiles (fires `'expire'`). `check(targets)` does sphere-sphere collision each frame;
  first hit per projectile fires `'hit'` and despawns the projectile.
  Rendering is the caller's responsibility — iterate `system.active()` and sync to an
  `InstancedMesh` or `Points` geometry. `count` gives the active count for `instancedMesh.count`.

- `deck.ts`: a card deck is any `{ id: string }[]`. `shuffle()` Fisher-Yates-randomizes the
  draw pile. `draw(n)` moves cards from the top of the draw pile to the hand, firing `'empty'`
  if the pile runs out. `play(id, toDiscard?)` removes a card from the hand (permanently, or to
  the discard pile). `discard(id)` moves it to discard without removing. `reshuffle()` shuffles
  the discard pile back into the draw pile; `reset()` collects all three piles and reshuffles.
  `createLootTable(entries)` builds a weighted-random pool: `roll(n, withReplacement?)` returns
  n items, defaulting to with-replacement (independent draws). Without-replacement: shuffles a
  copy and slices the first n entries by weight order.

- `quest.ts`: a quest has an `id`, `title`, and a list of tasks each with a
  `required` count (default 1). `advance(questId, taskId, n?)` increments a task's
  counter and fires `'taskComplete'` when it hits `required`, then `'questComplete'`
  (+ `def.onComplete()`) when all tasks are done. Already-complete tasks and quests
  silently no-op. `complete(questId)` force-completes the entire quest at once.
  ```ts
  quests.add({ id: 'intro', title: 'Get started',
    tasks: [{ id: 'move', label: 'Move 10 tiles', required: 10 }],
    onComplete: () => player.xp += 100,
  })
  onPlayerMove(() => quests.advance('intro', 'move'))
  quests.on('questComplete', q => hud.showBanner(`✓ ${q.def.title}`))
  ```

- `branchDialogue.ts`: data-driven conversation trees separate from the linear Ink
  dialogue. Each `DialogueConversation` has an `id`, a `start` node id, and a flat
  `nodes` array. Nodes have `text` (static string or `(ctx, flags) => string`),
  optional `choices`, and a default `next` id (undefined = end conversation). The
  **flag store** is a `Set<string>` that persists across conversation restarts on the
  same runner instance — use it for "player chose X" state across scenes. Key features:
  - **`once: true`** on a choice: disappears after first selection (keyed by conv+node+index).
  - **`requireFlag` / `blockFlag`** shorthand: show/hide choices based on flag presence.
  - **`setFlag`** on nodes *or* choices: adds flags as a side-effect of entering/selecting.
  - **`condition(ctx, flags)`** on nodes: if false, the node is skipped and `next` is followed.
  - **`onEnter / onSelect`** callbacks: imperative side-effects (give items, play SFX, etc.).
  - **`goto(nodeId)`**: jump to any node mid-conversation (e.g. from a custom `onSelect`).
  - `advance(choiceIndex)`: for auto-nodes (no visible choices) pass no arg; for choice
    nodes pass the **index into `active.choices`** (not the original array — filtered choices
    are index-rebased for the UI layer).
  ```ts
  const runner = createDialogueRunner()
  runner.on('node', active => ui.show(active.text, active.choices))
  runner.on('end',  () => ui.hide())
  runner.setFlag('met-guard')          // pre-seed flags from save
  runner.start(wardenConv, {})
  // user picks choice 1
  runner.advance(1)
  ```

- `dialogueBox.ts`: self-contained HTML/CSS overlay for `branchDialogue`. Injects a
  single `<style>` tag (idempotent) and appends a `.db-overlay` div to `container`
  (default `document.body`). Handles all wiring to the runner automatically — you only
  need to call `runner.start()`. Features:
  - Typewriter text at configurable chars/sec (0 = instant).
  - Space/Enter: skip typewriter first, then advance auto-node.
  - 1-9 keys and click: select choice.
  - Escape: skip typewriter only.
  - Speaker name displayed in blue. Portrait `<img>` shown when `node.portrait` is set.
  - CSS custom properties: `--db-width` (max-width, default 680px); extend by overriding
    `.db-box`, `.db-speaker`, `.db-choice` in your own stylesheet.
  - `dispose()` removes DOM and unsubscribes runner events.

- `noise.ts`: seeded **Perlin noise** — no runtime dependency, pure JS. Uses Mulberry32
  PRNG for the permutation shuffle, giving fully deterministic output from the seed.
  `noise2(x, y)` and `noise3(x, y, z)` return raw Perlin in −1 to 1. `fbm` runs
  multi-octave composition (default 6 octaves, lacunarity 2, gain 0.5) and remaps to
  0–1. `heightmap(cols, rows, opts)` fills a `Float32Array` for direct vertex
  displacement — index as `heightmap[row * cols + col]`.
  ```ts
  const n = createNoise(42)
  // Terrain vertex displacement
  const hm = n.heightmap(64, 64, { octaves: 5, frequency: 0.03, scaleX: 1/64, scaleZ: 1/64 })
  const pos = geo.attributes.position
  for (let i = 0; i < pos.count; i++) pos.setY(i, hm[i] * 20)
  pos.needsUpdate = true; geo.computeVertexNormals()
  // Animation jitter
  loop.onFrame(t => mesh.position.y = 1 + n.fbm(t * 0.4, 0) * 0.3)
  // Re-seed without new object
  n.seed(99)
  ```

- `statusEffect.ts`: effects sit on top of a `StatBlock` — they don't own the stats, they
  call `buff/debuff/clearBuff` on apply/remove and `modify` on tick. This keeps the stat
  block as the single source of truth. Design rules: `onApply` and `onRemove` MUST be
  symmetric (same buff id); `maxStacks > 1` allows re-apply to add stacks up to the cap and
  refreshes duration to full. `tickInterval` batches `onTick` to a fixed rate (useful for
  whole-number damage). `update(dt)` handles expiry; `clear(stats)` strips all effects and
  fires onRemove for each. Always call `statusFx.update(dt)` in your game loop.
  ```ts
  const POISON: StatusEffectDef = {
    id: 'poison', name: 'Poison', duration: 10, maxStacks: 5,
    tickInterval: 1,
    onApply:  (s, n) => s.buff('def', 'poison-def', -n),
    onRemove: (s)    => s.clearBuff('def', 'poison-def'),
    onTick:   (s, n) => s.modify('hp', -n),
  }
  fx.apply(POISON, stats, 3)   // 3 stacks = -3 DEF, -3 HP/s
  fx.apply(POISON, stats, 3)   // stacks to 5 (maxStacks cap), refreshes timer
  ```

- `steering.ts`: stateless accumulated-force model. Call any behavior functions you want
  each frame, then call `update(dt)` once — it sums the forces, clamps to `maxForce`,
  integrates velocity (clamped to `maxSpeed`), and integrates position. Flat-plane mode
  (default) zeroes Y from all forces so agents stay on the XZ plane. The agent owns its
  `position` and `velocity`; the caller syncs a mesh to `agent.position` after `update()`.
  Combine behaviors freely — `wander() + separate(neighbours)` is the classic flocking
  base. `pursue` and `evade` predict the target's future position by `distance/maxSpeed`
  seconds, giving much more natural interception than raw `seek/flee`.
  ```ts
  const agent = createSteeringAgent({ maxSpeed: 4, maxForce: 8 })
  agent.position.copy(mesh.position)
  loop.onFrame((_, dt) => {
    agent.wander()
    agent.separate(otherAgents, 2.5)
    if (agent.update(dt)) mesh.position.copy(agent.position)
  })
  ```

- `mapMarkers.ts`: a thin category layer over the minimap's `addMarker`. Categories
  (`quest`, `npc`, `enemy`, `waypoint`, `item`, `custom`) carry default colors and pulse
  flags. `addAt(cat, x, z, label)` creates a static dummy Object3D for fixed-world-position
  markers. `integrate(questLog)` auto-marks active quests and removes completed ones.
  `update(t)` drives pulse animation (alpha modulation stored on the tracked entry). Call
  `handle.remove()` to clean up individual markers; `removeAll()` to clear the layer.

- `tweens.ts`: all functions return `Promise<void>` and are await-able. Use `runSequence`
  for step-by-step (each step waits for the previous) and `runParallel` for concurrent
  fire-and-wait. `createTimeline()` wraps a paused GSAP timeline with a chainable builder
  API — call `.play()` to start, `.promise()` to await completion. The `shake()` tween
  builds a micro-timeline of random position offsets decaying in amplitude and resets
  position on completion. All Object3D tweens operate on `obj.position` or `obj.scale` —
  for material opacity, use `fadeIn/fadeOut` which collect all materials recursively and
  set `transparent: true` automatically.

- `portraitStore.ts`: the `autoCanvas(id, color, initials)` method draws a colored circle
  with initials using Canvas2D and returns a data URI — no image assets needed in
  development. Pass the store to `createDialogueBox({ portraits })` and the box will
  resolve any speaker name it encounters, falling back gracefully to no portrait if the
  speaker isn't registered. Swap a canvas avatar for a real asset at any time with
  `portraits.register(id, '/path/to/real.jpg')`.

---

## 5. Reusable patterns (content too)

These live in `robot/` and `jail/` but are templates worth copying:

- **Skeleton + variants** (`robot.js`): build persistent pivot groups, then fill
  per-part container sub-groups from a `{ name: builder }` map. `set(part, name)`
  clears the container and rebuilds. *Keep kinematic anchors fixed* (elbow y=-0.45,
  knee y=-0.48, hand/foot y=-0.5) so animations still align.
- **Animation as `(rig, t) => void`** (`animations.js`): the loop calls
  `rig.reset()` then the current fn. Pure, data-driven, hot-swappable.
- **Shared-material theming** (`themes.js`): all meshes use a small set of shared
  materials; a theme just recolors those materials (+ ground + accent).
- **Generated UI from registries**: `LOCATIONS`, `THEMES`, `GHOST_FORMS`,
  `parts.options`, `ANIM_COLORS` drive their `<select>`/buttons/dropdowns. Add a
  datum, the control appears.

---

## 6. How to start a new project from the engine

**Option A — copy source** (simplest; get editable engine files):
1. `npm create vite@latest`, then copy `src/engine/`, `styles.css`, `tsconfig.json`.
2. `npm i three gsap lil-gui howler @dimforge/rapier3d-compat miniplex inkjs` (+ `-D
   @types/three @types/howler @types/node`).

**Option B — copy the built lib** (after `npm run build:lib` in this repo):
1. Copy `dist/engine/` into your new project (e.g. `src/engine/`).
2. Same `npm i` as above — deps are external (not bundled).

Either way, in `main.ts`:
```ts
const { renderer, scene, camera, controls, BASE_CAM } = createScene();
addLighting(scene); addEnvironment(scene);
const bloom = createBloom(renderer, scene, camera);
const loop = createLoop(renderer);
loop.onFrame((t, dt) => {/* update your content */});
loop.setRender(() => bloom.render());
loop.start();
```
Add your own content modules alongside, pulling in `createPhysics` / `createAudio` /
`createECS` as the game needs them.

**Build scripts — all platforms:**

| Script | Output | Platform |
|---|---|---|
| `npm run dev` | HMR dev server on :5173 | Web (dev) |
| `npm run build` | `dist/` (chunk-split, PWA SW) | Web / PWA |
| `npm run preview` | serve `dist/` locally | Web verification |
| `npm run build:lib` | `dist/engine/*.js` (tree-shakable) | Engine library |
| `npm run dev:electron` | Vite + Electron window | Desktop (dev) |
| `npm run build:electron` | `dist-electron/` .dmg/.exe/.AppImage | Desktop (prod) |
| `npm run build:mobile` | Vite build + `cap sync` → native projects | Mobile |
| `npm run open:ios` | Open Xcode workspace | iOS (needs Xcode) |
| `npm run open:android` | Open Android Studio | Android (needs AS) |
| `npm run typecheck` | `tsc --noEmit` | CI gate |

**Platform targets:**
- **Web** — static hosting (Netlify, Vercel, GitHub Pages, any CDN). `dist/` is
  self-contained. `dist/sw.js` + `dist/manifest.webmanifest` add PWA install support.
- **PWA** — generated by `vite-plugin-pwa`. On Chrome/Edge desktop users see an
  "Install" prompt. On iOS/Android: "Add to Home Screen". Offline caching via Workbox
  (CacheFirst for hashed chunks; 90-day cache for the Rapier chunk). Add real icons:
  drop `pwa-192.png` and `pwa-512.png` (192×192 and 512×512) in `public/`.
- **Desktop (Electron)** — `electron/main.cjs` loads `dist/index.html`. `electron-builder`
  packages to native installers via `npm run build:electron`:
    - macOS → `.dmg` + `.zip` (x64 + arm64 universal)
    - Windows → `.exe` installer + portable
    - Linux → `.AppImage` + `.deb`
  First run downloads Electron binaries (~120 MB, cached in `~/.cache/electron`).
- **Mobile (Capacitor)** — `npm run build:mobile` syncs `dist/` into native wrappers.
  Add platforms once: `npx cap add ios` (macOS + Xcode required) / `npx cap add android`
  (Android Studio required). Then `npm run open:ios` / `open:android` to build + deploy.
  WKWebView (iOS 15+) and ChromiumWebView (Android) both support WebGL 2.0 + WASM.
  `ios/` and `android/` are gitignored (generated; regenerate with `cap add`).

(`vite.config.ts` reads `PORT` so a host can assign the port; it excludes `rapier3d-compat`
from the dep pre-bundle since its inlined WASM confuses the bundler.)

---

## 6b. Unity asset pipeline

A `.unitypackage` is just a **gzipped tar**; inside, each asset is a GUID folder
with `asset` (real bytes), `asset.meta` (Unity YAML), and `pathname` (original
project path). So we lift assets out without ever opening Unity.

```sh
# extract everything to extracted/<pkg>/Assets/...
node tools/unpack-unitypackage.mjs MyAsset.unitypackage
# inspect first / extract a subset
node tools/unpack-unitypackage.mjs MyAsset.unitypackage --list
node tools/unpack-unitypackage.mjs MyAsset.unitypackage --filter=fbx,png,tga
```

`tools/unpack-unitypackage.mjs` is zero-dependency (Node `zlib` + a tiny tar
parser). It restores original paths and flags which files are usable.

**What's portable into three.js** (load with `engine/assets.js`):
- **Models** `.fbx` `.obj` `.gltf/.glb` `.dae` → `assets.loadModel(...)`
- **Textures** `.png` `.jpg` `.tga` → `assets.loadTexture(...)`
- **Audio** `.wav` `.mp3` `.ogg`

**What is NOT** (extracted as-is, but Unity-renderer/GUID-specific — no auto
conversion): `.mat` materials, `.prefab`/`.unity` scenes, `.shader`/`.shadergraph`,
`.cs` scripts, `.controller`/`.anim` (Mecanim). Rebuild materials with three
materials; use the raw model + texture files.

`extracted/` and `*.unitypackage` are git-ignored (these dumps get large). The
dev server serves the project dir, so an extracted model is reachable at e.g.
`assets.loadModel('extracted/MyAsset/Assets/Models/Tree.fbx')`.

**Vendor robot gallery (worked example).** The "Robots Ultimate Pack" extracts to
`public/vendor/` (git-ignored — never commit purchased assets). Workflow:
1. `npm run unpack -- <pkg> public/vendor --filter=fbx,psd` — extract meshes + textures.
2. Convert PSD→PNG (three can't load PSD). macOS: `sips -s format png in.psd --out out.png`
   (batch over the diffuse/emission PSDs; skip "FX Square").
3. `npm run vendor:manifest` → `public/vendor/manifest.json` listing each robot's
   base mesh, texture/emission PNG, and `@`-animation clips.
4. `main.ts` fetches the manifest and builds a lil-gui **Vendor Robot** picker
   (Robot + Animation dropdowns). `showVendor()` loads the base mesh, applies the
   PNG as `map`/`emissiveMap`, and retargets the chosen `@clip` onto it via an
   `AnimationMixer`. These packs split **mesh** (base `.fbx`) from **animation**
   (`<Name>@<Clip>.fbx` = skeleton + one clip) — load both, retarget by bone name.
   Skipped gracefully (no manifest) on a clone without the pack.

## 7. Dependencies (npm, bundled by Vite)

- **three** `0.165` + `three/addons/*` (OrbitControls, postprocessing, loaders).
- **gsap** `3.12` — ghost entrances + location transitions.
- **lil-gui** `0.20` — debug panel.
- **@dimforge/rapier3d-compat** — physics (WASM inlined; no plugin needed).
- **howler** — audio playback.
- **miniplex** — ECS.
- **inkjs** `2.4` — Ink narrative runtime for dialogue. `inkjs` = `Story` (runtime);
  `inkjs/full` adds `Compiler` (runtime `.ink` compile — dev only; precompile for prod).
- dev: **vite**, **typescript**, **@types/three**, **@types/howler**, **@types/node**.

Note: the ported `jail/` code originally targeted three `0.184`; it runs fine on
`0.165`. If bumping three, re-verify postprocessing + addons.

---

## 8. Changelog (running)

Newest last. Keep this in sync with `git log` (we squash the auto-commit noise into
one meaningful commit per step).

| Commit | What |
|---|---|
| `8f81aea` | Initial single-file robot: 5 animations, theme picker, per-anim camera zoom |
| `d865b2b` | **Refactor into reusable ES modules** — `engine/` (scene, lighting, environment, cameraZoom, easing) + `robot/` (robot, animations, themes) + `ui.js`; extracted `styles.css`. Grew to 9 animations / 6 themes earlier in this step. |
| `01d5aeb` | **Robot in a jail with ghosts** — ported GhostJail3D 3D graphics to vanilla JS: `jail/ghostMesh.js` (8 forms), `jail/locationBuilder.js` (9 locations, floors fixed to y=0), `jail/jailScene.js`; new `engine/bloom.js`; Location + Period controls; GSAP. |
| `d9cd15b` | **lil-gui + controls** — `engine/debugPanel.js` (reusable panel + bloom/light helpers); ghost-form picker; Mood control; Period drives exposure; removed camera-side cell bars; `addLighting` returns `ambient`. |
| `ce73d3a` | **Swappable robot part variations** — `robot.js` rebuilt around a fixed skeleton + variant maps (head/torso/arms/legs); `parts` API + lil-gui "Robot Parts"; eye halos → shared `M.eyeHalo` material. |
| `fd85cde` | **8 more part variants** — head +dome/+visor, torso +tank/+orb, arms +claw/+piston, legs +wheel/+hover → 400 combos; torus helper. |
| `f220028` | **`engine/loop.js`** — render-loop registry (onFrame/setRender, clamped dt, monotonic t); main.js stops hand-rolling the loop; robot anim-time separated from continuous world-time. |
| `4e09b3b` | **Docs** — `ENGINE.md` living doc + `CLAUDE.md`/`AGENTS.md` agent front-doors. |
| `f39777e` | **`engine/assets.js`** — Promise-based GLTF/texture loader (deduped cache, progress manager, skinning-safe clone, lazy DRACO). The doorway to real Blender/Mixamo models; wired as `window.threej.assets`. |
| `a9afdf3` | **Unity asset pipeline** — `tools/unpack-unitypackage.mjs` (zero-dep extractor for `.unitypackage` files) + `assets.js` extended to FBX/OBJ/TGA with extension dispatch. See §6b. |
| `fbc71a7` | **Shareable build codes** — `engine/state.js` (URL-hash encode/decode + `createUrlState`); `main.js` syncs every control to the hash and restores from it at boot; lil-gui "Copy share link". |
| `e684cfb` | **Migrate to Vite + TypeScript** — npm toolchain; all `src/*.js`→`*.ts` (imports keep `.js` specifiers); dropped the import map; `npm run dev`/`build`/`typecheck`; `tsc` clean. |
| `05fe0bc` | **Rapier physics** — `engine/physics.ts` (WASM world, ground, `addDynamic`, `step`+sync); "Physics" lil-gui folder drops crates/orbs that pile up. |
| `a50b4fd` | **Howler audio** — `engine/audio.ts` (sound registry + procedural `toneWav`); blip/swish/thud on interactions + drops; "Audio" folder (volume/mute). |
| `ecac413` | **miniplex ECS** — `engine/ecs.ts` (World + system registry); dropped props are entities `{mesh,body,ttl}` with sync + ttl-despawn systems. |
| `7e08714` | **Load a rigged FBX robot** — optional vendor model from an extracted Unity pack (mesh + retargeted clip via AnimationMixer); asset git-ignored. |
| `31db3ce` | **Vendor robot gallery** — PSD→PNG (sips) + `tools/build-vendor-manifest.mjs`; lil-gui Robot/Animation dropdowns browse the whole pack (15 robots, 275 clips), textured. See §6b. |
| `7e2c8d5` | **Crossfade animator** — `engine/animator.ts` (named clips + `play(name, {fade})`); vendor Animation dropdown crossfades on the same model; walk/run clips drive a locomotion path. |
| `76ef87a` | **Root motion** — `engine/rootMotion.ts` extracts root-bone displacement (unit-independent, loop-safe) → the animation walks the character; vendor "Root motion" toggle for `W Root` clips. |
| `23e272b` | **State machine** — `engine/stateMachine.ts` (states + transitions); vendor "Wander (AI)" toggle runs an Idle↔Walk FSM driving the animator. |
| `3b29740` | **Capsule character** — `physics.addCharacter` (Rapier KinematicCharacterController) + `addStaticBox` walls; the vendor bot routes locomotion through it, colliding with walls + shoving crates. |
| `5bd8ff6` | **Input + drivable character** — `engine/input.ts` (WASD/gamepad); capsule gains gravity + jump; a "Drive (WASD/Space)" toggle drives the vendor bot via a Idle/Walk/Run/Jump FSM. |
| `a1f13d6` | **Blend space + smooth facing** — `engine/blendSpace.ts` (1D blend tree); drive locomotion blends Idle/Walk/Run by speed (jump overlaid); facing turns smoothly toward input. |
| `71f71de` | **Dialogue + cutscene** — `engine/dialogue.ts` (Ink/inkjs wrapper: lines/choices/variables, presentation-agnostic) + `dialogueUI.ts` (DOM box) + `engine/cutscene.ts` (GSAP-backed async director). "Scene" GUI folder plays an intro: camera dollies in, runs a branching conversation, dollies back. |
| `01ff536` | **Dialogue actions + trigger zones** — line tags (`#anim:wave`) dispatch to `dialogue.command()` handlers (robot reacts mid-line); `dialogueUI.ts` typewriter reveal (click completes, click advances); `engine/trigger.ts` (flat XZ zone, edge enter/exit) — driving the character into an NPC ring on the floor starts a conversation (drive freezes while talking). |
| `e7c9e91` | **Camera tags + conditional choices** — `#look:NAME` line tag punches the camera to a named framing (reuses `cameraZoom`, no-op mid-cutscene); Ink conditional choices `* { talked } [ … ]` gate options on story state, which now persists across knots (the warden intro changes the yard inmate's choices). |
| `7a9878e` | **Save / load** — `engine/save.ts`, named `localStorage` slots with `capture`/`apply` + versioning + `list()`/import/export. The demo persists the scene config + active level + driven-robot pose; a "Save / Load" GUI folder (Save/Load/Clear) writes slot `slot1` with a HUD toast. Survives reloads (verified). |
| `375fa39` | **HUD framework** — `engine/hud.ts`, a DOM overlay with screen-anchored `text()`/`bar()` and world-anchored `marker()` (projected each frame). Demo: a Stamina meter that drains while sprinting (sprint now gated on it) + a "UNIT-07" nameplate floating over the driven robot. |
| `12d63b3` | **Data-driven levels** — `engine/level.ts` instantiates a scene from a plain data object (objects via a factory registry, trigger zones, spawn point) and tears it down on swap. Factories can return `{ object, dispose }`; the demo `crate` adds a matching static collider. `src/levels.ts` + a "Level" GUI folder (None / Obstacle Course / Pillars). |
| `b62a90f` | **Particles / VFX** — `engine/particles.ts`, a one-draw-call `THREE.Points` pool with procedural soft sprites (no texture), per-particle colour/size, ring-buffer recycling. `burst`/`stream`/`update`. Drive kicks up dust on footfalls/jump/land; a "VFX" GUI folder fires Sparkle/Poof bursts; additive blending glows through bloom. |
| `d9cb2c1` | **Follow camera** — `engine/followCamera.ts`, a damped third-person cam that trails a target and swings behind it. Camera owners are now a strict hierarchy (director > follow > zoom/orbit); the vendor "Follow cam (3rd person)" toggle auto-enables with Drive for a real game feel. |
| `36f1a0b` | **Talk prompt** — the NPC zone no longer auto-starts; standing in it brightens the ring and shows a "press E to talk" prompt (`#talk-prompt`), and E starts the conversation. Prompt hides while talking / on exit / when drive stops. |
| `aea05e0` | **Scene manager** — `engine/sceneManager.ts` (`createSceneManager`): named scenes `{ enter, update, exit }` + cross-fade transitions (DOM overlay, configurable color/duration). Overlay starts opaque for a "boot reveal"; first `go()` enters and fades out; subsequent calls fade dark → swap → reveal. Demo: `title` scene (full-screen THREEJ card, Enter/click → game) + `game` scene (existing content). GUI "↩ Main menu" + `window.threej.scenes`. |
| `c58d6a5` | **Events / Timer / Camera shake** — three universal boilerplate modules. `engine/events.ts` (`createEvents<Schema>`): typed pub/sub bus; `on/once/off/emit/clear/count`; handler errors isolated per listener; `on()` returns an unsubscribe fn. `engine/timer.ts` (`createTimers`): loop-dt-based `after/every/tween` timers (pause with the loop; `every` handles large-dt missed intervals; `tween` drives a 0→1 progress with optional easing). `engine/shake.ts` (`createShake`): trauma-model camera shake (`addTrauma`, decays per frame at `trauma²` magnitude, camera-local right/up/roll offset, call LAST in camera callback). Demo: jump/land emit `player:jump`/`player:land` + add trauma; VFX folder has Shake light/medium/heavy + a "Timer: escalating shakes" button; `loadLevel` emits `level:change`; save toast uses `timer.after` instead of `setTimeout`. All three on `window.threej`. |
| `d0466f6` | **Object pool / Raycaster / Spatial audio** — `engine/pool.ts` (`createPool<T>`): generic pre-warmed pool, zero allocations on hot path, `acquire/release/releaseAll/forEach`, grows with warning if exhausted. `engine/raycast.ts` (`createRaycaster`): drag-safe click-on-3D; `pick/pickAll/pickNDC`; `onClick/onHover` attach persistent listeners and return cleanup fns. `audio.ts` extended: `play3D(name, pos, opts)` positions sound via Howler's PannerNode; `setListener(pos, fwd, up)` syncs the Web Audio listener to the camera each frame. Demo: clicking the static robot (raycaster + recursive pick) fires blip + shake + sparkle at hit point; physics prop `thud` is now `play3D`; "Pool: orb burst" VFX button fires 5 pre-allocated orbs in a ring, released after 1.5 s; `orbPool` and `raycast` on `window.threej`. |
| `470df46` | **Post FX / Minimap / Settings** — `engine/postfx.ts` (`createPostFX(composer)`): one combined `ShaderPass` appended after `OutputPass`; vignette (smoothstep radial), color grade (brightness/contrast/saturation), chromatic aberration (RGB channel offset), and animated film grain — all at the cost of one draw call. `engine/minimap.ts` (`createMinimap`): top-down `OrthographicCamera` rendered into the canvas corner via scissor test (zero CPU readback, zero extra WebGL context); CSS div for the circular border; Canvas2D dot-markers with label text; `setFollow/setRange/addMarker`. `engine/settings.ts` (`createSettings<T>`): typed persistent settings in localStorage; `get/set/watch/reset`; watchers fire synchronously on `set()`; type-guarded load (ignores type-changed keys). `applyGraphicsQuality(quality, { bloom, renderer, postfx })`: low/medium/high/ultra presets wire bloom strength, pixel ratio, and postfx vignette+saturation. Demo: PostFX GUI folder (7 sliders), Settings GUI folder (quality dropdown + minimap toggle + reset), minimap follows the static robot then switches to the vendor character when loaded; boot applies persisted settings. |
| `4868880` | **Menu system** — `engine/menu.ts` (`createMenuSystem`): stack-based in-game menus (push/pop/close/replace). `MenuDef` is a plain data object: `title`, `items[]`, `backdrop` (none/dim/blur), `closeable` flag, lifecycle hooks. Item types: `button · slider · toggle · select · header · separator · back`. CSS injected once (dark blue-purple palette, matches engine design language). Keyboard (↑↓←→ Enter Escape) + mouse (hover highlight, click, native range drag). `refresh()` syncs displayed values from `get()` if settings changed externally. `menus.active` is the per-frame game-input gate. Demo: title scene now shows real menu buttons (New Game / Continue / Options); Escape during gameplay opens a blurred pause overlay (Resume / Options / Main Menu); Options submenu has Volume slider, Quality select (wired to `settings`), and Minimap toggle — all persisted via `createSettings`. |
| (this session) | **Turn manager + Inventory** — `engine/turnManager.ts` (`createTurnManager`): actor queue + per-turn phase list + round loop. `advance()` steps phase→turn→round cleanly. `skipTurn/skipRound` for AI and cutscene use. `reorder(fn)` re-sorts without interrupting the in-flight turn. Events: `roundStart · turnStart · phaseChange · turnEnd · roundEnd`. `engine/inventory.ts` (`createInventory`, `createItemRegistry`): slot-based item bags of fixed capacity. `add(item, n)` fills partial stacks first then opens new slots, returns `{added, overflow}`. `equip(item, tag)` places into a tagged slot and returns the displaced item. `on('add'|'remove'|'move')` hooks for HUD/quest. Demo: Turn Manager GUI (Start/Stop/Advance/Skip) with a HUD label showing current actor + phase; enemy actors auto-advance via `timer.after`. Inventory GUI (Loot/Drop/Clear + live Contents display) wired to the engine toast. |
| (this session) | **Tier 12 hardening — all systems deepened** — Every module from Tiers 1–11 received targeted additions. **minimap**: `addMarker` now returns `MinimapMarkerHandle` (`setColor/setLabel/remove`) instead of a bare `() => void`; enables live-color mutation. **mapMarkers**: pulse animation now actually drives color via `handle.setColor()` on each update tick instead of being a no-op. **statusEffect**: `extend(id, s)` adds seconds to remaining duration; `snapshot()` serialises stacks+elapsed; `restore(snap, stats, defs)` rebuilds from save. **steering**: `cohesion(neighbours, r)` pulls toward center of mass; `alignment(neighbours, r)` matches average velocity; `flock(neighbours, opts)` combines wander+separate+cohesion+alignment with independent per-behavior weights via a zero-allocation accumulator. Flock demo: 5 amber agents + 1 orange leader running in "flock" mode from the Steering GUI. **tweens**: `pulse(obj, opts)` looping scale yoyo → `LoopHandle`; `orbit(obj, center, r, speed)` looping XZ circular motion via `gsap.ticker` → `LoopHandle`; `countUp(target, key, from, to, duration)` numeric tween for score displays. **portraitStore**: `has/remove/list/clear`. **branchDialogue**: `snapshot()` + `restore()` for save-game; `reset()` clears flags + picked + journal; `journal: readonly ActiveNode[]` records every visited node in order. **platformer**: `airJumps` option (extra mid-air jumps, default 0); `dash()` — horizontal burst with `dashForce/dashDuration/dashCooldown`; `canDash`, `dashing`, `airJumpsLeft` getters; `'dash'` event. **ability**: `charges?: number` (multi-use before cooldown; cooldown fires on last charge, restores all on completion); `cost?: { statKey, amount }` (duck-typed stat spend via `ctx.stats.get/modify`); `passive?: boolean` (always-on, blocks `use()`); `getCharges/resetCharges` helpers. **projectile**: `tracking?: { target, force }` homing (velocity lerped toward target each frame at `force` rate); `bounce?: number` (reflects velocity off approximate surface normal, decrements counter, survives hit instead of despawning). **quest**: `requires?: string[]` prerequisite quest IDs; `canStart(id)` checks all requires are complete; `available()` returns unlocked, incomplete quests. **grid**: `setWeight/getWeight` per-cell cost multiplier (default 1.0) — A* uses weights in `stepCost`; `flowField(targetCol, targetRow)` Dijkstra pre-computation → `Map<"col:row", Cell>` for crowd/swarm navigation. |
| (this session) | **Status effects · Steering · Map markers · Tweens · Portrait store** — `engine/statusEffect.ts` (`createStatusEffectSet`): timed/stackable effects on a `StatBlock`. `StatusEffectDef` has `duration`, `maxStacks`, `onApply/onRemove` (buff/debuff hooks), `onTick` (periodic damage/heal) with optional `tickInterval`. Re-applying a stackable effect adds stacks up to `maxStacks` and refreshes the timer. Four built-in demo effects: Burn (DEF-2, tick 1HP/stack/s, 5 s, ×3), Shield (DEF+5/stack, 8 s, ×3), Haste (ATK+4, 6 s), Stun (ATK-999, 2 s). `engine/steering.ts` (`createSteeringAgent`): Craig Reynolds accumulated-force model. Behaviors: `seek`, `flee`, `arrive` (slows within `slowRadius`), `wander` (projected wander circle with jitter), `pursue/evade` (future-position prediction), `separate` (inverse-distance group repulsion). Flat-plane mode zeroes Y from all forces. Demo: orange cube in scene toggles wander/seek/flee/arrive from GUI with live target X/Z sliders. `engine/mapMarkers.ts` (`createMapMarkerLayer`): typed category layer over `minimap.addMarker`. Categories carry defaults (quest=yellow pulse, npc=cyan, enemy=red, waypoint=green, item=magenta). `addAt(cat, x, z)` for fixed-world positions; `integrate(questLog)` auto-marks/removes quests by event. `engine/tweens.ts`: named GSAP preset tweens — all return `Promise<void>`. `popIn/Out` (scale with back ease), `flyIn/Out` (position offset), `fadeIn/Out` (material opacity, sets transparent=true), `shake` (decaying random jitter), `stagger` (group animation), `runSequence/runParallel` (tween orchestration), `createTimeline` (chainable builder → `.play()` + `.promise()`). `engine/portraitStore.ts` (`createPortraitStore`): speaker id → portrait URL map. `autoCanvas(id, color, initials)` generates a colored circle + initials as a canvas data URI — zero asset dependency. Integrated into `dialogueBox` via `opts.portraits`; box resolves `node.speaker` → portrait URL automatically. Demo: "Warden Hayes" (blue) and "UNIT-07" (green) canvas avatars show in the interrogation dialogue box. |
| (this session) | **Branching dialogue · Noise · Dialogue box UI** — `engine/branchDialogue.ts` (`createDialogueRunner<C>`): data-driven conversation trees with a persistent flag store. `DialogueConversation` = `{ id, start, nodes[] }`. `DialogueNode` supports static or dynamic `(ctx, flags) => string` text, `condition` (skip node), `onEnter`, `setFlag`, `choices[]`, and `next`. `DialogueChoice` supports `requireFlag`/`blockFlag` (show/hide shorthand), custom `condition`, `setFlag`, `once` (disappears after first pick, keyed per conv+node+index), `onSelect`, and `next`. `advance(choiceIndex)` for choice-nodes, bare call for auto-nodes. `goto(nodeId)` for non-linear jumps. Events: `'node'` (new `ActiveNode` with pre-filtered, pre-evaluated choices) and `'end'`. Demo: 25-node Warden Hayes interrogation with multiple endings branching on flags (`cooperating`, `named-unit12`, `full-truth`, `caught-bluffing`, etc.). `engine/dialogueBox.ts` (`createDialogueBox(runner, opts?)`): self-contained HTML/CSS overlay; injects styles once via `<style id>`, mounts overlay div; typewriter animation (configurable chars/sec), Space/Enter skip-then-advance, 1–9 key + click choice selection, speaker name, portrait `<img>`. `engine/noise.ts` (`createNoise(seed?)`): seeded Perlin noise using Mulberry32 PRNG and improved-Perlin fade curve (6t⁵−15t⁴+10t³). `noise2/noise3` raw output −1..1; `fbm/fbm3` octave-layered 0..1; `heightmap(cols, rows, opts)` fills a `Float32Array` for direct vertex displacement. Demo: 31×31 PlaneGeometry terrain preview mesh at (−14,0,0) with live seed/octaves/amplitude/frequency GUI sliders; `eng.seed(n)` swaps permutation without allocating. All on `window.threej`. |
| (this session) | **Platformer · Projectile · Deck/Loot** — three genre-expansion modules. `engine/platformer.ts` (`createPlatformerController`): kinematic jump controller with configurable gravity, jump force, coyote time (default 0.12 s), jump buffer (default 0.15 s), and variable-height release. Caller owns position and ground detection; controller owns velocity. Events: `jump`, `land`, `falloff`. `engine/projectile.ts` (`createProjectileSystem`): pre-allocated pool (default 64 slots), zero hot-path allocations. `spawn(pos, dir, def)` launches a projectile at `def.speed`; `update(dt)` ticks TTL, applies optional gravity, integrates. `check(targets)` sphere-sphere hit test fires `'hit'` and despawns. `active()` for instanced-mesh sync. `engine/deck.ts` (`createDeck<T>` + `createLootTable<T>`): typed card decks with draw-pile/hand/discard; Fisher-Yates shuffle, `draw/play/discard/reshuffle/reset` + full event suite. Weighted loot table with `roll(n, withReplacement?)`. Demo: platformer character (yellow box visible from GUI), burst/single bullet fire (InstancedMesh sync), 10-card deck with draw/play/discard/reshuffle/loot-roll GUI. |
| (this session) | **Stats · Fog of War · Abilities · Waypoints · Quests** — five genre-expanding engine modules. `engine/stats.ts` (`createStatBlock<K>`): named numeric attributes with additive modifiers (buff/debuff by ID), optional regen, min/max clamping, and `depleted`/`recovered`/`change` events. `engine/fogOfWar.ts` (`createFogOfWar`): shader-based visibility overlay using `grid.inRange` + `grid.lineOfSight`; three cell states (visible / explored / unseen); single draw call via `fogOpacity` vertex attribute; `update(viewer, range)` recomputes LoS each call. `engine/ability.ts` (`createAbilitySet`): cooldown-tracked named skills; `use(id, ctx)` starts cd on success, skips it if the `use()` function returns `false`; `on('ready')` for UI re-enable. `engine/waypoint.ts` (`createWaypointFollower`): speed-based path following with loop/pingPong modes, `reach`/`complete` events, `goto(i)` teleport, `reverse()`, `pause/resume`. `engine/quest.ts` (`createQuestLog`): multi-task quests with per-task counters, `advance`/`complete` calls, and `taskComplete`/`questComplete` events + `onComplete` callback. All five exported from barrel; five new GUI folders wired in main.ts demo; all on `window.threej`. |
| (this session) | **Behavior tree** — `engine/behaviorTree.ts` (`createBehaviorTree<T>`): stateful composable AI decision trees. Leaves: `action(fn)`, `condition(fn)`, `wait(s)`. Composites: `sequence` (AND, resumes Running child), `selector` (OR, resumes Running child), `parallel(nodes, {succeed,fail})`. Decorators: `invert`, `repeat(n?)` (0=forever), `repeatUntilFail`, `cooldown(s)` (rate-limit, timer persists across reset), `timeout(s)`, `alwaysSucceed`, `log(label)` (status-change logger). All nodes are plain objects `{tick,reset}` — implement custom ones freely. Demo: "Behavior Tree" GUI folder with a Threat slider (0→1) that drives a reactive 3-branch robot animator tree (selector: high-threat punch/flex → mid-threat think/wave → calm idle/walk repeat). `robotBT` and `createBehaviorTree` on `window.threej`. |
| (prev session) | **Grid / coordinate system** — `engine/grid.ts` (`createGrid`): square-cell tactical grid for strategy/tactics games. Default `origin` centers the grid at world origin. API: `worldToCell/cellToWorld`, `setBlocked/getBlocked`, `setData/getData`, `neighbors`, `inRange` (manhattan/chebyshev/euclidean), `lineOfSight` (Bresenham), `findPath` (A* with binary min-heap, diagonal option), `highlight(cells, color, alpha)→cleanup` (merged-quad BufferGeometry, one draw call per layer), `clearHighlights`, `pick(event, camera, renderer)` (plane intersect → Cell), `pickNDC`. Grid lines auto-added to scene (`mesh`, toggle `visible`). Demo: "Grid" GUI folder with range shapes / A* / LoS demos + canvas click-to-pick (highlights clicked cell + path from origin). |
| (this session) | **Bug fix: minimap viewport DPR double-multiplication** — `engine/minimap.ts` `render()` was calling `renderer.setScissor(x, y, w, h)` and `renderer.setViewport(x, y, w, h)` with physical-pixel coordinates (already multiplied by DPR inside `_viewportXY()`), and restoring the full-canvas viewport with `renderer.setViewport(0, 0, el.width, el.height)` using device-pixel dimensions. Three.js's `setViewport`/`setScissor` accept *logical (CSS) pixels* and multiply by `pixelRatio` internally, so on a DPR=2 display every call doubled the intended size — leaving the GL viewport at 5120×2880 on a 2560×1440 canvas after every minimap render. This caused all scene geometry to project into a space 2× the canvas, rendering the combat player cylinder at the wrong upper-right corner position despite its world coordinates being correct. Fix: divide `_viewportXY()` results by DPR when passing to Three.js renderer methods, and restore the full canvas viewport using `el.clientWidth/clientHeight` (logical pixels) instead of `el.width/height` (physical pixels). |
| (this session) | **Demo hardening pass** — fixed 6 bugs across the demo system: (1) `#jail-bar`/`#theme-bar`/`#ui` (game chrome) was visible in demos and menu — fixed via `wrapDemo()` in `main.ts` that hides them on `enter()` + `#id[hidden] { display:none }` CSS overrides for specificity (ID selector > attribute selector); (2) steering + navigation registered pointer listeners at module scope (before `enter()`) — moved inside `enter()` so they only attach for the active scene; (3) platformer `bullets.on('hit',…)` was registered at both module scope and inside `enter()` — consolidated to one handler; (4) `createInput().dispose()` now called in platformer `exit()` to remove keyboard listeners; (5) combat `enemyTurn()` calls `ctx.shake.addTrauma(0.3)` to showcase the shake module; (6) `ctx.shake.reset()` called on combat `enter()` to prevent carry-over trauma. |
| (this session) | **Demo camera + GUI isolation** — two bugs fixed. (1) All 30+ game GUI folders were visible in demo scenes regardless of which demo was active. Fixed in `wrapDemo()` in `main.ts`: snapshot `[...gui.folders]` **before** calling `def.enter()`, `hide()` all of them (demo's own folder, added during enter(), is not in the snapshot so it remains visible), restore on exit. (2) Demo camera positions were ignored — `setDemo()` ran, positioned the camera at the correct offset, but a previously-triggered zoom animation with `t < 1` was still running; when that animation completed it called `camera.position.copy(base)` and snapped the camera back to home. Fix: `setDemo()` now sets `t = 1` at the start to cancel any in-progress animation before repositioning. `setDemo(px,py,pz, tx,ty,tz)` also sets `controls.enabled = true`, `controls.target`, `minDistance=2`, `maxDistance=60`, and calls `controls.update()` so OrbitControls remains active — users can orbit/pan freely around demo content. All 7 demo scenes now call `ctx.zoom.setDemo(OFFSET_X, ...)` instead of the old `ctx.zoom.freeze()` + manual `camera.position.set()`. |
| (this session) | **5 new engine modules — pre-game infrastructure.** (1) **`engine/registry.ts`** (`createRegistry<T>(name, opts?)`): data-driven content store — `loadJSON(url)` fetches a JSON file, `loadAll(obj)` ingests an in-memory object, both keyed by string id. Optional `validate(id, raw) → T` callback for schema enforcement. `get/require/has/remove/ids/forEach/toJSON/clear`. Like LÖVE tables but validated and fetchable. (2) **`engine/sceneTransition.ts`** (`createSceneTransition(opts?)`): fullscreen CSS overlay that fades to black (or any colour), fires a swap callback at the midpoint, then fades out. `go(swapFn, {color, duration})` returns a Promise; `busy` getter prevents double-fires. Default 0.45 s total. (3) **`engine/gameState.ts`** (`createGameState(initial?)`): string-based state machine — `set('paused')/get()/is('playing')/pause()/resume()/toggle()`. `on('change', ({from, to}) => ...)` for HUD/audio/input gating. Frame callbacks should check `gameState.is('playing')` before ticking gameplay. (4) **`engine/debugOverlay.ts`** (`createDebugOverlay(renderer)`): fixed `<pre>` element — FPS, draw calls, triangles from `renderer.info.render`. Toggle with backtick. `set(key, value)` for custom gauges (entity count, physics bodies, etc.). Updates every 0.25 s. (5) **`engine/spatialHash.ts`** (`createSpatialHash<T>(cellSize?)`): 2D XZ spatial hash for broad-phase collision. `insert(x, z, item)`, `query(x, z, radius) → T[]`. Replaces O(n×m) brute-force bullet/enemy checks. All five added to barrel export, DemoCtx, and `window.threej`. Debug overlay wired into render loop. |
| (this session) | **Demo polish pass 2 — Steering + Platformer.** Steering: (a) speed slider in GUI adjusts `maxSpeed` on all agents live; (b) hard wall clamp (`a.position.x/z = clamp(±13.5)`) keeps agents inside the arena; (c) shift+click floor now moves the flee/evade origin (red ring) instead of the seek target; (d) new `leader` behavior mode — agent 0 wanders freely (scaled ×1.5, gold emissive), others `arrive()` to its position. Platformer: (a) `playerBullets.check([{position: enemyMesh.position, radius: 0.32}])` wires player shots to enemy; (b) `playerBullets.on('hit')` decrements `_enemyHP` (3 hits), flashes enemy emissive to 1.5 for 0.15 s via `ctx.timer.tween`, increments `_kills`, hides enemy, sets `_enemyRespawnTimer = 4`; (c) respawn restores HP + `enemyMesh.visible = true` in frame loop; (d) lava `emissiveIntensity = 0.7 + sin(t*2.8)*0.35` each frame; (e) `_iframes` (1.2 s after hit) skips `bullets.check` and flickers player `opacity` via `sin(t*20)*0.5+0.5`; (f) `killsLabel` HUD element (`anchor: 'bottom-right'`) tracks kill count. Key gotcha: `marker()` stores a Vector3 copy — `setTarget(pos)` must be called inside tweens to push position updates. |
| (this session) | **Demo scene polish pass — all 7 demos fleshed out.** (1) **World** (`world.ts`): terrain now uses per-vertex height-based colour (`vertexColors: true`, `Float32BufferAttribute`) — sand < 0.4 → grass < 1.8 → rocky dirt < 3.2 → snow. Pre-allocated `Float32Array` and `THREE.Color` outside loop to avoid per-frame allocs. (2) **Dialogue** (`dialogueDemo.ts`): added `cut(shot)` helper (`wide / npc / player / over`) calling `ctx.zoom.setDemo()`; each conversation node gets an `onEnter` hook firing the appropriate cut; `runner.on('end')` resets to `wide`. (3) **Inventory** (`inventoryDemo.ts`): `openChest()` tweens lid+trim Y & rotation.x over 0.35 s; `closeChest()` snaps them on `enter()`; `popItemBlock(i)` does a scale-pulse via `ctx.timer.tween`; `rollLoot` triggers `openChest()`; quest `onComplete` fires `ctx.shake.addTrauma(0.55)` + emissive flash on all item blocks. (4) **Combat** (`combat.ts`): 4-slot world-anchored floating-damage-number pool using `ctx.hud.marker` + `slot.m.setTarget(pos)` inside the tween callback — needed because `marker()` copies the Vector3 at construction, so mutations must be pushed via `setTarget()`. (5) **Navigation** (`navigation.ts`): glowing exit tile at cell (12,12) with pulsing `emissiveIntensity` in frame loop; two patrol enemies (`enemyFollowerA/B`) using `createWaypointFollower(…, { loop: true })`; fog-of-war active on `enter()` with `fog.update(startCell)` for initial reveal; per-frame `fog.isVisible(col,row)` hides enemies in unexplored cells; exit victory check fires `ctx.shake.addTrauma(0.5)` + toast when the walker reaches (12,12). |
| (prev session) | **Rapier kinematic character controller in platformer demo** — eliminated edge-snapping jank by routing all `platCtrl` velocity through Rapier's `KinematicPositionBased` character controller each frame. `enter()` builds one static box collider per floor/platform (via `ctx.physics.addStaticBox`) and a capsule body (`RAPIER.ColliderDesc.capsule(CAP_HALF, CAP_RADIUS)`); `exit()` tears them all down. Frame loop: `platCtrl.update(dt, rapierGrounded)` owns gravity/coyote/dash/air-jumps (velocity only); `world.createCharacterController(offset).computeColliderMovement(collider, desired)` resolves collisions; `computedGrounded()` replaces the old manual `groundY()` snap. Key gotchas: (a) always probe at least −0.05 Y when not jumping — zero desired-Y skips Rapier's contact-resolution pass and makes `computedGrounded()` return `false` even when standing; (b) `playerMesh` is a child of `group` (at `OFFSET_X`), so mesh positions use group-local coordinates while Rapier body positions are world-space — sync formula: `playerMesh.position.set(nx − OFFSET_X, ny + MESH_DY, 0)` where `MESH_DY = box_half_height − cap_reach = 0.005`; (c) `physics` was added to `DemoCtx` (types.ts) and `demoCtx` (main.ts). |
| (this session) | **Card3D unit model + animation overhaul.** `buildUnit` refactored: arms are now shoulder-pivot `THREE.Group`s (pivot at y=1.52, mesh offset -0.33 inside) so `armL.rotation.x` swings from the socket rather than the arm center; legs are hip-pivot Groups (y=0.55) enabling walk-cycle animation; fist meshes (`BoxGeometry 0.28×0.22×0.3`) added at -0.68 below shoulder, using `bodyMat` (shared with arm inner mesh) so hit-flash covers the entire unit. Body is slightly wider (0.75 vs 0.7); eyes brighter (emissiveIntensity 1.8). `idleBob` upgraded: arm+leg natural counter-swing (`sw * 0.14`/`-sw * 0.13`), head sway (`rotation.z = s * 0.03`). `animStrike` now has a 0.09 s wind-up (step back, raise arm back) then 0.12 s lunge with body lean, giving a telegraphed punch feel. `animFireball` leans body away from target during wind-up. `animHit` adds knockback recoil: unit pushed 0.32 units away from center, body tilts, then returns over 0.2 s (on top of existing emissive flash). `animHeal` base body.y updated from 1.0→1.05 to match new proportions. Arena gains `RingGeometry` platform circles (pulsing opacity) and colored `PointLight` floor pools under each unit; `startEncounter` updates `enemyRingMat.color` + `enemyFloorLight.color` so the arena visually responds to the current encounter. |
| (this session) | **Card3D multi-encounter game loop + `StatBlock.setMax`.** `stats.ts` gained `setMax(key, value)` — updates the stat's ceiling and clamps `base` if it exceeds the new max; useful for scaling enemy HP between fights. `Card3D/` rebuilt around a 3-encounter progression: `EnemyDef` roster (`Whelp` 35 HP amber, `Brute` 70 HP dark-red, `CORE` boss 120 HP indigo) each with their own move pools; `startEncounter(idx)` swaps enemy stats, 3D body/head/arm colors, move pool, enemy name label, and encounter counter in one call. `checkDeath()` now routes: on enemy death, if encounters remain → rest phase (`gameState='resting'`, `setAnimating` stays guarded), heal player (enc1→+15 HP, enc2→+5 HP), flash "ENC N CLEARED! ⚡", spawn next enemy after 1.8 s; final encounter → VICTORY screen with total-turn count. Enemy `heal` move type added (`CORE.Recharge +8 HP`) — `enemyTurn` calls `animHeal(enemy, …) + dealHeal(enemyStats, …)` for this branch. Restart calls `startEncounter(0)` (re-derives enemy stats and color from the roster, no stale HP). |
| (this session) | **`3dtactic/` combat readability pass — what's happening is no longer mysterious.** Three fixes targeting "I can't tell what just happened": (1) **Animated knockback** — `shove()` rewritten from recursive-with-inline-damage to iterative: it resolves the full collide/pit/spring path as pure data first, then plays it through `fx.onMove` (the SAME hook a normal move uses — zero new FX surface) with damage/death deferred to a `settle()` callback that fires when the slide visually lands. A struck foe now visibly slides back — into a pit (watch it fall, then die), through a spring (multi-segment slide), or thuds into a wall (collide damage lands exactly when it hits) — instead of teleporting. Verified live: mesh position provably unchanged immediately after `strike()` returns (logical state already updated; visual catches up via the existing Mover system over subsequent frames). (2) **Per-enemy HP bars + kind tags** — one persistent world-anchored DOM tag per enemy slot (`updateEnemyTags()`, same screen-projection technique as the floating-damage-number system), color-coded per archetype (rusher orange / zoner magenta / bruiser amber) showing a live HP-fraction bar and a kind label. Closes the biggest gap: previously there was no way to tell a near-dead Bruiser from a fresh one. (3) **Damage-kind icons** — floating damage numbers now prefix a glyph that matches the tile-legend icon for hazard sources (▲ spike, ◆ ember, ✕ collide, ⟶ dash-pierce); plain strikes (the common case) stay unprefixed to avoid visual noise. All three verified with zero headless-sim regression (combat/run-loop batches byte-identical) — confirms the `shove()` restructure preserves exact game logic, only changes when/how it's presented. |
| (this session) | **`3dtactic/` run loop + Bruiser archetype.** **Bruiser**: a third enemy archetype (tanky, 40 HP / 15 dmg — `board.ts` armored mesh, `TUNE.enemy.bruiser`) refactored enemy stats into a clean `TUNE.enemy.{rusher,zoner,bruiser}` map (`eStats(e)` helper) so new archetypes are now a data entry + a mesh, not a code change. Sim confirms it plays differently, not just harder: pit-kill share 18%→20% (can't burst it, so you knock it in), masher win 8.7%→5.8%. **Run loop** (`3dtactic/run.ts`, new file): escalating wave table (`WAVES`, 3→6 foes, archetypes phased in) + a 5-upgrade pool (Vitality/Second Wind/Adrenaline/Momentum/Brutality) drafted **pick-1-of-3** between waves; HP **carries over** (no full heal) so a run has real stakes — healing is itself a draft choice. New `Modifiers` system in `game.ts` (`maxHpBonus/dashCdBonus/moveRefundBonus/damageMult/styleMult`, neutral defaults so a bare single-encounter is unaffected) threaded through strike/dash/finisher/move/`addStyle`/`reset({carryHp})`; `game.heal()` recomputes max from `TUNE.playerHp + modifiers.maxHpBonus` live (not a stale cached field) so a max-HP upgrade and a same-pick heal compose correctly — **caught and fixed a real bug** here (heal was computing against the pre-upgrade cap; split `UpgradeDef` into `delta` (applied first) + `heal` (applied after) to fix it). Live: foe slots swap mesh+kind per wave (`setEnemyKind`), a wave/foes HUD tag, and a 3-card draft overlay (manual click or — in autoplay — the AI auto-picks via the same `pickUpgradeAuto` heuristic the sim uses, shown highlighted before auto-confirming, so what you watch matches what's measured). Headless: `npm run sim -- runs <games> <seed>` plays full multi-wave runs (skilled vs naive policy, including upgrade choice) and reports a **depth gap** (waves cleared), not just a win gap — first batch: skilled avg 2.42 waves (max 10) vs naive 0.14, confirming HP carry-over makes the run compound risk exactly as intended. |
| (this session) | **`3dtactic/` rule-variant tooling + move-2 difficulty baseline.** Made two rules into toggles — `TUNE.moveRange` and `TUNE.diagonalMelee` (strikes/attacks hit 8 tiles vs 4 orthogonal; threaded through `isAdjacent`/`meleeOffsets` in game.ts + `meleeAdj` in policy) — and added `npm run sim -- variants` (baseline vs each change, side by side). Finding: **movement range is the dominant difficulty dial** — move 3→2 drops skilled win 96%→78% and doubles damage taken (foe count couldn't do this; it stuck ~92%); no-diagonal strikes is a smaller difficulty bump but the biggest skill-gap (+13pts) and halves free pit-kills (deliberate setups). **Shipped `moveRange: 2`** as the new baseline → skilled 79% / naive 9% (70-pt gap) / 21% loss / 15.7 dmg taken — the challenging-but-fair "real game" config foe-count tuning couldn't reach. Diagonals kept. |
| (this session) | **`3dtactic/` spectator/autoplay layer (reusable for demos + AI debugging).** The live autoplay (`?auto` / WATCH AI) now has watch controls: **pause** (Space), **speed** 0.5/1/2/4× (`[` `]`), a live **intent caption** showing the AI's current decision in plain language (`policy.describe(g, arena, action)` → "⟶ DASH — pierce 2", "↪ DODGE to a safe tile", "⚔ STRIKE → knock into a pit"…), **pause-on-result** (holds the final board ~2.8s before a fresh randomised encounter), and a **WON/LOST/STREAK** tally. Control bar replaces the manual action buttons while spectating; step interval = `0.6/speed`s. |
| (this session) | **`3dtactic/` → single character + dash skill + zoner enemy.** Cut the two-class system (Striker/Lancer) down to ONE fighter and folded the Lancer's dash in as a **cooldown skill** (`dash` is now gated by `dashCd`, re-arms you / counts as your move, pierces a line + cleaves on landing). Added a ranged **zoner** enemy archetype (`Unit.kind`, `zonerThreatCells`/`zonerAct` in `game.ts`): keeps distance and shoots, its big LoS-based threat footprint shrinks your safe pockets (pillars are real cover) — the content fix for challenging a single strong character. Live game: removed the class-select for a single start screen, added the DASH button + `[D]` key + violet dash-lane highlights, and one foe per encounter is a zoner. Sim harness collapsed to one character (skilled vs naive), `runGame(cells, mode, zoners)`, sweep gridded over foes×dmg×move×zoners. Balance: skilled 96% / naive 34% (63-pt skill gap), 4% loss, ~6 dmg taken at 4 foes (1 zoner) — fun forgiving brawl; mashing loses 67%. |
| (this session) | **`3dtactic/` tune-for-skill pass — measure decision depth, not win-rate.** Realisation: a saturated win-rate (100%) is a no-information signal — you can't tune a *solved* system into a game. Added a **naive baseline policy** (rush+mash, no dodge/finisher-timing/hazard-setup) alongside the skilled one; the report now leads with the **skilled−naive win gap** = the game's skill expression. Made enemies **non-suicidal** (`cellRisk`/`pitTrap` in `game.ts` `enemyAct`: avoid pit-knockback lines, spikes, embers) — the real reason mashing used to win. That alone opened the gap from ~0 to **74pts (Striker) / 43pts (Lancer)**. Added a **parameter sweep** (`npm run sim -- sweep`) that grids foes×dmg×move, scores each by skill gap, and flags the "good game zone" (skilled 55–85%, gap ≥20) — search-driven tuning instead of hand-guessing. Shipped config from the sweep: 4 foes, enemy dmg 10, move 3; **live spawns are now randomised per encounter** (`board.randomEnemySpawns`, shared with the harness) for replayability + difficulty that matches the sim. Result: Striker 98%/naive 6.6% (forgiving, 92pt gap), Lancer 79%/naive 21% (hard, you can die). Mashing now loses 80–93%. |
| (this session) | **`3dtactic/` audit + simulation harness + balance pass.** **Audit** found and fixed a real balance bug: Striker moves were unlimited and each refunded flow, so the chain never actually decayed — now **strict move↔strike alternation** (a `moved` flag; after a move you must strike to move again), matching the original "out of AP unless you move *and* attack" spec. Made the game **sim-ready**: `createGame` takes an injectable `schedule` (default `setTimeout`; sims pass a synchronous runner so a whole enemy phase resolves in one call), `reset()` accepts scenario overrides + tolerates stub meshes, and `board.applyArenaBlocking()` was extracted so the grid can be built headlessly with a stub scene (Three.js geometry needs no GL in Node). **Harness** (`3dtactic/sim/`): `policy.ts` = a shared class-aware heuristic AI (kill/finish/exploit-hazards, end-on-safe-tile) used by BOTH the batch runner and live autoplay; `harness.ts` = headless setup + seeded scenarios (mulberry32) + `runBatch` (both classes play identical scenarios) + a text balance report. **Three ways to run:** `npm run sim -- <games> <seed> [foes]` (Node, via `tools/sim.mjs` which esbuild-bundles the TS on the fly — a `.js`→`.ts` resolve plugin, `three` external, zero new deps), the in-browser page `/3dtactic/sim.html`, and **live autoplay** (`/3dtactic/?auto=striker|lancer` or the "watch the AI" buttons) driving the animated game. **Balance result:** the Lancer was strictly worse (74% win, 16 dmg taken) until the dash was widened to also **cleave foes adjacent to its landing** (not just those on the line) → 97% win, 10 dmg taken, a proper high-risk glass cannon vs the Striker's safe burst (100% win, 3 dmg taken). Enemies retuned (dmg 6→7, move 2→3). Key finding logged: the 3-foe encounter is a player-favoured power fantasy; difficulty scales with foe count (6-foe stress: Striker 99%/Lancer 89%). |
| (this session) | **`3dtactic/` depth pass — telegraphs, style/finisher, more tiles, second class.** (1) **Telegraphed threats** — each foe's full move-and-strike footprint is computed (`enemyThreatCells`: BFS reach ignoring units, unioned with chebyshev neighbours) and highlighted on the player's turn; standing outside every red tile = safe. Execution can only ever hit a *subset* of the telegraphed set (real reach blocks on occupancy), so no surprise damage; dodging shows a "miss" whiff. (2) **Style → Finisher** — a second meter that builds on *quality* (new foe, conduit strike, environmental kill, multi-pierce), banks charges at 100, spent on a class finisher that ignores flow's diminishing returns: Striker **CLEAVE** (all adjacent), Lancer **COMET** (full empowered dash). (3) **New tiles**: `vault` (load → next strike costs 0 flow), `spring` (flings a *shoved* foe an extra cell — recursive `shove`), `hook` (strike pulls/pins the foe instead of knocking it away), plus a dynamic **ember** hazard that spreads deterministically then burns out (cap + age-out, not runaway). (4) **Second class — Lancer**: verb is **dash-pierce** (move+multi-hit fused) on a distinct economy — pierces *refund* flow so lined-up foes feed the chain; its own mesh, highlights (dash lanes), and finisher. Class-select overlay on boot/restart. Logic is rAF-independent and was verified synchronously via a `game.debug` surface (strikes/dashes update state immediately; only mesh tweens wait on the loop). |
| (this session) | **`3dtactic/` spin-off — single-character close-quarters tactics.** New sibling app (like `Card3D/`) importing `../src/engine/*.js` directly — no engine copy. Validates the tactics-facing API end-to-end: `grid.ts` (7×7 board, `cellToWorld`/`worldToCell`, `neighbors`/`distance` chebyshev, `lineOfSight`, `setBlocked`, `highlight`, `pick`), `shake`, `particles`, `timer`, `audio` (procedural tones), `createScene`/`addLighting`/`createLoop`. **Core mechanic = a "flow/chain" action economy** (not a port of `turnManager.ts` — the chain rhythm is bespoke): one hero, FLOW meter 0–100 resets each turn, STRIKE scales damage by flow and *disarms*; a MOVE re-arms the strike and refunds less flow than a strike costs → chains self-limit (diminishing returns). Tactical tiles do real work: `conduit` (×1.7 strike + cheap flow), `spike` (round-end damage), `pillar` (cover, blocks move/LoS), `pit` (knockback = instant kill), `slick` (slide one extra). Strikes knock targets back one cell into hazards/walls. Files: `3dtactic/{index.html,board.ts,game.ts,main.ts}` — `board.ts` = tiles+arena+unit meshes (content), `game.ts` = rules (pure logic + `FxHooks` event surface), `main.ts` = glue (BFS reachability highlights, pointer-pick input, DOM HUD, mover animation, feel). Served at `/3dtactic/` by the root Vite dev server. |
| (this session) | **Module demo menu** — replaced the title screen with a full interactive demo launcher (`src/scenes/` directory). `index.html` `#demo-menu`: 8 cards (Robot & Jail, Steering, Combat, Dialogue, Navigation, Inventory, Platformer, World & FX); card click → `scenes.go(name)`. `styles.css` `.dm-*` grid (4-col → 2-col → 1-col responsive). Seven new `src/scenes/*.ts` files each showcase a set of engine modules with 3D content placed at a large X offset (300–2100) so content is isolated from the game origin. **Camera fix** — `cameraZoom.ts` gained `freeze()/unfreeze()` methods: `freeze()` stops the per-frame `controls.update()` call so a demo scene can freely position the camera; `unfreeze()` restores the camera to `BASE_CAM` and resumes orbit. Without this, the orbit loop's `controls.update()` (which runs every frame) would clamp the camera back to the old target via `maxDistance=20`. `scene.ts` `far` plane raised from 100→500 so demo content at large X offsets is not clipped. `DemoCtx` interface (`src/scenes/types.ts`) carries the shared engine objects; all demo scenes receive it. Each demo scene: `enter()` → `ctx.zoom.freeze()` + camera fly to offset; `exit()` → `ctx.zoom.unfreeze()` + scene cleanup. |
| (this session) | **FPS exploration branch** — the engine had no first-person camera mode (orbit, third-person follow, one-shot cinematic only). Added `engine/firstPersonCamera.ts` (`createFirstPersonCamera`): pointer-lock mouselook, split into `updateLook()` (mouse deltas → yaw/pitch → `camera.quaternion` + planar yaw-only `forward`/`right` for movement) and `placeCamera(pos)` (camera = target + eye height, called after the character moves so there's zero lag). New demo `src/scenes/fpsDemo.ts` (9th menu card, "FPS Exploration"): a 40×40 walled arena (perimeter walls + 5 crates + a jump-up platform, all `physics.addStaticBox`) driven by `physics.addCharacter` (WASD via `fps.right`/`fps.forward` + `input.axis()`, Shift sprint, Space jump), 6 floating targets hit-scanned via `raycaster.pickNDC(0,0,...)` on click (score + particle burst + tone), and 2 patrolling drones that fire slow homing `createProjectileSystem` shots at the player (3 lives, i-frames, red screen-flash on hit instead of `shake` — see the firstPersonCamera reuse note for why). Click-to-lock and click-to-shoot share one canvas listener: the first click (unlocked) only arms the pointer lock, so engaging the mouse never also fires a shot. |
| (this session) | **`followCamera.ts` mouse-look backflow** — decoupled the camera's orbit angle from `target.rotation.y` by adding an optional `getYaw: () => number`; when provided it's used instead of the target's own facing, so the camera can orbit independently while the target still turns to face wherever it's actually moving. Fully backward-compatible (omit `getYaw` and behavior is identical to before). Zoom needs no engine change at all — `offset` was already a mutable `Vector3` the caller can rewrite each frame. Built and verified in `LastSac3D` (a sibling project vendoring this engine, see `src/engine/VENDORED_FROM` there): right-mouse-drag orbits, wheel zooms via `offset.z`, `engine/raycast.ts`'s `onClick`/`onHover` drive click-to-interact + pointer-cursor hover on the inn and an NPC — all verified live (drag rotated `camera.position` off-axis by the exact expected radians; wheel clamped `cameraDistance` at both ends; clicking the inn/NPC through the raycaster fired the same interaction as the keyboard path). |
| (this session) | **FMV / video branch** — the engine had no real video playback (only procedural audio/graphics). Added `engine/video.ts`: `createVideoPlayer(opts)` is a self-contained full-screen `<video>` overlay for FMV cutscenes — `play(source, { muted, loop })` accepts a URL string or a `MediaStream`, resolves `'ended'\|'skipped'\|'error'` (never rejects), is skippable (Esc/Space/click) after a configurable `skipDelay`, and auto-retries muted with a tap-to-unmute affordance if the browser blocks autoplay-with-sound. `createVideoTexture(source, opts)` wraps a `<video>` in a `THREE.VideoTexture` for in-world screens — three.js re-samples the current frame every render on its own, zero per-frame glue. Composes with `cutscene.ts` for free (`createDirector({ video })` → `cx.video.play(url)`) since the director already spreads `extras` onto `cx`; no changes needed to `cutscene.ts`. New demo `src/scenes/videoDemo.ts` (10th menu card, "Video / FMV"): an in-world monitor prop showing a live `VideoTexture`, and a GUI button that plays the *same* live `MediaStream` through the full-screen `VideoPlayer` — both fed by one `canvas.captureStream()` of an animated `<canvas>`, zero video-asset dependency (same "ship without asset files" philosophy as `audio.ts`'s `toneWav`). **Gotcha found while building the demo:** an earlier version used `MediaRecorder` to bake that canvas stream into a `Blob` first (to exercise the string-URL `play()` path); in the headless preview harness the recorded container came back essentially empty (458 bytes for 1.5s) and failed to demux (`MediaError` code 4) — the canvas is apparently never really "presented" for capture when the tab isn't actually painting to a compositor. A real browser tab may not hit this, but it's not something to build a demo's correctness around, so the demo now plays the live stream directly instead (also a legitimate FMV source — a live feed or webcam). The string-URL path (a real hosted `.mp4`/`.webm`) is exercised by ordinary `video.src = url` assignment, which needs no bespoke verification. **Follow-up fix** (found wiring `video.ts` into a second project, `SPooGame`, as a branching-dialogue delivery mechanism where the in-world screen's audio IS the content, not optional): `createVideoTexture`'s autoplay-with-sound rejection was a bare `.catch(() => {})` — silently never playing at all if blocked, unlike the player's muted-retry fallback. Gave it the same fallback (`unmute()` + `mutedFallback` on the handle; no built-in DOM affordance since an in-world screen has nowhere obvious to put one — the caller wires it to whatever UI fits). |
| (via LastSac push) | **`combatBehavior.ts` — reusable melee combat-behavior layer** (built + verified in `LastSac3D`, a sibling vendoring this engine). `createCombatBehavior(opts)` is a per-unit MOVEMENT + attack-RHYTHM state machine that COMPOSES a `SteeringAgent` (`steering.ts`) — states `approach` (arrive to a `preferredRange` standoff ring + `separate(neighbours)` so a pack SURROUNDS instead of stacking) · `strafe` (in range but no attack token: circle the target tangentially) · `windup` (telegraph seconds) → `commit` (fire `onCommit()` once, the strike) → `recover` (vulnerable pause) · `stagger` (hit-reaction freeze on `notifyHit()`) · `retreat` (flee below `retreatBelowHpFrac`, omit = never routs). The split that keeps it generic: it OWNS movement + timing, the GAME owns DAMAGE + CLIPS via two callbacks — `onEnter(state)` (play the matching animation) and `onCommit()` (apply damage once). `createAttackArbiter(slots=2)` is a tiny per-target token cap so a swarm TAKES TURNS (at most `slots` units in windup/commit/recover at once, the rest circle) instead of all-swinging every tick. Only imports `three` + `steering`. LIVENESS is the design's #1 concern (a stuck unit): a lone attacker always gets a token, a windup always commits, the token is released on recover/stagger/retreat/`release()` — combat always resolves. LastSac wires it to raiders (per-profile windup/recover, cutthroats rout at ~25% hp) and the 6-enemy Vault swarm (one shared arbiter keyed on the keeper → the swarm stops being an instant grind); verified live via logged state transitions (max 2 concurrent windup/commit, pairwise spacing held > 1 unit, mid-windup hit → stagger → resume, cutthroat flees at low hp while a mindless shambler does not). |
| (via LastSac push) | **`combatBehavior.ts` — `movement: 'steer' \| 'external'` mode** (added + verified in `LastSac3D`). `CombatBehaviorOpts.movement` (default `'steer'`, so every existing caller is unchanged) chooses who owns MOVEMENT: `'steer'` is the original autonomous fighter (the module steers `position` — approach/strafe/retreat); `'external'` is for a PLAYER-positioned unit (WASD) — the module writes `position` NOWHERE but still runs the full attack RHYTHM (targetInRange → arbiter token → `windup`→`commit`(`onCommit`)→`recover`, `notifyHit()`→`stagger`) and still participates in a shared arbiter. So a hand-driven unit reads the same telegraph/turn-taking as its AI packmates without fighting the player's input. Approach/strafe/retreat are still REPORTED (so `onEnter` can pick a clip) but steer nothing. Implemented as one `steers` flag guarding the three movement writes (`moveTowardStandoff`, the `retreat` and `strafe` steering blocks) — no new state, no behavior change for `'steer'`. LastSac wires `'external'` to the KEEPER (village + Vault): the player positions via WASD while the layer auto-basic-attacks the nearest threat on the shared rhythm, with Space/Q/Shift as player-triggered specials on top — verified live (raider/enemy hp drops from auto-basics with NO keypress; combat always resolves; the unit relaxes to idle post-fight even if the target dies mid-windup). |
| (via LastSac push) | **`sky.ts` — reusable gradient-sky rig** (built + verified in `LastSac3D`, a sibling vendoring this engine). `createSky(scene, { radius, lights, horizon, followCamera, ease })` gives a scene a real sky in one call: a large inverted (`BackSide`) `ShaderMaterial` DOME with a smooth horizon→zenith gradient (`fog:false`, `depthWrite:false`, renderOrder −1000, radius kept < `scene.far`); an eased PALETTE (`setPalette(p, {lerp?})` sets a target, `update(dt)` glides the live palette toward it — colors, sun/ambient intensities and sun direction all lerp, so transitions never snap); COHERENT LIGHTING (hand it your `addLighting` `{ambient, sun}` and every `update` drives their color/intensity and the sun's position from the palette — the world is lit by its own sky) and fog (each frame writes `scene.fog.color = horizon`, so terrain melts into the sky instead of a mismatched wall); and optional distant HORIZON SILHOUETTES (`HorizonSilhouette[]` — an x/height profile → a filled unlit billboard seated at the dome edge, e.g. a mountain ridge or a treeline band, tinted toward the horizon so it reads as haze). Strictly game-agnostic: it knows nothing about clocks, day phases or named palettes — the caller decides what "morning" or "dread" looks like and calls `setPalette`. LastSac wires it to a day-clock (phase palettes that deepen/redden toward a scripted event) with a mountain placed in a story direction; none of that lives here. |
| (via LastSac push) | **`collision.ts` — reusable static-AABB collision world** (built + verified in `LastSac3D`, a sibling vendoring this engine). `createCollisionWorld()` returns `{ addBox(cx,cz,hx,hz), clear(), resolve(fromX,fromZ,toX,toZ,radius)→{x,z}, overlaps(x,z,radius), count }` — a set of axis-aligned boxes in the XZ plane and a circle (a character footprint) as the moving body. `resolve` is the core: it applies the full desired move, then for every box the circle penetrates it ejects the circle out along the axis of MINIMUM penetration (a few fixed iterations settle corners). Min-axis ejection is what makes it SLIDE rather than hard-stop: moving parallel to a wall only penetrates on one axis, so the parallel component survives and the body glides along the face. Robustness is the whole point (a collision bug is a game-breaker): it never returns NaN, never teleports the body across the map, and never leaves it inside a box — a truly boxed-in target falls back to the (valid, last-frame) from-position rather than wedging. `collisionWorldFromGrid(grid)` builds one wall box per BLOCKED cell (`grid.ts`'s `Grid` satisfies the duck-typed shape) for tile/dungeon walls. Deliberately DEPENDENCY-FREE (no three) — it only ever reads plain `{x,z}` numbers, so it drops into any project and any mover. LastSac wires it as Collision Pass 1: the KEEPER collides with village buildings/obstacles (one authored box per building at its scaled world position, plus curated gate-post obstacles) and with dungeon walls (`collisionWorldFromGrid`, rebuilt per descent), injected via an optional `resolve?(from,to)` hook on the shared keeper controller — verified live (walks into a building/well → stops at the face + slides along it; open ground unchanged; dungeon 1-cell corridors stay passable and the guaranteed exit is always reached — no softlock; dt is clamped so a single step can't tunnel a box). Non-keeper units reuse the same `resolve` in Pass 2. |
| (via LastSac push) | **`combatBehavior.ts` — optional `resolve?(from,to)` collision hook** (added + verified in `LastSac3D`). `CombatBehaviorOpts.resolve?(from: Vector3, to: Vector3)→Vector3` lets a `'steer'`-mode unit collide with the world: the module now funnels EVERY steered position write through one `commitSteer(dt)` helper (was three inline `if (steering.update) position.copy(steering.position)` sites — `moveTowardStandoff`, the `retreat` and `strafe` blocks), and when a `resolve` is supplied it runs `to = resolve(from, to)` before writing (then syncs the steering agent to the slid spot so it doesn't keep shoving from the un-slid position). No hook = the exact previous behavior, so A/B/C callers are unchanged unless they opt in; `'external'` mode writes no position and never calls it (the caller resolves its own movement). Pairs with `collision.ts`'s `resolve` — same signature as the keeper controller's hook, so a game injects its village/dungeon world once and every combatBehavior mover (AI packmates) slides against it. LastSac wires it as Collision Pass 2: raiders take the village world's `resolve`, Vault enemies + allies the dungeon grid world's — verified live (a unit driven into a building/wall stops + slides at the face, never occupies a blocked cell across many descents + a raid; the swarm still engages and combat + runs still RESOLVE — collision only affects MOVEMENT, never the arbiter/timers, so the liveness guarantee holds). |
| (via LastSac push) | **`menu.ts` — optional screen-anchored `MenuDef.anchor`** (added + verified in `LastSac3D`, a sibling vendoring this engine). `anchor?: {x, y}` is a plain SCREEN pixel coordinate — the caller projects its own 3D point through its own camera; this module stays entirely camera-free. Omitted (every pre-existing menu): behavior is byte-identical to before, centered via the existing flex layout. Set: `push()`/`pop()`'s restore path measure the card (via `getBoundingClientRect()`) and switch it to `position:fixed` at a point near the anchor, clamped so it never renders partially off-screen at any viewport size. Computed once per push/restore (not re-projected every frame) — a caller with a MOVING anchor point re-pushes/replaces if it needs to track it live. One ordering gotcha fixed while building this: the measurement must happen AFTER `layer.hidden` is cleared, since measuring a card under a still-`display:none` ancestor (the very first menu opened in a session) collapses `getBoundingClientRect()` to zero and corrupts the clamp math. LastSac wires it to a click-to-target raid-combat popup (Attack/Talk/Bribe) anchored next to whichever raider was actually clicked, instead of a full-screen centered card — verified live (the popup renders at the clicked screen position, clamped on-screen; every pre-existing menu — pause, forge crafting, branch-choice, assign-worker — still centers with untouched inline styles). |
| (via LastSac push) | **`separation.ts` — reusable body-vs-body non-overlap solver** (built + verified in `LastSac3D`, a sibling vendoring this engine). `separateBodies(bodies, iterations = 2)` takes a small set of `{ position: THREE.Vector3, radius, weight? }` circles and, for every overlapping XZ pair (centres closer than `r1+r2`), pushes them apart along their centre line by the penetration — SPLIT BY INVERSE WEIGHT: an `Infinity`/large-weight body holds its ground and the lighter one yields fully, equal weights split 50/50. Mutates `position` in place (y untouched). It is deliberately SOFT: each overlap is resolved only a fraction per `iterations` damped pass (default 2), so a crowd eases into a ring over a few frames instead of vibrating or getting flung — and it never fights `combatBehavior`'s standoff-ring steering into an oscillation. Robust: two exactly-coincident centres get a deterministic nudge apart (never divides by ~0, never NaN). It does NOT know about walls — the caller re-resolves each nudged body against its `collision.ts` static world afterward (order: **move → separate → wall-resolve**). O(n²), built for the handful of bodies in a melee (~10) where a spatial hash would cost more than it saves. Complements `combatBehavior`'s in-state `separate()` steering (which only spaces same-side neighbours while APPROACHING) with a hard per-frame GLOBAL pass over EVERY unit — cross-side fighters, in-range attackers, and a player-driven unit included — so bodies can never stand inside each other. LastSac wires it as Combat physicality 1: each frame after all movement it separates the dungeon set (avatar + living enemies + living allies) and the village set (Keeper + living raiders), the player unit at `weight: Infinity` (the swarm yields/parts around it, never shoves it), then re-resolves each body against the same wall world — verified live by LOGGING min pairwise centre distance over a fight: 9 bodies stacked on one point settle to a touching ring (steady-state penetration ≈ 0.5% of the radius sum, no real interpenetration), the player's position never drifts under a mob press (Infinity weight) yet marches through a crowd that parts, and combat + runs still RESOLVE (separation is movement-only — it never touches the arbiter/timers, so the liveness guarantee holds); no jitter, no wall-wedge. |

---

## 9. Roadmap / next candidates

Loosely ordered; pick by what unblocks the most.

- **`engine/postfx.ts`** ✓ done — vignette · color grade · chromatic aberration · film grain.
- **Spatial/3D audio** ✓ done — `play3D` + `setListener` wired, listener syncs to camera each frame.
- **`engine/pool.ts`** ✓ done — generic pre-warmed pool, `acquire/release/forEach`.
- **`engine/raycast.ts`** ✓ done — drag-safe `pick/onClick/onHover`.
- **Dist pipeline** ✓ done — `npm run build` (chunk-split app: Three/Rapier/GSAP/vendor separate); `npm run build:lib` (tree-shakable `dist/engine/*.js`, all deps external). `src/engine/index.ts` barrel for single-import convenience. See §6.
- **`engine/menu.ts`** ✓ done — stack-based menus: main menu · pause overlay · options; keyboard + mouse; self-contained CSS; `closeable` flag; wired to `settings`.
- **`engine/grid.ts`** ✓ done — square-cell grid: world↔cell coords, A* pathfinding, line of sight, range queries, highlight overlays, plane picking.
- **`engine/behaviorTree.ts`** ✓ done — stateful composable BTs: sequence/selector/parallel composites, condition/action/wait leaves, invert/repeat/cooldown/timeout/alwaysSucceed/log decorators.
- **`engine/turnManager.ts`** ✓ done — actor queue, phase list, round loop, advance/skip/reorder, typed events.
- **`engine/inventory.ts`** ✓ done — slot-based bags, stackable items, equipment tags, add/remove/equip/clear, item registry, events.
- **`engine/stats.ts`** ✓ done — stat block: named attributes, additive modifiers, regen, depleted/recovered events.
- **`engine/fogOfWar.ts`** ✓ done — shader-based grid visibility mask, LoS reveal, explored-cell dim state.
- **`engine/ability.ts`** ✓ done — ability set: cooldown tracking, cancellable use(), ready events.
- **`engine/waypoint.ts`** ✓ done — path follower: speed-based, loop/pingPong, reach/complete events.
- **`engine/quest.ts`** ✓ done — quest log: multi-task objectives, advance/complete, quest events.
- **`engine/platformer.ts`** ✓ done — coyote time, jump buffer, variable height, land/jump/falloff events.
- **`engine/projectile.ts`** ✓ done — pooled spawn, TTL, gravity, sphere hit detection.
- **`engine/deck.ts`** ✓ done — draw/hand/discard + Fisher-Yates shuffle + weighted loot table.
- **`engine/branchDialogue.ts`** ✓ done — data-driven conversation trees; `snapshot/restore` for save; `reset()`; `journal` history. 
- **`engine/dialogueBox.ts`** ✓ done — typewriter overlay; portrait auto-resolution via PortraitStore.
- **`engine/noise.ts`** ✓ done — seeded Perlin + fBm + heightmap sampler.
- **`engine/statusEffect.ts`** ✓ done — timed/stackable effects; `extend()`; `snapshot/restore`.
- **`engine/steering.ts`** ✓ done — seek/flee/arrive/wander/pursue/evade/separate + `cohesion`/`alignment`/`flock` with weights.
- **`engine/mapMarkers.ts`** ✓ done — typed category layer; live-color pulse via `MinimapMarkerHandle`.
- **`engine/tweens.ts`** ✓ done — preset tweens + `pulse()`/`orbit()` loop handles + `countUp()`.
- **`engine/portraitStore.ts`** ✓ done — speaker portraits; `has/remove/list/clear`.
- **`engine/platformer.ts`** ✓ done — coyote time, jump buffer, `airJumps`, `dash()` with cooldown.
- **`engine/projectile.ts`** ✓ done — pooled spawn; homing `tracking`; `bounce` ricochet.
- **`engine/ability.ts`** ✓ done — cooldown + `charges` (multi-use) + `cost` (stat spend) + `passive`.
- **`engine/quest.ts`** ✓ done — multi-task objectives; `requires` prerequisites; `canStart`/`available`.
- **`engine/grid.ts`** ✓ done — A* + weighted cells (`setWeight`) + `flowField` Dijkstra pre-computation.
- **`engine/minimap.ts`** ✓ done — `MinimapMarkerHandle` returns `setColor/setLabel/remove` for live mutation.
- **Demo polish pass 1** ✓ done — vertex-colour terrain in World; dialogue camera cuts (`cut()` helper + `onEnter` on every node); chest open/close animation + item pop + quest ceremony in Inventory; floating damage-number pool in Combat; exit tile + patrol enemies + fog-on-enter + victory detect in Navigation.
- **Demo polish pass 2** ✓ done — Steering: wall clamping, speed slider, shift+click for flee origin, leader-follow mode (agent 0 wanders, rest pursue). Platformer: player bullets now check enemy (`playerBullets.check` + `on('hit')`), enemy has 3 HP with flash on hit and 4 s respawn, kill counter HUD label, lava emissiveIntensity pulse in frame loop, 1.2 s invincibility frames after player hit (opacity flicker).
- **`engine/registry.ts`** ✓ done — data-driven content store; `loadJSON(url)` + `loadAll(obj)`; optional validate callback.
- **`engine/sceneTransition.ts`** ✓ done — fade-to-black scene swap with configurable colour/duration.
- **`engine/gameState.ts`** ✓ done — PLAYING/PAUSED/GAME_OVER state machine; `pause()/resume()/toggle()`; change events.
- **`engine/debugOverlay.ts`** ✓ done — FPS + draw calls + triangles + custom gauges; backtick toggle.
- **`engine/spatialHash.ts`** ✓ done — 2D XZ spatial hash; `insert/query` for broad-phase collision.
- **`engine/firstPersonCamera.ts`** ✓ done — pointer-lock mouselook: `updateLook()` (yaw/pitch → quaternion + planar forward/right) + `placeCamera(pos)`; `fpsDemo.ts` shows a full FPS exploration arena with hit-scan targets and patrol-drone enemies.
- **`engine/video.ts`** ✓ done — FMV: full-screen skippable `VideoPlayer` (URL or `MediaStream`, autoplay-blocked fallback) + `VideoTexture` wrapper for in-world screens; composes with `cutscene.ts`'s `extras` spread for free; `videoDemo.ts` shows both with zero video-asset dependency (one shared `canvas.captureStream()` MediaStream).
- **Combat system** — `engine/combat.ts`: attack resolution pipeline using stats + status effects + abilities (damage formula, hit/miss, crits, resistances).
- **Serialisation layer** — `engine/saveSys.ts`: world-state snapshot (stats, inventory, quests, dialogue) → JSON; versioned migration.
- **Dialogue localisation** — locale map swapped at runtime; branchDialogue text resolver checks locale before falling back to raw string.
- **Pathfinding agent** — `engine/navAgent.ts`: wraps grid.flowField + SteeringAgent.seek; auto-recomputes flow field on `setBlocked` changes.
- **GSAP timeline helpers in `engine/`** — reusable entrance/transition tweens.
- **Tighten TypeScript** — replace the migration's `: any` option-bags with real
  interfaces, module by module.
- **Perf pass** — instancing for repeated props; frustum/draw-call audit.

---

## 10. Gotchas / things that bit us

- **Auto-commit hook.** This repo commits every file write as `Auto: <file>`.
  Before pushing, squash: `git reset --soft <last-real-commit>` then one clean
  commit. (All real history so far is squashed; see Changelog.)
- **Headless preview throttles rAF.** When the preview tab is idle, the loop pauses,
  so `loop.elapsed` can read `0` until a screenshot/interaction forces frames. Not a
  bug — verify animation via screenshots.
- **Bloom in lit rooms.** Exposure was tuned for the dark void (2.2); in a lit jail
  it blows out. Current: exposure ~1.3–1.7 (Period-driven) + bloom threshold `1.5`
  so only emissive accents bloom. Re-tune if lighting changes a lot.
- **Variant anchors.** New part variants MUST keep the kinematic anchor points or
  animations will look detached.
- **Real browser vs preview color.** The headless preview historically rendered
  darker than Chrome; trust the real browser for final color calls.
- **Kinematic character rubberbanding.** Render the mesh at the body's *actual*
  position, never at `body + computedMovement` (the pre-step target) — that lead
  scales with `dt` and jitters back and forth. And don't let gravity fight
  snap-to-ground every frame: apply gravity only while airborne and pin the feet
  to the floor when grounded. (Fixed in `physics.addCharacter`.)
- **OrbitControls + zoom animation fight for the camera.** `controls.update()` runs every frame in `cameraZoom.update()`. If a zoom animation is still in progress (`t < 1`) when a demo scene's `enter()` positions the camera, the animation will continue running on subsequent frames, lerping the camera back toward `base` and eventually calling `camera.position.copy(base)` when `t` reaches 1 — overwriting the demo position. Fix: use `zoom.setDemo(px,py,pz, tx,ty,tz)` in demo `enter()` instead of manually setting `camera.position`. `setDemo()` sets `t = 1` first to kill any in-progress animation, re-enables `controls`, sets `controls.target` and `maxDistance=60`, and calls `controls.update()` so orbit works immediately. Call `zoom.unfreeze()` in `exit()` to restore orbit around `BASE_CAM`.
- **Camera `far=100` clips demo content at large offsets.** Default `createScene()` sets `far=100`. Demo scenes at X=300–2100 were invisible. Raised to `far=500`. The fog (`[22,55]`) is distance-from-camera, so distant *origin* content is still fogged even with a large far plane.
- **Video autoplay-with-sound is blocked outside a fresh user gesture.** Chrome/Firefox
  reject `video.play()` if it's unmuted and not called (synchronously-ish) from a click/key
  handler — a `play()` several `await`s deep inside a cutscene script may not count
  anymore by the time it runs. `video.ts`'s `createVideoPlayer.play()` handles this:
  on rejection it retries muted (always allowed) and shows a small tap-to-unmute
  affordance rather than the clip silently failing to start. If you trigger FMV
  playback from something other than a direct click (e.g. a scripted cutscene beat),
  expect the muted fallback to kick in and don't rely on audio starting instantly.
- **`canvas.captureStream()` + `MediaRecorder` produced empty output in the headless
  preview harness.** While building the video demo, recording a `canvas.captureStream()`
  through `MediaRecorder` came back as an essentially empty container (458 bytes for
  a 1.5 s clip) that failed to demux (`MediaError` code 4, `DEMUXER_ERROR_COULD_NOT_OPEN`)
  — the canvas apparently isn't really "presented" for capture when the preview tab
  isn't actually compositing frames (same family of issue as the rAF-throttling gotcha
  above). Feeding the live `MediaStream` directly to a `<video>` (`srcObject`, no
  recording/demuxing involved) worked fine. If you need to bake a canvas animation into
  an actual video file, verify the recording in a real browser tab, not this preview.
- **`renderer.setViewport/setScissor` expect CSS (logical) pixels, not device pixels.** Three.js multiplies by `pixelRatio` internally. If you pass physical-pixel values (e.g. `el.width`, `el.height`, or `size * dpr`), the resulting GL viewport will be `dpr×` too large. Always pass logical pixels: `el.clientWidth`, `el.clientHeight`, or divide physical values by `renderer.getPixelRatio()` before passing. This bit us in `minimap.ts` where the post-render viewport restore set the GL viewport to 5120×2880 on a 2560×1440 canvas, corrupting all scene rendering that followed it each frame.

---

## 11. Update protocol (do this every change)

When you add or change something:
1. Put it in the right layer (`engine/` vs content vs glue).
2. Update **§4 catalog** (new engine module/API) and/or **§5 patterns**.
3. Add a row to the **§8 changelog** with the squashed commit hash.
4. Move/adjust **§9 roadmap**; add any new **§10 gotcha**.
5. Bump **Last updated** at the top.

If you're an agent picking this repo up: open this file first (see `CLAUDE.md` /
`AGENTS.md`), follow the principles, and leave this document better than you found it.
