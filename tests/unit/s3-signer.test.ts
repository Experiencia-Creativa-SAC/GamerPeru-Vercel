import { afterEach, describe, expect, it, vi } from "vitest";
import { S3Signer, StorageTimeoutError, withStorageDeadline } from "@/lib/storage/s3-signer";

const config = {
  endpoint: "http://127.0.0.1:9000/s3",
  region: "auto",
  accessKeyId: "test",
  secretAccessKey: "test-secret",
  pathStyle: true,
};
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("firmante ligero de medios", () => {
  it("firma las tres cabeceras, caducidad y claves escapadas con path-style", async () => {
    const url = new URL(
      await new S3Signer(config).presignPut({
        bucket: "public-media",
        key: "folder/foto uno.webp",
        contentType: "image/webp",
        cacheControl: "public, max-age=31536000, immutable",
        contentLength: 100,
        expiresInSeconds: 900,
      })
    );
    expect(url.searchParams.get("X-Amz-SignedHeaders")).toBe(
      "cache-control;content-length;content-type;host"
    );
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
    expect(url.pathname).toBe("/s3/public-media/folder/foto%20uno.webp");
    expect(url.searchParams.get("X-Amz-Signature")).toMatch(/^[a-f0-9]{64}$/);
  });
  it("R2 nativo usa el bucket como subdominio", async () => {
    const url = await new S3Signer({
      ...config,
      endpoint: "https://account.r2.cloudflarestorage.com",
      pathStyle: false,
    }).presignPut({
      bucket: "public",
      key: "foto.jpg",
      contentType: "image/jpeg",
      cacheControl: "immutable",
      contentLength: 10,
      expiresInSeconds: 900,
    });
    expect(new URL(url).hostname).toBe("public.account.r2.cloudflarestorage.com");
  });
  it("HEAD devuelve ausencia solo con 404, falla cerrado en 500 y sin longitud", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    const signer = new S3Signer(config);
    expect(await signer.head({ bucket: "public", key: "x" })).toBeNull();
    await expect(signer.head({ bucket: "public", key: "x" })).rejects.toThrow("500");
    await expect(signer.head({ bucket: "public", key: "x" })).rejects.toThrow("longitud");
  });
  it("DELETE exige confirmación del almacenamiento y trata 204 como un reintento válido", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
    );
    const signer = new S3Signer(config);
    const object = { bucket: "public", key: "images/example.webp" };
    await expect(signer.delete(object)).rejects.toThrow("no confirmó");
    await expect(signer.delete(object)).resolves.toBeUndefined();
  });
  it("acota la lectura aun si el proveedor ignora Range", async () => {
    const fetch = vi.fn(async (_url: string, _options?: RequestInit) => {
      const response = new Response(new Uint8Array(9000));
      // Model a runtime retaining an unread clone of the response.
      return response.clone();
    });
    vi.stubGlobal("fetch", fetch);
    const result = await new S3Signer(config).getRange({
      bucket: "public",
      key: "x",
      start: 0,
      end: 4095,
    });
    expect(result?.length).toBe(4096);
    const [url, options] = fetch.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:9000/s3/public/x");
    expect(new Headers(options?.headers).get("range")).toBe("bytes=0-4095");
    expect(new Headers(options?.headers).get("authorization")).toMatch(/^AWS4-HMAC-SHA256 /);
    expect(options).toMatchObject({ cache: "no-store", signal: expect.any(AbortSignal) });
  });
  it("vence aunque el runtime ignore la señal y las operaciones pendientes", async () => {
    vi.useFakeTimers();
    let activeSignal: AbortSignal | undefined;
    const pending = withStorageDeadline((signal) => {
      activeSignal = signal;
      return new Promise(() => {});
    });
    const rejected = expect(pending).rejects.toBeInstanceOf(StorageTimeoutError);
    await vi.advanceTimersByTimeAsync(9999);
    expect(activeSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(activeSignal?.aborted).toBe(true);
  });
  it("devuelve un error HTTP aunque cancelar el cuerpo nunca termine", async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}));
    vi.stubGlobal(
      "fetch",
      async () => new Response(new ReadableStream({ cancel }), { status: 503 })
    );
    await expect(
      new S3Signer(config).getRange({ bucket: "public", key: "x", start: 0, end: 4095 })
    ).rejects.toThrow("503");
    expect(cancel).toHaveBeenCalledOnce();
  });
});
