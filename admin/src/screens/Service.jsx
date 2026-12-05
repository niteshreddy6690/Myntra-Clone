import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { request } from "../utils/api/axios";
import {
  DataState, Drawer, EmptyState, Money, Notice, PageHeader, Panel, StatusChip, errorText, formatDateTime, useApi,
} from "../ui/kit";

const noteSchema = z.string().trim().max(500, "Keep the note under 500 characters");

const StatusTabs = ({ value, options, onChange }) => (
  <div className="tabs" role="group" aria-label="Filter by status">
    {options.map(([v, label]) => (
      <button key={label} type="button" className={`tab${value === v ? " active" : ""}`} aria-pressed={value === v}
        onClick={() => onChange(v)}>{label}</button>
    ))}
  </div>
);

const useStatusParam = (fallback) => {
  const [params, setParams] = useSearchParams();
  const status = params.has("status") ? params.get("status") : fallback;
  return [status, (v) => setParams({ status: v })];
};

// ---------- Returns ----------

const ReturnDrawer = ({ ret, onClose, onDone }) => {
  const [note, setNote] = useState("");
  const [restock, setRestock] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const open = ["requested", "approved"].includes(ret.status);

  const act = async (action) => {
    const parsed = noteSchema.safeParse(note);
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    if (action === "reject" && !parsed.data) { setError("Add a note telling the customer why the return was rejected."); return; }
    setBusy(true);
    setError("");
    try {
      const body = { action, adminNote: parsed.data || undefined };
      if (action === "receive") body.restock = Object.fromEntries(ret.items.map((i) => [i.orderItemId, Boolean(restock[i.orderItemId])]));
      await request.put(`/admin/returns/${ret._id}`, body);
      onDone(action === "receive" ? "Marked received. The refund has started." : `Return ${action === "approve" ? "approved" : "rejected"}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer title="Return request" onClose={onClose}>
      <div className="stack">
        <div className="row-between">
          <StatusChip status={ret.status} />
          <Link to={`/orders?id=${ret.orderId}`} className="hint">View order</Link>
        </div>
        <dl className="facts">
          <dt>Requested</dt><dd>{formatDateTime(ret.createdAt)}</dd>
          {ret.comment ? <><dt>Customer said</dt><dd>{`"${ret.comment}"`}</dd></> : null}
          {ret.adminNote ? <><dt>Your note</dt><dd>{ret.adminNote}</dd></> : null}
        </dl>
        <section>
          <h3 className="section-title">Items</h3>
          <ul className="list">
            {ret.items.map((item) => (
              <li key={item.orderItemId}>
                <span>
                  {`${item.quantity} unit${item.quantity === 1 ? "" : "s"}`}
                  <span className="hint capitalize">{` · ${item.reason.replace(/_/g, " ")}`}</span>
                </span>
                {ret.status === "approved" ? (
                  <label className="check">
                    <input type="checkbox" checked={Boolean(restock[item.orderItemId])}
                      onChange={(e) => setRestock({ ...restock, [item.orderItemId]: e.target.checked })} />
                    Back in stock
                  </label>
                ) : item.restocked !== undefined ? <span className="hint">{item.restocked ? "Restocked" : "Not restocked"}</span> : null}
              </li>
            ))}
          </ul>
        </section>
        {(ret.history || []).length ? (
          <section>
            <h3 className="section-title">Timeline</h3>
            <ul className="timeline">
              {ret.history.map((h, i) => (
                <li key={i}><span className="capitalize">{h.status}</span><span className="hint" style={{ margin: 0 }}>{formatDateTime(h.at)}</span></li>
              ))}
            </ul>
          </section>
        ) : null}
        {open ? (
          <section className="stack">
            <Notice message={error} tone="error" />
            <div className="field">
              <label htmlFor="return-note">Note to customer</label>
              <textarea id="return-note" className="input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
              <small className="hint">Required when rejecting.</small>
            </div>
            {ret.status === "approved" ? <p className="hint">Tick the items that can be sold again, then confirm you've received the parcel.</p> : null}
            <div className="page-actions">
              {ret.status === "requested" ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act("approve")}>Approve pickup</button> : null}
              {ret.status === "approved" ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act("receive")}>Received, refund now</button> : null}
              <button type="button" className="btn btn-danger" disabled={busy} onClick={() => act("reject")}>Reject</button>
            </div>
          </section>
        ) : null}
      </div>
    </Drawer>
  );
};

export const Returns = () => {
  const [status, setStatus] = useStatusParam("requested");
  const api = useApi(`/admin/returns${status ? `?status=${status}` : ""}`);
  const [openId, setOpenId] = useState(null);
  const [flash, setFlash] = useState("");
  const rows = api.data || [];
  const open = rows.find((r) => r._id === openId);

  return (
    <>
      <PageHeader title="Returns" description="Approve a pickup, then mark it received to refund the customer." />
      <Notice message={flash} tone="success" />
      <Panel bodyless>
        <div className="toolbar">
          <StatusTabs value={status} onChange={setStatus}
            options={[["requested", "To review"], ["approved", "Awaiting parcel"], ["received", "Received"], ["rejected", "Rejected"], ["", "All"]]} />
        </div>
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title={status === "requested" ? "Nothing to review" : "No returns here"} />}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Requested</th><th className="num">Units</th><th>Reason</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id}>
                    <td>{formatDateTime(r.createdAt)}<span className="sub mono">{r.orderId}</span></td>
                    <td className="num">{r.items.reduce((n, i) => n + i.quantity, 0)}</td>
                    <td className="capitalize">{[...new Set(r.items.map((i) => i.reason.replace(/_/g, " ")))].join(", ")}</td>
                    <td><StatusChip status={r.status} /></td>
                    <td><button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpenId(r._id)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DataState>
      </Panel>
      {open ? <ReturnDrawer ret={open} onClose={() => setOpenId(null)} onDone={(t) => { setOpenId(null); setFlash(t); api.reload(); }} /> : null}
    </>
  );
};

// ---------- Refunds ----------

export const Refunds = () => {
  const [status, setStatus] = useStatusParam("");
  const api = useApi(`/admin/refunds${status ? `?status=${status}` : ""}`);
  const [flash, setFlash] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const rows = api.data || [];

  const retry = async (refund) => {
    setBusyId(refund._id);
    try {
      await request.post(`/admin/refunds/${refund._id}/retry`);
      setFlash({ tone: "success", text: "Sent to Razorpay again." });
      api.reload();
    } catch (err) {
      setFlash({ tone: "error", text: errorText(err) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <PageHeader title="Refunds" description="Money going back to customers through Razorpay." />
      <Notice message={flash?.text} tone={flash?.tone} />
      <Panel bodyless>
        <div className="toolbar">
          <StatusTabs value={status} onChange={setStatus}
            options={[["", "All"], ["failed", "Failed"], ["pending", "In progress"], ["processed", "Paid"], ["manual", "Manual"]]} />
        </div>
        {status === "manual" ? (
          <p className="hint" style={{ padding: "0 16px" }}>Manual refunds belong to older orders with no online payment. Pay them from the Razorpay dashboard.</p>
        ) : null}
        <DataState api={api} isEmpty={!rows.length} empty={<EmptyState title={status === "failed" ? "No failed refunds" : "No refunds here"} />}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Created</th><th>Why</th><th className="num">Amount</th><th>Status</th><th>Details</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id}>
                    <td>{formatDateTime(r.createdAt)}<Link className="sub mono" to={`/orders?id=${r.orderId}`}>{r.orderId}</Link></td>
                    <td className="capitalize">{r.reason}</td>
                    <td className="num"><Money minor={r.amountMinor} /></td>
                    <td><StatusChip status={r.status} label={r.status === "processed" ? "paid" : r.status === "pending" ? "in progress" : r.status} /></td>
                    <td>
                      {r.lastError ? <span className="danger-text">{r.lastError}</span>
                        : r.bankReference ? <span className="sub">{`Bank ref ${r.bankReference}`}</span>
                          : r.processedAt ? <span className="sub">{`Paid ${formatDateTime(r.processedAt)}`}</span> : null}
                    </td>
                    <td>
                      {r.status === "failed" ? (
                        <button type="button" className="btn btn-sm" disabled={busyId === r._id} onClick={() => retry(r)}>
                          {busyId === r._id ? "Retrying..." : "Retry"}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DataState>
      </Panel>
    </>
  );
};
