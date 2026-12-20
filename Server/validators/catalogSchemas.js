const { z } = require("zod");
const ApiError = require("../utils/ApiError");

const objectId = (message) => z.string().regex(/^[a-f0-9]{24}$/i, message);
const text = (label, max) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long`);

const product = z.object({
  brand: text("Brand", 60),
  name: text("Product name", 200),
  description: z.string().trim().max(2000).optional().default(""),
  gender: z.enum(["men", "women", "boys", "girls", "unisex"], { errorMap: () => ({ message: "Gender is invalid" }) }),
  categories: objectId("Category is invalid"),
}).strict();

const category = z.object({
  name: text("Name", 60),
  namepath: z.string().trim().min(1, "URL name is required").max(80)
    .regex(/^[a-z0-9-]+$/i, "URL name can only use letters, numbers and hyphens"),
  parentId: objectId("Parent category is invalid").nullable().optional().or(z.literal("")),
  categoryTypes: z.array(z.string().max(60)).max(50).optional(),
});

// Express middleware: replaces req.body with the parsed value or answers 400 with the first problem.
const validate = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body || {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue.path.join(".");
    return next(new ApiError(400, field ? `${field}: ${issue.message}` : issue.message));
  }
  req.body = result.data;
  return next();
};

module.exports = { productSchema: product, productUpdateSchema: product.partial(), categorySchema: category, validate };
