import { easeInOut } from './easing.js';

// A one-shot camera move: trigger() flies the camera from where it is now to a
// target, holds, then eases back to its resting `base`, handing control back to
// OrbitControls. Call update(dt) every frame.
//
//   const zoom = createCameraZoom(camera, controls, { base, lookAt });
//   zoom.trigger(someTargetVec3);          // on a button press
//   zoom.update(dt, applyLookAt);          // in the render loop
//
// `applyLookAt` (default true) keeps the camera pointed at `lookAt` during the
// move; pass false when the subject itself is spinning and you don't want to
// fight its rotation.
export function createCameraZoom(camera, controls, {
  base,
  lookAt,
  zoomIn = 0.45,
  hold = 0.9,
  zoomOut = 0.5,
}: any = {}) {
  const total = zoomIn + hold + zoomOut;
  const from = base.clone();
  const to = base.clone();
  let t = 1; // 1 === idle / finished
  let _frozen = false; // when true, hand camera control to the caller (demo scenes)

  function trigger(target) {
    from.copy(camera.position);
    to.copy(target);
    t = 0;
    _frozen = false;
    controls.enabled = false;
  }

  /** Stop the zoom/orbit loop so a demo scene can position the camera freely. */
  function freeze() { _frozen = true }

  /**
   * Position the camera for a demo scene and set the orbit pivot to `target`.
   * Unlike freeze(), this keeps controls.update() running each frame so the user
   * can orbit/zoom freely around the demo content.
   */
  function setDemo(px: number, py: number, pz: number, tx: number, ty: number, tz: number) {
    console.log('[zoom.setDemo] called', px, py, pz, '->', tx, ty, tz);
    _frozen = false;
    camera.position.set(px, py, pz);
    controls.target.set(tx, ty, tz);
    controls.minDistance = 2;
    controls.maxDistance = 60;
    controls.update();
    console.log('[zoom.setDemo] after update, cam:', camera.position.x.toFixed(1), camera.position.y.toFixed(1), camera.position.z.toFixed(1));
  }

  /** Resume the orbit loop, restoring the camera and controls to home. */
  function unfreeze() {
    _frozen = false
    camera.position.copy(base)
    controls.target.copy(lookAt)
    controls.minDistance = 3;
    controls.maxDistance = 20;
    controls.update()
  }

  let _logCount = 0;
  function update(dt, applyLookAt = true) {
    if (_frozen) return;
    const prevX = camera.position.x;
    if (t >= 1) {
      controls.update();
      if (_logCount < 20 && Math.abs(camera.position.x - prevX) > 0.1) {
        console.log('[zoom.update idle] cam moved from', prevX.toFixed(1), 'to', camera.position.x.toFixed(1), 'target:', controls.target.x.toFixed(1), 'maxDist:', controls.maxDistance);
        _logCount++;
      }
      return;
    }

    t = Math.min(1, t + dt / total);
    const inF = Math.min(1, t / (zoomIn / total));
    const outF = Math.max(0, (t - (zoomIn + hold) / total) / (zoomOut / total));
    const blend = outF > 0 ? 1 - easeInOut(outF) : easeInOut(inF);

    camera.position.lerpVectors(from, to, blend);
    if (applyLookAt) camera.lookAt(lookAt);
    if (_logCount < 20) {
      console.log('[zoom.update anim] t=', t.toFixed(2), 'cam.x=', camera.position.x.toFixed(1), 'lerp to=', to.x.toFixed(1));
      _logCount++;
    }

    if (t >= 1) {
      controls.enabled = true;
      camera.position.copy(base);
      controls.update();
    }
  }

  return { trigger, update, freeze, unfreeze, setDemo };
}
