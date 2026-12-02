/**
 * How tabs tell each other that a wall was saved or deleted, so a tab showing an older
 * copy can say so before its user edits it (B2). The check that actually protects the data
 * is in `DocRepository.save`; this only makes the news arrive sooner.
 *
 * BroadcastChannel where there is one. Otherwise a `localStorage` key: writing it fires a
 * `storage` event in every other tab of the origin. Neither delivers to the tab that sent.
 */
import type { DocId } from '../doc/types';

export type TabMessage =
  | { readonly type: 'saved'; readonly id: DocId; readonly rev: number; readonly session: string }
  | { readonly type: 'removed'; readonly id: DocId; readonly session: string };

export interface TabChannel {
  post(message: TabMessage): void;
  /** Calls `listener` with each message from another tab. Returns a function that stops it. */
  subscribe(listener: (message: TabMessage) => void): () => void;
  close(): void;
}

export const TAB_CHANNEL_NAME = 'salon:walls';

export function isTabMessage(value: unknown): value is TabMessage {
  if (typeof value !== 'object' || value === null) return false;
  const { type, id, rev, session } = value as Record<string, unknown>;
  if (typeof id !== 'string' || typeof session !== 'string') return false;
  return type === 'removed' || (type === 'saved' && typeof rev === 'number');
}

/** The parts of the page a channel is built from. All optional: with none, the channel does nothing. */
export interface TabChannelEnv {
  BroadcastChannel?: typeof BroadcastChannel | undefined;
  storage?: Pick<Storage, 'setItem'> | null | undefined;
  /** The window, for `storage` events. */
  events?: Pick<Window, 'addEventListener' | 'removeEventListener'> | undefined;
}

export function createTabChannel(env: TabChannelEnv, name = TAB_CHANNEL_NAME): TabChannel {
  const listeners = new Set<(message: TabMessage) => void>();
  const deliver = (data: unknown): void => {
    if (!isTabMessage(data)) return;
    for (const listener of [...listeners]) listener(data);
  };

  if (env.BroadcastChannel !== undefined) {
    try {
      const channel = new env.BroadcastChannel(name);
      channel.onmessage = (event: MessageEvent<unknown>) => deliver(event.data);
      return {
        post(message) {
          try {
            channel.postMessage(message);
          } catch {
            // A closed channel. The save check still protects the wall.
          }
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        close: () => channel.close(),
      };
    } catch {
      // Refused (some sandboxed pages): fall through to storage events.
    }
  }

  const { storage, events } = env;
  let sent = 0;
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== name || event.newValue === null) return;
    try {
      deliver((JSON.parse(event.newValue) as { message?: unknown }).message);
    } catch {
      // Not ours.
    }
  };
  events?.addEventListener('storage', onStorage);
  return {
    post(message) {
      try {
        // `n` makes each value differ from the last, or a repeat would fire no event.
        storage?.setItem(name, JSON.stringify({ n: `${message.session}:${++sent}`, message }));
      } catch {
        // No storage, no news. The save check still protects the wall.
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close: () => events?.removeEventListener('storage', onStorage),
  };
}
