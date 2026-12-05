// Builds the listing URL for a free-text search, e.g. "blue shirt" -> /blue-shirt?rawQuery=blue%20shirt
export const searchLocation = (text) => {
  const query = String(text || "").trim().slice(0, 100);
  if (!query) return null;
  const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "search";
  return { pathname: `/${slug}`, search: `?${new URLSearchParams({ rawQuery: query })}` };
};
