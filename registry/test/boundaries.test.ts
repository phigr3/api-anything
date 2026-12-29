import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { slugOf } from "../../src/domain.js";
import { allSites } from "../src/store.js";
import worker from "../src/worker.js";
import { d1, evidence, install, op, registry, report, seed, send, site, upload } from "./helpers.js";

test("browser-only versions require a maintainer regardless of uploader evidence and reports", async () => {
  for (const minTier of [2, 3])
    for (const cleanReplay of ["ok", "blocked", "skipped"]) {
      const { env } = registry();
      const res = await send(env, "POST", "/v1/versions", {
        as: install(),
        body: upload({ operation: op({ minTier }), evidence: { ...evidence, cleanReplay } }),
      });
      assert.equal(res.status, 201, res.text);
      assert.equal(res.body.status, "review", res.text);
      await report(env, install(), res.body.hash, "ok", "198.51.100.1");
      await report(env, install(), res.body.hash, "ok", "192.0.2.1");
      assert.equal((await send(env, "GET", "/v1/sites/example-com")).status, 404);
    }
});

test("a second install's unbound report or duplicate upload cannot promote a version", async () => {
  const { env } = registry();
  const first = await send(env, "POST", "/v1/versions", { as: install(), body: upload() });
  assert.equal(first.status, 201, first.text);
  await report(env, install(), first.body.hash, "ok", "198.51.100.1");
  const dup = await send(env, "POST", "/v1/versions", { as: install(), ip: "192.0.2.1", body: upload() });
  assert.equal(dup.body.duplicate, true);
  assert.notEqual(dup.body.status, "live");
});

test("nested destinations in URLs and slot templates require review", async () => {
  for (const value of [
    "https://other.example.net/{q}",
    "//other.example.net/{q}",
    "https%253A%252F%252Fother.example.net%252F{q}",
  ]) {
    const { env } = registry();
    for (const operation of [
      op({ slots: [{ param: "q", at: ["query:q"], template: value }] }),
      op({ request: { method: "GET", url: `https://www.example.com/api/search?q=${value.replace("{q}", "dune")}` } }),
      op({ trigger: { url: `https://www.example.com/search?q=${value}` } }),
    ]) {
      const res = await send(env, "POST", "/v1/versions", { as: install(), body: upload({ operation }) });
      assert.equal(res.status, 201, res.text);
      assert.equal(res.body.status, "review", res.text);
      assert.match(res.body.reasons.join(" "), /nested/);
    }
  }
});

test("untrusted site metadata is bounded and abandoned sites leave the catalog and storage", async () => {
  const { env, raw } = registry();
  for (const field of ["notes", "description"]) {
    const res = await send(env, "POST", "/v1/versions", {
      as: install(),
      body: upload({ site: { ...site, [field]: "a".repeat(90000) } }),
    });
    assert.equal(res.status, 422, res.text);
  }
  const long = await send(env, "POST", "/v1/versions", {
    as: install(),
    body: upload({ site: { ...site, baseUrl: `${site.baseUrl}/${"a".repeat(2050)}` } }),
  });
  assert.equal(long.status, 422, long.text);
  const first = await send(env, "POST", "/v1/versions", { as: install(), body: upload() });
  assert.equal(first.status, 201);
  raw.exec(
    "UPDATE versions SET status='archived', updated_at='2000-01-01'; UPDATE sites SET created_at='2000-01-01', updated_at='2000-01-01'",
  );
  assert.equal((await allSites(env.DB)).length, 0);
  await worker.scheduled({ scheduledTime: Date.now() }, env);
  assert.equal(raw.prepare("SELECT count(*) n FROM sites").get()?.n, 0);
});

test("a competing domain binding cannot attach a version to the wrong site", async () => {
  const { env, raw } = registry();
  const prepare = env.DB.prepare;
  let changed = false;
  env.DB.prepare = (sql) => {
    if (!changed && /INSERT INTO (sites|versions)\b/i.test(sql)) {
      changed = true;
      raw.exec(
        "INSERT INTO sites(name,domain,base_url,first_uploader,created_at,updated_at) VALUES ('example-com','example.net','https://example.net','other','2000','2000')",
      );
    }
    return prepare(sql);
  };
  const res = await send(env, "POST", "/v1/versions", { as: install(), body: upload() });
  assert.equal(res.status, 409, res.text);
  assert.equal(raw.prepare("SELECT count(*) n FROM versions").get()?.n, 0);
});

test("different registrable domains keep distinct names even with a multi-label suffix", () => {
  assert.equal(slugOf("www.example.com"), "example-com");
  assert.notEqual(slugOf("example.co.uk"), slugOf("example-co.uk"));
});

