import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { configuredDockerDatabase, Store } from "./store.js";
import { storageConfig } from "../config.js";

const configurationKeys = ["STORAGE", "DATABASE_URL", "POSTGRES_PASSWORD", "GUARDIAN_DOCKER_DATABASE"];

function isolatedEnvironment(t) {
  const saved = configurationKeys.map(key => process.env[key]);
  t.after(() => configurationKeys.forEach((key, index) => {
    if (saved[index] === undefined) delete process.env[key];
    else process.env[key] = saved[index];
  }));
  configurationKeys.forEach(key => delete process.env[key]);
}

test("construction without arguments uses the central PostgreSQL defaults without connecting", async t => {
  isolatedEnvironment(t);
  const store = new Store();
  try {
    assert.ok(store.pool);
    assert.equal(store.pool.options.connectionString, storageConfig({}).databaseUrl);
    assert.equal(store.pool.options.connectionTimeoutMillis, 5000);
    assert.equal(store.pool.totalCount, 0);
  } finally {
    await store.pool?.end();
  }
});

test("construction without arguments reads memory storage at call time", async t => {
  isolatedEnvironment(t);
  process.env.STORAGE = "memory";
  process.env.DATABASE_URL = "postgres://example.invalid/unused";
  const memory = new Store();
  assert.equal(memory.pool, null);
  assert.equal(await memory.init(), null);

  process.env.STORAGE = "postgres";
  const postgres = new Store();
  try {
    assert.ok(postgres.pool);
    assert.equal(postgres.pool.options.connectionString, storageConfig().databaseUrl);
    assert.equal(postgres.pool.totalCount, 0);
  } finally {
    await postgres.pool?.end();
  }
});

test("explicit storage selection still overrides the environment for callers such as the launcher", async t => {
  isolatedEnvironment(t);
  process.env.STORAGE = "memory";
  const postgres = new Store(false);
  try {
    assert.ok(postgres.pool);
    assert.equal(new Store(true).pool, null);
    assert.equal(postgres.pool.totalCount, 0);
  } finally {
    await postgres.pool?.end();
  }
});

test("store imports and detects the configured project database without connecting", t => {
  isolatedEnvironment(t);
  for (const [url, expected] of [
    ["postgres://localhost:55432/guardian", true],
    ["postgres://127.0.0.1:55432/guardian", true],
    ["postgres://[::1]:55432/guardian", true],
    ["postgres://example.invalid:55432/guardian", false],
    ["postgres://localhost:5432/guardian", false],
    ["postgres://localhost:55432/other", false],
    ["invalid-url", false],
  ]) {
    process.env.DATABASE_URL = url;
    assert.equal(configuredDockerDatabase(), expected);
  }
});

test("Docker override reads the configured password at construction time", async t => {
  isolatedEnvironment(t);
  process.env.DATABASE_URL = "postgres://example.invalid:5432/other";
  process.env.GUARDIAN_DOCKER_DATABASE = "1";
  for (const password of ["fixture-only /@ one", "fixture-only /@ two"]) {
    process.env.POSTGRES_PASSWORD = password;
    const store = new Store(false);
    try {
      const url = new URL(store.pool.options.connectionString);
      assert.equal(url.hostname, "localhost");
      assert.equal(url.port, "55432");
      assert.equal(url.pathname, "/guardian");
      assert.equal(decodeURIComponent(url.password), password);
    } finally {
      await store.pool.end();
    }
  }
});

test("PostgreSQL launcher configuration probe imports the store and returns only its verdict", t => {
  const directory = mkdtempSync(join(tmpdir(), "guardian-launcher-db-test-"));
  t.after(() => {
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    assert.ok(basename(directory).startsWith("guardian-launcher-db-test-"));
    rmSync(directory, { recursive: true, force: true });
  });
  const env = { ...process.env };
  configurationKeys.forEach(key => delete env[key]);
  delete env.DOTENV_CONFIG_PATH;
  delete env.DOTENV_CONFIG_OVERRIDE;
  const script = fileURLToPath(new URL("../../scripts/launcher-db.js", import.meta.url));
  const password = "fixture-only-never-print";
  for (const [host, docker] of [["localhost", true], ["example.invalid", false]]) {
    writeFileSync(join(directory, ".env"),
      `STORAGE=postgres\nDATABASE_URL=postgres://fixture:${password}@${host}:55432/guardian\n`);
    const result = spawnSync(process.execPath, ["--env-file=.env", script, "configuration"], {
      cwd: directory, env, encoding: "utf8", timeout: 10000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.equal(result.stdout.trim(), JSON.stringify({ docker }));
  }
});
