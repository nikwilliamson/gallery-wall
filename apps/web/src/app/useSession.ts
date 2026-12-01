import { useEffect } from 'react';
import { useStore } from 'zustand';
import { sessionStore, startSession, type SessionState } from './session';

/** Starts the planner session on first use and subscribes to a slice of its state. */
export function useSession<T>(selector: (state: SessionState) => T): T {
  useEffect(() => {
    void startSession();
  }, []);
  return useStore(sessionStore, selector);
}
