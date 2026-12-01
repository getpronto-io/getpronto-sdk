import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { APIError, HttpClient } from "../src/core/http-client";
import { FileAPI } from "../src/api/files";

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });

const ok = () => json(200, { ok: true });
const rateLimited = (headers: Record<string, string> = {}) =>
  json(429, { error: "Too Many Requests" }, headers);

describe("HttpClient", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let sleep: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
    sleep = vi
      .spyOn(HttpClient.prototype as any, "sleep")
      .mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const client = (config: { retries?: number; timeout?: number } = {}) =>
    new HttpClient({ apiKey: "pronto_sk_test", ...config });

  describe("retries", () => {
    it("does not retry by default", async () => {
      fetchMock.mockResolvedValue(json(503, {}));
      await expect(client().get("/files")).rejects.toMatchObject({ status: 503 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("retries a GET on 5xx and then succeeds", async () => {
      fetchMock
        .mockResolvedValueOnce(json(502, {}))
        .mockResolvedValueOnce(json(503, {}))
        .mockResolvedValueOnce(ok());

      const res = await client({ retries: 2 }).get("/files");

      expect(res.data).toEqual({ ok: true });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("retries a GET on a network error", async () => {
      fetchMock
        .mockRejectedValueOnce(new TypeError("fetch failed"))
        .mockResolvedValueOnce(ok());

      await client({ retries: 1 }).get("/files");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("gives up after the configured number of retries", async () => {
      fetchMock.mockImplementation(async () => json(500, { message: "boom" }));
      await expect(client({ retries: 2 }).get("/files")).rejects.toMatchObject({
        status: 500,
        message: "boom",
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it("does not retry a POST on 5xx or a network error, since it may have taken effect", async () => {
      fetchMock.mockResolvedValueOnce(json(500, {}));
      await expect(client({ retries: 3 }).post("/upload/confirm", {})).rejects.toBeInstanceOf(APIError);

      fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
      await expect(client({ retries: 3 }).post("/upload/confirm", {})).rejects.toMatchObject({ status: 0 });

      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("retries a rate-limited POST, waiting for Retry-After", async () => {
      fetchMock
        .mockResolvedValueOnce(rateLimited({ "Retry-After": "2" }))
        .mockResolvedValueOnce(ok());

      await client({ retries: 1 }).post("/upload/presign", {});

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledWith(2000);
    });

    it("does not wait out a long Retry-After", async () => {
      fetchMock.mockResolvedValue(rateLimited({ "Retry-After": "900" }));
      await expect(client({ retries: 3 }).get("/files")).rejects.toMatchObject({ status: 429 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("never retries a quota error", async () => {
      fetchMock.mockResolvedValue(
        json(429, { error: "quota_exceeded", metric: "bandwidth", message: "Quota exceeded" })
      );
      await expect(client({ retries: 3 }).get("/files")).rejects.toMatchObject({
        status: 429,
        body: { error: "quota_exceeded" },
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does not retry a 4xx", async () => {
      fetchMock.mockResolvedValue(json(404, { message: "File not found" }));
      await expect(client({ retries: 3 }).get("/files/x")).rejects.toMatchObject({ status: 404 });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("backs off exponentially with a cap", async () => {
      fetchMock.mockImplementation(async () => json(503, {}));
      await expect(client({ retries: 6 }).get("/files")).rejects.toBeInstanceOf(APIError);

      const delays = sleep.mock.calls.map(([ms]) => ms as number);
      expect(delays).toHaveLength(6);
      delays.forEach((ms, attempt) => {
        const ceiling = Math.min(500 * 2 ** attempt, 8000);
        expect(ms).toBeGreaterThanOrEqual(ceiling / 2);
        expect(ms).toBeLessThanOrEqual(ceiling);
      });
    });
  });

  describe("timeout", () => {
    const hangUntilAborted = (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal!.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError"))
        );
      });

    it("aborts a slow request with a Timeout error", async () => {
      fetchMock.mockImplementation(hangUntilAborted);
      await expect(client({ timeout: 20 }).get("/files")).rejects.toMatchObject({
        status: 0,
        statusText: "Timeout",
        message: "Request timed out after 20ms",
      });
    });

    it("retries a timed-out GET", async () => {
      fetchMock.mockImplementationOnce(hangUntilAborted).mockResolvedValueOnce(ok());
      await client({ timeout: 20, retries: 1 }).get("/files");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("does not abort when no timeout is set", async () => {
      fetchMock.mockImplementation(
        (_url: string, init: RequestInit) =>
          new Promise((resolve) => setTimeout(() => resolve(ok()), 30)).then((r) => {
            expect(init.signal!.aborted).toBe(false);
            return r;
          })
      );
      await expect(client().get("/files")).resolves.toMatchObject({ status: 200 });
    });

    it("does not retry when the caller aborted", async () => {
      fetchMock.mockImplementation(hangUntilAborted);
      const controller = new AbortController();
      const pending = client({ retries: 3 }).get("/files", { signal: controller.signal });
      controller.abort();
      await expect(pending).rejects.toBeInstanceOf(APIError);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});

describe("FileAPI.list", () => {
  it("passes every filter through as query params", async () => {
    const get = vi.fn().mockResolvedValue({ data: { files: [], pagination: {} } });
    const files = new FileAPI({ get } as unknown as HttpClient, "secret");

    await files.list({
      page: 2,
      pageSize: 50,
      folder: "avatars",
      search: "logo",
      sortBy: "size",
      sortOrder: "asc",
      type: "image",
    });

    const query = new URLSearchParams(get.mock.calls[0][0].split("?")[1]);
    expect(Object.fromEntries(query)).toEqual({
      page: "2",
      pageSize: "50",
      folderName: "avatars",
      search: "logo",
      sortBy: "size",
      sortOrder: "asc",
      type: "image",
    });
  });

  it("sends no filters when none are given", async () => {
    const get = vi.fn().mockResolvedValue({ data: { files: [], pagination: {} } });
    await new FileAPI({ get } as unknown as HttpClient, "secret").list();
    expect(get).toHaveBeenCalledWith("/files?");
  });
});
