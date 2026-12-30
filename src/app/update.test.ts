import { afterEach, describe, expect, it, vi } from 'vitest'
import { waitingVersion } from './update'

/** A registration whose waiting worker does `answer` with the port it receives. */
function stubWaiting(answer?: (port: MessagePort) => void) {
  const postMessage = vi.fn((_message: unknown, [port]: MessagePort[]) => answer?.(port!))
  vi.stubGlobal('navigator', {
    serviceWorker: {
      getRegistration: async () => ({
        waiting: answer
          ? { postMessage }
          : null,
      }),
    },
  })
  return postMessage
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('waitingVersion', () => {
  it('asks the waiting worker', async () => {
    const postMessage = stubWaiting(port => port.postMessage('0.17.0'))
    expect(await waitingVersion()).toBe('0.17.0')
    expect(postMessage).toHaveBeenCalledWith({ type: 'GET_VERSION' }, expect.anything())
  })

  it('knows nothing when no worker waits', async () => {
    stubWaiting()
    expect(await waitingVersion()).toBeUndefined()
  })

  it('gives up on a worker that does not answer', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    stubWaiting(() => {})
    const version = waitingVersion()
    await vi.advanceTimersByTimeAsync(2000)
    expect(await version).toBeUndefined()
  })
})
