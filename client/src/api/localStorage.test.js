import LocalStorageService from "./localStorage";

const notify = (key, storageArea = window.localStorage) => {
  window.dispatchEvent(new StorageEvent("storage", { key, storageArea }));
};

beforeEach(() => window.localStorage.clear());
afterEach(() => window.localStorage.clear());

test("notifies once when another tab removes the refresh token or clears storage", () => {
  window.localStorage.setItem("RefreshToken", "token");
  const callback = jest.fn();
  const unsubscribe = LocalStorageService.onLogout(callback);
  window.localStorage.clear();
  notify(null);
  notify("RefreshToken");
  expect(callback).toHaveBeenCalledTimes(1);
  unsubscribe();
});

test("ignores unrelated storage events and stale logout events after a new login", () => {
  window.localStorage.setItem("RefreshToken", "old");
  const callback = jest.fn();
  const unsubscribe = LocalStorageService.onLogout(callback);
  notify("theme");
  window.localStorage.setItem("RefreshToken", "new");
  notify("RefreshToken");
  notify(null, window.sessionStorage);
  expect(callback).not.toHaveBeenCalled();
  unsubscribe();
  window.localStorage.removeItem("RefreshToken");
  notify("RefreshToken");
  expect(callback).not.toHaveBeenCalled();
});

test("tracks a login in another tab before a later logout", () => {
  const callback = jest.fn();
  const unsubscribe = LocalStorageService.onLogout(callback);
  window.localStorage.setItem("RefreshToken", "token");
  notify("RefreshToken");
  window.localStorage.removeItem("RefreshToken");
  notify("RefreshToken");
  expect(callback).toHaveBeenCalledTimes(1);
  unsubscribe();
});

test("broadcasts logout and handles the message only once", () => {
  const channels = [];
  const original = window.BroadcastChannel;
  window.BroadcastChannel = jest.fn().mockImplementation(() => {
    const channel = { postMessage: jest.fn(), close: jest.fn(), onmessage: null };
    channels.push(channel);
    return channel;
  });
  try {
    window.localStorage.setItem("RefreshToken", "token");
    const callback = jest.fn();
    const unsubscribe = LocalStorageService.onLogout(callback);
    LocalStorageService.finishLogout();
    expect(channels[1].postMessage).toHaveBeenCalledWith({ type: "logout" });
    expect(channels[1].close).toHaveBeenCalled();
    channels[0].onmessage({ data: { type: "logout" } });
    notify(null);
    expect(callback).toHaveBeenCalledTimes(1);
    unsubscribe();
    expect(channels[0].close).toHaveBeenCalled();
  } finally {
    window.BroadcastChannel = original;
  }
});
