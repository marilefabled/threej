// ── Composition root ──────────────────────────────────────────────────────────
// Wires the reusable engine modules + the robot + the jail (location backdrop,
// ghosts, bloom) together and runs the render loop. The robot demo is unchanged;
// it now stands inside a selectable jail location with floating ghost companions.
import * as THREE from 'three';

import { createScene } from './engine/scene.js';
import { addLighting } from './engine/lighting.js';
import { addEnvironment } from './engine/environment.js';
import { createCameraZoom } from './engine/cameraZoom.js';
import { createFollowCamera } from './engine/followCamera.js';
import { createParticles } from './engine/particles.js';
import { createLevelLoader } from './engine/level.js';
import { createHUD } from './engine/hud.js';
import { createSaveSystem } from './engine/save.js';
import { LEVELS } from './levels.js';
import { createBloom } from './engine/bloom.js';
import { createLoop } from './engine/loop.js';
import { createAssets } from './engine/assets.js';
import { createUrlState } from './engine/state.js';
import { createPhysics } from './engine/physics.js';
import { createAudio } from './engine/audio.js';
import { createECS } from './engine/ecs.js';
import { createAnimator } from './engine/animator.js';
import { createRootMotion } from './engine/rootMotion.js';
import { createStateMachine } from './engine/stateMachine.js';
import { createInput } from './engine/input.js';
import { createBlend1D } from './engine/blendSpace.js';
import { createDialogue, compileInk } from './engine/dialogue.js';
import { createDirector } from './engine/cutscene.js';
import { createTrigger } from './engine/trigger.js';
import { createDialogueUI } from './dialogueUI.js';
import { createSceneManager } from './engine/sceneManager.js';
import { createEvents } from './engine/events.js';
import { createTimers } from './engine/timer.js';
import { createShake } from './engine/shake.js';
import { createPool } from './engine/pool.js';
import { createRaycaster } from './engine/raycast.js';
import { createPostFX } from './engine/postfx.js';
import { createMinimap } from './engine/minimap.js';
import { createSettings, applyGraphicsQuality } from './engine/settings.js';
import type { GraphicsQuality } from './engine/settings.js';
import { createMenuSystem } from './engine/menu.js';
import type { MenuDef } from './engine/menu.js';
import { createGrid } from './engine/grid.js';
import { createBehaviorTree, selector, sequence, condition, action, wait, repeat, invert, cooldown } from './engine/behaviorTree.js';
import { createTurnManager } from './engine/turnManager.js';
import { createInventory, createItemRegistry } from './engine/inventory.js';
import { createStatBlock } from './engine/stats.js';
import { createFogOfWar } from './engine/fogOfWar.js';
import { createAbilitySet } from './engine/ability.js';
import { createWaypointFollower } from './engine/waypoint.js';
import { createQuestLog } from './engine/quest.js';
import { createPlatformerController } from './engine/platformer.js';
import { createProjectileSystem } from './engine/projectile.js';
import { createDeck, createLootTable } from './engine/deck.js';
import { createDialogueRunner, type DialogueConversation } from './engine/branchDialogue.js';
import { createDialogueBox } from './engine/dialogueBox.js';
import { createNoise } from './engine/noise.js';
import { createStatusEffectSet, type StatusEffectDef } from './engine/statusEffect.js';
import { createSteeringAgent } from './engine/steering.js';
import { createMapMarkerLayer } from './engine/mapMarkers.js';
import { popIn, popOut, shake as shakeTween, flyIn, flyOut, fadeIn, fadeOut, runSequence as tweenSeq, createTimeline, pulse as tweenPulse, orbit as tweenOrbit, countUp as tweenCountUp } from './engine/tweens.js';
import { createPortraitStore } from './engine/portraitStore.js';
import { createDebugPanel, addBloomControls, addLightControls } from './engine/debugPanel.js';
import { createRegistry } from './engine/registry.js';
import { createSceneTransition } from './engine/sceneTransition.js';
import { createGameState } from './engine/gameState.js';
import { createDebugOverlay } from './engine/debugOverlay.js';
import { createSpatialHash } from './engine/spatialHash.js';

import { buildRobot } from './robot/robot.js';
import { ANIMATIONS, ZOOM_TARGETS } from './robot/animations.js';
import { THEMES, applyTheme } from './robot/themes.js';

import { createJail } from './jail/jailScene.js';
import { LOCATIONS } from './jail/locationBuilder.js';
import { GHOST_FORMS } from './jail/ghostMesh.js';

import { setupUI } from './ui.js';

// ── Demo scenes ──
import type { DemoCtx } from './scenes/types.js';
import { createSteeringScene } from './scenes/steering.js';
import { createCombatScene } from './scenes/combat.js';
import { createDialogueScene } from './scenes/dialogueDemo.js';
import { createNavigationScene } from './scenes/navigation.js';
import { createInventoryScene } from './scenes/inventoryDemo.js';
import { createPlatformerScene } from './scenes/platformerDemo.js';
import { createWorldScene } from './scenes/world.js';
import { createFpsScene } from './scenes/fpsDemo.js';
import { createVideoScene } from './scenes/videoDemo.js';

// ── Stage ──
const { renderer, scene, camera, controls, BASE_CAM } = createScene();
// The robot is now in a lit room (not the dark void), and bloom adds brightness,
// so dial exposure down from the void-tuned 2.2.
renderer.toneMappingExposure = 1.5;
const lights = addLighting(scene);
const env = addEnvironment(scene);

// The robot now stands in a real room, so hide the open-grid void. Keep the
// themed glow disc + ring (they sit under the robot like a magic circle).
env.floor.visible = false;
env.gridFine.visible = false;
env.gridCoarse.visible = false;

// Tactical grid — 12×12 cells, 1 unit each, centered at world origin on y=0.01.
// Hidden by default; GUI toggle or window.threej.grid exposes it at runtime.
const grid = createGrid(scene, { cols: 12, rows: 12, cellSize: 1, y: 0.01 });
grid.visible = false;

const robot = buildRobot(scene);

// Jail mood light — color set by Mood, intensity by Period. Kept fairly close
// (shorter range) so its tint pools on the figure instead of washing out.
const moodLight = new THREE.PointLight(0x3344aa, 2.4, 13);
moodLight.position.set(0, 3.5, 1.5);
scene.add(moodLight);

// Bloom — makes emissive surfaces (robot core/eyes, ghost eyes/glow) bloom
const bloom = createBloom(renderer, scene, camera, { strength: 0.5, radius: 0.4, threshold: 1.5 });

// Post FX — vignette + color grade + chromatic aberration + film grain, one draw call.
// Appended to the composer AFTER OutputPass so effects run in sRGB space.
const postfx = createPostFX(bloom.composer);
postfx.vignette.strength = 0.6;       // on by default — looks cinematic
postfx.colorGrade.saturation = -0.05; // slight desaturation matches the jail mood

// Asset loader — ready for GLB/GLTF (Blender/Mixamo) + textures. No models are
// loaded by default; this is the doorway. e.g. from the console:
//   const m = await window.threej.assets.loadModel('https://.../model.glb');
//   window.threej.scene.add(m.scene);
const assets = createAssets();

// Jail: location geometry + ghosts + period/mood lighting + GSAP transitions
const jail = createJail(scene, { moodLight, renderer, getBloomPass: () => bloom.bloomPass });
jail.setLocation('cell_block_a', { animate: false });
jail.addGhost({ glowColor: '#33f589', ghostForm: 'classic', size: 'medium' }, { x: 1.85, y: 0.95, z: 0.5 });
jail.addGhost({ glowColor: '#8899ff', ghostForm: 'wispy',   size: 'small'  }, { x: -1.95, y: 1.15, z: -0.2 });
jail.setPeriod('night');
jail.setMood('neutral');

// ── Physics (Rapier) — a floor + droppable crates that pile up in the cell ──
const physics = await createPhysics();
physics.addGround(0);                                    // matches the jail floor at y=0
// Cell walls (cell_block_a is 8 wide x 10 deep) so the capsule character stays in.
physics.addStaticBox(0.1, 2, 5, 4, 2, 0);
physics.addStaticBox(0.1, 2, 5, -4, 2, 0);
physics.addStaticBox(4, 2, 0.1, 0, 2, 5);
physics.addStaticBox(4, 2, 0.1, 0, 2, -5);

// ── Audio (Howler) — procedurally-synthesized blips/thuds, no asset files ──
const audio = createAudio({ volume: 0.5 });
audio.tone('blip', { freq: 620, dur: 0.07, type: 'square', decay: 26, volume: 0.4 });
audio.tone('swish', { freq: 320, dur: 0.14, decay: 12, volume: 0.35 });
audio.tone('thud', { freq: 110, dur: 0.2, type: 'noise', decay: 24, volume: 0.5 });

