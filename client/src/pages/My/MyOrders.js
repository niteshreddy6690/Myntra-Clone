import React, { useState, useEffect } from "react";
import styled from "styled-components";
import noOrders from "../../Assets/png/noOrders.png";
import { request } from "../../api/axios";
import moment from "moment";
import { NavLink } from "react-router-dom";
import StarComp from "./StarComp";
import { useSelector, useDispatch } from "react-redux";
import { fetchOrderItems } from "../../redux/features/orders/ordersSlice";
import LoadingSpinner from "../../components/LoadingSpinner/LoadingSpinner";

const MainContainerWrapper = styled.div`
  box-sizing: border-box;
  padding: 10px;
  width: 100%;
  display: inline-block;
  margin: 5px;
  position: relative;

  .heading-label {
    font-size: 18px;
    line-height: 21px;
    font-weight: 700;
    color: #282c3f;
  }
  .subHeaderLabel {
    font-size: 14px;
    line-height: 16px;
    color: #282c3f;
  }
`;
const MainOrderContainer = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  flex-direction: column;

  .text-common {
    font-family: Assistant;
    color: #282c3f;
    margin: 0;
  }

  .text-h5 {
    font-size: 16px;
    line-height: 24px;
    font-family: Assistant !important;
    font-weight: 700;
  }
  .illustration-text {
    margin: 12px auto;
  }

  .text-common {
    font-family: Assistant;
    color: #282c3f;
    margin: 0;
  }
  .text-body2 {
    font-size: 14px;
    line-height: 18px;
  }
`;

const Image = styled.img`
  width: 50%;
  margin-bottom: 20px;
`;

const OrderList = styled.div`
  background-color: #f5f5f5;
  padding: 10px;
  margin-top: 20px;
  max-height: 900px;
  overflow: scroll;

  .orders-heading {
    text-align: left;
  }
  .orderItemList-itemView {
    height: auto;
    background: #fff;
    padding: 10px 3.37% 5px 3.33%;
    /* margin-top: 12px; */
  }
  .orderItemDate {
    color: rgb(104, 107, 119);
    font-family: Assistant;
    color: #282c3f;
    margin: 0;
    font-size: 14px;
    line-height: 18px;
  }
  .orderStatusInfo {
    padding: 12px 0px;
  }
  .orderStatusText {
    font-weight: 700;
    color: rgb(3, 166, 133);
    font-size: 14px;
    line-height: 1;
    text-transform: capitalize;
  }
  .orderItems {
    display: flex;
    background-color: #f5f5f5;
    text-align: left;
    padding: 10px 0px;
  }
  .ordersItemImage {
    background: rgb(244, 255, 249);
    height: 70px;
    width: 53px;
    border-radius: 2px;
    object-fit: scale-down;
  }

  .orderItemInfo {
    padding-left: 20px;
  }
  .orderItemHeading {
    font-family: Assistant;
    font-size: 14px;
    line-height: 1;
    color: #282c3f;
    font-weight: 700;
    padding: 5px 0px;
  }
  .Text-Text {
    font-family: Assistant;
    font-size: 14px;
    line-height: 1;
    color: #282c3f;
    margin: 5px 0px;
  }
