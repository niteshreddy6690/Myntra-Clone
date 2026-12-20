import React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import "@testing-library/jest-dom";
import { MemoryRouter } from "react-router-dom";
import CartCmp from "./CartCmp";

const products = {
  cart: {
    items: [{
      _id: "line",
      size: "M",
      quantity: 1,
      productId: {
        _id: "product",
        gender: "men",
        brand: "Brand",
        name: "Shirt",
        description: "Shirt",
        variants: [],
      },
    }],
  },
};

const renderCart = (onApplyCoupon, cartProducts = products, prices = {}, handlers = {}) => render(
  <MemoryRouter>
    <CartCmp
      products={cartProducts}
      prices={{ actualTotal: 100, discountedMRP: 0, totalMRP: 100, ...prices }}
      onApplyCoupon={onApplyCoupon}
      onRemoveCoupon={jest.fn()}
      onSelectionChange={handlers.onSelectionChange || jest.fn()}
      onBulkAction={handlers.onBulkAction || jest.fn()}
    />
  </MemoryRouter>
);

test("coupon dialog shows errors and applies a corrected code", async () => {
  const apply = jest.fn()
    .mockResolvedValueOnce("Invalid coupon")
    .mockResolvedValueOnce("");
  renderCart(apply);

  fireEvent.click(screen.getByRole("button", { name: /apply coupon/i }));
  const dialog = screen.getByRole("dialog", { name: /apply coupon/i });
  const input = within(dialog).getByLabelText("Coupon code");
  const submit = within(dialog).getByRole("button", { name: /apply coupon/i });
  expect(submit).toBeDisabled();
  fireEvent.change(input, { target: { value: "invalid" } });
  fireEvent.click(submit);
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Invalid coupon");
  expect(input).toHaveAttribute("aria-invalid", "true");

  fireEvent.change(input, { target: { value: "valid" } });
  expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
  fireEvent.submit(input.closest("form"));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(apply.mock.calls).toEqual([["INVALID"], ["VALID"]]);
});

test("coupon dialog can be closed with Escape", async () => {
  renderCart(jest.fn());
  const trigger = screen.getByRole("button", { name: /apply coupon/i });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: /apply coupon/i });
  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(trigger).toHaveFocus();
});

test("guest shoppers are prompted to log in rather than apply a coupon", () => {
  renderCart(jest.fn(), { cart: { ...products.cart, guest: true } });
  expect(screen.getByText("Log in to apply a coupon.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /apply coupon/i })).not.toBeInTheDocument();
});

test("shows unavailable items and blocks checkout on quote errors", () => {
  const unavailable = { ...products.cart.items[0], available: false };
  renderCart(jest.fn(), { cart: { items: [unavailable] } }, { quoteError: "This size is out of stock" });
  expect(screen.getByText("Out of stock")).toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent("This size is out of stock");
  expect(screen.getByRole("button", { name: /place order/i })).toBeDisabled();
  expect(screen.getByRole("checkbox", { name: /select shirt/i })).toBeChecked();
});

test("selection and bulk actions use only selected bag lines", () => {
  const first = products.cart.items[0];
  const second = { ...first, _id: "line-2", size: "L", selected: false };
  const onSelectionChange = jest.fn();
  const onBulkAction = jest.fn();
  renderCart(jest.fn(), { cart: { items: [first, second] } }, {}, { onSelectionChange, onBulkAction });
  const selectAll = screen.getByRole("checkbox", { name: /1\/2 items selected/i });
  expect(selectAll).toBePartiallyChecked();
  fireEvent.click(selectAll);
  expect(onSelectionChange).toHaveBeenCalledWith(["line", "line-2"], true);
  fireEvent.click(screen.getByRole("checkbox", { name: /select shirt, size m/i }));
  expect(onSelectionChange).toHaveBeenCalledWith(["line"], false);
  fireEvent.click(screen.getByRole("button", { name: /^remove$/i }));
  fireEvent.click(screen.getByRole("button", { name: /move to wishlist/i }));
  expect(onBulkAction.mock.calls).toEqual([[["line"], "remove"], [["line"], "wishlist"]]);
});

test("empty selection and locked checkout prevent bag actions", () => {
  const item = { ...products.cart.items[0], selected: false };
  const { rerender } = renderCart(jest.fn(), { cart: { items: [item] } });
  expect(screen.getByRole("button", { name: /place order/i })).toBeDisabled();
  expect(screen.getByRole("button", { name: /^remove$/i })).toBeDisabled();
  rerender(<MemoryRouter><CartCmp products={{ cart: { items: [item], status: "checkout" } }}
    prices={{}} onSelectionChange={jest.fn()} onBulkAction={jest.fn()} /></MemoryRouter>);
  expect(screen.getByRole("checkbox", { name: /select shirt/i })).toBeDisabled();
  expect(screen.getByRole("button", { name: /move to wishlist/i })).toBeDisabled();
});

test("does not label a guest item out of stock when only the requested quantity is unavailable", () => {
  const item = { ...products.cart.items[0], available: false, outOfStock: false };
  renderCart(jest.fn(), { cart: { items: [item], guest: true } });
  expect(screen.queryByText("Out of stock")).not.toBeInTheDocument();
});
