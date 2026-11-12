import { describe, expect, it } from 'vitest';
import { MAX_FRAME_DT_MS, createFrameLoop, type FrameHost } from '@/lib/cinema/frame';

/** A browser stand-in whose frames are run by hand. */
function fakeHost() {
  let nextHandle = 1;
  let clock = 0;
  const queue = new Map<number, (time: number) => void>();
  const listeners = new Set<() => void>();
  const doc = {
    hidden: false,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  };
  const host: FrameHost = {
    requestAnimationFrame(callback) {
      const handle = nextHandle;
      nextHandle += 1;
      queue.set(handle, callback);
      return handle;
    },
    cancelAnimationFrame(handle) {
      queue.delete(handle);
    },
    now: () => clock,
    // The loop only reads `hidden` and adds or removes one listener.
    document: doc as unknown as FrameHost['document'],
  };
  return {
    host,
    pending: () => queue.size,
    listeners: () => listeners.size,
    /** Runs the frames that are queued now, at `time`. */
    frame(time: number) {
      clock = time;
      const callbacks = Array.from(queue.values());
      queue.clear();
      for (const callback of callbacks) callback(time);
    },
    setHidden(hidden: boolean) {
      doc.hidden = hidden;
      for (const listener of Array.from(listeners)) listener();
    },
  };
}

describe('the shared frame loop', () => {
  it('asks for no frames until something subscribes, and stops when nothing is left', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    expect(loop.running).toBe(false);
    expect(browser.pending()).toBe(0);

    const stopA = loop.subscribe(() => undefined);
    const stopB = loop.subscribe(() => undefined);
    expect(loop.size).toBe(2);
    expect(browser.pending()).toBe(1);

    browser.frame(16);
    expect(browser.pending()).toBe(1);

    stopA();
    expect(loop.running).toBe(true);
    stopB();
    expect(loop.running).toBe(false);
    expect(browser.pending()).toBe(0);
    expect(loop.size).toBe(0);
  });

  it('uses one requestAnimationFrame for any number of subscribers', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    for (let index = 0; index < 5; index += 1) loop.subscribe(() => undefined);
    expect(browser.pending()).toBe(1);
  });

  it('runs measure, then update, then render', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    const order: string[] = [];
    loop.subscribe(() => order.push('render'), 'render');
    loop.subscribe(() => order.push('update'));
    loop.subscribe(() => order.push('measure'), 'measure');
    browser.frame(16);
    expect(order).toEqual(['measure', 'update', 'render']);
  });

  it('runs a callback subscribed during an earlier pass in the same frame', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    const order: string[] = [];
    loop.subscribe(() => {
      order.push('measure');
      if (order.length === 1) loop.subscribe(() => order.push('render'), 'render');
    }, 'measure');
    browser.frame(16);
    expect(order).toEqual(['measure', 'render']);
  });

  it('lets a callback unsubscribe itself, and skips one removed earlier in the frame', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    let runs = 0;
    let stopSecond: () => void = () => undefined;
    const stopFirst = loop.subscribe(() => {
      runs += 1;
      stopFirst();
      stopSecond();
    });
    stopSecond = loop.subscribe(() => {
      runs += 100;
    });
    browser.frame(16);
    expect(runs).toBe(1);
    expect(loop.running).toBe(false);
  });

  it('passes the time since the last frame, capped after a pause', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    const steps: number[] = [];
    loop.subscribe((_time, dt) => steps.push(dt));
    browser.frame(1000);
    browser.frame(1016);
    browser.frame(1024);
    browser.frame(9000);
    expect(steps[0]).toBeCloseTo(1000 / 60, 6);
    expect(steps[1]).toBe(16);
    expect(steps[2]).toBe(8);
    expect(steps[3]).toBe(MAX_FRAME_DT_MS);
  });

  it('stops while the tab is hidden and starts again when it is shown', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    const steps: number[] = [];
    loop.subscribe((_time, dt) => steps.push(dt));
    expect(browser.listeners()).toBe(1);
    browser.frame(16);

    browser.setHidden(true);
    expect(loop.running).toBe(false);
    expect(browser.pending()).toBe(0);

    browser.setHidden(false);
    expect(loop.running).toBe(true);
    browser.frame(60_000);
    // The first frame back is an ordinary step, not a minute long.
    expect(steps[1]).toBeCloseTo(1000 / 60, 6);
  });

  it('does not start while hidden, and listens for visibility only while it has subscribers', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    browser.setHidden(true);
    const stop = loop.subscribe(() => undefined);
    expect(loop.running).toBe(false);
    expect(browser.listeners()).toBe(1);
    stop();
    expect(browser.listeners()).toBe(0);
  });

  it('records how long subscribers took', () => {
    const browser = fakeHost();
    const loop = createFrameLoop(browser.host);
    loop.subscribe(() => undefined);
    browser.frame(16);
    browser.frame(32);
    expect(loop.stats.frames).toBe(2);
    expect(loop.stats.measuredFrames).toBe(2);
    loop.resetStats();
    expect(loop.stats.measuredFrames).toBe(0);
    expect(loop.stats.frames).toBe(2);
  });
});