test("a change to the reviewed domain or login policy at version insertion refuses the upload", async () => {
  for (const change of [
    "domain='example.net'",
    "login_cookies='[\"session\"]'",
    "base_url='https://other.example.com'",
  ]) {
    const { env, raw } = registry();
    const prepare = env.DB.prepare;
    env.DB.prepare = (sql) => {
      if (/INSERT INTO versions\b/i.test(sql)) raw.exec(`UPDATE sites SET ${change}`);
      return prepare(sql);
    };
    const res = await send(env, "POST", "/v1/versions", { as: install(), body: upload() });
    assert.equal(res.status, 409, res.text);
    assert.equal(raw.prepare("SELECT count(*) n FROM versions").get()?.n, 0);
  }
});

test("site limits apply across daily maintenance, while existing sites still take uploads", async () => {
  for (const limit of ["SITES_PER_KEY", "SITES_PER_NETWORK", "SITES_ALL"]) {
    const vars: Record<string, string> = { [limit]: "1" };
    const { env } = registry(vars);
    const as = install();
    const first = await send(env, "POST", "/v1/versions", { as, body: upload() });
    assert.equal(first.status, 201, first.text);
    await worker.scheduled({ scheduledTime: Date.now() + 2 * 86400000 }, env);
    const res = await send(env, "POST", "/v1/versions", {
      as: vars.SITES_PER_KEY ? as : install(),
      ip: vars.SITES_ALL ? "192.0.2.1" : undefined,
      body: upload({ site: { ...site, name: "example-net", domain: "example.net", baseUrl: "https://example.net" } }),
    });
    assert.equal(res.status, 429, res.text);
    const same = await send(env, "POST", "/v1/versions", {
      as,
      body: upload({ operation: op({ name: "anotherRead" }) }),
    });
    assert.equal(same.status, 201, same.text);
  }
});

test("stale unreviewed uploads age out and return the site's allocation", async () => {
  const { env, raw } = registry({ SITES_ALL: "1" });
  const as = install();
  const first = await send(env, "POST", "/v1/versions", { as, body: upload({ operation: op({ minTier: 3 }) }) });
  assert.equal(first.body.status, "review", first.text);
  const scheduled = (days: number) => worker.scheduled({ scheduledTime: Date.now() + days * 86400000 }, env);
  await scheduled(31);
  assert.equal(raw.prepare("SELECT status FROM versions").get()?.status, "archived");
  await scheduled(62);
  assert.equal(raw.prepare("SELECT COUNT(*) n FROM sites").get()?.n, 0);
  const later = await send(env, "POST", "/v1/versions", { as, body: upload() });
  assert.equal(later.status, 201, later.text);
});

test("seeding a different domain cannot transfer existing versions", async () => {
  const { env, raw } = registry();
  const first = await send(env, "POST", "/v1/versions", { as: install(), body: upload() });
  assert.equal(first.status, 201, first.text);
  const other = { ...site, domain: "example.net", baseUrl: "https://www.example.net" };
  const res = await seed(env, {
    site: other,
    operations: [JSON.parse(JSON.stringify(op()).replaceAll("example.com", "example.net"))],
  });
  assert.equal(res.status, 409, res.text);
  assert.equal(raw.prepare("SELECT domain FROM sites").get()?.domain, "example.com");
});

test("upgrading a populated registry isolates unreviewed browser versions and oversized sites while keeping seeds", async () => {
  const { db, raw } = d1(15);
  for (const name of ["browser", "oversize", "plain", "seed"]) {
    const uploader = name === "seed" ? "seed" : "user";
    const base = name === "oversize" ? `https://example.com/${"x".repeat(4096)}` : site.baseUrl;
    raw
      .prepare(
        "INSERT INTO sites(name,domain,base_url,first_uploader,created_at,updated_at) VALUES (?, 'example.com',?,?, '2000','2000')",
      )
      .run(name, base, uploader);
    const operation = op({ minTier: name === "browser" || name === "seed" ? 3 : 1 });
    raw
      .prepare(
        "INSERT INTO versions(hash,site,op_name,sig,operation,status,uploader,evidence,created_at,updated_at) VALUES (?,?,'search','sig',?,'live',?,?,'2000','2000')",
      )
      .run(name, name, JSON.stringify(operation), uploader, JSON.stringify(evidence));
  }
  raw.exec("INSERT INTO reports(hash,key,network,outcome,at) VALUES ('plain','key','net','ok','2000')");
  for (const file of ["0016_verification.sql", "0017_site_allocations.sql"])
    raw.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), "utf8"));
  assert.deepEqual(
    (await allSites(db)).map((s) => s.name),
    ["plain", "seed"],
  );
  assert.equal(raw.prepare("SELECT verified FROM reports").get()?.verified, 0);
  assert.deepEqual(raw.prepare("PRAGMA foreign_key_check").all(), []);
});