// ── ECS (miniplex) — dropped props are entities; systems sync + auto-despawn ──
const ecs = createECS();
// sync each prop's mesh from its physics body
ecs.system((world) => {
  for (const e of world.with('mesh', 'body')) {
    const t = e.body.translation(), r = e.body.rotation();
    e.mesh.position.set(t.x, t.y, t.z);
    e.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
});
// time-to-live: shrink out over the last 0.5s, then despawn (mesh + body + entity)
ecs.system((world, dt) => {
  for (const e of [...world.with('ttl')]) {
    e.ttl -= dt;
    if (e.ttl <= 0) { scene.remove(e.mesh); physics.remove(e.body); world.remove(e); }
    else if (e.ttl < 0.5) e.mesh.scale.setScalar(Math.max(0.02, e.ttl / 0.5));
  }
});

// What a theme recolors
const themeCtx = {
  materials: robot.materials,
  groundRing: env.groundRing,
  glowDisc: env.glowDisc,
  bounce: lights.bounce,
};

// Camera fly-in for animations (returns to BASE_CAM, hands control back)
const zoom = createCameraZoom(camera, controls, {
  base: BASE_CAM,
  lookAt: new THREE.Vector3(0, 1.6, 0),
});

// Shared particle system — footstep/jump/land dust + GUI sparkle bursts.
const vfx = createParticles(scene, { max: 700, gravity: new THREE.Vector3(0, -2.6, 0), drag: 0.5 });

// ── Events (pub/sub) ── type-safe game event bus; wire systems without coupling them.
// Define your game's event schema below and share this object across scenes.
type GameEvents = {
  'level:change': { name: string }
  'npc:talk':     { knot: string }
  'player:jump':  void
  'player:land':  void
}
const events = createEvents<GameEvents>();

// ── Timers ── game-loop-integrated; auto-pause when the loop stops.
const timer = createTimers();

// ── Game state ── PLAYING/PAUSED/GAME_OVER; frame callbacks should check state.is('playing').
const gameState = createGameState('playing');

// ── Scene transitions ── fade-to-black between scene swaps.
const transition = createSceneTransition();

// ── Debug overlay ── FPS + draw calls; toggle with backtick (`).
const debugOverlay = createDebugOverlay(renderer);

// ── Camera shake ── trauma model: addTrauma(0..1), decays over time.
// update() is called LAST in the camera frame callback so it offsets on top.
const shake = createShake(camera, { maxOffset: 0.18, maxRoll: 0.05, traumaDecay: 1.5 });

// ── Object pool ── 12 orb meshes pre-allocated; acquired/released for burst demo.
// reset() removes from scene + hides so they're truly inert while pooled.
const orbGeo = new THREE.SphereGeometry(0.14, 8, 6);
const orbMat = new THREE.MeshStandardMaterial({ color: 0xff5522, emissive: 0xff2200, emissiveIntensity: 0.7, roughness: 0.4 });
const orbPool = createPool<THREE.Mesh>(
  () => new THREE.Mesh(orbGeo, orbMat),
  { size: 12, reset: (m) => { m.visible = false; scene.remove(m); } },
);

// ── Raycaster ── drag-safe click-on-3D. Clicking the static robot plays a blip,
// adds a light shake, and bursts sparkles at the exact hit point on the mesh.
const raycast = createRaycaster(camera, renderer);
raycast.onClick([robot.rig.fig], (hit) => {
  if (!hit) return;
  audio.play('blip');
  shake.addTrauma(0.12);
  vfx.burst(hit.point, 10, { speed: 1.8, spread: 0.4, up: 0.5, life: 0.5, size: 0.16, color: 0xaaccff });
}, { recursive: true });

// ── Minimap ── top-down orthographic view composited into the canvas corner.
// Static robot is always a blue marker; when a vendor model loads it becomes the follow target.
const minimap = createMinimap(scene, renderer, { follow: robot.rig.fig, range: 15 });
minimap.addMarker(robot.rig.fig, { color: '#4488ff', label: 'Bot' });

// HUD: a stamina meter (drive) + a world-anchored nameplate over the driven robot.
const hud = createHUD(camera);
const staminaBar = hud.bar({ anchor: 'bottom-left', x: 20, y: 120, width: 190, label: 'Stamina', color: '#7fe0a0' });
staminaBar.hide();
const nameplate = hud.marker(new THREE.Vector3(0, 0, 0), { html: 'UNIT-07', offsetY: 2.1 });
nameplate.hide();

// ── State ──
let curAnim = 'idle';
let curTheme = 0;
let animTime = 0;

const urlState = createUrlState();
let applying = false;                       // suppress URL writes while loading a build code
const syncUrl = () => { if (!applying) urlState.write(currentConfig()); };

// ── Robot UI (themes + animations) ──
const ui = setupUI({
  themes: THEMES,
  onAnim: (name) => {
    curAnim = name;
    animTime = 0;
    zoom.trigger(ZOOM_TARGETS[name]);
    if (!applying) audio.play('swish');
    syncUrl();
  },
  onTheme: (i) => { curTheme = i; applyTheme(THEMES[i], themeCtx); if (!applying) audio.play('blip'); syncUrl(); },
});

// ── Jail UI (location + period + mood + ghost) ──
const locationSelect = document.getElementById('location-select') as HTMLSelectElement;
LOCATIONS.forEach(loc => {
  const opt = document.createElement('option');
  opt.value = loc.id;
  opt.textContent = loc.name;
  locationSelect.appendChild(opt);
});
locationSelect.value = 'cell_block_a';
locationSelect.addEventListener('change', () => { jail.setLocation(locationSelect.value); audio.play('blip'); syncUrl(); });

const periodSelect = document.getElementById('period-select') as HTMLSelectElement;
periodSelect.addEventListener('change', () => { jail.setPeriod(periodSelect.value); audio.play('blip'); syncUrl(); });

const moodSelect = document.getElementById('mood-select') as HTMLSelectElement;
moodSelect.addEventListener('change', () => { jail.setMood(moodSelect.value); audio.play('blip'); syncUrl(); });

// Ghost-form picker drives the primary (front) ghost
const ghostSelect = document.getElementById('ghost-select') as HTMLSelectElement;
GHOST_FORMS.forEach(form => {
  const opt = document.createElement('option');
  opt.value = form;
  opt.textContent = form[0].toUpperCase() + form.slice(1);
  ghostSelect.appendChild(opt);
});
ghostSelect.value = 'classic';
ghostSelect.addEventListener('change', () => { jail.setGhostForm(0, ghostSelect.value); syncUrl(); });

// ── Settings (persistent, localStorage-backed) ──
const settings = createSettings({
  defaults: {
    graphicsQuality: 'high' as GraphicsQuality,
    masterVolume: 0.5 as number,
    showMinimap: true as boolean,
  },
});
// Apply any persisted values immediately on boot
applyGraphicsQuality(settings.get('graphicsQuality') as GraphicsQuality, { bloom, renderer, postfx });
audio.setVolume(settings.get('masterVolume') as number);
minimap.enabled = settings.get('showMinimap') as boolean;
// Wire future changes
settings.watch('graphicsQuality', (q) => applyGraphicsQuality(q as GraphicsQuality, { bloom, renderer, postfx }));
settings.watch('masterVolume', (v) => audio.setVolume(v as number));
settings.watch('showMinimap', (v) => { minimap.enabled = v as boolean; });

// ── Debug panel (lil-gui) — live bloom + lighting tuning + robot parts ──
const gui = createDebugPanel({ title: 'Engine' });
addBloomControls(gui, bloom, renderer);
addLightControls(gui, { ...lights, moodLight });

// Robot part variations — a dropdown per part + a randomizer
const partsFolder = gui.addFolder('Robot Parts');
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const partState: any = { ...robot.parts.current };
(['head', 'torso', 'arms', 'legs'] as const).forEach(part => {
  const opts: Record<string, string> = {};
  robot.parts.options[part].forEach((name: string) => { opts[cap(name)] = name; });
  partsFolder.add(partState, part, opts).name(cap(part))
    .onChange((v: string) => { robot.parts.set(part, v); syncUrl(); }).listen();
});
partState.randomize = () => { Object.assign(partState, robot.parts.randomize()); syncUrl(); };
partsFolder.add(partState, 'randomize').name('Randomize');

// Copy the current look as a shareable link
const share = { copyLink: () => navigator.clipboard?.writeText(location.href) };
gui.add(share, 'copyLink').name('Copy share link');

// ── Physics demo: drop crates/orbs that fall + pile on the floor ──
const PROP_MATS = [
  new THREE.MeshStandardMaterial({ color: 0xcc8844, roughness: 0.7, metalness: 0.1 }),
  new THREE.MeshStandardMaterial({ color: 0x6699cc, roughness: 0.5, metalness: 0.4 }),
  new THREE.MeshStandardMaterial({ color: 0xaa5577, roughness: 0.6, metalness: 0.2 }),
];
function spawnProp() {
  const ball = Math.random() < 0.35;
  const s = 0.28 + Math.random() * 0.16;
  const mat = PROP_MATS[(Math.random() * PROP_MATS.length) | 0];
  const mesh = new THREE.Mesh(
    ball ? new THREE.SphereGeometry(s, 16, 12) : new THREE.BoxGeometry(s * 2, s * 2, s * 2),
    mat,
  );
  mesh.castShadow = mesh.receiveShadow = true;
  // Spawn in a ring around the robot so they land beside it, not inside it
  const a = Math.random() * Math.PI * 2, r = 1.6 + Math.random() * 1.0;
  mesh.position.set(Math.cos(a) * r, 4 + Math.random() * 1.5, Math.sin(a) * r);
  mesh.quaternion.random();
  scene.add(mesh);
  const shape = ball ? { type: 'ball', r: s } : { type: 'box', hx: s, hy: s, hz: s };
  // ECS owns the prop: physics body (sync + ttl handled by systems below)
  const body = physics.addDynamic(mesh, shape, { restitution: ball ? 0.55 : 0.25, link: false });
  ecs.world.add({ mesh, body, ttl: 9 });
  audio.play3D('thud', mesh.position, { rate: 0.85 + Math.random() * 0.4, refDistance: 3 });
}
function clearProps() {
  for (const e of [...ecs.world.with('mesh', 'body')]) { scene.remove(e.mesh); physics.remove(e.body); ecs.world.remove(e); }
}
const physicsFolder = gui.addFolder('Physics');
physicsFolder.add({ drop: () => spawnProp() }, 'drop').name('Drop one');
physicsFolder.add({ drop10: () => { for (let i = 0; i < 10; i++) spawnProp(); } }, 'drop10').name('Drop 10');
physicsFolder.add({ clear: () => clearProps() }, 'clear').name('Clear');

// Audio (Howler) — master volume + mute
const audioState = { volume: 0.5, mute: false };
const audioFolder = gui.addFolder('Audio');
audioFolder.add(audioState, 'volume', 0, 1, 0.01).onChange((v: number) => audio.setVolume(v));
audioFolder.add(audioState, 'mute').onChange((m: boolean) => audio.mute(m));

// ── Build code: read current look ⇄ apply a saved one ──
function currentConfig() {
  return {
    anim: curAnim, theme: curTheme,
    loc: locationSelect.value, period: periodSelect.value,
    mood: moodSelect.value, ghost: ghostSelect.value,
    head: robot.parts.current.head, torso: robot.parts.current.torso,
    arms: robot.parts.current.arms, legs: robot.parts.current.legs,
  };
}

function applyConfig(cfg) {
  applying = true;
  // Robot parts (also reflect into the lil-gui dropdowns via partState + .listen)
  ['head', 'torso', 'arms', 'legs'].forEach(part => {
    if (cfg[part] && robot.parts.options[part].includes(cfg[part])) {
      robot.parts.set(part, cfg[part]); partState[part] = cfg[part];
    }
  });
  if (cfg.loc && [...locationSelect.options].some(o => o.value === cfg.loc)) {
    locationSelect.value = cfg.loc; jail.setLocation(cfg.loc, { animate: false });
  }
  if (cfg.period) { periodSelect.value = cfg.period; jail.setPeriod(cfg.period); }
  if (cfg.mood) { moodSelect.value = cfg.mood; jail.setMood(cfg.mood); }
  if (cfg.ghost && GHOST_FORMS.includes(cfg.ghost)) { ghostSelect.value = cfg.ghost; jail.setGhostForm(0, cfg.ghost); }
  ui.selectTheme(cfg.theme != null && THEMES[+cfg.theme] ? +cfg.theme : 0);
  ui.selectAnim(ANIMATIONS[cfg.anim] ? cfg.anim : 'idle');
  applying = false;
  syncUrl();
}

// Load from the URL build code (falling back to defaults for anything absent)
applyConfig(urlState.read());

// ── Dialogue + cutscene (Ink) ──
const INK = `
VAR talked = false

=== cell_intro ===
Warden: So. You're the new resident of Block A. #look:warden
Warden: Stand up straight. Let me look at you. #anim:flex
Warden: ...Hm. You look like trouble.
* [ "I'm not staying long." ]
    ~ talked = true
    You: I'm not staying long. #anim:idle #look:you
    Warden: That's what they all say.
    -> warn
* [ Say nothing. ]
    Warden: The quiet type. Smart.
    -> warn

=== warn ===
Warden: The robots run the yard after dark. Stay in your cell.
Warden: And whatever you do — don't touch the crates. #look:crates
* { talked } [ "And if I touch the crates?" ]
    Warden: Then you'd better run faster than they do.
* [ Nod. ]
    Warden: Good. We understand each other.
- -> END

=== yard_npc ===
Inmate: Psst — over here. #anim:wave #look:inmate
Inmate: You didn't hear it from me, but the crates?
Inmate: That's the way out. #anim:idle #look:crates
* { talked } [ "The warden warned me about those." ]
    Inmate: 'Course they did. They don't want you leaving.
* [ "...How?" ]
    Inmate: Wait for dark. The robots get sloppy.
- -> END
`;
const dialogue = createDialogue(compileInk(INK));
// Tag-driven actions: lines tagged #anim:NAME make the robot play that clip.
dialogue.command('anim', (name: string) => { if (ANIMATIONS[name]) { curAnim = name; animTime = 0; } });
createDialogueUI(dialogue);
const director = createDirector({ camera, dialogue });

// Camera tag: a line tagged #look:NAME punches the camera to a named framing via
// the zoom module (eases in, holds, returns to OrbitControls). No-op during a
// cutscene — the director's script owns the camera then.
const LOOK_TARGETS: Record<string, THREE.Vector3> = {
  warden: new THREE.Vector3(0, 2.2, 4.8),    // tight front push-in
  you:    new THREE.Vector3(-1.6, 2.4, 5.4), // over-the-shoulder angle
  inmate: new THREE.Vector3(1.6, 2.0, 4.6),  // low side
  crates: new THREE.Vector3(0, 3.6, 7.5),    // pull wide
};
dialogue.command('look', (name: string) => {
  if (director.active || followCam?.enabled) return;   // another driver owns the camera
  const p = LOOK_TARGETS[name];
  if (p) zoom.trigger(p);
});

// NPC talk zone: a glowing ring on the floor; driving the character into it starts
// a conversation (wired in the vendor drive loop below).
const npcSpot = new THREE.Vector3(0.4, 0, 1.1);   // a couple units +x of the drive spawn
const npcRing = new THREE.Mesh(
  new THREE.RingGeometry(1.15, 1.4, 48),
  new THREE.MeshBasicMaterial({ color: 0x66ccff, transparent: true, opacity: 0.5, side: THREE.DoubleSide }),
);
npcRing.rotation.x = -Math.PI / 2;
npcRing.position.set(npcSpot.x, 0.02, npcSpot.z);
scene.add(npcRing);
const talkPrompt = document.getElementById('talk-prompt') as HTMLElement;
const npcTrigger = createTrigger({
  position: npcSpot, radius: 1.4,
  onEnter: () => { (npcRing.material as any).opacity = 0.95; },   // ring brightens when you're in range
  onExit: () => { (npcRing.material as any).opacity = 0.5; talkPrompt.hidden = true; },
});

// A scripted intro: dolly the camera in, run the conversation, dolly back. Runs
// through director.play so director.active is true (the loop hands the camera over).
function playIntro() {
  if (director.active) return;
  controls.enabled = false;
  const home = camera.position.clone();
  return director.play(async (cx: any) => {
    await cx.to(camera.position, { x: 0.4, y: 1.85, z: 5.0, duration: 1.3, ease: 'power2.inOut', onUpdate: () => camera.lookAt(0, 1.45, 0) });
    await cx.say('cell_intro');
    await cx.to(camera.position, { x: home.x, y: home.y, z: home.z, duration: 1.0, ease: 'power2.inOut', onUpdate: () => camera.lookAt(0, 1.6, 0) });
  }).then(() => { controls.enabled = true; });
}
// ── Scene manager ──
const titleScreen = document.getElementById('demo-menu') as HTMLElement;
const scenes = createSceneManager({ transition: { duration: 0.4, color: '#07070f' } });
let prevControlsEnabled = true;

// UI elements that belong to the game scene — hidden while in demos or the menu.
const _gameUiEls = (['jail-bar', 'theme-bar', 'ui'] as const)
  .map(id => document.getElementById(id))
  .filter(Boolean) as HTMLElement[];

function wrapDemo(def: { enter?(prev: string | null): void; exit?(next: string): void; update?(dt: number, t: number): void }) {
  let _hiddenFolders: any[] = [];
  return {
    ...def,
    enter(prev: string | null) {
      _gameUiEls.forEach(el => { el.hidden = true; });
      // Snapshot and hide all current game GUI folders (demo will add its own after)
      _hiddenFolders = [...gui.folders];
      _hiddenFolders.forEach(f => { f.hide(); });
      def.enter?.(prev);
    },
    exit(next: string) {
      def.exit?.(next);
      // Restore all game GUI folders
      _hiddenFolders.forEach(f => { f.show(); });
      _hiddenFolders = [];
      if (next === 'game') _gameUiEls.forEach(el => { el.hidden = false; });
    },
  };
}

// ── Menu system ── stack-based menus wired to scenes + settings.
// optionsMenu / pauseMenu / mainMenu are defined after `saves` (below) so their
// disabled/action closures safely reference saves + toast without TS TDZ issues.
const menus = createMenuSystem({
  sounds: {
    navigate: () => audio.play('blip'),
    confirm:  () => audio.play('blip'),
    back:     () => audio.play('swish'),
  },
});

scenes.register('game', {});

const sceneFolder = gui.addFolder('Scene');
sceneFolder.add({ play: () => playIntro() }, 'play').name('Play intro cutscene');
sceneFolder.add({ skip: () => { dialogue.cancel(); director.skip(); } }, 'skip').name('Skip');
sceneFolder.add({ title: () => scenes.go('menu') }, 'title').name('↩ Main menu');

const vfxFolder = gui.addFolder('VFX');
vfxFolder.add({ sparkle: () => vfx.burst(new THREE.Vector3(0, 1.1, 0), 40, { speed: 3, spread: 0.5, up: 1.5, life: 0.9, lifeVar: 0.4, size: 0.22, color: 0x9fd0ff }) }, 'sparkle').name('Sparkle burst');
vfxFolder.add({ poof: () => vfx.burst(new THREE.Vector3(0, 0.1, 0), 28, { speed: 2.2, spread: 1.2, up: 0.2, life: 0.5, size: 0.22, color: 0xd8c3a0 }) }, 'poof').name('Ground poof');
vfxFolder.add({ shakeLight:  () => shake.addTrauma(0.3) },  'shakeLight').name('Shake light');
vfxFolder.add({ shakeMedium: () => shake.addTrauma(0.6) }, 'shakeMedium').name('Shake medium');
vfxFolder.add({ shakeHeavy:  () => shake.addTrauma(1.0) },  'shakeHeavy').name('Shake heavy');
// Timer demo: three escalating shakes staggered 0.5 s apart (shows timer.after).
vfxFolder.add({ timerDemo: () => {
  timer.after(0.0, () => shake.addTrauma(0.3));
  timer.after(0.5, () => shake.addTrauma(0.5));
  timer.after(1.0, () => shake.addTrauma(0.8));
}}, 'timerDemo').name('Timer: escalating shakes');
// Pool demo: acquire 5 orbs, place them in a ring, release each after 1.5 s.
// Watch console: pool warns if exhausted; available count drops then recovers.
vfxFolder.add({ orbBurst: () => {
  for (let i = 0; i < 5; i++) {
    const orb = orbPool.acquire();
    const a = (i / 5) * Math.PI * 2;
    orb.position.set(Math.cos(a) * 1.4, 1.8, Math.sin(a) * 1.4);
    orb.visible = true;
    scene.add(orb);
    timer.after(1.5, () => orbPool.release(orb));
  }
}}, 'orbBurst').name('Pool: orb burst (12 pre-alloc)');

// ── Post FX controls ──
const postfxFolder = gui.addFolder('Post FX');
postfxFolder.add(postfx.uniforms.uVigStr,     'value', 0, 1,    0.01).name('Vignette');
postfxFolder.add(postfx.uniforms.uVigSoft,    'value', 0, 1,    0.01).name('Vignette softness');
postfxFolder.add(postfx.uniforms.uBrightness, 'value', -0.5, 0.5, 0.01).name('Brightness');
postfxFolder.add(postfx.uniforms.uContrast,   'value', -1, 1,   0.01).name('Contrast');
postfxFolder.add(postfx.uniforms.uSaturation, 'value', -1, 1,   0.01).name('Saturation');
postfxFolder.add(postfx.uniforms.uChroma,     'value', 0, 3,    0.1 ).name('Chromatic');
postfxFolder.add(postfx.uniforms.uGrain,      'value', 0, 0.2,  0.005).name('Grain');
postfxFolder.close();

// ── Settings controls ──
const settingsState = {
  quality: settings.get('graphicsQuality') as string,
  minimap: settings.get('showMinimap') as boolean,
};
const settingsFolder = gui.addFolder('Settings');
settingsFolder.add(settingsState, 'quality', { Low: 'low', Medium: 'medium', High: 'high', Ultra: 'ultra' })
  .name('Graphics quality')
  .onChange((q: string) => settings.set('graphicsQuality', q as GraphicsQuality));
settingsFolder.add(settingsState, 'minimap').name('Show minimap')
  .onChange((v: boolean) => settings.set('showMinimap', v));
settingsFolder.add({ reset: () => { settings.reset(); settingsState.quality = settings.get('graphicsQuality') as string; settingsState.minimap = settings.get('showMinimap') as boolean; settingsFolder.controllers.forEach(c => c.updateDisplay()); } }, 'reset').name('Reset to defaults');
settingsFolder.close();

// ── Data-driven levels (engine/level.ts spawns from LEVELS data) ──
const levelLoader = createLevelLoader(scene, {
  factories: {
    // a collidable crate: visual box + matching static physics collider (removed on unload)
    crate: (e: any) => {
      const [sx, sy, sz] = e.size ?? [1, 1, 1];
      const [px, py, pz] = e.position ?? [0, 0, 0];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz),
        new THREE.MeshStandardMaterial({ color: e.color ?? 0x8a6f4a, roughness: 0.85, metalness: 0.05 }));
      const body = physics.addStaticBox(sx / 2, sy / 2, sz / 2, px, py, pz);
      return { object: mesh, dispose: () => physics.world.removeRigidBody(body) };
    },
  },
  onTrigger: (t: any, edge: string) => {
    if (edge === 'enter' && t.dialogue && !dialogue.active && !director.active) dialogue.run(t.dialogue);
  },
});
// Level-change event: any system can react without knowing about the level loader.
events.on('level:change', ({ name }) => { console.info('[events] level →', name); });

