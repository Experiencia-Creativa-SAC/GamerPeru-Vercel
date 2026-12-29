import "server-only";
import { timingSafeEqual } from "node:crypto";

export async function verifyResendDelivery(
  body: string,
  headers: Headers,
  secret: string,
  now = Date.now()
) {
  const id = headers.get("svix-id") ?? "";
  const timestamp = headers.get("svix-timestamp") ?? "";
  const signatures = headers.get("svix-signature") ?? "";
  const bytes = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  if (
    !/^msg_[a-z0-9]{4,100}$/i.test(id) ||
    !/^[0-9]{10}$/.test(timestamp) ||
    Math.abs(now / 1000 - Number(timestamp)) > 300 ||
    signatures.length > 1024 ||
    !secret.startsWith("whsec_") ||
    bytes.length < 16
  )
    return false;
  const key = await crypto.subtle.importKey(
    "raw",
    Uint8Array.from(bytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const expected = Buffer.from(
    await crypto.subtle.sign(
      "HMAC",
      key,
      new TextEncoder().encode(id + "." + timestamp + "." + body)
    )
  );
  return signatures.split(" ").some((signature) => {
    if (!/^v1,[a-z0-9+/]{43}=$/i.test(signature)) return false;
    const candidate = Buffer.from(signature.slice(3), "base64");
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  });
}
