import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const storefrontOrigin = "https://gamerperu.com";
export const loopbackPort = 3449;

export async function startLoopbackOrigin() {
  const tls = mkdtempSync(join(tmpdir(), "gp-ga4-tls-"));
  const key = join(tls, "key.pem");
  const cert = join(tls, "cert.pem");
  try {
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-subj",
        "/CN=gamerperu.com",
        "-days",
        "1",
        "-keyout",
        key,
        "-out",
        cert,
      ],
      { stdio: "ignore" }
    );
    // Let the browser follow real redirects. The proxy has a single local upstream.
    const server = createServer(
      { key: readFileSync(key), cert: readFileSync(cert) },
      (incoming, outgoing) => {
        if (incoming.method !== "GET" && incoming.method !== "HEAD") {
          outgoing.writeHead(405).end();
          return;
        }
        const upstream = request(
          {
            hostname: "127.0.0.1",
            port: 3419,
            path: incoming.url,
            method: incoming.method,
            headers: { ...incoming.headers, host: "localhost:3419" },
          },
          (response) => {
            const headers = response.headers;
            if (headers.location?.startsWith("http://localhost:3419/")) {
              headers.location =
                storefrontOrigin + headers.location.slice("http://localhost:3419".length);
            }
            outgoing.writeHead(response.statusCode ?? 502, headers);
            response.pipe(outgoing);
          }
        );
        upstream.on("error", () => outgoing.destroy());
        outgoing.on("close", () => upstream.destroy());
        upstream.end();
      }
    );
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(loopbackPort, "127.0.0.1", resolve);
    });
    return () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      });
  } finally {
    rmSync(tls, { recursive: true, force: true });
  }
}
