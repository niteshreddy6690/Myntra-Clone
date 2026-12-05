import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { request } from "../utils/api/axios";
import {
  DataState, Drawer, EmptyState, Money, Notice, PageHeader, Panel, StatusChip, errorText, formatDateTime, useApi,
} from "../ui/kit";
import { FormField, PickList, toMinorSafe, useZodForm, zMoney, zText } from "../ui/form";

const REASONS = ["restock", "initial", "correction", "damage", "return"];

const variantSchema = z.object({
  size: zText("Size", 12),
  color: z.string().trim().max(40),
  sku: z.string().trim().min(3, "SKU needs at least 3 characters").max(40).regex(/^[A-Za-z0-9-_]+$/, "Letters, numbers, - and _ only"),
  mrp: zMoney("MRP"),
  selling: zMoney("Selling price"),
}).refine((v) => Number(v.selling) <= Number(v.mrp), { path: ["selling"], message: "Selling price can't be above MRP" });

const adjustSchema = z.object({
  delta: z.coerce.number({ invalid_type_error: "Enter a number" }).int("Whole units only")
    .refine((n) => n !== 0, "Enter a change other than 0"),
  reason: z.enum(REASONS),
  note: z.string().max(300, "Keep the note under 300 characters"),
});

const AdjustDrawer = ({ variant, onClose, onDone }) => {
  const form = useZodForm(adjustSchema, { delta: "", reason: "restock", note: "" });
  const [error, setError] = useState("");
  const history = useApi(`/variants/${variant._id}/movements`);
  const available = variant.onHand - variant.reserved;
  const after = variant.onHand + (Number(form.values.delta) || 0);

  const save = form.submit(async (data) => {
    if (after < variant.reserved) { setError(`Can't go below ${variant.reserved}, the units held in open checkouts.`); return; }
    try {
      await request.post(`/variants/${variant._id}/stock`, { delta: data.delta, reason: data.reason, note: data.note || undefined });
      onDone(`Stock updated for ${variant.sku}.`);
    } catch (err) {
      setError(errorText(err));
    }
  });

  return (
    <Drawer title={`Stock: ${variant.sku}`} onClose={onClose}>
      <div className="stack">
        <dl className="facts">
          <dt>Size</dt><dd>{`${variant.size}${variant.color ? ` · ${variant.color}` : ""}`}</dd>
          <dt>On hand</dt><dd>{variant.onHand}</dd>
          <dt>Held</dt><dd>{`${variant.reserved} in open checkouts`}</dd>
          <dt>Available</dt><dd><strong>{available}</strong></dd>
        </dl>
        <Notice message={error} tone="error" />
        <form onSubmit={save} noValidate className="stack">
          <div className="form-grid two">
            <FormField label="Change" field="delta" errors={form.errors} hint="10 adds, -2 removes">
              <input className="input" inputMode="numeric" {...form.bind("delta")} autoFocus />
            </FormField>
            <FormField label="Reason" field="reason" errors={form.errors}>
              <select className="input capitalize" {...form.bind("reason")}>
                {REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </FormField>
          </div>
          <FormField label="Note" field="note" errors={form.errors} optional>
            <input className="input" maxLength={300} {...form.bind("note")} />
          </FormField>
          {form.values.delta && !form.errors.delta ? <p className="hint">{`On hand becomes ${after}.`}</p> : null}
          <button type="submit" className="btn btn-primary">Save stock change</button>
        </form>
        <section>
          <h3 className="section-title">History</h3>
          <DataState api={history} isEmpty={!(history.data || []).length} empty={<p className="hint">No changes yet.</p>}>
            <ul className="timeline">
              {(history.data || []).map((m) => (
                <li key={m._id}>
                  <span>
                    <strong className={m.delta > 0 ? "delta-up" : "delta-down"}>{m.delta > 0 ? `+${m.delta}` : m.delta}</strong>
                    {` ${m.reason}`}{m.note ? <span className="hint">{` · ${m.note}`}</span> : null}
                  </span>
                  <span className="hint" style={{ margin: 0 }}>{`${m.onHandBefore} → ${m.onHandAfter} · ${formatDateTime(m.createdAt)}`}</span>
                </li>
              ))}
            </ul>
          </DataState>
        </section>
      </div>
    </Drawer>
  );
};

const AddVariant = ({ product, onDone }) => {
  const suggestSku = (size) => `${(product?.brand || "SKU").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase()}-${product?._id?.slice(-5).toUpperCase()}-${size.toUpperCase()}`;
  const form = useZodForm(variantSchema, { size: "", color: product?.color || "", sku: "", mrp: product?.price ? String(product.price) : "",
    selling: product?.mrp ? String(product.mrp) : "" });
  const [error, setError] = useState("");
  const save = form.submit(async (data) => {
    setError("");
    try {
      await request.post("/variants", {
        productId: product._id, size: data.size, color: data.color || undefined, sku: data.sku,
        mrpMinor: toMinorSafe(data.mrp), sellingPriceMinor: toMinorSafe(data.selling),
      });
      form.reset({ ...form.values, size: "", sku: "" });
      onDone(`Added size ${data.size} with 0 stock. Use Adjust to add units.`);
    } catch (err) {
      setError(errorText(err));
    }
  });
  return (
    <Panel title="Add a size">
      <Notice message={error} tone="error" />
      <form onSubmit={save} noValidate>
        <div className="form-grid">
          <FormField label="Size" field="size" errors={form.errors}>
            <input className="input" list="size-options" maxLength={12} {...form.bind("size")}
              onChange={(e) => { form.set("size", e.target.value); form.set("sku", suggestSku(e.target.value)); }} />
            <datalist id="size-options">{(product?.size || []).map((s) => <option key={s} value={s} />)}</datalist>
          </FormField>
          <FormField label="Colour" field="color" errors={form.errors} optional>
            <input className="input" maxLength={40} {...form.bind("color")} />
          </FormField>
          <FormField label="SKU" field="sku" errors={form.errors}>
            <input className="input" maxLength={40} {...form.bind("sku", { transform: (v) => v.toUpperCase() })} />
          </FormField>
          <FormField label="MRP (₹)" field="mrp" errors={form.errors}>
            <input className="input" inputMode="decimal" {...form.bind("mrp")} />
          </FormField>
          <FormField label="Selling price (₹)" field="selling" errors={form.errors}>
            <input className="input" inputMode="decimal" {...form.bind("selling")} />
          </FormField>
        </div>
        <div className="form-actions"><button type="submit" className="btn btn-primary">Add size</button></div>
      </form>
    </Panel>
  );
};

const Inventory = () => {
  const [params, setParams] = useSearchParams();
  const productId = params.get("product") || "";
  const products = useApi("/products");
  const variants = useApi(productId ? `/variants/product/${productId}` : null);
  const [adjusting, setAdjusting] = useState(null);
  const [flash, setFlash] = useState(null);

  const options = useMemo(() => (products.data || []).map((p) => ({ id: p._id, label: `${p.brand} · ${p.description}`, meta: p.gender })),
    [products.data]);
  const product = (products.data || []).find((p) => p._id === productId);
  const rows = variants.data || [];
  const totals = rows.reduce((t, v) => ({ onHand: t.onHand + v.onHand, available: t.available + v.onHand - v.reserved }), { onHand: 0, available: 0 });

  const toggleActive = async (variant) => {
    try {
      await request.put(`/variants/${variant._id}`, { isActive: !variant.isActive });
      variants.reload();
    } catch (err) {
      setFlash({ tone: "error", text: errorText(err) });
    }
  };

  return (
    <>
      <PageHeader title="Inventory" description="Stock for each size. Units held in open checkouts can't be sold twice." />
      <Notice message={flash?.text} tone={flash?.tone} />
      <div className="editor reverse">
        <Panel title="Product">
          {products.error ? <p className="field-error">{products.error}</p> : (
            <PickList id="inventory-product" options={options} value={productId}
              onChange={(id) => { setParams(id ? { product: id } : {}); setFlash(null); }}
              placeholder="Search by brand or name" emptyText={products.loading ? "Loading products..." : undefined} />
          )}
        </Panel>

        <div className="stack">
          {!productId ? (
            <Panel><EmptyState title="Choose a product">Pick one on the left to see its sizes and stock.</EmptyState></Panel>
          ) : (
            <>
              {product ? (
                <section className="product-strip">
                  {product.images?.[0]?.url ? <img src={product.images[0].url} alt="" width="48" height="64" /> : null}
                  <div>
                    <strong>{product.brand}</strong>
                    <span className="hint" style={{ margin: 0 }}>{product.description}</span>
                  </div>
                  <span className="row-gap">
                    <span className="kpi-mini"><b>{totals.available}</b> available</span>
                    <span className="kpi-mini"><b>{totals.onHand}</b> on hand</span>
                    <Link className="btn btn-sm" to={`/product/${product._id}`}>Edit product</Link>
                  </span>
                </section>
              ) : null}
              <Panel title="Sizes" bodyless>
                <DataState api={variants} isEmpty={!rows.length}
                  empty={<EmptyState title="No sizes set up">Add one below. Until sizes exist, checkout doesn't track stock for this product.</EmptyState>}>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr><th>Size</th><th>SKU</th><th className="num">MRP</th><th className="num">Selling</th>
                          <th className="num">On hand</th><th className="num">Held</th><th className="num">Available</th><th>Status</th><th /></tr>
                      </thead>
                      <tbody>
                        {rows.map((v) => {
                          const available = v.onHand - v.reserved;
                          return (
                            <tr key={v._id}>
                              <td><strong>{v.size}</strong>{v.color ? <span className="sub">{v.color}</span> : null}</td>
                              <td className="mono">{v.sku}</td>
                              <td className="num"><Money minor={v.mrpMinor} /></td>
                              <td className="num"><Money minor={v.sellingPriceMinor} /></td>
                              <td className="num">{v.onHand}</td>
                              <td className="num">{v.reserved}</td>
                              <td className="num">
                                <strong className={available <= 0 ? "delta-down" : available <= 3 ? "warn-text" : ""}>{available}</strong>
                              </td>
                              <td>
                                <button type="button" className="chip-btn" onClick={() => toggleActive(v)}
                                  aria-label={`${v.isActive ? "Hide" : "Show"} size ${v.size} in the store`}>
                                  <StatusChip status={v.isActive ? "active" : "disabled"} label={v.isActive ? "Selling" : "Hidden"} />
                                </button>
                              </td>
                              <td><button type="button" className="btn btn-sm" onClick={() => setAdjusting(v)}>Adjust</button></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </DataState>
              </Panel>
              {product ? <AddVariant key={product._id} product={product} onDone={(text) => { setFlash({ tone: "success", text }); variants.reload(); }} /> : null}
            </>
          )}
        </div>
      </div>
      {adjusting ? (
        <AdjustDrawer variant={adjusting} onClose={() => setAdjusting(null)}
          onDone={(text) => { setAdjusting(null); setFlash({ tone: "success", text }); variants.reload(); }} />
      ) : null}
    </>
  );
};

export default Inventory;
