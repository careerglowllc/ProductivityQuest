import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { registerUserFiles, type FileStore, type StoredUserFile } from "./user-files";
import { decryptFile, fileKeys, type FileKey } from "./file-crypto";
import { MAX_BYTES_PER_USER, MAX_FILES_PER_ITEM, UPLOAD_HEADER, UPLOAD_TERMS_VERSION } from "../shared/user-files";
import { MAX_PDF_BYTES } from "./file-safety";

// An in-memory store with the same contract as the database one: every read and write is for one account.
function fakeStore() {
  const rows: Array<StoredUserFile & { userId: string }> = [];
  const terms = new Map<string, { version: string; acceptedAt: string }>();
  const extraUsage = new Map<string, number>();
  const store: FileStore = {
    list: async (user, scope) => rows.filter((r) => r.userId === user && r.scope === scope).map(({ userId: _u, keyId: _k, data: _d, ...file }) => file),
    get: async (user, id) => {
      const row = rows.find((r) => r.userId === user && r.id === id);
      if (!row) return undefined;
      const { userId: _u, ...file } = row;
      return file;
    },
    insert: async (user, file) => { rows.push({ ...file, userId: user }); },
    remove: async (user, id) => {
      const at = rows.findIndex((r) => r.userId === user && r.id === id);
      if (at === -1) return false;
      rows.splice(at, 1); return true;
    },
    usage: async (user) => {
      const mine = rows.filter((r) => r.userId === user);
      return { files: mine.length, bytes: mine.reduce((sum, r) => sum + r.size, 0) + (extraUsage.get(user) ?? 0) };
    },
    countInItem: async (user, scope, item) => rows.filter((r) => r.userId === user && r.scope === scope && r.itemKey === item).length,
    termsAccepted: async (user) => terms.get(user),
    acceptTerms: async (user, version, acceptedAt) => { terms.set(user, { version, acceptedAt }); },
  };
  return { store, rows, terms, extraUsage };
}

async function serve(store: FileStore, options: { keys?: FileKey[]; uploadsPer10Min?: number } = {}) {
  const app = express();
  app.use(express.json());
  registerUserFiles(app, (req, res, next) => {
    // Test-only identity middleware, never imported by the application.
    const user = req.get("x-test-user");
    if (!user) { res.status(401).end(); return; }
    req.session = { userId: user } as any; next();
  }, store, { keys: options.keys ?? fileKeys({ SESSION_SECRET: "test-secret" }), uploadsPer10Min: options.uploadsPer10Min, now: () => new Date("2026-12-16T12:00:00Z") });
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const call = (user: string, method: string, path: string, init: { body?: BodyInit; json?: unknown; fromApp?: boolean; headers?: Record<string, string> } = {}) => {
    const headers: Record<string, string> = { ...(init.headers ?? {}) };
    if (user) headers["x-test-user"] = user;
    if (init.fromApp !== false) headers[UPLOAD_HEADER] = "1";
    if (init.json !== undefined) headers["content-type"] = "application/json";
    else if (init.body !== undefined) headers["content-type"] = "application/octet-stream";
    return fetch(`${base}${path}`, { method, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.body });
  };
  const upload = (user: string, bytes: Buffer, { item = "2026-hung-my-first-curtain-rod", name = "photo.png", fromApp = true } = {}) =>
    call(user, "POST", `/api/files?${new URLSearchParams({ scope: "accomplishment", item, name })}`, { body: bytes, fromApp });
  const accept = (user: string) => call(user, "POST", "/api/files/terms", { json: { version: UPLOAD_TERMS_VERSION } });
  const close = async () => { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); };
  return { call, upload, accept, close };
}

function chunk(type: string, data: string) {
  const body = Buffer.from(data, "latin1");
  const length = Buffer.alloc(4); length.writeUInt32BE(body.length);
  return Buffer.concat([length, Buffer.from(type, "latin1"), body, Buffer.alloc(4)]);
}
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", "\0".repeat(13)), chunk("tEXt", "Location\0my home address"), chunk("IDAT", "pixels"), chunk("IEND", ""),
]);
const PDF = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n", "latin1");

