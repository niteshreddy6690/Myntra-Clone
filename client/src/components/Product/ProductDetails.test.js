import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { request } from "../../api/axios";
import ProductDetails from "./ProductDetails";

jest.mock("react-redux", () => ({ useDispatch: jest.fn(), useSelector: jest.fn() }));
jest.mock("axios", () => ({}));
jest.mock("../../api/axios", () => ({ request: { get: jest.fn() } }));
jest.mock("../../redux/features/product/productSlice", () => ({
  fetchProductById: () => ({ type: "fetch-product" }),
}));
jest.mock("../../redux/features/cart/cartSlice", () => ({
  addItemToBag: (payload) => ({ type: "add-to-bag", payload }),
}));
jest.mock("../Footer/Footer", () => () => null);
jest.mock("../LazyImage", () => ({ src, alt }) => <img src={src} alt={alt} />);

const product = {
  _id: "product",
  name: "Shirt",
  brand: "Brand",
  variants: [
    { _id: "black", color: "black", images: [{ url: "https://example.com/black.jpg", name: "black" }], sizes: [
      { _id: "black-m", size: "M", available: true, sellingPriceMinor: 10000, mrpMinor: 10000 },
    ] },
    { _id: "red", color: "red", images: [{ url: "https://example.com/red.jpg", name: "red" }], sizes: [
      { _id: "red-l", size: "L", available: true, sellingPriceMinor: 20000, mrpMinor: 20000 },
      { _id: "red-xl", size: "XL", available: false, sellingPriceMinor: 20000, mrpMinor: 20000 },
    ] },
    { _id: "blue", color: "blue", images: [], sizes: [] },
  ],
};

test("color thumbnails switch the image, price and purchasable sizes", async () => {
  const dispatch = jest.fn((action) => {
    if (action.type === "fetch-product") {
      return Promise.resolve({ type: "product/fulfilled", meta: { requestId: "request", requestStatus: "fulfilled" }, payload: product });
    }
    return { unwrap: () => Promise.resolve() };
  });
  useDispatch.mockReturnValue(dispatch);
  useSelector.mockImplementation((selector) => selector({
    product: { isLoading: false, productItem: {} }, user: { currentUser: null },
  }));
  request.get.mockImplementation((url) => Promise.resolve({ data: url.includes("/related/")
    ? { SimilarBrandProduct: [], SimilarCategoryProducts: [], SimilarColorProduct: [] }
    : { allReviews: [] } }));

  render(
    <MemoryRouter initialEntries={["/men/brand/shirt/product/buy"]}>
      <ProductDetails />
    </MemoryRouter>
  );
  const red = await screen.findByRole("button", { name: "red" });
  expect(screen.queryByRole("button", { name: "black" })).not.toBeInTheDocument();
  expect(red.querySelector("img")).toHaveAttribute("src", "https://example.com/red.jpg");
  expect(screen.getByRole("button", { name: "blue" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "M" }));
  fireEvent.click(screen.getByRole("button", { name: /add to bag/i }));
  await waitFor(() => expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: "add-to-bag", payload: expect.objectContaining({ size: "M", variantId: "black-m" }),
  })));

  fireEvent.click(red);
  expect(screen.queryByRole("button", { name: "red" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "black" })).toBeInTheDocument();
  expect(screen.getByText("₹200")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "red" })).toHaveAttribute("src", "https://example.com/red.jpg");
  expect(screen.getByRole("button", { name: "L" })).toBeEnabled();
  expect(screen.getByRole("button", { name: "XL (out of stock)" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /add to bag/i }));
  expect(screen.getByText("Please select a size")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "black" }));
  expect(screen.queryByRole("button", { name: "black" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "red" })).toBeInTheDocument();
});

test("an unavailable variant cannot be added but another variant can be selected", async () => {
  const dispatch = jest.fn((action) => action.type === "fetch-product"
    ? Promise.resolve({ type: "product/fulfilled", meta: { requestId: "request", requestStatus: "fulfilled" }, payload: product })
    : { unwrap: () => Promise.resolve() });
  useDispatch.mockReturnValue(dispatch);
  useSelector.mockImplementation((selector) => selector({
    product: { isLoading: false, productItem: {} }, user: { currentUser: null },
  }));
  request.get.mockImplementation((url) => Promise.resolve({ data: url.includes("/related/")
    ? { SimilarBrandProduct: [], SimilarCategoryProducts: [], SimilarColorProduct: [] }
    : { allReviews: [] } }));
  render(<MemoryRouter initialEntries={["/men/brand/shirt/product/buy"]}><ProductDetails /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "blue" }));
  expect(screen.getByRole("button", { name: /^out of stock$/i })).toBeDisabled();
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "add-to-bag" }));
  fireEvent.click(screen.getByRole("button", { name: "red" }));
  expect(screen.queryByRole("button", { name: /^out of stock$/i })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /add to bag/i })).toBeEnabled();
});

test("shows the product as out of stock when every variant is unavailable", async () => {
  const unavailable = {
    ...product,
    variants: product.variants.map((variant) => ({
      ...variant, sizes: variant.sizes.map((entry) => ({ ...entry, available: false })),
    })),
  };
  useDispatch.mockReturnValue(jest.fn(() => Promise.resolve({
    type: "product/fulfilled", meta: { requestId: "request", requestStatus: "fulfilled" }, payload: unavailable,
  })));
  useSelector.mockImplementation((selector) => selector({
    product: { isLoading: false, productItem: {} }, user: { currentUser: null },
  }));
  request.get.mockImplementation((url) => Promise.resolve({ data: url.includes("/related/")
    ? { SimilarBrandProduct: [], SimilarCategoryProducts: [], SimilarColorProduct: [] }
    : { allReviews: [] } }));
  render(<MemoryRouter initialEntries={["/men/brand/shirt/product/buy"]}><ProductDetails /></MemoryRouter>);
  expect(await screen.findByRole("button", { name: /^out of stock$/i })).toBeDisabled();
  expect(screen.getByRole("button", { name: "M (out of stock)" })).toBeDisabled();
});

test("hides More Colors when there is no other variant", async () => {
  const singleColorProduct = { ...product, variants: [product.variants[0]] };
  useDispatch.mockReturnValue(jest.fn(() => Promise.resolve({
    type: "product/fulfilled",
    meta: { requestId: "request", requestStatus: "fulfilled" },
    payload: singleColorProduct,
  })));
  useSelector.mockImplementation((selector) => selector({
    product: { isLoading: false, productItem: {} }, user: { currentUser: null },
  }));
  request.get.mockImplementation((url) => Promise.resolve({ data: url.includes("/related/")
    ? { SimilarBrandProduct: [], SimilarCategoryProducts: [], SimilarColorProduct: [] }
    : { allReviews: [] } }));

  render(
    <MemoryRouter initialEntries={["/men/brand/shirt/product/buy"]}>
      <ProductDetails />
    </MemoryRouter>
  );
  await screen.findByRole("button", { name: "M" });
  expect(screen.queryByText("More Colors")).not.toBeInTheDocument();
});
