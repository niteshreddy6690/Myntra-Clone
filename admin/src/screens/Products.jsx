import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { request } from "../utils/api/axios";
import DeleteDialog from "../ui/DeleteDialog";
import { DataState, EmptyState, Money, Notice, PageHeader, Panel, StatusChip, errorText, useApi } from "../ui/kit";

const PAGE_SIZE = 25;

const Products = () => {
  const api = useApi("/products");
  const [query, setQuery] = useState("");
  const [gender, setGender] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [message, setMessage] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const navigate = useNavigate();

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (api.data || []).filter((p) => (!gender || p.gender === gender) &&
      (!q || [p.brand, p.name, p.categories?.name].some((v) => v && v.toLowerCase().includes(q))));
  }, [api.data, query, gender]);

  const remove = async (product) => {
    setDeleteBusy(true);
    try {
      await request.delete(`/products/${product._id}`);
      setDeleting(null);
      setMessage({ tone: "success", text: "Product deleted." });
      api.reload();
    } catch (error) {
      setDeleting(null);
      setMessage({ tone: "error", text: errorText(error) });
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Products" description="Browse your catalog and manage product details.">
        <Link className="btn btn-primary" to="/products/new">Add product</Link>
      </PageHeader>
      <Notice message={message?.text} tone={message?.tone} />
      <div className="products-list">
      <Panel bodyless>
        <div className="toolbar products-toolbar">
          <div className="products-filters" role="search">
            <label className="field" htmlFor="product-search">
              <span>Search products</span>
            <input id="product-search" className="input" placeholder="Brand, name or category" value={query}
              onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }} />
            </label>
            <label className="field" htmlFor="product-gender">
              <span>Audience</span>
            <select id="product-gender" className="input" value={gender}
              onChange={(e) => { setGender(e.target.value); setLimit(PAGE_SIZE); }}>
              <option value="">All genders</option>
              <option value="men">Men</option>
              <option value="women">Women</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
              <option value="unisex">Unisex</option>
            </select>
            </label>
          </div>
          <span className="products-count" aria-live="polite">
            {api.data ? `${rows.length} of ${api.data.length} products` : ""}
          </span>
        </div>
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title={api.data?.length ? "No product matches these filters" : "No products yet"}
            action={api.data?.length ? null : <Link className="btn btn-primary" to="/products/new">Add product</Link>} />}>
          <div className="table-wrap">
            <table className="table products-table">
              <thead>
                <tr><th>Product</th><th>Category</th><th>Audience</th><th className="num">Price</th><th>Stock</th><th><span className="sr-only">Actions</span></th></tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((p) => (
                  <tr key={p._id} onClick={(event) => {
                    if (event.defaultPrevented || event.target.closest("a, button, input, select")) return;
                    navigate(`/product/${p._id}`);
                  }}>
                    <td className="products-main">
                      <div className="product-cell">
                        {p.displayImage?.url ? (
                          <img src={p.displayImage.url} alt="" width="36" height="48" loading="lazy" />
                        ) : <span className="thumb-empty" aria-hidden="true" />}
                        <div className="products-identity">
                          <Link className="products-name" to={`/product/${p._id}`}>{p.brand}</Link>
                          <span className="hint">{p.name}</span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Category">{p.categories?.name || "-"}</td>
                    <td className="capitalize" data-label="Audience">{p.gender || "-"}</td>
                    <td className="num" data-label="Price">
                      <Money value={p.displayPrice} />
                      {p.discountPercentage ? <span className="sub"><s>{`₹${p.displayMrp}`}</s>{` ${p.discountPercentage}% off`}</span> : null}
                    </td>
                    <td data-label="Stock">{p.inStock ? <StatusChip status="active" label="In stock" /> : <StatusChip status="cancelled" label="Out of stock" />}</td>
                    <td className="products-actions">
                      <span className="row-gap">
                        <Link className="btn btn-quiet btn-sm" to={`/inventory?product=${p._id}`} aria-label={`Manage variants for ${p.brand} ${p.name}`}>Variants</Link>
                        <button type="button" className="btn btn-quiet btn-sm danger-text" aria-label={`Delete ${p.brand} ${p.name}`} onClick={() => setDeleting(p)}>Delete</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {deleting && <DeleteDialog title="Delete product" description={`Delete "${deleting.brand} ${deleting.name}"?`}
            doubleConfirm busy={deleteBusy} onCancel={() => setDeleting(null)} onConfirm={() => remove(deleting)} />}
          {rows.length > limit ? (
            <div className="pager">
              <span>{`Showing ${limit} of ${rows.length}`}</span>
              <button type="button" className="btn btn-sm" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more</button>
            </div>
          ) : null}
        </DataState>
      </Panel>
      </div>
    </>
  );
};

export default Products;
