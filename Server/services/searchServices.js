const mongoose = require("mongoose");
const stringSimilarity = require("string-similarity");
const Product = require("../models/Product");
const Category = require("../models/Category");
const Brand = require("../models/Brand");
const Collection = require("../models/Collection");
const ApiError = require("../utils/ApiError");
const catalog = require("./catalogServices");

const MAX_TEXT = 100;
const MAX_LIMIT = 60;
const MAX_PAGE = 500;
const PRICE_BUCKETS = 15;
const GENDERS = ["men", "women", "girls", "boys", "unisex"];

// Matches user text literally, so characters like "(" or "*" can't break or slow the query.
const literal = (text) => new RegExp(String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");

const cleanText = (value, label) => {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string") throw new ApiError(400, `Invalid ${label}`);
  const text = value.trim();
  if (text.length > MAX_TEXT) throw new ApiError(400, `${label} is too long`);
  return text;
};

const list = (value, label) => cleanText(value, label).split(",").map((v) => v.trim()).filter(Boolean).slice(0, 50);

const positiveInt = (value, fallback, max) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
};

// "500 to 1000,2000 to 3000" -> [{ min, max }]
const priceRanges = (value) => list(value, "price").map((range) => {
  const [min, max] = range.split(/to/i).map((part) => Number(part.trim()));
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
    throw new ApiError(400, "Invalid price range");
  }
  return { min, max };
});

const SORTS = {
  recommended: { _id: -1 },
  new: { _id: -1 },
  popularity: { noOfRatings: -1, _id: -1 },
  discount: { displayDiscount: -1, _id: -1 },
  price_desc: { displayPriceMinor: -1, _id: -1 },
  price_asc: { displayPriceMinor: 1, _id: -1 },
};

const parseQuery = (slug, query) => {
  const sort = cleanText(query.sort, "sort");
  if (sort && !SORTS[sort]) throw new ApiError(400, "Invalid sort");
  const gender = cleanText(query.gender, "gender").toLowerCase();
  if (gender && !GENDERS.includes(gender)) throw new ApiError(400, "Invalid gender");
  const discount = cleanText(query.discount, "discount");
  const discountMin = discount ? Number(discount.replace("%", "").trim()) : undefined;
  if (discount && (!Number.isFinite(discountMin) || discountMin < 0 || discountMin > 100)) {
    throw new ApiError(400, "Invalid discount");
  }
  return {
    slug: cleanText(decodeURIComponent(slug || ""), "category"),
    rawQuery: cleanText(query.rawQuery, "search"),
    gender,
    brands: list(query.brand, "brand"),
    categoryIds: list(query.category, "category").map((id) => {
      if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "Invalid category");
      return id;
    }),
    colors: list(query.colors, "colors"),
    prices: priceRanges(query.price),
    discountMin,
    sort: sort || "recommended",
    page: positiveInt(query.p, 1, MAX_PAGE),
    limit: positiveInt(query.limit, 33, MAX_LIMIT),
  };
};

// Finds a gender word in a slug such as "men-tshirts" and returns the rest of the slug.
const splitGender = (slug) => {
  const words = slug.toLowerCase().match(/[a-z]+/g);
  if (!words) return { gender: null, rest: slug.replace(/-/g, " ").trim() };
  let best = { rating: 0 };
  for (const keyword of GENDERS) {
    const { bestMatch } = stringSimilarity.findBestMatch(keyword, words);
    if (bestMatch.rating > best.rating) best = { rating: bestMatch.rating, keyword, word: bestMatch.target };
  }
  if (best.rating < 0.6) return { gender: null, rest: slug.replace(/-/g, " ").trim() };
  const rest = words.filter((word) => word !== best.word).join(" ");
  return { gender: best.keyword, rest };
};

// Aggregations don't cast strings to ObjectIds the way find() does.
const toObjectIds = (ids) => ids.map((id) => new mongoose.Types.ObjectId(String(id)));

// Adds every sub-category, so browsing "men" also shows "men > topwear > tshirts".
const withDescendants = (ids, categories) => {
  const result = new Set(ids.map(String));
  let added = true;
  while (added) {
    added = false;
    for (const category of categories) {
      if (category.parentId && result.has(String(category.parentId)) && !result.has(String(category._id))) {
        result.add(String(category._id));
        added = true;
      }
    }
  }
  return [...result];
};

