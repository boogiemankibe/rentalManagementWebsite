// test_mpesaclient.js
import dotenv from "dotenv";
dotenv.config({ path: ".env.test" });

import { jest } from "@jest/globals";

// mock axios before importing our module
const axiosMock = { get: jest.fn(), post: jest.fn() };
jest.unstable_mockModule("axios", () => ({ default: axiosMock }));

// now import after mocks
const { getAccessToken, clearTokenCache, formatPhoneNumber } = await import("./mpesaclient.js");

describe("M-Pesa Client (unit)", () => {
  beforeEach(() => {
    clearTokenCache();
    jest.clearAllMocks();
  });

  test("getAccessToken: fetches and caches token", async () => {
    const mockResponse = { data: { access_token: "fake_token", expires_in: 3600 } };
    axiosMock.get.mockResolvedValueOnce(mockResponse);

    const token1 = await getAccessToken();
    expect(token1).toBe("fake_token");

    const token2 = await getAccessToken();
    expect(token2).toBe("fake_token");
    expect(axiosMock.get).toHaveBeenCalledTimes(1);
  });

  test("getAccessToken: retries then succeeds", async () => {
    axiosMock.get
      .mockRejectedValueOnce(new Error("Fail1"))
      .mockRejectedValueOnce(new Error("Fail2"))
      .mockResolvedValueOnce({ data: { access_token: "retry_token", expires_in: 3600 } });

    const token = await getAccessToken();
    expect(token).toBe("retry_token");
    expect(axiosMock.get).toHaveBeenCalledTimes(3);
  });

  test("formatPhoneNumber: formats valid numbers", () => {
    expect(formatPhoneNumber("0708374149")).toBe("254708374149");
  });
});
