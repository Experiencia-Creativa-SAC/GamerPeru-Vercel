import { defineConfig } from "@playwright/test";
import {
  assertLocalDatabaseTarget,
  assertLocalSupabaseApiTarget,
} from "./src/lib/admin/test-target-guard";

const databaseUrl = assertLocalDatabaseTarget(process.env.DATABASE_URL);
const supabaseUrl = assertLocalSupabaseApiTarget(process.env.NEXT_PUBLIC_SUPABASE_URL);
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!publishableKey) throw new Error("Se requiere la clave pública de Supabase local.");
const origin = "http://127.0.0.1:3138";
const storageEndpoint = "http://127.0.0.1:9198";
const storageBucket = "gp-test-upload-deadline";
const useNode = process.env.MEDIA_UPLOAD_TEST_RUNTIME === "node";
const localBindings = {
  DATABASE_URL: databaseUrl,
  S3_ENDPOINT: storageEndpoint,
  S3_REGION: "us-east-1",
  R2_ACCESS_KEY_ID: "fixture-access",
  R2_SECRET_ACCESS_KEY: "fixture-secret",
  R2_PUBLIC_MEDIA_BUCKET: storageBucket,
};

// Build with NEXT_PUBLIC_SITE_URL set to origin and the local Supabase URL and publishable key.
// Run against `.open-next` by default, or against the corresponding `.next` build in Node.
export default defineConfig({
  testDir: "./tests/media-upload",
  workers: 1,
  retries: 0,
  reporter: "list",
  timeout: 35_000,
  use: { baseURL: origin, storageState: { cookies: [], origins: [] } },
  webServer: {
    command: useNode
      ? "node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3138"
      : [
          "node node_modules/wrangler/bin/wrangler.js dev --local --ip 127.0.0.1 --port 3138",
          "--persist-to .wrangler/media-upload-test",
          ...Object.entries(localBindings).map(([name, value]) => `--var "${name}:${value}"`),
        ].join(" "),
    url: `${origin}/api/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      NODE_ENV: "production",
      NEXT_PUBLIC_SITE_URL: origin,
      NEXT_PUBLIC_CDN_URL: `${origin}/media`,
      NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: publishableKey,
      DATABASE_URL: databaseUrl,
      CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
      WRANGLER_SEND_METRICS: "false",
      ...localBindings,
    },
  },
});
