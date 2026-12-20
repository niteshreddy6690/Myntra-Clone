import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { request } from "../utils/api/axios";
import { uploadCatalogImage } from "../utils/uploadCatalogImage";
import {
  DataState, Drawer, EmptyState, Money, Notice, PageHeader, Panel, StatusChip, errorText, formatDateTime, useApi,
} from "../ui/kit";
import { FormField, PickList, fromMinorText, toMinorSafe, useZodForm, zMoney, zText } from "../ui/form";

const REASONS = ["restock", "initial", "correction", "damage", "return"];
const sizeFields = z.object({
  size: zText("Size", 12),
  sku: z.string().trim().min(3, "SKU needs at least 3 characters").max(40)
    .regex(/^[A-Za-z0-9-_]+$/, "Letters, numbers, - and _ only"),
  barcode: z.string().trim().max(80),
  fitDetails: z.string().trim().max(500),
  mrp: zMoney("MRP"),
  selling: zMoney("Selling price"),
});
const sizeSchema = sizeFields.refine((value) => Number(value.selling) <= Number(value.mrp), {
  path: ["selling"],
  message: "Selling price can't be above MRP",
});
const editSizeSchema = sizeFields.extend({
  mrp: z.string().trim().min(1, "MRP is required").pipe(z.coerce.number().min(0).max(10000000)),
  selling: z.string().trim().min(1, "Selling price is required").pipe(z.coerce.number().min(0).max(10000000)),
}).refine((value) => value.selling <= value.mrp, {
  path: ["selling"],
  message: "Selling price can't be above MRP",
});
const colorSchema = z.object({ color: zText("Color", 40) });
const adjustSchema = z.object({
  delta: z.coerce.number({ invalid_type_error: "Enter a number" }).int("Whole units only")
    .refine((number) => number !== 0, "Enter a change other than 0"),
  reason: z.enum(REASONS),
  note: z.string().max(300, "Keep the note under 300 characters"),
});