test("files: sign-in, the app header and the upload notice are all required before anything is stored", async () => {
  const { store, rows } = fakeStore();
  const api = await serve(store);
  try {
    assert.equal((await api.call("", "GET", "/api/files?scope=accomplishment")).status, 401);
    assert.equal((await api.upload("", PNG)).status, 401);
    assert.equal((await api.call("", "GET", "/api/files/terms")).status, 401);

    const forged = await api.upload("alex", PNG, { fromApp: false });
    assert.equal(forged.status, 403, "a form or script on another site cannot send the header");
    assert.equal((await api.call("alex", "POST", "/api/files/terms", { json: { version: UPLOAD_TERMS_VERSION }, fromApp: false })).status, 403);

    const terms = await api.call("alex", "GET", "/api/files/terms");
    assert.deepEqual(await terms.json(), { version: UPLOAD_TERMS_VERSION, accepted: false, acceptedAt: null });
    assert.equal(terms.headers.get("cache-control"), "private, no-store");

    const early = await api.upload("alex", PNG);
    assert.equal(early.status, 428);
    assert.deepEqual(await early.json(), { message: "Please read and accept the upload notice first.", code: "TERMS_REQUIRED" });
    assert.equal(rows.length, 0);

    assert.equal((await api.call("alex", "POST", "/api/files/terms", { json: { version: "2020-01-01" } })).status, 400, "an old notice is not accepted");
    assert.equal((await api.accept("alex")).status, 204);
    assert.deepEqual(await (await api.call("alex", "GET", "/api/files/terms")).json(), { version: UPLOAD_TERMS_VERSION, accepted: true, acceptedAt: "2026-12-16T12:00:00.000Z" });
    assert.equal((await api.upload("sam", PNG)).status, 428, "accepting is per account");
  } finally {
    await api.close();
  }
});

