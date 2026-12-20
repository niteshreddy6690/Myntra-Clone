import LocalStorageService from "../api/localStorage";

// A bag kept in this browser until the shopper signs in; then it is merged into their account cart.
const KEY = "guestCart";
const MAX_QTY = 10;

export const isSignedIn = () => Boolean(LocalStorageService.getAccessToken());

export const lineId = (productId, size, variantId) =>
  `g-${productId}-${size}${variantId ? `-${variantId}` : ""}`;

export const readGuestCart = () => {
  try {
    const items = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(items) ? items.filter((i) => i && i.productId && i.size && i.quantity > 0) : [];
  } catch {
    return [];
  }
};

const write = (items) => {
  if (items.length) localStorage.setItem(KEY, JSON.stringify(items));
  else localStorage.removeItem(KEY);
};

export const clearGuestCart = () => localStorage.removeItem(KEY);

export const addGuestItem = (productId, size, variantId, quantity = 1) => {
  const items = readGuestCart();
  const existing = items.find((i) => i.productId === productId &&
    i.size === size && i.variantId === variantId);
  if (existing) existing.quantity = Math.min(MAX_QTY, existing.quantity + quantity);
  else items.push({ productId, size, variantId, quantity: Math.min(MAX_QTY, quantity) });
  write(items);
};

export const removeGuestItem = (id) => write(readGuestCart()
  .filter((i) => lineId(i.productId, i.size, i.variantId) !== id));

export const setGuestSelection = (ids, selected) => {
  const items = readGuestCart();
  const requested = new Set(ids);
  const matches = items.filter((item) => requested.has(lineId(item.productId, item.size, item.variantId)));
  if (matches.length !== requested.size) throw new Error("An item is no longer in your bag");
  matches.forEach((item) => { item.selected = selected; });
  write(items);
};

export const removeGuestItems = (ids) => {
  const items = readGuestCart();
  const requested = new Set(ids);
  const remaining = items.filter((item) => !requested.has(lineId(item.productId, item.size, item.variantId)));
  if (items.length - remaining.length !== requested.size) throw new Error("An item is no longer in your bag");
  write(remaining);
};

export const forgetGuestLines = (ids) => {
  if (ids && ids.length) write(readGuestCart()
    .filter((i) => !ids.includes(lineId(i.productId, i.size, i.variantId))));
};

// Changes size and/or quantity of one line; a size that already exists is combined into that line.
export const updateGuestItem = (id, { size, variantId, quantity }) => {
  const items = readGuestCart();
  const line = items.find((i) => lineId(i.productId, i.size, i.variantId) === id);
  if (!line) return;
  if (quantity) line.quantity = Math.min(MAX_QTY, Number(quantity));
  if (size && (size !== line.size || variantId !== line.variantId)) {
    const targetVariantId = variantId || line.variantId;
    const twin = items.find((i) => i !== line && i.productId === line.productId &&
      i.size === size && i.variantId === targetVariantId);
    if (twin) {
      twin.quantity = Math.min(MAX_QTY, twin.quantity + line.quantity);
      items.splice(items.indexOf(line), 1);
    } else {
      line.size = size;
      line.variantId = targetVariantId;
    }
  }
  write(items);
};