const categoryIdsForSlug = (slug, rest, categories) => {
  const lower = slug.toLowerCase();
  const exact = categories.find((c) => (c.namepath || "").toLowerCase() === lower || c.name.toLowerCase() === lower);
  if (exact) {
    return exact.categoryTypes && exact.categoryTypes.length
      ? exact.categoryTypes.map(String)
      : withDescendants([exact._id], categories);
  }
  if (rest) {
    const byName = categories.filter((c) => c.name.toLowerCase() === rest.toLowerCase());
    if (byName.length) return withDescendants(byName.map((c) => c._id), categories);
    const words = rest.split(/\s+/).filter((w) => w.length > 2).map(literal);
    const fuzzy = categories.filter((c) => words.some((w) => w.test(c.name) || w.test(c.categoryPath || "")));
    if (fuzzy.length) return withDescendants(fuzzy.map((c) => c._id), categories);
  }
  return null;
};

// ---------- Query understanding ----------

const GENDER_WORDS = {
  men: "men", mens: "men", man: "men", male: "men", gents: "men",
  women: "women", womens: "women", woman: "women", female: "women", ladies: "women",
  boys: "boys", boy: "boys", girls: "girls", girl: "girls", unisex: "unisex",
};
const STOPWORDS = new Set(["by", "for", "and", "with", "in", "of", "the", "a", "an", "all", "on", "from", "to"]);
// Words shoppers use for a category whose stored name differs.
const SYNONYMS = { tee: "tshirt", tees: "tshirt", tshirt: "tshirt", pant: "trouser", pants: "trouser" };

const normalize = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]/g, "");
// "T-Shirts", "tshirt" and "tee" all become "tshirt".
const categoryKey = (text) => {
  const key = normalize(text);
  const singular = key.length > 3 && key.endsWith("s") ? key.slice(0, -1) : key;
  return SYNONYMS[key] || SYNONYMS[singular] || singular;
};

// Finds known phrases (longest first) in the words and returns what matched and what's left.
const matchPhrases = (words, lookup, maxLength) => {
  const used = new Array(words.length).fill(false);
  const found = [];
  for (let length = Math.min(maxLength, words.length); length >= 1; length -= 1) {
    for (let start = 0; start + length <= words.length; start += 1) {
      if (used.slice(start, start + length).some(Boolean)) continue;
      const value = lookup(words.slice(start, start + length));
      if (value === undefined) continue;
      found.push(value);
      for (let i = start; i < start + length; i += 1) used[i] = true;
    }
  }
  return { found, rest: words.filter((_, i) => !used[i]) };
};

