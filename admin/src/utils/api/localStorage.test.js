import LocalStorageService from "./localStorage";

const notify = (key, storageArea = window.localStorage) => {
  window.dispatchEvent(new StorageEvent("storage", { key, storageArea }));
};

beforeEach(() => window.localStorage.clear());
afterEach(() => window.localStorage.clear());

test("clears only session data and notifies the other windows", () => {
  const channels = [];
  const original = window.BroadcastChannel;
  window.BroadcastChannel = jest.fn().mockImplementation(() => {
    const channel = { postMessage: jest.fn(), close: jest.fn(), onmessage: null };
    channels.push(channel);
    return channel;
  });
  try {
    window.localStorage.setItem("AccessToken", "access");
    window.localStorage.setItem("RefreshToken", "refresh");
    window.localStorage.setItem("adminName", "Admin");
    window.localStorage.setItem("adminTheme", "dark");
    const callback = jest.fn();
    const unsubscribe = LocalStorageService.onLogout(callback);
    LocalStorageService.finishLogout();
    expect(window.localStorage.getItem("AccessToken")).toBeNull();
    expect(window.localStorage.getItem("RefreshToken")).toBeNull();
    expect(window.localStorage.getItem("adminName")).toBeNull();
    expect(window.localStorage.getItem("adminTheme")).toBe("dark");
    expect(channels[1].postMessage).toHaveBeenCalledWith({ type: "logout" });
    expect(channels[1].close).toHaveBeenCalled();
    channels[0].onmessage({ data: { type: "logout" } });
    notify("RefreshToken");
    expect(callback).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(channels[0].close).toHaveBeenCalled();
  } finally {
    window.BroadcastChannel = original;
  }
});

test("handles storage logout events and ignores unrelated or stale events", () => {
  window.localStorage.setItem("RefreshToken", "old");
  const callback = jest.fn();
  const unsubscribe = LocalStorageService.onLogout(callback);
  notify("adminTheme");
  window.localStorage.setItem("RefreshToken", "new");
  notify("RefreshToken");
  notify(null, window.sessionStorage);
  expect(callback).not.toHaveBeenCalled();
  window.localStorage.removeItem("RefreshToken");
  notify("RefreshToken");
  expect(callback).toHaveBeenCalledTimes(1);
  unsubscribe();
  notify(null);
  expect(callback).toHaveBeenCalledTimes(1);
});

test("tracks a login in another window before storage is cleared", () => {
  const callback = jest.fn();
  const unsubscribe = LocalStorageService.onLogout(callback);
  window.localStorage.setItem("RefreshToken", "token");
  notify("RefreshToken");
  window.localStorage.clear();
  notify(null);
  expect(callback).toHaveBeenCalledTimes(1);
  unsubscribe();
});
