import React, { useEffect, useRef, useState } from "react";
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
  CouponDialog,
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
  onSelectionChange,
  onBulkAction,
  actionBusy = false,
  disableSizeModal = false,
}) => {
  const isGuest = Boolean(products?.cart?.guest);
  const items = products?.cart?.items || [];
  const selectedItems = items.filter((item) => item.selected !== false);
  const locked = products?.cart?.status === "checkout";
  const allSelected = items.length > 0 && selectedItems.length === items.length;
  const selectAllRef = useRef(null);
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = selectedItems.length > 0 && !allSelected;
  }, [selectedItems.length, allSelected]);
  const [isSetSize, SetSize] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState("");
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponOpen, setCouponOpen] = useState(false);

  const linePrice = (item) =>
    products?.lines?.find((line) => line.itemId === item._id)?.price;
  const selectionFor = (item) => {
    const variants = item?.productId?.variants || [];
    for (const variant of variants) {
      const size = variant.sizes.find((option) => String(option._id) === String(item.variantId));
      if (size) return { variant, size };
    }
    return {};
  };

  const submitCoupon = async (event) => {
    event.preventDefault();
    if (!couponInput.trim() || couponBusy) return;
    setCouponBusy(true);
    try {
      const message = await onApplyCoupon(couponInput.trim());
      setCouponError(message || "");
      if (!message) {
        setCouponInput("");
        setCouponOpen(false);
      }
    } catch (error) {
      setCouponError("Unable to apply this coupon. Please try again.");
    } finally {
      setCouponBusy(false);
    }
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
                <div className="selection-toolbar">
                  <label className="select-all">
                    <input ref={selectAllRef} type="checkbox" checked={allSelected}
                      disabled={locked || actionBusy}
                      onChange={(event) => onSelectionChange(items.map((item) => item._id), event.target.checked)} />
                    {`${selectedItems.length}/${items.length} ITEMS SELECTED`}
                  </label>
                  <div className="bulk-actions">
                    <button type="button" disabled={locked || actionBusy || !selectedItems.length}
                      onClick={() => onBulkAction(selectedItems.map((item) => item._id), "remove")}>REMOVE</button>
                    <button type="button" disabled={locked || actionBusy || !selectedItems.length}
                      onClick={() => onBulkAction(selectedItems.map((item) => item._id), "wishlist")}>MOVE TO WISHLIST</button>
                  </div>
                </div>
                {items.map((product) => (
                  <div key={product._id}>
                    <CartItemContainer>
                      <div className="item-container">
                        <label className="select-item">
                          <input type="checkbox" checked={product.selected !== false}
                            disabled={locked || actionBusy}
                            aria-label={`Select ${product?.productId?.name || "item"}, size ${product.size}`}
                            onChange={(event) => onSelectionChange([product._id], event.target.checked)} />
                        </label>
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
                              src={selectionFor(product).variant?.images?.[0]?.url || product?.productId?.displayImage?.url}
                              alt={selectionFor(product).variant?.images?.[0]?.name || product?.productId?.name}
                            />
                          </NavLink>
                        </div>
                        <div className="rightItem">
                          <div className="productInfo">
                            <div className="productBrand">
                              {product?.productId?.brand}
                            </div>
                            {(product.outOfStock ?? (product.available === false)) && <div className="stock-status">Out of stock</div>}
                            <div className="productDescription">
                              {product?.productId?.name}
                            </div>
                          </div>
                          <div className="productPrice">
                            <span className="discountedPrice">
                              {`₹${linePrice(product) ?? Math.round((selectionFor(product).size?.sellingPriceMinor || 0) * product?.quantity / 100)}`}
                            </span>
                            <span className="originalPrice">
                              {`₹${Math.round((selectionFor(product).size?.mrpMinor || 0) * product?.quantity / 100)}`}
                            </span>
                            <span className="percentageOff">
                              {selectionFor(product).size?.mrpMinor
                                ? `${Math.round((1 - selectionFor(product).size.sellingPriceMinor / selectionFor(product).size.mrpMinor) * 100)}% OFF`
                                : ""}
                            </span>
                          </div>
                          <div>
                            <button
                              type="button"
                              className="size-quantity"
                              disabled={locked || actionBusy}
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
                            </button>
                            <button
                              type="button"
                              className="size-quantity"
                              disabled={locked || actionBusy}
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
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="clearIcon"
                          aria-label={`Remove ${product?.productId?.name || "item"} from bag`}
                          disabled={locked || actionBusy}
                          onClick={() => handelDelete(product._id)}
                        >
                          <ClearIcon style={{ fontSize: "16px" }} />
                        </button>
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
                  {selectedItems.length === 1 ? "(1 item)" : `(${selectedItems.length} items)`}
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
                  ) : isGuest ? (
                    <p className="priceDetail-base-row" style={{ fontSize: "13px" }}>Log in to apply a coupon.</p>
                  ) : (
                    <div className="priceDetail-base-row">
                      <button
                        type="button"
                        className="priceDetail-base-action"
                        style={{ background: "none", border: "none", padding: "8px 0", cursor: "pointer" }}
                        onClick={() => {
                          setCouponError("");
                          setCouponOpen(true);
                        }}
                      >
                        Apply coupon
                      </button>
                    </div>
                  )}
                  {couponError && !couponOpen && coupon ? (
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
                {prices?.quoteError || !selectedItems.length || actionBusy ? (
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

          <CouponDialog
            open={couponOpen}
            onClose={() => {
              if (!couponBusy) setCouponOpen(false);
            }}
            aria-labelledby="coupon-dialog-title"
            fullWidth
          >
            <form onSubmit={submitCoupon}>
              <div className="coupon-dialog-header">
                <h2 id="coupon-dialog-title">Apply coupon</h2>
                <button
                  type="button"
                  className="coupon-close"
                  aria-label="Close coupon dialog"
                  disabled={couponBusy}
                  onClick={() => setCouponOpen(false)}
                >
                  <ClearIcon aria-hidden="true" />
                </button>
              </div>
              <div className="coupon-dialog-body">
                <label htmlFor="coupon-code">Coupon code</label>
                <input
                  id="coupon-code"
                  autoFocus
                  autoComplete="off"
                  placeholder="Enter coupon code"
                  value={couponInput}
                  maxLength={20}
                  disabled={couponBusy}
                  aria-invalid={Boolean(couponError)}
                  aria-describedby={couponError ? "coupon-error" : "coupon-help"}
                  onChange={(event) => {
                    setCouponInput(event.target.value.toUpperCase());
                    setCouponError("");
                  }}
                />
                {couponError ? (
                  <p id="coupon-error" className="coupon-error" role="alert">{couponError}</p>
                ) : (
                  <p id="coupon-help" className="coupon-help">Enter a coupon code to apply it to your bag.</p>
                )}
              </div>
              <div className="coupon-dialog-footer">
                <button className="coupon-submit" type="submit" disabled={couponBusy || !couponInput.trim()}>
                  {couponBusy ? "Applying..." : "Apply coupon"}
                </button>
              </div>
            </form>
          </CouponDialog>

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
