import type { AddressInfo } from 'node:net'
import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { expect, test } from '@playwright/test'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }

/**
 * The app behind a server that can publish a new version: the browser fetches the update of
 * a service worker by itself, out of reach of page.route.
 */
async function serveUpdates(baseURL: string) {
  let next: string | undefined
  const server = createServer(async (request, response) => {
    const answer = await fetch(new URL(request.url ?? '/', baseURL))
    let body = Buffer.from(await answer.arrayBuffer())
    if (next && request.url === '/sw.js') {
      body = Buffer.concat([
        body,
        Buffer.from(`\n// ${next}`),
      ])
    }
    if (next && request.url === '/sw-version.js')
      body = Buffer.from(body.toString().replace(version, next))
    response.writeHead(answer.status, {
      'Content-Type': answer.headers.get('content-type') ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    response.end(body)
  })
  await new Promise<void>(resolve => server.listen(0, 'localhost', resolve))
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}/`,
    publish: (published: string) => next = published,
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

test('says from which version to which one an update goes', async ({ page, baseURL }) => {
  const site = await serveUpdates(baseURL!)
  try {
    await page.goto(site.url)
    await page.evaluate(() => navigator.serviceWorker.ready)
    const notice = page.getByRole('status').filter({ hasText: 'Nuova versione disponibile' })
    await page.reload()
    await expect(page.getByRole('button', { name: 'Inizia da zero' })).toBeVisible()
    await expect(notice).toBeHidden()

    site.publish('99.1.0')
    await page.reload()
    await expect(notice).toContainText(`Passi dalla versione ${version} alla 99.1.0.`)

    // Even a later version, found while the app is open, replaces the number.
    site.publish('99.2.0')
    await page.evaluate(async () => (await navigator.serviceWorker.ready).update())
    await expect(notice).toContainText(`Passi dalla versione ${version} alla 99.2.0.`)

    await notice.getByRole('button', { name: 'Aggiorna' }).click()
    await expect(notice).toBeHidden()
  }
  finally {
    site.close()
  }
})
