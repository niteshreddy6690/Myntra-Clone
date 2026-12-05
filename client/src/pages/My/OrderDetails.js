import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import moment from "moment";
import { request } from "../../api/axios";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";

const rupees = (minor) => `₹${((minor || 0) / 100).toFixed(2)}`;
const label = (text) => (text || "").replace(/_/g, " ");

const REFUND_TEXT = {
  requested: "Refund started",
  pending: "Refund in progress (usually 5-7 working days)",
  processed: "Refunded",
  failed: "Refund delayed. Our team is looking into it",
  manual: "Refund being processed by our team",
};

const OrderDetails = () => {
  const { orderId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    request.get(`/order/${orderId}`)
      .then((response) => setData(response.data))
      .catch((err) => setError(err.response?.data?.message || "Unable to load this order"));
  }, [orderId]);

  if (error) return <p role="alert" style={{ padding: "20px" }}>{error}</p>;
  if (!data) return <LoadingSpinner loading />;
  const { order, status, returns, refunds } = data;
  const paid = order.amountMinor ?? Math.round((order.totalAmount || 0) * 100);

  return (
    <div style={{ padding: "20px", maxWidth: "720px" }}>
      <Link to="/my/orders">← All orders</Link>
      <h2 style={{ textTransform: "capitalize" }}>{`Order ${label(status)}`}</h2>
      <p>{`Placed on ${moment(order.createdAt).format("DD MMM YYYY")}`}</p>
      {order.shipment?.trackingNumber ? (
        <p>{`Shipped with ${order.shipment.carrier}, tracking number ${order.shipment.trackingNumber}`}</p>
      ) : null}

      <h3>Timeline</h3>
      <ol>
        {(order.orderStatus || []).map((step, index) => (
          <li key={index} style={{ textTransform: "capitalize" }}>
            {`${label(step.type)} - ${moment(step.date).format("DD MMM YYYY, h:mm a")}`}
          </li>
        ))}
      </ol>

      <h3>Items</h3>
      {order.items.map((item) => (
        <div key={item._id} style={{ marginBottom: "8px" }}>
          {`${item.brand || ""} ${item.description || ""} - size ${item.selectedSize}, qty ${item.purchasedQty}`}
          {item.returnQty ? ` (${item.returnQty} in return)` : ""}
        </div>
      ))}

      <h3>Payment</h3>
      {order.originalTotal ? <div>{`Total MRP ₹${order.originalTotal}`}</div> : null}
      {order.couponCode ? <div>{`Coupon ${order.couponCode}: -${rupees(order.couponDiscountMinor)}`}</div> : null}
      <div><strong>{`Paid ${rupees(paid)}`}</strong></div>
      {order.refundedMinor ? <div>{`Refunded or refunding ${rupees(order.refundedMinor)}`}</div> : null}
      {order.addressSnapshot ? (
        <p>{`Delivering to ${order.addressSnapshot.name}, ${order.addressSnapshot.streetAddress}, ` +
          `${order.addressSnapshot.city} ${order.addressSnapshot.pinCode}`}</p>
      ) : null}

      {returns.length ? (
        <>
          <h3>Returns</h3>
          {returns.map((ret) => (
            <div key={ret._id} style={{ marginBottom: "8px", textTransform: "capitalize" }}>
              {`${label(ret.status)} - ${ret.items.reduce((sum, item) => sum + item.quantity, 0)} item(s), ` +
                `requested ${moment(ret.createdAt).format("DD MMM YYYY")}`}
            </div>
          ))}
        </>
      ) : null}

      {refunds.length ? (
        <>
          <h3>Refunds</h3>
          {refunds.map((refund) => (
            <div key={refund._id} style={{ marginBottom: "8px" }}>
              {`${rupees(refund.amountMinor)} - ${REFUND_TEXT[refund.status] || refund.status}`}
            </div>
          ))}
        </>
      ) : null}
    </div>
  );
};

export default OrderDetails;
