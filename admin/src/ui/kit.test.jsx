import { signOut } from "./kit";
import { request } from "../utils/api/axios";

jest.mock("../utils/api/axios", () => ({ request: { post: jest.fn() } }));

beforeEach(() => {
  window.localStorage.clear();
  request.post.mockReset();
  window.localStorage.setItem("RefreshToken", "token");
  window.localStorage.setItem("AccessToken", "access");
  window.localStorage.setItem("adminName", "Admin");
});

test("revokes the server session and clears the local session", async () => {
  request.post.mockResolvedValue({});
  await signOut();
  expect(request.post).toHaveBeenCalledWith("/auth/logout", { refreshToken: "token" });
  expect(window.localStorage.getItem("RefreshToken")).toBeNull();
  expect(window.localStorage.getItem("adminName")).toBeNull();
});

test("clears the local session even if server logout fails", async () => {
  request.post.mockRejectedValue(new Error("Network error"));
  await expect(signOut()).rejects.toThrow("Network error");
  expect(window.localStorage.getItem("AccessToken")).toBeNull();
  expect(window.localStorage.getItem("RefreshToken")).toBeNull();
});
