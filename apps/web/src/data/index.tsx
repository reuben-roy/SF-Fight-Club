/**
 * Tournament store provider. Owns the reducer, persists it to localStorage,
 * and hands state + dispatch to the route entries.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import { HN_CAST, hnCastSchema } from "./hn-bouts.js";
import { readApi } from "./api.js";
import { HN_TOURNAMENT, type Tournament } from "./hn-tournament.js";
import {
  clearPersistedState,
  initialAppState,
  loadPersistedState,
  reduceAppState,
  resetRequested,
  savePersistedState,
  type AppAction,
  type AppState,
} from "./store.js";

export { HN_TOURNAMENT };

export interface AppStore {
  tournament: Tournament;
  state: AppState;
  hnCast: typeof HN_CAST;
  dispatch: (action: AppAction) => void;
}

const AppStoreContext = createContext<AppStore | null>(null);

function initState(): AppState {
  if (typeof window !== "undefined" && resetRequested(window.location.search)) {
    clearPersistedState();
    const fresh = initialAppState(HN_TOURNAMENT);
    savePersistedState(fresh);
    return fresh;
  }
  return loadPersistedState(HN_TOURNAMENT) ?? initialAppState(HN_TOURNAMENT);
}

export function AppStoreProvider({ children }: { children: ReactNode }): ReactElement {
  const [state, baseDispatch] = useReducer(
    (current: AppState, action: AppAction) => reduceAppState(current, action, HN_TOURNAMENT),
    undefined,
    initState,
  );

  const [hnCast, setHnCast] = useState(HN_CAST);
  useEffect(() => {
    let active = true;
    void readApi("/api/hn-cast", hnCastSchema).then((cast) => {
      if (active) setHnCast(cast);
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    savePersistedState(state);
  }, [state]);

  const value = useMemo<AppStore>(
    () => ({
      // The card shows the real frozen build hash once the API has served it.
      tournament: { ...HN_TOURNAMENT, buildHash: hnCast.buildHash ?? null },
      state, hnCast, dispatch: baseDispatch,
    }),
    [state, hnCast],
  );
  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useAppStore(): AppStore {
  const value = useContext(AppStoreContext);
  if (!value) throw new Error("useAppStore must be used inside AppStoreProvider");
  return value;
}
