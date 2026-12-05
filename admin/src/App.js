import { BrowserRouter as Router, Navigate, Route, Routes } from "react-router-dom";
import "./ui/theme.css";
import AppShell, { RequireAdmin, useTheme } from "./ui/AppShell";
import { PageHeader } from "./ui/kit";
import Login from "./screens/Login";
import Dashboard from "./screens/Dashboard";
import Orders from "./screens/Orders";
import Customers from "./screens/Customers";
import Products from "./screens/Products";
import Product from "./pages/product/Product";
import NewProduct from "./pages/newProduct/NewProduct";
import CreateCategory from "./pages/CreateCategory/CreateCategory.jsx";
import {
  Inventory, Promotions, Coupons, Returns, Refunds, Collections,
} from "./pages/commerce/Commerce";

// Older screens keep their own forms; the wrapper gives them the console's colours and spacing.
const Legacy = ({ title, description, children }) => (
  <>
    <PageHeader title={title} description={description} />
    <div className="legacy-page">{children}</div>
  </>
);

function App() {
  const { theme, toggle } = useTheme();
  return (
    <Router>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<RequireAdmin><AppShell theme={theme} toggleTheme={toggle} /></RequireAdmin>}>
          <Route index element={<Dashboard />} />
          <Route path="orders" element={<Orders />} />
          <Route path="returns" element={<Legacy title="Returns" description="Approve, reject and receive return requests."><Returns /></Legacy>} />
          <Route path="refunds" element={<Legacy title="Refunds" description="Refunds sent to Razorpay. Retry the ones that failed."><Refunds /></Legacy>} />
          <Route path="products" element={<Products />} />
          <Route path="products/new" element={<Legacy title="Add product"><NewProduct /></Legacy>} />
          <Route path="product/:productId" element={<Legacy title="Edit product"><Product /></Legacy>} />
          <Route path="inventory" element={<Legacy title="Inventory" description="Sizes, prices and stock for each product."><Inventory /></Legacy>} />
          <Route path="categories" element={<Legacy title="Categories"><CreateCategory /></Legacy>} />
          <Route path="listing-pages" element={<Legacy title="Listing pages" description="Saved filters behind store URLs such as /men-tshirts."><Collections /></Legacy>} />
          <Route path="promotions" element={<Legacy title="Sales" description="Scheduled discounts on products or categories."><Promotions /></Legacy>} />
          <Route path="coupons" element={<Legacy title="Coupons"><Coupons /></Legacy>} />
          <Route path="customers" element={<Customers />} />
          <Route path="newproduct" element={<Navigate to="/products/new" replace />} />
          <Route path="category" element={<Navigate to="/categories" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;
