import React, { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import styled from "styled-components";
import moment from "moment";
import { request } from "../../api/axios";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";

const Page = styled.div`
  max-width: 520px;
  margin: 0 auto;
  padding: 16px;
  background: #f5f5f6;
  font-family: Assistant, sans-serif;
  color: #282c3f;
`;
const Card = styled.div`
  background: #fff;
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 12px;
`;
const Header = styled(Card)`
  text-align: center;
  img { width: 90px; height: 116px; object-fit: cover; border-radius: 6px; }
  .brand { font-weight: 700; margin-top: 10px; text-transform: uppercase; }
  .line { font-size: 13px; color: #535766; margin-top: 4px; }
`;
const Status = styled(Card)`
  background: linear-gradient(90deg, #e7f6ef 0%, #fff 70%);
  .title { font-size: 13px; color: #535766; }
  .date { font-size: 20px; font-weight: 700; color: ${(p) => p.$color}; margin-top: 2px; }
  .time { font-size: 13px; }
`;
const Thumbs = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid #eaeaec;
  font-size: 13px;
  button { border: 2px solid transparent; padding: 0; border-radius: 50%; cursor: pointer; background: none; }
  button[aria-pressed="true"] { border-color: #ff3f6c; }
  img { width: 32px; height: 32px; border-radius: 50%; object-fit: cover; display: block; }
`;
const Row = styled.div`
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  margin: 6px 0;
  &.total { font-weight: 700; border-top: 1px solid #eaeaec; padding-top: 8px; }
  .discount { color: #03a685; }
`;
const RefundBox = styled.div`
  display: flex;
  gap: 16px;
  background: #f5f5f6;
  border-radius: 6px;
  padding: 12px;
  margin-top: 8px;
  font-size: 13px;
  .amount { font-weight: 700; min-width: 80px; }
  .muted { color: #696e79; }
`;
const Button = styled.button`
  border: 1px solid #d4d5d9;
  background: #fff;
  border-radius: 4px;
  padding: 10px 16px;
  font-weight: 700;
  cursor: pointer;
  margin-right: 8px;
  &:disabled { opacity: 0.6; cursor: not-allowed; }
`;
const Small = styled.p`
  font-size: 12px;
  color: #696e79;
  margin: 8px 0 0;
`;

const STATUS_COLOURS = { refunded: "#03a685", cancelled: "#d14", delivered: "#03a685" };
const REASONS = [
  ["size_issue", "Size or fit issue"], ["damaged", "Damaged or defective"], ["wrong_item", "Wrong item received"],
  ["quality", "Quality not as expected"], ["not_as_described", "Not as described"], ["changed_mind", "Changed my mind"],
];
const money = (value) => `₹${Number(value || 0).toFixed(2)}`;
const day = (date) => moment(date).format("Do MMM YYYY");

const OrderDetails = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const orderId = location.pathname.split("/")[3];
  const [order, setOrder] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState(null);

  const load = useCallback(async () => {
    try {
      const { data } = await request.get(`/order/${orderId}`);
      setOrder(data);
      setError("");
    } catch (err) {
      setError(err.response?.data?.message || "We couldn't load this order. Please try again.");
    }
  }, [orderId]);

  useEffect(() => { load(); }, [load]);

  if (error) {
    return (
      <Page>
        <Card role="alert">{error}</Card>
        <Link to="/my/orders">Back to orders</Link>
      </Page>
    );
  }
  if (!order) return <LoadingSpinner loading />;

  const item = order.items.find((i) => i.id === searchParams.get("item")) || order.items[0];
  const others = order.items.filter((i) => i.id !== item.id);
  const itemRefunds = order.refunds.filter((refund) => refund.reason === "cancellation" ||
    order.returns.some((ret) => ret.items.some((i) => i.itemId === item.id)));

  const run = async (action, success) => {
    setBusy(true);
    setMessage("");
    try {
      await action();
      setMessage(success);
      setReturning(null);
      await load();
    } catch (err) {
      setMessage(err.response?.data?.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    if (!window.confirm("Cancel this order? All items are cancelled and the amount paid is refunded.")) return;
    run(() => request.post(`/order/${order.id}/cancel`), "Order cancelled. Your refund has started.");
  };

  const submitReturn = (event) => {
    event.preventDefault();
    run(() => request.post(`/order/${order.id}/returns`, {
      items: [{ itemId: item.id, quantity: Number(returning.quantity), reason: returning.reason }],
    }), "Return requested. We'll arrange a pickup and refund you after the item is checked.");
  };

  return (
    <Page>
      <Header>
        {item.image ? <img src={item.image} alt={`${item.brand} ${item.name}`} /> : null}
        <div className="brand">{item.brand}</div>
        <div className="line">{item.name}</div>
        <div className="line">
          {[item.size && `Size: ${item.size}`, `Quantity: ${item.quantity}`].filter(Boolean).join(" · ")}
        </div>
        <div className="line">{`Order ID: # ${order.id}`}</div>
      </Header>

      <Status $color={STATUS_COLOURS[item.status.code] || "#282c3f"}>
        <div className="title">{item.status.title}</div>
        <div className="date">{day(item.status.at)}</div>
        <div className="time">{moment(item.status.at).format("h:mm A")}</div>
        {order.shipment && ["shipped", "delivered"].includes(item.status.code) ? (
          <Small>{`${order.shipment.carrier} · Tracking ${order.shipment.trackingNumber}`}</Small>
        ) : null}
        {others.length ? (
          <Thumbs>
            {order.items.map((i) => (
              <button key={i.id} type="button" aria-pressed={i.id === item.id}
                aria-label={`Show ${i.brand} ${i.name}`}
                onClick={() => setSearchParams({ item: i.id })}>
                {i.image ? <img src={i.image} alt="" /> : <span>{i.brand.slice(0, 1)}</span>}
              </button>
            ))}
            <span>{`${others.length} more item${others.length > 1 ? "s" : ""} in this order`}</span>
          </Thumbs>
        ) : null}
      </Status>

      {itemRefunds.map((refund) => (
        <Card key={refund.id}>
          <strong>Refund details</strong>
          <Row><span>Total Refund Amount</span><strong>{money(refund.amount)}</strong></Row>
          <RefundBox>
            <div className="amount">{money(refund.amount)}</div>
            <div>
              <div>{refund.destination}</div>
              <div className="muted">
                {refund.creditedAt ? `Credited on ${day(refund.creditedAt)}`
                  : `${refund.statusText}. Expected by ${day(refund.expectedBy)}`}
              </div>
            </div>
          </RefundBox>
          {refund.bankReference ? (
            <Small>{`Have a dispute? Contact your bank with the refund reference number ${refund.bankReference}`}</Small>
          ) : null}
        </Card>
      ))}

      {message ? <Card role="status">{message}</Card> : null}

      {order.canCancel || (order.canReturn && item.returnableQuantity > 0) ? (
        <Card>
          {order.canCancel ? <Button type="button" disabled={busy} onClick={cancel}>Cancel order</Button> : null}
          {order.canReturn && item.returnableQuantity > 0 && !returning ? (
            <Button type="button" onClick={() => setReturning({ quantity: 1, reason: "size_issue" })}>Return</Button>
          ) : null}
          {returning ? (
            <form onSubmit={submitReturn}>
              <label>
                {"Quantity "}
                <select value={returning.quantity}
                  onChange={(e) => setReturning({ ...returning, quantity: e.target.value })}>
                  {Array.from({ length: item.returnableQuantity }, (_, n) => (
                    <option key={n + 1} value={n + 1}>{n + 1}</option>
                  ))}
                </select>
              </label>
              <label style={{ display: "block", margin: "8px 0" }}>
                {"Reason "}
                <select value={returning.reason} onChange={(e) => setReturning({ ...returning, reason: e.target.value })}>
                  {REASONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <Button type="submit" disabled={busy}>Request return</Button>
              <Button type="button" onClick={() => setReturning(null)}>Close</Button>
            </form>
          ) : null}
        </Card>
      ) : null}

      {order.address ? (
        <Card>
          <strong>Delivery address</strong>
          <Small>{order.address.name}</Small>
          <Small>{`${order.address.line}, ${order.address.city}, ${order.address.state} - ${order.address.pinCode}`}</Small>
        </Card>
      ) : null}

      <Card>
        <strong>Payment summary</strong>
        <Row><span>Total MRP</span><span>{money(order.payment.totalMrp)}</span></Row>
        {order.payment.discount > 0 ? (
          <Row><span>Discount on MRP</span><span className="discount">{`-${money(order.payment.discount)}`}</span></Row>
        ) : null}
        {order.payment.couponDiscount > 0 ? (
          <Row>
            <span>{`Coupon (${order.payment.couponCode})`}</span>
            <span className="discount">{`-${money(order.payment.couponDiscount)}`}</span>
          </Row>
        ) : null}
        <Row className="total"><span>Order amount</span><span>{money(order.payment.paid)}</span></Row>
        <Small>{`Paid by ${order.payment.method} on ${day(order.placedAt)}`}</Small>
        {order.payment.refunded > 0 ? <Small>{`Refunded: ${money(order.payment.refunded)}`}</Small> : null}
      </Card>

      <Button type="button" onClick={() => navigate("/my/orders")}>Back to orders</Button>
    </Page>
  );
};

export default OrderDetails;