// Turns "men trousers by raymond" into { gender, categories, brands, words }.
const interpret = (text, categories, brandNames) => {
  let words = text.toLowerCase().split(/[^a-z0-9&.']+/).filter(Boolean);
  let gender = null;
  words = words.filter((word) => {
    if (!gender && GENDER_WORDS[word]) {
      gender = GENDER_WORDS[word];
      return false;
    }
    return true;
  });
  const brandByKey = new Map(brandNames.filter(Boolean).map((name) => [normalize(name), name]));
  const brandMatch = matchPhrases(words, (phrase) => brandByKey.get(normalize(phrase.join(""))), 4);
  const categoriesByKey = new Map();
  for (const category of categories) {
    // Gender roots such as "men" are handled by the gender filter, not as categories.
    if (!category.parentId && GENDER_WORDS[normalize(category.name)]) continue;
    const key = categoryKey(category.name);
    categoriesByKey.set(key, [...(categoriesByKey.get(key) || []), category]);
  }
  // "shirt" also means every "... shirt" category, such as Casual Shirt and Formal Shirt.
  const byHeadword = new Map();
  for (const list of categoriesByKey.values()) {
    for (const category of list) {
      const words = category.name.trim().split(/\s+/);
      if (words.length < 2) continue;
      const key = categoryKey(words[words.length - 1]);
      byHeadword.set(key, [...(byHeadword.get(key) || []), category]);
    }
  }
  const categoryMatch = matchPhrases(brandMatch.rest, (phrase) => {
    const key = categoryKey(phrase.join(""));
    if (categoriesByKey.get(key)) return { list: categoriesByKey.get(key) };
    // A broad word gets a plural label built from the shopper's own word: "shirt" -> "Shirts".
    if (phrase.length === 1 && byHeadword.get(key)) return { list: byHeadword.get(key), label: `${titleCase(key)}s` };
    return undefined;
  }, 3);
  const firstMatch = categoryMatch.found[0];
  return {
    gender,
    brands: [...new Set(brandMatch.found)],
    categories: categoryMatch.found.flatMap((match) => match.list),
    categoryLabel: firstMatch ? firstMatch.label : undefined,
    words: categoryMatch.rest.filter((word) => !STOPWORDS.has(word) && word.length > 1),
  };
};

// ---------- Breadcrumbs and titles ----------

const titleCase = (text) => String(text || "").replace(/\b[a-z]/g, (c) => c.toUpperCase());
const genderLabel = (gender) => (gender ? titleCase(gender) : null);

const ancestorsOf = (category, categories) => {
  const byId = new Map(categories.map((c) => [String(c._id), c]));
  const chain = [];
  for (let current = category; current && chain.length < 10; current = byId.get(String(current.parentId))) {
    chain.unshift(current);
    if (!current.parentId) break;
  }
  return chain;
};

// Link to a search, e.g. "Men Shirts" -> /men-shirts?rawQuery=Men%20Shirts
const searchPath = (text) => {
  const slug = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "search";
  return `/${slug}?rawQuery=${encodeURIComponent(text)}`;
};

const breadcrumbsFor = ({ gender, category, brand, label }, categories) => {
  const crumbs = [{ label: "Home", path: "/" }];
  if (gender) crumbs.push({ label: genderLabel(gender), path: `/${gender}` });
  if (category) {
    for (const node of ancestorsOf(category, categories)) {
      // A gender root ("men") is shown once, as the gender crumb.
      if (!node.parentId && GENDER_WORDS[normalize(node.name)]) {
        if (!gender) crumbs.push({ label: titleCase(node.name), path: `/${normalize(node.name)}` });
        continue;
      }
      crumbs.push({ label: titleCase(node.name), path: `/${node.namepath || normalize(node.name)}` });
    }
  }
  // A broad term ("Shirts") follows its common parent instead of one matched category.
  const categoryName = label || (category ? titleCase(category.name) : null);
  const prefix = gender ? `${genderLabel(gender)} ` : "";
  if (label) crumbs.push({ label, path: searchPath(`${prefix}${label}`) });
  if (brand) {
    const text = `${brand}${categoryName ? ` ${categoryName}` : ""}`;
    crumbs.push({ label: text, path: searchPath(`${prefix}${text}`) });
  }
  return crumbs;
};

// ---------- Resolving a page to a product filter ----------

const categoryFilter = (ids) => ({ $in: toObjectIds(ids.filter((id) => mongoose.isValidObjectId(id))) });

// Text search: understood terms become exact filters; anything left narrows by description.
const resolveSearch = async (params, categories) => {
  const brandNames = await Product.distinct("brand");
  const understood = interpret(params.rawQuery, categories, brandNames);
  const gender = params.gender || understood.gender;
  const recognised = understood.gender || understood.brands.length || understood.categories.length;
  if (!recognised) {
    // Nothing recognised: match categories, then brands, then description text.
    const pattern = literal(params.rawQuery);
    const matched = categories.filter((c) => pattern.test(c.name) || pattern.test(c.namepath || "") ||
      pattern.test(c.categoryPath || ""));
    const filter = {};
    if (matched.length) filter.categories = categoryFilter(withDescendants(matched.map((c) => c._id), categories));
    else {
      const brands = await Brand.find({ name: pattern }).select("name").lean();
      if (brands.length) filter.brand = { $in: brands.map((b) => b.name) };
      else filter.$or = [{ description: pattern }, { brand: pattern }];
    }
    if (gender) filter.gender = gender;
    return { filter, title: params.rawQuery, breadcrumbs: breadcrumbsFor({ gender }, categories) };
  }

  const filter = {};
  if (gender) filter.gender = gender;
  if (understood.brands.length) filter.brand = { $in: understood.brands };
  if (understood.categories.length) {
    filter.categories = categoryFilter(withDescendants(understood.categories.map((c) => c._id), categories));
  }
  // Leftover words ("slim fit") narrow the results, unless that would leave nothing.
  if (understood.words.length) {
    const narrowed = { ...filter, $and: understood.words.map((word) => ({ description: literal(word) })) };
    if (await Product.exists(narrowed)) Object.assign(filter, { $and: narrowed.$and });
  }
  const label = understood.categoryLabel;
  const first = understood.categories[0];
  // For a broad term, breadcrumbs lead to the matched categories' parent (e.g. Topwear).
  const parent = label && first ? categories.find((c) => String(c._id) === String(first.parentId)) : null;
  const category = label ? parent : first;
  const brand = understood.brands.length === 1 ? understood.brands[0] : null;
  const title = [genderLabel(gender), brand, label || (first ? titleCase(first.name) : null)]
    .filter(Boolean).join(" ") || params.rawQuery;
  return { filter, title, breadcrumbs: breadcrumbsFor({ gender, category, brand, label }, categories) };
};

// A saved listing page, or a slug like "men-tshirts" worked out from category names.
const resolveSlug = async (params, categories) => {
  const saved = await Collection.findOne({ slug: params.slug.toLowerCase(), isActive: true }).lean();
  if (saved) {
    const filter = {};
    const gender = params.gender || saved.gender;
    if (gender) filter.gender = gender;
    if (saved.categoryIds.length) filter.categories = categoryFilter(withDescendants(saved.categoryIds, categories));
    if (saved.brands.length) filter.brand = { $in: saved.brands };
    const category = saved.categoryIds.length === 1
      ? categories.find((c) => String(c._id) === String(saved.categoryIds[0])) : null;
    return { filter, title: saved.title, breadcrumbs: breadcrumbsFor({ gender, category }, categories) };
  }
  const lower = params.slug.toLowerCase();
  const exact = categories.some((c) => (c.namepath || "").toLowerCase() === lower || c.name.toLowerCase() === lower);
  if (!exact) {
    // A URL like /men-shirts is read like the search "men shirts", which knows that
    // "shirts" means the shirt categories, not "tshirts".
    const understood = interpret(params.slug.replace(/-/g, " "), categories, []);
    if (understood.categories.length) {
      return resolveSearch({ ...params, rawQuery: params.slug.replace(/-/g, " ") }, categories);
    }
  }
  const { gender: slugGender, rest } = splitGender(params.slug);
  const ids = categoryIdsForSlug(params.slug, rest, categories);
  const filter = {};
  // A pure gender page such as "/men" has no category beyond the gender itself.
  if (ids) filter.categories = categoryFilter(ids);
  else if (!slugGender) filter.categories = { $in: [] };
  const gender = params.gender || slugGender;
  if (gender) filter.gender = gender;
  const category = categories.find((c) => (c.namepath || "").toLowerCase() === lower) ||
    (rest ? categories.find((c) => c.name.toLowerCase() === rest.toLowerCase()) : null);
  const isGenderRoot = category && !category.parentId && GENDER_WORDS[normalize(category.name)];
  const title = [genderLabel(gender), category && !isGenderRoot ? titleCase(category.name) : null]
    .filter(Boolean).join(" ") || titleCase(params.slug.replace(/-/g, " "));
  return {
    filter,
    title,
    breadcrumbs: breadcrumbsFor({ gender, category: isGenderRoot ? null : category }, categories),
  };
};

const optionLookups = [
  { $lookup: { from: "colorvariants", localField: "_id", foreignField: "productId", as: "_colorVariants" } },
  { $lookup: { from: "productsizes", localField: "_id", foreignField: "productId", as: "_sizeEntries" } },
];

const activeOptionsStage = {
  $addFields: {
    _colorVariants: {
      $filter: { input: "$_colorVariants", as: "variant", cond: { $eq: ["$$variant.isActive", true] } },
    },
    _sizeEntries: {
      $filter: {
        input: "$_sizeEntries",
        as: "size",
        cond: {
          $and: [
            { $eq: ["$$size.isActive", true] },
            { $in: ["$$size.variantId", {
              $map: {
                input: { $filter: { input: "$_colorVariants", as: "variant", cond: { $eq: ["$$variant.isActive", true] } } },
                as: "variant",
                in: "$$variant._id",
              },
            }] },
          ],
        },
      },
    },
  },
};

const discountExpression = (minimum) => ({
  $expr: {
    $gt: [{
      $size: {
        $filter: {
          input: "$_sizeEntries",
          as: "size",
          cond: {
            $and: [
              { $gt: ["$$size.mrpMinor", 0] },
              { $gte: [{
                $multiply: [
                  { $divide: [{ $subtract: ["$$size.mrpMinor", "$$size.sellingPriceMinor"] }, "$$size.mrpMinor"] },
                  100,
                ],
              }, minimum] },
            ],
          },
        },
      },
    }, 0],
  },
});

const optionMatch = (params) => {
  const clauses = [];
  if (params.colors.length) clauses.push({ "_colorVariants.color": { $in: params.colors.map((color) => color.toLowerCase()) } });
  if (params.prices.length) {
    clauses.push({ $or: params.prices.map(({ min, max }) => ({
      "_sizeEntries.sellingPriceMinor": { $gte: Math.round(min * 100), $lte: Math.round(max * 100) },
    })) });
  }
  if (params.discountMin !== undefined) clauses.push(discountExpression(params.discountMin));
  return clauses.length ? { $match: { $and: clauses } } : null;
};

const optionSummaryStages = [
  { $addFields: {
    displayPriceMinor: { $min: "$_sizeEntries.sellingPriceMinor" },
    displayDiscount: {
      $max: {
        $map: {
          input: { $filter: { input: "$_sizeEntries", as: "size", cond: { $gt: ["$$size.mrpMinor", 0] } } },
          as: "size",
          in: {
            $multiply: [
              { $divide: [{ $subtract: ["$$size.mrpMinor", "$$size.sellingPriceMinor"] }, "$$size.mrpMinor"] },
              100,
            ],
          },
        },
      },
    },
  } },
];

const combine = (...filters) => {
  const parts = filters.filter((filter) => filter && Object.keys(filter).length);
  if (!parts.length) return {};
  return parts.length === 1 ? parts[0] : { $and: parts };
};

// Groups same-named categories (men's and women's "Jackets") into one filter option.
const categoryFacet = (rows, byId) => {
  const byName = new Map();
  for (const row of rows) {
    const category = row._id && byId.get(String(row._id));
    // Products filed directly under a gender root are covered by the gender filter.
    if (!category || (!category.parentId && GENDER_WORDS[normalize(category.name)])) continue;
    const name = titleCase(category.name);
    const entry = byName.get(name) || { name, ids: [], count: 0 };
    entry.ids.push(String(category._id));
    entry.count += row.count;
    byName.set(name, entry);
  }
  return [...byName.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map((entry) => ({ ...entry, id: entry.ids.join(",") }));
};

const bucketPrices = (rows) => {
  const priced = rows.filter((row) => Number.isFinite(row._id));
  if (!priced.length) return [];
  const min = Math.min(...priced.map((r) => r._id));
  const max = Math.max(...priced.map((r) => r._id));
  const width = Math.max(1, Math.ceil((max - min + 1) / PRICE_BUCKETS));
  const buckets = Array.from({ length: PRICE_BUCKETS }, (_, i) => ({
    min: min + width * i, max: min + width * (i + 1) - 1, count: 0,
  }));
  for (const row of priced) {
    buckets[Math.min(PRICE_BUCKETS - 1, Math.floor((row._id - min) / width))].count += row.count;
  }
  return buckets.filter((b) => b.count > 0)
    // `numbers` keeps the shape older storefront code reads (numbers.length = count).
    .map((b) => ({ ...b, numbers: Array(b.count).fill(0) }));
};

const search = async (slug, query) => {
  const params = parseQuery(slug, query);
  const categories = await Category.find({}).select("name namepath parentId categoryPath categoryTypes").lean();
  const page = params.rawQuery ? await resolveSearch(params, categories) : await resolveSlug(params, categories);
  const base = page.filter;
  const match = combine(base, params.categoryIds.length ? { categories: { $in: toObjectIds(params.categoryIds) } } : {},
    params.brands.length ? { brand: { $in: params.brands } } : {});
  const skip = (params.page - 1) * params.limit;

  const refinements = optionMatch(params);
  const pipeline = [
    { $match: match },
    ...optionLookups,
    activeOptionsStage,
    ...(refinements ? [refinements] : []),
    ...optionSummaryStages,
  ];
  const facetPipeline = [
    { $match: base },
    ...optionLookups,
    activeOptionsStage,
    { $facet: {
      brands: [{ $group: { _id: "$brand", count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }],
      categories: [{ $group: { _id: "$categories", count: { $sum: 1 } } }, { $sort: { count: -1 } }],
      colors: [
        { $unwind: "$_colorVariants" },
        { $match: { "_colorVariants.color": { $nin: [null, ""] } } },
        { $group: { _id: { productId: "$_id", color: "$_colorVariants.color" } } },
        { $group: { _id: "$_id.color", count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ],
      genders: [{ $match: { gender: { $nin: [null, ""] } } }, { $group: { _id: "$gender" } }, { $sort: { _id: 1 } }],
      prices: [
        { $unwind: "$_sizeEntries" },
        { $group: { _id: { $divide: ["$_sizeEntries.sellingPriceMinor", 100] }, count: { $sum: 1 } } },
      ],
      discounts: [
        { $unwind: "$_sizeEntries" },
        { $match: { "_sizeEntries.mrpMinor": { $gt: 0 } } },
        { $group: { _id: { $multiply: [{ $floor: { $divide: [
          { $multiply: [
            { $divide: [{ $subtract: ["$_sizeEntries.mrpMinor", "$_sizeEntries.sellingPriceMinor"] }, "$_sizeEntries.mrpMinor"] },
            100,
          ] },
          10,
        ] } }, 10] } } },
        { $match: { _id: { $gt: 0 } } },
        { $sort: { _id: 1 } },
      ],
    } },
  ];

  const [ids, totalRows, [facets]] = await Promise.all([
    Product.aggregate([...pipeline, { $sort: SORTS[params.sort] }, { $skip: skip }, { $limit: params.limit }, { $project: { _id: 1 } }]),
    Product.aggregate([...pipeline, { $count: "total" }]),
    Product.aggregate(facetPipeline),
  ]);

  const found = ids.length ? await Product.find({ _id: { $in: ids.map((row) => row._id) } }).populate("categories") : [];
  const productById = new Map(found.map((product) => [String(product._id), product]));
  const products = await catalog.withCatalog(ids.map((row) => productById.get(String(row._id))).filter(Boolean));
  const total = totalRows[0] ? totalRows[0].total : 0;
  const byId = new Map(categories.map((c) => [String(c._id), c]));
  return {
    title: page.title,
    breadcrumbs: page.breadcrumbs,
    products,
    totalProducts: total,
    totalPages: Math.ceil(total / params.limit),
    filters: {
      gender: facets.genders.map((g) => g._id),
      categories: categoryFacet(facets.categories, byId),
      brandData: facets.brands.filter((b) => b._id).map((b) => ({ brandName: b._id, frequency: b.count })),
      colors: facets.colors.map((c) => ({ color: c._id, frequency: c.count })),
      priceRanges: bucketPrices(facets.prices),
      discountRange: facets.discounts.map((d) => d._id),
    },
  };
};

const suggest = async (q) => {
  const text = cleanText(q, "search");
  if (text.length < 2) return { searchBrand: [], searchCategory: [] };
  const pattern = literal(text);
  const [brands, categories] = await Promise.all([
    Product.distinct("brand", { brand: pattern }),
    Category.find({ name: pattern }).select("name namepath").limit(8).lean(),
  ]);
  return { searchBrand: brands.sort().slice(0, 8), searchCategory: categories };
};

module.exports = {
  search, suggest, parseQuery, splitGender, withDescendants, bucketPrices, literal, combine,
  interpret, categoryKey, breadcrumbsFor,
};