test("files: an upload is cleaned, encrypted, listed and served back only to its owner", async () => {
  const { store, rows } = fakeStore();
  const keys = fileKeys({ SESSION_SECRET: "test-secret" });
  const api = await serve(store, { keys });
  try {
    await api.accept("alex");
    const created = await api.upload("alex", PNG, { name: "../Curtain rod.png" });
    assert.equal(created.status, 201);
    const file = await created.json();
    assert.match(file.id, /^[0-9a-f-]{36}$/);
    assert.deepEqual({ ...file, id: "-" }, {
      id: "-", scope: "accomplishment", itemKey: "2026-hung-my-first-curtain-rod", name: ".. Curtain rod.png", mime: "image/png",
      size: rows[0].size, createdAt: "2026-12-16T12:00:00.000Z",
    });
    assert.ok(!("data" in file) && !("keyId" in file));

    // At rest: encrypted, with the location text gone.
    const stored = Buffer.from(rows[0].data, "base64");
    assert.ok(!stored.includes(Buffer.from("IHDR")) && !stored.includes(Buffer.from("my home address")));
    const plain = decryptFile(rows[0].data, rows[0].keyId, `alex:${file.id}`, keys);
    assert.ok(!plain.includes(Buffer.from("my home address")));
    assert.ok(plain.includes(Buffer.from("pixels")));

    const list = await api.call("alex", "GET", "/api/files?scope=accomplishment");
    assert.equal(list.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(await list.json(), [file]);
    assert.deepEqual(await (await api.call("sam", "GET", "/api/files?scope=accomplishment")).json(), [], "another account sees nothing");
    assert.equal((await api.call("alex", "GET", "/api/files?scope=journal")).status, 400);

    const download = await api.call("alex", "GET", `/api/files/${file.id}`, { fromApp: false });
    assert.equal(download.status, 200);
    assert.ok(Buffer.from(await download.arrayBuffer()).equals(plain));
    assert.equal(download.headers.get("content-type"), "image/png");
    assert.equal(download.headers.get("content-disposition"), `attachment; filename=".. Curtain rod.png"; filename*=UTF-8''..%20Curtain%20rod.png`);
    assert.equal(download.headers.get("cache-control"), "private, no-store");
    assert.equal(download.headers.get("x-content-type-options"), "nosniff");
    assert.equal(download.headers.get("content-security-policy"), "default-src 'none'; sandbox");
    assert.equal(download.headers.get("cross-origin-resource-policy"), "same-origin");
    assert.equal(download.headers.get("referrer-policy"), "no-referrer");

    // Someone else, even knowing the id, gets the same answer as for a file that does not exist.
    assert.equal((await api.call("sam", "GET", `/api/files/${file.id}`)).status, 404);
    assert.equal((await api.call("sam", "DELETE", `/api/files/${file.id}`)).status, 404);
    assert.equal((await api.call("", "GET", `/api/files/${file.id}`)).status, 401);
    assert.equal((await api.call("alex", "GET", "/api/files/../../etc/passwd")).status, 404);
    assert.equal((await api.call("alex", "GET", "/api/files/not-a-file-id")).status, 404);
    assert.equal(rows.length, 1);

    assert.equal((await api.call("alex", "DELETE", `/api/files/${file.id}`, { fromApp: false })).status, 403);
    assert.equal((await api.call("alex", "DELETE", `/api/files/${file.id}`)).status, 204);
    assert.equal(rows.length, 0);
    assert.equal((await api.call("alex", "GET", `/api/files/${file.id}`)).status, 404);
  } finally {
    await api.close();
  }
});

test("files: a stored copy that was changed or moved to another account is not served", async () => {
  const { store, rows } = fakeStore();
  const api = await serve(store);
  try {
    await api.accept("alex");
    const file = await (await api.upload("alex", PDF, { name: "plan.pdf" })).json();
    assert.equal(file.mime, "application/pdf");
    rows[0].userId = "sam";
    assert.equal((await api.call("sam", "GET", `/api/files/${file.id}`)).status, 500, "bound to its owner");
    rows[0].userId = "alex";
    const bytes = Buffer.from(rows[0].data, "base64");
    bytes[bytes.length - 1] ^= 1;
    rows[0].data = bytes.toString("base64");
    const tampered = await api.call("alex", "GET", `/api/files/${file.id}`);
    assert.equal(tampered.status, 500);
    assert.deepEqual(await tampered.json(), { message: "This file can't be opened." });
  } finally {
    await api.close();
  }
});

test("files: only real PNG, JPG and PDF files within the limits are taken", async () => {
  const { store, rows, extraUsage } = fakeStore();
  const api = await serve(store);
  try {
    await api.accept("alex");
    const refuse = async (response: Response, status: number, message: RegExp) => {
      assert.equal(response.status, status);
      assert.match((await response.json()).message, message);
    };
    await refuse(await api.upload("alex", Buffer.from("<svg onload=alert(1)>"), { name: "logo.png" }), 415, /Only PNG, JPG and PDF/);
    await refuse(await api.upload("alex", Buffer.from("<html><script>steal()</script>"), { name: "x.pdf" }), 415, /Only PNG, JPG and PDF/);
    await refuse(await api.upload("alex", Buffer.alloc(0)), 400, /empty/);
    await refuse(await api.upload("alex", Buffer.from("%PDF-1.7 /OpenAction << /S /JavaScript /JS (x) >>")), 422, /scripts/);
    await refuse(await api.upload("alex", Buffer.concat([PDF, Buffer.alloc(MAX_PDF_BYTES + 2048)])), 413, /too large/);
    await refuse(await api.upload("alex", PNG, { item: "../other-user" }), 400, /missing what it belongs to/);
    await refuse(await api.upload("alex", PNG, { item: "Has Spaces" }), 400, /missing what it belongs to/);
    await refuse(await api.call("alex", "POST", "/api/files?scope=journal&item=a", { body: PNG }), 400, /missing what it belongs to/);
    assert.equal(rows.length, 0);

    for (let i = 0; i < MAX_FILES_PER_ITEM; i++) assert.equal((await api.upload("alex", PNG, { item: "2019-full" })).status, 201);
    await refuse(await api.upload("alex", PNG, { item: "2019-full" }), 409, new RegExp(`up to ${MAX_FILES_PER_ITEM} files`));
    assert.equal((await api.upload("alex", PNG, { item: "2019-other" })).status, 201, "the limit is per item");

    extraUsage.set("alex", MAX_BYTES_PER_USER);
    await refuse(await api.upload("alex", PNG, { item: "2019-other" }), 413, /storage is full/);
  } finally {
    await api.close();
  }
});

test("files: uploads are rate limited per account, and nothing is stored when no key is configured", async () => {
  const limited = await serve(fakeStore().store, { uploadsPer10Min: 2 });
  try {
    await limited.accept("alex");
    await limited.accept("sam");
    assert.equal((await limited.upload("alex", PNG)).status, 201);
    assert.equal((await limited.upload("alex", PNG)).status, 201);
    const blocked = await limited.upload("alex", PNG);
    assert.equal(blocked.status, 429);
    assert.match((await blocked.json()).message, /Too many uploads/);
    assert.equal((await limited.upload("sam", PNG)).status, 201, "another account has its own allowance");
  } finally {
    await limited.close();
  }

  const { store, rows } = fakeStore();
  const keyless = await serve(store, { keys: [] });
  try {
    await keyless.accept("alex");
    assert.equal((await keyless.upload("alex", PNG)).status, 503);
    assert.equal(rows.length, 0);
  } finally {
    await keyless.close();
  }
});
