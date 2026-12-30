import type { Plugin } from 'vite'
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import process from 'node:process'

function appVersion(): string {
  const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
  return version
}

/** Short commit of the build: Cloudflare Workers Builds, then GitHub Actions, then local git. */
function buildCommit(): string {
  const fromEnv = process.env.WORKERS_CI_COMMIT_SHA || process.env.GITHUB_SHA
  if (fromEnv)
    return fromEnv.slice(0, 7)
  try {
    return execSync('git rev-parse --short=7 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString().trim()
  }
  catch {
    return ''
  }
}

/**
 * Build-time constants shown in Settings (docs/specs/released/versione-app.md), for Vite's `define`.
 * Values are fixed in the bundle, so they are right offline too.
 */
export function appDefines() {
  return {
    __APP_VERSION__: JSON.stringify(appVersion()),
    __APP_COMMIT__: JSON.stringify(buildCommit()),
  }
}

/**
 * Writes /sw-version.js, which the service worker loads with importScripts: a new worker,
 * still waiting, tells the page which version it brings (src/app/update.ts).
 */
export function swVersion(): Plugin {
  return {
    name: 'soldo:sw-version',
    apply: 'build',
    // Only with the static files of the app, not with the Worker.
    applyToEnvironment: environment => environment.name === 'client',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sw-version.js',
        source: `globalThis.addEventListener('message', (event) => {
  if (event.data?.type === 'GET_VERSION')
    event.ports[0]?.postMessage(${JSON.stringify(appVersion())})
})
`,
      })
    },
  }
}
