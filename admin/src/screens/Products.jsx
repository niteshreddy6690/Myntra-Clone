import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { request } from "../utils/api/axios";
import { DataState, EmptyState, Money, Notice, PageHeader, Panel, StatusChip, errorText, useApi } from "../ui/kit";

const PAGE_SIZE = 25;

const Products = () => {
  const api = useApi("/products");
  const [query, setQuery] = useState("");
  const [gender, setGender] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [message, setMessage] = useState(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (api.data || []).filter((p) => (!gender || p.gender === gender) &&
      (!q || [p.brand, p.description, p.categories?.name].some((v) => v && v.toLowerCase().includes(q))));
  }, [api.data, query, gender]);

  const remove = async (product) => {
    if (!window.confirm(`Delete "${product.brand} ${product.description}"? This can't be undone.`)) return;
    try {
      await request.delete(`/products/${product._id}`);
      setMessage({ tone: "success", text: "Product deleted." });
      api.reload();
    } catch (error) {
      setMessage({ tone: "error", text: errorText(error) });
    }
  };

  return (
    <>
      <PageHeader title="Products" description="Everything listed in the store.">
        <Link className="btn btn-primary" to="/products/new">Add product</Link>
      </PageHeader>
      <Notice message={message?.text} tone={message?.tone} />
      <Panel bodyless>
        <div className="toolbar">
          <div className="search" role="search">
            <label className="sr-only" htmlFor="product-search">Search products</label>
            <input id="product-search" className="input" placeholder="Brand, name or category" value={query}
              onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }} />
            <label className="sr-only" htmlFor="product-gender">Gender</label>
            <select id="product-gender" className="input" value={gender}
              onChange={(e) => { setGender(e.target.value); setLimit(PAGE_SIZE); }}>
              <option value="">All genders</option>
              <option value="men">Men</option>
              <option value="women">Women</option>
              <option value="boys">Boys</option>
              <option value="girls">Girls</option>
              <option value="unisex">Unisex</option>
            </select>
          </div>
          <span className="hint">{api.data ? `${rows.length} of ${api.data.length}` : ""}</span>
        </div>
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title={api.data?.length ? "No product matches these filters" : "No products yet"}
            action={api.data?.length ? null : <Link className="btn btn-primary" to="/products/new">Add product</Link>} />}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Product</th><th>Category</th><th>Gender</th><th className="num">Price</th><th>Stock</th><th /></tr>
              </thead>
              <tbody>
                {rows.slice(0, limit).map((p) => (
                  <tr key={p._id}>
                    <td>
                      <div className="product-cell">
                        {p.images?.[0] ? (
                          <img src={p.images[0]} alt="" width="36" height="48" loading="lazy" />
                        ) : <span className="thumb-empty" aria-hidden="true" />}
                        <span><strong>{p.brand}</strong><br /><span className="hint">{p.description}</span></span>
                      </div>
                    </td>
                    <td>{p.categories?.name || "-"}</td>
                    <td className="capitalize">{p.gender}</td>
                    <td className="num">
                      {/* `price` is the original price; `mrp` holds the price after discount. */}
                      <Money value={p.mrp || p.price} />
                      {p.discountPercentage ? <span className="sub"><s>{`₹${p.price}`}</s>{` ${p.discountPercentage}% off`}</span> : null}
                    </td>
                    <td>{p.inStock === false ? <StatusChip status="cancelled" label="Out of stock" /> : <StatusChip status="active" label="In stock" />}</td>
                    <td>
                      <span className="row-gap">
                        <Link className="btn btn-quiet btn-sm" to={`/product/${p._id}`}>Edit</Link>
                        <Link className="btn btn-quiet btn-sm" to={`/inventory?product=${p._id}`}>Sizes</Link>
                        <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => remove(p)}>Delete</button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > limit ? (
            <div className="pager">
              <span>{`Showing ${limit} of ${rows.length}`}</span>
              <button type="button" className="btn btn-sm" onClick={() => setLimit(limit + PAGE_SIZE)}>Show more</button>
            </div>
          ) : null}
        </DataState>
      </Panel>
    </>
  );
};

export default Products;
