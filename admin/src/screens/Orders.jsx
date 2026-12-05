import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { request } from "../utils/api/axios";
import {
  DataState, Drawer, EmptyState, Field, Money, Notice, PageHeader, Pager, Panel, StatusChip,
  errorText, formatDateTime, useApi,
} from "../ui/kit";

const STATUSES = ["ordered", "packed", "shipped", "delivered", "cancelled"];
const NEXT = { ordered: ["packed", "cancelled"], packed: ["shipped", "cancelled"], shipped: ["delivered"] };
const PAGE_SIZE = 20;

const statusOf = (order) => order.fulfillmentStatus || "ordered";
const paidOf = (order) => order.amountMinor ?? Math.round((order.totalAmount || 0) * 100);

const OrderDrawer = ({ order, onClose, onChanged }) => {
  const [ship, setShip] = useState({ carrier: "", trackingNumber: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const current = statusOf(order);
  const address = order.addressSnapshot;

  const move = async (next) => {
    if (next === "cancelled" &&
      !window.confirm("Cancel this order? Stock is restored and the customer is refunded in full.")) return;
    if (next === "shipped" && (!ship.carrier.trim() || !ship.trackingNumber.trim())) {
      setMessage({ tone: "error", text: "Enter the carrier and tracking number before marking it shipped." });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await request.put(`/admin/orders/${order._id}/status`, {
        status: next, ...(next === "shipped" ? ship : {}),
      });
      onChanged(`Order marked ${next}.`);
    } catch (error) {
      setMessage({ tone: "error", text: errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer title="Order details" onClose={onClose}>
      <div className="stack">
        <div className="row-between">
          <StatusChip status={current} />
          <span className="hint mono">{order._id}</span>
        </div>
        <Notice message={message?.text} tone={message?.tone} />
        <dl className="facts">
          <dt>Placed</dt><dd>{formatDateTime(order.createdAt)}</dd>
          <dt>Paid</dt><dd><Money minor={paidOf(order)} /></dd>
          {order.refundedMinor ? (<><dt>Refunded</dt><dd><Money minor={order.refundedMinor} /></dd></>) : null}
          {order.couponCode ? (<><dt>Coupon</dt><dd>{order.couponCode}</dd></>) : null}
          {order.paymentMethod?.method ? (
            <><dt>Payment</dt><dd>{[order.paymentMethod.method.toUpperCase(), order.paymentMethod.network || order.paymentMethod.bank || order.paymentMethod.wallet,
              order.paymentMethod.last4 ? `ending ${order.paymentMethod.last4}` : null].filter(Boolean).join(" · ")}</dd></>
          ) : null}
          {order.shipment?.trackingNumber ? (
            <><dt>Shipment</dt><dd>{`${order.shipment.carrier || ""} ${order.shipment.trackingNumber}`}</dd></>
          ) : null}
        </dl>

        <section>
          <h3 className="section-title">Items</h3>
          <ul className="list">
            {(order.items || []).map((item, index) => (
              <li key={item._id || index}>
                <span>
                  {[item.brand, item.description].filter(Boolean).join(" ") || "Item"}
                  <span className="hint">{` · Size ${item.selectedSize || "-"} · Qty ${item.purchasedQty || 1}`}</span>
                </span>
                <Money minor={item.lineTotalMinor ?? Math.round((item.payablePrice || 0) * 100 * (item.purchasedQty || 1))} />
              </li>
            ))}
          </ul>
        </section>

        {address ? (
          <section>
            <h3 className="section-title">Deliver to</h3>
            <p>
              <strong>{address.name}</strong><br />
              {[address.streetAddress, address.locality, address.landmark, address.city, address.state, address.pinCode].filter(Boolean).join(", ")}<br />
              {address.mobileNumber ? <span className="hint">{`Mobile ${address.mobileNumber}`}</span> : null}
            </p>
          </section>
        ) : null}

        {NEXT[current] ? (
          <section className="stack">
            <h3 className="section-title">Next step</h3>
            {NEXT[current].includes("shipped") ? (
              <div className="grid-2">
                <Field label="Carrier">
                  <input className="input" value={ship.carrier} onChange={(e) => setShip({ ...ship, carrier: e.target.value })} />
                </Field>
                <Field label="Tracking number">
                  <input className="input" value={ship.trackingNumber}
                    onChange={(e) => setShip({ ...ship, trackingNumber: e.target.value })} />
                </Field>
              </div>
            ) : null}
            <div className="page-actions">
              {NEXT[current].map((next) => (
                <button key={next} type="button" disabled={busy} onClick={() => move(next)}
                  className={`btn ${next === "cancelled" ? "btn-danger" : "btn-primary"}`}>
                  {next === "cancelled" ? "Cancel order" : `Mark ${next}`}
                </button>
              ))}
            </div>
          </section>
        ) : <p className="hint">{`This order is ${current}. No further steps.`}</p>}
      </div>
    </Drawer>
  );
};

const Orders = () => {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") || "";
  const id = params.get("id") || "";
  const user = params.get("user") || "";
  const page = Number(params.get("page")) || 1;
  const [search, setSearch] = useState(id);
  const [openId, setOpenId] = useState(id || null);
  const [flash, setFlash] = useState("");

  const query = new URLSearchParams({ page, limit: PAGE_SIZE });
  if (status) query.set("status", status);
  if (id) query.set("id", id);
  if (user) query.set("user", user);
  const api = useApi(`/admin/orders?${query}`);
  const rows = api.data || [];
  const open = rows.find((o) => o._id === openId);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };

  const submitSearch = (event) => {
    event.preventDefault();
    const value = search.trim();
    update({ id: value });
    if (value) setOpenId(value);
  };

  return (
    <>
      <PageHeader title="Orders" description="Paid orders, newest first. Open one to pack, ship or cancel it." />
      <Notice message={flash} tone="success" />
      <Panel bodyless>
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="Filter by status">
            {["", ...STATUSES].map((s) => (
              <button key={s || "all"} type="button" className={`tab${status === s ? " active" : ""}`}
                aria-pressed={status === s} onClick={() => update({ status: s })}>
                {s || "All"}
              </button>
            ))}
          </div>
          <form className="search" onSubmit={submitSearch} role="search">
            <label className="sr-only" htmlFor="order-search">Order ID</label>
            <input id="order-search" className="input" placeholder="Order ID" value={search}
              onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className="btn btn-sm">Find</button>
            {id || user ? (
              <button type="button" className="btn btn-quiet btn-sm"
                onClick={() => { setSearch(""); update({ id: "", user: "" }); }}>Clear</button>
            ) : null}
          </form>
        </div>
        {user ? <p className="hint" style={{ padding: "0 16px" }}>Showing one customer's orders.</p> : null}
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title={id ? "No paid order with that ID" : "No orders match this filter"} />}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Placed</th><th>Customer</th><th className="num">Items</th><th className="num">Paid</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((o) => (
                  <tr key={o._id}>
                    <td>{formatDateTime(o.createdAt)}</td>
                    <td>{o.addressSnapshot?.name || "Customer"}</td>
                    <td className="num">{(o.items || []).reduce((n, i) => n + (i.purchasedQty || 1), 0)}</td>
                    <td className="num"><Money minor={paidOf(o)} /></td>
                    <td><StatusChip status={statusOf(o)} /></td>
                    <td><button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpenId(o._id)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager page={page} pageSize={PAGE_SIZE} total={api.total} onPage={(p) => update({ page: String(p) })} />
        </DataState>
      </Panel>
      {open ? (
        <OrderDrawer order={open} onClose={() => setOpenId(null)}
          onChanged={(text) => { setFlash(text); setOpenId(null); api.reload(); }} />
      ) : null}
    </>
  );
};

export default Orders;