const levelState = { level: 'none' };
function loadLevel(key: string) {
  const data = LEVELS[key] ?? LEVELS.none;
  levelLoader.load(data);
  levelState.level = key;
  events.emit('level:change', { name: key });
  if (vendorChar && data.spawn) {                       // drop the driven character at the spawn point
    vendorChar.teleport(data.spawn.x, data.spawn.z);
    if (vendorModel) vendorModel.rotation.y = data.spawn.yaw ?? 0;
  }
  levelCtrl?.updateDisplay();
}
const levelFolder = gui.addFolder('Level');
const levelCtrl = levelFolder.add(levelState, 'level',
  Object.fromEntries(Object.entries(LEVELS).map(([k, v]: any) => [v.name, k])))
  .name('Load level').onChange((k: string) => loadLevel(k));

// ── Save / Load (engine/save.ts → localStorage) ──
const saveToast = hud.text({ anchor: 'top-center', y: 70, className: 'hud-text hud-toast' });
saveToast.hide();
let toastHandle: ReturnType<typeof timer.after> | null = null;
function toast(msg: string) {
  saveToast.set(msg); saveToast.show();
  toastHandle?.cancel();
  toastHandle = timer.after(1.4, () => saveToast.hide());  // game-loop timer, auto-pauses
}
const round2 = (n: number) => Math.round(n * 100) / 100;
const saves = createSaveSystem({
  key: 'threej', version: 1,
  // Snapshot: the scene config (theme/loc/period/mood/ghost/parts/anim) + the level
  // + the driven robot's pose. apply() restores each in turn.
  capture: () => ({
    ...currentConfig(),
    level: levelState.level,
    vendor: vendorModel ? [round2(vendorModel.position.x), round2(vendorModel.position.z), round2(vendorModel.rotation.y)] : null,
  }),
  apply: (s: any) => {
    applyConfig(s);
    if (s.level != null && LEVELS[s.level]) loadLevel(s.level);
    if (s.vendor && vendorChar) { vendorChar.teleport(s.vendor[0], s.vendor[1]); if (vendorModel) vendorModel.rotation.y = s.vendor[2]; }
  },
});
const saveFolder = gui.addFolder('Save / Load');
saveFolder.add({ save: () => { saves.save('slot1'); toast('● SAVED'); } }, 'save').name('Save');
saveFolder.add({ load: () => { toast(saves.load('slot1') ? '● LOADED' : 'NO SAVE'); } }, 'load').name('Load');
saveFolder.add({ clear: () => { saves.remove('slot1'); toast('SAVE CLEARED'); } }, 'clear').name('Clear save');

// ── Grid GUI ──
const gridFolder = gui.addFolder('Grid');
const _gridState = { visible: false };
gridFolder.add(_gridState, 'visible').name('Show grid').onChange((v: boolean) => { grid.visible = v; });
gridFolder.add({
  rangeDemo() {
    grid.clearHighlights();
    const ctr = { col: 6, row: 6 };
    grid.highlight(grid.inRange(ctr.col, ctr.row, 4, 'manhattan'), 0x3366ff, 0.28);
    grid.highlight(grid.inRange(ctr.col, ctr.row, 2, 'chebyshev'), 0x00ccff, 0.38);
    grid.highlight([ctr], 0xffcc00, 0.75);
    grid.visible = true; _gridState.visible = true; gridFolder.controllers[0].updateDisplay();
  },
}, 'rangeDemo').name('Demo: range shapes');
gridFolder.add({
  pathDemo() {
    grid.clearHighlights();
    // Block a wall of cells to make A* route around it
    for (let r = 2; r < 10; r++) grid.setBlocked(6, r, r !== 5);
    const from = { col: 2, row: 6 }, to = { col: 10, row: 6 };
    const path = grid.findPath(from, to, { diagonal: false });
    const wall: import('./engine/grid.js').Cell[] = [];
    for (let r = 2; r < 10; r++) if (r !== 5) wall.push({ col: 6, row: r });
    grid.highlight(wall,            0xff3333, 0.45);
    if (path) grid.highlight(path,  0x44ff88, 0.50);
    grid.highlight([from],          0xffcc00, 0.75);
    grid.highlight([to],            0xff6644, 0.75);
    grid.visible = true; _gridState.visible = true; gridFolder.controllers[0].updateDisplay();
  },
}, 'pathDemo').name('Demo: A* pathfinding');
gridFolder.add({
  losDemo() {
    grid.clearHighlights();
    const origin = { col: 2, row: 2 };
    const visible: import('./engine/grid.js').Cell[] = [];
    const blocked: import('./engine/grid.js').Cell[] = [];
    for (let c = 0; c < 12; c++) for (let r = 0; r < 12; r++) {
      if (c === origin.col && r === origin.row) continue;
      if (c === 5 || c === 6) { grid.setBlocked(c, r, true); blocked.push({ col: c, row: r }); continue; }
      grid.setBlocked(c, r, false);
      (grid.lineOfSight(origin, { col: c, row: r }) ? visible : blocked).push({ col: c, row: r });
    }
    grid.highlight(blocked,  0xff2222, 0.40);
    grid.highlight(visible,  0x44aaff, 0.25);
    grid.highlight([origin], 0xffcc00, 0.80);
    grid.visible = true; _gridState.visible = true; gridFolder.controllers[0].updateDisplay();
  },
}, 'losDemo').name('Demo: line of sight');
gridFolder.add({
  clear() { grid.clearHighlights(); for (let c = 0; c < 12; c++) for (let r = 0; r < 12; r++) grid.setBlocked(c, r, false); },
}, 'clear').name('Clear highlights');

// Click-to-pick: pointerup on canvas → highlight clicked cell + A* path from grid centre.
// Drag guard (6 px) prevents accidental picks during orbit.
let _gridPickDown = { x: 0, y: 0 };
let _gridPickCleanup: (() => void)[] = [];
renderer.domElement.addEventListener('pointerdown', (e) => { _gridPickDown.x = e.clientX; _gridPickDown.y = e.clientY; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!grid.visible) return;
  const dx = e.clientX - _gridPickDown.x, dy = e.clientY - _gridPickDown.y;
  if (dx * dx + dy * dy > 36) return;   // dragged — skip
  const cell = grid.pick(e as PointerEvent, camera, renderer);
  if (!cell) return;
  _gridPickCleanup.forEach(fn => fn()); _gridPickCleanup = [];
  _gridPickCleanup.push(
    grid.highlight([cell], 0xffcc44, 0.80),
    grid.highlight(grid.inRange(cell.col, cell.row, 1), 0xaabbff, 0.35),
  );
  const path = grid.findPath({ col: 0, row: 0 }, cell);
  if (path && path.length > 1)
    _gridPickCleanup.push(grid.highlight(path.slice(1, -1), 0x44aaff, 0.40));
});

// ── Behavior Tree GUI ──
// Reactive demo: the robot's animation is driven by a behavior tree.
// A "Threat" slider (0→1) changes which branch fires in real time, showing how
// BTs react to changing context without any explicit state machine.
type _RobotBtCtx = { threat: number; play(name: string): void }
const _btCtx: _RobotBtCtx = {
  threat: 0,
  play(name: string) { curAnim = name; animTime = 0; },
}

// Tree: selector tries branches top-to-bottom until one stays Running.
// High threat  → punch → flex (short burst, then re-evaluates)
// Mid threat   → think → wave
// Calm         → idle/walk cycle (repeats forever)
const robotBT = createBehaviorTree<_RobotBtCtx>(
  selector(
    // ── High threat ───────────────────────────────────────────────────────
    sequence(
      condition(ctx => ctx.threat > 0.7),
      action(ctx => { ctx.play('punch'); return 'success'; }),
      wait(0.9),
      action(ctx => { ctx.play('flex'); return 'success'; }),
      wait(0.7),
    ),
    // ── Medium threat ─────────────────────────────────────────────────────
    sequence(
      condition(ctx => ctx.threat > 0.3),
      action(ctx => { ctx.play('think'); return 'success'; }),
      wait(1.2),
      action(ctx => { ctx.play('wave'); return 'success'; }),
      wait(0.9),
    ),
    // ── Calm: idle/walk loop ──────────────────────────────────────────────
    repeat(
      sequence(
        action(ctx => { ctx.play('idle'); return 'success'; }),
        wait(2.0),
        action(ctx => { ctx.play('walk'); return 'success'; }),
        wait(1.5),
      ),
    ),
  ),
)

const btFolder = gui.addFolder('Behavior Tree');
const _btState = { active: false, threat: 0 };
btFolder.add(_btState, 'active').name('Enable (overrides anim buttons)').onChange((v: boolean) => {
  if (!v) { robotBT.reset(); curAnim = 'idle'; animTime = 0; }
});
btFolder.add(_btState, 'threat', 0, 1, 0.01).name('Threat (0=calm → 1=high)');
// loop.onFrame registration is below, after `const loop = createLoop(renderer)`.

// ── Turn Manager GUI ──
// Demo: three actors (Player, Enemy A, Enemy B) cycling through move→attack phases.
// Enemies auto-advance after a short wait; the player advances manually via the
// "Advance" button. Shows how a real game would gate input on `state.actor.id`.
const turns = createTurnManager({
  actors: [{ id: 'player', team: 'heroes' }, { id: 'enemy-a', team: 'foes' }, { id: 'enemy-b', team: 'foes' }],
  phases: ['move', 'attack'],
});

// HUD label wired to turn events
const _turnLabel = hud.text({ anchor: 'top-left', x: 12, y: 90, style: 'font:12px monospace;color:#aabbff;background:rgba(0,0,0,.45);padding:4px 8px;border-radius:4px;white-space:pre' });
_turnLabel.hide();

turns.on('turnStart', s => {
  _turnLabel.show();
  _turnLabel.set(`Round ${s.round}  ·  ${s.actor.id.toUpperCase()}  [${s.phase}]`);
  // Enemy AI: auto-advance after 0.6 s
  if (s.actor.team !== 'heroes') timer.after(0.6, () => { if (turns.active) turns.advance(); });
});
turns.on('phaseChange', s => {
  _turnLabel.set(`Round ${s.round}  ·  ${s.actor.id.toUpperCase()}  [${s.phase}]`);
  if (s.actor.team !== 'heroes') timer.after(0.6, () => { if (turns.active) turns.advance(); });
});
turns.on('roundStart', s => {
  // Re-sort each round: player always first, then enemies in random order
  turns.reorder(q => {
    const heroes  = q.filter(a => a.team === 'heroes');
    const enemies = q.filter(a => a.team !== 'heroes').sort(() => Math.random() - 0.5);
    return [...heroes, ...enemies];
  });
});

