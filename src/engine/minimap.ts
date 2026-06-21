import * as THREE from 'three';

// Top-down minimap rendered directly into a corner of the existing WebGL canvas
// using renderer.setScissor + renderer.setViewport — zero CPU readback, zero
// extra WebGL contexts. A CSS div with border-radius:50% frames the region and
// a Canvas2D overlay draws coloured dot markers on top.
//
// Usage:
//   const minimap = createMinimap(scene, renderer, { follow: character, range: 25 })
//   const removeMarker = minimap.addMarker(enemy, { color: '#ff4444', label: 'Enemy' })
//   loop.setRender(() => { bloom.render(); minimap.render() })

export type MinimapCorner = 'br' | 'bl' | 'tr' | 'tl';

export interface MinimapOpts {
  size?: number;
  range?: number;
  corner?: MinimapCorner;
  padding?: number;
  bgColor?: number;
  border?: string;
  follow?: THREE.Object3D;
}

export interface MinimapMarkerOpts {
  color?: string;
  label?: string;
}

export interface MinimapMarkerHandle {
  /** Update the dot color live (read each render frame). */
  setColor(color: string): void;
  /** Update the label live. */
  setLabel(label: string): void;
  remove(): void;
}

export interface Minimap {
  render(): void;
  addMarker(obj: THREE.Object3D, opts?: MinimapMarkerOpts): MinimapMarkerHandle;
  setFollow(obj: THREE.Object3D | null): void;
  setRange(r: number): void;
  dispose(): void;
  cam: THREE.OrthographicCamera;
  get enabled(): boolean;
  set enabled(v: boolean);
}

