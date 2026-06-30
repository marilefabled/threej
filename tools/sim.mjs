// Headless 3dtactic balance sim runner (Node, no browser).
//
//   npm run sim                 # 500 games per class, seed 1
//   npm run sim -- 2000 7       # 2000 games per class, seed 7
//
// The game logic is TypeScript using `.js` import specifiers (Vite convention), so
// we bundle it on the fly with esbuild (already a dependency) — a tiny plugin maps
// `./x.js` → `./x.ts` when the .ts exists — then import and run. `three` stays
// external (Node resolves it; only WebGL needs a GL context, which we never touch).

import { build } from 'esbuild'
import { pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const jsToTs = {
  name: 'js-to-ts',
  setup(b) {
    b.onResolve({ filter: /\.js$/ }, args => {
      if (args.kind === 'entry-point' || !args.importer) return
      if (!args.path.startsWith('.')) return            // bare imports (e.g. three) untouched
      const abs = resolve(dirname(args.importer), args.path)
      const ts = abs.replace(/\.js$/, '.ts')
      if (existsSync(ts)) return { path: ts }
      return                                            // real .js → default resolution
    })
  },
}

// Output inside the project so Node resolves the external `three` from ./node_modules.
const dir = mkdtempSync(join(process.cwd(), '.tactic-sim-'))
const out = join(dir, 'bundle.mjs')

try {
  await build({
    entryPoints: ['3dtactic/sim/harness.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',     // leave `three` for Node to resolve
    outfile: out,
    plugins: [jsToTs],
    logLevel: 'warning',
  })
  const mod = await import(pathToFileURL(out).href)
  mod.runCli(process.argv.slice(2))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
