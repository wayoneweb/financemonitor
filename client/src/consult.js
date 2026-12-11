import { useEffect, useRef, useState } from 'react';

/**
 * Live consultation timer state, kept in sync with the server.
 * fetcher() must return the session object from the API (with server_now).
 */
export function useLiveSession(fetcher, deps = [], pollMs = 4000) {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [, force] = useState(0);
  const offset = useRef(0); // serverNow - clientNow (ms)

  const accept = (s) => {
    offset.current = Date.parse(s.server_now) - Date.now();
    s._fetchedAt = Date.now();
    setSession(s);
  };

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetcher()
        .then((s) => alive && (accept(s), setError('')))
        .catch((e) => alive && setError(e.message));
    load();
    const poll = setInterval(load, pollMs);
    const tick = setInterval(() => force((n) => n + 1), 250);
    return () => {
      alive = false;
      clearInterval(poll);
      clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  let live = null;
  if (session) {
    // advance elapsed time locally between polls
    const drift = session.status === 'running' ? Math.floor((Date.now() - session._fetchedAt) / 1000) : 0;
    const elapsed = session.elapsed_seconds + drift;
    const planned = session.planned_minutes ? session.planned_minutes * 60 : null;
    const block = Math.max(1, session.rate_minutes) * 60;
    const billable = planned ? Math.max(elapsed, planned) : elapsed;
    const blocks = billable > 0 ? Math.ceil(billable / block) : 0;
    live = {
      ...session,
      elapsed,
      remaining: planned != null ? planned - elapsed : null,
      planned,
      blocks,
      charge: session.status === 'finished' ? session.final_amount ?? session.charge : Math.round(blocks * session.rate_amount * 100) / 100,
      progress: planned ? Math.min(1, elapsed / planned) : (elapsed % block) / block,
    };
  }
  return { live, setSession: accept, error };
}

/** Short beep using Web Audio (no files needed). */
export function beep(times = 3) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    for (let i = 0; i < times; i++) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      o.connect(g);
      g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.35;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.start(t);
      o.stop(t + 0.26);
    }
  } catch {
    /* audio not available */
  }
}
