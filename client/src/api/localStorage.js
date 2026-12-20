const LocalStorageService = (function () {
  let _service;
  function _getService() {
    if (!_service) {
      _service = this;
      return _service;
    }
    return _service;
  }
  function _setToken(tokenObj) {
    // 
    // 
    window.localStorage.setItem("AccessToken", tokenObj.AccessToken);
    window.localStorage.setItem("RefreshToken", tokenObj.RefreshToken);
  }
  function _getAccessToken() {
    return window.localStorage.getItem("AccessToken");
  }
  function _getRefreshToken() {
    return window.localStorage.getItem("RefreshToken");
  }
  function _clearToken() {
    window.localStorage.removeItem("AccessToken");
    window.localStorage.removeItem("RefreshToken");
  }

  function _finishLogout() {
    window.localStorage.clear();
    if (typeof window.BroadcastChannel === "function") {
      const channel = new window.BroadcastChannel("mntra-auth");
      channel.postMessage({ type: "logout" });
      channel.close();
    }
  }

  function _onLogout(callback) {
    let hadSession = Boolean(window.localStorage.getItem("RefreshToken") || window.localStorage.getItem("user"));
    const channel = typeof window.BroadcastChannel === "function"
      ? new window.BroadcastChannel("mntra-auth") : null;
    const notifyLogout = () => {
      if (hadSession && !window.localStorage.getItem("RefreshToken")) {
        hadSession = false;
        callback();
      }
    };
    const handleStorage = (event) => {
      if (event.storageArea !== window.localStorage) return;
      if (event.key !== "RefreshToken" && event.key !== null) return;

      const hasSession = Boolean(window.localStorage.getItem("RefreshToken"));
      if (hasSession) hadSession = true;
      else notifyLogout();
    };
    if (channel) {
      channel.onmessage = (event) => {
        if (event.data?.type === "logout") notifyLogout();
      };
    }
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      if (channel) channel.close();
    };
  }

  function _getStore() {
    return window.localStorage.getItem("store");
  }
  return {
    getService: _getService,
    setToken: _setToken,
    getAccessToken: _getAccessToken,
    getRefreshToken: _getRefreshToken,
    clearToken: _clearToken,
    finishLogout: _finishLogout,
    onLogout: _onLogout,
    getStore: _getStore,
  };
})();

export default LocalStorageService;
