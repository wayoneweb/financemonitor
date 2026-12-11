import { Link, useNavigate } from 'react-router-dom';
import { IconBack, IconChevron } from './Icons';

/** Go back inside the app if there is history, otherwise to a sensible page. */
export function goBack(nav, fallback = '/') {
  if ((window.history.state?.idx ?? 0) > 0) nav(-1);
  else nav(fallback, { replace: true });
}

/**
 * Page header.
 *  - Mobile: sticky bar with back button.
 *  - Desktop: breadcrumb + large title with actions on the right (the global top bar sits above).
 */
export default function TopBar({ title, sub, back = false, backTo = '/', crumbs, action, children }) {
  const nav = useNavigate();
  return (
    <header className="ph">
      {back && (
        <button className="icon-btn ph-back" onClick={() => goBack(nav, backTo)} aria-label="Back">
          <IconBack />
        </button>
      )}
      <div className="ph-title">
        {crumbs && (
          <div className="crumb">
            {crumbs.map(([label, to], i) => (
              <span key={label} className="row" style={{ gap: 6 }}>
                {i > 0 && <IconChevron width={13} height={13} />}
                {to ? <Link to={to}>{label}</Link> : <span>{label}</span>}
              </span>
            ))}
          </div>
        )}
        {children || (
          <>
            <h1>{title}</h1>
            {sub && <div className="ph-sub">{sub}</div>}
          </>
        )}
      </div>
      {action && <div className="ph-actions">{action}</div>}
    </header>
  );
}

export function Loader() {
  return (
    <div className="loader">
      <div className="spinner" />
    </div>
  );
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      {Icon && (
        <div className="e-ic">
          <Icon />
        </div>
      )}
      {title && <div className="e-t">{title}</div>}
      <div className="small">{children}</div>
      {action && <div className="mt">{action}</div>}
    </div>
  );
}

/** KPI / stat card */
export function Kpi({ label, value, hint, icon: Icon, tone = '', iconTone = '', onClick }) {
  return (
    <div className={`kpi ${tone} ${onClick ? 'click' : ''}`} onClick={onClick}>
      <div className="k-top">
        <span className="k-label">{label}</span>
        {Icon && <span className={`ico sm ${iconTone}`}><Icon /></span>}
      </div>
      <div className="k-value">{value}</div>
      {hint && <div className="k-hint">{hint}</div>}
    </div>
  );
}