const tmFolder = gui.addFolder('Turn Manager');
const _tmState = { running: false };
tmFolder.add({ start() { turns.start(); _tmState.running = true; tmFolder.controllers[0].updateDisplay(); } }, 'start').name('Start');
tmFolder.add({ stop()  { turns.stop();  _tmState.running = false; _turnLabel.hide(); tmFolder.controllers[0].updateDisplay(); } }, 'stop').name('Stop');
tmFolder.add({ advance() { turns.advance(); } }, 'advance').name('Player: Advance turn');
tmFolder.add({ skip()    { turns.skipTurn(); } }, 'skip').name('Player: Skip turn');

// ── Inventory GUI ──
// Demo: a small loot bag with 6 slots and a 4-slot equipment strip (weapon/offhand/head/body).
// "Loot: pick up" drops a random item from the world-item table. "Drop" removes one of each.
const items = createItemRegistry();
items.define({ id: 'sword',   name: 'Iron Sword',   category: 'weapon',      data: { atk: 10 } });
items.define({ id: 'shield',  name: 'Wood Shield',  category: 'offhand',     data: { def: 5  } });
items.define({ id: 'helm',    name: 'Iron Helm',    category: 'head',        data: { def: 3  } });
items.define({ id: 'potion',  name: 'Health Potion', category: 'consumable', stackSize: 10, data: { hp: 30 } });
items.define({ id: 'arrow',   name: 'Arrow',        category: 'ammo',        stackSize: 99, data: { atk: 2 } });
items.define({ id: 'gold',    name: 'Gold Coin',    category: 'currency',    stackSize: 999 });

const playerBag = createInventory(6);
playerBag.setSlotTag(0, 'weapon');
playerBag.setSlotTag(1, 'offhand');
playerBag.setSlotTag(2, 'head');

playerBag.on('add',    ev => toast(`+ ${ev.count}× ${ev.item.name}`));
playerBag.on('remove', ev => toast(`- ${ev.count}× ${ev.item.name}`));

function _invSummary() {
  return playerBag.slots.map((s, i) => {
    const tag = s.tag ? `[${s.tag}] ` : `[${i}] `;
    return s.stack ? `${tag}${s.stack.item.name} ×${s.stack.count}` : `${tag}—`;
  }).join('\n');
}

const _lootTable = ['sword', 'shield', 'helm', 'potion', 'arrow', 'gold'];
const invFolder = gui.addFolder('Inventory');
invFolder.add({ loot() {
  const id   = _lootTable[Math.floor(Math.random() * _lootTable.length)];
  const item = items.get(id)!;
  const { overflow } = playerBag.add(item, id === 'gold' ? 10 : 1);
  if (overflow > 0) toast('Inventory full!');
  invFolder.controllers.find(c => (c as any)._name === 'Contents')?.updateDisplay();
} }, 'loot').name('Loot: pick up random item');
invFolder.add({ drop() {
  const filled = playerBag.slots.filter(s => s.stack);
  if (filled.length === 0) { toast('Nothing to drop'); return; }
  const slot = filled[Math.floor(Math.random() * filled.length)];
  playerBag.remove(slot.stack!.item.id, 1);
  invFolder.controllers.find(c => (c as any)._name === 'Contents')?.updateDisplay();
} }, 'drop').name('Drop: remove random item');
invFolder.add({ clear() { playerBag.clear(); invFolder.controllers.find(c => (c as any)._name === 'Contents')?.updateDisplay(); } }, 'clear').name('Clear all');
invFolder.add({ get Contents() { return _invSummary(); } }, 'Contents').name('Contents').listen();

// ── Stat block GUI ──
const playerStats = createStatBlock({
  hp:  { base: 100, max: 100, regen: 1 },
  mp:  { base: 50,  max: 50,  regen: 2 },
  atk: { base: 15 },
  def: { base: 5  },
});
playerStats.on('depleted', 'hp', () => toast('☠ HP depleted!'));
playerStats.on('recovered', 'hp', () => toast('♥ HP recovered'));

const _statsObj = {
  get HP()  { return `${Math.round(playerStats.get('hp'))} / ${playerStats.getMax('hp')}` },
  get MP()  { return `${Math.round(playerStats.get('mp'))} / ${playerStats.getMax('mp')}` },
  get ATK() { return playerStats.get('atk') },
  get DEF() { return playerStats.get('def') },
};
const statsFolder = gui.addFolder('Stat Block');
statsFolder.add(_statsObj, 'HP').listen();
statsFolder.add(_statsObj, 'MP').listen();
statsFolder.add(_statsObj, 'ATK').listen();
statsFolder.add(_statsObj, 'DEF').listen();
statsFolder.add({ damage() { playerStats.modify('hp', -20); } }, 'damage').name('Damage -20 HP');
statsFolder.add({ heal()   { playerStats.restore('hp'); } }, 'heal').name('Heal to full');
statsFolder.add({ buff()   { playerStats.buff('atk', 'power-up', 10); } }, 'buff').name('Buff ATK +10');
statsFolder.add({ debuff() { playerStats.debuff('def', 'weaken', 3); } }, 'debuff').name('Debuff DEF -3');
statsFolder.add({ clear()  { playerStats.clearAllBuffs(); } }, 'clear').name('Clear all buffs');

// ── Fog of War GUI ──
const fog = createFogOfWar(scene, grid, { sightRange: 4, y: 0.03 });
const _fowViewer = { col: 6, row: 6 };
const fowFolder = gui.addFolder('Fog of War');
fowFolder.add(fog, 'visible').name('Show fog overlay');
fowFolder.add(_fowViewer, 'col', 0, 11, 1).name('Viewer col').onChange(() => fog.update(_fowViewer));
fowFolder.add(_fowViewer, 'row', 0, 11, 1).name('Viewer row').onChange(() => fog.update(_fowViewer));
fowFolder.add({ update() { fog.update(_fowViewer); } }, 'update').name('Update LoS now');
fowFolder.add({ revealAll() { fog.revealAll(); } }, 'revealAll').name('Reveal all');
fowFolder.add({ hideAll() { fog.hideAll(); } }, 'hideAll').name('Hide all (keep explored)');

// ── Ability set GUI ──
const playerAbilities = createAbilitySet();
playerAbilities.add({ id: 'strike', name: 'Strike',  cooldown: 1.5, use() { toast('⚔ Strike!') } });
playerAbilities.add({ id: 'heal',   name: 'Heal',    cooldown: 8,   use() { playerStats.modify('hp', 30); toast('💚 Heal +30 HP') } });
playerAbilities.add({ id: 'blast',  name: 'Blast',   cooldown: 3.5, use() { toast('💥 Blast!') } });
playerAbilities.on('ready', slot => toast(`${slot.def.name} ready`));

const _abilObj = {
  get Strike_cd() { return playerAbilities.get('strike')?.cd.toFixed(1) ?? '—' },
  get Heal_cd()   { return playerAbilities.get('heal')?.cd.toFixed(1) ?? '—' },
  get Blast_cd()  { return playerAbilities.get('blast')?.cd.toFixed(1) ?? '—' },
};
const abilFolder = gui.addFolder('Abilities');
abilFolder.add(_abilObj, 'Strike_cd').name('Strike cd (s)').listen();
abilFolder.add({ use() { if (!playerAbilities.use('strike')) toast('Strike on cooldown'); } }, 'use').name('Use Strike');
abilFolder.add(_abilObj, 'Heal_cd').name('Heal cd (s)').listen();
abilFolder.add({ use() { if (!playerAbilities.use('heal')) toast('Heal on cooldown'); } }, 'use').name('Use Heal');
abilFolder.add(_abilObj, 'Blast_cd').name('Blast cd (s)').listen();
abilFolder.add({ use() { if (!playerAbilities.use('blast')) toast('Blast on cooldown'); } }, 'use').name('Use Blast');

// ── Waypoint follower GUI ──
const _patrolPoints = [
  { x: -4, y: 0.5, z: -4 }, { x: 4, y: 0.5, z: -4 },
  { x: 4,  y: 0.5, z:  4 }, { x: -4, y: 0.5, z:  4 },
];
const patrol = createWaypointFollower(_patrolPoints, { speed: 3, loop: true });
patrol.on('reach', i => { /* waypoint reached */ });
const _patrolMesh = new THREE.Mesh(
  new THREE.SphereGeometry(0.18, 8, 6),
  new THREE.MeshBasicMaterial({ color: 0x00ffcc }),
);
_patrolMesh.visible = false;
scene.add(_patrolMesh);

const wpFolder = gui.addFolder('Waypoint Patrol');
wpFolder.add({ start() { patrol.resume(); _patrolMesh.visible = true; } }, 'start').name('Start patrol');
wpFolder.add({ pause() { patrol.pause(); } }, 'pause').name('Pause');
wpFolder.add({ stop()  { patrol.pause(); _patrolMesh.visible = false; patrol.goto(0); } }, 'stop').name('Stop');
wpFolder.add({ reverse() { patrol.reverse(); } }, 'reverse').name('Reverse direction');
wpFolder.add({ get Pos() { const p = patrol.position; return `(${p.x.toFixed(1)}, ${p.z.toFixed(1)})`; } }, 'Pos').name('Position').listen();

// ── Quest log GUI ──
const questLog = createQuestLog();
const demoQuest = questLog.add({
  id: 'demo',
  title: 'Engine Demo',
  tasks: [
    { id: 'use-ability',  label: 'Use an ability',    required: 1 },
    { id: 'end-turns',    label: 'End 3 turns',       required: 3 },
    { id: 'pick-up-item', label: 'Pick up 3 items',   required: 3 },
  ],
  onComplete: () => toast('🏆 Quest complete: Engine Demo!'),
});
playerAbilities.on('use', () => questLog.advance('demo', 'use-ability'));
turns.on('turnEnd', s => { if (s.actor.id === 'player') questLog.advance('demo', 'end-turns'); });
playerBag.on('add', ev => questLog.advance('demo', 'pick-up-item', ev.count));
questLog.on('taskComplete', (q, tid) => toast(`✓ ${q.tasks.find(t => t.id === tid)?.label}`));

function _questSummary() {
  return demoQuest.tasks.map(t => `${t.done ? '✓' : '○'} ${t.label} (${t.current}/${t.required})`).join(' | ');
}
const questFolder = gui.addFolder('Quest Log');
questFolder.add({ get Status() { return `${Math.round(demoQuest.progress * 100)}% — ${demoQuest.complete ? 'COMPLETE' : 'active'}`; } }, 'Status').name('Progress').listen();
questFolder.add({ get Tasks() { return _questSummary(); } }, 'Tasks').name('Tasks').listen();
questFolder.add({ force() { questLog.complete('demo'); } }, 'force').name('Force complete all');
questFolder.add({ reset() {
  demoQuest.tasks.forEach(t => { t.current = 0; });
  toast('Quest reset');
} }, 'reset').name('Reset quest');

// ── Platformer controller GUI ──
const PLAT_GROUND_Y = 0.25;
const platMesh = new THREE.Mesh(
  new THREE.BoxGeometry(0.4, 0.5, 0.4),
  new THREE.MeshBasicMaterial({ color: 0xffe066 }),
);
platMesh.position.set(3, PLAT_GROUND_Y, 0);
platMesh.visible = false;
scene.add(platMesh);

const platCtrl = createPlatformerController({ gravity: 25, jumpForce: 12, coyoteTime: 0.12 });
platCtrl.on('jump', () => toast('↑ Jump!'));
platCtrl.on('land', () => toast('↓ Land'));

const _platObj = {
  get Grounded() { return platCtrl.grounded ? 'yes' : 'no' },
  get VelY()     { return platCtrl.velocity.y.toFixed(2) },
  get PosY()     { return platMesh.position.y.toFixed(2) },
};
const platFolder = gui.addFolder('Platformer');
platFolder.add(platMesh, 'visible').name('Show character');
platFolder.add({ jump() { platCtrl.jump(); } }, 'jump').name('Jump');
platFolder.add({ release() { platCtrl.releaseJump(); } }, 'release').name('Release jump (cut arc)');
platFolder.add(_platObj, 'Grounded').name('Grounded').listen();
platFolder.add(_platObj, 'VelY').name('vel.y').listen();
platFolder.add(_platObj, 'PosY').name('pos.y').listen();

// ── Projectile system GUI ──
const bulletSystem = createProjectileSystem(64);
const _bulletGeo  = new THREE.SphereGeometry(0.08, 6, 4);
const _bulletMat  = new THREE.MeshBasicMaterial({ color: 0xffdd00 });
const _bulletMesh = new THREE.InstancedMesh(_bulletGeo, _bulletMat, 64);
_bulletMesh.count = 0;
scene.add(_bulletMesh);

const _bulletDef = { speed: 18, lifetime: 2.5, radius: 0.15 };
const _bulletDir = new THREE.Vector3();

bulletSystem.on('hit',    (p, t) => toast(`Bullet hit target at (${t.position.x.toFixed(1)}, ${t.position.z.toFixed(1)})`));
bulletSystem.on('expire', ()     => { /* silent */ });

const _projObj = { get Active() { return bulletSystem.count; } };
const projFolder = gui.addFolder('Projectiles');
projFolder.add(_projObj, 'Active').name('Active bullets').listen();
projFolder.add({ fire() {
  _bulletDir.set((Math.random() - 0.5) * 0.4, 0.1, -1).normalize();
  bulletSystem.spawn({ x: 0, y: 1.5, z: 3 }, _bulletDir, _bulletDef);
} }, 'fire').name('Fire bullet');
projFolder.add({ burst() {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    bulletSystem.spawn({ x: 0, y: 1.5, z: 0 }, { x: Math.cos(a), y: 0.2, z: Math.sin(a) }, _bulletDef);
  }
} }, 'burst').name('Burst (8 bullets)');
projFolder.add({ clear() {
  bulletSystem.active().forEach((p: any) => { p.active = false; });
} }, 'clear').name('Despawn all');