export function createMinimap(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  opts: MinimapOpts = {}
): Minimap {
  const {
    size = 180,
    corner = 'br',
    padding = 16,
    bgColor = 0x08080f,
    border = 'rgba(100,140,255,0.5)',
  } = opts;

  let range = opts.range ?? 20;
  let follow: THREE.Object3D | null = opts.follow ?? null;
  let _enabled = true;

  // --- Orthographic camera looking straight down ---
  const cam = new THREE.OrthographicCamera(-range, range, range, -range, 0.1, 500);
  cam.position.set(0, 250, 0);
  cam.up.set(0, 0, -1); // -Z = north = up on the minimap
  cam.lookAt(0, 0, 0);

  // --- CSS frame div (circular border) ---
  const frame = document.createElement('div');
  Object.assign(frame.style, {
    position: 'fixed',
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    border: `2px solid ${border}`,
    pointerEvents: 'none',
    zIndex: '100',
    overflow: 'hidden',
    boxSizing: 'border-box',
  });
  document.body.appendChild(frame);

  // --- Canvas2D overlay for markers ---
  const dotCanvas = document.createElement('canvas');
  dotCanvas.width = size;
  dotCanvas.height = size;
  Object.assign(dotCanvas.style, {
    position: 'absolute',
    top: '0',
    left: '0',
    borderRadius: '50%',
    pointerEvents: 'none',
  });
  frame.appendChild(dotCanvas);
  const ctx = dotCanvas.getContext('2d')!;

  // --- Marker registry ---
  interface MarkerEntry {
    obj: THREE.Object3D;
    color: string;
    label: string;
  }
  const markers: MarkerEntry[] = [];

  // --- Viewport pixel coords (physical pixels) ---
  function _viewportXY(): { x: number; y: number; w: number; h: number } {
    const dpr = renderer.getPixelRatio();
    const el = renderer.domElement;
    const w = size * dpr;
    const h = size * dpr;
    const pad = padding * dpr;
    let x: number, y: number;
    if (corner === 'br') {
      x = el.width - w - pad;
      y = pad;
    } else if (corner === 'bl') {
      x = pad;
      y = pad;
    } else if (corner === 'tr') {
      x = el.width - w - pad;
      y = el.height - h - pad;
    } else { // 'tl'
      x = pad;
      y = el.height - h - pad;
    }
    return { x, y, w, h };
  }

  // --- Position the CSS frame to match the GL viewport ---
  function _positionFrame() {
    const el = renderer.domElement;
    const rect = el.getBoundingClientRect();
    const dpr = renderer.getPixelRatio();
    // Convert from physical pixel offsets to CSS pixel offsets relative to the element
    const { x, y, w, h } = _viewportXY();
    const cssX = x / dpr;  // physical → CSS pixels
    const cssY = y / dpr;
    // el.height in physical px; y=0 physical = bottom of canvas in GL
    // CSS top = rect.top + (canvas CSS height - cssY - size)
    const cssTop = rect.top + (rect.height - cssY - h / dpr);
    const cssLeft = rect.left + cssX;
    frame.style.left = `${cssLeft}px`;
    frame.style.top = `${cssTop}px`;
    frame.style.width = `${size}px`;
    frame.style.height = `${size}px`;
  }

  // --- Draw coloured dots on the Canvas2D overlay ---
  function _drawMarkers() {
    ctx.clearRect(0, 0, size, size);

    const cx = follow ? follow.position.x : 0;
    const cz = follow ? follow.position.z : 0;

    // Player dot (white) at centre
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    // Other markers
    for (const m of markers) {
      const rel = m.obj.position;
      const rx = rel.x - cx;
      const rz = rel.z - cz;
      // Clamp markers outside range to the edge
      const dist = Math.sqrt(rx * rx + rz * rz);
      const scale = dist > range ? range / dist : 1;
      const mx = (rx * scale / range) * (size / 2) + size / 2;
      const my = (rz * scale / range) * (size / 2) + size / 2; // +Z = south = canvas bottom
      ctx.beginPath();
      ctx.arc(mx, my, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.fill();
      if (m.label) {
        ctx.font = '9px sans-serif';
        ctx.fillStyle = m.color;
        ctx.fillText(m.label, mx + 5, my + 3);
      }
    }
  }

  // --- Public render() ---
  function render() {
    if (!_enabled) return;

    // Update camera to follow target
    const cx = follow ? follow.position.x : 0;
    const cz = follow ? follow.position.z : 0;
    cam.position.set(cx, 250, cz);
    cam.lookAt(cx, 0, cz);
    cam.left = -range;
    cam.right = range;
    cam.top = range;
    cam.bottom = -range;
    cam.updateProjectionMatrix();

    const el = renderer.domElement;
    const dpr = renderer.getPixelRatio();
    const { x, y, w, h } = _viewportXY();

    const prevAutoClear = renderer.autoClear;

    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setScissor(x / dpr, y / dpr, w / dpr, h / dpr);
    renderer.setViewport(x / dpr, y / dpr, w / dpr, h / dpr);
    renderer.setClearColor(bgColor, 1);
    renderer.clearColor();
    renderer.render(scene, cam);

    // Restore renderer state — use CSS pixels (clientWidth/Height), not device pixels
    renderer.autoClear = prevAutoClear;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, el.clientWidth, el.clientHeight);

    // Align CSS frame then draw markers
    _positionFrame();
    _drawMarkers();
  }

  // --- Public API ---
  function addMarker(obj: THREE.Object3D, markerOpts: MinimapMarkerOpts = {}): MinimapMarkerHandle {
    const entry: MarkerEntry = {
      obj,
      color: markerOpts.color ?? '#ffaa00',
      label: markerOpts.label ?? '',
    };
    markers.push(entry);
    return {
      setColor(color) { entry.color = color },
      setLabel(label) { entry.label = label },
      remove() {
        const i = markers.indexOf(entry);
        if (i !== -1) markers.splice(i, 1);
      },
    };
  }

  function setFollow(obj: THREE.Object3D | null) {
    follow = obj;
  }

  function setRange(r: number) {
    range = r;
  }

  function dispose() {
    frame.remove();
    markers.length = 0;
  }

  return {
    render,
    addMarker,
    setFollow,
    setRange,
    dispose,
    cam,
    get enabled() { return _enabled; },
    set enabled(v: boolean) { _enabled = v; frame.style.display = v ? '' : 'none'; },
  };
}
