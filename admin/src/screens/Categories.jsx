import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { z } from "zod";
import { request } from "../utils/api/axios";
import DeleteDialog from "../ui/DeleteDialog";
import { DataState, EmptyState, Notice, PageHeader, Panel, errorText, useApi } from "../ui/kit";
import { FormField, PickList, flattenCategories, useZodForm, zText } from "../ui/form";

const slugify = (text) => text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const schema = z.object({
  parentId: z.string(),
  name: zText("Name", 60),
  namepath: z.string().trim().min(1, "URL name is required").max(80)
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers and hyphens only"),
});

const countProducts = (products) => {
  const counts = {};
  (products || []).forEach((p) => {
    const id = p.categories?._id || p.categories;
    if (id) counts[id] = (counts[id] || 0) + 1;
  });
  return counts;
};

// Sums a node's own products with every descendant's.
const totalFor = (node, counts) => (counts[node._id] || 0) + (node.children || []).reduce((n, c) => n + totalFor(c, counts), 0);

const TreeRow = ({ node, depth, counts, open, toggle, onAddChild, onDelete, busyId }) => {
  const kids = node.children || [];
  const loaded = Boolean(counts);
  const own = loaded ? counts[node._id] || 0 : 0;
  const total = loaded ? totalFor(node, counts) : 0;
  const isOpen = open.has(node._id);
  const blocked = kids.length ? "Has sub-categories" : !loaded ? "Counting products" : own ? "Has products" : "";
  return (
    <li>
      <div className="tree-row" style={{ paddingLeft: 8 + depth * 20 }}>
        {kids.length ? (
          <button type="button" className="tree-toggle" aria-expanded={isOpen} onClick={() => toggle(node._id)}
            aria-label={`${isOpen ? "Collapse" : "Expand"} ${node.name}`}>
            <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
          </button>
        ) : <span className="tree-toggle-space" aria-hidden="true" />}
        <span className="tree-name">
          <strong className="capitalize">{node.name}</strong>
          <span className="hint" style={{ margin: 0 }}>{`/${node.namepath}`}</span>
        </span>
        <span className="tree-count" title={kids.length ? "Products here and in sub-categories" : "Products"}>
          {!loaded ? "Counting..." : total ? `${total} product${total === 1 ? "" : "s"}` : "Empty"}
        </span>
        <span className="row-gap tree-actions">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => onAddChild(node)}>Add inside</button>
          <button type="button" className="btn btn-quiet btn-sm danger-text" disabled={Boolean(blocked) || busyId === node._id}
            title={blocked ? `Can't delete: ${blocked.toLowerCase()}` : undefined} onClick={() => onDelete(node)}>
            Delete
          </button>
        </span>
      </div>
      {kids.length && isOpen ? (
        <ul className="tree">
          {kids.map((child) => (
            <TreeRow key={child._id} node={child} depth={depth + 1} counts={counts} open={open} toggle={toggle}
              onAddChild={onAddChild} onDelete={onDelete} busyId={busyId} />
          ))}
        </ul>
      ) : null}
    </li>
  );
};

