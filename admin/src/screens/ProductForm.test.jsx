import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import ProductForm from "./ProductForm";
import { request } from "../utils/api/axios";

jest.mock("../utils/api/axios", () => ({
  request: { get: jest.fn(), delete: jest.fn() },
}));

const product = { _id: "product", name: "Shirt", brand: "Brand", gender: "men",
  categories: "507f1f77bcf86cd799439019", updatedAt: "2026-01-01T00:00:00.000Z" };
const variants = [{
  _id: "red", color: "red", isActive: true, updatedAt: "2026-01-01T00:00:00.000Z", images: [{ url: "https://example.com/red.jpg" }],
  sizes: [{ _id: "m", size: "M", sku: "RED-M", mrpMinor: 2000, sellingPriceMinor: 1000,
    onHand: 5, reserved: 2, isActive: true, updatedAt: "2026-01-01T00:00:00.000Z" }],
}];

beforeEach(() => {
  jest.clearAllMocks();
  request.get.mockImplementation((url) => {
    if (url === "/products/find/product") return Promise.resolve({ data: product });
    if (url === "/variants/product/product") return Promise.resolve({ data: variants });
    return Promise.resolve({ data: [] });
  });
  request.delete.mockResolvedValue({});
});

const renderForm = () => render(
  <MemoryRouter initialEntries={["/product/product"]}>
    <Routes>
      <Route path="/product/:productId" element={<ProductForm />} />
      <Route path="/products" element={<div>Product list</div>} />
      <Route path="/inventory" element={<div>Inventory page</div>} />
    </Routes>
  </MemoryRouter>
);

test("loads variants, sizes and stock with a link to inventory", async () => {
  renderForm();
  const panel = await screen.findByRole("complementary", { name: "Product variants" });
  expect(await screen.findByText("RED-M")).toBeInTheDocument();
  expect(within(panel).getByText("3 unreserved")).toBeInTheDocument();
  expect(within(panel).getByRole("link", { name: "Add variants or sizes in Inventory" }))
    .toHaveAttribute("href", "/inventory?product=product");
});

test("shows variant load errors and can retry", async () => {
  request.get.mockImplementation((url) => {
    if (url === "/products/find/product") return Promise.resolve({ data: product });
    if (url === "/variants/product/product") return Promise.reject(new Error("network"));
    return Promise.resolve({ data: [] });
  });
  renderForm();
  const panel = await screen.findByRole("complementary", { name: "Product variants" });
  expect(await within(panel).findByRole("alert")).toHaveTextContent("Can't reach the server");
  request.get.mockImplementation((url) => Promise.resolve({ data: url === "/variants/product/product" ? variants : [] }));
  fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
  expect(request.get).toHaveBeenLastCalledWith("/variants/product/product");
  expect((await request.get.mock.results[request.get.mock.results.length - 1].value).data).toEqual(variants);
  expect(await screen.findByText("RED-M")).toBeInTheDocument();
});

test("product deletion requires both confirmations", async () => {
  renderForm();
  fireEvent.click(await screen.findByRole("button", { name: "Delete product" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(request.delete).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Delete product" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete permanently" }));
  await waitFor(() => expect(request.delete).toHaveBeenCalledWith("/products/product"));
  expect(await screen.findByText("Product list")).toBeInTheDocument();
});
