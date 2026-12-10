import { readFileSync } from "node:fs";
import { parseConfigFileTextToJson } from "typescript";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ init: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@opennextjs/cloudflare", () => ({ initOpenNextCloudflareForDev: mocks.init }));
vi.mock("@sentry/nextjs", () => ({ withSentryConfig: (config: unknown) => config }));

beforeEach(() => {
  vi.resetModules();
  mocks.init.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

it("usa los bindings de desarrollo al iniciar Next local", async () => {
  vi.stubEnv("NODE_ENV", "development");
  await import("../../next.config");
  expect(mocks.init).toHaveBeenCalledExactlyOnceWith({ configPath: "wrangler.dev.jsonc" });
});

it("no inicia el proxy de desarrollo en el build de Cloudflare", async () => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("GP_DEPLOY_TARGET", "cloudflare");
  const { default: config } = await import("../../next.config");
  expect(mocks.init).not.toHaveBeenCalled();
  expect(config.images).toMatchObject({
    loader: "custom",
    loaderFile: "./src/lib/media/static-image-loader.ts",
  });
});

it.each(["wrangler.jsonc", "wrangler.dev.jsonc"])(
  "%s omite el binding de transformaciones",
  (file) => {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    const parsed = parseConfigFileTextToJson(file, source);
    expect(parsed.error).toBeUndefined();
    expect(parsed.config.images).toEqual({ url_transformations: { enabled: false } });
    expect(parsed.config.preview_urls).toBe(false);
    expect(source).not.toMatch(/"(?:binding|name)"\s*:\s*"IMAGES"|"type"\s*:\s*"images"/i);
  }
);
