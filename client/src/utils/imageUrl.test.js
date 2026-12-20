import { imageWithTransform } from "./imageUrl";

test("adds ImageKit transformations while preserving existing query parameters", () => {
  const plain = new URL(imageWithTransform("https://ik.imagekit.io/demo/image.jpg", "q-70"));
  const existing = new URL(imageWithTransform("https://ik.imagekit.io/demo/image.jpg?token=test", "q-80"));
  expect(plain.searchParams.get("tr")).toBe("q-70");
  expect(existing.searchParams.get("token")).toBe("test");
  expect(existing.searchParams.get("tr")).toBe("q-80");
});

test("does not transform images from other hosts", () => {
  expect(imageWithTransform("https://example.com/image.jpg", "q-70")).toBe("https://example.com/image.jpg");
  expect(imageWithTransform("", "q-70")).toBe("");
});
