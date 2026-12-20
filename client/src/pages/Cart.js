import React, { useEffect, useState } from "react";
import NavBarForCartAndPayment from "../components/Navbar/NavBarForCartAndPayment";
import CartCmp from "../components/Cart/CartCmp";
import { useSelector, useDispatch } from "react-redux";
// import { useSelector, useDispatch } from "react-redux";
import { request } from "../api/axios";
import { performCartAction, updateCartSelection } from "../redux/api";
import { useNavigate } from "react-router-dom";

import {
  fetchCartItems,
  removeCartItem,
  updateSizeAndQuantityOfProductInBag,
} from "../redux/features/cart/cartSlice";
import LoadingSpinner from "../components/LoadingSpinner/LoadingSpinner";

import { ToastContainer, toast } from "react-toastify";
import "react-toastify/dist/ReactToastify.css";

const Cart = () => {
  const { isLoading, isError, message, cartItems, cartItem } = useSelector((state) => ({
    ...state.cart,
  }));
  // const [cartItems, setCartItems] = useState([]);
  const [deleteProduct, SetDeleteProduct] = useState({});
  const [updatedSizes, SetUpdatedSize] = useState(null);
  const [disableSizeModal, setDisableSizeModal] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const navigate = useNavigate();

  const [prices, setPrices] = useState({
    actualTotal: 0,
    totalMRP: 0,
    discountedMRP: 0,
  });

  const dispatch = useDispatch();

  const changeSelection = async (itemIds, selected) => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await updateCartSelection(itemIds, selected);
      await dispatch(fetchCartItems()).unwrap();
    } catch (error) {
      toast.error(typeof error === "string" ? error : error.response?.data?.message || error.message || "Unable to update selection");
    } finally {
      setActionBusy(false);
    }
  };

  const handleBulkAction = async (itemIds, action) => {
    if (actionBusy || !itemIds.length) return;
    if (action === "wishlist" && cartItems?.cart?.guest) {
      sessionStorage.setItem("afterLogin", "/checkout/cart");
      toast.info("Log in to move items to your wishlist.");
      navigate("/login");
      return;
    }
    setActionBusy(true);
    try {
      await performCartAction(itemIds, action);
      await dispatch(fetchCartItems()).unwrap();
      toast.success(action === "wishlist" ? "Moved to wishlist" : "Removed from bag");
    } catch (error) {
      toast.error(typeof error === "string" ? error : error.response?.data?.message || error.message || "Unable to update your bag");
    } finally {
      setActionBusy(false);
    }
  };

  const handelDelete = async (productId) => {
    dispatch(removeCartItem({ productId, toast }));
  };

  const handelUpdateSizeAndQuantity = async (
    productId,
    selectedSize,
    productGId,
    productQnt,
    selectedVariantId
  ) => {
    try {
      // const updatedSizeAndQuantity = await request.post(
      //   "/carts/update",
      //   { productId, selectedSize, productGId,productQnt}

      // );
      // if(updatedSizeAndQuantity){
      // getCart()
      // }
      // SetUpdatedSize(updatedSizeAndQuantity.data);

      //
      await dispatch(
        updateSizeAndQuantityOfProductInBag({
          productId,
          selectedSize,
          selectedVariantId,
          productGId,
          productQnt,
        })
      ).unwrap();
      getCart();
    } catch (error) {
      toast(typeof error === "string" ? error : "Unable to update your cart", { type: "error" });
    }
  };

  // Returns an error message, or nothing on success.
  const applyCoupon = async (code) => {
    try {
      await request.post("/carts/coupon", { code });
      getCart();
      return "";
    } catch (error) {
      return error.response?.data?.message || "Unable to apply this coupon";
    }
  };

  const removeCoupon = async () => {
    try {
      await request.delete("/carts/coupon");
      getCart();
      return "";
    } catch (error) {
      return error.response?.data?.message || "Unable to remove this coupon";
    }
  };

  const getCart = () => dispatch(fetchCartItems());
  useEffect(() => {
    getCart();
  }, [dispatch]);

  useEffect(() => {
    if (cartItem) {
      setPrices({
        actualTotal: cartItems?.actualTotal,
        totalMRP: cartItems?.totalMRP,
        discountedMRP: cartItems?.discountedMRP,
        couponDiscount: cartItems?.couponDiscount,
        coupon: cartItems?.coupon,
        quoteError: cartItems?.quoteError,
      });
    }
  }, [cartItems]);
  return (
    <div>
      <NavBarForCartAndPayment />
      <ToastContainer
        style={{
          position: "absolute",
          top: "90px",
          right: "0px",
          width: "300px",
          left: "unset",
        }}
        toastStyle={{
          backgroundColor: "#171830",
          width: "250px",
          height: "20px",
          color: "white",
          zIndex: "100",
        }}
      />

      {isLoading ? (
        <LoadingSpinner loading={isLoading} />
      ) : isError && !cartItems?.cart ? (
        <div role="alert">
          <p>{message || "Unable to load your bag. Please try again."}</p>
          <button type="button" onClick={getCart}>Try again</button>
        </div>
      ) : (
        <CartCmp
          disableSizeModal={disableSizeModal}
          products={cartItems}
          prices={prices}
          handelDelete={handelDelete}
          handelUpdateSizeAndQuantity={handelUpdateSizeAndQuantity}
          onApplyCoupon={applyCoupon}
          onRemoveCoupon={removeCoupon}
          onSelectionChange={changeSelection}
          onBulkAction={handleBulkAction}
          actionBusy={actionBusy}
        />
      )}
    </div>
  );
};

export default Cart;
