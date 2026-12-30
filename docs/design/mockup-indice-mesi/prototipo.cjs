// Prototype of docs/specs/released/indice-mesi.md: the list of Movimenti with the month handle, to be
// dragged for real, with made-up transactions and the project's tokens, fonts and icons.
// Usage: node prototipo.cjs <repo> <outDir>, then open <outDir>/prototipo.html; shoot.cjs
// takes the pictures of the spec from it. Options in the address, for the pictures:
// #immagine&tema=scuro&larghezza=360.
const fs = require('node:fs')
const path = require('node:path')
const { fonts, icon, nav } = require('../mockup-fase-4/build.cjs')

const [repo, out] = process.argv.slice(2)
const tokens = fs.readFileSync(path.join(repo, 'src/theme/tokens.css'), 'utf8')

const CATEGORIES = [
  ['Spesa', 'shopping-cart', 1, ['Esselunga', 'Mercato', 'Coop', ''], 1200, 9000],
  ['Ristoranti', 'fork-knife', 3, ['Pranzo', 'Pizza', 'Caffè', ''], 150, 4200],
  ['Trasporti', 'bus', 4, ['Benzina', 'Metro', ''], 200, 6000],
  ['Svago', 'popcorn', 5, ['Cinema', 'Libro', ''], 700, 3000],
  ['Casa', 'house', 2, ['Detersivi', 'Lampadina', ''], 400, 5000],
  ['Bollette', 'lightning', 7, ['Luce', 'Gas', 'Internet'], 2900, 11000],
].map(([name, ic, color, notes, min, max]) => ({ name, icon: icon(ic, { color: `var(--color-category-${color})` }), notes, min, max }))
const SALARY = { name: 'Stipendio', icon: icon('hand-coins', { color: 'var(--color-category-6)' }) }

