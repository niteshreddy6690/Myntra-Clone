import { Link } from "react-router-dom";
import { EmptyState, ErrorState, Loading, Panel, StatusChip } from "../ui/kit";

const ProductVariantsEditor = ({ productId, api, variants, onChange, disabled }) => {
  const setVariant = (index, field, value) => onChange(variants.map((variant, i) =>
    i === index ? { ...variant, [field]: value } : variant));
  const setSize = (variantIndex, sizeIndex, field, value) => onChange(variants.map((variant, i) =>
    i === variantIndex ? {
      ...variant,
      sizes: variant.sizes.map((size, j) => j === sizeIndex ? { ...size, [field]: value } : size),
    } : variant));

  return (
    <Panel title="Variants">
      {api.loading ? <Loading label="Loading variants" /> : api.error ? (
        <ErrorState message={api.error} onRetry={api.reload} />
      ) : !variants.length ? (
        <EmptyState title="No variants yet">Add a variant in Inventory to set up sizes and stock.</EmptyState>
      ) : (
        <div className="product-variants">
          {variants.map((variant, index) => (
            <section className="product-variant" key={variant._id}>
              <div className="product-variant-heading">
                {variant.images[0]?.url ? <img src={variant.images[0].url} width="48" height="64" alt="" /> :
                  <span className="product-variant-placeholder" aria-hidden="true" />}
                <div>
                  <strong className="capitalize">{variant.color || "Variant"}</strong>
                  <div className="product-variant-status">
                    <StatusChip status={variant.isActive ? "active" : "disabled"} label={variant.isActive ? "Visible" : "Hidden"} />
                    {variant.salesPaused && <StatusChip status="failed" label="Sales paused" />}
                  </div>
                </div>
              </div>
              <details className="product-variant-edit">
                <summary>Edit variant</summary>
                <fieldset disabled={disabled}>
              <div className="field">
                <label htmlFor={`color-${variant._id}`}>Color</label>
                <input id={`color-${variant._id}`} className="input" value={variant.color} maxLength={40}
                  onChange={(event) => setVariant(index, "color", event.target.value)} />
              </div>
              <div className="field">
                <label htmlFor={`images-${variant._id}`}>Image URLs, one per line</label>
                <textarea id={`images-${variant._id}`} className="input" rows={3} value={variant.imageUrls}
                  onChange={(event) => setVariant(index, "imageUrls", event.target.value)} />
              </div>
              <label className="check"><input type="checkbox" checked={variant.isActive}
                onChange={(event) => setVariant(index, "isActive", event.target.checked)} /> Variant visible</label>
              <label className="check"><input type="checkbox" checked={variant.salesPaused}
                onChange={(event) => setVariant(index, "salesPaused", event.target.checked)} /> Set variant out of stock</label>
                </fieldset>
              </details>
              {variant.sizes.length ? <ul className="product-variant-sizes">{variant.sizes.map((size, sizeIndex) => (
                <li key={size._id}>
                  <details className="product-variant-size">
                    <summary>
                      <span><strong>{size.size || "Size"}</strong><span className="hint">{size.sku}</span></span>
                      <span className="product-variant-size-detail">
                        <strong>{`₹${size.selling}`}</strong>
                        <span className="hint">{size.salesPaused || variant.salesPaused ? "Sales paused" :
                          `${Number(size.onHand) - size.reserved} unreserved`}</span>
                      </span>
                    </summary>
                    <fieldset disabled={disabled}>
                  {[
                    ["size", "Size", "text"], ["sku", "SKU", "text"], ["barcode", "Barcode", "text"],
                    ["fitDetails", "Fit details", "text"], ["mrp", "MRP (₹)", "decimal"],
                    ["selling", "Selling price (₹)", "decimal"], ["onHand", "On-hand stock", "numeric"],
                  ].map(([field, label, inputMode]) => (
                    <div className="field" key={field}>
                      <label htmlFor={`${field}-${size._id}`}>{label}</label>
                      <input id={`${field}-${size._id}`} className="input" inputMode={inputMode}
                        value={size[field]} onChange={(event) => setSize(index, sizeIndex, field, event.target.value)} />
                    </div>
                  ))}
                  <p className="hint">{`${size.reserved} held for open checkouts`}</p>
                  <label className="check"><input type="checkbox" checked={size.isActive}
                    onChange={(event) => setSize(index, sizeIndex, "isActive", event.target.checked)} /> Size visible</label>
                  <label className="check"><input type="checkbox" checked={size.salesPaused}
                    onChange={(event) => setSize(index, sizeIndex, "salesPaused", event.target.checked)} /> Set size out of stock</label>
                    </fieldset>
                  </details>
                </li>
              ))}</ul> : <p className="hint">No sizes added.</p>}
            </section>
          ))}
        </div>
      )}
      <Link className="btn product-variants-manage" to={`/inventory?product=${productId}`}>
        Add variants or sizes in Inventory
      </Link>
    </Panel>
  );
};

export default ProductVariantsEditor;
