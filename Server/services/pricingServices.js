// Pure pricing rules. All amounts are integer paise; nothing here touches the database.

const rupees = (minor) => Math.round(minor) / 100;

const isLive = (terms, now) =>
  terms.status === "active" &&
  new Date(terms.startsAt).getTime() <= now.getTime() &&
  now.getTime() < new Date(terms.endsAt).getTime();

const ids = (list) => (list || []).map(String);

// Empty scopes apply to every product. Category scopes include sub-categories.
const inScope = (terms, line) => {
  const productIds = ids(terms.productIds);
  const categoryIds = ids(terms.categoryIds);
  if (!productIds.length && !categoryIds.length) return true;
  if (productIds.includes(String(line.productId))) return true;
  return (line.categoryChain || []).some((id) => categoryIds.includes(String(id)));
};

const discountOn = (terms, amountMinor) => {
  let discount = terms.discountType === "percentage"
    ? Math.floor((amountMinor * terms.value) / 100)
    : terms.value;
  if (terms.maxDiscountMinor) discount = Math.min(discount, terms.maxDiscountMinor);
  return Math.max(0, Math.min(discount, amountMinor));
};

// Picks one promotion per line: highest priority, then biggest saving, then oldest id.
const applyPromotions = (lines, promotions, now) => lines.map((line) => {
  let best = null;
  for (const promotion of promotions) {
    if (!isLive(promotion, now) || !inScope(promotion, line)) continue;
    const unitDiscount = discountOn(promotion, line.unitPriceMinor);
    if (unitDiscount <= 0) continue;
    const better = !best ||
      (promotion.priority || 0) > (best.promotion.priority || 0) ||
      ((promotion.priority || 0) === (best.promotion.priority || 0) &&
        (unitDiscount > best.unitDiscount ||
          (unitDiscount === best.unitDiscount && String(promotion._id) < String(best.promotion._id))));
    if (better) best = { promotion, unitDiscount };
  }
  return best
    ? { promotionId: best.promotion._id, unitDiscountMinor: best.unitDiscount }
    : { promotionId: undefined, unitDiscountMinor: 0 };
});

// Splits an amount across weights so the parts always sum exactly to the total.
const allocate = (totalMinor, weights) => {
  const sum = weights.reduce((acc, weight) => acc + weight, 0);
  if (!totalMinor || !sum) return weights.map(() => 0);
  const exact = weights.map((weight) => (totalMinor * weight) / sum);
  const parts = exact.map(Math.floor);
  let remainder = totalMinor - parts.reduce((acc, part) => acc + part, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; remainder > 0; i = (i + 1) % order.length) {
    if (weights[order[i].index] > 0) {
      parts[order[i].index] += 1;
      remainder -= 1;
    }
  }
  return parts;
};

const MIN_PAYABLE_MINOR = 100;

// Checks a coupon against priced lines. lineTotals are after promotions.
const evaluateCoupon = (coupon, lines, lineTotals, { now, userUsageCount = 0, promotedIndexes = [] }) => {
  const fail = (message) => ({ ok: false, message });
  if (!coupon || coupon.status !== "active") return fail("This coupon is not valid");
  if (now.getTime() < new Date(coupon.startsAt).getTime()) return fail("This coupon is not active yet");
  if (now.getTime() >= new Date(coupon.endsAt).getTime()) return fail("This coupon has expired");
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
    return fail("This coupon has reached its usage limit");
  }
  if (userUsageCount >= (coupon.perUserLimit || 1)) return fail("You have already used this coupon");

  const eligible = lines.map((line, index) => inScope(coupon, line) &&
    !(coupon.excludePromotedItems && promotedIndexes.includes(index)));
  const weights = lineTotals.map((total, index) => (eligible[index] ? total : 0));
  const eligibleSubtotal = weights.reduce((acc, weight) => acc + weight, 0);
  if (!eligibleSubtotal) return fail("This coupon does not apply to the items in your bag");
  if (eligibleSubtotal < (coupon.minSubtotalMinor || 0)) {
    const shortBy = coupon.minSubtotalMinor - eligibleSubtotal;
    return fail(`Add items worth ₹${rupees(shortBy)} more to use this coupon`);
  }
  const orderTotal = lineTotals.reduce((acc, total) => acc + total, 0);
  // Never discount the order below the payment provider's minimum.
  const discountMinor = Math.min(discountOn(coupon, eligibleSubtotal),
    Math.max(0, orderTotal - MIN_PAYABLE_MINOR));
  if (discountMinor <= 0) return fail("This coupon does not reduce your order total");
  return { ok: true, discountMinor, shares: allocate(discountMinor, weights) };
};

module.exports = {
  rupees, isLive, inScope, discountOn, applyPromotions, allocate, evaluateCoupon, MIN_PAYABLE_MINOR,
};
