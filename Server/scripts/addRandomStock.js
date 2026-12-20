require("dotenv").config();
const mongoose = require("mongoose");
mongoose.set("strictQuery", false);
const ProductSize = require("../models/ProductSize");
const StockMovement = require("../models/StockMovement");

const apply = process.argv.includes("--apply");
const MIN_STOCK = 10;
const MAX_STOCK = 50;

const randomStock = () =>
  Math.floor(Math.random() * (MAX_STOCK - MIN_STOCK + 1)) + MIN_STOCK;

(async () => {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required");
  }

  await mongoose.connect(process.env.DATABASE_URL, { serverSelectionTimeoutMS: 20000 });
  const summary = {
    mode: apply ? "APPLY" : "DRY_RUN",
    entries: 0,
    updated: 0,
    unitsAdded: 0,
  };

  try {
    const entries = await ProductSize.find({}).sort({ _id: 1 }).lean();
    for (const entry of entries) {
      const delta = randomStock();
      summary.entries += 1;
      summary.unitsAdded += delta;
      if (!apply) continue;

      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const before = await ProductSize.findOneAndUpdate(
            { _id: entry._id },
            { $inc: { onHand: delta } },
            { new: true, session }
          );
          if (!before) throw new Error(`Size entry not found: ${entry._id}`);

          await StockMovement.create([{
            variantId: entry._id,
            delta,
            onHandBefore: before.onHand - delta,
            onHandAfter: before.onHand,
            reason: "initial",
            note: "Random opening stock assigned during catalog setup",
          }], { session });
        });
        summary.updated += 1;
      } finally {
        await session.endSession();
      }
    }
  } finally {
    await mongoose.disconnect();
  }

  console.log(JSON.stringify({
    ...summary,
    rangePerSize: `${MIN_STOCK}-${MAX_STOCK}`,
  }, null, 2));
})();
