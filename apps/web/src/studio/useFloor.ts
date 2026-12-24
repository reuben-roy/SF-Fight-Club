import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { readApi } from "../data/api.js";
import { hostView, room, type HostView, type Room, type Prompt } from "./ballots.js";

export async function networks() {
  const { addresses } = await readApi("/api/studio", z.object({ addresses: z.array(z.string()) }));
  return addresses;
}

export function createRoom(info: Prompt, address: string) {
  return readApi("/api/studio", room, { type: "create", prompt: info, address });
}

export function closeRoom(session: Room) {
  return readApi("/api/studio", z.object({ closed: z.literal(true) }), { type: "close", key: session.key, bout: session.bout });
}
export const failure = (e: unknown) => e instanceof Error ? e.message : "The room is unavailable.";

export function useFloor(session: Room | undefined) {
  const key = session?.key;
  const bout = session?.bout;
  const [latest, setView] = useState<{ key: string; view: HostView }>();
  const [lost, setLost] = useState("");
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const version = useRef(0);
  useEffect(() => {
    setLost(""); warn("");
    if (!key) return;
    let live = true;
    let timer = 0;
    async function tick() {
      const token = version.current;
      try {
        const fresh = await readApi("/api/studio", hostView, { type: "read", key, bout });
        if (live && version.current === token && key && !active.current) {
          setView({ key, view: fresh });
          setLost("");
        }
      } catch (e) { if (live && version.current === token) setLost(failure(e)); }
      if (live) timer = window.setTimeout(tick, 1200);
    }
    void tick();
    return () => { live = false; window.clearTimeout(timer); };
  }, [key,bout]);
  const send = useCallback(async (action: object) => {
    if (!key || active.current) return null;
    active.current = true;
    version.current++;
    warn(""); setBusy(true);
    try {
      const view = await readApi("/api/studio", hostView, { key, bout, ...action });
      setView({ key, view }); setLost("");
      return view;
    } catch (e) { warn(failure(e)); return null; }
    finally { active.current = false; version.current++; setBusy(false); }
  }, [key,bout]);
  return { view: latest?.key === key ? latest?.view ?? null : null, busy, send, lost, error };
}
