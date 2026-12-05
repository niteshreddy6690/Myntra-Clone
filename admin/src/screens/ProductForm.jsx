import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";
import { getDownloadURL, ref, uploadBytesResumable } from "firebase/storage";
import { storage } from "../firebase";
import { request } from "../utils/api/axios";
import { encodeImageToBlurhash } from "../utils/BlurhashEncoder";
import { ErrorState, Loading, Money, Notice, PageHeader, Panel, errorText, useApi } from "../ui/kit";
import { FormField, PickList, flattenCategories, zMoney, zObjectId, zText } from "../ui/form";

const GENDERS = ["men", "women", "boys", "girls", "unisex"];
const STANDARD_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];

const schema = z.object({
  brand: zText("Brand", 60),
  description: zText("Product name", 200),
  gender: z.enum(GENDERS, { errorMap: () => ({ message: "Choose who it's for" }) }),
  categories: zObjectId("Choose a category"),
  size: z.array(z.string().trim().min(1)).min(1, "Pick at least one size"),
  price: zMoney("Price"),
  discountPercentage: z.coerce.number({ invalid_type_error: "Discount must be a number" })
    .int("Use a whole number").min(0, "Can't be negative").max(90, "Keep the discount at 90% or less"),
  color: zText("Colour", 40),
  images: z.array(z.object({ url: z.string().url(), name: z.string().optional(), blurHashUrl: z.string().optional() }))
    .min(1, "Add at least one image"),
  inStock: z.boolean(),
});

const blank = {
  brand: "", description: "", gender: "", categories: "", size: [], price: "", discountPercentage: "0",
  color: "", images: [], inStock: true,
};

// The storefront shows price minus the discount, rounded down to whole rupees, and reads it from `mrp`.
const sellingPrice = (price, discount) => Math.trunc(Number(price || 0) - (Number(price || 0) * Number(discount || 0)) / 100);

const uploadToFirebase = (file, onProgress) => new Promise((resolve, reject) => {
  const name = `${Date.now()}-${file.name.replace(/[^\w.-]/g, "")}`;
  const task = uploadBytesResumable(ref(storage, `/Myntra Clone Images/${name}`), file);
  task.on("state_changed",
    (snap) => onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100)),
    reject,
    async () => {
      const raw = await getDownloadURL(task.snapshot.ref);
      // Images are served through the ImageKit CDN, same as existing products.
      const url = raw.replace("https://firebasestorage.googleapis.com", "https://ik.imagekit.io/utywuh2nq");
      const blurHashUrl = await encodeImageToBlurhash(url).catch(() => undefined);
      resolve({ url, name, ...(blurHashUrl ? { blurHashUrl } : {}) });
    });
});

