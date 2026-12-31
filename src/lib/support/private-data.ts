import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

function key() {
  const key = Buffer.from(process.env.SUPPORT_DATA_KEY_V1 ?? "", "base64");
  if (key.length !== 32) throw new Error("SUPPORT_KEY_UNAVAILABLE");
  return key;
}
export function seal(text: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}
export function open(text: string) {
  const data = Buffer.from(text, "base64");
  const cipher = createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString("utf8");
}
export function digest(purpose: string, text: string) {
  return createHmac("sha256", key())
    .update(purpose + "\0" + text)
    .digest("hex");
}
export function searchKey(value: string) {
  return digest("search", value.trim().toLocaleLowerCase("es").normalize("NFC"));
}
