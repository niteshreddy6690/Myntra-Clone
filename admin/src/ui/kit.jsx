import { useCallback, useEffect, useRef, useState } from "react";
import { request } from "../utils/api/axios";
import LocalStorageService from "../utils/api/localStorage";

// ---------- Formatting ----------

const rupeeFormat = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const Money = ({ value, minor }) => {
  const amount = minor !== undefined ? (minor || 0) / 100 : Number(value || 0);
  const [whole, paise] = rupeeFormat.format(amount).split(".");
  return (
    <span className="money">
      {`₹${whole}`}
      <span className="paise">{`.${paise}`}</span>
    </span>
  );
};

export const formatDate = (date) =>
  (date ? new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");
export const formatDateTime = (date) =>
  (date ? new Date(date).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "-");

export const errorText = (error) =>
  error?.response?.data?.message || (error?.response ? "The server rejected the request." : "Can't reach the server. Check that it is running.");

// Rupee input to whole paise; undefined when left blank.
export const toMinor = (value) => (value === "" || value === undefined || value === null ? undefined : Math.round(Number(value) * 100));
export const fromMinor = (minor) => (minor === undefined || minor === null ? "" : (minor / 100).toFixed(2));

// ---------- Session ----------

const decode = (token) => {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
};

// Reads the signed-in admin from the stored tokens. The server re-checks the role on every request.
export const getSession = () => {
  const refresh = LocalStorageService.getRefreshToken();
  const claims = refresh && decode(refresh);
  if (!claims || !claims.exp || claims.exp * 1000 < Date.now()) return null;
  return { id: claims.id, role: claims.role, email: claims.email };
};

export const signOut = async () => {
  const refreshToken = LocalStorageService.getRefreshToken();
  try {
    if (refreshToken) await request.post("/auth/logout", { refreshToken });
  } finally {
    LocalStorageService.clearToken();
    window.localStorage.removeItem("adminName");
  }
};

// ---------- Data loading ----------

// Fetches a URL and tracks loading, error and total count. Ignores responses that arrive late.
export const useApi = (url) => {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(url), total: null });
  const latest = useRef(0);
  const load = useCallback(async () => {
    if (!url) return;
    const call = ++latest.current;
    setState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const response = await request.get(url);
      if (call !== latest.current) return;
      const total = response.headers?.["x-total-count"];
      setState({ data: response.data, error: null, loading: false, total: total ? Number(total) : null });
    } catch (error) {
      if (call !== latest.current) return;
      setState((prev) => ({ ...prev, loading: false, error: errorText(error) }));
    }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
};

// ---------- Layout pieces ----------

export const PageHeader = ({ title, description, children }) => (
  <header className="page-header">
    <div>
      <h1>{title}</h1>
      {description ? <p>{description}</p> : null}
    </div>
    {children ? <div className="page-actions">{children}</div> : null}
  </header>
);

export const Panel = ({ title, actions, children, bodyless }) => (
  <section className="panel">
    {title ? (
      <div className="panel-head">
        <h2>{title}</h2>
        {actions || null}
      </div>
    ) : null}
    {bodyless ? children : <div className="panel-body">{children}</div>}
  </section>
);

export const Notice = ({ message, tone = "info" }) =>
  (message ? <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : "status"}>{message}</div> : null);

export const Loading = ({ label = "Loading" }) => (
  <div aria-busy="true" aria-label={label}>
    <div className="loading-row" />
    <div className="loading-row" />
    <div className="loading-row" />
  </div>
);

export const EmptyState = ({ title, children, action }) => (
  <div className="state">
    <h3>{title}</h3>
    {children ? <p>{children}</p> : null}
    {action || null}
  </div>
);

export const ErrorState = ({ message, onRetry }) => (
  <div className="state state-error" role="alert">
    <h3>Couldn't load this</h3>
    <p>{message}</p>
    {onRetry ? <button type="button" className="btn" onClick={onRetry}>Try again</button> : null}
  </div>
);

// Renders loading, error or empty states, otherwise the children.
export const DataState = ({ api, isEmpty, empty, children }) => {
  if (api.loading && !api.data) return <Loading />;
  if (api.error && !api.data) return <ErrorState message={api.error} onRetry={api.reload} />;
  if (isEmpty) return empty;
  return children;
};

const STATUS_TONES = {
  ordered: "info", packed: "warning", shipped: "info", delivered: "success", cancelled: "danger",
  requested: "warning", approved: "info", rejected: "danger", received: "success",
  pending: "warning", processed: "success", failed: "danger", manual: "warning",
  active: "success", disabled: "neutral", live: "accent", scheduled: "info", ended: "neutral",
};

export const StatusChip = ({ status, label }) => (
  <span className={`chip chip-${STATUS_TONES[status] || "neutral"}`}>{label || status}</span>
);

export const Pager = ({ page, pageSize, total, onPage }) => {
  if (!total || total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  return (
    <nav className="pager" aria-label="Pages">
      <span>{`Page ${page} of ${pages}, ${total} total`}</span>
      <span className="page-actions">
        <button type="button" className="btn btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
        <button type="button" className="btn btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
      </span>
    </nav>
  );
};

export const Field = ({ label, children, hint }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint ? <small className="hint">{hint}</small> : null}
  </label>
);

// Side panel for details. Closes with Escape, the close button, or a click outside.
export const Drawer = ({ title, onClose, children }) => {
  const closeRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [onClose]);
  return (
    <>
      <button type="button" className="drawer-scrim" aria-label="Close panel" tabIndex={-1} onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="drawer-head">
          <h2>{title}</h2>
          <button ref={closeRef} type="button" className="btn btn-quiet btn-sm" onClick={onClose}>Close</button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
};
