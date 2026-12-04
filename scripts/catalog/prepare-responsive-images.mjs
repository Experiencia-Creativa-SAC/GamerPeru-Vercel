import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import sharp from "sharp";
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import {
  IMAGE_INDEX_KEY,
  IMAGE_INDEX_MAX_BYTES,
  INDEX_ROW_BYTES,
  PUBLIC_PHOTO_PREFIXES,
  isPublicPhotoKey,
  photoId,
  photoLookupKey,
  variantKey,
} from "../../src/lib/media/public-image-variants.ts";
import { sniffImage } from "../../src/lib/media/image-sniff.ts";

const bucket = "gamerperu-public-media";
const checkpointKey = "responsive/v1/index-state.json";
const cacheControl = "public, max-age=31536000, immutable";
const maxSourceBytes = 32 * 1024 * 1024;
const maxPixels = 40_000_000;

const absent = (error) => error?.$metadata?.httpStatusCode === 404 || error?.name === "NoSuchKey";
const changed = (error) => error?.$metadata?.httpStatusCode === 412;
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const conditionalWrite = (tag) => (tag ? { IfMatch: tag } : { IfNoneMatch: "*" });
const variantSizes = (key) =>
  key.toLowerCase().endsWith(".webp") ? [320, 768] : [320, 768, "full"];

async function list(send, prefix) {
  const items = [];
  let token;
  do {
    const result = await send(
      new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })
    );
    items.push(...(result.Contents ?? []));
    token = result.NextContinuationToken;
  } while (token);
  return items;
}

async function object(send, command) {
  try {
    return await send(command);
  } catch (error) {
    if (absent(error)) return null;
    throw error;
  }
}

async function bytes(send, key, entry, range) {
  const result = await send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      IfMatch: entry.ETag,
      Range: range,
    })
  );
  if (!result.Body) throw new Error("Missing object body");
  return Buffer.from(await result.Body.transformToByteArray());
}

function validWidth(value) {
  if (!Number.isInteger(value) || value < 1 || value > 20000)
    throw new Error("Invalid image width");
  return value;
}

function widthOfWebp(buffer) {
  const image = sniffImage(buffer);
  if (image?.format !== "webp") throw new Error("Invalid WebP header");
  return validWidth(image.width);
}

export function packIndex(rows) {
  const entries = Object.entries(rows).sort(([a], [b]) => a.localeCompare(b));
  const data = Buffer.alloc(entries.length * INDEX_ROW_BYTES);
  if (data.length > IMAGE_INDEX_MAX_BYTES)
    throw new Error("Public image index exceeds its size limit");
  entries.forEach(([id, { widths }], i) => {
    const [left, right] = id.split(":").map(Number);
    const offset = i * INDEX_ROW_BYTES;
    data.writeUInt32BE(left, offset);
    data.writeUInt32BE(right, offset + 4);
    widths.forEach((width, j) => data.writeUInt16BE(width, offset + 8 + j * 2));
  });
  return data;
}

async function storedWebpWidth(send, key, entry, readOriginal = () => bytes(send, key, entry)) {
  const header = await bytes(send, key, entry, "bytes=0-255");
  const hasExif = header.toString("ascii", 12, 16) === "VP8X" && (header[20] & 8) !== 0;
  if (!hasExif) return widthOfWebp(header);
  const metadata = await sharp(await readOriginal(), { limitInputPixels: maxPixels }).metadata();
  return validWidth(metadata.autoOrient.width);
}

async function prepare(send, source, variants, upload) {
  const key = source.Key;
  if (!source.ETag || !source.Size || source.Size > maxSourceBytes)
    throw new Error("Unsupported source size");
  const webp = key.toLowerCase().endsWith(".webp");
  const sizes = variantSizes(key);
  let input;
  const original = async () => (input ??= await bytes(send, key, source));
  const widths = [0, 0, 0, webp ? await storedWebpWidth(send, key, source, original) : 0];
  const tags = [];
  for (const [index, size] of sizes.entries()) {
    const destination = variantKey(key, size);
    const existing = variants.get(destination);
    if (existing?.Size && existing.ETag) {
      if (source.LastModified > existing.LastModified) {
        throw new Error("The original changed at an immutable key; publish it under a new key");
      }
      widths[index] = await storedWebpWidth(send, destination, existing);
      tags.push(existing.ETag);
    } else {
      let pipeline = sharp(await original(), {
        animated: true,
        limitInputPixels: maxPixels,
      }).autoOrient();
      if (size !== "full") pipeline = pipeline.resize({ width: size, withoutEnlargement: true });
      const result = await pipeline
        .webp({ quality: size === "full" ? 87 : 83, effort: 4 })
        .toBuffer();
      widths[index] = widthOfWebp(result);
      if (upload) {
        try {
          const response = await send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: destination,
              Body: result,
              ContentType: "image/webp",
              CacheControl: cacheControl,
              IfNoneMatch: "*",
            })
          );
          if (!response.ETag) throw new Error("Missing variant ETag");
          tags.push(response.ETag);
        } catch (error) {
          if (changed(error))
            throw new Error("Variant already written by another run; retry against its ETag");
          throw error;
        }
      }
    }
    if (size !== "full" && widths[index] > size) throw new Error("Unexpected variant width");
  }
  return { tag: source.ETag, tags, widths };
}

