import { logOutUser } from "./userSlice";
import * as api from "../../api";

jest.mock("../../api", () => ({ logOutUser: jest.fn() }));

test("reports a failed server logout instead of treating it as successful", async () => {
  api.logOutUser.mockRejectedValueOnce(new Error("Network error"));
  const action = await logOutUser({ refreshToken: "token" })(jest.fn(), () => ({}), undefined);
  expect(logOutUser.rejected.match(action)).toBe(true);
  expect(action.error.message).toBe("Network error");
});
