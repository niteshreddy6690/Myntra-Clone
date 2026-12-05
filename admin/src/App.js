import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import "./ui/theme.css";
import AppShell, { RequireAdmin, useTheme } from "./ui/AppShell";
import Login from "./screens/Login";
import Dashboard from "./screens/Dashboard";
import Orders from "./screens/Orders";
import Customers from "./screens/Customers";
import Products from "./screens/Products";
import ProductForm from "./screens/ProductForm";
import Categories from "./screens/Categories";
import Inventory from "./screens/Inventory";
import ListingPages from "./screens/ListingPages";
import { Coupons, Sales } from "./screens/Discounts";
import { Refunds, Returns } from "./screens/Service";

function App() {
  const { theme, toggle } = useTheme();
  return (
    <Router>
      <Routes>
        <Route path="/login" element={<Login theme={theme} toggleTheme={toggle} />} />
        <Route element={<RequireAdmin><AppShell theme={theme} toggleTheme={toggle} /></RequireAdmin>}>
          <Route index element={<Dashboard />} />
          <Route path="orders" element={<Orders />} />
          <Route path="returns" element={<Returns />} />
          <Route path="refunds" element={<Refunds />} />
          <Route path="products" element={<Products />} />
          <Route path="products/new" element={<ProductForm key="new" />} />
          <Route path="product/:productId" element={<ProductForm />} />
          <Route path="inventory" element={<Inventory />} />
          <Route path="categories" element={<Categories />} />
          <Route path="listing-pages" element={<ListingPages />} />
          <Route path="promotions" element={<Sales />} />
          <Route path="coupons" element={<Coupons />} />
          <Route path="customers" element={<Customers />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;
