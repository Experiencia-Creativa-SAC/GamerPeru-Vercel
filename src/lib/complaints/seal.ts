import "server-only";

const utf8 = new TextEncoder();

function keyBytes() {
  const value = process.env.GP_COMPLAINTS_KEY_V1 ?? "";
  if (!/^[\da-f]{128}$/i.test(value)) throw new Error("Libro sin clave de datos");
  return Uint8Array.from(Buffer.from(value, "hex"));
}

async function encryptionKey() {
  const bytes = keyBytes();
  try {
    return await crypto.subtle.importKey("raw", bytes.subarray(0, 32), "AES-GCM", false, [
      "encrypt",
      "decrypt",
    ]);
  } finally {
    bytes.fill(0);
  }
}

export async function seal(value: unknown, record: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = utf8.encode(JSON.stringify(value));
  try {
    const cipher = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: utf8.encode(record) },
      await encryptionKey(),
      bytes
    );
    return [
      "v1",
      Buffer.from(iv).toString("base64url"),
      Buffer.from(cipher).toString("base64url"),
    ].join(".");
  } finally {
    bytes.fill(0);
  }
}

export async function unseal<T>(value: string, record: string): Promise<T> {
  const [version, iv, cipher] = value.split(".");
  if (version !== "v1" || !iv || !cipher) throw new Error("Formato de Libro desconocido");
  const clear = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: Uint8Array.from(Buffer.from(iv, "base64url")),
      additionalData: utf8.encode(record),
    },
    await encryptionKey(),
    Uint8Array.from(Buffer.from(cipher, "base64url"))
  );
  const bytes = new Uint8Array(clear);
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } finally {
    bytes.fill(0);
  }
}

export async function digest(kind: string, value: string) {
  const bytes = keyBytes();
  try {
    const key = await crypto.subtle.importKey(
      "raw",
      bytes.subarray(32),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"]
    );
    return Buffer.from(
      await crypto.subtle.sign("HMAC", key, utf8.encode(kind + "|" + value))
    ).toString("hex");
  } finally {
    bytes.fill(0);
  }
}
