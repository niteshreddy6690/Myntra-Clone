import { useMemo, useState } from "react";
import { z } from "zod";
import { request } from "../utils/api/axios";
import {
  DataState, Drawer, EmptyState, Notice, PageHeader, Panel, StatusChip, errorText, formatDateTime, useApi,
} from "../ui/kit";
import { FormField, PickList, flattenCategories, fromMinorText, toLocalInput, toMinorSafe, useZodForm, zText } from "../ui/form";

const optionalNumber = z.union([z.literal(""), z.coerce.number().min(0, "Can't be negative")]);

// Rules shared by sales and coupons: the amount, the time window and what it applies to.
const termsShape = {
  discountType: z.enum(["percentage", "fixed"]),
  value: z.coerce.number({ invalid_type_error: "Enter a number" }).positive("Must be more than 0"),
  maxDiscount: optionalNumber,
  startsAt: z.string().min(1, "Choose a start time"),
  endsAt: z.string().min(1, "Choose an end time"),
  productIds: z.array(z.string()),
  categoryIds: z.array(z.string()),
};
const termsRules = (schema) => schema
  .refine((v) => v.discountType !== "percentage" || v.value <= 90, { path: ["value"], message: "Keep percentage discounts at 90% or less" })
  .refine((v) => !v.startsAt || !v.endsAt || new Date(v.endsAt) > new Date(v.startsAt), { path: ["endsAt"], message: "End must be after the start" });

const saleSchema = termsRules(z.object({ name: zText("Name", 100), priority: z.coerce.number().int("Whole number").min(0).max(100), ...termsShape }));
const couponSchema = termsRules(z.object({
  code: z.string().trim().min(3, "At least 3 characters").max(20).regex(/^[A-Z0-9]+$/, "Capital letters and numbers only"),
  description: z.string().max(200),
  minSubtotal: optionalNumber,
  usageLimit: z.union([z.literal(""), z.coerce.number().int("Whole number").min(1, "At least 1")]),
  perUserLimit: z.coerce.number().int("Whole number").min(1, "At least 1").max(100),
  excludePromotedItems: z.boolean(),
  ...termsShape,
}));

const inDays = (days) => toLocalInput(new Date(Date.now() + days * 86400000));
const blankTerms = () => ({ discountType: "percentage", value: "", maxDiscount: "", startsAt: toLocalInput(new Date()),
  endsAt: inDays(7), productIds: [], categoryIds: [] });

const termsPayload = (d) => ({
  discountType: d.discountType,
  value: d.discountType === "fixed" ? toMinorSafe(d.value) : d.value,
  maxDiscountMinor: d.maxDiscount === "" ? null : toMinorSafe(d.maxDiscount),
  startsAt: new Date(d.startsAt).toISOString(),
  endsAt: new Date(d.endsAt).toISOString(),
  productIds: d.productIds,
  categoryIds: d.categoryIds,
});
const termsFromDoc = (doc) => ({
  discountType: doc.discountType,
  value: doc.discountType === "fixed" ? fromMinorText(doc.value) : String(doc.value),
  maxDiscount: fromMinorText(doc.maxDiscountMinor),
  startsAt: toLocalInput(doc.startsAt),
  endsAt: toLocalInput(doc.endsAt),
  productIds: doc.productIds || [],
  categoryIds: doc.categoryIds || [],
});

const rupee = (minor) => `₹${(minor / 100).toLocaleString("en-IN")}`;
const describe = (doc) => (doc.discountType === "fixed" ? `${rupee(doc.value)} off` : `${doc.value}% off`) +
  (doc.maxDiscountMinor ? `, up to ${rupee(doc.maxDiscountMinor)}` : "");

// Live, scheduled, ended or switched off: what the shopper sees right now.
const phaseOf = (doc) => {
  if (doc.status !== "active") return { status: "disabled", label: "Off" };
  const now = new Date();
  if (now < new Date(doc.startsAt)) return { status: "scheduled", label: "Scheduled" };
  if (now >= new Date(doc.endsAt)) return { status: "ended", label: "Ended" };
  return { status: "live", label: "Live" };
};

const useTargets = () => {
  const products = useApi("/products");
  const categories = useApi("/category");
  return {
    productOptions: useMemo(() => (products.data || []).map((p) => ({ id: p._id, label: `${p.brand} · ${p.description}` })), [products.data]),
    categoryOptions: useMemo(() => flattenCategories(categories.data), [categories.data]),
  };
};

