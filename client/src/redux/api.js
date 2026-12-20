import { request } from "../api/axios";
import {
  addGuestItem, clearGuestCart, forgetGuestLines, isSignedIn, readGuestCart, removeGuestItem, removeGuestItems,
  setGuestSelection, updateGuestItem,
} from "../utils/guestCart";


// Cart API's. Signed-out shoppers get a bag stored in the browser and priced by the server.
export const getCartItems = async () => {
  if (isSignedIn()) return request.get("/carts");
  const response = await request.post("/carts/guest", { items: readGuestCart() });
  forgetGuestLines(response?.data?.removed);
  return response;
};
export const updateCartSelection = async (itemIds, selected) => {
  if (isSignedIn()) return request.post("/carts/selection", { itemIds, selected });
  setGuestSelection(itemIds, selected);
};
export const performCartAction = async (itemIds, action) => {
  if (isSignedIn()) return request.post("/carts/actions", { itemIds, action });
  if (action !== "remove") throw new Error("Log in to move items to your wishlist.");
  removeGuestItems(itemIds);
};
export const removeCartItem = async (productId) => {
  if (isSignedIn()) return request.post("/carts/delete", { productId });
  removeGuestItem(productId);
  return { data: { guest: true } };
};
export const addItemToCart = async ({ productId, size, variantId }) => {
  if (isSignedIn()) return request.post("/carts", { productId, size, variantId });
  const existing = readGuestCart().find((item) =>
    item.productId === productId && item.size === size && item.variantId === variantId);
  const quantity = Math.min(10, (existing?.quantity || 0) + 1);
  const response = await request.post("/carts/guest", { items: [{ productId, size, variantId, quantity }] });
  const [candidate] = response.data?.cart?.items || [];
  if (response.data?.removed?.length || candidate?.available === false) {
    throw new Error("This size is out of stock.");
  }
  if (candidate?.available !== true) throw new Error("Unable to validate stock. Please try again.");
  addGuestItem(productId, size, variantId);
  return { data: { guest: true } };
};
export const updateSizeAndQuantity = async ({ productId, selectedSize, selectedVariantId, productGId, productQnt }) => {
  if (isSignedIn()) return request.post("/carts/update", { productId, selectedSize, selectedVariantId, productGId, productQnt });
  updateGuestItem(productGId, { size: selectedSize, variantId: selectedVariantId, quantity: productQnt });
  return { data: { guest: true } };
};
// Moves the browser bag into the account after sign-in. Items stay local if the merge fails.
export const mergeGuestCart = async () => {
  const items = readGuestCart();
  if (!items.length) return null;
  const response = await request.post("/carts/merge", { items });
  clearGuestCart();
  return response.data;
};

// wishlist API's
export const getWishlistItems = () => request.get("/wishlist");
export const removeItemFromWishlist = ({ id }) =>request.delete(`/wishlist/${id}`);

// export const moveWishlistItemToCart=({productId,size})=>API.post("/carts")

// Product API
const ConstructURL =(category,selectedFilters)=>{
  const queryParams = new URLSearchParams();
  
  Object.entries(selectedFilters).forEach(([key, value]) => {
    if (value.length > 0 || Number.isInteger(value)) {
      if (Array.isArray(value)) {
        value.forEach((v) => queryParams.append(key, v));
      } else {
        queryParams.set(key, value);
      }
    }
    
  });

  const queryString = queryParams.toString();
  const baseRoute = `/products/${category}`;
 return queryString ? `${baseRoute}?${queryString}` : baseRoute;



}
export const getProdUctByCategory = async ({ category, selectedFilters }) =>{
  
 const ConstructedURL = await ConstructURL(category,selectedFilters)
 
const data =request.get(ConstructedURL);
return data
}

// getProdUctByID
export const getProductById = ({ id }) => request.get(`products/find/${id}`);


// user API
export const getUserById = ({ id }) => request.get(`user/${id}`);
export const logOutUser = ({ refreshToken }) =>request.post(`auth/logout`, { refreshToken });

// Address API's
export const getUserAddress = () => request.get(`address/`);
export const addNewAddress = ({ addAddress }) =>
  request.post("address/add", addAddress);

// Order API Calls
export const getOrder = () => request.get("/order/getOrders");
