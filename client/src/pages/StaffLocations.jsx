import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useApp } from '../AppContext';
import TopBar, { Loader, Empty, Kpi } from '../components/TopBar';
import MapView from '../components/MapView';
import { Initials } from '../components/CategoryIcon';
import { IconClock, IconUsers, IconAlert, IconBack } from '../components/Icons';
import { fmtAgo, fmtTime } from '../format';

export default function StaffLocations() {
  const { notify } = useApp();
  const [data, setData] = useState(null);
  const [focus, setFocus] = useState(null);
  const [track, setTrack] = useState(null); // { id, name, points }
  const timer = useRef();

  const load = () => api('/staff-locations/live').then(setData).catch((e) => notify(e.message, 'error'));
  useEffect(() => {
    load();
    timer.current = setInterval(() => !track && load(), 15000);
    return () => clearInterval(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track]);

  const showRoute = async (s) => {
    try {
      const d = await api(`/staff/${s.id}/locations`);
      if (!d.points.length) return notify('No location points for today yet', 'error');
      setTrack({ id: s.id, name: s.name, points: d.points });
    } catch (e) {
      notify(e.message, 'error');
    }
  };

  if (!data) return (<><TopBar title="Staff locations" sub="Live location of staff on duty" /><Loader /></>);

  const now = data.server_now;
  const located = data.items.filter((s) => s.lat != null);
  const onDuty = data.items.filter((s) => s.on_duty);
  const markers = located.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, accuracy: s.accuracy, active: s.on_duty, label: `<b>${s.name}</b><br>${s.on_duty ? 'On duty' : 'Off duty'} · ${fmtAgo(s.located_at, now)}` }));

  const trackPath = track ? track.points.map((p) => [p.lat, p.lng]) : null;
  const trackMarkers = track
    ? [
        { id: 'start', lat: track.points[0].lat, lng: track.points[0].lng, active: false, label: `Start · ${fmtTime(track.points[0].at)}` },
        { id: 'end', lat: track.points.at(-1).lat, lng: track.points.at(-1).lng, active: true, label: `Latest · ${fmtTime(track.points.at(-1).at)}` },
      ]
    : [];

  return (
    <>
      <TopBar title="Staff locations" sub={track ? `Route today · ${track.name}` : 'Live location of staff on duty'} action={<button className="btn ghost sm" onClick={load}>Refresh</button>} />
      <div className="grid g3 mb">
        <Kpi tone="green" label="On duty now" value={onDuty.length} hint="Checked in, not out" icon={IconClock} />
        <Kpi label="With location" value={located.length} hint="Have a recent pin" icon={IconUsers} />
        <Kpi label="No location" value={data.items.length - located.length} hint="App not open / off duty" icon={IconAlert} />
      </div>

      <div className="layout-2-1">
        <div className="card" style={{ padding: 8 }}>
          {track ? (
            <>
              <div className="row between" style={{ padding: '6px 8px 10px' }}>
                <button className="btn ghost sm" onClick={() => setTrack(null)}><IconBack /> Back to live</button>
                <span className="small muted">{track.points.length} points · {fmtTime(track.points[0].at)} – {fmtTime(track.points.at(-1).at)}</span>
              </div>
              <MapView markers={trackMarkers} path={trackPath} height={440} />
            </>
          ) : located.length ? (
            <MapView markers={markers} height={460} focus={focus} />
          ) : (
            <Empty icon={IconUsers} title="No live locations">Staff appear here once they are on duty with the app open.</Empty>
          )}
        </div>
        <div className="card">
          <div className="card-h"><h3>Staff</h3><span className="sub">On duty</span></div>
          <div className="list">
            {data.items.map((s) => (
              <div key={s.id} className="li">
                <Initials name={s.name} size="sm" />
                <div className="grow" style={{ cursor: s.lat != null ? 'pointer' : 'default' }} onClick={() => s.lat != null && (setTrack(null), setFocus({ lat: s.lat, lng: s.lng }))}>
                  <div className="li-t">{s.name}</div>
                  <div className="li-s">
                    {s.on_duty ? <span className="in bold">On duty</span> : 'Off duty'}
                    {s.lat != null ? ` · seen ${fmtAgo(s.located_at, now)}` : ' · no location'}
                  </div>
                </div>
                {s.lat != null && <button className="btn ghost sm" onClick={() => showRoute(s)}>Route</button>}
              </div>
            ))}
          </div>
          <div className="card-f xs muted">
            Location is recorded while a staff member is checked in and the app is open; it stops at check-out. “Route” shows everywhere they went today.
          </div>
        </div>
      </div>
    </>
  );
}
