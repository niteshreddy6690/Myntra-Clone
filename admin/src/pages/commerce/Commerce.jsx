import { useCallback, useEffect, useState } from "react";
import { request } from "../../utils/api/axios";
import "./commerce.css";

const rupees = (minor) => (minor === undefined || minor === null ? "" : (minor / 100).toFixed(2));
// Converts a rupee input to whole paise, or undefined when blank.
const toMinor = (value) => (value === "" || value === undefined ? undefined : Math.round(Number(value) * 100));
const errorText = (error) => error?.response?.data?.message || "Something went wrong. Please try again.";
const localInput = (date) => (date ? new Date(new Date(date).getTime() - new Date().getTimezoneOffset() * 60000)
  .toISOString().slice(0, 16) : "");
const splitIds = (text) => text.split(/[\s,]+/).filter(Boolean);

// Loads a list and exposes a reload function plus status messages.
const useList = (url) => {
  const [rows, setRows] = useState([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await request.get(url);
      setRows(response.data);
    } catch (error) {
      setMessage(errorText(error));
    } finally {
      setLoading(false);
    }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  return { rows, load, message, setMessage, loading };
};

const Message = ({ text }) => (text ? <p className="commerceMessage" role="status">{text}</p> : null);

const Page = ({ title, children }) => (
  <div className="commercePage">
    <h1 className="commerceTitle">{title}</h1>
    {children}
  </div>
);

// ---------- Inventory ----------

export const Inventory = () => {
  const [productId, setProductId] = useState(() => new URLSearchParams(window.location.search).get("product") || "");
  const [products, setProducts] = useState([]);
  const [variants, setVariants] = useState(null);
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ size: "", color: "", sku: "", mrp: "", selling: "" });
  const [adjust, setAdjust] = useState({});
  const [movements, setMovements] = useState(null);

  const setAdjustField = (id, field, value) => setAdjust({ ...adjust, [id]: { ...adjust[id], [field]: value } });

  useEffect(() => {
    request.get("/products").then((res) => setProducts(res.data)).catch((error) => setMessage(errorText(error)));
  }, []);

  const load = async () => {
    if (!/^[a-f0-9]{24}$/i.test(productId)) {
      setVariants(null);
      return;
    }
    try {
      setVariants((await request.get(`/variants/product/${productId}`)).data);
      setMessage("");
    } catch (error) {
      setMessage(errorText(error));
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [productId]);

  const create = async (event) => {
    event.preventDefault();
    try {
      await request.post("/variants", {
        productId, size: form.size, color: form.color || undefined, sku: form.sku,
        mrpMinor: toMinor(form.mrp), sellingPriceMinor: toMinor(form.selling),
      });
      setForm({ size: "", color: "", sku: "", mrp: "", selling: "" });
      setMessage("Variant added with zero stock. Add stock in the table.");
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  const toggle = async (variant) => {
    try {
      await request.put(`/variants/${variant._id}`, { isActive: !variant.isActive });
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  const adjustStock = async (variant) => {
    const entry = adjust[variant._id] || {};
    const delta = Number(entry.delta);
    if (!Number.isInteger(delta) || delta === 0) {
      setMessage("Enter a whole number, for example 10 to add or -2 to remove.");
      return;
    }
    try {
      await request.post(`/variants/${variant._id}/stock`, {
        delta, reason: entry.reason || "restock", note: entry.note || undefined,
      });
      setAdjust({ ...adjust, [variant._id]: {} });
      setMessage(`Stock updated for ${variant.sku}.`);
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  const showMovements = async (variant) => {
    try {
      setMovements({ sku: variant.sku, rows: (await request.get(`/variants/${variant._id}/movements`)).data });
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  return (
    <Page title="Inventory">
      <div className="commerceRow">
        <label htmlFor="inventory-product">Product</label>
        <select id="inventory-product" value={productId} onChange={(e) => setProductId(e.target.value)}>
          <option value="">{products.length ? "Choose a product" : "Loading products..."}</option>
          {products.map((p) => <option key={p._id} value={p._id}>{`${p.brand} · ${p.description}`}</option>)}
        </select>
      </div>
      <Message text={message} />
      {variants ? (
        <>
          <table className="commerceTable">
            <thead>
              <tr><th>SKU</th><th>Color</th><th>Size</th><th>MRP ₹</th><th>Price ₹</th><th>On hand</th>
                <th>Held</th><th>Available</th><th>Active</th><th>Adjust stock</th><th /></tr>
            </thead>
            <tbody>
              {variants.map((variant) => (
                <tr key={variant._id}>
                  <td>{variant.sku}</td>
                  <td>{variant.color}</td>
                  <td>{variant.size}</td>
                  <td>{rupees(variant.mrpMinor)}</td>
                  <td>{rupees(variant.sellingPriceMinor)}</td>
                  <td>{variant.onHand}</td>
                  <td>{variant.reserved}</td>
                  <td>{variant.onHand - variant.reserved}</td>
                  <td>
                    <button type="button" onClick={() => toggle(variant)}>{variant.isActive ? "Yes" : "No"}</button>
                  </td>
                  <td className="commerceRow">
                    <input className="small" type="number" step="1" placeholder="+/-"
                      value={adjust[variant._id]?.delta || ""}
                      onChange={(e) => setAdjustField(variant._id, "delta", e.target.value)} />
                    <select value={adjust[variant._id]?.reason || "restock"}
                      onChange={(e) => setAdjustField(variant._id, "reason", e.target.value)}>
                      {["restock", "initial", "correction", "damage", "return"].map((r) => <option key={r}>{r}</option>)}
                    </select>
                    <input placeholder="Note" maxLength={300} value={adjust[variant._id]?.note || ""}
                      onChange={(e) => setAdjustField(variant._id, "note", e.target.value)} />
                    <button type="button" onClick={() => adjustStock(variant)}>Save</button>
                  </td>
                  <td><button type="button" onClick={() => showMovements(variant)}>History</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Add variant</h3>
          <form className="commerceRow" onSubmit={create}>
            <input placeholder="Size (e.g. M)" required value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} />
            <input placeholder="Color (optional)" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
            <input placeholder="SKU" required value={form.sku} onChange={(e) => setForm({ ...form, sku: e.target.value })} />
            <input placeholder="MRP ₹" type="number" step="0.01" min="0" required value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} />
            <input placeholder="Selling ₹" type="number" step="0.01" min="0" required value={form.selling} onChange={(e) => setForm({ ...form, selling: e.target.value })} />
            <button type="submit">Add</button>
          </form>
        </>
      ) : null}
      {movements ? (
        <>
          <h3>{`Stock history: ${movements.sku}`}</h3>
          <table className="commerceTable">
            <thead><tr><th>When</th><th>Change</th><th>Before</th><th>After</th><th>Reason</th><th>Note</th></tr></thead>
            <tbody>
              {movements.rows.map((m) => (
                <tr key={m._id}>
                  <td>{new Date(m.createdAt).toLocaleString()}</td><td>{m.delta}</td><td>{m.onHandBefore}</td>
                  <td>{m.onHandAfter}</td><td>{m.reason}</td><td>{m.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </Page>
  );
};

// ---------- Promotions and coupons ----------

const emptyTerms = { discountType: "percentage", value: "", maxDiscount: "", startsAt: "", endsAt: "",
  productIds: "", categoryIds: "" };

// Shared discount payload; value is a percent or rupees depending on the type.
const termsPayload = (form) => ({
  discountType: form.discountType,
  value: form.discountType === "fixed" ? toMinor(form.value) : Number(form.value),
  maxDiscountMinor: form.maxDiscount === "" ? null : toMinor(form.maxDiscount),
  startsAt: new Date(form.startsAt).toISOString(),
  endsAt: new Date(form.endsAt).toISOString(),
  productIds: splitIds(form.productIds),
  categoryIds: splitIds(form.categoryIds),
});

const termsFromDoc = (doc) => ({
  discountType: doc.discountType,
  value: doc.discountType === "fixed" ? rupees(doc.value) : String(doc.value),
  maxDiscount: rupees(doc.maxDiscountMinor),
  startsAt: localInput(doc.startsAt),
  endsAt: localInput(doc.endsAt),
  productIds: (doc.productIds || []).join(", "),
  categoryIds: (doc.categoryIds || []).join(", "),
});

// New records omit cleared optional fields instead of sending null.
const withoutNulls = (body) => Object.fromEntries(Object.entries(body).filter(([, value]) => value !== null));

const TermsFields = ({ form, setForm }) => (
  <>
    <select value={form.discountType} onChange={(e) => setForm({ ...form, discountType: e.target.value })}>
      <option value="percentage">Percent off</option>
      <option value="fixed">Fixed ₹ off</option>
    </select>
    <input placeholder={form.discountType === "fixed" ? "Amount ₹" : "Percent"} type="number" required min="0"
      step={form.discountType === "fixed" ? "0.01" : "1"} value={form.value}
      onChange={(e) => setForm({ ...form, value: e.target.value })} />
    <input placeholder="Max discount ₹ (optional)" type="number" min="0" step="0.01" value={form.maxDiscount}
      onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })} />
    <label>Starts <input type="datetime-local" required value={form.startsAt}
      onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></label>
    <label>Ends <input type="datetime-local" required value={form.endsAt}
      onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></label>
    <input placeholder="Product ids (blank = all)" value={form.productIds}
      onChange={(e) => setForm({ ...form, productIds: e.target.value })} />
    <input placeholder="Category ids (blank = all)" value={form.categoryIds}
      onChange={(e) => setForm({ ...form, categoryIds: e.target.value })} />
  </>
);

const describeDiscount = (doc) => (doc.discountType === "fixed" ? `₹${rupees(doc.value)} off` : `${doc.value}% off`) +
  (doc.maxDiscountMinor ? ` (max ₹${rupees(doc.maxDiscountMinor)})` : "");
const windowText = (doc) => `${new Date(doc.startsAt).toLocaleString()} → ${new Date(doc.endsAt).toLocaleString()}`;
const isLiveNow = (doc) => doc.status === "active" && new Date(doc.startsAt) <= new Date() && new Date() < new Date(doc.endsAt);

// Shared create/edit/enable behaviour for sales and coupons.
const useDiscountEditor = (path, blank, { load, setMessage }) => {
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState(null);
  const reset = () => { setForm(blank); setEditing(null); };
  const save = async (event, body) => {
    event.preventDefault();
    try {
      if (editing) await request.put(`${path}/${editing}`, body);
      else await request.post(path, withoutNulls(body));
      setMessage(editing ? "Saved." : "Created.");
      reset();
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };
  const toggle = async (doc) => {
    try {
      await request.put(`${path}/${doc._id}`, { status: doc.status === "active" ? "disabled" : "active" });
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };
  return { form, setForm, editing, setEditing, reset, save, toggle };
};

export const Promotions = () => {
  const list = useList("/promotions");
  const blank = { name: "", priority: "0", ...emptyTerms };
  const { form, setForm, editing, setEditing, reset, save, toggle } = useDiscountEditor("/promotions", blank, list);

  return (
    <Page title="Sales (promotions)">
      <form className="commerceForm" onSubmit={(e) => save(e, {
        name: form.name, priority: Number(form.priority) || 0, ...termsPayload(form),
      })}>
        <input placeholder="Name" required maxLength={100} value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder="Priority" type="number" step="1" value={form.priority}
          onChange={(e) => setForm({ ...form, priority: e.target.value })} />
        <TermsFields form={form} setForm={setForm} />
        <button type="submit">{editing ? "Update sale" : "Create sale"}</button>
        {editing ? <button type="button" onClick={reset}>Cancel</button> : null}
      </form>
      <Message text={list.message} />
      <table className="commerceTable">
        <thead><tr><th>Name</th><th>Discount</th><th>When</th><th>Priority</th><th>Status</th><th /></tr></thead>
        <tbody>
          {list.rows.map((doc) => (
            <tr key={doc._id}>
              <td>{doc.name}</td>
              <td>{describeDiscount(doc)}</td>
              <td>{windowText(doc)}</td>
              <td>{doc.priority}</td>
              <td>{isLiveNow(doc) ? "Live" : doc.status}</td>
              <td className="commerceRow">
                <button type="button" onClick={() => {
                  setEditing(doc._id);
                  setForm({ name: doc.name, priority: String(doc.priority || 0), ...termsFromDoc(doc) });
                }}>Edit</button>
                <button type="button" onClick={() => toggle(doc)}>{doc.status === "active" ? "Disable" : "Enable"}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
};

export const Coupons = () => {
  const list = useList("/coupons");
  const blank = { code: "", description: "", minSubtotal: "", usageLimit: "", perUserLimit: "1",
    excludePromotedItems: false, ...emptyTerms };
  const { form, setForm, editing, setEditing, reset, save, toggle } = useDiscountEditor("/coupons", blank, list);

  const body = () => ({
    ...(editing ? {} : { code: form.code }),
    description: form.description || undefined,
    minSubtotalMinor: toMinor(form.minSubtotal) || 0,
    usageLimit: form.usageLimit === "" ? null : Number(form.usageLimit),
    perUserLimit: Number(form.perUserLimit) || 1,
    excludePromotedItems: form.excludePromotedItems,
    ...termsPayload(form),
  });

  return (
    <Page title="Coupons">
      <form className="commerceForm" onSubmit={(e) => save(e, body())}>
        <input placeholder="CODE" required disabled={Boolean(editing)} maxLength={20} value={form.code}
          onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
        <input placeholder="Description" maxLength={200} value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })} />
        <TermsFields form={form} setForm={setForm} />
        <input placeholder="Minimum order ₹" type="number" min="0" step="0.01" value={form.minSubtotal}
          onChange={(e) => setForm({ ...form, minSubtotal: e.target.value })} />
        <input placeholder="Total uses (blank = unlimited)" type="number" min="1" step="1" value={form.usageLimit}
          onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} />
        <input placeholder="Uses per customer" type="number" min="1" step="1" required value={form.perUserLimit}
          onChange={(e) => setForm({ ...form, perUserLimit: e.target.value })} />
        <label>
          <input type="checkbox" checked={form.excludePromotedItems}
            onChange={(e) => setForm({ ...form, excludePromotedItems: e.target.checked })} />
          {" Not on items already on sale"}
        </label>
        <button type="submit">{editing ? "Update coupon" : "Create coupon"}</button>
        {editing ? <button type="button" onClick={reset}>Cancel</button> : null}
      </form>
      <Message text={list.message} />
      <table className="commerceTable">
        <thead><tr><th>Code</th><th>Discount</th><th>Min order</th><th>Used</th><th>When</th><th>Status</th><th /></tr></thead>
        <tbody>
          {list.rows.map((doc) => (
            <tr key={doc._id}>
              <td>{doc.code}</td>
              <td>{describeDiscount(doc)}</td>
              <td>{doc.minSubtotalMinor ? `₹${rupees(doc.minSubtotalMinor)}` : "-"}</td>
              <td>{`${doc.usedCount}${doc.usageLimit ? ` / ${doc.usageLimit}` : ""}`}</td>
              <td>{windowText(doc)}</td>
              <td>{isLiveNow(doc) ? "Live" : doc.status}</td>
              <td className="commerceRow">
                <button type="button" onClick={() => {
                  setEditing(doc._id);
                  setForm({ code: doc.code, description: doc.description || "", minSubtotal: rupees(doc.minSubtotalMinor),
                    usageLimit: doc.usageLimit ? String(doc.usageLimit) : "", perUserLimit: String(doc.perUserLimit || 1),
                    excludePromotedItems: Boolean(doc.excludePromotedItems), ...termsFromDoc(doc) });
                }}>Edit</button>
                <button type="button" onClick={() => toggle(doc)}>{doc.status === "active" ? "Disable" : "Enable"}</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
};

// ---------- Orders, returns and refunds ----------

const NEXT = { ordered: ["packed", "cancelled"], packed: ["shipped", "cancelled"], shipped: ["delivered"] };
const statusOf = (order) => order.fulfillmentStatus ||
  order.orderStatus?.[order.orderStatus.length - 1]?.type || "ordered";

const StatusFilter = ({ value, onChange, options }) => (
  <select value={value} onChange={(e) => onChange(e.target.value)}>
    <option value="">All</option>
    {options.map((option) => <option key={option}>{option}</option>)}
  </select>
);

export const Orders = () => {
  const [status, setStatus] = useState("");
  const { rows, load, message, setMessage, loading } = useList(`/admin/orders${status ? `?status=${status}` : ""}`);
  const [shipping, setShipping] = useState({});
  const setShip = (id, field, value) => setShipping({ ...shipping, [id]: { ...shipping[id], [field]: value } });

  const move = async (order, next) => {
    if (next === "cancelled" &&
      !window.confirm("Cancel this order? Stock is restored and the customer is refunded in full.")) return;
    const ship = shipping[order._id] || {};
    try {
      await request.put(`/admin/orders/${order._id}/status`, {
        status: next,
        ...(next === "shipped" ? { carrier: ship.carrier, trackingNumber: ship.trackingNumber } : {}),
      });
      setMessage(`Order marked ${next}.`);
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  return (
    <Page title="Orders">
      <div className="commerceRow">
        Status <StatusFilter value={status} onChange={setStatus}
          options={["ordered", "packed", "shipped", "delivered", "cancelled"]} />
      </div>
      <Message text={message} />
      {loading ? <p>Loading...</p> : (
        <table className="commerceTable">
          <thead><tr><th>Placed</th><th>Customer</th><th>Items</th><th>Paid ₹</th><th>Refunded ₹</th><th>Status</th><th>Next step</th></tr></thead>
          <tbody>
            {rows.map((order) => {
              const current = statusOf(order);
              const paidMinor = order.amountMinor ?? Math.round((order.totalAmount || 0) * 100);
              return (
                <tr key={order._id}>
                  <td>{new Date(order.createdAt).toLocaleString()}<br /><small>{order._id}</small></td>
                  <td>{order.addressSnapshot?.name}<br /><small>{order.addressSnapshot?.pinCode}</small></td>
                  <td>{order.items.map((item) => (
                    <div key={item._id}>{`${item.purchasedQty} x ${item.sku || item.brand || "item"} (${item.selectedSize || "-"})`}</div>
                  ))}</td>
                  <td>{rupees(paidMinor)}{order.couponCode ? <><br /><small>{order.couponCode}</small></> : null}</td>
                  <td>{order.refundedMinor ? rupees(order.refundedMinor) : "-"}</td>
                  <td>{current}{order.shipment?.trackingNumber
                    ? <><br /><small>{`${order.shipment.carrier} ${order.shipment.trackingNumber}`}</small></> : null}</td>
                  <td className="commerceRow">
                    {current === "packed" ? (
                      <>
                        <input placeholder="Carrier" className="small" value={shipping[order._id]?.carrier || ""}
                          onChange={(e) => setShip(order._id, "carrier", e.target.value)} />
                        <input placeholder="Tracking no." className="small" value={shipping[order._id]?.trackingNumber || ""}
                          onChange={(e) => setShip(order._id, "trackingNumber", e.target.value)} />
                      </>
                    ) : null}
                    {(NEXT[current] || []).map((next) => (
                      <button key={next} type="button" onClick={() => move(order, next)}>
                        {next === "cancelled" ? "Cancel" : `Mark ${next}`}
                      </button>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Page>
  );
};

export const Returns = () => {
  const [status, setStatus] = useState("requested");
  const { rows, load, message, setMessage, loading } = useList(`/admin/returns${status ? `?status=${status}` : ""}`);
  const [restock, setRestock] = useState({});
  const [notes, setNotes] = useState({});

  const review = async (ret, action) => {
    try {
      const body = { action, adminNote: notes[ret._id] || undefined };
      if (action === "receive") {
        body.restock = Object.fromEntries(ret.items.map((item) =>
          [item.orderItemId, Boolean(restock[`${ret._id}:${item.orderItemId}`])]));
      }
      await request.put(`/admin/returns/${ret._id}`, body);
      setMessage(action === "receive" ? "Return received and refund started." : `Return ${action}d.`);
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  return (
    <Page title="Returns">
      <div className="commerceRow">
        Status <StatusFilter value={status} onChange={setStatus} options={["requested", "approved", "rejected", "received"]} />
      </div>
      <Message text={message} />
      {loading ? <p>Loading...</p> : (
        <table className="commerceTable">
          <thead><tr><th>Requested</th><th>Order</th><th>Items</th><th>Comment</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {rows.map((ret) => (
              <tr key={ret._id}>
                <td>{new Date(ret.createdAt).toLocaleString()}</td>
                <td><small>{ret.orderId}</small></td>
                <td>{ret.items.map((item) => (
                  <div key={item.orderItemId}>
                    {`${item.quantity} unit(s), ${item.reason.replace(/_/g, " ")}`}
                    {ret.status === "approved" ? (
                      <label className="commerceInline">
                        <input type="checkbox" checked={Boolean(restock[`${ret._id}:${item.orderItemId}`])}
                          onChange={(e) => setRestock({ ...restock, [`${ret._id}:${item.orderItemId}`]: e.target.checked })} />
                        {" sellable, put back in stock"}
                      </label>
                    ) : null}
                    {item.restocked !== undefined ? <small>{item.restocked ? " (restocked)" : " (not restocked)"}</small> : null}
                  </div>
                ))}</td>
                <td>{ret.comment}</td>
                <td>{ret.status}{ret.adminNote ? <><br /><small>{ret.adminNote}</small></> : null}</td>
                <td className="commerceRow">
                  {["requested", "approved"].includes(ret.status) ? (
                    <input placeholder="Note" maxLength={500} value={notes[ret._id] || ""}
                      onChange={(e) => setNotes({ ...notes, [ret._id]: e.target.value })} />
                  ) : null}
                  {ret.status === "requested" ? <button type="button" onClick={() => review(ret, "approve")}>Approve</button> : null}
                  {ret.status === "approved" ? <button type="button" onClick={() => review(ret, "receive")}>Received, refund</button> : null}
                  {["requested", "approved"].includes(ret.status)
                    ? <button type="button" onClick={() => review(ret, "reject")}>Reject</button> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
};

export const Refunds = () => {
  const [status, setStatus] = useState("");
  const { rows, load, message, setMessage, loading } = useList(`/admin/refunds${status ? `?status=${status}` : ""}`);

  const retry = async (refund) => {
    try {
      await request.post(`/admin/refunds/${refund._id}/retry`);
      setMessage("Refund resubmitted.");
      load();
    } catch (error) {
      setMessage(errorText(error));
    }
  };

  return (
    <Page title="Refunds">
      <div className="commerceRow">
        Status <StatusFilter value={status} onChange={setStatus} options={["requested", "pending", "processed", "failed", "manual"]} />
      </div>
      <p className="commerceHint">Manual refunds belong to older orders without an online payment id. Pay them from the Razorpay dashboard.</p>
      <Message text={message} />
      {loading ? <p>Loading...</p> : (
        <table className="commerceTable">
          <thead><tr><th>Created</th><th>Order</th><th>Reason</th><th>Amount ₹</th><th>Status</th><th>Last error</th><th /></tr></thead>
          <tbody>
            {rows.map((refund) => (
              <tr key={refund._id}>
                <td>{new Date(refund.createdAt).toLocaleString()}</td>
                <td><small>{refund.orderId}</small></td>
                <td>{refund.reason}</td>
                <td>{rupees(refund.amountMinor)}</td>
                <td>{refund.status}</td>
                <td>{refund.lastError}</td>
                <td>{refund.status === "failed" ? <button type="button" onClick={() => retry(refund)}>Retry</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Page>
  );
};

// ---------- Saved listing pages ----------

// Flattens the category tree into "men > topwear > tshirts" options.
const flattenCategories = (nodes, trail = []) => nodes.flatMap((node) => {
  const path = [...trail, node.name];
  return [{ id: node._id, label: path.join(" > ") }, ...flattenCategories(node.children || [], path)];
});

export const Collections = () => {
  const list = useList("/collections");
  const [categories, setCategories] = useState([]);
  const blank = { slug: "", title: "", gender: "", categoryIds: [], brands: "", isActive: true };
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState(null);

  useEffect(() => {
    request.get("/category").then((res) => setCategories(flattenCategories(res.data)))
      .catch((error) => list.setMessage(errorText(error)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const labelFor = (id) => categories.find((c) => c.id === id)?.label || id;

  const save = async (event) => {
    event.preventDefault();
    const body = {
      title: form.title, gender: form.gender || null, categoryIds: form.categoryIds,
      brands: form.brands.split(",").map((b) => b.trim()).filter(Boolean), isActive: form.isActive,
    };
    try {
      if (editing) await request.put(`/collections/${editing}`, body);
      else await request.post("/collections", { ...body, slug: form.slug, gender: form.gender || undefined });
      list.setMessage(editing ? "Saved." : `Created. It is live at /${form.slug}`);
      setForm(blank);
      setEditing(null);
      list.load();
    } catch (error) {
      list.setMessage(errorText(error));
    }
  };

  const remove = async (doc) => {
    if (!window.confirm(`Delete the /${doc.slug} page? Its URL will fall back to automatic matching.`)) return;
    try {
      await request.delete(`/collections/${doc._id}`);
      list.load();
    } catch (error) {
      list.setMessage(errorText(error));
    }
  };

  return (
    <Page title="Listing pages">
      <p className="commerceHint">
        A listing page is a URL such as /men-tshirts whose products come from the filter below.
        Use these slugs in the storefront navigation. URLs without a saved page are matched automatically.
      </p>
      <form className="commerceForm" onSubmit={save}>
        <input placeholder="slug, e.g. men-tshirts" required disabled={Boolean(editing)} value={form.slug}
          onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
        <input placeholder="Title, e.g. Men T-Shirts" required maxLength={100} value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })} />
        <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
          <option value="">Any gender</option>
          {["men", "women", "boys", "girls", "unisex"].map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select multiple size={5} value={form.categoryIds}
          onChange={(e) => setForm({ ...form, categoryIds: [...e.target.selectedOptions].map((o) => o.value) })}>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <input placeholder="Brands, comma separated (optional)" value={form.brands}
          onChange={(e) => setForm({ ...form, brands: e.target.value })} />
        <label>
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
          {" Active"}
        </label>
        <button type="submit">{editing ? "Update page" : "Create page"}</button>
        {editing ? <button type="button" onClick={() => { setEditing(null); setForm(blank); }}>Cancel</button> : null}
      </form>
      <Message text={list.message} />
      <table className="commerceTable">
        <thead><tr><th>URL</th><th>Title</th><th>Gender</th><th>Categories</th><th>Brands</th><th>Active</th><th /></tr></thead>
        <tbody>
          {list.rows.map((doc) => (
            <tr key={doc._id}>
              <td>{`/${doc.slug}`}</td>
              <td>{doc.title}</td>
              <td>{doc.gender || "any"}</td>
              <td>{doc.categoryIds.map(labelFor).join(", ") || "all"}</td>
              <td>{doc.brands.join(", ") || "all"}</td>
              <td>{doc.isActive ? "Yes" : "No"}</td>
              <td className="commerceRow">
                <button type="button" onClick={() => {
                  setEditing(doc._id);
                  setForm({ slug: doc.slug, title: doc.title, gender: doc.gender || "", categoryIds: doc.categoryIds,
                    brands: doc.brands.join(", "), isActive: doc.isActive });
                }}>Edit</button>
                <button type="button" onClick={() => remove(doc)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Page>
  );
};