const TermsFields = ({ form, targets }) => {
  const { values, errors, bind, set } = form;
  return (
    <>
      <div className="form-grid two">
        <FormField label="Discount type" field="discountType" errors={errors}>
          <div className="segmented" role="radiogroup" aria-label="Discount type">
            {[["percentage", "Percent off"], ["fixed", "Rupees off"]].map(([v, label]) => (
              <label key={v} className={values.discountType === v ? "on" : ""}>
                <input type="radio" name="discountType" checked={values.discountType === v} onChange={() => set("discountType", v)} />
                {label}
              </label>
            ))}
          </div>
        </FormField>
        <FormField label={values.discountType === "fixed" ? "Amount (₹)" : "Percent"} field="value" errors={errors}>
          <input className="input" inputMode="decimal" {...bind("value")} />
        </FormField>
        <FormField label="Cap (₹)" field="maxDiscount" errors={errors} optional hint="Largest discount on one order">
          <input className="input" inputMode="decimal" {...bind("maxDiscount")} />
        </FormField>
        <span />
        <FormField label="Starts" field="startsAt" errors={errors}>
          <input className="input" type="datetime-local" {...bind("startsAt")} />
        </FormField>
        <FormField label="Ends" field="endsAt" errors={errors}>
          <input className="input" type="datetime-local" {...bind("endsAt")} />
        </FormField>
      </div>
      <FormField label="Only these categories" field="categoryIds" errors={errors} optional hint="Empty means every category">
        <PickList id="f-categoryIds" multiple options={targets.categoryOptions} value={values.categoryIds}
          onChange={(v) => set("categoryIds", v)} placeholder="Search categories" />
      </FormField>
      <FormField label="Only these products" field="productIds" errors={errors} optional hint="Empty means every product">
        <PickList id="f-productIds" multiple options={targets.productOptions} value={values.productIds}
          onChange={(v) => set("productIds", v)} placeholder="Search products" />
      </FormField>
    </>
  );
};

