// 3dtactic — browser sim page. Runs the headless harness in the browser and prints
// the balance report. Same code path as the Node CLI (tools/sim.mjs).

import { runBatch, formatReport } from './harness.js'

const $ = (id: string) => document.getElementById(id) as HTMLInputElement
const out = document.getElementById('out')!
const runBtn = document.getElementById('run') as HTMLButtonElement

function run() {
  const games = Math.max(1, parseInt($('games').value || '800', 10))
  const seed = parseInt($('seed').value || '1', 10)
  const foesRaw = $('foes').value.trim()
  const foes = foesRaw ? parseInt(foesRaw, 10) : undefined

  runBtn.disabled = true
  out.textContent = `Running ${games} games/class…`
  // defer so the “Running…” paint lands before the (synchronous) batch blocks
  setTimeout(() => {
    const t0 = performance.now()
    const report = runBatch(games, seed, foes)
    const ms = Math.round(performance.now() - t0)
    out.textContent = formatReport(report) + `\n\n(${games * 2} games in ${ms} ms)`
    runBtn.disabled = false
  }, 30)
}

runBtn.addEventListener('click', run)
