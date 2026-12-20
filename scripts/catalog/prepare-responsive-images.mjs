import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import postgres from "postgres";
import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

// Only the public bucket. Originals, videos and private payment proofs have no write path here.
const env = process.env;
if (
  !env.R2_PUBLIC_MEDIA_BUCKET ||
  !env.R2_ACCOUNT_ID ||
  !env.R2_ACCESS_KEY_ID ||
  !env.R2_SECRET_ACCESS_KEY
) {
  throw new Error("Falta configurar el acceso al bucket público R2.");
}
const upload = process.argv.includes("--upload");
if (upload && !env.DATABASE_URL) {
  throw new Error(
    "Configura DATABASE_URL para comprobar las eliminaciones antes de publicar WebP."
  );
}
const database = upload ? postgres(env.DATABASE_URL, { max: 4, prepare: false }) : null;
const cacheDirs = process.argv
  .filter((arg) => arg.startsWith("--source-dir="))
  .map((arg) => arg.slice(13));
const bucket = env.R2_PUBLIC_MEDIA_BUCKET;
const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
});
const objects = new Map();
let token;
do {
  const page = await s3.send(
    new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token })
  );
  for (const obj of page.Contents ?? []) objects.set(obj.Key, obj);
  token = page.NextContinuationToken;
} while (token);

const sources = [...objects.values()].filter((obj) =>
  /^(products|catalog)\/.+\.(webp|jpe?g|png)$/i.test(obj.Key)
);
const stats = {
  photos: sources.length,
  completed: 0,
  errors: 0,
  published: 0,
  bytes: { original: 0, small: 0, medium: 0, full: 0 },
};
sharp.concurrency(1);
sharp.cache({ memory: 32 });
async function sourceBytes(obj) {
  const name = path.basename(obj.Key);
  if (/^[a-f\d]{64}\.webp$/.test(name)) {
    for (const dir of cacheDirs) {
      const bytes = await readFile(path.join(dir, name)).catch(() => null);
      if (
        bytes?.length === obj.Size &&
        createHash("sha256").update(bytes).digest("hex") === name.slice(0, 64)
      )
        return bytes;
    }
  }
  const original = await s3.send(
    new GetObjectCommand({ Bucket: bucket, Key: obj.Key, IfMatch: obj.ETag })
  );
  return Buffer.from(await original.Body.transformToByteArray());
}

async function prepare(obj) {
  const isWebp = obj.Key.endsWith(".webp");
  const sizes = isWebp ? [320, 768] : [320, 768, "full"];
  let bytes;
  for (const width of sizes) {
    const Key = `responsive/v1/${width}/${obj.Key}.webp`;
    let size = objects.get(Key)?.Size;
    if (!size) {
      bytes ??= await sourceBytes(obj);
      let image = sharp(bytes, { animated: true, limitInputPixels: 100_000_000 }).autoOrient();
      if (typeof width === "number") image = image.resize({ width, withoutEnlargement: true });
      let output = await image.webp({ quality: width === "full" ? 87 : 83, effort: 4 }).toBuffer();
      if (isWebp && bytes.length < output.length) {
        const meta = await sharp(bytes).metadata();
        if (meta.width <= width && (meta.orientation ?? 1) === 1) output = bytes;
      }
      size = output.length;
      if (upload) {
        try {
          const written = await database.begin(async (tx) => {
            await tx`select pg_advisory_xact_lock(hashtextextended('media-delete:' || ${obj.Key}, 0))`;
            const [removed] =
              await tx`select 1 from media_deletion_requests where object_key = ${obj.Key}`;
            if (removed) return false;
            await s3.send(
              new PutObjectCommand({
                Bucket: bucket,
                Key,
                Body: output,
                ContentType: "image/webp",
                CacheControl: "public, max-age=31536000, immutable",
                IfNoneMatch: "*",
              }),
              { abortSignal: AbortSignal.timeout(15_000) }
            );
            return true;
          });
          if (written) stats.published++;
        } catch (error) {
          if (error.$metadata?.httpStatusCode !== 412) throw error;
        }
      }
    }
    stats.bytes[width === 320 ? "small" : width === 768 ? "medium" : "full"] += size;
  }
  stats.bytes.original += obj.Size;
  if (isWebp) stats.bytes.full += obj.Size;
}

let cursor = 0;
try {
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      while (cursor < sources.length) {
        const obj = sources[cursor++];
        try {
          await prepare(obj);
          stats.completed++;
        } catch (error) {
          stats.errors++;
          console.error(obj.Key, error.name, error.$metadata?.httpStatusCode ?? error.message);
        }
        if ((stats.completed + stats.errors) % 300 === 0) console.log(JSON.stringify(stats));
      }
    })
  );
} finally {
  await database?.end();
}
console.log(JSON.stringify({ upload, ...stats }));
if (stats.errors) process.exitCode = 1;
