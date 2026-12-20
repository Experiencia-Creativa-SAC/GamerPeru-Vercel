import "server-only";

import { AwsClient } from "aws4fetch";
import { serverEnv } from "@/config/server-env";

export interface S3SignerConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  pathStyle: boolean;
}

const STORAGE_TIMEOUT_MS = 10_000;

export class StorageTimeoutError extends Error {
  constructor() {
    super("El almacenamiento excedió el tiempo de espera.");
  }
}

export async function withStorageDeadline<T>(
  operation: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new StorageTimeoutError();
      reject(error);
      controller.abort(error);
    }, STORAGE_TIMEOUT_MS);
  });
  try {
    // The deadline settles even if fetch, a body read or cancellation ignores the signal.
    return await Promise.race([operation(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function discardBody(body: { cancel(): Promise<void> } | null | undefined) {
  void body?.cancel().catch(() => {});
}

export class S3Signer {
  private readonly client: AwsClient;

  constructor(private readonly config: S3SignerConfig) {
    this.client = new AwsClient({ ...config, service: "s3", retries: 0 });
  }

  private objectUrl(bucket: string, key: string): URL {
    const url = new URL(this.config.endpoint);
    const encodedKey = key.split("/").map(encodeURIComponent).join("/");
    if (this.config.pathStyle) {
      url.pathname = `${url.pathname.replace(/\/$/, "")}/${encodeURIComponent(bucket)}/${encodedKey}`;
    } else {
      url.hostname = `${bucket}.${url.hostname}`;
      url.pathname = `/${encodedKey}`;
    }
    return url;
  }

  async presignPut(p: {
    bucket: string;
    key: string;
    contentType: string;
    cacheControl: string;
    contentLength: number;
    expiresInSeconds: number;
  }): Promise<string> {
    const url = this.objectUrl(p.bucket, p.key);
    url.searchParams.set("X-Amz-Expires", String(p.expiresInSeconds));
    const signed = await this.client.sign(url, {
      method: "PUT",
      headers: {
        "content-type": p.contentType,
        "cache-control": p.cacheControl,
        "content-length": String(p.contentLength),
      },
      aws: { signQuery: true, allHeaders: true },
    });
    return signed.url;
  }

  private async send(
    p: { bucket: string; key: string },
    init: RequestInit,
    signal: AbortSignal
  ): Promise<Response> {
    const request = await this.client.sign(this.objectUrl(p.bucket, p.key), init);
    signal.throwIfAborted();
    // Keep the signal on fetch options. Next folds options into the Request when passed a Request.
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      cache: "no-store",
      signal,
    });
    if (signal.aborted || !response.ok) {
      discardBody(response.body);
      signal.throwIfAborted();
    }
    if (!response.ok && response.status !== 404) {
      throw new Error(`La operación de almacenamiento falló (${response.status}).`);
    }
    return response;
  }

  async head(
    p: { bucket: string; key: string },
    signal?: AbortSignal
  ): Promise<{ contentLength: number; contentType: string | undefined } | null> {
    if (!signal) return withStorageDeadline((signal) => this.head(p, signal));
    const response = await this.send(p, { method: "HEAD" }, signal);
    if (response.status === 404) return null;
    const rawLength = response.headers.get("content-length");
    const contentLength = Number(rawLength);
    if (rawLength === null || !Number.isSafeInteger(contentLength) || contentLength < 0) {
      throw new Error("HEAD de almacenamiento sin longitud válida.");
    }
    return { contentLength, contentType: response.headers.get("content-type") ?? undefined };
  }

  async getRange(
    p: { bucket: string; key: string; start: number; end: number },
    signal?: AbortSignal
  ): Promise<Uint8Array | null> {
    if (!signal) return withStorageDeadline((signal) => this.getRange(p, signal));
    const response = await this.send(
      p,
      { method: "GET", headers: { Range: `bytes=${p.start}-${p.end}` } },
      signal
    );
    if (response.status === 404) return null;
    // A storage provider ignoring Range must never make us buffer the full object.
    const reader = response.body?.getReader();
    if (!reader) return null;
    const limit = p.end - p.start + 1;
    const result = new Uint8Array(limit);
    let length = 0;
    const cancel = () => {
      discardBody(reader);
      reader.releaseLock();
    };
    signal.addEventListener("abort", cancel, { once: true });
    try {
      while (length < limit) {
        const chunk = await reader.read();
        signal.throwIfAborted();
        if (chunk.done) break;
        const part = chunk.value.subarray(0, limit - length);
        result.set(part, length);
        length += part.length;
      }
    } finally {
      signal.removeEventListener("abort", cancel);
      if (!signal.aborted) cancel();
    }
    return result.slice(0, length);
  }

  async delete(p: { bucket: string; key: string }): Promise<void> {
    await withStorageDeadline(async (signal) => {
      const response = await this.send(p, { method: "DELETE" }, signal);
      if (!response.ok) throw new Error("R2 no confirmó la eliminación del objeto.");
      discardBody(response.body);
    });
  }
}

let mediaSigner: S3Signer | undefined;

export function getMediaS3Signer(): S3Signer {
  return (mediaSigner ??= new S3Signer({
    endpoint:
      serverEnv.S3_ENDPOINT?.trim() ??
      `https://${serverEnv.R2_ACCOUNT_ID?.trim()}.r2.cloudflarestorage.com`,
    region: serverEnv.S3_ENDPOINT ? (serverEnv.S3_REGION?.trim() ?? "auto") : "auto",
    accessKeyId: serverEnv.R2_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: serverEnv.R2_SECRET_ACCESS_KEY?.trim() ?? "",
    pathStyle: Boolean(serverEnv.S3_ENDPOINT),
  }));
}
