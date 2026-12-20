import React, { useState, useEffect, useMemo } from "react";

import {
  SizeOverlayWrapper,
  SizeOverlayContainer,
  SizeAndQuantityImage,
  StyledClearIcon,
  Overlay,
  SelectSizeButtonContainer,
  SelectSizeButtonContainer1,
  SizeButton,
  SizeButtonText,
  NoSizeSpan,
  SelectSizeButtonWrapper,
  SubmitSizeButton,
} from "./CartOverlay.styles";
const SizeComponent = ({
  option,
  selectedSize,
  handelSelectedSize,
}) => {
  if (option.available) {
    return (
      <SelectSizeButtonContainer>
        <SelectSizeButtonContainer1>
          {selectedSize === option.size ? (
            <SizeButton
              onClick={() => handelSelectedSize(option)}
              selectedSize={option.size}
            >
              <SizeButtonText>{option.size}</SizeButtonText>
            </SizeButton>
          ) : (
            <SizeButton onClick={() => handelSelectedSize(option)}>
              <SizeButtonText>{option.size}</SizeButtonText>
            </SizeButton>
          )}
        </SelectSizeButtonContainer1>
      </SelectSizeButtonContainer>
    );
  } else {
    return (
      <SelectSizeButtonContainer>
        <SelectSizeButtonContainer1>
          <SizeButton NoSize={true} disabled>
            <SizeButtonText>{option.size}</SizeButtonText>
            <NoSizeSpan></NoSizeSpan>
          </SizeButton>
        </SelectSizeButtonContainer1>
      </SelectSizeButtonContainer>
    );
  }
};

const CartOverlay = ({
  product,
  handelSetSize,
  isSetSize,
  isSetQty,
  handelUpdateSizeAndQuantity,
}) => {
  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedOption, setSelectedOption] = useState(null);
  const currentVariant = useMemo(() => product?.productId?.variants?.find((variant) =>
    variant.sizes.some((option) => String(option._id) === String(product?.variantId))
  ), [product]);
  const sizeOptions = currentVariant?.sizes || [];
  const handelSelectedSize = (option) => {
    setSelectedSize(option.size);
    setSelectedOption(option);
  };

  useEffect(() => {
    setSelectedSize(product?.size);
    const option = currentVariant?.sizes.find((entry) => entry.size === product?.size);
    setSelectedOption(option || null);
  }, [product, currentVariant]);


  return (
    <div>
      <Overlay onClick={() => handelSetSize()} isSetSize={isSetSize}></Overlay>
      <SizeOverlayWrapper isSetSize={isSetSize}>
        <SizeOverlayContainer>
          <StyledClearIcon onClick={() => handelSetSize()} />
          <div>
            <div className="dialogs-base-productRow">
              <div className="dialogs-base-productImage">
                <SizeAndQuantityImage
                  src={currentVariant?.images?.[0]?.url || product?.productId?.displayImage?.url}
                  alt={currentVariant?.images?.[0]?.name || product?.productId?.name}
                />
              </div>
              <div className="dialogs-base-productDetails">
                <div>{product?.productId?.brand}</div>
                <div className="dialogs-base-productName">
                  {product?.productId?.name}
                </div>
                <div className="dialogs-base-price">
                  <span className="original-price">
                    {`₹${Math.round(
                      (selectedOption?.sellingPriceMinor || 0) * product?.quantity / 100
                    )}`}
                  </span>
                  <span
                    className="
                                strick-original-price"
                  >{`₹${Math.round((selectedOption?.mrpMinor || 0) / 100)}`}</span>
                  <span className="discount-percentage">
                    {selectedOption?.mrpMinor
                      ? `${Math.round((1 - selectedOption.sellingPriceMinor / selectedOption.mrpMinor) * 100)}% OFF`
                      : ""}
                  </span>
                </div>
              </div>
            </div>
          </div>
          <div style={{ fontSize: "18px", fontWeight: 500, marginTop: "10px" }}>
            Select Size
          </div>
          {isSetSize ? (
            <SelectSizeButtonWrapper>
              {sizeOptions.map((option) => (
                <SizeComponent
                  key={option._id}
                  option={option}
                  selectedSize={selectedSize}
                  handelSelectedSize={handelSelectedSize}
                />
              ))}
            </SelectSizeButtonWrapper>
          ) : null}
          <SubmitSizeButton
            onClick={() => {
              handelUpdateSizeAndQuantity(
                product?.productId?._id,
                selectedSize,
                product?._id,
                null,
                selectedOption?._id
              );
              handelSetSize();
            }}
          >
            <div
              style={{
                color: "#FFF",
                fontSize: "16px",
                textTransform: "uppercase",
              }}
            >
              Done
            </div>
          </SubmitSizeButton>
        </SizeOverlayContainer>
      </SizeOverlayWrapper>
    </div>
  );
};

export default CartOverlay;
