import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
// import { BaseURL } from "../../../utils/baseUrl";
// import axios from "axios";

import * as api from "../../api";
const initialState = {
  cartItems: [],
  cartItem: {},
  isLoading: true,
  isError: false,
  message: "",
};

export const fetchCartItems = createAsyncThunk("cart/getCart", async (_, { rejectWithValue }) => {
  try {
    const response = await api.getCartItems();
    return response?.data;
  } catch (error) {
    return rejectWithValue(error.response?.data?.message || error.message || "Unable to load your bag");
  }
  // return axios
  //   .get("http://localhost:8080/api/carts")
  //   .then((response) => response?.data?.cart.items);
});

export const removeCartItem = createAsyncThunk(
  "cart/delete",
  async ({ productId, toast }, { dispatch, rejectWithValue }) => {
    try {
      const response = await api.removeCartItem(productId);
      if (response) {
        toast("Removed item from Bag", {
          position: "top-right",
          autoClose: 2000,
          hideProgressBar: true,
          closeOnClick: true,
          pauseOnHover: false,
          draggable: true,
          progress: undefined,
          theme: "colored",
          icon: () => (
            <img
              src={response?.data?.deletedProduct?.productId?.images?.[0]?.url}
              alt=""
              style={{ height: "30px", width: "30px", objectFit: "center" }}
            />
          ),
        });

        dispatch(fetchCartItems());
        return response?.data;
      }
    } catch (error) {
      const message = error.response?.data?.message || "Unable to remove item from your cart";
      toast(message, { type: "error" });
      return rejectWithValue(message);
    }
  }
);

export const addItemToBag = createAsyncThunk(
  "cart/addToCart",
  async ({ productId, size, variantId, toast }, { dispatch, rejectWithValue }) => {
    try {
      const response = await api.addItemToCart({ productId, size, variantId });

      if (response)
        toast("Added to bag", {
          position: "top-right",
          autoClose: 2000,
          hideProgressBar: true,
          closeOnClick: true,
          pauseOnHover: false,
          draggable: true,
          progress: undefined,
          theme: "colored",
        });
      if (response?.data) {
        dispatch(fetchCartItems());
      }
      return response?.data;
    } catch (error) {
      const message = error.response?.data?.message || error.message || "Unable to add item to your cart";
      toast(message, { type: "error" });
      return rejectWithValue(message);
    }
  }
);

export const updateSizeAndQuantityOfProductInBag = createAsyncThunk(
  "carts/update",
  async ({ productId, selectedSize, selectedVariantId, productGId, productQnt }, { rejectWithValue }) => {
    try {
      await api.updateSizeAndQuantity({
        productId,
        selectedSize,
        selectedVariantId,
        productGId,
        productQnt,
      });
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || "Unable to update your cart");
    }
  }
);

// export const updateSize = createAsyncThunk();
const cartSlice = createSlice({
  name: "cart",
  initialState,
  extraReducers: (builder) => {
    builder.addCase(fetchCartItems.pending, (state) => {
      state.isLoading = true;
    });
    builder.addCase(fetchCartItems.fulfilled, (state, action) => {
      state.isLoading = false;
      state.cartItems = action.payload;
      state.isError = "";
    });
    builder.addCase(fetchCartItems.rejected, (state, action) => {
      state.isLoading = false;
      state.cartItems = [];
      state.isError = true;
      state.message = action.payload || action.error.message;
    });

    builder.addCase(removeCartItem.pending, (state) => {
      state.isLoading = true;
    });
    builder.addCase(removeCartItem.fulfilled, (state, action) => {
      state.isLoading = false;
      state.cartItem = action.payload;
      state.isError = "";
    });
    builder.addCase(removeCartItem.rejected, (state, action) => {
      state.isLoading = false;
      state.cartItem = {};
      state.isError = true;
      state.message = action.error.message;
    });
  },
});

// const cartItemSlice = createSlice({
//   name: "cartItem",
//   initialState,
// });
export default cartSlice.reducer;
