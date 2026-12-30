/** How long a waiting worker has to answer: it may have to start first. */
const ANSWER_TIMEOUT = 2000

/**
 * The version that «Aggiorna» installs, asked to the new service worker that waits
 * (/sw-version.js, written by build-info.ts): right without network too. `undefined` when no
 * worker waits, or it does not answer.
 */
export async function waitingVersion(): Promise<string | undefined> {
  const registration = await navigator.serviceWorker.getRegistration()
  const worker = registration?.waiting
  if (!worker)
    return undefined
  const { port1, port2 } = new MessageChannel()
  const answer = new Promise<string | undefined>((resolve) => {
    port1.onmessage = event => resolve(String(event.data))
    setTimeout(resolve, ANSWER_TIMEOUT)
  })
  worker.postMessage({ type: 'GET_VERSION' }, [port2])
  const version = await answer
  port1.close()
  return version
}
