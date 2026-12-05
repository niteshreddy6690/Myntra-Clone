import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  DataState, Drawer, EmptyState, Money, PageHeader, Panel, StatusChip, formatDate, formatDateTime, useApi,
} from "../ui/kit";

const CustomerOrders = ({ customer, onClose }) => {
  const api = useApi(`/admin/orders?user=${customer._id}&limit=10`);
  const rows = api.data || [];
  return (
    <Drawer title={customer.name || `Customer ${String(customer.phonenumber || "").slice(-4)}`} onClose={onClose}>
      <div className="stack">
        <dl className="facts">
          <dt>Mobile</dt><dd>{customer.phonenumber || "-"}</dd>
          <dt>Email</dt><dd>{customer.email || "-"}</dd>
          <dt>Joined</dt><dd>{formatDate(customer.createdAt)}</dd>
          <dt>Role</dt><dd>{customer.role === "ADMIN" ? "Admin" : "Customer"}</dd>
        </dl>
        <h3 className="section-title">Recent paid orders</h3>
        <DataState api={api} isEmpty={!rows.length} empty={<EmptyState title="No paid orders yet" />}>
          <ul className="list">
            {rows.map((o) => (
              <li key={o._id}>
                <Link to={`/orders?id=${o._id}`}>{formatDateTime(o.createdAt)}</Link>
                <span className="row-gap">
                  <Money minor={o.amountMinor ?? Math.round((o.totalAmount || 0) * 100)} />
                  <StatusChip status={o.fulfillmentStatus || "ordered"} />
                </span>
              </li>
            ))}
          </ul>
          {api.total > rows.length ? (
            <Link className="btn btn-quiet btn-sm" to={`/orders?user=${customer._id}`}>{`See all ${api.total} orders`}</Link>
          ) : null}
        </DataState>
      </div>
    </Drawer>
  );
};

const Customers = () => {
  const api = useApi("/user");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(null);

  const rows = useMemo(() => {
    const list = [...(api.data || [])].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((u) => [u.name, u.email, String(u.phonenumber || "")].some((v) => v && v.toLowerCase().includes(q)));
  }, [api.data, query]);

  return (
    <>
      <PageHeader title="Customers" description="Everyone who has signed in with a mobile number." />
      <Panel bodyless>
        <div className="toolbar">
          <div className="search" role="search">
            <label className="sr-only" htmlFor="customer-search">Search customers</label>
            <input id="customer-search" className="input" placeholder="Name, email or mobile"
              value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          <span className="hint">{api.data ? `${rows.length} of ${api.data.length}` : ""}</span>
        </div>
        <DataState api={api} isEmpty={!rows.length}
          empty={<EmptyState title={query ? "No customer matches that search" : "No customers yet"} />}>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Mobile</th><th>Email</th><th>Joined</th><th /></tr></thead>
              <tbody>
                {rows.map((u) => (
                  <tr key={u._id}>
                    <td>
                      {u.name || <span className="hint">Not set</span>}
                      {u.role === "ADMIN" ? <> <StatusChip status="live" label="Admin" /></> : null}
                    </td>
                    <td>{u.phonenumber || "-"}</td>
                    <td>{u.email || "-"}</td>
                    <td>{formatDate(u.createdAt)}</td>
                    <td><button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen(u)}>Orders</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </DataState>
      </Panel>
      {open ? <CustomerOrders customer={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
};

export default Customers;
