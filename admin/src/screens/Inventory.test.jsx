import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import Inventory from "./Inventory";
import { request } from "../utils/api/axios";

jest.mock("../utils/api/axios", () => ({
  request: { get: jest.fn(), put: jest.fn(), post: jest.fn() },
}));
jest.mock("../utils/uploadCatalogImage", () => ({ uploadCatalogImage: jest.fn() }));

const product = { _id: "product", brand: "Brand", name: "Shirt", gender: "Men" };
const variant = {
  _id: "variant", color: "red", isActive: true,
  images: [{ url: "https://example.com/red.jpg", name: "red.jpg", blurHashUrl: "hash" }],
  sizes: [
    { _id: "small", size: "S", sku: "RED-S", barcode: "123", fitDetails: "Slim", mrpMinor: 2000, sellingPriceMinor: 1000, onHand: 5, reserved: 5, isActive: true },
    { _id: "medium", size: "M", sku: "RED-M", mrpMinor: 2000, sellingPriceMinor: 1000, onHand: 4, reserved: 0, isActive: false },
  ],
};

beforeEach(() => {
  request.get.mockImplementation((url) => Promise.resolve({ data: url === "/products" ? [product] : [variant] }));
  request.put.mockResolvedValue({ data: {} });
});

const renderInventory = () => render(
  <MemoryRouter initialEntries={["/inventory?product=product"]}>
    <Inventory />
  </MemoryRouter>
);

test("stock and visibility are shown independently and identify size actions", async () => {
  renderInventory();
  const small = (await screen.findByText("RED-S")).closest("tr");
  expect(within(small).getByText("Out of stock")).toBeInTheDocument();
  expect(within(small).getByText("Size visible")).toBeInTheDocument();
  expect(within(small).getByText("0 unreserved")).toBeInTheDocument();
  const medium = screen.getByText("RED-M").closest("tr");
  expect(within(medium).getByText("In stock")).toBeInTheDocument();
  expect(within(medium).getByText("Size hidden")).toBeInTheDocument();
  fireEvent.click(within(medium).getByRole("button", { name: "Show red size M" }));
  await waitFor(() => expect(request.put).toHaveBeenCalledWith("/variants/sizes/medium", { isActive: true }));
});

test("variant and size out-of-stock controls are reversible and independent", async () => {
  const updated = JSON.parse(JSON.stringify(variant));
  request.get.mockImplementation((url) => Promise.resolve({ data: url === "/products" ? [product] : [{ ...updated }] }));
  request.put.mockImplementation(async (url, body) => {
    if (url === "/variants/variant") Object.assign(updated, body);
    if (url === "/variants/sizes/medium") Object.assign(updated.sizes[1], body);
    return { data: {} };
  });
  renderInventory();
  fireEvent.click(await screen.findByRole("button", { name: "Set out of stock for red variant" }));
  await screen.findByRole("button", { name: "Resume sales for red variant" });
  expect(request.put).toHaveBeenCalledWith("/variants/variant", { salesPaused: true });
  expect(screen.getAllByText("Out of stock (variant)")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Set out of stock for red size M" }));
  await screen.findByRole("button", { name: "Resume sales for red size M" });
  expect(request.put).toHaveBeenCalledWith("/variants/sizes/medium", { salesPaused: true });
  fireEvent.click(screen.getByRole("button", { name: "Resume sales for red variant" }));
  await screen.findByRole("button", { name: "Set out of stock for red variant" });
  const medium = screen.getByText("RED-M").closest("tr");
  expect(within(medium).getByText("Out of stock (manual)")).toBeInTheDocument();
  expect(within(medium).getByText("Size hidden")).toBeInTheDocument();
  expect(within(medium).getByText("4 unreserved")).toBeInTheDocument();
  fireEvent.click(within(medium).getByRole("button", { name: "Resume sales for red size M" }));
  await waitFor(() => expect(request.put).toHaveBeenCalledWith("/variants/sizes/medium", { salesPaused: false }));
});

test("edits size details including clearing the barcode and zero prices", async () => {
  renderInventory();
  fireEvent.click(await screen.findByRole("button", { name: "Edit red size S" }));
  fireEvent.change(screen.getByLabelText(/Barcode/), { target: { value: "" } });
  fireEvent.change(screen.getByLabelText("MRP (₹)"), { target: { value: "0" } });
  fireEvent.change(screen.getByLabelText("Selling price (₹)"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "Save size" }));
  await waitFor(() => expect(request.put).toHaveBeenCalledWith("/variants/sizes/small", {
    size: "S", sku: "RED-S", barcode: "", fitDetails: "Slim", mrpMinor: 0, sellingPriceMinor: 0,
  }));
});

test("edits a color while preserving existing image metadata", async () => {
  renderInventory();
  fireEvent.click(await screen.findByRole("button", { name: "Edit red variant" }));
  const dialog = screen.getByRole("dialog", { name: "Edit variant: red" });
  fireEvent.change(within(dialog).getByLabelText("Color"), { target: { value: "maroon" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save variant" }));
  await waitFor(() => expect(request.put).toHaveBeenCalledWith("/variants/variant", {
    color: "maroon", images: variant.images,
  }));
});