const css = `
${fonts}
${tokens}
:root,.theme{--font-sans:'IBM Plex Sans',sans-serif;--font-mono:'IBM Plex Mono',monospace}
*{box-sizing:border-box}
html,body{margin:0}
.options{display:flex;flex-wrap:wrap;justify-content:center;gap:8px 20px;margin:0 0 16px;font:400 13px var(--font-sans)}
.options label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}
.immagine .options{display:none}
.screen{position:relative;width:100%;max-width:390px;height:760px;margin:0 auto;overflow:hidden;display:flex;flex-direction:column;border:1px solid var(--color-line);border-radius:24px;color:var(--color-ink);background-color:var(--color-paper);background-image:linear-gradient(var(--color-grid) 1px,transparent 1px),linear-gradient(90deg,var(--color-grid) 1px,transparent 1px);background-size:20px 20px;background-position:10px 10px;font:400 15px/1.4 var(--font-sans);text-align:left}
.immagine .screen{height:844px;border:0;border-radius:0;margin:0}
.ic{flex:none;display:block}
.status{flex:none;height:44px;padding:14px 34px 0;font-weight:600}
.scroller{flex:1;min-height:0;overflow-y:auto;padding:0 20px 84px;scrollbar-width:none;overscroll-behavior:contain;overflow-anchor:none}
.scroller::-webkit-scrollbar{display:none}
/* The list steps back while the handle is dragged: month and years stand out. */
.list{transition:opacity var(--motion-quick) var(--motion-ease)}
.is-dragging .list{opacity:.4}
h1{margin:0;padding:6px 0 14px;font-size:24px;font-weight:600;letter-spacing:-.01em;line-height:1.3}
.search{display:flex;align-items:center;gap:10px;height:44px;padding:0 13px;background:var(--color-card);border:1px solid var(--color-line);border-radius:8px;color:var(--color-ink-2)}
.filters{display:flex;gap:8px;margin:14px -20px 22px;padding:0 20px;overflow:hidden;font-size:14px;font-weight:500}
.filters>span{flex:none;display:inline-flex;align-items:center;gap:5px;height:32px;padding:0 11px;background:var(--color-card);border:1px solid var(--color-line);border-radius:8px}
.filters>.on{background:var(--color-pen);border-color:var(--color-pen);color:var(--color-on-pen)}
.day{padding-bottom:24px}
.day__head{display:flex;align-items:center;justify-content:space-between;gap:16px;height:18px;margin-bottom:8px;color:var(--color-ink-2);font:500 12px var(--font-mono);letter-spacing:.02em;text-transform:uppercase;white-space:nowrap}
.day__head span{font:400 13px var(--font-mono);letter-spacing:0}
.day ul{margin:0;padding:0;list-style:none;overflow:hidden;background:var(--color-card);border:1px solid var(--color-line);border-radius:8px}
.day li{display:flex;align-items:center;gap:14px;height:60px;padding:0 16px}
.day li+li{height:61px;border-top:1px solid var(--color-line)}
.day li>div{flex:1;min-width:0;display:flex;flex-direction:column}
.day li small{font-size:13px;line-height:18px;color:var(--color-ink-2)}
.day li b{font:500 15px var(--font-mono);font-variant-numeric:tabular-nums}
.day li .income{color:var(--color-income)}
.quick-add{position:absolute;right:20px;bottom:76px;display:inline-flex;align-items:center;gap:8px;height:48px;padding:0 20px 0 16px;background:var(--color-pen);border-radius:24px;box-shadow:0 0 0 3px var(--color-paper);color:var(--color-on-pen);font-size:16px;font-weight:600}
.nav{flex:none;display:grid;grid-template-columns:repeat(5,1fr);height:64px;padding-top:7px;background:var(--color-card);border-top:1px solid var(--color-line);font-size:11px;color:var(--color-ink-2)}
.nav__item{display:flex;flex-direction:column;align-items:center;gap:2px;position:relative}
.nav__item.is-on{color:var(--color-ink);font-weight:600}
.nav__item.is-on::before{content:'';position:absolute;top:-8px;width:28px;height:2px;background:var(--color-pen)}

/* The month index: a track in the margin of the page, above «Uscita». */
.index{position:absolute;top:56px;right:0;bottom:136px;width:20px;pointer-events:none;opacity:0;transition:opacity var(--motion-quick) var(--motion-ease-exit)}
.index.is-visible{opacity:1;transition-timing-function:var(--motion-ease)}
.index[hidden]{display:none}
.index__rail{position:absolute;top:0;bottom:0;right:9px;width:2px;border-radius:1px;background:var(--color-line);opacity:0;transition:opacity var(--motion-quick)}
.is-dragging .index__rail{opacity:1}
.index__handle{position:absolute;right:2px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;width:16px;height:44px;margin-top:-22px;background:var(--color-card);border:1px solid var(--color-ink);border-radius:8px;color:var(--color-ink);touch-action:none;cursor:grab;outline-offset:2px}
.index__handle::before{content:'';position:absolute;inset:-6px -3px -6px -27px}
.is-visible .index__handle{pointer-events:auto}
.index__handle:focus-visible{outline:2px solid var(--color-pen)}
.is-dragging .index__handle{background:var(--color-pen);border-color:var(--color-pen);color:var(--color-on-pen);cursor:grabbing}
.index__year{position:absolute;right:26px;height:20px;margin-top:-10px;padding:0 5px;display:flex;align-items:center;background:var(--color-card);border:1px solid var(--color-line);border-radius:4px;color:var(--color-ink-2);font:500 12px var(--font-mono);opacity:0;transition:opacity var(--motion-quick)}
.is-dragging .index__year{opacity:1}
.index__year.is-on{border-color:var(--color-ink);color:var(--color-ink)}
.index__bubble{position:absolute;right:76px;display:none;align-items:center;height:44px;margin-top:-22px;padding:0 16px;background:var(--color-card);border:1px solid var(--color-ink);border-radius:8px;font-size:18px;font-weight:600;white-space:nowrap}
.is-dragging .index__bubble{display:flex}
@media (prefers-reduced-motion:reduce){.list,.index,.index__rail,.index__year{transition:none}}
`

