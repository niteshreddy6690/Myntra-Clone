import React, { useEffect, useRef, useState } from "react";
import styled from "styled-components";
import { Link, useSearchParams } from "react-router-dom";
import CurrencyExchangeOutlined from "@mui/icons-material/CurrencyExchangeOutlined";
import LocalShippingOutlined from "@mui/icons-material/LocalShippingOutlined";
import CheckCircle from "@mui/icons-material/CheckCircle";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import CancelOutlined from "@mui/icons-material/CancelOutlined";
import AssignmentReturnOutlined from "@mui/icons-material/AssignmentReturnOutlined";
import TuneOutlined from "@mui/icons-material/TuneOutlined";
import Search from "@mui/icons-material/Search";
import ChevronRight from "@mui/icons-material/ChevronRight";
import noOrders from "../../Assets/png/noOrders.png";
import { request } from "../../api/axios";

const PAGE_SIZE = 5;
const RANGES = [
  { value: "", label: "Anytime" },
  { value: "30d", label: "Last 30 days" },
  { value: "6m", label: "Last 6 months" },
  { value: "1y", label: "Last year" },
];

// "Sun, 9 Aug, 8:24 PM", the way Myntra writes order dates.
const when = (date) => new Date(date).toLocaleString("en-IN", {
  weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});
