import React, { useEffect, useState } from "react";
import {
  Wrapper,
  CartContainer,
  LeftSection,
  RightSection,
  CartList,
  CartItemContainer,
  NavLink,
  Img,
  PriceContainer,
  PlaceOrderButton,
  SizeOverlayWrapper,
  SizeOverlayContainer,
  SizeAndQuantityImage,
  StyledClearIcon,
  StyledArrowDropDownIcon,
  EmptyBagWrapper,
  EmptyBagContainer,
} from "./Cart.styles";
// import format from "indian-number-format";
import ClearIcon from "@mui/icons-material/Clear";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import emptyBag from "../../Assets/Images/empty-bag.webp";
import CartOverlay from "./CartOverlay";
import CartQuantityOverlay from "./CartQuantityOverlay";

const CartCmp = ({
  products,
  prices,
  handelDelete,
  handelUpdateSizeAndQuantity,
  onApplyCoupon,
  onRemoveCoupon,
  disableSizeModal = false,
}) => {
  const isGuest = Boolean(products?.cart?.guest);
  const [isSetSize, SetSize] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);

  const linePrice = (item) =>
    products?.lines?.find((line) => line.itemId === item._id)?.price;

  const submitCoupon = async (event) => {
    event.preventDefault();
    if (!couponInput.trim() || couponBusy) return;
    setCouponBusy(true);
    const message = await onApplyCoupon(couponInput);
    setCouponBusy(false);
    setCouponError(message || "");
    if (!message) setCouponInput("");
  };
  const coupon = prices?.coupon;
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [isSetQty, SetQty] = useState(false);

  const handelSetSize = (_product) => {
    //
    setSelectedProduct(_product);
    SetSize(!isSetSize);
  };
  const handelSelectQty = (_product) => {
    //
    setSelectedProduct(_product);
    SetQty(!isSetQty);
  };
  //
  return (
    <>
      {products && products.cart?.items?.length > 0 ? (
        <Wrapper>
          <CartContainer>
            <LeftSection>
              <CartList>
                {products?.cart?.items?.map((product, i) => (
                  <div key={i}>
                    <CartItemContainer>
                      <div className="item-container">
                        <div className="leftItem">
                          <NavLink
                            target="_blank"
                            to={`/${product?.productId?.gender?.toLowerCase()}/${product?.productId?.brand
                              .replaceAll(" ", "-")
                              .toLowerCase()}/${product?.productId?.description
                              .replaceAll(" ", "-")
                              .toLowerCase()}/${product?.productId._id}/buy`}
                          >
                            <Img
                              src={product?.productId?.images[0]?.url}
                              alt={product?.productId?.images[0]?.name}
                            />
                          </NavLink>
                        </div>
                        <div className="rightItem">
                          <div className="productInfo">
                            <div className="productBrand">
                              {product?.productId?.brand}
                            </div>
                            <div className="productDescription">
                              {product?.productId?.description}
                            </div>
                          </div>
                          <div className="productPrice">
                            <span className="discountedPrice">
                              {`₹${linePrice(product) ?? Math.trunc(
                                product?.productId?.mrp * product?.quantity
                              )}`}
                            </span>
                            <span className="originalPrice">{`₹${
                              product?.productId?.price * product?.quantity
                            }`}</span>
                            <span className="percentageOff">{`${product?.productId?.discountPercentage}% OFF`}</span>
                          </div>
                          <div>
                            <div
                              className="size-quantity"
                              onClick={() => handelSetSize(product)}
                            >
                              <span>{`Size: ${product?.size}`}</span>
                              <StyledArrowDropDownIcon
                                style={{
                                  height: "16px",
                                  width: "16px",
                                  fontSize: "18px",
                                }}
                              />
                            </div>
                            <div
                              className="size-quantity"
                              onClick={() => handelSelectQty(product)}
                            >
                              <span>{`Qty: ${product?.quantity}`}</span>
                              <StyledArrowDropDownIcon
                                style={{
                                  height: "16px",
                                  width: "16px",
                                  fontSize: "18px",
                                }}
                              />
                            </div>
                          </div>
                        </div>
                        <div
                          className="clearIcon"
                          onClick={() => handelDelete(product._id)}
                        >
                          <ClearIcon style={{ fontSize: "16px" }} />
                        </div>
                      </div>
                    </CartItemContainer>
                  </div>
                ))}
              </CartList>
            </LeftSection>
            <RightSection>
              <PriceContainer>
                <div className="priceBlock-base-priceHeader">
                  PRICE DETAILS
                  {products.length > 1
                    ? `(${products?.cart?.items.length} items)`
                    : `(${products?.cart?.items.length} item)`}
                </div>
                <div className="priceBreakUp-base-orderSummary">
                  <div className="priceDetail-base-row">
                    <span>Total MRP </span>
                    <span className="priceDetail-base-value">{`₹${prices.actualTotal}`}</span>
                  </div>
                  <div className="priceDetail-base-row">
                    <span>Discount on MRP</span>
                    <span className="priceDetail-base-value priceDetail-base-discount">{`-₹${prices.discountedMRP}`}</span>
                  </div>
                  <div className="priceDetail-base-row">
                    <span>
                      Coupon Discount
                      {coupon?.applied ? ` (${coupon.code})` : ""}
                    </span>
                    {coupon?.applied ? (
                      <span className="priceDetail-base-value priceDetail-base-discount">
                        {`-₹${prices.couponDiscount}`}
                      </span>
                    ) : null}
                  </div>
                  {coupon ? (
                    <div className="priceDetail-base-row">
                      <span role={coupon.applied ? undefined : "alert"}>
                        {coupon.applied ? "Coupon applied" : `${coupon.code}: ${coupon.message}`}
                      </span>
                      <button
                        type="button"
                        className="priceDetail-base-action"
                        style={{ background: "none", border: "none", cursor: "pointer" }}
                        onClick={async () => setCouponError((await onRemoveCoupon()) || "")}
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
isGuest ? (
                    <p className="priceDetail-base-row" style={{ fontSize: "13px" }}>Log in to apply a coupon.</p>
                  ) : (
                                        <form className="priceDetail-base-row" onSubmit={submitCoupon}>
                      <input
                        aria-label="Coupon code"
                        placeholder="Enter coupon code"
                        value={couponInput}
                        maxLength={20}
                        onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      />
                      <button
                        type="submit"
                        className="priceDetail-base-action"
                        style={{ background: "none", border: "none", cursor: "pointer" }}
                        disabled={couponBusy || !couponInput.trim()}
                      >
                        {couponBusy ? "Applying..." : "Apply"}
                      </button>
                    </form>
                  )
                  )}
                  {couponError ? (
                    <div className="priceDetail-base-row" role="alert" style={{ color: "#ff3f6c" }}>
                      {couponError}
                    </div>
                  ) : null}
                  <div className="priceDetail-base-row">
                    <span>Convenience Fee</span>
                    <span className="priceDetail-base-value">
                      <span className="priceDetail-base-striked">₹99</span>
                      <span className="priceDetail-base-discount">FREE</span>
                    </span>
                  </div>
                  <div className="priceDetail-base-total">
                    <span>Total Amount</span>
                    <span className="priceDetail-base-value ">
                      {`₹${prices.totalMRP}`}
                    </span>
                  </div>
                </div>
              </PriceContainer>
              <div>
                {prices?.quoteError ? (
                  <p role="alert" style={{ color: "#ff3f6c", fontSize: "13px" }}>
                    {prices.quoteError}
                  </p>
                ) : null}
                {prices?.quoteError ? (
                  <PlaceOrderButton disabled style={{ opacity: 0.5, cursor: "not-allowed" }}>
                    PLACE ORDER
                  </PlaceOrderButton>
                ) : (
                  <NavLink to={isGuest ? "/login" : "/checkout/payment"} style={{ color: "white" }}
                    onClick={() => { if (isGuest) sessionStorage.setItem("afterLogin", "/checkout/cart"); }}>
                    <PlaceOrderButton>PLACE ORDER</PlaceOrderButton>
                  </NavLink>
                )}
              </div>
            </RightSection>
          </CartContainer>

          {selectedProduct ? (
            <CartOverlay
              handelSetSize={handelSetSize}
              product={selectedProduct}
              isSetSize={isSetSize}
              handelUpdateSizeAndQuantity={handelUpdateSizeAndQuantity}
              // handelSelectSize={handelSelectSize}
            />
          ) : null}

          {isSetQty ? (
            <CartQuantityOverlay
              isSetQty={isSetQty}
              handelSelectQty={handelSelectQty}
              product={selectedProduct}
              handelUpdateSizeAndQuantity={handelUpdateSizeAndQuantity}
            />
          ) : null}
        </Wrapper>
      ) : (
        <>
          <EmptyBagWrapper>
            <EmptyBagContainer>
              <div className="empty-bag-base-container">
                <div className="empty-bag-sub-container">
                  <div className="emptyCart-base-emptyBagImage">
                    <img
                      src={emptyBag}
                      style={{
                        background: "none",
                        height: "165px",
                        width: "146px",
                      }}
                    />
                  </div>
                  <div className="emptyCart-base-emptyText">
                    Hey, it feels so light!
                  </div>
                  <div className="emptyCart-base-emptyDesc">
                    There is nothing in your bag. Let's add some items.
                  </div>
                  <div className="emptyCart-base-addFromWishlist">
                    <NavLink
                      to={"/wishlist"}
                      className="button-base-button emptyCart-base-wishlistButton"
                    >
                      ADD ITEMS FROM WISHLIST
                    </NavLink>
                  </div>
                </div>
              </div>
            </EmptyBagContainer>
          </EmptyBagWrapper>
        </>
      )}
    </>
  );
};
export default CartCmp;
