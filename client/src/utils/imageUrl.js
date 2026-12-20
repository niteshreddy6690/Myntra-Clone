export const imageWithTransform = (value, transform) => {
  if (!value) return "";
  let url;
  try {
    url = new URL(value);
  } catch {
    console.warn("Invalid image URL");
    return value;
  }
  if (url.hostname !== "ik.imagekit.io") return value;
  url.searchParams.set("tr", transform);
  return url.toString();
};
