const express = require("express");
const mongoose = require("mongoose");
const dotenv = require("dotenv");
const path = require("path");

const productRoute = require("./routes/product");
// const cartRoute = require("./routes/cart");
const cartRoutes = require("./routes/cartRoutes");
const authRoutes = require("./routes/authRouts");
const addressRoutes = require("./routes/addressRoute");
const wishlistRoutes = require("./routes/wishlistRouts");
const reviewRoutes = require("./routes/reviewRoute");
const protectedRoute = require("./routes/protected");
const userRoutes = require("./routes/userRoute");
const categoryRoutes = require("./routes/categoryRoute");
const paymentRoutes = require("./routes/payments.js");
const ordersRoutes = require("./routes/orderRoutes");
const brantRoutes = require("./routes/BrandRoutes");
const variantRoutes = require("./routes/variantRoutes");
const { promotionRoutes, couponRoutes } = require("./routes/discountRoutes");
const adminOrderRoutes = require("./routes/adminOrderRoutes");
const collectionRoutes = require("./routes/collectionRoutes");
const cors = require("cors");

const app = express();
dotenv.config({ path: path.join(__dirname, ".env") });
mongoose.set("strictQuery", true);

// app.use((req, res, next) => {
//   res.header("Access-Control-Allow-Origin", "*");
//   res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
//   res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
//   next();
// });

// app.use("*",cors());

// enable cors
// X-Total-Count lets admin tables show page counts.
app.use(cors({ exposedHeaders: ["X-Total-Count"] }));
app.options("*", cors({ exposedHeaders: ["X-Total-Count"] }));

app.post("/api/payment/webhook", express.raw({ type: "application/json" }), paymentRoutes.webhook);
app.use(express.json());

app.use("/api/products", productRoute);
app.use("/api/carts", cartRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/address", addressRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/review", reviewRoutes);
app.use("/api/protected", protectedRoute);
app.use("/api/user", userRoutes);
app.use("/api/address", addressRoutes);
app.use("/api/category", categoryRoutes);
app.use("/api/order", ordersRoutes);
app.use("/api/payment", paymentRoutes);
app.use("/api/brand", brantRoutes);
app.use("/api/variants", variantRoutes);
app.use("/api/promotions", promotionRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/admin", adminOrderRoutes);
app.use("/api/collections", collectionRoutes);

app.get("/", (req, res) => {
  res.send("hello user");
});

app.use((err, req, res, next) => {
  // Our own ApiErrors carry safe messages; log those, but only the name for anything unexpected.
  console.error(`Request failed: ${req.method} ${req.path} ->`,
    err.statusCode ? `${err.statusCode} ${err.message}` : err.name);
  if (res.headersSent) return next(err);
  if (err.name === "ValidationError") {
    const first = Object.values(err.errors || {})[0];
    return res.status(400).json({ message: first ? first.message : "Invalid data" });
  }
  if (err.name === "CastError") return res.status(400).json({ message: "Invalid identifier" });
  if (err.code === 11000) return res.status(409).json({ message: "A record with that value already exists" });
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    message: statusCode < 500 ? err.message : "Internal Server Error",
  });
});

const startServer = async () => {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is required. Configure Server/.env.");
    process.exitCode = 1;
    return;
  }

  try {
    await mongoose.connect(process.env.DATABASE_URL);
    await Promise.all([
      require("./models/Order").init(),
      require("./models/ProductVariant").init(),
      require("./models/ProductSize").init(),
      require("./models/StockMovement").init(),
      require("./models/Coupon").init(),
      require("./models/CouponUsage").init(),
      require("./models/Promotion").init(),
      require("./models/Refund").init(),
      require("./models/ReturnRequest").init(),
      require("./models/Product").init(),
      require("./models/Collection").init(),
    ]);
  } catch (err) {
    console.error(
      `MongoDB connection failed (${err.name}). Check DATABASE_URL, URL-encoded credentials, and Atlas network access.`
    );
    process.exitCode = 1;
    return;
  }

  console.log("Successfully connected to Data Base");
  if (process.env.KEY_ID && process.env.KEY_SECRET) {
    require("./services/checkoutServices").startCheckoutRecoveryWorker();
  } else {
    console.warn("Payment keys are not configured; checkout recovery worker is disabled.");
  }
  app.listen(process.env.PORT || 8080, () => {
    console.log("server is running on Port :", process.env.PORT || 8080);
  });
};

startServer();