/** Runs in the page: everything the app will do with Vue, in plain JavaScript. */
function prototype({ CATEGORIES, SALARY }) {
  const $ = selector => document.querySelector(selector)
  const options = new URLSearchParams(location.hash.slice(1))
  const screen = $('.screen')
  const scroller = $('.scroller')
  const list = $('.list')
  const index = $('.index')
  const handle = $('.index__handle')
  const bubble = $('.index__bubble')
  const TODAY = new Date(2026, 11, 30)
  const MARGIN = 12
  const HANDLE = 44
  const YEAR_ROOM = 24
  const FOLLOW = 120
  const HIDE = 1500

  const format = opts => new Intl.DateTimeFormat('it-IT', opts)
  const euro = cents => (Math.abs(cents) / 100).toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' })
  const signed = cents => `${cents < 0 ? '−' : '+'}${euro(cents)}`

  function random(seed) {
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 4294967296
    }
  }

  function madeUp(months) {
    const next = random(7)
    const days = []
    const first = new Date(2026, 11 - months + 1, 1)
    for (const date = new Date(TODAY); date >= first; date.setDate(date.getDate() - 1)) {
      const rows = []
      // Some months are almost empty, as in a real history: they get a step like the others.
      const quiet = date.getMonth() === 7 || (date.getFullYear() === 2024 && date.getMonth() === 1)
      const count = next() < (quiet ? 0.08 : 0.72) ? 1 + Math.floor(next() * 3) : 0
      for (let i = 0; i < count; i++) {
        const category = CATEGORIES[Math.floor(next() * CATEGORIES.length)]
        rows.push({ category, note: category.notes[Math.floor(next() * category.notes.length)], cents: -Math.round((category.min + next() * (category.max - category.min)) / 10) * 10 })
      }
      if (date.getDate() === 27)
        rows.push({ category: SALARY, note: '', cents: 185000 })
      if (rows.length)
        days.push({ date: new Date(date), rows })
    }
    return days
  }

  let days = []
  let tops = []
  let months = []
  let total = 0
  let drawn = [-1, -1]

  function load(count) {
    days = madeUp(count)
    tops = [0]
    months = []
    days.forEach((day, i) => {
      const key = day.date.getFullYear() * 12 + day.date.getMonth()
      if (months.at(-1)?.key !== key)
        months.push({ key, year: day.date.getFullYear(), top: tops[i], label: format({ month: 'long', year: 'numeric' }).format(day.date).replace(/^./, c => c.toUpperCase()) })
      tops.push(tops[i] + 26 + 2 + day.rows.length * 61 - 1 + 24)
    })
    total = tops.at(-1)
    drawn = [-1, -1]
    chosen = null
    scroller.scrollTop = 0
    draw()
    place(0)
    years()
    index.hidden = months.length < 3 || total < scroller.clientHeight * 3
  }

  /** Last item of `values` (ascending) not after `y`. */
  function at(values, y) {
    let low = 0
    let high = values.length - 1
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (values[middle] <= y)
        low = middle
      else
        high = middle - 1
    }
    return low
  }

  const listTop = () => list.offsetTop - scroller.offsetTop
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

  function dayHtml({ date, rows }) {
    const ago = Math.round((TODAY - date) / 864e5)
    const name = format({ weekday: 'long', day: 'numeric', month: 'long', ...(date.getFullYear() === 2026 ? {} : { year: 'numeric' }) }).format(date)
    return `<section class="day"><div class="day__head">${['Oggi · ', 'Ieri · '][ago] ?? ''}${name}<span>${signed(rows.reduce((sum, row) => sum + row.cents, 0))}</span></div><ul>${rows.map(({ category, note, cents }) =>
      `<li>${category.icon}<div>${note || category.name}<small>${note ? `${category.name} · ` : ''}Contanti</small></div><b class="${cents > 0 ? 'income' : ''}">${signed(cents)}</b></li>`).join('')}</ul></section>`
  }

  /** Whole days from one screen above to one below; the rest is empty space of the right height. */
  function draw() {
    const y = scroller.scrollTop - listTop()
    const view = scroller.clientHeight
    const from = Math.min(at(tops, y - view), days.length - 1)
    const to = Math.min(at(tops, y + 2 * view), days.length - 1)
    if (from === drawn[0] && to === drawn[1])
      return
    drawn = [from, to]
    list.style.paddingTop = `${tops[from]}px`
    list.style.paddingBottom = `${total - tops[to + 1]}px`
    list.innerHTML = days.slice(from, to + 1).map(dayHtml).join('')
  }

  // The handle: one step per month --------------------------------------------------------------

  let position = 0
  let chosen = null
  let placed = null
  let grab = null
  let follow
  let hide

  const span = () => index.clientHeight - HANDLE
  const yOf = share => HANDLE / 2 + share * span()

  function place(share) {
    position = share
    const month = chosen ?? Math.min(months.length - 1, Math.floor(share * months.length))
    handle.style.top = `${yOf(share)}px`
    bubble.style.top = `${yOf(share)}px`
    bubble.textContent = months[month].label
    handle.setAttribute('aria-valuemax', months.length)
    handle.setAttribute('aria-valuenow', months.length - month)
    handle.setAttribute('aria-valuetext', months[month].label)
    for (const year of index.querySelectorAll('.index__year'))
      year.classList.toggle('is-on', year.textContent === String(months[month].year))
  }

  /** Where the scroll is, in steps: the month at a line that goes from the top to the bottom of the screen. */
  function shareOf(top) {
    const max = scroller.scrollHeight - scroller.clientHeight
    const y = clamp(top + (top / max) * scroller.clientHeight - listTop(), 0, total)
    const i = at(months.map(month => month.top), y)
    const height = (months[i + 1]?.top ?? total) - months[i].top
    return (i + (y - months[i].top) / height) / months.length
  }

  /** A year has its label where it starts, unless its months take less room than the label. */
  function years() {
    index.querySelectorAll('.index__year').forEach(label => label.remove())
    const starts = months.map((month, i) => ({ year: month.year, i })).filter(({ year, i }) => months[i - 1]?.year !== year)
    starts.forEach(({ year, i }, n) => {
      const room = ((starts[n + 1]?.i ?? months.length) - i) / months.length * span()
      if (room < YEAR_ROOM)
        return
      const label = document.createElement('span')
      label.className = 'index__year'
      label.textContent = year
      label.style.top = `${yOf(i / months.length)}px`
      index.prepend(label)
    })
  }

  function go(month) {
    chosen = month
    scroller.scrollTop = month === 0 ? 0 : listTop() + months[month].top - MARGIN
    placed = scroller.scrollTop
    draw()
  }

  function show() {
    index.classList.add('is-visible')
    clearTimeout(hide)
    if (!options.has('immagine'))
      hide = setTimeout(() => !grab && document.activeElement !== handle && index.classList.remove('is-visible'), HIDE)
  }

  scroller.addEventListener('scroll', () => {
    draw()
    show()
    if (grab || (placed !== null && Math.abs(scroller.scrollTop - placed) < 1))
      return
    // Scrolled by hand: the handle follows the list again.
    placed = null
    chosen = null
    place(shareOf(scroller.scrollTop))
  })

  handle.addEventListener('pointerdown', (event) => {
    grab = { offset: event.clientY - handle.getBoundingClientRect().top - HANDLE / 2 }
    handle.setPointerCapture(event.pointerId)
    screen.classList.add('is-dragging')
    chosen = Math.min(months.length - 1, Math.floor(position * months.length))
    place(position)
    show()
  })

  handle.addEventListener('pointermove', (event) => {
    if (!grab)
      return
    const y = event.clientY - grab.offset - index.getBoundingClientRect().top
    const share = clamp((y - HANDLE / 2) / span(), 0, 1)
    const month = Math.min(months.length - 1, Math.floor(share * months.length))
    if (month !== chosen) {
      clearTimeout(follow)
      follow = setTimeout(go, FOLLOW, month)
    }
    chosen = month
    place(share)
  })

  function release() {
    if (!grab)
      return
    grab = null
    clearTimeout(follow)
    screen.classList.remove('is-dragging')
    go(chosen)
    show()
  }
  handle.addEventListener('pointerup', release)
  handle.addEventListener('pointercancel', release)

  handle.addEventListener('focus', show)
  handle.addEventListener('blur', show)
  handle.addEventListener('keydown', (event) => {
    const now = chosen ?? Math.min(months.length - 1, Math.floor(position * months.length))
    const next = { ArrowDown: now + 1, ArrowUp: now - 1, PageDown: now + 12, PageUp: now - 12, Home: 0, End: months.length - 1 }[event.key]
    if (next === undefined)
      return
    event.preventDefault()
    go(clamp(next, 0, months.length - 1))
    place(chosen / months.length)
    show()
  })

  // Options ---------------------------------------------------------------------------------------

  function theme(dark) {
    screen.classList.toggle('theme--dark', dark)
    screen.classList.toggle('theme--light', !dark)
  }
  const dark = options.has('immagine') ? options.get('tema') === 'scuro' : matchMedia('(prefers-color-scheme: dark)').matches
  document.body.classList.toggle('immagine', options.has('immagine'))
  if (options.has('larghezza'))
    screen.style.width = `${options.get('larghezza')}px`
  $('#scuro').checked = dark
  $('#scuro').addEventListener('change', event => theme(event.target.checked))
  document.querySelectorAll('[name=storico]').forEach(input => input.addEventListener('change', () => load(Number(input.value))))
  theme(dark)
  load(Number($('[name=storico]:checked').value))
}

