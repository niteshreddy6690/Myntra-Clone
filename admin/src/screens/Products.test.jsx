import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Products from "./Products";
import { request } from "../utils/api/axios";

jest.mock("../utils/api/axios", () => ({
  request: { get: jest.fn(), delete: jest.fn() },
}));

const products = [
  { _id: "first", brand: "Brand", name: "Shirt", gender: "men", categories: { name: "Tops" }, displayPrice: 100, inStock: true },
  { _id: "second", brand: "Other", name: "Dress", gender: "women", categories: { name: "Dresses" }, displayPrice: 200, inStock: false },
];

const Destination = () => {
  const location = useLocation();
  return <div data-testid="destination">{location.pathname}{location.search}</div>;
};

const renderProducts = () => render(
  <MemoryRouter initialEntries={["/products"]}>
    <Routes>
      <Route path="/products" element={<Products />} />
      <Route path="/product/:id" element={<Destination />} />
      <Route path="/inventory" element={<Destination />} />
    </Routes>
  </MemoryRouter>
);

beforeEach(() => {
  jest.clearAllMocks();
  request.get.mockResolvedValue({ data: products });
});

test("clicking a row opens its product details and exposes a keyboard-accessible link", async () => {
  renderProducts();
  const link = await screen.findByRole("link", { name: "Brand" });
  expect(link).toHaveAttribute("href", "/product/first");
  fireEvent.click(within(link.closest("tr")).getByText("Tops"));
  expect(screen.getByTestId("destination")).toHaveTextContent("/product/first");
});

test("variant action opens inventory instead of the product", async () => {
  renderProducts();
  fireEvent.click(await screen.findByRole("link", { name: "Manage variants for Brand Shirt" }));
  expect(screen.getByTestId("destination")).toHaveTextContent("/inventory?product=first");
});

test("delete action does not navigate and filters still narrow the list", async () => {
  request.delete.mockResolvedValue({});
  renderProducts();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Brand Shirt" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
  expect(request.delete).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete permanently" }));
  await waitFor(() => expect(request.delete).toHaveBeenCalledWith("/products/first"));
  expect(screen.queryByTestId("destination")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Search products"), { target: { value: "Dress" } });
  expect(screen.queryByRole("link", { name: "Brand" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Other" })).toBeInTheDocument();
});

test("cancelling the second deletion confirmation leaves the product untouched", async () => {
  renderProducts();
  fireEvent.click(await screen.findByRole("button", { name: "Delete Brand Shirt" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
  expect(request.delete).not.toHaveBeenCalled();
  expect(screen.getByRole("link", { name: "Brand" })).toBeInTheDocument();
});
