import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";
import { request } from "../utils/api/axios";
import DeleteDialog from "../ui/DeleteDialog";
import { ErrorState, Loading, Notice, PageHeader, Panel, errorText, useApi } from "../ui/kit";
import { FormField, PickList, flattenCategories, zObjectId, zText } from "../ui/form";
import ProductVariantsEditor from "./ProductVariantsEditor";

const GENDERS = ["men", "women", "boys", "girls", "unisex"];
const schema = z.object({
  name: zText("Product name", 200),
  description: z.string().trim().max(2000, "Description is too long"),
  brand: zText("Brand", 60),
  gender: z.enum(GENDERS, { errorMap: () => ({ message: "Choose who it's for" }) }),
  categories: zObjectId("Choose a category"),
});
const blank = { name: "", description: "", brand: "", gender: "", categories: "" };

const draftVariants = (variants) => variants.map((variant) => ({
  ...variant,
  images: (variant.images || []).map(({ url, name, blurHashUrl }) => ({ url, name, blurHashUrl })),
  imageUrls: (variant.images || []).map((image) => image.url).join("\n"),
  isActive: Boolean(variant.isActive),
  salesPaused: Boolean(variant.salesPaused),
  sizes: (variant.sizes || []).map((size) => ({
    ...size, barcode: size.barcode || "", fitDetails: size.fitDetails || "",
    mrp: String(size.mrpMinor / 100), selling: String(size.sellingPriceMinor / 100),
    onHand: String(size.onHand), isActive: Boolean(size.isActive), salesPaused: Boolean(size.salesPaused),
  })),
}));

const moneyText = z.string().regex(/^\d+(?:\.\d{1,2})?$/, "Enter a valid price");
const editorSize = z.object({
  size: z.string().trim().min(1).max(12), sku: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9-_]+$/),
  barcode: z.string().trim().max(80), fitDetails: z.string().trim().max(500),
  mrp: moneyText, selling: moneyText, onHand: z.string().regex(/^\d+$/, "Enter whole stock units"),
}).refine((value) => Number(value.selling) <= Number(value.mrp), "Selling price cannot exceed MRP");