const Editor = ({ title, schema, initial, children, onSubmit, onClose }) => {
  const form = useZodForm(schema, initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = form.submit(async (data) => {
    setBusy(true);
    setError("");
    try { await onSubmit(data); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  });
  return (
    <Drawer title={title} onClose={onClose}>
      <form onSubmit={save} noValidate className="stack">
        <Notice message={error} tone="error" />
        {children(form)}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : "Save"}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
};

const DiscountPage = ({ kind }) => {
  const isSale = kind === "sale";
  const path = isSale ? "/promotions" : "/coupons";
  const api = useApi(path);
  const targets = useTargets();
  const [editing, setEditing] = useState(null);
  const [flash, setFlash] = useState(null);
  const [filter, setFilter] = useState("");

  const rows = (api.data || []).filter((d) => !filter || phaseOf(d).status === filter);

  const toggle = async (doc) => {
    try {
      await request.put(`${path}/${doc._id}`, { status: doc.status === "active" ? "disabled" : "active" });
      api.reload();
    } catch (err) {
      setFlash({ tone: "error", text: errorText(err) });
    }
  };

  const initial = (doc) => {
    if (isSale) return doc ? { name: doc.name, priority: String(doc.priority || 0), ...termsFromDoc(doc) } : { name: "", priority: "0", ...blankTerms() };
    return doc ? {
      code: doc.code, description: doc.description || "", minSubtotal: fromMinorText(doc.minSubtotalMinor || null),
      usageLimit: doc.usageLimit ? String(doc.usageLimit) : "", perUserLimit: String(doc.perUserLimit || 1),
      excludePromotedItems: Boolean(doc.excludePromotedItems), ...termsFromDoc(doc),
    } : { code: "", description: "", minSubtotal: "", usageLimit: "", perUserLimit: "1", excludePromotedItems: false, ...blankTerms() };
  };

  const submit = async (data) => {
    const id = editing?.doc?._id;
    const body = isSale ? { name: data.name, priority: data.priority, ...termsPayload(data) } : {
      ...(id ? {} : { code: data.code }),
      description: data.description || undefined,
      minSubtotalMinor: data.minSubtotal === "" ? 0 : toMinorSafe(data.minSubtotal),
      usageLimit: data.usageLimit === "" ? null : data.usageLimit,
      perUserLimit: data.perUserLimit,
      excludePromotedItems: data.excludePromotedItems,
      ...termsPayload(data),
    };
    if (id) await request.put(`${path}/${id}`, body);
    else await request.post(path, Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null)));
    setEditing(null);
    setFlash({ tone: "success", text: id ? "Saved." : `${isSale ? "Sale" : "Coupon"} created.` });
    api.reload();
  };

  const scope = (doc) => {
    const parts = [];
    if (doc.categoryIds?.length) parts.push(`${doc.categoryIds.length} categor${doc.categoryIds.length === 1 ? "y" : "ies"}`);
    if (doc.productIds?.length) parts.push(`${doc.productIds.length} product${doc.productIds.length === 1 ? "" : "s"}`);
    return parts.join(", ") || "Everything";
  };

  return (
    <>
      <PageHeader title={isSale ? "Sales" : "Coupons"}
        description={isSale
          ? "Automatic discounts shown on product prices. When two sales overlap, the higher priority wins."
          : "Codes shoppers enter in the bag. A coupon stacks on top of any sale price unless you exclude sale items."}>
        <button type="button" className="btn btn-primary" onClick={() => setEditing({ doc: null })}>
          {isSale ? "New sale" : "New coupon"}
        </button>
      </PageHeader>
      <Notice message={flash?.text} tone={flash?.tone} />
      <Panel bodyless>
        <div className="toolbar">
          <div className="tabs" role="group" aria-label="Filter">
            {[["", "All"], ["live", "Live"], ["scheduled", "Scheduled"], ["ended", "Ended"], ["disabled", "Off"]].map(([v, label]) => (
              <button key={label} type="button" className={`tab${filter === v ? " active" : ""}`} aria-pressed={filter === v}
                onClick={() => setFilter(v)}>{label}</button>
            ))}
          </div>
        </div>
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title={filter ? "Nothing in this view" : isSale ? "No sales yet" : "No coupons yet"}
            action={filter ? null : <button type="button" className="btn btn-primary" onClick={() => setEditing({ doc: null })}>{isSale ? "New sale" : "New coupon"}</button>} />}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{isSale ? "Sale" : "Code"}</th><th>Discount</th><th>Applies to</th><th>Runs</th>
                  {isSale ? <th className="num">Priority</th> : <th className="num">Used</th>}
                  <th>Status</th><th />
                </tr>
              </thead>
              <tbody>
                {rows.map((doc) => {
                  const phase = phaseOf(doc);
                  return (
                    <tr key={doc._id}>
                      <td>
                        <strong className={isSale ? "" : "mono"}>{isSale ? doc.name : doc.code}</strong>
                        {!isSale && doc.description ? <span className="sub">{doc.description}</span> : null}
                        {!isSale && doc.minSubtotalMinor ? <span className="sub">{`Orders over ${rupee(doc.minSubtotalMinor)}`}</span> : null}
                      </td>
                      <td>{describe(doc)}</td>
                      <td>{scope(doc)}</td>
                      <td><span className="sub" style={{ color: "inherit" }}>{formatDateTime(doc.startsAt)}</span><span className="sub">{`to ${formatDateTime(doc.endsAt)}`}</span></td>
                      <td className="num">{isSale ? doc.priority : `${doc.usedCount || 0}${doc.usageLimit ? ` / ${doc.usageLimit}` : ""}`}</td>
                      <td><StatusChip status={phase.status} label={phase.label} /></td>
                      <td>
                        <span className="table-actions">
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing({ doc })}>Edit</button>
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => toggle(doc)}>
                            {doc.status === "active" ? "Turn off" : "Turn on"}
                          </button>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </DataState>
      </Panel>

      {editing ? (
        <Editor title={editing.doc ? `Edit ${isSale ? editing.doc.name : editing.doc.code}` : isSale ? "New sale" : "New coupon"}
          schema={isSale ? saleSchema : couponSchema} initial={initial(editing.doc)} onSubmit={submit} onClose={() => setEditing(null)}>
          {(form) => (
            <>
              {isSale ? (
                <div className="form-grid two">
                  <FormField label="Name" field="name" errors={form.errors} hint="Internal, e.g. End of season sale">
                    <input className="input" maxLength={100} {...form.bind("name")} autoFocus />
                  </FormField>
                  <FormField label="Priority" field="priority" errors={form.errors} hint="0 to 100, higher wins">
                    <input className="input" inputMode="numeric" {...form.bind("priority")} />
                  </FormField>
                </div>
              ) : (
                <>
                  <div className="form-grid two">
                    <FormField label="Code" field="code" errors={form.errors} hint={editing.doc ? "Codes can't be changed" : "e.g. FIRST200"}>
                      <input className="input mono" maxLength={20} disabled={Boolean(editing.doc)} autoFocus
                        {...form.bind("code", { transform: (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "") })} />
                    </FormField>
                    <FormField label="Minimum order (₹)" field="minSubtotal" errors={form.errors} optional>
                      <input className="input" inputMode="decimal" {...form.bind("minSubtotal")} />
                    </FormField>
                  </div>
                  <FormField label="Description" field="description" errors={form.errors} optional hint="Shown to shoppers">
                    <input className="input" maxLength={200} {...form.bind("description")} />
                  </FormField>
                </>
              )}
              <TermsFields form={form} targets={targets} />
              {!isSale ? (
                <>
                  <div className="form-grid two">
                    <FormField label="Total uses" field="usageLimit" errors={form.errors} optional hint="Empty means unlimited">
                      <input className="input" inputMode="numeric" {...form.bind("usageLimit")} />
                    </FormField>
                    <FormField label="Uses per customer" field="perUserLimit" errors={form.errors}>
                      <input className="input" inputMode="numeric" {...form.bind("perUserLimit")} />
                    </FormField>
                  </div>
                  <label className="switch">
                    <input type="checkbox" checked={form.values.excludePromotedItems}
                      onChange={(e) => form.set("excludePromotedItems", e.target.checked)} />
                    <span>Don't apply to items already on sale</span>
                  </label>
                </>
              ) : null}
            </>
          )}
        </Editor>
      ) : null}
    </>
  );
};

export const Sales = () => <DiscountPage kind="sale" />;
export const Coupons = () => <DiscountPage kind="coupon" />;
