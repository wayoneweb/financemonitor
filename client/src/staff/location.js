/** Geolocation helpers for the staff app. Location runs while on duty (disclosed on screen). */

export function getPosition(opts = {}) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 8000, ...opts }
    );
  });
}

export async function permissionState() {
  try {
    return (await navigator.permissions.query({ name: 'geolocation' })).state; // granted | prompt | denied
  } catch {
    return 'prompt';
  }
}

function metres(a, b) {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Continuously watch the device location and `send` it: at least every `minMs`,
 * or sooner if the staff member moved more than `minMeters`. Returns a stop fn.
 * Works while the app is open/foreground (PWA limitation: pauses when the phone
 * is locked or the app is closed).
 */
export function startWatch(send, { minMs = 15000, minMeters = 25 } = {}) {
  if (!navigator.geolocation) return () => {};
  let last = null;
  let lastT = 0;
  const push = (pos) => {
    last = pos;
    lastT = Date.now();
    send(pos).catch(() => {});
  };
  // one immediate fix
  getPosition().then((p) => p && push(p));
  const id = navigator.geolocation.watchPosition(
    (p) => {
      const pos = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) };
      const moved = !last || metres(last, pos) >= minMeters;
      if (Date.now() - lastT >= minMs || moved) push(pos);
    },
    () => {},
    { enableHighAccuracy: true, maximumAge: 8000, timeout: 20000 }
  );
  // safety heartbeat in case watch goes quiet while stationary
  const beat = setInterval(() => getPosition().then((p) => p && Date.now() - lastT >= minMs && push(p)), minMs);
  return () => {
    navigator.geolocation.clearWatch(id);
    clearInterval(beat);
  };
}
