import { describe, expect, it } from 'vitest';
import { newDocId } from '../doc/ids';
import { createTabChannel, isTabMessage, TAB_CHANNEL_NAME, type TabChannelEnv, type TabMessage } from './tabChannel';

const id = newDocId(() => 'wall');
const saved: TabMessage = { type: 'saved', id, rev: 4, session: 'tab-1' };
const removed: TabMessage = { type: 'removed', id, session: 'tab-1' };

/** Two "tabs" joined by a pretend BroadcastChannel: a post reaches every other instance of the same name. */
function broadcastWorld(): typeof BroadcastChannel {
  const all: FakeChannel[] = [];
  class FakeChannel {
    onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
    closed = false;
    constructor(readonly name: string) {
      all.push(this);
    }
    postMessage(data: unknown): void {
      if (this.closed) throw new Error('closed');
      for (const other of all) {
        if (other !== this && !other.closed && other.name === this.name) other.onmessage?.({ data: structuredClone(data) } as MessageEvent<unknown>);
      }
    }
    close(): void {
      this.closed = true;
    }
  }
  return FakeChannel as unknown as typeof BroadcastChannel;
}

/** Two "tabs" sharing a pretend localStorage: a write fires a storage event in every other window. */
function storageWorld(): () => TabChannelEnv {
  const windows: Array<Set<(e: StorageEvent) => void>> = [];
  return () => {
    const mine = new Set<(e: StorageEvent) => void>();
    windows.push(mine);
    return {
      storage: {
        setItem(key: string, value: string) {
          for (const other of windows) {
            if (other !== mine) for (const listener of [...other]) listener({ key, newValue: value } as StorageEvent);
          }
        },
      },
      events: {
        addEventListener: (_type: string, listener: unknown) => void mine.add(listener as (e: StorageEvent) => void),
        removeEventListener: (_type: string, listener: unknown) => void mine.delete(listener as (e: StorageEvent) => void),
      } as TabChannelEnv['events'],
    };
  };
}

describe('tab channel over BroadcastChannel', () => {
  it('delivers to the other tab and not to the sender', () => {
    const BC = broadcastWorld();
    const a = createTabChannel({ BroadcastChannel: BC });
    const b = createTabChannel({ BroadcastChannel: BC });
    const atA: TabMessage[] = [];
    const atB: TabMessage[] = [];
    a.subscribe((m) => atA.push(m));
    const stop = b.subscribe((m) => atB.push(m));

    a.post(saved);
    a.post(removed);
    expect(atB).toEqual([saved, removed]);
    expect(atA).toEqual([]);

    stop();
    a.post(saved);
    expect(atB).toHaveLength(2);
  });

  it('ignores anything that is not one of its messages, and a post after close', () => {
    const BC = broadcastWorld();
    const a = createTabChannel({ BroadcastChannel: BC });
    const b = createTabChannel({ BroadcastChannel: BC });
    const atB: TabMessage[] = [];
    b.subscribe((m) => atB.push(m));
    a.post({ type: 'saved', id, session: 'x' } as unknown as TabMessage);
    a.post('hello' as unknown as TabMessage);
    expect(atB).toEqual([]);
    a.close();
    expect(() => a.post(saved)).not.toThrow();
  });
});

describe('tab channel over storage events, where there is no BroadcastChannel', () => {
  it('delivers to the other tab and not to the sender', () => {
    const env = storageWorld();
    const a = createTabChannel(env());
    const b = createTabChannel(env());
    const atA: TabMessage[] = [];
    const atB: TabMessage[] = [];
    a.subscribe((m) => atA.push(m));
    b.subscribe((m) => atB.push(m));

    a.post(saved);
    // The same message twice is two events: each write differs from the last.
    a.post(saved);
    b.post(removed);
    expect(atB).toEqual([saved, saved]);
    expect(atA).toEqual([removed]);

    b.close();
    a.post(saved);
    expect(atB).toHaveLength(2);
  });

  it('is what a BroadcastChannel that cannot be made falls back to', () => {
    const env = storageWorld();
    class Refuses {
      constructor() {
        throw new Error('not allowed here');
      }
    }
    const a = createTabChannel({ ...env(), BroadcastChannel: Refuses as unknown as typeof BroadcastChannel });
    const b = createTabChannel(env());
    const atB: TabMessage[] = [];
    b.subscribe((m) => atB.push(m));
    a.post(saved);
    expect(atB).toEqual([saved]);
  });

  it('ignores other keys, removals and junk, and storage that throws', () => {
    const listeners = new Set<(e: StorageEvent) => void>();
    const channel = createTabChannel({
      storage: {
        setItem: () => {
          throw new Error('quota');
        },
      },
      events: {
        addEventListener: (_t: string, l: unknown) => void listeners.add(l as (e: StorageEvent) => void),
        removeEventListener: () => undefined,
      } as TabChannelEnv['events'],
    });
    const got: TabMessage[] = [];
    channel.subscribe((m) => got.push(m));
    const fire = (key: string | null, newValue: string | null): void => listeners.forEach((l) => l({ key, newValue } as StorageEvent));
    fire('something-else', JSON.stringify({ message: saved }));
    fire(TAB_CHANNEL_NAME, null);
    fire(TAB_CHANNEL_NAME, '{not json');
    fire(TAB_CHANNEL_NAME, JSON.stringify({ message: { type: 'nonsense' } }));
    expect(got).toEqual([]);
    fire(TAB_CHANNEL_NAME, JSON.stringify({ message: saved }));
    expect(got).toEqual([saved]);
    expect(() => channel.post(saved)).not.toThrow();
  });

  it('does nothing at all with nothing to build on', () => {
    const channel = createTabChannel({});
    expect(() => {
      channel.post(saved);
      channel.subscribe(() => undefined)();
      channel.close();
    }).not.toThrow();
  });
});

describe('isTabMessage', () => {
  it('accepts the two messages and nothing else', () => {
    expect(isTabMessage(saved)).toBe(true);
    expect(isTabMessage(removed)).toBe(true);
    expect(isTabMessage(null)).toBe(false);
    expect(isTabMessage({ type: 'saved', id, session: 's', rev: '4' })).toBe(false);
    expect(isTabMessage({ type: 'removed', id: 4, session: 's' })).toBe(false);
  });
});
