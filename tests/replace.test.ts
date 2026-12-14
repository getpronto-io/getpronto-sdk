import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GetProntoClient from "../src";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("files.replace", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const client = (apiKey = "pronto_sk_test") =>
    new GetProntoClient({ apiKey, baseUrl: "https://api.test/v1" });

  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

  it("presigns, uploads to storage, then confirms against the same file", async () => {
    const file = { id: "file 1", name: "hero.jpg", secureUrl: "https://cdn.test/hero.jpg" };
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: "https://b2.test/put", pendingUploadId: "p1", expiresIn: 3600 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(json(200, { message: "File replaced", file }));

    const res = await client().files.replace("file 1", png, { filename: "hero.png", mimeType: "image/png" });

    const [presignUrl, presignInit] = fetchMock.mock.calls[0];
    expect(presignUrl).toBe("https://api.test/v1/files/file%201/replace/presign");
    expect(JSON.parse(presignInit.body)).toEqual({ filename: "hero.png", mimetype: "image/png", size: png.length });

    const [putUrl, putInit] = fetchMock.mock.calls[1];
    expect(putUrl).toBe("https://b2.test/put");
    expect(putInit).toMatchObject({ method: "PUT", headers: { "Content-Type": "image/png" } });

    const [confirmUrl, confirmInit] = fetchMock.mock.calls[2];
    expect(confirmUrl).toBe("https://api.test/v1/files/file%201/replace/confirm");
    expect(JSON.parse(confirmInit.body)).toEqual({ pendingUploadId: "p1" });

    expect(res.data).toEqual(file);
  });

  it("surfaces the Pro requirement as a 403 APIError", async () => {
    fetchMock.mockResolvedValue(json(403, { message: "Replacing an image is a Pro feature.", code: "PRO_REQUIRED" }));
    await expect(
      client().files.replace("f1", png, { filename: "a.png", mimeType: "image/png" })
    ).rejects.toMatchObject({ status: 403, message: "Replacing an image is a Pro feature." });
  });

  it("throws when the storage upload fails, without confirming", async () => {
    fetchMock
      .mockResolvedValueOnce(json(200, { uploadUrl: "https://b2.test/put", pendingUploadId: "p1", expiresIn: 3600 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(
      client().files.replace("f1", png, { filename: "a.png", mimeType: "image/png" })
    ).rejects.toThrow("Direct upload failed with status 500");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("needs a secret key", async () => {
    await expect(
      client("pronto_pk_test").files.replace("f1", png, { filename: "a.png", mimeType: "image/png" })
    ).rejects.toThrow(/requires a secret API key/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
