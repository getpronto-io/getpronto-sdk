import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GetProntoClient from "../src";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("folders and files.move", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const secret = () =>
    new GetProntoClient({ apiKey: "pronto_sk_test", baseUrl: "https://api.test/v1" });

  const lastCall = () => {
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    return { url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined };
  };

  it("lists folders", async () => {
    const payload = {
      folders: [{ id: "f1", name: "avatars", fileCount: 3, createdAt: "2026-01-01" }],
      unfiledCount: 2,
      totalCount: 5,
    };
    fetchMock.mockResolvedValue(json(200, payload));

    const res = await secret().folders.list();

    expect(lastCall()).toMatchObject({ url: "https://api.test/v1/folders", method: "GET" });
    expect(res.data).toEqual(payload);
  });

  it("creates a folder and returns it", async () => {
    fetchMock.mockResolvedValue(
      json(201, { message: "Folder created", folder: { id: "f1", name: "avatars", createdAt: "x" } })
    );

    const res = await secret().folders.create("avatars");

    expect(lastCall()).toMatchObject({ method: "POST", body: { name: "avatars" } });
    expect(res.data).toEqual({ id: "f1", name: "avatars", createdAt: "x" });
  });

  it("surfaces a duplicate name as a 409 APIError", async () => {
    fetchMock.mockResolvedValue(json(409, { message: "A folder with this name already exists" }));
    await expect(secret().folders.create("avatars")).rejects.toMatchObject({
      status: 409,
      message: "A folder with this name already exists",
    });
  });

  it("renames with PUT", async () => {
    fetchMock.mockResolvedValue(
      json(200, { message: "Folder renamed", folder: { id: "f1", name: "profile" } })
    );

    const res = await secret().folders.rename("f1", "profile");

    expect(lastCall()).toMatchObject({
      url: "https://api.test/v1/folders/f1",
      method: "PUT",
      body: { name: "profile" },
    });
    expect(res.data).toEqual({ id: "f1", name: "profile" });
  });

  it("deletes a folder", async () => {
    fetchMock.mockResolvedValue(json(200, { message: "Folder deleted" }));
    await secret().folders.delete("f1");
    expect(lastCall()).toMatchObject({ url: "https://api.test/v1/folders/f1", method: "DELETE" });
  });

  it("moves one or many files, and null means unfiled", async () => {
    fetchMock.mockImplementation(async () => json(200, { message: "Files moved", count: 2 }));
    const client = secret();

    const res = await client.files.move(["a", "b"], "f1");
    expect(lastCall()).toMatchObject({
      url: "https://api.test/v1/files/move",
      method: "PUT",
      body: { fileIds: ["a", "b"], folderId: "f1" },
    });
    expect(res.data).toEqual({ count: 2 });

    await client.files.move("a", null);
    expect(lastCall().body).toEqual({ fileIds: ["a"], folderId: null });
  });

  it("rejects an empty move without calling the API", async () => {
    await expect(secret().files.move([], "f1")).rejects.toThrow("at least one file id");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks folder methods and move for public keys before any request", async () => {
    const pub = new GetProntoClient({ apiKey: "pronto_pk_test" });
    await expect(pub.folders.list()).rejects.toThrow("folders.list() requires a secret API key");
    await expect(pub.folders.create("x")).rejects.toThrow("secret API key");
    await expect(pub.folders.rename("f1", "x")).rejects.toThrow("secret API key");
    await expect(pub.folders.delete("f1")).rejects.toThrow("secret API key");
    await expect(pub.files.move("a", null)).rejects.toThrow("files.move() requires a secret API key");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("files.rename", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("PATCHes the new name and returns the updated file", async () => {
    const file = { id: "f1", name: "Team photo.jpg", secureUrl: "https://x/y.jpg" };
    fetchMock.mockResolvedValue(json(200, { message: "File renamed", file }));

    const client = new GetProntoClient({ apiKey: "pronto_sk_test", baseUrl: "https://api.test/v1" });
    const res = await client.files.rename("f1", "Team photo.jpg");

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.test/v1/files/f1");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ name: "Team photo.jpg" });
    expect(res.data).toEqual(file);
  });

  it("surfaces validation errors as an APIError", async () => {
    fetchMock.mockResolvedValue(json(400, { message: "File name can't contain slashes or control characters" }));
    const client = new GetProntoClient({ apiKey: "pronto_sk_test", baseUrl: "https://api.test/v1" });
    await expect(client.files.rename("f1", "a/b")).rejects.toMatchObject({ status: 400 });
  });

  it("is blocked for public keys before any request", async () => {
    const client = new GetProntoClient({ apiKey: "pronto_pk_test" });
    await expect(client.files.rename("f1", "x")).rejects.toThrow("files.rename() requires a secret API key");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
