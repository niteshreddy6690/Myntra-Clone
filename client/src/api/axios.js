import axios from "axios";
import LocalStorageService from "./localStorage";
const isBrowser = typeof window !== "undefined";
// Comes only from the environment: .env.development locally, the hosting provider's settings in production.
const API_URL = process.env.REACT_APP_API_URL;
if (!API_URL) {
  throw new Error("REACT_APP_API_URL is not set. Add it to .env.development, or to your host's environment variables for production.");
}

const axiosInstance = () => {
  return axios.create({
    baseURL: API_URL,
    responseType: "json",
  });
};

const domainsAxiosInstances = axiosInstance();

const interceptorsRequest = (domainInstance) => {
  domainInstance.interceptors.request.use(
    function (config) {
      const accessToken = isBrowser ? LocalStorageService.getAccessToken() : "";
      if (accessToken) {
        /* eslint-disable no-unused-expressions */
        (config.baseURL = API_URL),
          (config.headers.Authorization = `Bearer ${accessToken}`);
        return config;
      }
      return config;
    },
    function (error) {
      return Promise.reject(error);
    }
  );
};

const domainResponse = (response) => {
  return response;
};

const ErrorResponse = async (error) => {
  if (error && error.response && error.response.status === 403) {
    try {
      const { data } = await domainsAxiosInstances.post(
        "/auth/refresh-tokens",
        {
          refreshToken: LocalStorageService.getRefreshToken(),
        }
      );

      console.log("refres data", data);
      if (data?.AccessToken) {
        window.localStorage.setItem("AccessToken", data.AccessToken);
        // authStore.setToken(data)
        const request = {
          ...error.config,
          headers: {
            ...error.config.headers,
            Authorization: `Bearer ${data.AccessToken}`,
          },
        };
        return domainsAxiosInstances.request(request);
      } else {
        return Promise.reject(error);
      }
    } catch (e) {
      const authUrl = `${window.location.origin}/login`;

      // : `${window.location.origin}/login`;
      window.location.href = authUrl;
      localStorage.clear();
      return Promise.reject(error);
    }
  }
  return Promise.reject(error);
};

const interceptorsResponse = (
  domainInstance,
  domainResponse,
  ErrorResponse
) => {
  domainInstance.interceptors.response.use(
    (response) => domainResponse(response),
    (error) => ErrorResponse(error)
  );
};

interceptorsRequest(domainsAxiosInstances);

interceptorsResponse(domainsAxiosInstances, domainResponse, ErrorResponse);

export { domainsAxiosInstances as request };
