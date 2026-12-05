/* Validates payment configuration. Run with: npm run check:payments
 * Never prints secrets. Refuses live Razorpay keys unless --allow-live is passed. */
const path = require("path");
const crypto = require("crypto");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const Razorpay = require("razorpay");

const allowLive = process.argv.includes("--allow-live");
let failures = 0;
const report = (status, name, detail = "") => {
  if (status === "FAIL") failures += 1;
  console.log(`${status.padEnd(5)} ${name}${detail ? ` - ${detail}` : ""}`);
};
const present = (name) => Boolean(process.env[name] && process.env[name].trim());

const checkEnvironment = () => {
  for (const name of ["DATABASE_URL", "JWT_ACCESS_SECRET_KEY", "KEY_ID", "KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET"]) {
    present(name) ? report("PASS", `${name} is set`)
      : report("FAIL", `${name} is missing`, "add it to Server/.env");
  }
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || "";
  if (secret && secret.length < 16) {
    report("WARN", "Webhook secret is short", "use a long random value (16+ characters)");
  }
};

const keyMode = () => {
  const id = process.env.KEY_ID || "";
  if (id.startsWith("rzp_test_")) return "test";
  if (id.startsWith("rzp_live_")) return "live";
  return "unknown";
};

const checkSignatureHandling = () => {
  const { verifySignature } = require("../services/checkoutServices");
  const secret = "self-test-secret";
  const message = "order_self|pay_self";
  const good = crypto.createHmac("sha256", secret).update(message).digest("hex");
  try {
    verifySignature(message, good, secret);
    report("PASS", "Valid signatures are accepted");
  } catch (err) {
    report("FAIL", "Valid signature rejected", err.message);
  }
  for (const [label, signature] of [["tampered", good.replace(/.$/, good.endsWith("0") ? "1" : "0")],
    ["malformed", "not-hex"]]) {
    try {
      verifySignature(message, signature, secret);
      report("FAIL", `A ${label} signature was accepted`);
    } catch (err) {
      report("PASS", `A ${label} signature is rejected`);
    }
  }
};

const checkDatabase = async () => {
  if (!present("DATABASE_URL")) return;
  try {
    await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 15000 });
    report("PASS", "MongoDB connection works");
  } catch (err) {
    report("FAIL", "MongoDB connection failed", err.name);
    return;
  }
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      await mongoose.connection.db.collection("categories").findOne({}, { session });
    });
    report("PASS", "MongoDB transactions are supported");
  } catch (err) {
    report("FAIL", "MongoDB transactions are unavailable",
      "use Atlas or a replica set; checkout requires transactions");
  } finally {
    await session.endSession();
  }
  try {
    const Order = require("../models/Order");
    await Order.init();
    const indexes = await Order.collection.indexes();
    for (const key of ["checkoutCartId", "razorpayOrderId", "paymentId"]) {
      const found = indexes.find((index) => index.unique && index.key[key] === 1);
      found ? report("PASS", `Unique index on ${key} exists`)
        : report("FAIL", `Unique index on ${key} is missing`);
    }
  } catch (err) {
    report("FAIL", "Order indexes could not be verified", err.name);
  }
};

const checkRazorpay = async () => {
  if (!present("KEY_ID") || !present("KEY_SECRET")) {
    report("SKIP", "Razorpay API checks", "set KEY_ID and KEY_SECRET (test keys)");
    return;
  }
  const mode = keyMode();
  report(mode === "unknown" ? "FAIL" : "PASS", `Razorpay key mode is ${mode}`);
  if (mode === "live" && !allowLive) {
    report("FAIL", "Live keys refused", "validate with test keys, or pass --allow-live deliberately");
    return;
  }
  if (mode === "unknown") return;
  const gateway = new Razorpay({ key_id: process.env.KEY_ID, key_secret: process.env.KEY_SECRET });
  try {
    const order = await gateway.orders.create({
      amount: 100, currency: "INR", receipt: `check_${Date.now()}`,
    });
    const fetched = await gateway.orders.fetch(order.id);
    const payments = await gateway.orders.fetchPayments(order.id);
    const ok = fetched.amount === 100 && fetched.currency === "INR" && fetched.status === "created"
      && Array.isArray(payments.items) && payments.items.length === 0;
    ok ? report("PASS", "Razorpay order create, fetch and payment listing work")
      : report("FAIL", "Razorpay returned unexpected order details");
  } catch (err) {
    const status = err && err.statusCode;
    report("FAIL", "Razorpay API call failed",
      status === 401 ? "authentication failed; check KEY_ID and KEY_SECRET" : `HTTP ${status || "error"}`);
  }
};

(async () => {
  console.log("Payment configuration check\n");
  checkEnvironment();
  checkSignatureHandling();
  await checkDatabase();
  await checkRazorpay();
  await mongoose.disconnect().catch(() => {});
  console.log(`\n${failures ? `${failures} check(s) failed.` : "All checks passed."}`);
  console.log("\nManual end-to-end checks still required in Razorpay test mode:");
  console.log("  1. Pay with a test card and confirm the order appears in My Orders.");
  console.log("  2. Confirm the dashboard shows deliveries to /api/payment/webhook succeeding.");
  console.log("  3. Pay, close the browser before the callback, and confirm the webhook completes it.");
  console.log("  4. Abandon a checkout, wait past CHECKOUT_EXPIRY_MINUTES, and confirm the cart unlocks.");
  process.exitCode = failures ? 1 : 0;
})();
