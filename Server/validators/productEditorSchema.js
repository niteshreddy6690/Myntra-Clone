const { z } = require("zod");
const { productSchema } = require("./catalogSchemas");

const id = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid identifier");
const timestamp = z.string().datetime({ offset: true });
const size = z.object({
  id,
  updatedAt: timestamp,
  size: z.string().trim().min(1).max(12),
  sku: z.string().trim().min(3).max(40).regex(/^[A-Za-z0-9-_]+$/),
  barcode: z.string().trim().max(80),
  fitDetails: z.string().trim().max(500),
  mrpMinor: z.number().int().min(0).max(1000000000),
  sellingPriceMinor: z.number().int().min(0).max(1000000000),
  onHand: z.number().int().min(0).max(1000000),
  isActive: z.boolean(),
  salesPaused: z.boolean(),
}).strict().refine((value) => value.sellingPriceMinor <= value.mrpMinor, {
  path: ["sellingPriceMinor"], message: "Selling price cannot exceed MRP",
});
const variant = z.object({
  id,
  updatedAt: timestamp,
  color: z.string().trim().min(1).max(40),
  images: z.array(z.object({
    url: z.string().url().regex(/^https?:\/\//i),
    name: z.string().optional(),
    blurHashUrl: z.string().optional(),
  }).strict()),
  isActive: z.boolean(),
  salesPaused: z.boolean(),
  sizes: z.array(size),
}).strict();

module.exports = z.object({
  product: productSchema,
  productUpdatedAt: timestamp,
  variants: z.array(variant),
}).strict().superRefine((value, context) => {
  const variantIds = value.variants.map((entry) => entry.id);
  const sizeIds = value.variants.flatMap((entry) => entry.sizes.map((option) => option.id));
  if (new Set(variantIds).size !== variantIds.length || new Set(sizeIds).size !== sizeIds.length) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: "Duplicate variants or sizes" });
  }
});