`;
const MyOrders = () => {
  const { isLoading, isError, orderItems } = useSelector((state) => ({
    ...state.order,
  }));

  const [allUserReviews, setAllUserReviews] = useState(null);
  const [actionMessage, setActionMessage] = useState("");
  const [busyOrder, setBusyOrder] = useState(null);
  const [returnForm, setReturnForm] = useState(null);

  const runOrderAction = async (orderId, action, success) => {
    setBusyOrder(orderId);
    setActionMessage("");
    try {
      await action();
      setActionMessage(success);
      setReturnForm(null);
      dispatch(fetchOrderItems());
    } catch (error) {
      setActionMessage(error.response?.data?.message || "Something went wrong. Please try again");
    } finally {
      setBusyOrder(null);
    }
  };

  const cancelOrder = (order) => {
    if (!window.confirm("Cancel this order? The amount paid will be refunded.")) return;
    runOrderAction(order._id, () => request.post(`/order/${order._id}/cancel`),
      "Order cancelled. Your refund has been started and usually takes 5-7 working days.");
  };

  const submitReturn = (event, order) => {
    event.preventDefault();
    const items = Object.entries(returnForm.quantities)
      .filter(([, quantity]) => quantity > 0)
      .map(([itemId, quantity]) => ({ itemId, quantity, reason: returnForm.reason }));
    if (!items.length) {
      setActionMessage("Choose at least one item to return.");
      return;
    }
    runOrderAction(order._id, () => request.post(`/order/${order._id}/returns`, { items }),
      "Return requested. We'll arrange a pickup and refund you once the item is checked.");
  };

  const dispatch = useDispatch();
  const getOrders = async () => {
    dispatch(fetchOrderItems());
  };
  const getAllUserReviews = async () => {
    const allUserReviews = await request.get("/review/getAllUser");
    if (allUserReviews) {
      setAllUserReviews(allUserReviews.data.allReviews);
    }
  };
  const addReview = async (productId, ratingNo, comment = "") => {
    const userReview = await request.post("/review", {
      productId,
      comment,
      ratingNo,
    });
    if (userReview.status === 200) {
      getAllUserReviews();
    }
  };
  useEffect(() => {
    getOrders();
    getAllUserReviews();
  }, [dispatch]);

  if (isLoading) return <LoadingSpinner loading={isLoading} />;
  return (
    <MainContainerWrapper>
      {orderItems && orderItems.length > 0 ? (
        <>
          <div className="orders-heading">
            <div className="heading-label">All orders</div>
            <div className="subHeaderLabel">for any time</div>
          </div>
          {actionMessage ? <p role="status">{actionMessage}</p> : null}
          <OrderList>
            {orderItems?.map((order, index) => (
              <div className="orderItemList-itemView" key={index}>
                {order?.items.map((orderItem, index) => (
                  <div key={index}>
                    <div className="orderStatusInfo">
                      <div className="orderStatusText" style={{ textTransform: "capitalize" }}>
                        {order?.status ||
                          order?.orderStatus[order?.orderStatus.length - 1]?.type}
                      </div>
                      <div className="orderItemDate">
                        {`on ${moment(
                          order?.orderStatus[order?.orderStatus.length - 1]?.date
                        ).format("ddd,DD-MMM-YYYY")}`}
                      </div>
                      {order?.shipment?.trackingNumber ? (
                        <div className="orderItemDate">
                          {`${order.shipment.carrier} - ${order.shipment.trackingNumber}`}
                        </div>
                      ) : null}
                    </div>
                    <NavLink
                      target="_blank"
                      to={`/${orderItem.productId?.gender.toLowerCase()}/${orderItem.productId?.brand
                        .replaceAll(" ", "-")
                        .toLowerCase()}/${orderItem.productId?.description
                        .replaceAll(" ", "-")
                        .toLowerCase()}/${orderItem.productId?._id}/buy`}
                    >
                      <div className="orderItems">
                        <img
                          src={orderItem.productId?.images[0].url}
                          className="ordersItemImage"
                        />
                        <div className="orderItemInfo">
                          <div className="orderItemHeading">
                            {orderItem?.productId?.brand}
                          </div>
                          <div className="Text-Text">
                            {orderItem?.productId?.description}
                          </div>
                          <div className="Text-Text">
                            {`Size : ${orderItem?.selectedSize}`}
                          </div>
                        </div>
                      </div>
                    </NavLink>
                    {allUserReviews && (
                      <StarComp
                        userRatingForProduct={allUserReviews?.filter(
                          (obj) => obj?.productId === orderItem?.productId?._id
                        )}
                        productId={orderItem?.productId?._id}
                        product={orderItem?.productId}
                        addReview={addReview}
                        getAllUserReviews={getAllUserReviews}
                      />
                    )}
                  </div>
                ))}
                <div style={{ display: "flex", gap: "12px", padding: "8px 0" }}>
                  <NavLink to={`/my/orders/${order._id}`}>View details</NavLink>
                  {order?.canCancel ? (
                    <button type="button" disabled={busyOrder === order._id}
                      onClick={() => cancelOrder(order)}>
                      {busyOrder === order._id ? "Cancelling..." : "Cancel order"}
                    </button>
                  ) : null}
                  {order?.canReturn && returnForm?.orderId !== order._id ? (
                    <button type="button" onClick={() => setReturnForm({
                      orderId: order._id, reason: "size_issue", quantities: {},
                    })}>
                      Return items
                    </button>
                  ) : null}
                </div>
                {returnForm?.orderId === order._id ? (
                  <form onSubmit={(event) => submitReturn(event, order)}>
                    {order.items.map((item) => {
                      const available = item.purchasedQty - (item.returnQty || 0);
                      return (
                        <label key={item._id} style={{ display: "block" }}>
                          {`${item.productId?.brand || item.brand} (size ${item.selectedSize}) - return `}
                          <select
                            value={returnForm.quantities[item._id] || 0}
                            disabled={available < 1}
                            onChange={(e) => setReturnForm({
                              ...returnForm,
                              quantities: { ...returnForm.quantities, [item._id]: Number(e.target.value) },
                            })}
                          >
                            {Array.from({ length: Math.max(available, 0) + 1 }, (_, n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </label>
                      );
                    })}
                    <label style={{ display: "block" }}>
                      {"Reason "}
                      <select value={returnForm.reason}
                        onChange={(e) => setReturnForm({ ...returnForm, reason: e.target.value })}>
                        <option value="size_issue">Size or fit issue</option>
                        <option value="damaged">Damaged or defective</option>
                        <option value="wrong_item">Wrong item received</option>
                        <option value="quality">Quality not as expected</option>
                        <option value="not_as_described">Not as described</option>
                        <option value="changed_mind">Changed my mind</option>
                      </select>
                    </label>
                    <button type="submit" disabled={busyOrder === order._id}>Request return</button>
                    <button type="button" onClick={() => setReturnForm(null)}>Close</button>
                  </form>
                ) : null}
                {/* {order?.orderStatus.map((status, i) => (
                  <div key={i}>
                    {status?.isCompleted ? (
                      <>
                        <div className="orderStatusText"> {status.type}</div>
                        <div className="orderItemDate">
                          {`on ${moment(status.date).format(
                            "ddd,DD-MMM-YYYY"
                          )}`}
                        </div>
                      </>
                    ) : null}
                  </div>
                ))} */}
              </div>
            ))}
          </OrderList>
        </>
      ) : (
        <MainOrderContainer>
          <>
            <Image src={noOrders} alt="You haven't placed any order yet!" />
            <p className="text-common text-h5  ">
              You haven't placed any order yet!
            </p>
            <p className="text-common text-body2 illustration-text ">
              Order section is empty. After placing order, You can track them
              from here!
            </p>
          </>
        </MainOrderContainer>
      )}
    </MainContainerWrapper>
  );
};

export default MyOrders;
