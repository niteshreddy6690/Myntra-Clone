import { useEffect, useState } from "react";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import SpaceDashboardOutlined from "@mui/icons-material/SpaceDashboardOutlined";
import ReceiptLongOutlined from "@mui/icons-material/ReceiptLongOutlined";
import AssignmentReturnOutlined from "@mui/icons-material/AssignmentReturnOutlined";
import CurrencyRupeeOutlined from "@mui/icons-material/CurrencyRupeeOutlined";
import CheckroomOutlined from "@mui/icons-material/CheckroomOutlined";
import Inventory2Outlined from "@mui/icons-material/Inventory2Outlined";
import AccountTreeOutlined from "@mui/icons-material/AccountTreeOutlined";
import ViewListOutlined from "@mui/icons-material/ViewListOutlined";
import LocalOfferOutlined from "@mui/icons-material/LocalOfferOutlined";
import ConfirmationNumberOutlined from "@mui/icons-material/ConfirmationNumberOutlined";
import PeopleOutlined from "@mui/icons-material/PeopleOutlined";
import DarkModeOutlined from "@mui/icons-material/DarkModeOutlined";
import LightModeOutlined from "@mui/icons-material/LightModeOutlined";
import MenuOutlined from "@mui/icons-material/MenuOutlined";
import { getSession, signOut } from "./kit";

// Icons are chosen to match what each page manages (a clothes hanger for products, a rupee for refunds).
const NAV = [
  { title: "Overview", links: [{ to: "/", label: "Dashboard", icon: SpaceDashboardOutlined, end: true }] },
  { title: "Orders", links: [
    { to: "/orders", label: "Orders", icon: ReceiptLongOutlined },
    { to: "/returns", label: "Returns", icon: AssignmentReturnOutlined },
    { to: "/refunds", label: "Refunds", icon: CurrencyRupeeOutlined },
  ] },
  { title: "Catalog", links: [
    { to: "/products", label: "Products", icon: CheckroomOutlined },
    { to: "/inventory", label: "Inventory", icon: Inventory2Outlined },
    { to: "/categories", label: "Categories", icon: AccountTreeOutlined },
    { to: "/listing-pages", label: "Listing pages", icon: ViewListOutlined },
  ] },
  { title: "Marketing", links: [
    { to: "/promotions", label: "Sales", icon: LocalOfferOutlined },
    { to: "/coupons", label: "Coupons", icon: ConfirmationNumberOutlined },
  ] },
  { title: "People", links: [{ to: "/customers", label: "Customers", icon: PeopleOutlined }] },
];

const THEME_KEY = "adminTheme";
const initialTheme = () => window.localStorage.getItem(THEME_KEY) ||
  (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

export const useTheme = () => {
  const [theme, setTheme] = useState(initialTheme);
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);
  const toggle = () => setTheme((current) => {
    const next = current === "dark" ? "light" : "dark";
    window.localStorage.setItem(THEME_KEY, next);
    return next;
  });
  return { theme, toggle };
};

export const ThemeToggle = ({ theme, toggle }) => (
  <button type="button" className="btn btn-quiet icon-btn" onClick={toggle}
    aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>
    {theme === "dark" ? <LightModeOutlined aria-hidden="true" /> : <DarkModeOutlined aria-hidden="true" />}
  </button>
);

// Only signed-in admins see the console; everyone else is sent to the login screen.
export const RequireAdmin = ({ children }) => {
  const location = useLocation();
  const session = getSession();
  if (!session || session.role !== "ADMIN") {
    return <Navigate to="/login" replace state={{ from: location.pathname, denied: Boolean(session) }} />;
  }
  return children;
};

const AppShell = ({ theme, toggleTheme }) => {
  const [navOpen, setNavOpen] = useState(false);
  const location = useLocation();
  const adminName = window.localStorage.getItem("adminName") || "Admin";

  useEffect(() => { setNavOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!navOpen) return undefined;
    const onKey = (event) => { if (event.key === "Escape") setNavOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const logout = async () => {
    try {
      await signOut();
    } catch (error) {
      console.error("Could not revoke the admin session:", error);
    } finally {
      window.location.reload();
    }
  };

  return (
    <div className="shell">
      {navOpen ? <button type="button" className="nav-scrim" aria-label="Close menu" onClick={() => setNavOpen(false)} /> : null}
      <nav className={`shell-nav${navOpen ? " open" : ""}`} aria-label="Main">
        <div className="nav-top">
          <NavLink to="/" className="shell-brand">
            <strong>Mntra Clone</strong>
            <span>Admin</span>
          </NavLink>
          <button type="button" className="btn btn-quiet btn-sm nav-close" onClick={() => setNavOpen(false)}>Close</button>
        </div>
        {NAV.map((group) => (
          <div className="nav-group" key={group.title}>
            <h2>{group.title}</h2>
            {group.links.map(({ to, label, icon: Icon, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                <Icon aria-hidden="true" />
                {label}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="shell-main">
        <header className="topbar">
          <button type="button" className="btn btn-quiet icon-btn menu-button" aria-label="Open menu"
            aria-expanded={navOpen} onClick={() => setNavOpen(true)}>
            <MenuOutlined aria-hidden="true" />
          </button>
          <div className="topbar-spacer" />
          <ThemeToggle theme={theme} toggle={toggleTheme} />
          <span className="hint" style={{ margin: 0 }}>{`Signed in as ${adminName}`}</span>
          <button type="button" className="btn btn-sm" onClick={logout}>Log out</button>
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AppShell;