export async function publishResponsiveImages(
  send,
  { upload, limit, exportExistingIndex, log = console } = {}
) {
  if (upload && exportExistingIndex) throw new Error("Index export is read-only.");
  // A concurrent publication must not be overwritten by an older inventory snapshot.
  const currentIndex = upload
    ? await object(send, new HeadObjectCommand({ Bucket: bucket, Key: IMAGE_INDEX_KEY }))
    : null;
  const jobs = await Promise.all([
    ...PUBLIC_PHOTO_PREFIXES.map((prefix) => list(send, prefix)),
    list(send, "responsive/v1/"),
    object(send, new GetObjectCommand({ Bucket: bucket, Key: checkpointKey })),
  ]);
  const checkpoint = jobs.pop();
  const previous = checkpoint ? JSON.parse(await checkpoint.Body.transformToString()) : {};
  const oldRows = previous.rows ?? {};
  const retryState = {};
  const now = Date.now();
  const variants = new Map(jobs.pop().map((entry) => [entry.Key, entry]));
  const originals = jobs.flat().filter(({ Key }) => Key && isPublicPhotoKey(Key));
  const ids = new Map();
  for (const entry of originals) {
    const id = photoLookupKey(...photoId(entry.Key));
    ids.set(id, ids.has(id) ? null : entry);
  }
  const rows = {};
  const pending = [];
  let missingVariants = 0;
  for (const [id, source] of ids) {
    if (!source) {
      log.warn("Public image index collision:", id);
      continue;
    }
    const prior = oldRows[id];
    const stored = variantSizes(source.Key).map((size) =>
      variants.get(variantKey(source.Key, size))
    );
    if (exportExistingIndex && !stored.every((entry) => entry?.Size && entry.ETag)) {
      missingVariants++;
      continue;
    }
    if (
      prior?.tag === source.ETag &&
      stored.every((entry, i) => entry?.ETag && entry.ETag === prior.tags?.[i])
    ) {
      rows[id] = prior;
    } else if (previous.retries?.[id]?.tag === source.ETag && previous.retries[id].after > now) {
      retryState[id] = previous.retries[id];
    } else {
      pending.push({ id, source });
    }
  }
  pending.sort((a, b) => Number(b.source.LastModified) - Number(a.source.LastModified));
  const batch = pending.slice(0, limit ?? 200);
  let cursor = 0;
  let failures = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, batch.length) }, async () => {
      while (cursor < batch.length) {
        const { id, source } = batch[cursor++];
        try {
          rows[id] = await prepare(send, source, variants, upload);
        } catch (error) {
          failures++;
          const retry = previous.retries?.[id];
          const attempts = retry?.tag === source.ETag ? retry.attempts + 1 : 1;
          retryState[id] = {
            tag: source.ETag,
            attempts,
            after: now + Math.min(12 * 60, 15 * 2 ** Math.min(6, attempts - 1)) * 60_000,
          };
          log.error(source.Key, error.message);
        }
      }
    })
  );
  const index = packIndex(rows);
  if (exportExistingIndex && !failures && index.length > 0) await exportExistingIndex(index);
  const ordered = (entries) =>
    Object.fromEntries(Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)));
  const checkpointBody = JSON.stringify({ rows: ordered(rows), retries: ordered(retryState) });
  if (upload && checkpointBody !== JSON.stringify(previous)) {
    await send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: checkpointKey,
        Body: checkpointBody,
        ContentType: "application/json",
        CacheControl: "private, no-store",
        ...conditionalWrite(checkpoint?.ETag),
      })
    );
  }
  if (upload) {
    const fingerprint = hash(index);
    if (currentIndex?.Metadata?.sha256 !== fingerprint) {
      await send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: IMAGE_INDEX_KEY,
          Body: index,
          ContentType: "application/octet-stream",
          CacheControl: "public, max-age=60, s-maxage=120",
          Metadata: { sha256: fingerprint },
          ...conditionalWrite(currentIndex?.ETag),
        })
      );
    }
  }
  return {
    originals: originals.length,
    indexed: Object.keys(rows).length,
    remaining: pending.length - batch.length,
    deferred: Object.keys(retryState).length,
    failures,
    ...(exportExistingIndex ? { missingVariants, sha256: hash(index) } : {}),
    bytes: index.length,
  };
}

async function main() {
  const { IMAGE_R2_ACCOUNT_ID, IMAGE_R2_ACCESS_KEY_ID, IMAGE_R2_SECRET_ACCESS_KEY } = process.env;
  if (
    !/^[a-f0-9]{32}$/i.test(IMAGE_R2_ACCOUNT_ID ?? "") ||
    !IMAGE_R2_ACCESS_KEY_ID ||
    !IMAGE_R2_SECRET_ACCESS_KEY
  ) {
    throw new Error("Configure credentials scoped to the public media bucket");
  }
  const upload = process.argv.includes("--upload");
  const exportArg = process.argv.find((arg) => arg.startsWith("--export-existing="));
  const exportPath = exportArg?.slice("--export-existing=".length);
  if (exportArg && !exportPath) throw new Error("Provide a new path for the exported index.");
  const limit = Number(process.argv.find((arg) => arg.startsWith("--limit="))?.slice(8) ?? 200);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 5000)
    throw new Error("Limit must be 1 to 5000");
  const s3 = new S3Client({
    region: "auto",
    endpoint: `https://${IMAGE_R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    requestChecksumCalculation: "WHEN_REQUIRED",
    maxAttempts: 4,
    credentials: {
      accessKeyId: IMAGE_R2_ACCESS_KEY_ID,
      secretAccessKey: IMAGE_R2_SECRET_ACCESS_KEY,
    },
  });
  const result = await publishResponsiveImages((cmd) => s3.send(cmd), {
    upload,
    limit,
    exportExistingIndex: exportPath
      ? (index) => writeFile(exportPath, index, { flag: "wx" })
      : undefined,
  });
  console.log(JSON.stringify({ upload, ...result }));
  if (result.failures) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
