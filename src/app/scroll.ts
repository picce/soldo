import type { RouterScrollBehavior } from 'vue-router'

/** Longest wait for a page to grow tall enough to restore its scroll, in milliseconds. */
export const SCROLL_WAIT = 500

let restoring: Promise<void> = Promise.resolve()

/**
 * Resolves once the page is tall enough to scroll down to `top`, or after `timeout`: the
 * rows of a list come from IndexedDB a moment after the page is drawn. A timer and not
 * `requestAnimationFrame`: a page transition waits for this, and no frame runs meanwhile.
 */
export function whenScrollable(top: number, timeout = SCROLL_WAIT): Promise<void> {
  return new Promise((resolve) => {
    const start = performance.now()
    function check() {
      const room = document.documentElement.scrollHeight - window.innerHeight
      if (room >= top || performance.now() - start >= timeout)
        resolve()
      else
        setTimeout(check, 16)
    }
    check()
  })
}

/**
 * Scroll of the router: back to a page, the position it had (Movimenti returns to the row
 * that was opened); a new page starts from the top. A page with `meta.keepScroll` stays where
 * it is when only its query changes (the month of the Statistics); elsewhere the query can be
 * another step of the page (the import), which starts from the top.
 */
export const restoreScroll: RouterScrollBehavior = (to, from, saved) => {
  if (!saved) {
    restoring = Promise.resolve()
    return to.meta.keepScroll && to.path === from.path
      ? false
      : { top: 0 }
  }
  restoring = whenScrollable(saved.top)
  return restoring.then(() => saved)
}

/** Settles when the last navigation has its scroll back: page transitions wait for it. */
export function scrollRestored(): Promise<void> {
  return restoring
}