const Categories = () => {
  const api = useApi("/category");
  const productsApi = useApi("/products");
  const [open, setOpen] = useState(() => new Set());
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [slugEdited, setSlugEdited] = useState(false);
  const form = useZodForm(schema, { parentId: "", name: "", namepath: "" });

  const counts = useMemo(() => (productsApi.data ? countProducts(productsApi.data) : null), [productsApi.data]);
  const flat = useMemo(() => flattenCategories(api.data), [api.data]);
  const byId = useMemo(() => {
    const map = {};
    const walk = (nodes) => (nodes || []).forEach((n) => { map[n._id] = n; walk(n.children); });
    walk(api.data);
    return map;
  }, [api.data]);

  const toggle = (id) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const expandAll = () => setOpen(new Set(flat.filter((c) => !c.leaf).map((c) => c.id)));

  const suggestSlug = (name, parentId) => {
    const parent = byId[parentId];
    return slugify([parent?.namepath, name].filter(Boolean).join(" "));
  };

  const setName = (name) => {
    form.set("name", name);
    if (!slugEdited) form.set("namepath", suggestSlug(name, form.values.parentId));
  };
  const setParent = (parentId) => {
    form.set("parentId", parentId);
    if (!slugEdited) form.set("namepath", suggestSlug(form.values.name, parentId));
  };

  const addChild = (node) => {
    setParent(node._id);
    setOpen((prev) => new Set(prev).add(node._id));
    document.getElementById("f-name")?.focus();
  };

  const create = form.submit(async (data) => {
    setBusy(true);
    setMessage(null);
    try {
      await request.post("/category", { name: data.name, namepath: data.namepath, parentId: data.parentId || null });
      setMessage({ tone: "success", text: `Added "${data.name.toLowerCase()}".` });
      form.reset({ parentId: data.parentId, name: "", namepath: "" });
      setSlugEdited(false);
      api.reload();
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  });

  const remove = async (node) => {
    setBusyId(node._id);
    try {
      await request.delete(`/category/${node._id}`);
      setDeleting(null);
      setMessage({ tone: "success", text: `Deleted "${node.name}".` });
      if (form.values.parentId === node._id) setParent("");
      api.reload();
    } catch (err) {
      setDeleting(null);
      setMessage({ tone: "error", text: errorText(err) });
    } finally {
      setBusyId(null);
    }
  };

  const parentLabel = flat.find((c) => c.id === form.values.parentId)?.label;

  return (
    <>
      <PageHeader title="Categories"
        description="The tree shoppers browse. Each product belongs to one category; listing pages can combine several." >
        <Link className="btn" to="/listing-pages">Listing pages</Link>
      </PageHeader>
      <Notice message={message?.text} tone={message?.tone} />
      <div className="editor">
        <Panel title="Category tree" bodyless
          actions={flat.length ? (
            <span className="row-gap">
              <button type="button" className="btn btn-quiet btn-sm" onClick={expandAll}>Expand all</button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen(new Set())}>Collapse all</button>
            </span>
          ) : null}>
          <DataState api={api} isEmpty={!flat.length}
            empty={<EmptyState title="No categories yet">Add a top-level one such as "men" using the form.</EmptyState>}>
            <ul className="tree tree-root">
              {(api.data || []).map((node) => (
                <TreeRow key={node._id} node={node} depth={0} counts={counts} open={open} toggle={toggle}
                  onAddChild={addChild} onDelete={setDeleting} busyId={busyId} />
              ))}
            </ul>
          </DataState>
        </Panel>

        <div className="editor-side">
          <Panel title="Add category">
            <form onSubmit={create} noValidate className="stack">
              <FormField label="Inside" field="parentId" errors={form.errors}
                hint={parentLabel ? `New category goes under ${parentLabel}` : "Leave empty for a top-level category"}>
                <PickList id="f-parentId" options={flat} value={form.values.parentId} onChange={setParent}
                  placeholder="Search for a parent" />
              </FormField>
              <FormField label="Name" field="name" errors={form.errors} hint="Shown in menus and breadcrumbs, e.g. tshirts">
                <input className="input" maxLength={60} {...form.bind("name")} onChange={(e) => setName(e.target.value)} />
              </FormField>
              <FormField label="URL name" field="namepath" errors={form.errors} hint="Must be unique, e.g. men-tshirts">
                <input className="input" maxLength={80} {...form.bind("namepath")}
                  onChange={(e) => { setSlugEdited(true); form.set("namepath", e.target.value.toLowerCase()); }} />
              </FormField>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Adding..." : "Add category"}</button>
            </form>
          </Panel>
          <p className="hint">Categories with products or sub-categories can't be deleted. Move the products first.</p>
        </div>
        {deleting && <DeleteDialog title="Delete category" description={`Delete the "${deleting.name}" category?`}
          busy={Boolean(busyId)} onCancel={() => setDeleting(null)} onConfirm={() => remove(deleting)} />}
      </div>
    </>
  );
};

export default Categories;