const rupees = (n) => `₹${Number(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const ICONS = {
  refund: CurrencyExchangeOutlined, return: AssignmentReturnOutlined, progress: LocalShippingOutlined,
  done: Inventory2Outlined, cancelled: CancelOutlined,
};

const StatusIcon = ({ status }) => {
  const Icon = status.code === "ordered" || status.code === "packed" ? Inventory2Outlined : ICONS[status.kind] || LocalShippingOutlined;
  const finished = ["refunded", "delivered"].includes(status.code);
  return (
    <IconBox $tone={status.kind} aria-hidden="true">
      <Icon fontSize="small" />
      {finished ? <CheckCircle className="tick" /> : null}
    </IconBox>
  );
};

const Card = ({ card }) => {
  const { status } = card;
  const link = `/my/orders/${card.orderId}`;
  return (
    <CardBox>
      <Head>
        <StatusIcon status={status} />
        <div>
          <h3>{status.title}</h3>
          <p>
            {status.amount !== undefined ? <>Your refund of <b>{rupees(status.amount)}</b> {status.message} {when(status.at)}.</>
              : `${status.message} ${when(status.at)}`}
          </p>
          {status.refundId ? <Link className="refund-link" to={link}>View Refund details</Link> : null}
        </div>
      </Head>
      <Item to={link} aria-label={`${card.brand} ${card.name}, open order details`}>
        {card.image ? <img src={card.image} alt="" width="48" height="64" loading="lazy" /> : <span className="thumb" />}
        <div className="info">
          <strong>{card.brand}</strong>
          <span>{card.name}</span>
          <span>{[card.size ? `Size: ${card.size}` : null, card.quantity > 1 ? `Qty: ${card.quantity}` : null].filter(Boolean).join("  ·  ")}</span>
        </div>
        <ChevronRight className="chev" />
      </Item>
    </CardBox>
  );
};

const MyOrders = () => {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get("page")) || 1);
  const range = params.get("range") || "";
  const q = params.get("q") || "";
  const [text, setText] = useState(q);
  const [state, setState] = useState({ loading: true, error: "", data: null });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const latest = useRef(0);

  const update = (changes) => {
    const next = new URLSearchParams(params);
    Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };

  const load = async () => {
    const call = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const { data } = await request.get("/order/list", { params: { page, limit: PAGE_SIZE, range: range || undefined, q: q || undefined } });
      if (call === latest.current) setState({ loading: false, error: "", data });
    } catch (err) {
      if (call === latest.current) {
        setState((s) => ({ ...s, loading: false, error: err.response?.data?.message || "Couldn't load your orders. Check your connection and try again." }));
      }
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); window.scrollTo(0, 0); }, [page, range, q]);

  // Search runs a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== q) update({ q: text.trim() }); }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const { data } = state;
  const total = data?.total || 0;
  const from = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(page * PAGE_SIZE, total);
  const rangeLabel = RANGES.find((r) => r.value === range)?.label || "Anytime";

  return (
    <Wrapper>
      <Top>
        <div>
          <h1>All orders</h1>
          <span>{range ? `from ${rangeLabel.toLowerCase()}` : "from anytime"}</span>
        </div>
        <div className="tools">
          <label className="search">
            <Search fontSize="small" aria-hidden="true" />
            <span className="sr-only">Search orders</span>
            <input type="search" placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="filter-wrap">
            <button type="button" className="pill" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              <TuneOutlined fontSize="small" aria-hidden="true" /> Filters{range ? " (1)" : ""}
            </button>
            {filtersOpen ? (
              <div className="menu" role="group" aria-label="Order time">
                {RANGES.map((r) => (
                  <label key={r.value || "any"}>
                    <input type="radio" name="range" checked={range === r.value}
                      onChange={() => { update({ range: r.value }); setFiltersOpen(false); }} />
                    {r.label}
                  </label>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </Top>

      <List aria-busy={state.loading}>
        {state.loading && !data ? (
          [0, 1, 2].map((i) => <Skeleton key={i} />)
        ) : state.error && !data ? (
          <Empty role="alert">
            <h2>Something went wrong</h2>
            <p>{state.error}</p>
            <button type="button" className="pill" onClick={load}>Try again</button>
          </Empty>
        ) : !total ? (
          <Empty>
            <img src={noOrders} alt="" width="160" height="160" />
            <h2>{q || range ? "No orders match" : "You haven't placed any order yet"}</h2>
            <p>{q || range ? "Try a different search or time filter." : "Order section is empty. After placing an order, you can track it from here."}</p>
            {q || range ? <button type="button" className="pill" onClick={() => { setText(""); update({ q: "", range: "" }); }}>Clear filters</button>
              : <Link className="pill primary" to="/">Continue shopping</Link>}
          </Empty>
        ) : (
          data.cards.map((card) => <Card key={`${card.orderId}-${card.itemId}`} card={card} />)
        )}
      </List>

      {total > 0 ? (
        <Pager aria-label="Order pages">
          {page > 1 ? <button type="button" onClick={() => update({ page: String(page - 1) })}>{"< Previous"}</button> : null}
          <span>{`Showing ${from} - ${to} of ${total}`}</span>
          {to < total ? <button type="button" onClick={() => update({ page: String(page + 1) })}>{"Next >"}</button> : null}
        </Pager>
      ) : null}
    </Wrapper>
  );
};

export default MyOrders;

const Wrapper = styled.div`
  max-width: 560px;
  width: 100%;
  font-family: Assistant, sans-serif;
  color: #282c3f;
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .pill {
    display: inline-flex; align-items: center; gap: 6px; min-height: 36px; padding: 0 14px;
    border: 1px solid #d4d5d9; border-radius: 18px; background: #fff; color: #282c3f;
    font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none;
  }
  .pill:hover { border-color: #282c3f; }
  .pill.primary { background: #ff3f6c; border-color: #ff3f6c; color: #fff; }
  :focus-visible { outline: 2px solid #ff3f6c; outline-offset: 2px; }
`;

const Top = styled.div`
  display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap;
  padding: 8px 0 14px;
  h1 { font-size: 16px; font-weight: 700; margin: 0; }
  > div > span { font-size: 13px; color: #535766; }
  .tools { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .search {
    display: flex; align-items: center; gap: 6px; height: 36px; padding: 0 12px; width: 150px;
    border: 1px solid #d4d5d9; border-radius: 18px; color: #535766;
  }
  .search:focus-within { border-color: #282c3f; }
  .search input { border: 0; outline: 0; width: 100%; font: inherit; font-size: 13px; background: transparent; }
  .filter-wrap { position: relative; }
  .menu {
    position: absolute; right: 0; top: 42px; z-index: 5; min-width: 170px; padding: 6px;
    background: #fff; border: 1px solid #eaeaec; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,.08);
  }
  .menu label { display: flex; gap: 8px; align-items: center; padding: 8px; font-size: 14px; cursor: pointer; border-radius: 4px; }
  .menu label:hover { background: #f5f5f6; }
  .menu input { accent-color: #ff3f6c; cursor: pointer; }
`;

const List = styled.div`
  background: #f5f5f6; padding: 8px; display: flex; flex-direction: column; gap: 8px;
`;

const CardBox = styled.section`
  background: #fff; padding: 14px 16px 16px;
`;

const Head = styled.div`
  display: flex; gap: 10px; margin-bottom: 12px;
  h3 { margin: 0; font-size: 15px; font-weight: 700; }
  p { margin: 2px 0 0; font-size: 12px; color: #535766; }
  p b { color: #282c3f; }
  .refund-link { font-size: 12px; font-weight: 700; color: #ff3f6c; text-decoration: none; }
  .refund-link:hover { text-decoration: underline; }
`;

const TONES = { refund: "#e9f7f3", done: "#e9f7f3", cancelled: "#fdecea", return: "#fff4e5", progress: "#eef1fb" };
const IconBox = styled.span`
  position: relative; flex: none; width: 32px; height: 32px; border-radius: 50%;
  display: grid; place-items: center; background: ${(p) => TONES[p.$tone] || "#f5f5f6"}; color: #282c3f;
  .tick { position: absolute; right: -3px; bottom: -3px; font-size: 14px; color: #03a685; background: #fff; border-radius: 50%; }
`;

const Item = styled(Link)`
  display: flex; align-items: center; gap: 16px; padding: 12px 14px;
  background: #f5f5f6; border-radius: 10px; color: inherit; text-decoration: none;
  transition: background 0.15s ease;
  &:hover { background: #eaeaec; }
  img, .thumb { width: 48px; height: 64px; object-fit: cover; border-radius: 4px; flex: none; background: #eaeaec; }
  .info { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; font-size: 12px; color: #535766; }
  .info strong { font-size: 14px; color: #282c3f; }
  .info span:nth-child(2) { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .chev { color: #282c3f; flex: none; }
  @media (prefers-reduced-motion: reduce) { transition: none; }
`;

const Pager = styled.nav`
  display: flex; justify-content: center; align-items: center; gap: 16px; padding: 18px 0 8px; font-size: 14px;
  button { border: 0; background: none; color: #ff3f6c; font: inherit; cursor: pointer; padding: 8px 4px; min-height: 36px; }
  button:hover { text-decoration: underline; }
`;

const Empty = styled.div`
  background: #fff; padding: 40px 20px; text-align: center;
  h2 { font-size: 18px; margin: 12px 0 4px; }
  p { color: #535766; font-size: 14px; margin: 0 0 16px; }
`;

const Skeleton = styled.div`
  height: 150px; background: #fff; position: relative; overflow: hidden;
  &::after { content: ""; position: absolute; inset: 14px 16px; border-radius: 10px; background: #f0f0f2; }
`;
