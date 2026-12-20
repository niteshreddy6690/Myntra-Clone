import { useMemo, useState } from "react";
import { z } from "zod";
import { request } from "../utils/api/axios";
import DeleteDialog from "../ui/DeleteDialog";
import { DataState, Drawer, EmptyState, Notice, PageHeader, Panel, StatusChip, errorText, useApi } from "../ui/kit";
import { FormField, PickList, flattenCategories, useZodForm, zText } from "../ui/form";

const STORE_URL = process.env.REACT_APP_STORE_URL || "http://localhost:3000";

const schema = z.object({
  slug: z.string().trim().min(2, "At least 2 characters").max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase words joined by single hyphens, e.g. men-tshirts"),
  title: zText("Title", 100),
  gender: z.enum(["", "men", "women", "boys", "girls", "unisex"]),
  categoryIds: z.array(z.string()),
  brands: z.array(z.string()),
  isActive: z.boolean(),
}).refine((v) => v.gender || v.categoryIds.length || v.brands.length,
  { path: ["categoryIds"], message: "Pick at least a gender, a category or a brand, or the page shows the whole store" });

const blank = { slug: "", title: "", gender: "", categoryIds: [], brands: [], isActive: true };

const ListingPages = () => {
  const api = useApi("/collections");
  const categoriesApi = useApi("/category");
  const productsApi = useApi("/products");
  const [editing, setEditing] = useState(null);
  const [flash, setFlash] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const categories = useMemo(() => flattenCategories(categoriesApi.data), [categoriesApi.data]);
  const brandOptions = useMemo(() => [...new Set((productsApi.data || []).map((p) => p.brand).filter(Boolean))].sort()
    .map((b) => ({ id: b, label: b })), [productsApi.data]);
  const labelOf = (id) => categories.find((c) => c.id === id)?.label || "Removed category";
  const rows = api.data || [];

  const remove = async (doc) => {
    setDeleteBusy(true);
    try {
      await request.delete(`/collections/${doc._id}`);
      setDeleting(null);
      setFlash({ tone: "success", text: `Deleted /${doc.slug}.` });
      api.reload();
    } catch (err) {
      setDeleting(null);
      setFlash({ tone: "error", text: errorText(err) });
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Listing pages"
        description="A listing page is a store URL such as /men-tshirts that shows a saved filter. Link to it from the storefront menu.">
        <button type="button" className="btn btn-primary" onClick={() => setEditing({ doc: null })}>New listing page</button>
      </PageHeader>
      <Notice message={flash?.text} tone={flash?.tone} />
      <Panel bodyless>
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title="No listing pages yet">Store URLs without a saved page are matched automatically from category names.</EmptyState>}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Page</th><th>Shows</th><th>Status</th><th /></tr></thead>
              <tbody>
                {rows.map((doc) => (
                  <tr key={doc._id}>
                    <td>
                      <strong>{doc.title}</strong>
                      <a className="sub mono" href={`${STORE_URL}/${doc.slug}`} target="_blank" rel="noreferrer">{`/${doc.slug}`}</a>
                    </td>
                    <td>
                      <span className="row-gap">
                        {doc.gender ? <span className="chip capitalize">{doc.gender}</span> : null}
                        {doc.categoryIds.map((id) => <span key={id} className="chip" style={{ textTransform: "none" }}>{labelOf(id)}</span>)}
                        {doc.brands.map((b) => <span key={b} className="chip chip-info" style={{ textTransform: "none" }}>{b}</span>)}
                      </span>
                    </td>
                    <td><StatusChip status={doc.isActive ? "active" : "disabled"} label={doc.isActive ? "Live" : "Off"} /></td>
                    <td>
                      <span className="table-actions">
                        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing({ doc })}>Edit</button>
                        <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => setDeleting(doc)}>Delete</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DataState>
      </Panel>
      {deleting && <DeleteDialog title="Delete listing page"
        description={`Delete /${deleting.slug}? The URL will fall back to automatic matching.`}
        busy={deleteBusy} onCancel={() => setDeleting(null)} onConfirm={() => remove(deleting)} />}
      {editing ? (
        <PageEditor doc={editing.doc} categories={categories} brandOptions={brandOptions} onClose={() => setEditing(null)}
          onSaved={(text) => { setEditing(null); setFlash({ tone: "success", text }); api.reload(); }} />
      ) : null}
    </>
  );
};

const PageEditor = ({ doc, categories, brandOptions, onClose, onSaved }) => {
  const form = useZodForm(schema, doc ? {
    slug: doc.slug, title: doc.title, gender: doc.gender || "", categoryIds: doc.categoryIds, brands: doc.brands, isActive: doc.isActive,
  } : blank);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = form.submit(async (data) => {
    setBusy(true);
    setError("");
    const body = { title: data.title, categoryIds: data.categoryIds, brands: data.brands, isActive: data.isActive };
    try {
      if (doc) await request.put(`/collections/${doc._id}`, { ...body, gender: data.gender || null });
      else await request.post("/collections", { ...body, slug: data.slug, ...(data.gender ? { gender: data.gender } : {}) });
      onSaved(doc ? "Saved." : `Created. It's live at /${data.slug}.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  });

  return (
    <Drawer title={doc ? `Edit /${doc.slug}` : "New listing page"} onClose={onClose}>
      <form onSubmit={save} noValidate className="stack">
        <Notice message={error} tone="error" />
        <FormField label="Title" field="title" errors={form.errors} hint="Page heading, e.g. Men T-Shirts">
          <input className="input" maxLength={100} {...form.bind("title")} autoFocus />
        </FormField>
        <FormField label="URL" field="slug" errors={form.errors} hint={doc ? "URLs can't be changed" : "e.g. men-tshirts"}>
          <div className="phone-input"><span aria-hidden="true">/</span>
            <input className="input" maxLength={80} disabled={Boolean(doc)}
              {...form.bind("slug", { transform: (v) => v.toLowerCase().replace(/[^a-z0-9-]/g, "") })} />
          </div>
        </FormField>
        <FormField label="Gender" field="gender" errors={form.errors}>
          <div className="segmented" role="radiogroup" aria-label="Gender">
            {["", "men", "women", "boys", "girls", "unisex"].map((g) => (
              <label key={g || "any"} className={form.values.gender === g ? "on" : ""}>
                <input type="radio" name="gender" checked={form.values.gender === g} onChange={() => form.set("gender", g)} />
                {g || "any"}
              </label>
            ))}
          </div>
        </FormField>
        <FormField label="Categories" field="categoryIds" errors={form.errors} optional hint="Sub-categories are included automatically">
          <PickList id="f-categoryIds" multiple options={categories} value={form.values.categoryIds}
            onChange={(v) => form.set("categoryIds", v)} placeholder="Search categories" invalid={Boolean(form.errors.categoryIds)} />
        </FormField>
        <FormField label="Brands" field="brands" errors={form.errors} optional>
          <PickList id="f-brands" multiple options={brandOptions} value={form.values.brands}
            onChange={(v) => form.set("brands", v)} placeholder="Search brands" />
        </FormField>
        <label className="switch">
          <input type="checkbox" checked={form.values.isActive} onChange={(e) => form.set("isActive", e.target.checked)} />
          <span>{form.values.isActive ? "Live in the store" : "Off, the URL falls back to automatic matching"}</span>
        </label>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving..." : "Save page"}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Drawer>
  );
};

export default ListingPages;
