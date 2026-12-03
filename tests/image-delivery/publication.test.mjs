import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import sharp from "sharp";
import { publishResponsiveImages } from "../../scripts/catalog/prepare-responsive-images.mjs";
import {
  decodeImageIndex,
  IMAGE_INDEX_KEY,
  photoId,
  photoLookupKey,
  variantKey,
} from "../../src/lib/media/public-image-variants.ts";

test("publishes measured variants once and retries a partial write without including private media", async () => {
  const recent = "home/posters/new.webp";
  const photo = "products/brand/product/small.webp";
  const privateKey = "payment-proofs/private.webp";
  const bodies = new Map();
  const operations = [];
  const early = new Date("2026-01-01");
  let failSecond = true;
  let concurrentIndex;
  const etag = (body) => '"' + createHash("sha256").update(body).digest("hex") + '"';
  const source = async (key, width) => {
    const bytes = await sharp({
      create: { width, height: 110, channels: 4, background: "#bb001180" },
    })
      .webp()
      .toBuffer();
    bodies.set(key, { bytes, ETag: etag(bytes), LastModified: early });
  };
  await source(photo, 150);
  await source(recent, 950);
  await source(privateKey, 100);
  const send = async ({ constructor: { name }, input }) => {
    assert.equal(input.Bucket, "gamerperu-public-media");
    assert.notEqual(input.Key, privateKey);
    operations.push({ name, key: input.Key, range: input.Range });
    const entry = bodies.get(input.Key);
    if (name === "ListObjectsV2Command") {
      return {
        Contents: [...bodies]
          .filter(([key]) => key.startsWith(input.Prefix))
          .map(([Key, value]) => ({
            Key,
            Size: value.bytes.length,
            ETag: value.ETag,
            LastModified: value.LastModified,
          })),
      };
    }
    if (name === "PutObjectCommand") {
      if (input.Key === variantKey(recent, 768) && failSecond)
        throw new Error("temporary storage failure");
      if (entry && input.IfMatch !== entry.ETag)
        throw Object.assign(new Error("Precondition failed"), {
          $metadata: { httpStatusCode: 412 },
        });
      if (!entry) assert.equal(input.IfNoneMatch, "*");
      const bytes = Buffer.from(input.Body);
      const ETag = etag(bytes);
      bodies.set(input.Key, { bytes, ETag, LastModified: new Date(), Metadata: input.Metadata });
      if (input.Key === "responsive/v1/index-state.json" && concurrentIndex)
        bodies.set(IMAGE_INDEX_KEY, concurrentIndex);
      return { ETag };
    }
    if (!entry) throw { name: "NoSuchKey" };
    if (input.IfMatch) assert.equal(input.IfMatch, entry.ETag);
    const bytes = input.Range ? entry.bytes.subarray(0, 256) : entry.bytes;
    return {
      ...entry,
      Body: {
        transformToString: async () => bytes.toString(),
        transformToByteArray: async () => bytes,
      },
    };
  };
  const log = { error() {}, warn() {} };
  let exported = false;
  const unprepared = await publishResponsiveImages(send, {
    limit: 10,
    exportExistingIndex() {
      exported = true;
    },
    log,
  });
  assert.equal(unprepared.missingVariants, 2);
  assert.equal(exported, false);
  assert(!operations.some((op) => op.name === "PutObjectCommand"));
  const first = await publishResponsiveImages(send, { upload: true, limit: 10, log });
  assert.equal(first.indexed, 1);
  assert.equal(first.failures, 1);
  let index = decodeImageIndex(bodies.get(IMAGE_INDEX_KEY).bytes.toString("base64"));
  assert.deepEqual(index.get(photoLookupKey(...photoId(photo))), [150, 150, 0, 150]);
  assert.equal(index.has(photoLookupKey(...photoId(recent))), false);
  const checkpoint = bodies.get("responsive/v1/index-state.json");
  const state = JSON.parse(checkpoint.bytes.toString());
  state.retries[photoLookupKey(...photoId(recent))].after = 0;
  checkpoint.bytes = Buffer.from(JSON.stringify(state));
  checkpoint.ETag = etag(checkpoint.bytes);
  failSecond = false;
  operations.length = 0;
  const second = await publishResponsiveImages(send, { upload: true, limit: 10, log });
  assert.equal(second.indexed, 2);
  index = decodeImageIndex(bodies.get(IMAGE_INDEX_KEY).bytes.toString("base64"));
  assert.deepEqual(index.get(photoLookupKey(...photoId(recent))), [320, 768, 0, 950]);
  assert(
    !operations.some((op) => op.name === "PutObjectCommand" && op.key === variantKey(recent, 320))
  );
  assert((await sharp(bodies.get(variantKey(recent, 768)).bytes).metadata()).hasAlpha);
  operations.length = 0;
  const third = await publishResponsiveImages(send, { upload: true, limit: 10, log });
  assert.equal(third.failures, 0);
  assert(!operations.some((op) => op.name === "PutObjectCommand"));
  const preview = await publishResponsiveImages(send, {
    limit: 10,
    exportExistingIndex(index) {
      exported = true;
      assert.deepEqual(index, bodies.get(IMAGE_INDEX_KEY).bytes);
    },
    log,
  });
  assert.equal(preview.missingVariants, 0);
  assert.equal(exported, true);
  assert(!operations.some((op) => op.name === "PutObjectCommand"));
  await source("products/brand/product/concurrent.webp", 350);
  concurrentIndex = { ...bodies.get(IMAGE_INDEX_KEY), ETag: '"other-publication"' };
  await assert.rejects(
    publishResponsiveImages(send, { upload: true, limit: 10, log }),
    /Precondition failed/
  );
  assert.equal(bodies.get(IMAGE_INDEX_KEY), concurrentIndex);
});