const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Prototipo: indice dei mesi</title><style>${css}</style></head><body>
<div class="options"><label><input type="radio" name="storico" value="16"> 16 mesi</label><label><input type="radio" name="storico" value="74" checked> 6 anni</label><label><input type="radio" name="storico" value="180"> 15 anni</label><label><input type="checkbox" id="scuro"> Scuro</label></div>
<div class="screen theme">
  <div class="status">9:41</div>
  <div class="scroller">
    <h1>Movimenti</h1>
    <div class="search">${icon('magnifying-glass', { size: 20 })}Cerca nelle note e nelle categorie</div>
    <div class="filters"><span class="on">Tutti</span><span>Uscite</span><span>Entrate</span><span>Categoria ${icon('caret-down', { size: 12 })}</span><span>Pagamento ${icon('caret-down', { size: 12 })}</span></div>
    <div class="list"></div>
  </div>
  <div class="index">
    <span class="index__rail"></span>
    <span class="index__bubble" aria-hidden="true"></span>
    <div class="index__handle" role="slider" tabindex="0" aria-label="Vai al mese" aria-orientation="vertical" aria-valuemin="1">${icon('caret-up', { size: 10, regular: true })}${icon('caret-down', { size: 10, regular: true })}</div>
  </div>
  <span class="quick-add">${icon('minus', { size: 20, regular: true })}Uscita</span>
  ${nav('Movimenti')}
</div>
<script>(${prototype})(${JSON.stringify({ CATEGORIES, SALARY })})</script></body></html>`

fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'prototipo.html'), html)
console.log('ok', path.join(out, 'prototipo.html'), `${Math.round(html.length / 1024)} KB`)