const AdjustDrawer = ({ sizeEntry, color, onClose, onDone }) => {
  const form = useZodForm(adjustSchema, { delta: "", reason: "restock", note: "" });
  const [error, setError] = useState("");
  const history = useApi(`/variants/${sizeEntry._id}/movements`);
  const available = sizeEntry.onHand - sizeEntry.reserved;
  const after = sizeEntry.onHand + (Number(form.values.delta) || 0);
  const save = form.submit(async (data) => {
    if (after < sizeEntry.reserved) {
      setError(`Can't go below ${sizeEntry.reserved}, the units held in open checkouts.`);
      return;
    }
    try {
      await request.post(`/variants/${sizeEntry._id}/stock`, {
        delta: data.delta,
        reason: data.reason,
        note: data.note || undefined,
      });
      onDone(`Stock updated for ${sizeEntry.sku}.`);
    } catch (error) {
      setError(errorText(error));
    }
  });

  return (
    <Drawer title={`Stock: ${sizeEntry.sku}`} onClose={onClose}>
      <div className="stack">
        <dl className="facts">
          <dt>Color / size</dt><dd>{`${color} · ${sizeEntry.size}`}</dd>
          <dt>On hand</dt><dd>{sizeEntry.onHand}</dd>
          <dt>Held</dt><dd>{`${sizeEntry.reserved} in open checkouts`}</dd>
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
                {REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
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
              {(history.data || []).map((movement) => (
                <li key={movement._id}>
                  <span>
                    <strong className={movement.delta > 0 ? "delta-up" : "delta-down"}>
                      {movement.delta > 0 ? `+${movement.delta}` : movement.delta}
                    </strong>
                    {` ${movement.reason}`}{movement.note ? <span className="hint">{` · ${movement.note}`}</span> : null}
                  </span>
                  <span className="hint" style={{ margin: 0 }}>
                    {`${movement.onHandBefore} → ${movement.onHandAfter} · ${formatDateTime(movement.createdAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          </DataState>
        </section>
      </div>
    </Drawer>
  );
};

const VariantImages = ({ images, setImages, color, uploading, setUploading, setError, inputId }) => {
  const [imageUrl, setImageUrl] = useState("");
  const upload = async (files) => {
    const list = [...files].filter((file) => file.type.startsWith("image/"));
    if (list.length !== files.length) {
      setError("Choose image files only.");
      return;
    }
    if (!list.length) return;
    setUploading(true);
    setError("");
    try {
      const uploaded = await Promise.all(list.map(uploadCatalogImage));
      setImages((current) => [...current, ...uploaded]);
    } catch (uploadError) {
      setError(errorText(uploadError));
    } finally {
      setUploading(false);
    }
  };
  const addUrl = () => {
    const result = z.string().url().safeParse(imageUrl.trim());
    if (!result.success) {
      setError("Enter a valid image URL.");
      return;
    }
    setImages((current) => [...current, { url: result.data, name: result.data.split("/").pop().split("?")[0] }]);
    setImageUrl("");
    setError("");
  };

  return (
        <div className="field">
          <label htmlFor={inputId}>Color images</label>
          <div className="image-grid">
            {images.map((image, index) => (
              <figure className="image-tile" key={`${image.url}-${index}`}>
                <img src={image.url} alt={`${color || "Color"} view ${index + 1}`} width="96" height="120" />
                <figcaption>
                  <button type="button" className="btn btn-sm btn-quiet danger-text"
                    onClick={() => setImages((current) => current.filter((_, currentIndex) => currentIndex !== index))}>
                    Remove
                  </button>
                </figcaption>
              </figure>
            ))}
          </div>
          <input className="input" id={inputId} type="file" accept="image/*" multiple disabled={uploading}
            onChange={(event) => { upload(event.target.files); event.target.value = ""; }} />
          {uploading && <span className="hint" role="status">Uploading images...</span>}
          <div className="inline-add">
            <label className="sr-only" htmlFor={`${inputId}-url`}>Image URL</label>
            <input id={`${inputId}-url`} className="input" placeholder="Or paste an image URL" value={imageUrl}
              onChange={(event) => setImageUrl(event.target.value)} />
            <button type="button" className="btn btn-sm" onClick={addUrl} disabled={!imageUrl.trim()}>Add link</button>
          </div>
        </div>
  );
};

const AddColorVariant = ({ product, onDone }) => {
  const form = useZodForm(colorSchema, { color: "" });
  const [images, setImages] = useState([]);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const save = form.submit(async ({ color }) => {
    setError("");
    if (!images.length) {
      setError("Add at least one image for this color.");
      return;
    }
    try {
      await request.post("/variants", { productId: product._id, color, images });
      form.reset({ color: "" });
      setImages([]);
      onDone(`Added the ${color} variant.`);
    } catch (requestError) {
      setError(errorText(requestError));
    }
  });

  return (
    <Panel title="Add variant">
      <Notice message={error} tone="error" />
      <form onSubmit={save} noValidate className="stack">
        <FormField label="Color" field="color" errors={form.errors}>
          <input className="input" maxLength={40} {...form.bind("color")} />
        </FormField>
        <VariantImages images={images} setImages={setImages} color={form.values.color} uploading={uploading}
          setUploading={setUploading} setError={setError} inputId="variant-images" />
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={uploading}>Add variant</button>
        </div>
      </form>
    </Panel>
  );
};

const EditColorDrawer = ({ variant, onClose, onDone }) => {
  const form = useZodForm(colorSchema, { color: variant.color });
  const [images, setImages] = useState(variant.images || []);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = form.submit(async ({ color }) => {
    setError("");
    if (!images.length) {
      setError("Add at least one image for this color.");
      return;
    }
    setSaving(true);
    try {
      await request.put(`/variants/${variant._id}`, { color, images });
      onDone(`Updated the ${color} variant.`);
    } catch (requestError) {
      setError(errorText(requestError));
      setSaving(false);
    }
  });

  return (
    <Drawer title={`Edit variant: ${variant.color}`} onClose={onClose}>
      <form onSubmit={save} noValidate className="stack">
        <Notice message={error} tone="error" />
        <FormField label="Color" field="edit-color" errors={{ "edit-color": form.errors.color }}>
          <input className="input" maxLength={40} {...form.bind("color")} id="f-edit-color"
            aria-describedby={form.errors.color ? "f-edit-color-error" : undefined} />
        </FormField>
        <VariantImages images={images} setImages={setImages} color={form.values.color} uploading={uploading}
          setUploading={setUploading} setError={setError} inputId="edit-variant-images" />
        <button type="submit" className="btn btn-primary" disabled={saving || uploading}>{saving ? "Saving..." : "Save variant"}</button>
      </form>
    </Drawer>
  );
};

const EditSizeDrawer = ({ sizeEntry, color, onClose, onDone }) => {
  const form = useZodForm(editSizeSchema, {
    size: sizeEntry.size,
    sku: sizeEntry.sku,
    barcode: sizeEntry.barcode || "",
    fitDetails: sizeEntry.fitDetails || "",
    mrp: fromMinorText(sizeEntry.mrpMinor),
    selling: fromMinorText(sizeEntry.sellingPriceMinor),
  });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const save = form.submit(async (data) => {
    setError("");
    setSaving(true);
    try {
      await request.put(`/variants/sizes/${sizeEntry._id}`, {
        size: data.size, sku: data.sku, barcode: data.barcode, fitDetails: data.fitDetails,
        mrpMinor: toMinorSafe(data.mrp), sellingPriceMinor: toMinorSafe(data.selling),
      });
      onDone(`Updated ${color} size ${data.size}.`);
    } catch (requestError) {
      setError(errorText(requestError));
      setSaving(false);
    }
  });
  return (
    <Drawer title={`Edit size: ${color} / ${sizeEntry.size}`} onClose={onClose}>
      <form onSubmit={save} noValidate className="stack">
        <Notice message={error} tone="error" />
        <div className="form-grid two">
          <FormField label="Size" field="size" errors={form.errors}><input className="input" maxLength={12} {...form.bind("size")} /></FormField>
          <FormField label="SKU" field="sku" errors={form.errors}><input className="input" maxLength={40} {...form.bind("sku", { transform: (value) => value.toUpperCase() })} /></FormField>
          <FormField label="Barcode" field="barcode" errors={form.errors} optional><input className="input" maxLength={80} {...form.bind("barcode")} /></FormField>
          <FormField label="Fit details" field="fitDetails" errors={form.errors} optional><input className="input" maxLength={500} {...form.bind("fitDetails")} /></FormField>
          <FormField label="MRP (₹)" field="mrp" errors={form.errors}><input className="input" inputMode="decimal" {...form.bind("mrp")} /></FormField>
          <FormField label="Selling price (₹)" field="selling" errors={form.errors}><input className="input" inputMode="decimal" {...form.bind("selling")} /></FormField>
        </div>
        <p className="hint">Use Adjust stock to change quantities.</p>
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? "Saving..." : "Save size"}</button>
      </form>
    </Drawer>
  );
};

const AddSize = ({ product, variant, onDone }) => {
  const suggestSku = (size) => `${(product.brand || "SKU").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase()}-${product._id.slice(-5).toUpperCase()}-${variant.color.slice(0, 4).toUpperCase()}-${size.toUpperCase()}`;
  const form = useZodForm(sizeSchema, { size: "", sku: "", barcode: "", fitDetails: "", mrp: "", selling: "" });
  const [error, setError] = useState("");
  const save = form.submit(async (data) => {
    setError("");
    try {
      await request.post(`/variants/${variant._id}/sizes`, {
        size: data.size,
        sku: data.sku,
        barcode: data.barcode || undefined,
        fitDetails: data.fitDetails || undefined,
        mrpMinor: toMinorSafe(data.mrp),
        sellingPriceMinor: toMinorSafe(data.selling),
      });
      form.reset({ size: "", sku: "", barcode: "", fitDetails: "", mrp: "", selling: "" });
      onDone(`Added size ${data.size} in ${variant.color}. Add stock to make it available.`);
    } catch (requestError) {
      setError(errorText(requestError));
    }
  });

  return (
    <details className="add-size">
      <summary className="btn btn-sm">Add size entry</summary>
      <div className="stack" style={{ padding: "16px 0" }}>
        <Notice message={error} tone="error" />
        <form onSubmit={save} noValidate className="stack">
          <div className="form-grid two">
            <FormField label="Size" field={`size-${variant._id}`} errors={{ [`size-${variant._id}`]: form.errors.size }}>
              <input className="input" maxLength={12} value={form.values.size}
                aria-invalid={form.errors.size ? "true" : undefined}
                onChange={(event) => {
                  form.set("size", event.target.value);
                  form.set("sku", suggestSku(event.target.value));
                }} />
            </FormField>
            <FormField label="SKU" field={`sku-${variant._id}`} errors={{ [`sku-${variant._id}`]: form.errors.sku }}>
              <input className="input" maxLength={40} value={form.values.sku}
                aria-invalid={form.errors.sku ? "true" : undefined}
                onChange={(event) => form.set("sku", event.target.value.toUpperCase())} />
            </FormField>
            <FormField label="Barcode" field={`barcode-${variant._id}`} errors={{}} optional>
              <input className="input" maxLength={80} value={form.values.barcode}
                onChange={(event) => form.set("barcode", event.target.value)} />
            </FormField>
            <FormField label="Fit details" field={`fit-${variant._id}`} errors={{}} optional>
              <input className="input" maxLength={500} value={form.values.fitDetails}
                onChange={(event) => form.set("fitDetails", event.target.value)} />
            </FormField>
            <FormField label="MRP (₹)" field={`mrp-${variant._id}`} errors={{ [`mrp-${variant._id}`]: form.errors.mrp }}>
              <input className="input" inputMode="decimal" value={form.values.mrp}
                aria-invalid={form.errors.mrp ? "true" : undefined}
                onChange={(event) => form.set("mrp", event.target.value)} />
            </FormField>
            <FormField label="Selling price (₹)" field={`selling-${variant._id}`} errors={{ [`selling-${variant._id}`]: form.errors.selling }}>
              <input className="input" inputMode="decimal" value={form.values.selling}
                aria-invalid={form.errors.selling ? "true" : undefined}
                onChange={(event) => form.set("selling", event.target.value)} />
            </FormField>
          </div>
          <button type="submit" className="btn btn-primary">Create size entry</button>
        </form>
      </div>
    </details>
  );
};

const Inventory = () => {
  const [params, setParams] = useSearchParams();
  const productId = params.get("product") || "";
  const products = useApi("/products");
  const variants = useApi(productId ? `/variants/product/${productId}` : null);
  const [adjusting, setAdjusting] = useState(null);
  const [editingColor, setEditingColor] = useState(null);
  const [editingSize, setEditingSize] = useState(null);
  const [visibilityBusy, setVisibilityBusy] = useState("");
  const [flash, setFlash] = useState(null);
  const options = useMemo(() => (products.data || []).map((product) => ({
    id: product._id,
    label: `${product.brand} · ${product.name}`,
    meta: product.gender,
  })), [products.data]);
  const product = (products.data || []).find((item) => item._id === productId);
  const colorVariants = variants.data || [];
  const sizes = colorVariants.flatMap((variant) => (variant.sizes || []).map((size) => ({ ...size, color: variant.color })));
  const totals = sizes.reduce((total, size) => ({
    onHand: total.onHand + size.onHand,
    available: total.available + size.onHand - size.reserved,
  }), { onHand: 0, available: 0 });

  const toggleParent = async (variant) => {
    setVisibilityBusy(variant._id);
    setFlash(null);
    try {
      await request.put(`/variants/${variant._id}`, { isActive: !variant.isActive });
      await variants.reload();
      setFlash({ tone: "success", text: `${variant.color} is ${variant.isActive ? "hidden from" : "visible in"} the store.` });
    } catch (error) {
      setFlash({ tone: "error", text: errorText(error) });
    } finally {
      setVisibilityBusy("");
    }
  };
  const toggleSize = async (size) => {
    setVisibilityBusy(size._id);
    setFlash(null);
    try {
      await request.put(`/variants/sizes/${size._id}`, { isActive: !size.isActive });
      await variants.reload();
      setFlash({ tone: "success", text: `Size ${size.size} is ${size.isActive ? "hidden from" : "visible in"} the store when its color is visible.` });
    } catch (error) {
      setFlash({ tone: "error", text: errorText(error) });
    } finally {
      setVisibilityBusy("");
    }
  };
  const toggleSalesPause = async (entry, isVariant) => {
    setVisibilityBusy(entry._id);
    setFlash(null);
    const salesPaused = !entry.salesPaused;
    try {
      await request.put(isVariant ? `/variants/${entry._id}` : `/variants/sizes/${entry._id}`, { salesPaused });
      await variants.reload();
      const label = isVariant ? `${entry.color} variant` : `Size ${entry.size}`;
      setFlash({ tone: "success", text: salesPaused
        ? `${label} is marked out of stock. Stock and existing reservations are unchanged.`
        : `${label} can sell again if it is visible and has stock.` });
    } catch (error) {
      setFlash({ tone: "error", text: errorText(error) });
    } finally {
      setVisibilityBusy("");
    }
  };

  return (
    <>
      <PageHeader title="Inventory" description="Manage color images and size-level pricing and stock." />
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
            <Panel><EmptyState title="Choose a product">Choose a product to manage its color variants and sizes.</EmptyState></Panel>
          ) : (
            <>
              {product ? (
                <section className="product-strip">
                  <div>
                    <strong>{product.brand}</strong>
                    <span className="hint" style={{ margin: 0 }}>{product.name}</span>
                  </div>
                  <span className="row-gap">
                    <span className="kpi-mini"><b>{totals.available}</b> unreserved</span>
                    <span className="kpi-mini"><b>{totals.onHand}</b> on hand</span>
                    <Link className="btn btn-sm" to={`/product/${product._id}`}>Edit product</Link>
                  </span>
                </section>
              ) : null}
              <DataState api={variants} isEmpty={!colorVariants.length}
                empty={<EmptyState title="No color variants">Add a color and its images, then create size entries for that color.</EmptyState>}>
                <div className="stack">
                  {colorVariants.map((variant) => (
                    <Panel key={variant._id} title={variant.color}>
                      <div className="inventory-variant-summary">
                        {variant.images?.[0]?.url ? <img src={variant.images[0].url} alt={`${variant.color} variant`} width="48" height="64" /> : null}
                        <div className="inventory-variant-info">
                          <strong>{`${variant.sizes.length} ${variant.sizes.length === 1 ? "size" : "sizes"}`}</strong>
                          <StatusChip status={variant.isActive ? "active" : "disabled"}
                            label={variant.isActive ? "Variant visible" : "Variant hidden"} />
                          {variant.salesPaused && <StatusChip status="failed" label="Out of stock (manual)" />}
                        </div>
                        <div className="inventory-variant-actions">
                          <button type="button" className="btn btn-sm" onClick={() => setEditingColor(variant)}
                            aria-label={`Edit ${variant.color} variant`}>Edit variant</button>
                          <button type="button" className="btn btn-sm" disabled={Boolean(visibilityBusy)}
                            onClick={() => toggleParent(variant)}
                            aria-label={`${variant.isActive ? "Hide" : "Show"} ${variant.color} variant`}>
                            {variant.isActive ? "Hide variant" : "Show variant"}
                          </button>
                          <button type="button" className="btn btn-sm" disabled={Boolean(visibilityBusy)}
                            onClick={() => toggleSalesPause(variant, true)}
                            aria-label={`${variant.salesPaused ? "Resume sales for" : "Set out of stock for"} ${variant.color} variant`}>
                            {variant.salesPaused ? "Resume variant sales" : "Set variant out of stock"}
                          </button>
                        </div>
                      </div>
                      <div className="table-wrap">
                        <table className="table inventory-table">
                          <thead>
                            <tr><th>Size</th><th>SKU</th><th>Price</th><th>Stock</th><th>Status</th><th>Actions</th></tr>
                          </thead>
                          <tbody>
                            {variant.sizes.map((size) => {
                              const available = size.onHand - size.reserved;
                              return (
                                <tr key={size._id}>
                                  <td><strong>{size.size}</strong></td>
                                  <td className="mono inventory-sku">{size.sku}</td>
                                  <td>
                                    <div><Money minor={size.sellingPriceMinor} /></div>
                                    <span className="sub">MRP <Money minor={size.mrpMinor} /></span>
                                  </td>
                                  <td>
                                    <strong className={available <= 0 ? "delta-down" : available <= 3 ? "warn-text" : ""}>{available} unreserved</strong>
                                    <span className="sub">{size.onHand} on hand · {size.reserved} held</span>
                                  </td>
                                  <td>
                                    <div className="inventory-statuses">
                                      <StatusChip status={size.salesPaused || variant.salesPaused || available <= 0 ? "failed" : available <= 3 ? "pending" : "active"}
                                        label={size.salesPaused ? "Out of stock (manual)" : variant.salesPaused ? "Out of stock (variant)" : available <= 0 ? "Out of stock" : available <= 3 ? "Low stock" : "In stock"} />
                                      <StatusChip status={size.isActive && variant.isActive ? "active" : "disabled"}
                                        label={!size.isActive ? "Size hidden" : !variant.isActive ? "Variant hidden" : "Size visible"} />
                                    </div>
                                  </td>
                                  <td>
                                    <div className="inventory-size-actions">
                                      <button type="button" className="btn btn-sm" onClick={() => setEditingSize({ size, color: variant.color })}
                                        aria-label={`Edit ${variant.color} size ${size.size}`}>Edit</button>
                                      <button type="button" className="btn btn-sm" onClick={() => setAdjusting({ size, color: variant.color })}
                                        aria-label={`Adjust stock for ${variant.color} size ${size.size}`}>Adjust stock</button>
                                      <button type="button" className="btn btn-sm" disabled={Boolean(visibilityBusy)}
                                        onClick={() => toggleSize(size)} aria-label={`${size.isActive ? "Hide" : "Show"} ${variant.color} size ${size.size}`}>
                                        {size.isActive ? "Hide size" : "Show size"}
                                      </button>
                                      <button type="button" className="btn btn-sm" disabled={Boolean(visibilityBusy)}
                                        onClick={() => toggleSalesPause(size, false)}
                                        aria-label={`${size.salesPaused ? "Resume sales for" : "Set out of stock for"} ${variant.color} size ${size.size}`}>
                                        {size.salesPaused ? "Resume size sales" : "Set size out of stock"}
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <AddSize product={product} variant={variant}
                        onDone={(text) => { setFlash({ tone: "success", text }); variants.reload(); }} />
                    </Panel>
                  ))}
                </div>
              </DataState>
              {product ? <AddColorVariant product={product}
                onDone={(text) => { setFlash({ tone: "success", text }); variants.reload(); }} /> : null}
            </>
          )}
        </div>
      </div>
      {adjusting ? (
        <AdjustDrawer sizeEntry={adjusting.size} color={adjusting.color} onClose={() => setAdjusting(null)}
          onDone={(text) => { setAdjusting(null); setFlash({ tone: "success", text }); variants.reload(); }} />
      ) : null}
      {editingColor ? (
        <EditColorDrawer variant={editingColor} onClose={() => setEditingColor(null)}
          onDone={(text) => { setEditingColor(null); setFlash({ tone: "success", text }); variants.reload(); }} />
      ) : null}
      {editingSize ? (
        <EditSizeDrawer sizeEntry={editingSize.size} color={editingSize.color} onClose={() => setEditingSize(null)}
          onDone={(text) => { setEditingSize(null); setFlash({ tone: "success", text }); variants.reload(); }} />
      ) : null}
    </>
  );
};

export default Inventory;