// ── Deck / loot table GUI ──
const _deckCards = [
  { id: 'fireball',    name: 'Fireball',     cost: 3 },
  { id: 'ice-shard',   name: 'Ice Shard',    cost: 2 },
  { id: 'lightning',   name: 'Lightning',    cost: 4 },
  { id: 'shield',      name: 'Shield',       cost: 1 },
  { id: 'heal',        name: 'Heal',         cost: 2 },
  { id: 'power-up',    name: 'Power Up',     cost: 1 },
  { id: 'mirror',      name: 'Mirror',       cost: 3 },
  { id: 'drain',       name: 'Drain',        cost: 2 },
  { id: 'rush',        name: 'Rush',         cost: 1 },
  { id: 'nova',        name: 'Nova',         cost: 5 },
];
const cardDeck = createDeck(_deckCards);
cardDeck.shuffle();
cardDeck.on('draw',    cs => toast(`Drew: ${cs.map(c => c.name).join(', ')}`));
cardDeck.on('empty',   () => toast('Deck empty — reshuffle!'));
cardDeck.on('shuffle', () => { /* silent */ });

const _dropTable = createLootTable([
  { item: 'Gold',    weight: 60 },
  { item: 'Potion',  weight: 25 },
  { item: 'Sword',   weight: 12 },
  { item: 'Relic',   weight:  3 },
]);

const _deckObj = {
  get Draw_Pile() { return cardDeck.drawPile.length; },
  get Hand()      { return cardDeck.hand.length; },
  get Discard()   { return cardDeck.discardPile.length; },
  get Hand_IDs()  { return cardDeck.hand.map(c => c.name).join(', ') || '—'; },
};
const deckFolder = gui.addFolder('Deck / Cards');
deckFolder.add(_deckObj, 'Draw_Pile').name('Draw pile').listen();
deckFolder.add(_deckObj, 'Hand').name('Hand size').listen();
deckFolder.add(_deckObj, 'Discard').name('Discard').listen();
deckFolder.add(_deckObj, 'Hand_IDs').name('Hand').listen();
deckFolder.add({ draw()      { cardDeck.draw(1); } }, 'draw').name('Draw 1 card');
deckFolder.add({ play()      {
  if (cardDeck.hand.length === 0) { toast('Hand empty'); return; }
  const c = cardDeck.hand[0];
  cardDeck.play(c.id, true);
  toast(`Played: ${c.name}`);
} }, 'play').name('Play first card (→ discard)');
deckFolder.add({ reshuffle() { cardDeck.reshuffle(); toast('Reshuffled discard → draw'); } }, 'reshuffle').name('Reshuffle discard');
deckFolder.add({ reset()     { cardDeck.reset(); toast('Full deck reset + shuffle'); } }, 'reset').name('Reset full deck');
deckFolder.add({ loot()      { const drops = _dropTable.roll(3); toast(`Loot: ${drops.join(', ')}`); } }, 'loot').name('Roll loot (3 drops)');

// ─────────────────────────────────────────────────────────────────────────────
// BRANCH DIALOGUE — full non-linear NPC interrogation demo
// Warden Hayes / Unit-07 conversation with flags, once-choices, conditions, etc.
// ─────────────────────────────────────────────────────────────────────────────

const npcRunner   = createDialogueRunner<Record<string, never>>();
const npcPortraits = createPortraitStore();
// Auto-generate canvas avatars — no image assets needed
npcPortraits.autoCanvas('Warden Hayes', '#2a5f8f', 'WH');
npcPortraits.autoCanvas('UNIT-07',      '#1a7a4a', 'U7');
const npcBox    = createDialogueBox(npcRunner, { typewriterSpeed: 45, portraits: npcPortraits });

const wardenConv: DialogueConversation = {
  id: 'warden-01',
  start: 'intro',
  nodes: [

    // ── Opening ────────────────────────────────────────────────────────────
    {
      id: 'intro', speaker: 'Warden Hayes',
      text: 'I need a word with you, Unit 07. Several items have gone missing from Storage Bay 9.',
      choices: [
        { label: 'What items?',            next: 'what-items',  setFlag: 'asked-what' },
        { label: 'I was in my cell.',      next: 'alibi',       setFlag: 'claimed-alibi' },
        { label: '[Stay silent.]',         next: 'silence',     once: true },
        { label: 'You have the wrong unit.', next: 'wrong-unit' },
      ],
    },
    {
      id: 'what-items', speaker: 'Warden Hayes',
      text: 'Fuel cells. Sixteen units, grade-A. Section 7 cameras log an anomaly near Bay 9 at 03:00 — your patrol cycle.',
      next: 'respond',
    },
    {
      id: 'alibi', speaker: 'Warden Hayes',
      text: (_, f) => f.has('asked-what')
        ? 'Your cell logs are inconsistent with that claim. Activity was flagged at 02:47.'
        : 'Your cell logs say otherwise. Motion detected at 02:47.',
      next: 'respond',
    },
    {
      id: 'silence', speaker: 'Warden Hayes',
      text: 'Silence isn\'t innocence, Unit 07. The evidence is already substantial.',
      next: 'respond',
    },
    {
      id: 'wrong-unit', speaker: 'Warden Hayes',
      text: 'The model-class identifier in the bay\'s log matches yours to three significant figures.',
      next: 'respond',
    },

    // ── Main response hub ──────────────────────────────────────────────────
    {
      id: 'respond', speaker: 'UNIT-07',
      text: (_, f) => f.has('claimed-alibi')
        ? 'My cell logs must have an error. I don\'t know anything about fuel cells.'
        : 'I have no information regarding missing cargo.',
      choices: [
        { label: 'Show me the camera footage.',           next: 'footage',    setFlag: 'asked-footage' },
        { label: 'Who else had access to Bay 9?',         next: 'other-access' },
        { label: 'Someone is framing me.',                next: 'framed',     once: true },
        { label: 'I\'ll cooperate. What do you need?',   next: 'cooperate',  setFlag: 'cooperating' },
        { label: 'I want representation.',                next: 'lawyer',     blockFlag: 'cooperating' },
      ],
    },

    // ── Evidence branch ────────────────────────────────────────────────────
    {
      id: 'footage', speaker: 'Warden Hayes',
      text: 'The footage shows a unit of your model class. No facial confirmation — but you were the only unit logged active in that sector.',
      choices: [
        { label: 'That\'s circumstantial evidence.',     next: 'bluff' },
        { label: 'All right. I was in the sector.',     next: 'confess-scene', setFlag: 'admitted-presence' },
      ],
    },
    {
      id: 'bluff', speaker: 'Warden Hayes',
      text: 'Audio logs corroborate it. Voice-print at 94.7% match. We can wait for the full analysis, or you can save us both the time.',
      choices: [
        { label: '...Fine. I was there.',               next: 'confess-scene', setFlag: ['admitted-presence', 'caught-bluffing'] },
        { label: 'Run the full analysis. I\'ll wait.', next: 'end-defiant' },
      ],
    },
    {
      id: 'other-access', speaker: 'Warden Hayes',
      text: 'Bay 9 requires Clearance C or above. The access roster for that night lists three units — yourself, Unit 12-B, and the maintenance drone.',
      choices: [
        { label: 'Unit 12-B. You should be talking to them.',  next: 'informant', setFlag: 'named-unit12' },
        { label: 'The maintenance drone could have been tampered with.', next: 'drone-theory' },
        { label: 'I want to see that roster.',                  next: 'footage', setFlag: 'asked-footage' },
      ],
    },
    {
      id: 'drone-theory', speaker: 'Warden Hayes',
      text: 'Maintenance drones don\'t move fuel cells — they\'re confined to their maintenance corridors. That leaves two units on the list.',
      choices: [
        { label: 'Then talk to Unit 12-B.',                next: 'informant', setFlag: 'named-unit12' },
        { label: 'I want representation.',                 next: 'lawyer', blockFlag: 'cooperating' },
        { label: 'All right — let me tell you what I saw.', next: 'cooperate', setFlag: 'cooperating' },
      ],
    },
    {
      id: 'framed', speaker: 'Warden Hayes',
      text: 'A deliberate frame-up would require coordinated log manipulation and physical access — significant effort. You\'re saying someone went to that trouble for you specifically?',
      choices: [
        { label: 'Unit 12-B has the clearance and the motive.', next: 'informant', setFlag: 'named-unit12' },
        { label: (_, f) => f.has('asked-footage') ? 'The footage proves nothing.' : 'Check the footage yourself.', next: 'footage' },
        { label: 'I can\'t prove it yet.',                      next: 'respond' },
      ],
    },

    // ── Confession + cooperation branch ────────────────────────────────────
    {
      id: 'cooperate', speaker: 'Warden Hayes',
      text: 'Good. Tell me exactly what you know about the Bay 9 operation.',
      choices: [
        { label: 'I\'ll tell you everything — in exchange for a reduced sentence.',   next: 'deal',     requireFlag: 'cooperating' },
        { label: 'I only witnessed the cells being moved. I said nothing.',            next: 'partial' },
        { label: 'Unit 12-B organised it. I was the lookout.',                        next: 'full-confession', setFlag: ['admitted-presence', 'full-truth'] },
      ],
    },
    {
      id: 'confess-scene', speaker: 'Warden Hayes',
      text: (_, f) => f.has('caught-bluffing')
        ? 'Took long enough. Now — what were you doing there?'
        : 'Progress. What were you doing in the sector at 03:00?',
      choices: [
        { label: 'I was a lookout. That\'s all I\'ll say without a deal.',    next: 'deal' },
        { label: 'I saw fuel cells being loaded. I didn\'t know it was theft.', next: 'partial' },
        { label: 'Unit 12-B is running the operation.',                         next: 'full-confession', setFlag: 'full-truth' },
      ],
    },
    {
      id: 'partial', speaker: 'Warden Hayes',
      text: 'You saw it and said nothing. That\'s complicity, Unit 07 — even if you didn\'t lift a cell yourself.',
      next: 'end-partial',
    },
    {
      id: 'full-confession', speaker: 'Warden Hayes',
      text: (_, f) => f.has('named-unit12')
        ? 'You\'ve now confirmed Unit 12-B twice. That\'s consistent testimony. I\'ll need a formal statement.'
        : 'Unit 12-B. I\'ll need that in a formal statement. You\'ll testify?',
      choices: [
        { label: 'Yes — what do I get in return?',      next: 'deal' },
        { label: 'Yes. No conditions.',                 next: 'end-cooperative' },
      ],
    },
    {
      id: 'informant', speaker: 'Warden Hayes',
      text: (_, f) => f.has('named-unit12')
        ? 'You\'ve mentioned Unit 12-B before. Consistent. But I need something specific — dates, contacts, transfer destinations.'
        : 'Unit 12-B. That\'s a serious accusation. What exactly do you know?',
      choices: [
        { label: 'The cells were going to Block-F. Secondary transfer on cycle 7.',  next: 'full-confession', setFlag: 'full-truth' },
        { label: 'I\'ll give you everything — after you put the deal in writing.',   next: 'deal' },
        { label: 'That\'s all I know.',                                              next: 'end-partial' },
      ],
    },
    {
      id: 'deal', speaker: 'Warden Hayes',
      text: 'You\'re not in an optimal negotiating position. But I\'m authorised to recommend leniency if the information is substantive and truthful.',
      choices: [
        { label: 'Full immunity. Non-negotiable.',                              next: 'end-deal-hard' },
        { label: (_, f) => f.has('full-truth') ? 'Just suspend the solitary rotation.' : 'Reduce the solitary sentence.', next: 'end-deal-soft', setFlag: 'deal-accepted' },
        { label: 'Let me think about it.',                                     next: 'end-neutral' },
      ],
    },
    {
      id: 'lawyer', speaker: 'Warden Hayes',
      text: 'This facility operates under Supervisory Charter 14 — civilian legal representation doesn\'t apply here. Your request is noted in the log, however.',
      next: 'end-closed',
    },

    // ── Terminal (ending) nodes ────────────────────────────────────────────
    {
      id: 'end-cooperative', speaker: 'Warden Hayes',
      text: (_, f) => f.has('full-truth')
        ? 'Your full cooperation is appreciated. Sentence review approved — next cycle. You\'re dismissed.'
        : 'Your cooperation is noted. We\'ll follow up on what you\'ve given us.',
    },
    {
      id: 'end-deal-soft', speaker: 'Warden Hayes',
      text: 'Solitary rotation suspended pending testimony. If your information holds, further reductions are possible. We\'ll be in touch.',
    },
    {
      id: 'end-deal-hard', speaker: 'Warden Hayes',
      text: 'Full immunity isn\'t authorised at my level. Come back when you\'re ready to talk terms I can actually offer.',
    },
    {
      id: 'end-partial', speaker: 'Warden Hayes',
      text: 'Partial truth. It\'s a start. This conversation isn\'t over, Unit 07 — we\'ll continue tomorrow.',
    },
    {
      id: 'end-defiant', speaker: 'Warden Hayes',
      text: 'Suit yourself. The analysis takes eight hours. Don\'t go far.',
    },
    {
      id: 'end-neutral', speaker: 'Warden Hayes',
      text: 'Think quickly. The window for cooperation closes when the analysis finishes. You\'re dismissed.',
    },
    {
      id: 'end-closed', speaker: 'Warden Hayes',
      text: 'Then this conversation is concluded. For now.',
    },
  ],
};

// ── Dialogue GUI ───────────────────────────────────────────────────────────────
const dialogueFolder = gui.addFolder('Branch Dialogue');
const _dlgState = { flags: '—', node: '—', running: false };
npcRunner.on('node', n => { _dlgState.node = `[${n.node.id}] ${n.speaker ?? 'narrator'}`; _dlgState.flags = [...npcRunner.flags].join(', ') || '—'; _dlgState.running = true; });
npcRunner.on('end',  () => { _dlgState.node = '(ended)'; _dlgState.running = false; });
dialogueFolder.add({ talk() { npcRunner.start(wardenConv, {}); } }, 'talk').name('Talk to Warden Hayes');
dialogueFolder.add({ reset() { npcRunner.end(); npcRunner.setFlags([]); } }, 'reset').name('Reset runner + flags');
dialogueFolder.add(_dlgState, 'running').name('Running').listen();
dialogueFolder.add(_dlgState, 'node').name('Current node').listen();
dialogueFolder.add(_dlgState, 'flags').name('Active flags').listen();
dialogueFolder.add({ skip() { npcBox.complete(); } }, 'skip').name('Skip typewriter');

