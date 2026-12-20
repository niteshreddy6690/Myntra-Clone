import { addItemToCart } from "./api";
import { request } from "../api/axios";
import { addGuestItem, isSignedIn, readGuestCart } from "../utils/guestCart";

jest.mock("../api/axios", () => ({ request: { post: jest.fn() } }));
jest.mock("../utils/guestCart", () => ({
  addGuestItem: jest.fn(), clearGuestCart: jest.fn(), forgetGuestLines: jest.fn(),
  isSignedIn: jest.fn(), readGuestCart: jest.fn(), removeGuestItem: jest.fn(), updateGuestItem: jest.fn(),
}));

beforeEach(() => {
  jest.clearAllMocks();
  isSignedIn.mockReturnValue(false);
  readGuestCart.mockReturnValue([]);
});

test("does not add an unavailable guest item when stock changed", async () => {
  request.post.mockResolvedValue({ data: { cart: { items: [{ available: false }] }, removed: [], quoteError: "Out of stock" } });
  await expect(addItemToCart({ productId: "p", size: "M", variantId: "v" })).rejects.toThrow("out of stock");
  expect(addGuestItem).not.toHaveBeenCalled();
});

test("validates the combined quantity before adding a guest item", async () => {
  readGuestCart.mockReturnValue([{ productId: "p", size: "M", variantId: "v", quantity: 2 }]);
  request.post.mockResolvedValue({ data: { cart: { items: [{ available: true }] }, removed: [], quoteError: "Order total must be at least INR 1" } });
  await addItemToCart({ productId: "p", size: "M", variantId: "v" });
  expect(request.post).toHaveBeenCalledWith("/carts/guest", {
    items: [{ productId: "p", size: "M", variantId: "v", quantity: 3 }],
  });
  expect(addGuestItem).toHaveBeenCalledWith("p", "M", "v");
});
