const mongoose = require("mongoose");
const { discountFields, validateTerms, wholeNumber } = require("./discountTerms");

// Automatic sale applied to matching products during its time window.
const promotionSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    market: { type: String, enum: ["IN"], default: "IN" },
    ...discountFields(),
    // Higher priority wins when several promotions match the same item.
    priority: { type: Number, default: 0, validate: wholeNumber },
  },
  { timestamps: true }
);

promotionSchema.pre("validate", validateTerms);
promotionSchema.index({ status: 1, startsAt: 1, endsAt: 1 });

module.exports = mongoose.model("Promotion", promotionSchema);