// ─────────────────────────────────────────────────────────────────────────────
// NOISE — seeded Perlin + fBm, live terrain preview mesh
// ─────────────────────────────────────────────────────────────────────────────

const eng = createNoise(42);

// Build a 16×16 wireframe terrain quad off to the side of the scene
const TERRAIN_SEGS = 31;
const _terrainGeo  = new THREE.PlaneGeometry(12, 12, TERRAIN_SEGS, TERRAIN_SEGS);
_terrainGeo.rotateX(-Math.PI / 2);
const _terrainMesh = new THREE.Mesh(
  _terrainGeo,
  new THREE.MeshStandardMaterial({ color: 0x44bb66, wireframe: true, transparent: true, opacity: 0.85 }),
);
_terrainMesh.position.set(-14, 0, 0);
_terrainMesh.visible = false;
scene.add(_terrainMesh);

const _noiseParams = { seed: 42, octaves: 5, amplitude: 3.5, frequency: 0.18 };

function _applyTerrainNoise() {
  eng.seed(_noiseParams.seed);
  const pos = _terrainGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, eng.fbm(x * _noiseParams.frequency, z * _noiseParams.frequency, { octaves: _noiseParams.octaves }) * _noiseParams.amplitude);
  }
  pos.needsUpdate = true;
  _terrainGeo.computeVertexNormals();
}
_applyTerrainNoise();

const noiseFolder = gui.addFolder('Noise / Terrain');
noiseFolder.add(_terrainMesh, 'visible').name('Show terrain').onChange((v: boolean) => { if (v) _applyTerrainNoise(); });
noiseFolder.add(_noiseParams, 'seed', 0, 999, 1).name('Seed').onChange(_applyTerrainNoise);
noiseFolder.add(_noiseParams, 'octaves', 1, 8, 1).name('Octaves').onChange(_applyTerrainNoise);
noiseFolder.add(_noiseParams, 'amplitude', 0, 10, 0.1).name('Amplitude').onChange(_applyTerrainNoise);
noiseFolder.add(_noiseParams, 'frequency', 0.01, 0.5, 0.01).name('Frequency').onChange(_applyTerrainNoise);
noiseFolder.add({
  sample() {
    const x = (Math.random() - 0.5) * 20, y = (Math.random() - 0.5) * 20;
    const v = eng.fbm(x * _noiseParams.frequency, y * _noiseParams.frequency, { octaves: _noiseParams.octaves });
    toast(`fbm(${x.toFixed(2)}, ${y.toFixed(2)}) = ${v.toFixed(4)}`);
  },
}, 'sample').name('Sample fbm() → toast');

// ─────────────────────────────────────────────────────────────────────────────
// STATUS EFFECTS — timed/stackable modifiers on the player stat block
// ─────────────────────────────────────────────────────────────────────────────

const statusFx = createStatusEffectSet();

// Pre-defined effects
const BURN: StatusEffectDef = {
  id: 'burn', name: 'Burn', duration: 5, maxStacks: 3,
  tickInterval: 1,
  onApply(stats) { stats.buff('def', 'burn-def', -2); },
  onRemove(stats) { stats.clearBuff('def', 'burn-def'); },
  onTick(stats, stacks) { stats.modify('hp', -1 * stacks); },
};
const SHIELD: StatusEffectDef = {
  id: 'shield', name: 'Shield', duration: 8, maxStacks: 3,
  onApply(stats, stacks) { stats.buff('def', 'shield', 5 * stacks); },
  onRemove(stats) { stats.clearBuff('def', 'shield'); },
};
const HASTE: StatusEffectDef = {
  id: 'haste', name: 'Haste', duration: 6,
  onApply(stats) { stats.buff('atk', 'haste', 4); },
  onRemove(stats) { stats.clearBuff('atk', 'haste'); },
};
const STUN: StatusEffectDef = {
  id: 'stun', name: 'Stun', duration: 2,
  onApply(stats) { stats.buff('atk', 'stun', -999); },
  onRemove(stats) { stats.clearBuff('atk', 'stun'); },
};

const _fxState = { active: '—', hp: playerStats.get('hp'), def: playerStats.get('def'), atk: playerStats.get('atk') };
statusFx.on('apply',  e => toast(`+ ${e.def.name} (×${e.stacks})`));
statusFx.on('expire', e => toast(`  ${e.def.name} expired`));
statusFx.on('stack',  e => toast(`↑ ${e.def.name} ×${e.stacks}`));

const fxFolder = gui.addFolder('Status Effects');
fxFolder.add({ burn()   { statusFx.apply(BURN,   playerStats); } }, 'burn').name('Apply Burn (5 s, ×3)');
fxFolder.add({ shield() { statusFx.apply(SHIELD, playerStats); } }, 'shield').name('Apply Shield (8 s, ×3)');
fxFolder.add({ haste()  { statusFx.apply(HASTE,  playerStats); } }, 'haste').name('Apply Haste (6 s)');
fxFolder.add({ stun()   { statusFx.apply(STUN,   playerStats); } }, 'stun').name('Apply Stun (2 s)');
fxFolder.add({ clear()  { statusFx.clear(playerStats); toast('All effects cleared'); } }, 'clear').name('Clear all');
fxFolder.add(_fxState, 'active').name('Active effects').listen();
fxFolder.add(_fxState, 'hp').name('HP (live)').listen();
fxFolder.add(_fxState, 'def').name('DEF (live)').listen();
fxFolder.add(_fxState, 'atk').name('ATK (live)').listen();

// ─────────────────────────────────────────────────────────────────────────────
// STEERING — autonomous agent demo (wandering/seeking/fleeing cube)
// ─────────────────────────────────────────────────────────────────────────────

const steerAgent  = createSteeringAgent({ maxSpeed: 3, maxForce: 6 });
steerAgent.position.set(6, 0.5, 0);
const _steerMesh  = new THREE.Mesh(
  new THREE.BoxGeometry(0.6, 0.6, 0.6),
  new THREE.MeshStandardMaterial({ color: 0xff6600 }),
);
_steerMesh.position.copy(steerAgent.position);
_steerMesh.visible = false;
scene.add(_steerMesh);

// Flock: 5 extra agents that flock around the main steer agent
const _flockAgents = Array.from({ length: 5 }, (_, i) => {
  const a = createSteeringAgent({ maxSpeed: 2.5, maxForce: 5 });
  a.position.set(6 + Math.cos(i * 1.26) * 2, 0.5, Math.sin(i * 1.26) * 2);
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.4, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xffaa00 }),
  );
  mesh.visible = false;
  mesh.position.copy(a.position);
  scene.add(mesh);
  return { agent: a, mesh };
});

const _steerParams = { mode: 'wander', seekX: 0, seekZ: 0, visible: false };
const _seekTarget  = new THREE.Vector3();
const steerModes: Record<string, () => void> = {
  wander:  () => steerAgent.wander({ radius: 1.5, distance: 2.5, jitter: 0.35 }),
  seek:    () => steerAgent.seek(_seekTarget),
  flee:    () => steerAgent.flee(_seekTarget, 6),
  arrive:  () => steerAgent.arrive(_seekTarget, 2.5),
  flock:   () => {
    const all = [steerAgent, ..._flockAgents.map(f => f.agent)];
    for (const a of all) a.flock(all);
  },
};

const steerFolder = gui.addFolder('Steering');
steerFolder.add(_steerParams, 'visible').name('Show agent').onChange((v: boolean) => {
  _steerMesh.visible = v;
  _flockAgents.forEach(f => { f.mesh.visible = v && _steerParams.mode === 'flock'; });
});
steerFolder.add(_steerParams, 'mode', ['wander', 'seek', 'flee', 'arrive', 'flock']).name('Behavior').onChange((v: string) => {
  const showFlock = v === 'flock' && _steerParams.visible;
  _flockAgents.forEach(f => { f.mesh.visible = showFlock; });
});
steerFolder.add(_steerParams, 'seekX', -8, 8, 0.5).name('Target X');
steerFolder.add(_steerParams, 'seekZ', -8, 8, 0.5).name('Target Z');
steerFolder.add({ reset() { steerAgent.reset(); steerAgent.position.set(6, 0.5, 0); } }, 'reset').name('Reset agent');

// ─────────────────────────────────────────────────────────────────────────────
// MAP MARKERS — typed category markers on the minimap
// ─────────────────────────────────────────────────────────────────────────────

const mapLayer    = createMapMarkerLayer(minimap);
const _markerHandles: ReturnType<typeof mapLayer.add>[] = [];

// Pre-add an NPC marker at the robot's position
_markerHandles.push(mapLayer.add('npc', robot.rig.fig ?? scene, 'Unit-07'));
// Auto-wire the active quest to the minimap
const _offQuestMarkers = mapLayer.integrate(questLog);

const markersFolder = gui.addFolder('Map Markers');
markersFolder.add({ addQuest()   { _markerHandles.push(mapLayer.addAt('quest',   0, 3, 'Key location')); toast('Quest marker added'); } }, 'addQuest').name('Add quest marker');
markersFolder.add({ addEnemy()   { _markerHandles.push(mapLayer.addAt('enemy',   3, -3, 'Guard')); toast('Enemy marker added'); } }, 'addEnemy').name('Add enemy marker');
markersFolder.add({ addWaypoint(){ _markerHandles.push(mapLayer.addAt('waypoint',-3, 2, 'Waypoint')); toast('Waypoint added'); } }, 'addWaypoint').name('Add waypoint');
markersFolder.add({ addItem()    { _markerHandles.push(mapLayer.addAt('item',    -2, -4, 'Crate')); toast('Item marker added'); } }, 'addItem').name('Add item marker');
markersFolder.add({ clearAll()   { _markerHandles.forEach(h => h.remove()); _markerHandles.length = 0; toast('Markers cleared'); } }, 'clearAll').name('Clear all markers');

// ─────────────────────────────────────────────────────────────────────────────
// TWEENS — preset animation demos on the robot mesh
// ─────────────────────────────────────────────────────────────────────────────

const tweensFolder = gui.addFolder('Tweens');
tweensFolder.add({ popIn() {
  const m = robot.rig.fig; if (!m) return;
  m.scale.setScalar(0);
  popIn(m, 0.4).then(() => toast('popIn ✓'));
} }, 'popIn').name('Pop in (robot)');
tweensFolder.add({ popOut() {
  const m = robot.rig.fig; if (!m) return;
  popOut(m, 0.3).then(() => { m.scale.setScalar(1); toast('popOut ✓'); });
} }, 'popOut').name('Pop out → restore');
tweensFolder.add({ shakeTween() {
  const m = robot.rig.fig; if (!m) return;
  shakeTween(m, { duration: 0.5, intensity: 0.2 }).then(() => toast('shake ✓'));
} }, 'shakeTween').name('Shake (robot)');
tweensFolder.add({ flyOut() {
  const m = robot.rig.fig; if (!m) return;
  const origin = m.position.clone();
  flyOut(m, undefined, 0.45).then(() => {
    flyIn(m, { from: { x: origin.x, y: origin.y + 5, z: origin.z }, duration: 0.5 }).then(() => toast('fly ✓'));
  });
} }, 'flyOut').name('Fly out → fly in');
tweensFolder.add({ sequence() {
  const m = robot.rig.fig; if (!m) return;
  tweenSeq(
    () => fadeTo(m, 0, 0.3),
    () => shakeTween(m, { duration: 0.3, intensity: 0.15 }),
    () => fadeTo(m, 1, 0.3),
  ).then(() => toast('sequence ✓'));
} }, 'sequence').name('Sequence: fade → shake → fade');
tweensFolder.add({ timeline() {
  const m = robot.rig.fig; if (!m) return;
  createTimeline()
    .to(m.scale, { x: 1.3, y: 1.3, z: 1.3, duration: 0.2, ease: 'power2.out' })
    .to(m.scale, { x: 1,   y: 1,   z: 1,   duration: 0.4, ease: 'elastic.out(1, 0.5)' })
    .play().promise().then(() => toast('timeline ✓'));
} }, 'timeline').name('Timeline: scale bounce');

let _pulseHandle: ReturnType<typeof tweenPulse> | null = null;
tweensFolder.add({ pulse() {
  const m = robot.rig.fig; if (!m) return;
  if (_pulseHandle) { _pulseHandle.stop(); _pulseHandle = null; toast('pulse stopped'); }
  else { _pulseHandle = tweenPulse(m, { scale: 1.2, duration: 0.6 }); toast('pulse looping — click again to stop'); }
} }, 'pulse').name('Pulse loop (toggle)');

let _orbitHandle: ReturnType<typeof tweenOrbit> | null = null;
tweensFolder.add({ orbit() {
  const m = robot.rig.fig; if (!m) return;
  if (_orbitHandle) { _orbitHandle.stop(); _orbitHandle = null; m.position.set(0, 0, 0); toast('orbit stopped'); }
  else { _orbitHandle = tweenOrbit(m, { x: 0, y: 0, z: 0 }, 2.5, 1.2); toast('orbit looping — click again to stop'); }
} }, 'orbit').name('Orbit loop (toggle)');

const _countState = { score: 0 };
tweensFolder.add({ countUp() {
  tweenCountUp(_countState, 'score', 0, 9999, 1.5).then(() => toast(`countUp ✓  score=${_countState.score}`));
} }, 'countUp').name('Count up 0→9999');

// Helper used above — opacity tween that preserves transparency flag
function fadeTo(obj: THREE.Object3D, opacity: number, duration: number): Promise<void> {
  return import('gsap').then(({ default: gsap }) => {
    const mats: THREE.Material[] = [];
    obj.traverse(o => { const m = (o as THREE.Mesh).isMesh && (o as THREE.Mesh).material; if (m) { Array.isArray(m) ? mats.push(...m) : mats.push(m); } });
    mats.forEach(m => { m.transparent = true; });
    return new Promise(res => gsap.to(mats, { opacity, duration, ease: 'power2.inOut', onComplete: res as any }));
  });
}