const ProductForm = () => {
  const { productId } = useParams();
  const editing = Boolean(productId);
  const navigate = useNavigate();
  const location = useLocation();
  const categoriesApi = useApi("/category");
  const productsApi = useApi("/products");
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState({});
  const [submitted, setSubmitted] = useState(false);
  const [loadState, setLoadState] = useState(editing ? "loading" : "ready");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(location.state?.created ? { tone: "success", text: "Product added. Set up sizes and stock in Inventory." } : null);
  const [uploads, setUploads] = useState([]);
  const [customSize, setCustomSize] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const fileRef = useRef(null);

  const validate = (next) => {
    const result = schema.safeParse(next);
    const map = {};
    if (!result.success) result.error.issues.forEach((i) => { const k = i.path[0]; if (!map[k]) map[k] = i.message; });
    return { result, map };
  };
  const set = (field, value) => setValues((prev) => {
    const next = { ...prev, [field]: value };
    if (submitted) setErrors(validate(next).map);
    return next;
  });

  useEffect(() => {
    if (!editing) return;
    request.get(`/products/find/${productId}`).then(({ data }) => {
      setValues({
        brand: data.brand || "", description: data.description || "", gender: data.gender || "",
        categories: (data.categories && data.categories._id) || data.categories || "",
        size: data.size || [], price: String(data.price ?? ""), discountPercentage: String(data.discountPercentage ?? 0),
        color: data.color || "", images: (data.images || []).map((img) => (typeof img === "string" ? { url: img } : img)),
        inStock: data.inStock !== false,
      });
      setLoadState("ready");
    }).catch((err) => setLoadState(errorText(err)));
  }, [editing, productId]);

  const categories = useMemo(() => flattenCategories(categoriesApi.data)
    .map((c) => ({ ...c, meta: c.leaf ? "" : "group" })), [categoriesApi.data]);
  const brands = useMemo(() => [...new Set((productsApi.data || []).map((p) => p.brand).filter(Boolean))].sort(), [productsApi.data]);
  const colours = useMemo(() => [...new Set((productsApi.data || []).map((p) => p.color?.toLowerCase()).filter(Boolean))].sort(),
    [productsApi.data]);
  const categoryLabel = categories.find((c) => c.id === values.categories)?.label;
  const selling = sellingPrice(values.price, values.discountPercentage);

  const toggleSize = (size) => set("size", values.size.includes(size) ? values.size.filter((s) => s !== size) : [...values.size, size]);
  const addCustomSize = () => {
    const size = customSize.trim().toUpperCase();
    if (size && !values.size.includes(size)) set("size", [...values.size, size]);
    setCustomSize("");
  };

  const addFiles = async (files) => {
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    setMessage(null);
    const jobs = list.map((file) => ({ key: `${file.name}-${Math.random()}`, name: file.name, progress: 0 }));
    setUploads((prev) => [...prev, ...jobs]);
    const done = await Promise.allSettled(list.map((file, i) => uploadToFirebase(file, (progress) =>
      setUploads((prev) => prev.map((u) => (u.key === jobs[i].key ? { ...u, progress } : u))))));
    setUploads((prev) => prev.filter((u) => !jobs.some((j) => j.key === u.key)));
    const ok = done.filter((d) => d.status === "fulfilled").map((d) => d.value);
    if (ok.length) setValues((prev) => {
      const next = { ...prev, images: [...prev.images, ...ok] };
      if (submitted) setErrors(validate(next).map);
      return next;
    });
    const failed = done.length - ok.length;
    if (failed) setMessage({ tone: "error", text: `${failed} image${failed > 1 ? "s" : ""} failed to upload. Firebase Storage may be unavailable; you can paste an image URL instead.` });
  };

  const addImageUrl = () => {
    const parsed = z.string().url().safeParse(imageUrl.trim());
    if (!parsed.success) { setMessage({ tone: "error", text: "That image link isn't a valid URL." }); return; }
    set("images", [...values.images, { url: parsed.data, name: parsed.data.split("/").pop().split("?")[0] }]);
    setImageUrl("");
  };
  const moveImage = (index, to) => {
    const next = values.images.slice();
    const [item] = next.splice(index, 1);
    next.splice(to, 0, item);
    set("images", next);
  };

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
    const body = { ...result.data, mrp: sellingPrice(result.data.price, result.data.discountPercentage) };
    try {
      if (editing) {
        await request.put(`/products/${productId}`, body);
        setMessage({ tone: "success", text: "Changes saved." });
      } else {
        const { data } = await request.post("/products", body);
        navigate(data?._id ? `/product/${data._id}` : "/products", { replace: true, state: { created: true } });
      }
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete "${values.brand} ${values.description}"? This can't be undone.`)) return;
    try {
      await request.delete(`/products/${productId}`);
      navigate("/products", { replace: true });
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err) });
    }
  };

  if (loadState === "loading") return <><PageHeader title="Edit product" /><Panel><Loading /></Panel></>;
  if (loadState !== "ready") {
    return <><PageHeader title="Edit product" /><Panel><ErrorState message={loadState} onRetry={() => window.location.reload()} /></Panel></>;
  }

  return (
    <form onSubmit={save} noValidate>
      <PageHeader title={editing ? "Edit product" : "Add product"}
        description={editing ? `${values.brand} ${values.description}` : "Fill in the details shoppers see on the product page."}>
        <Link className="btn" to="/products">Back to products</Link>
      </PageHeader>
      <Notice message={message?.text} tone={message?.tone} />

      <div className="editor">
        <div className="stack">
          <Panel title="Details">
            <div className="form-grid two">
              <FormField label="Brand" field="brand" errors={errors}>
                <input id="f-brand" className="input" list="brand-list" value={values.brand}
                  aria-invalid={errors.brand ? "true" : undefined} onChange={(e) => set("brand", e.target.value)} />
                <datalist id="brand-list">{brands.map((b) => <option key={b} value={b} />)}</datalist>
              </FormField>
              <FormField label="Colour" field="color" errors={errors}>
                <div className="colour-input">
                  <span className="swatch" style={{ background: values.color.replace(/\s/g, "") || "transparent" }} aria-hidden="true" />
                  <input id="f-color" className="input" list="colour-list" value={values.color}
                    aria-invalid={errors.color ? "true" : undefined} onChange={(e) => set("color", e.target.value)} />
                  <datalist id="colour-list">{colours.map((c) => <option key={c} value={c} />)}</datalist>
                </div>
              </FormField>
            </div>
            <FormField label="Product name" field="description" errors={errors}
              hint="Shown under the brand, e.g. Printed Pure Cotton T-shirt">
              <input id="f-description" className="input" value={values.description} maxLength={200}
                aria-invalid={errors.description ? "true" : undefined} onChange={(e) => set("description", e.target.value)} />
            </FormField>
            <FormField label="For" field="gender" errors={errors}>
              <div className="segmented" role="radiogroup" aria-label="For" id="f-gender"
                aria-invalid={errors.gender ? "true" : undefined} tabIndex={-1}>
                {GENDERS.map((g) => (
                  <label key={g} className={values.gender === g ? "on" : ""}>
                    <input type="radio" name="gender" value={g} checked={values.gender === g} onChange={() => set("gender", g)} />
                    {g}
                  </label>
                ))}
              </div>
            </FormField>
          </Panel>

          <Panel title="Category">
            <FormField label="Category" field="categories" errors={errors}
              hint={categoryLabel ? `Selected: ${categoryLabel}` : "Pick the most specific one, e.g. men › topwear › tshirts"}>
              {categoriesApi.error ? <ErrorState message={categoriesApi.error} onRetry={categoriesApi.reload} /> : (
                <PickList id="f-categories" options={categories} value={values.categories}
                  onChange={(v) => set("categories", v)} invalid={Boolean(errors.categories)}
                  placeholder="Search categories" emptyText={categoriesApi.loading ? "Loading categories..." : undefined} />
              )}
            </FormField>
          </Panel>

          <Panel title="Images">
            <FormField label="Photos" field="images" errors={errors} hint="The first image is the cover in listings.">
              <div className="image-grid" id="f-images" tabIndex={-1} aria-invalid={errors.images ? "true" : undefined}>
                {values.images.map((img, i) => (
                  <figure key={`${img.url}-${i}`} className="image-tile">
                    <img src={img.url} alt={`Product view ${i + 1}`} width="120" height="160" loading="lazy" />
                    {i === 0 ? <span className="cover-tag">Cover</span> : null}
                    <figcaption>
                      {i > 0 ? <button type="button" className="btn btn-sm btn-quiet" onClick={() => moveImage(i, 0)}>Make cover</button> : null}
                      <button type="button" className="btn btn-sm btn-quiet danger-text"
                        onClick={() => set("images", values.images.filter((_, j) => j !== i))}>Remove</button>
                    </figcaption>
                  </figure>
                ))}
                {uploads.map((u) => (
                  <div key={u.key} className="image-tile uploading" role="status">
                    <span>{`${u.progress}%`}</span>
                    <small>{u.name}</small>
                  </div>
                ))}
                <button type="button" className="image-add" onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); addFiles(e.dataTransfer.files); }}>
                  <strong>Upload</strong>
                  <span>or drop images here</span>
                </button>
                <input ref={fileRef} type="file" accept="image/*" multiple hidden
                  onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              </div>
            </FormField>
            <div className="inline-add">
              <label className="sr-only" htmlFor="image-url">Image URL</label>
              <input id="image-url" className="input" placeholder="Or paste an image URL" value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addImageUrl(); } }} />
              <button type="button" className="btn btn-sm" onClick={addImageUrl} disabled={!imageUrl.trim()}>Add link</button>
            </div>
          </Panel>
        </div>

        <div className="stack editor-side">
          <Panel title="Price">
            <div className="form-grid two">
              <FormField label="Price (₹)" field="price" errors={errors}>
                <input id="f-price" className="input" type="number" inputMode="decimal" min="1" step="1" value={values.price}
                  aria-invalid={errors.price ? "true" : undefined} onChange={(e) => set("price", e.target.value)} />
              </FormField>
              <FormField label="Discount (%)" field="discountPercentage" errors={errors}>
                <input id="f-discountPercentage" className="input" type="number" inputMode="numeric" min="0" max="90" step="1"
                  value={values.discountPercentage} aria-invalid={errors.discountPercentage ? "true" : undefined}
                  onChange={(e) => set("discountPercentage", e.target.value)} />
              </FormField>
            </div>
            <div className="price-out">
              <span>Shoppers pay</span>
              <strong><Money value={selling > 0 ? selling : 0} /></strong>
            </div>
          </Panel>

          <Panel title="Sizes">
            <FormField label="Available sizes" field="size" errors={errors}>
              <div className="size-chips" id="f-size" tabIndex={-1} aria-invalid={errors.size ? "true" : undefined}>
                {[...new Set([...STANDARD_SIZES, ...values.size])].map((s) => (
                  <button key={s} type="button" className={`size-chip${values.size.includes(s) ? " on" : ""}`}
                    aria-pressed={values.size.includes(s)} onClick={() => toggleSize(s)}>{s}</button>
                ))}
              </div>
            </FormField>
            <div className="inline-add">
              <label className="sr-only" htmlFor="custom-size">Other size</label>
              <input id="custom-size" className="input" placeholder="Other, e.g. 32 or Free Size" value={customSize} maxLength={12}
                onChange={(e) => setCustomSize(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addCustomSize(); } }} />
              <button type="button" className="btn btn-sm" onClick={addCustomSize} disabled={!customSize.trim()}>Add</button>
            </div>
            {editing ? <Link className="hint" to={`/inventory?product=${productId}`}>Manage stock for each size</Link> : null}
          </Panel>

          <Panel title="Availability">
            <label className="switch">
              <input type="checkbox" checked={values.inStock} onChange={(e) => set("inStock", e.target.checked)} />
              <span>{values.inStock ? "In stock, shoppers can buy it" : "Out of stock, hidden from checkout"}</span>
            </label>
          </Panel>

          <section className="preview" aria-label="Storefront preview">
            <h2 className="section-title">Preview</h2>
            <div className="preview-card">
              {values.images[0] ? <img src={values.images[0].url} alt="" width="240" height="320" />
                : <div className="preview-empty">No image yet</div>}
              <div className="preview-body">
                <strong>{values.brand || "Brand"}</strong>
                <span className="hint" style={{ margin: 0 }}>{values.description || "Product name"}</span>
                <span className="preview-price">
                  <b>{`Rs. ${selling > 0 ? selling : 0}`}</b>
                  {Number(values.discountPercentage) > 0 && values.price ? (
                    <><s>{`Rs. ${Math.trunc(values.price)}`}</s><em>{`(${values.discountPercentage}% OFF)`}</em></>
                  ) : null}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>

      <div className="save-bar">
        {editing ? <button type="button" className="btn btn-danger" onClick={remove}>Delete product</button> : <span />}
        <div className="page-actions">
          <Link className="btn" to="/products">Cancel</Link>
          <button type="submit" className="btn btn-primary" disabled={busy || uploads.length > 0}>
            {busy ? "Saving..." : uploads.length ? "Waiting for uploads..." : editing ? "Save changes" : "Add product"}
          </button>
        </div>
      </div>
    </form>
  );
};

export default ProductForm;
