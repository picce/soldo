// Pictures of docs/specs/released/indice-mesi.md, taken from the prototype while it is really scrolled
// and dragged; also checks that the list lands on the chosen month.
// Usage: node shoot.cjs <outDir>, after prototipo.cjs.
const path = require('node:path')
const { chromium } = require('@playwright/test')

const out = process.argv[2]

async function shoot(browser, theme, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, deviceScaleFactor: 2 })
  await page.goto(`file://${path.resolve(out, 'prototipo.html')}#immagine&tema=${theme}&larghezza=${width}`)
  await page.evaluate(() => document.fonts.ready)
  const name = state => path.join(out, `indice-mesi-${state}${width === 390 ? '' : `-${width}`}-${theme}.png`)

  // Scrolled by hand: only the handle.
  await page.evaluate(() => {
    document.querySelector('.scroller').scrollTop = 9000
  })
  await page.waitForTimeout(300)
  await page.screenshot({ path: name('scorrendo') })

  // Dragged to a month of three years ago, and held there.
  const handle = page.locator('.index__handle')
  const from = await handle.boundingBox()
  const x = from.x + from.width / 2
  let y = from.y + from.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  while (y < 700 && !(await page.locator('.index__bubble').textContent()).includes('Marzo 2023'))
    await page.mouse.move(x, y += 2)
  await page.waitForTimeout(400)
  await page.screenshot({ path: name('trascinando') })
  await page.mouse.up()
  const landed = await page.evaluate(() => {
    const top = document.querySelector('.scroller').getBoundingClientRect().top
    const day = [...document.querySelectorAll('.day')].find(e => e.getBoundingClientRect().top >= top)
    return `${day.querySelector('.day__head').firstChild.textContent}, ${day.getBoundingClientRect().top - top} px from the top`
  })
  console.log(theme, width, await handle.getAttribute('aria-valuetext'), '->', landed, '· rows drawn', await page.locator('.day li').count())
  await page.close()
}

(async () => {
  const browser = await chromium.launch()
  await Promise.all([['chiaro', 390], ['scuro', 390], ['chiaro', 360]].map(([theme, width]) => shoot(browser, theme, width)))
  await browser.close()
})()