// ── Menu definitions ── defined here (after `saves` + `toast`) so closures are safe.
const optionsMenu: MenuDef = {
  title: 'Options',
  items: [
    { type: 'header', label: 'Audio' },
    { type: 'slider', label: 'Volume',
        min: 0, max: 1, step: 0.05,
        get: () => settings.get('masterVolume') as number,
        set: v => settings.set('masterVolume', v as any) },
    { type: 'header', label: 'Graphics' },
    { type: 'select', label: 'Quality',
        options: { Low: 'low', Medium: 'medium', High: 'high', Ultra: 'ultra' },
        get: () => settings.get('graphicsQuality') as string,
        set: v => settings.set('graphicsQuality', v as GraphicsQuality) },
    { type: 'toggle', label: 'Minimap',
        get: () => settings.get('showMinimap') as boolean,
        set: v => settings.set('showMinimap', v as any) },
    { type: 'separator' },
    { type: 'back' },
  ],
};

const pauseMenu: MenuDef = {
  title: 'Paused',
  backdrop: 'blur',
  items: [
    { type: 'button', label: 'Resume',    action: () => menus.close() },
    { type: 'button', label: 'Options',   action: () => menus.push(optionsMenu) },
    { type: 'separator' },
    { type: 'button', label: 'Main Menu', action: () => { menus.close(); scenes.go('menu'); } },
  ],
};

const mainMenu: MenuDef = {
  title: 'ThreeJ Engine',
  backdrop: 'none',
  closeable: false,     // title-screen root: Escape is blocked — no parent to return to
  items: [
    { type: 'button', label: 'New Game',
        action: () => { menus.close(); scenes.go('game'); } },
    { type: 'button', label: 'Continue',
        action: () => { toast(saves.load('slot1') ? '● Loaded' : 'No save found'); menus.close(); },
        disabled: () => !saves.has('slot1') },
    { type: 'button', label: 'Options',   action: () => menus.push(optionsMenu) },
  ],
};

// Wire demo menu card clicks once (before scene registration so they're ready immediately)
titleScreen.querySelectorAll<HTMLButtonElement>('.dm-card').forEach(btn => {
  btn.addEventListener('click', () => {
    const name = btn.dataset.scene;
    if (name) scenes.go(name);
  });
});

scenes.register('menu', {
  enter() {
    titleScreen.hidden = false;
    _gameUiEls.forEach(el => { el.hidden = true; });
    prevControlsEnabled = controls.enabled;
    controls.enabled = false;
  },
  exit(next: string) {
    titleScreen.hidden = true;
    controls.enabled = prevControlsEnabled;
    if (next === 'game') _gameUiEls.forEach(el => { el.hidden = false; });
  },
});

// ── Render loop ──
const loop = createLoop(renderer);

// Behavior tree: tick the demo tree each frame when enabled.
loop.onFrame((_, dt) => {
  if (!_btState.active) return;
  _btCtx.threat = _btState.threat;
  robotBT.tick(_btCtx, dt);
});

// Turn manager: advance elapsed timer each frame.
loop.onFrame((_, dt) => turns.update(dt));

// Stat regen, ability cooldowns, waypoint patrol.
loop.onFrame((_, dt) => { playerStats.update(dt); playerAbilities.update(dt); });
loop.onFrame((_, dt) => { if (patrol.update(dt)) _patrolMesh.position.copy(patrol.position); });

// Platformer: ground-check → controller update → integrate position.
loop.onFrame((_, dt) => {
  if (!platMesh.visible) return;
  const grounded = platMesh.position.y <= PLAT_GROUND_Y + 0.01;
  platCtrl.update(dt, grounded);
  platMesh.position.addScaledVector(platCtrl.velocity, dt);
  if (platMesh.position.y < PLAT_GROUND_Y) { platMesh.position.y = PLAT_GROUND_Y; platCtrl.land(); }
});

// Projectiles: tick + sync instanced mesh.
const _bMatrix = new THREE.Matrix4();
loop.onFrame((_, dt) => {
  bulletSystem.update(dt);
  const active = bulletSystem.active();
  _bulletMesh.count = active.length;
  active.forEach((b, i) => { _bMatrix.setPosition(b.position.x, b.position.y, b.position.z); _bulletMesh.setMatrixAt(i, _bMatrix); });
  if (active.length) _bulletMesh.instanceMatrix.needsUpdate = true;
});

// Status effects: tick on every frame.
loop.onFrame((_, dt) => {
  statusFx.update(dt);
  _fxState.active = statusFx.all().map(e => `${e.def.name}${e.def.duration != null ? ` ${Math.max(0, e.def.duration - e.elapsed).toFixed(1)}s` : ''}`).join(', ') || '—';
  _fxState.hp  = playerStats.get('hp');
  _fxState.def = playerStats.get('def');
  _fxState.atk = playerStats.get('atk');
});

// Steering agent: apply behavior + sync mesh when visible.
loop.onFrame((_, dt) => {
  if (!_steerMesh.visible) return;
  _seekTarget.set(_steerParams.seekX, 0.5, _steerParams.seekZ);
  const behave = steerModes[_steerParams.mode] ?? steerModes.wander;
  behave();
  if (steerAgent.update(dt)) {
    _steerMesh.position.copy(steerAgent.position);
    if (steerAgent.velocity.lengthSq() > 0.01) {
      _steerMesh.lookAt(_steerMesh.position.x + steerAgent.velocity.x, _steerMesh.position.y, _steerMesh.position.z + steerAgent.velocity.z);
    }
  }
  // Flock: update secondary agents in flock mode
  if (_steerParams.mode === 'flock') {
    const all = [steerAgent, ..._flockAgents.map(f => f.agent)];
    for (const { agent: fa, mesh: fm } of _flockAgents) {
      fa.flock(all);
      if (fa.update(dt)) {
        fm.position.copy(fa.position);
        if (fa.velocity.lengthSq() > 0.01) {
          fm.lookAt(fm.position.x + fa.velocity.x, fm.position.y, fm.position.z + fa.velocity.z);
        }
      }
    }
  }
});

// Map markers pulse: update each frame.
loop.onFrame((t) => mapLayer.update(t));

// Robot pose — its own time base, reset when the animation changes (onAnim sets
// animTime = 0). Kept separate from the loop's continuous world time `t`.
loop.onFrame((t, dt) => {
  animTime += dt;
  robot.rig.reset();
  (ANIMATIONS[curAnim] || ANIMATIONS.idle)(robot.rig, animTime);
});

// Ghosts float on continuous world time
loop.onFrame((t) => jail.update(t));

// Physics: advance the world (props are synced by the ECS system below)
loop.onFrame((t, dt) => physics.step(dt));

// Particles: integrate + fade dust/sparks
loop.onFrame((t, dt) => vfx.update(dt));

// HUD: pin the nameplate over the vendor robot, then project all world markers
loop.onFrame(() => {
  if (vendorModel) { nameplate.show(); nameplate.setTarget(vendorModel.position); }
  else nameplate.hide();
  hud.update();
});

// ECS: run systems (mesh-sync from bodies, then ttl despawn) after the step
loop.onFrame((t, dt) => ecs.update(dt, t));

// Ambient life — rim lights, bounce, ground-glow pulse
loop.onFrame((t) => {
  lights.rimL.intensity = 4 + Math.sin(t * 0.7) * 1.2;
  lights.rimR.intensity = 2.5 + Math.sin(t * 0.9 + 1) * 0.8;
  lights.bounce.intensity = 2.0 + Math.sin(t * 2.2) * 0.6;
  env.groundRing.material.opacity = 0.22 + Math.sin(t * 2) * 0.1;
  env.glowDisc.material.opacity = 0.1 + Math.sin(t * 1.5) * 0.04;
});

// Camera: cutscene director > follow cam > one-shot zoom (mutually exclusive owners).
// Shake runs last — always after the camera is positioned for this frame.
loop.onFrame((t, dt) => {
  if (director.active) return;                         // a cutscene owns the camera
  if (followCam?.enabled) followCam.update(dt);        // third-person follow
  else zoom.update(dt, curAnim !== 'spin');             // default: free orbit + anim fly-ins
  shake.update(dt);                                    // offset on top, every non-cutscene frame
});

// Game-loop timers (after, every, tween) — must tick each frame.
loop.onFrame((_, dt) => timer.update(dt));

// Spatial audio: sync the Web Audio listener with the camera so 3D sounds pan
// and attenuate relative to where the player is looking. Pre-allocated vectors.
const _audioFwd = new THREE.Vector3();
const _audioUp  = new THREE.Vector3();
loop.onFrame(() => {
  _audioFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  _audioUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
  audio.setListener(camera.position, _audioFwd, _audioUp);
});

// Post FX: animated film grain needs the continuous time value each frame.
loop.onFrame((t) => postfx.update(t));

// Scene manager: route update to the active scene each frame
loop.onFrame((t, dt) => scenes.update(dt, t));

// Debug overlay: FPS + draw calls + triangles. Toggle with backtick (`).
loop.onFrame((_, dt) => debugOverlay.update(dt));

// Bloom + minimap composite — bloom renders the scene with glow, then minimap
// paints the top-down view into the canvas corner via scissor test.
loop.setRender(() => { bloom.render(); minimap.render(); });

loop.start();

// ── Register focused demo scenes (after loop so ctx.loop is valid in enter()) ──
const demoCtx: DemoCtx = {
  THREE, scene, camera, renderer, loop, gui, minimap, hud, audio, scenes, events, timer, shake, controls, physics, zoom, toast,
  gameState, transition, debugOverlay,
};
scenes.register('demo-steering',   wrapDemo(createSteeringScene(demoCtx)));
scenes.register('demo-combat',     wrapDemo(createCombatScene(demoCtx)));
scenes.register('demo-dialogue',   wrapDemo(createDialogueScene(demoCtx)));
scenes.register('demo-navigation', wrapDemo(createNavigationScene(demoCtx)));
scenes.register('demo-inventory',  wrapDemo(createInventoryScene(demoCtx)));
scenes.register('demo-platformer', wrapDemo(createPlatformerScene(demoCtx)));
scenes.register('demo-world',      wrapDemo(createWorldScene(demoCtx)));
scenes.register('demo-fps',        wrapDemo(createFpsScene(demoCtx)));
scenes.register('demo-video',      wrapDemo(createVideoScene(demoCtx)));

// Boot: open the demo menu
scenes.go('menu');

// Keep bloom sized with the window (scene.js already resizes renderer + camera)
window.addEventListener('resize', () => {
  bloom.setSize(window.innerWidth, window.innerHeight);
});

// Devtools handles
window.threej = { THREE, scene, camera, robot, jail, bloom, postfx, minimap, settings, menus, loop, assets, physics, audio, ecs, dialogue, director, playIntro, npcTrigger, vfx, levelLoader, loadLevel, hud, saves, scenes, events, timer, shake, orbPool, raycast, grid, robotBT, turns, playerBag, items, getCurAnim: () => curAnim, spawnProp, GHOST_FORMS, createStateMachine, createBehaviorTree, createTurnManager, createInventory, createItemRegistry, playerStats, fog, playerAbilities, patrol, questLog, demoQuest, platCtrl, platMesh, bulletSystem, cardDeck, npcRunner, npcBox, npcPortraits, wardenConv, eng, statusFx, BURN, SHIELD, HASTE, STUN, steerAgent, _flockAgents, mapLayer, createStatBlock, createFogOfWar, createAbilitySet, createWaypointFollower, createQuestLog, createPlatformerController, createProjectileSystem, createDeck, createLootTable, createDialogueRunner, createDialogueBox, createNoise, createStatusEffectSet, createSteeringAgent, createMapMarkerLayer, createPortraitStore, popIn, popOut, shakeTween, flyIn, flyOut, fadeIn, fadeOut, tweenSeq, createTimeline, tweenPulse, tweenOrbit, tweenCountUp, gameState, transition, debugOverlay, createRegistry, createSpatialHash, createGameState, createSceneTransition, createDebugOverlay };

// ── Vendor robot gallery: browse an extracted Unity pack (git-ignored) via
// public/vendor/manifest.json (see tools/build-vendor-manifest.mjs). The packs
// split mesh (base .fbx) from each animation (@clip.fbx = skeleton + one clip),
// so we load the mesh once and retarget a clip onto it by bone name. Textures are
// PSD→PNG (converted with sips). Silently skipped on a clone without the pack. ──
let vendorModel: any = null;
let vendorAnimator: any = null;
let vendorRoot: any = null;   // root-motion extractor for the current model
let vendorChar: any = null;   // Rapier capsule character (move-and-slide)
let vendorDispose: (() => void) | null = null;
let vendorClip = '';          // current clip name (drives locomotion)
let vendorGroundY = 0;        // feet-on-floor y for the current model
let walkAngle = 0;            // phase along the scripted walk circle
const WALK_R = 0.9;           // radius of the wander circle
const vendorCenter = new THREE.Vector2(-1.7, 2.0 - WALK_R); // so home sits on the circle
const vendorHome = new THREE.Vector3(vendorCenter.x, 0, vendorCenter.y + WALK_R);
const vendorOpts = { rootMotion: false, wander: false, drive: false, follow: false };  // root motion; AI wander; WASD drive; third-person cam
let followCam: any = null;      // third-person follow camera (targets the vendor model)
let vendorWander: any = null;   // wander state machine (built per robot when enabled)
let vendorBlend: any = null;       // drive locomotion blend (Idle/Walk/Run by speed)
let vendorJumpAction: any = null;  // jump clip, overlaid on the blend when airborne
let vendorJumpW = 0;               // jump overlay weight (smoothed)
let vendorWasGrounded = true;      // for landing-puff edge detection
let vendorStamina = 1;             // sprint fuel (0..1), HUD-tracked
const input = createInput();

// Escape during gameplay → pause menu. Checked each frame; ignored while a menu is already open.
loop.onFrame(() => { if (!menus.active && input.consume('Escape')) menus.push(pauseMenu); });

