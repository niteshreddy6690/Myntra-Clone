import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DataState, EmptyState, Money, PageHeader, Panel, StatusChip, formatDate, useApi } from "../ui/kit";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const Change = ({ percent }) => {
  if (percent === null || percent === undefined) return <span className="kpi-note">No data for last month</span>;
  const tone = percent > 0 ? "up" : percent < 0 ? "down" : "";
  return <span className={`kpi-note ${tone}`}>{`${percent > 0 ? "+" : ""}${percent}% vs last month`}</span>;
};

const Attention = ({ to, count, label }) => (
  <Link to={to} className={count ? "hot" : undefined}>
    <b>{count}</b>
    <span>{label}</span>
  </Link>
);

const Dashboard = () => {
  const api = useApi("/admin/dashboard");
  const d = api.data;
  const chart = (d?.monthly || []).map((m) => ({ ...m, label: `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}` }));

  return (
    <>
      <PageHeader title="Dashboard" description="This month compared with last month. Paid orders only.">
        <button type="button" className="btn btn-sm" onClick={api.reload} disabled={api.loading}>
          {api.loading ? "Refreshing..." : "Refresh"}
        </button>
      </PageHeader>
      <DataState api={api} isEmpty={false}>
        {d ? (
          <div className="stack">
            <section className="attention" aria-label="Needs attention">
              <Attention to="/orders?status=ordered" count={d.attention.toShip} label="Orders to pack" />
              <Attention to="/returns" count={d.attention.openReturns} label="Return requests" />
              <Attention to="/refunds" count={d.attention.failedRefunds} label="Refunds needing a retry" />
              <Attention to="/inventory" count={d.attention.lowStock} label="Sizes low on stock" />
            </section>

            <section className="kpis panel" aria-label="This month">
              <div className="kpi">
                <span className="kpi-label">Revenue</span>
                <span className="kpi-value"><Money value={d.revenue.current} /></span>
                <Change percent={d.revenue.changePercent} />
              </div>
              <div className="kpi">
                <span className="kpi-label">Orders</span>
                <span className="kpi-value">{d.orders.current}</span>
                <Change percent={d.orders.changePercent} />
              </div>
              <div className="kpi">
                <span className="kpi-label">Refunded</span>
                <span className="kpi-value"><Money value={d.refunds.current} /></span>
                <Change percent={d.refunds.changePercent} />
              </div>
              <div className="kpi">
                <span className="kpi-label">Customers</span>
                <span className="kpi-value">{d.customers.total}</span>
                <span className="kpi-note">All time</span>
              </div>
            </section>

            <Panel title="Revenue by month">
              {chart.some((m) => m.revenue > 0) ? (
                <div style={{ width: "100%", height: 260 }}>
                  <ResponsiveContainer>
                    <BarChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis dataKey="label" tick={{ fill: "var(--muted)", fontSize: 12 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fill: "var(--muted)", fontSize: 12 }} axisLine={false} tickLine={false} width={64}
                        tickFormatter={(v) => `₹${v.toLocaleString("en-IN")}`} />
                      <Tooltip cursor={{ fill: "var(--accent-tint)" }}
                        contentStyle={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text)" }}
                        formatter={(value, name) => (name === "revenue" ? [`₹${value.toLocaleString("en-IN")}`, "Revenue"] : [value, name])} />
                      <Bar dataKey="revenue" fill="var(--accent)" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <EmptyState title="No paid orders in the last 12 months" />}
            </Panel>

            <div className="grid-2">
              <Panel title="Latest orders" actions={<Link className="btn btn-quiet btn-sm" to="/orders">All orders</Link>} bodyless>
                {d.latestOrders.length ? (
                  <div className="table-wrap">
                    <table className="table">
                      <thead><tr><th>Customer</th><th>Placed</th><th className="num">Amount</th><th>Status</th></tr></thead>
                      <tbody>
                        {d.latestOrders.map((o) => (
                          <tr key={o.id}>
                            <td><Link to={`/orders?id=${o.id}`}>{o.customer}</Link></td>
                            <td>{formatDate(o.createdAt)}</td>
                            <td className="num"><Money value={o.amount} /></td>
                            <td><StatusChip status={o.status} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <EmptyState title="No orders yet" />}
              </Panel>
              <Panel title="New customers" actions={<Link className="btn btn-quiet btn-sm" to="/customers">All customers</Link>} bodyless>
                {d.newCustomers.length ? (
                  <ul className="list">
                    {d.newCustomers.map((c) => (
                      <li key={c.id}>
                        <span>{c.name || (c.phoneEnding ? `Phone ending ${c.phoneEnding}` : "Unnamed")}</span>
                        <span className="hint">{formatDate(c.joinedAt)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <EmptyState title="No customers yet" />}
              </Panel>
            </div>

            {d.lowStock.length ? (
              <Panel title="Low stock" bodyless>
                <div className="table-wrap">
                  <table className="table">
                    <thead><tr><th>SKU</th><th>Size</th><th>Colour</th><th className="num">Available</th><th /></tr></thead>
                    <tbody>
                      {d.lowStock.map((v) => (
                        <tr key={v.id}>
                          <td>{v.sku}</td><td>{v.size}</td><td>{v.color || "-"}</td>
                          <td className="num">{v.available}</td>
                          <td><Link to={`/inventory?product=${v.productId}`}>Restock</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            ) : null}
          </div>
        ) : null}
      </DataState>
    </>
  );
};

export default Dashboard;
