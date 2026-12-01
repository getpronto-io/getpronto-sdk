import { describe, expect, it, vi } from "vitest";
import { getprontoLoader } from "../src";
import { FileAPI } from "../src/api/files";
import type { HttpClient } from "../src/core/http-client";

const SRC = "https://api.getpronto.io/v1/file/user-1/photo.jpg";

describe("getprontoLoader", () => {
  it("requests the width with automatic format and quality", () => {
    expect(getprontoLoader({ src: SRC, width: 828 })).toBe(
      `${SRC}?w=828&q=auto&format=auto`
    );
  });

  it("uses the quality Next passes when set", () => {
    expect(getprontoLoader({ src: SRC, width: 640, quality: 60 })).toBe(
      `${SRC}?w=640&q=60&format=auto`
    );
  });

  it("returns a different URL per width, so srcset candidates differ", () => {
    const urls = [640, 1080, 1920].map((width) => getprontoLoader({ src: SRC, width }));
    expect(new Set(urls).size).toBe(3);
  });

  it("overrides transform params already on the URL rather than duplicating them", () => {
    const url = new URL(getprontoLoader({ src: `${SRC}?w=50&gray=true`, width: 1200 }));
    expect(url.searchParams.getAll("w")).toEqual(["1200"]);
    expect(url.searchParams.get("gray")).toBe("true");
  });

  it("passes relative paths (local public/ images) through unchanged", () => {
    expect(getprontoLoader({ src: "/logo.png", width: 256 })).toBe("/logo.png");
  });
});

describe("FileAPI.iterate", () => {
  const page = (ids: string[], pageNo: number, totalPages: number) => ({
    data: {
      files: ids.map((id) => ({ id })),
      pagination: { page: pageNo, pageSize: 100, totalCount: 0, totalPages },
    },
  });

  const filesApi = (get: ReturnType<typeof vi.fn>, keyType: "secret" | "public" = "secret") =>
    new FileAPI({ get } as unknown as HttpClient, keyType);

  const collect = async (it: AsyncIterable<{ id: string }>) => {
    const ids: string[] = [];
    for await (const f of it) ids.push(f.id);
    return ids;
  };

  it("walks every page in order, 100 per page by default", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(page(["a", "b"], 1, 3))
      .mockResolvedValueOnce(page(["c", "d"], 2, 3))
      .mockResolvedValueOnce(page(["e"], 3, 3));

    expect(await collect(filesApi(get).iterate())).toEqual(["a", "b", "c", "d", "e"]);
    expect(get).toHaveBeenCalledTimes(3);
    const params = get.mock.calls.map(([url]) => Object.fromEntries(new URLSearchParams(url.split("?")[1])));
    expect(params.map((p) => p.page)).toEqual(["1", "2", "3"]);
    expect(params.every((p) => p.pageSize === "100")).toBe(true);
  });

  it("passes filters through on every page", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(page(["a"], 1, 2))
      .mockResolvedValueOnce(page(["b"], 2, 2));

    await collect(filesApi(get).iterate({ folder: "avatars", type: "image", pageSize: 10 }));

    for (const [url] of get.mock.calls) {
      const p = Object.fromEntries(new URLSearchParams(url.split("?")[1]));
      expect(p).toMatchObject({ folderName: "avatars", type: "image", pageSize: "10" });
    }
  });

  it("makes one request and yields nothing for an empty account", async () => {
    const get = vi.fn().mockResolvedValue(page([], 1, 0));
    expect(await collect(filesApi(get).iterate())).toEqual([]);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("stops early when the caller breaks, without fetching more pages", async () => {
    const get = vi
      .fn()
      .mockResolvedValueOnce(page(["a", "b"], 1, 5))
      .mockResolvedValueOnce(page(["c", "d"], 2, 5));

    for await (const f of filesApi(get).iterate()) {
      if (f.id === "a") break;
    }
    expect(get).toHaveBeenCalledTimes(1);
  });

  it("refuses public keys", async () => {
    const get = vi.fn();
    await expect(collect(filesApi(get, "public").iterate())).rejects.toThrow(
      "files.list() requires a secret API key"
    );
    expect(get).not.toHaveBeenCalled();
  });
});