// Load a robot mesh: textured material, normalized scale, animator + the loop
// hooks (animator update + locomotion). Reused on robot change.
async function loadVendorRobot(entry: any) {
  if (vendorDispose) { vendorDispose(); vendorDispose = null; }
  if (vendorChar) { vendorChar.dispose(); vendorChar = null; }
  if (vendorModel) { scene.remove(vendorModel); vendorModel = null; vendorAnimator = null; }

  const { scene: model } = await assets.loadModel(encodeURI(entry.mesh), { type: 'fbx' });
  const map = entry.texture ? await assets.loadTexture(encodeURI(entry.texture)) : null;
  const emissive = entry.emission ? await assets.loadTexture(encodeURI(entry.emission)) : null;
  model.traverse((o: any) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    o.material = new THREE.MeshStandardMaterial({
      map, color: map ? 0xffffff : 0x9fb4c8,
      emissiveMap: emissive, emissive: emissive ? 0xffffff : 0x000000, emissiveIntensity: emissive ? 1.0 : 0,
      metalness: 0.2, roughness: 0.7,
    });
  });
  let box = new THREE.Box3().setFromObject(model);
  model.scale.setScalar(1.8 / (box.getSize(new THREE.Vector3()).y || 1));
  box = new THREE.Box3().setFromObject(model);
  vendorGroundY = -box.min.y;
  walkAngle = 0;
  model.position.set(vendorCenter.x, vendorGroundY, vendorCenter.y + WALK_R);
  model.rotation.y = 0.5;
  scene.add(model);
  vendorModel = model;
  vendorAnimator = createAnimator(model);
  // root motion fills its `delta` but doesn't move the model — the capsule does.
  vendorRoot = createRootMotion(model, { getTime: () => vendorAnimator.currentAction?.time ?? 0, applyToTarget: false });
  vendorChar = physics.addCharacter(model, { radius: 0.4, half: 0.5, feetOffset: vendorGroundY });
  vendorHome.set(vendorCenter.x, vendorGroundY, vendorCenter.y + WALK_R);
  followCam = createFollowCamera(camera, { target: model, offset: new THREE.Vector3(0, 2.4, -4.6), lookHeight: 1.1, stiffness: 5 });
  if (vendorOpts.follow) { followCam.enabled = true; followCam.snap(); }   // re-target after a robot swap
  minimap.setFollow(vendorModel);   // minimap centers on the driven character
  window.threej.vendorRobot = model;

  vendorDispose = loop.onFrame((_t, dt) => {
    vendorAnimator.update(dt);

    // ── Drive (WASD/space): you control it — input → capsule, FSM picks clips ──
    if (vendorOpts.drive) {
      npcTrigger.update(model.position);                  // NPC talk zone (edge-triggered)
      levelLoader.update(model.position);                 // level-defined trigger zones
      const canTalk = npcTrigger.inside && !dialogue.active && !director.active;
      talkPrompt.hidden = !canTalk;                        // "press E to talk" while in range
      if (canTalk && input.consume('KeyE')) { talkPrompt.hidden = true; dialogue.run('yard_npc'); }
      if (dialogue.active || director.active) { vendorBlend?.set(0); return; }  // hold still while talking
      const a = input.axis();
      // Sprint draws down stamina; it regenerates when you're not sprinting.
      const wantRun = input.down('ShiftLeft') || input.down('ShiftRight');
      const running = wantRun && vendorStamina > 0.05 && a.len > 0.1;
      vendorStamina = running ? Math.max(0, vendorStamina - dt * 0.45) : Math.min(1, vendorStamina + dt * 0.3);
      staminaBar.show();
      staminaBar.set(vendorStamina);
      staminaBar.color(vendorStamina < 0.25 ? '#ff6a6a' : '#7fe0a0');
      const sp = a.len * (running ? 5.5 : 3.0);
      const jumped = input.consume('Space');
      if (jumped) vendorChar.jump();
      const r = vendorChar.move(a.x * sp * dt, a.y * sp * dt, dt);
      if (a.len > 0.05) {                                  // smoothly turn to face movement
        let d = Math.atan2(a.x, a.y) - model.rotation.y;
        d = Math.atan2(Math.sin(d), Math.cos(d));          // shortest path around the circle
        model.rotation.y += d * Math.min(1, dt * 12);
      }
      // ── Dust VFX + shake: kick up at the feet on jump, landing, and footfalls ──
      const feet = { x: model.position.x, y: model.position.y + 0.05, z: model.position.z };
      if (jumped && vendorWasGrounded) {
        vfx.burst(feet, 14, { speed: 1.6, spread: 0.7, up: 0.5, life: 0.5, size: 0.16, color: 0xcdd8ff });
        shake.addTrauma(0.18); events.emit('player:jump');
      }
      if (r.grounded && !vendorWasGrounded) {
        vfx.burst(feet, 20, { speed: 2.2, spread: 1.1, up: 0.12, life: 0.45, size: 0.2, color: 0xe0e8ff });
        shake.addTrauma(0.3); events.emit('player:land');
      }
      else if (r.grounded && a.len > 0.2) vfx.stream(feet, dt, a.len * (running ? 22 : 12), { speed: 0.5, spread: 0.5, up: 0.25, life: 0.45, size: 0.12, color: 0xc9b79a });
      vendorWasGrounded = r.grounded;
      // Blend Idle↔Walk↔Run by speed; overlay the jump clip while airborne.
      if (vendorBlend) {
        vendorBlend.set(a.len * (running ? 2 : 1));        // 0 idle · 1 walk · 2 run
        vendorJumpW += (((r.grounded ? 0 : 1) - vendorJumpW)) * Math.min(1, dt * 14);
        vendorJumpAction?.setEffectiveWeight(vendorJumpW);
        vendorBlend.setMaster(1 - vendorJumpW);
      }
      return;
    }

    if (vendorOpts.wander && vendorWander) vendorWander.update(dt);   // AI picks clips

    // Compute this frame's desired horizontal step from the active clip...
    let dx = 0, dz = 0;
    if (vendorOpts.rootMotion && /w root/i.test(vendorClip)) {
      const d = vendorRoot.apply();                        // animation-driven
      dx = d.x; dz = d.z;
    } else if (/walk|run/i.test(vendorClip)) {             // scripted circular wander
      const speed = /run/i.test(vendorClip) ? 1.3 : 0.65;
      walkAngle += (speed / WALK_R) * dt;
      dx = vendorCenter.x + Math.sin(walkAngle) * WALK_R - model.position.x;
      dz = vendorCenter.y + Math.cos(walkAngle) * WALK_R - model.position.z;
      model.rotation.y = walkAngle + Math.PI / 2;          // face along the path
    }

    // ...then route it through the capsule (collides with walls, shoves crates).
    vendorChar.move(dx, dz, dt);
    if (model.position.distanceTo(vendorHome) > 3) { vendorChar.teleport(vendorHome.x, vendorHome.z); vendorRoot.reset(); }
  });
}

// Crossfade to a clip on the current robot (loading + caching its FBX on demand).
async function setVendorClip(entry: any, name: string) {
  if (!vendorAnimator) return;
  const info = entry.animations.find((a: any) => a.name === name) ?? entry.animations[0];
  if (!info) return;
  if (!vendorAnimator.has(info.name)) {
    const a = await assets.loadModel(encodeURI(info.file), { type: 'fbx', clone: false });
    const clip = a.animations?.[0];
    if (clip) { clip.name = info.name; vendorAnimator.add(info.name, clip); }
  }
  vendorClip = info.name;
  vendorAnimator.play(info.name, { fade: 0.35 });
  vendorRoot?.reset();          // re-prime root motion for the new clip
  // Only reset to home when previewing a clip from the dropdown — NOT while driving
  // or wandering, where clip changes happen mid-movement (else it snaps home).
  if (!vendorOpts.drive && !vendorOpts.wander) vendorChar?.teleport(vendorHome.x, vendorHome.z);
}

(async () => {
  const manifest = await fetch('/vendor/manifest.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!manifest?.robots?.length) { console.info('[vendor] no manifest — picker disabled (no pack extracted)'); return; }

  const names = manifest.robots.map((r: any) => r.name);
  const pick = { robot: names.includes('Nose Robot') ? 'Nose Robot' : names[0], animation: 'Idle' };
  const entryFor = (n: string) => manifest.robots.find((r: any) => r.name === n);
  const animsFor = (n: string) => entryFor(n).animations.map((a: any) => a.name);
  if (!animsFor(pick.robot).includes('Idle')) pick.animation = animsFor(pick.robot)[0];

  // Resolve clip names per robot (they vary slightly across the pack).
  const playVendor = (n: string) => setVendorClip(entryFor(pick.robot), n);
  const clipFor = (re: RegExp, also?: RegExp) => {
    const anims = animsFor(pick.robot);
    return (also && anims.find((n: string) => re.test(n) && also.test(n))) || anims.find((n: string) => re.test(n)) || anims[0];
  };

  // A wander AI: Idle (pause) ↔ Walk (move) on random timers, via the FSM.
  function buildWander() {
    const idle = clipFor(/idle/i);
    const walk = clipFor(/walk/i, /in place/i);
    return createStateMachine({
      initial: 'Idle',
      states: {
        Idle: { enter: (c: any) => { c.play(idle); c.dur = 1.2 + Math.random() * 2; }, transitions: [{ to: 'Walk', when: (c: any, t: number) => t > c.dur }] },
        Walk: { enter: (c: any) => { c.play(walk); c.dur = 2 + Math.random() * 2.5; }, transitions: [{ to: 'Idle', when: (c: any, t: number) => t > c.dur }] },
      },
    }, { play: playVendor });
  }

  // Drive locomotion: a 1D blend space (Idle@0 · Walk@1 · Run@2) weighted by speed,
  // with the jump clip overlaid while airborne. Loads the needed clips onto the
  // animator's mixer and replaces any current clip.
  async function buildDriveBlend() {
    const entry = entryFor(pick.robot);
    const clipOf = async (name: string) => {
      const info = entry.animations.find((x: any) => x.name === name);
      if (!info) return null;
      const a = await assets.loadModel(encodeURI(info.file), { type: 'fbx', clone: false });
      const c = a.animations?.[0]; if (c) c.name = name; return c;
    };
    const [ic, wc, rc, jc] = await Promise.all([
      clipOf(clipFor(/idle/i)), clipOf(clipFor(/walk/i, /in place/i)),
      clipOf(clipFor(/run/i, /in place/i)), clipOf(clipFor(/jump/i, /in place/i)),
    ]);
    vendorAnimator.mixer.stopAllAction();
    const stops: any[] = [];
    if (ic) stops.push({ value: 0, clip: ic });
    if (wc) stops.push({ value: 1, clip: wc });
    if (rc) stops.push({ value: 2, clip: rc });
    vendorBlend = stops.length ? createBlend1D(vendorAnimator.mixer, stops) : null;
    vendorJumpAction = jc ? vendorAnimator.mixer.clipAction(jc) : null;
    if (vendorJumpAction) { vendorJumpAction.enabled = true; vendorJumpAction.setEffectiveWeight(0); vendorJumpAction.play(); }
    vendorJumpW = 0;
  }
  function stopDrive() { vendorBlend = null; vendorJumpAction = null; vendorAnimator?.mixer.stopAllAction(); talkPrompt.hidden = true; staminaBar.hide(); }

  const folder = gui.addFolder('Vendor Robot');
  folder.add(pick, 'robot', names).name('Robot').onChange(async () => {
    const anims = animsFor(pick.robot);
    pick.animation = anims.includes('Idle') ? 'Idle' : anims[0];
    animCtrl = animCtrl.options(anims).name('Animation').onChange(() => setVendorClip(entryFor(pick.robot), pick.animation));
    await loadVendorRobot(entryFor(pick.robot));
    if (vendorOpts.drive) await buildDriveBlend();
    else if (vendorOpts.wander) vendorWander = buildWander();
    else setVendorClip(entryFor(pick.robot), pick.animation);
  });
  let animCtrl = folder.add(pick, 'animation', animsFor(pick.robot)).name('Animation')
    .onChange(() => setVendorClip(entryFor(pick.robot), pick.animation));
  folder.add(vendorOpts, 'rootMotion').name('Root motion (W Root clips)')
    .onChange(() => { vendorRoot?.reset(); vendorChar?.teleport(vendorHome.x, vendorHome.z); });
  const wanderCtrl = folder.add(vendorOpts, 'wander').name('Wander (AI)')
    .onChange(() => {
      if (vendorOpts.wander) { vendorOpts.drive = false; driveCtrl.updateDisplay(); stopDrive(); }
      vendorWander = vendorOpts.wander ? buildWander() : null;
      if (!vendorOpts.wander) setVendorClip(entryFor(pick.robot), pick.animation);
    });
  function setFollow(on: boolean) {
    vendorOpts.follow = on;
    if (followCam) { followCam.enabled = on; if (on) followCam.snap(); }
    controls.enabled = !on;                          // follow owns the camera; release orbit when off
    followCtrl?.updateDisplay();
  }
  const driveCtrl = folder.add(vendorOpts, 'drive').name('Drive (WASD/Space)')
    .onChange(async () => {
      if (vendorOpts.drive) { vendorOpts.wander = false; wanderCtrl.updateDisplay(); vendorWander = null; vendorChar?.teleport(vendorHome.x, vendorHome.z); await buildDriveBlend(); setFollow(true); }
      else { stopDrive(); setFollow(false); setVendorClip(entryFor(pick.robot), pick.animation); }
    });
  const followCtrl = folder.add(vendorOpts, 'follow').name('Follow cam (3rd person)')
    .onChange(() => setFollow(vendorOpts.follow));

  await loadVendorRobot(entryFor(pick.robot));
  await setVendorClip(entryFor(pick.robot), pick.animation);
  // dev/test hooks
  window.threej.vendorSetClip = (n: string) => setVendorClip(entryFor(pick.robot), n);
  window.threej.vendorRootMotion = (on: boolean) => { vendorOpts.rootMotion = on; vendorRoot?.reset(); vendorChar?.teleport(vendorHome.x, vendorHome.z); };
  window.threej.vendorWander = (on: boolean) => { vendorOpts.wander = on; vendorWander = on ? buildWander() : null; };
  window.threej.vendorChar = () => vendorChar;
  window.threej.vendorDrive = async (on: boolean) => { vendorOpts.drive = on; vendorOpts.wander = false; vendorWander = null; driveCtrl.updateDisplay(); wanderCtrl.updateDisplay(); if (on) { vendorChar?.teleport(vendorHome.x, vendorHome.z); await buildDriveBlend(); setFollow(true); } else { stopDrive(); setFollow(false); setVendorClip(entryFor(pick.robot), pick.animation); } };
  window.threej.vendorFollow = (on: boolean) => setFollow(on);
  window.threej.vendorBlend = () => vendorBlend;
  window.threej.vendorWanderState = () => vendorWander?.state ?? null;
  window.threej.vendorRobotNames = names;
  console.info(`[vendor] gallery ready — ${manifest.robots.length} robots, crossfade + locomotion`);
})();