const editorPayload = (variants) => variants.map((variant) => {
  if (!variant.color.trim() || variant.color.trim().length > 40) throw new Error("Enter a color for each variant.");
  const images = variant.imageUrls.split("\n").map((url) => url.trim()).filter(Boolean).map((url) => {
    if (!/^https?:\/\//i.test(url)) throw new Error(`Enter valid image URLs for ${variant.color}.`);
    return variant.images.find((image) => image.url === url) || { url };
  });
  return {
    id: variant._id, updatedAt: variant.updatedAt, color: variant.color, images,
    isActive: variant.isActive, salesPaused: variant.salesPaused,
    sizes: variant.sizes.map((size) => {
      const parsed = editorSize.safeParse(size);
      if (!parsed.success) throw new Error(`${variant.color}, size ${size.size || "entry"}: ${parsed.error.issues[0].message}`);
      if (Number(size.onHand) < size.reserved) throw new Error(`${size.sku}: stock cannot be below held units.`);
      return {
        id: size._id, updatedAt: size.updatedAt, size: size.size, sku: size.sku, barcode: size.barcode,
        fitDetails: size.fitDetails, mrpMinor: Math.round(Number(size.mrp) * 100),
        sellingPriceMinor: Math.round(Number(size.selling) * 100), onHand: Number(size.onHand),
        isActive: size.isActive, salesPaused: size.salesPaused,
      };
    }),
  };
});

const ProductForm = () => {
  const { productId } = useParams();
  const editing = Boolean(productId);
  const navigate = useNavigate();
  const location = useLocation();
  const categoriesApi = useApi("/category");
  const productsApi = useApi("/products");
  const variantsApi = useApi(editing ? `/variants/product/${productId}` : null);
  const [values, setValues] = useState(blank);
  const [productUpdatedAt, setProductUpdatedAt] = useState(null);
  const [variantDraft, setVariantDraft] = useState([]);
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [loadState, setLoadState] = useState(editing ? "loading" : "ready");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [message, setMessage] = useState(location.state?.created
    ? { tone: "success", text: "Product added. Set up color variants, sizes and stock in Inventory." }
    : null);

  const validate = (next) => {
    const result = schema.safeParse(next);
    const map = {};
    if (!result.success) result.error.issues.forEach((issue) => {
      const field = issue.path[0];
      if (!map[field]) map[field] = issue.message;
    });
    return { result, map };
  };

  const set = (field, value) => setValues((previous) => {
    const next = { ...previous, [field]: value };
    if (submitted) setErrors(validate(next).map);
    return next;
  });

  useEffect(() => {
    if (!editing) return;
    request.get(`/products/find/${productId}`).then(({ data }) => {
      setValues({
        name: data.name || "",
        description: data.description || "",
        brand: data.brand || "",
        gender: data.gender || "",
        categories: data.categories?._id || data.categories || "",
      });
      setProductUpdatedAt(data.updatedAt);
      setLoadState("ready");
    }).catch((error) => setLoadState(errorText(error)));
  }, [editing, productId]);
  useEffect(() => {
    if (variantsApi.data) setVariantDraft(draftVariants(variantsApi.data));
  }, [variantsApi.data]);

  const categories = useMemo(() => flattenCategories(categoriesApi.data)
    .map((category) => ({ ...category, meta: category.leaf ? "" : "group" })), [categoriesApi.data]);
  const brands = useMemo(() => [...new Set((productsApi.data || []).map((product) => product.brand).filter(Boolean))].sort(),
    [productsApi.data]);
  const categoryLabel = categories.find((category) => category.id === values.categories)?.label;

  const save = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    const { result, map } = validate(values);
    setErrors(map);
    if (!result.success) {
      setMessage({ tone: "error", text: "Fix the highlighted fields." });
      document.querySelector("[aria-invalid='true']")?.focus();
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      if (editing) {
        if (variantsApi.loading || variantsApi.error || !variantsApi.data) {
          throw new Error("Load the variants before saving.");
        }
        const { data } = await request.put(`/products/${productId}/editor`, {
          product: result.data, productUpdatedAt, variants: editorPayload(variantDraft),
        });
        setProductUpdatedAt(data.productUpdatedAt);
        setVariantDraft(draftVariants(data.variants));
        setMessage({ tone: "success", text: "Product and variants saved." });
      } else {
        const { data } = await request.post("/products", result.data);
        if (!data?._id) throw new Error("The product was saved without returning an id.");
        navigate(`/inventory?product=${data._id}`, { replace: true });
      }
    } catch (error) {
      setMessage({ tone: "error", text: error.response ? errorText(error) : error.message || errorText(error) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setDeleteBusy(true);
    try {
      await request.delete(`/products/${productId}`);
      navigate("/products", { replace: true });
    } catch (error) {
      setDeleting(false);
      setMessage({ tone: "error", text: errorText(error) });
    } finally {
      setDeleteBusy(false);
    }
  };

  if (loadState === "loading") return <><PageHeader title="Edit product" /><Panel><Loading /></Panel></>;
  if (loadState !== "ready") {
    return <><PageHeader title="Edit product" /><Panel><ErrorState message={loadState} onRetry={() => window.location.reload()} /></Panel></>;
  }

  return (
    <>
    <form onSubmit={save} noValidate>
      <PageHeader title={editing ? "Edit product" : "Add product"}
        description={editing ? `${values.brand} ${values.name}` : "Set up the details shared by every color and size."}>
        <Link className="btn" to="/products">Back to products</Link>
      </PageHeader>
      <Notice message={message?.text} tone={message?.tone} />
      <div className="editor">
        <div className="stack">
          <Panel title="Product details">
            <FormField label="Product name" field="name" errors={errors}>
              <input id="f-name" className="input" value={values.name} maxLength={200}
                aria-invalid={errors.name ? "true" : undefined} onChange={(event) => set("name", event.target.value)} />
            </FormField>
            <FormField label="Description" field="description" errors={errors} optional>
              <textarea id="f-description" className="input" rows={4} maxLength={2000}
                aria-invalid={errors.description ? "true" : undefined}
                value={values.description} onChange={(event) => set("description", event.target.value)} />
            </FormField>
            <div className="form-grid two">
              <FormField label="Brand" field="brand" errors={errors}>
                <input id="f-brand" className="input" list="brand-list" value={values.brand}
                  aria-invalid={errors.brand ? "true" : undefined}
                  onChange={(event) => set("brand", event.target.value)} />
                <datalist id="brand-list">{brands.map((brand) => <option key={brand} value={brand} />)}</datalist>
              </FormField>
              <FormField label="For" field="gender" errors={errors}>
                <select id="f-gender" className="input" value={values.gender}
                  aria-invalid={errors.gender ? "true" : undefined}
                  onChange={(event) => set("gender", event.target.value)}>
                  <option value="">Choose audience</option>
                  {GENDERS.map((gender) => <option key={gender} value={gender}>{gender}</option>)}
                </select>
              </FormField>
            </div>
          </Panel>
          <Panel title="Category">
            <FormField label="Category" field="categories" errors={errors}
              hint={categoryLabel ? `Selected: ${categoryLabel}` : "Choose the most specific category."}>
              {categoriesApi.error ? <ErrorState message={categoriesApi.error} onRetry={categoriesApi.reload} /> : (
                <PickList id="f-categories" options={categories} value={values.categories}
                  onChange={(value) => set("categories", value)} invalid={Boolean(errors.categories)}
                  placeholder="Search categories"
                  emptyText={categoriesApi.loading ? "Loading categories..." : undefined} />
              )}
            </FormField>
          </Panel>
          {!editing && <Panel title="Catalog structure">
            <p className="hint">
              Colors and images belong to a color variant. Size, SKU, barcode, pricing and stock are managed
              on each size entry in Inventory.
            </p>
          </Panel>}
        </div>
        {editing && <aside aria-label="Product variants"><ProductVariantsEditor productId={productId}
          api={variantsApi} variants={variantDraft} onChange={setVariantDraft} disabled={busy} /></aside>}
      </div>
      <div className="save-bar">
        {editing ? <button type="button" className="btn btn-danger" onClick={() => setDeleting(true)} disabled={busy}>Delete product</button> : <span />}
        <div className="page-actions">
          <Link className="btn" to="/products">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={busy || (editing && (variantsApi.loading || Boolean(variantsApi.error) || !variantsApi.data))}>
            {busy ? "Saving..." : editing ? "Save changes" : "Add product"}
          </button>
        </div>
      </div>
    </form>
    {deleting && <DeleteDialog title="Delete product" description={`Delete "${values.brand} ${values.name}"?`}
      doubleConfirm busy={deleteBusy} onCancel={() => setDeleting(false)} onConfirm={remove} />}
    </>
  );
};

export default ProductForm;
