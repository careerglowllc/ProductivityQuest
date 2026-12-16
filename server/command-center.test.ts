import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { registerCommandCenter, type CommandStore } from "./command-center";
import type { CommandEntry, DayOverview, RecycledItem } from "../shared/command-center";

const OWNER_EMAIL = "owner@example.test";
// An in-memory store with the same contract as the database one, including the bin's cap.
function fakeStore() {
  const records = new Map<string, CommandEntry | null>();
  const overviews = new Map<string, DayOverview>();
  const bin: Array<RecycledItem & { userId: string; data?: CommandEntry }> = [];
  let nextId = 1, clock = Date.parse("2026-12-16T12:00:00Z");
  const key = (user: string, id: string) => `${user}:${id}`;
  const store: CommandStore = {
    email: async user => user === "owner" ? OWNER_EMAIL : "other@example.test",
    list: async user => [...records.entries()].filter(([k, v]) => k.startsWith(`${user}:`) && v).map(([, v]) => v!),
    get: async (user, id) => records.get(key(user, id)) || undefined,
    insertOnce: async (user, entry) => {
      if (records.has(key(user, entry.id))) return false;
      records.set(key(user, entry.id), structuredClone(entry)); return true;
    },
    update: async (user, entry) => {
      if (!records.get(key(user, entry.id))) return false;
      records.set(key(user, entry.id), structuredClone(entry)); return true;
    },
    remove: async (user, id) => {
      if (!records.get(key(user, id))) return false;
      records.set(key(user, id), null); return true;
    },
    restore: async (user, entry) => { records.set(key(user, entry.id), structuredClone(entry)); },
    recycle: async (user, item, cap) => {
      const id = nextId++;
      bin.push({ ...structuredClone(item), id, userId: user, deletedAt: new Date(clock += 1000).toISOString() });
      const mine = bin.filter(row => row.userId === user).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
      for (const old of mine.slice(cap)) bin.splice(bin.indexOf(old), 1);
      return id;
    },
    listRecycled: async user => bin.filter(row => row.userId === user).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
      .map(({ userId: _u, data: _d, ...item }) => item),
    getRecycled: async (user, id) => {
      const row = bin.find(r => r.userId === user && r.id === id);
      if (!row) return undefined;
      const { userId: _u, ...item } = row;
      return structuredClone(item);
    },
    dropRecycled: async (user, id) => {
      const at = bin.findIndex(r => r.userId === user && r.id === id);
      if (at === -1) return false;
      bin.splice(at, 1); return true;
    },
    listOverviews: async user => Object.fromEntries([...overviews.entries()].filter(([k]) => k.startsWith(`${user}:`)).map(([k, v]) => [k.slice(user.length + 1), structuredClone(v)])),
    saveOverview: async (user, date, overview) => { overviews.set(key(user, date), structuredClone(overview)); },
  };
  return { store, records, overviews };
}

async function serve(store: CommandStore, options?: { recycleCap?: number }) {
  const app = express();
  app.use(express.json());
  // Test-only identity middleware, never imported by the application.
  registerCommandCenter(app, (req, res, next) => {
    const user = req.get("x-test-user");
    if (!user) { res.status(401).end(); return; }
    req.session = { userId: user } as any; next();
  }, store, options);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const call = (user = "", method = "GET", path = "", body?: unknown) => fetch(`http://127.0.0.1:${port}/api/command-center${path}`, {
    method, headers: { "x-test-user": user, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const close = async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); };
  return { call, close };
}

test("Command Center: private import, persistent edits, validation, CRUD and deletion tombstone", async () => {
  const importedEntry: CommandEntry = {
    id: "finance-2026-10-07", title: "Strategy", category: "finance", date: "2026-10-07",
    notes: "Private notes", allocation: [{ name: "Priority", value: 80 }, { name: "Other", value: 20 }],
    updatedAt: "2026-10-07T12:00:00.000Z",
    briefing: {
      northStar: "Focus", objective: "Make a decision", principles: ["Test first"], metrics: [],
      businesses: [{ name: "Example", role: "Experiment", status: "Resolve", thesis: "Test",
        pros: ["Ready"], cons: ["Uncertain"], actions: ["Measure"], decision: "Decide" }],
      creativeSprint: { budget: "To be scoped", deliverables: [], concepts: [], avoid: [] },
      funnel: ["Visit", "Activate"], diagnostics: [],
      delegation: { own: [], delegate: [], learn: [], screening: [] },
      capitalLadder: [], compoundCycle: [], success: [],
    },
  };
  const importBody = { format: "command-center/v1", ownerEmail: OWNER_EMAIL, entry: importedEntry };
  const { store } = fakeStore();
  const { call, close } = await serve(store);
  try {
    for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
      assert.equal((await call("", method, ["PATCH", "DELETE"].includes(method) ? "/id" : "", method === "POST" || method === "PATCH" ? {} : undefined)).status, 401);
    }
    assert.deepEqual(await (await call("other")).json(), []);
    assert.equal((await call("", "POST", "/import", importBody)).status, 401);
    assert.equal((await call("owner", "POST", "/import", {})).status, 400);
    assert.equal((await call("other", "POST", "/import", importBody)).status, 403);
    assert.equal((await call("owner", "POST", "/import", importBody)).status, 201);
    assert.equal((await call("owner", "POST", "/import", importBody)).status, 409);
    const response = await call("owner");
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    const seed = (await response.json())[0] as CommandEntry;
    assert.equal(seed.id, importedEntry.id);
    assert.equal(seed.date, "2026-10-07");
    const edited = { ...seed, title: "Edited strategy", notes: "<script>not executable</script>" };
    assert.equal((await call("other", "PATCH", `/${seed.id}`, edited)).status, 404);
    assert.equal((await call("other", "DELETE", `/${seed.id}`)).status, 404);
    assert.equal((await call("owner", "PATCH", `/${seed.id}`, { ...edited, allocation: [{ name: "Focus", value: 20 }] })).status, 400);
    assert.equal((await call("owner", "PATCH", `/${seed.id}`, { ...edited, date: "2026-02-31" })).status, 400);
    assert.equal((await call("owner", "PATCH", `/${seed.id}`, edited)).status, 200);
    const reloaded = (await (await call("owner")).json())[0];
    assert.equal(reloaded.title, edited.title);
    assert.deepEqual(reloaded.briefing, importedEntry.briefing);
    assert.equal(reloaded.notes, edited.notes);
    // The section order saves on its own route, leaves everything else alone, and survives text edits.
    assert.equal((await call("", "PATCH", `/${seed.id}/layout`, { layout: [] })).status, 401);
    assert.equal((await call("other", "PATCH", `/${seed.id}/layout`, { layout: ["notes"] })).status, 404);
    assert.equal((await call("owner", "PATCH", `/${seed.id}/layout`, { layout: "notes" })).status, 400);
    assert.equal((await call("owner", "PATCH", `/${seed.id}/layout`, { layout: ["notes", "ventures"] })).status, 200);
    const afterLayout = (await (await call("owner")).json())[0];
    assert.deepEqual(afterLayout.layout, ["notes", "ventures"]);
    assert.equal(afterLayout.updatedAt, reloaded.updatedAt, "moving a section does not reorder the log");
    assert.equal(afterLayout.title, edited.title);
    assert.equal((await call("owner", "PATCH", `/${seed.id}`, { ...edited, title: "Renamed", layout: ["x"] })).status, 200);
    const afterEdit = (await (await call("owner")).json())[0];
    assert.deepEqual(afterEdit.layout, ["notes", "ventures"], "editing the text keeps the order and cannot set it");
    assert.equal(afterEdit.title, "Renamed");
    // Folded sections save with the order; leaving them out of a request keeps what was folded.
    assert.equal((await call("owner", "PATCH", `/${seed.id}/layout`, { layout: ["notes", "ventures"], collapsed: "ventures" })).status, 400);
    assert.equal((await call("owner", "PATCH", `/${seed.id}/layout`, { layout: ["notes", "ventures"], collapsed: ["ventures"] })).status, 200);
    assert.deepEqual((await (await call("owner")).json())[0].collapsed, ["ventures"]);
    assert.equal((await call("owner", "PATCH", `/${seed.id}/layout`, { layout: ["ventures"] })).status, 200);
    const afterFold = (await (await call("owner")).json())[0];
    assert.deepEqual([afterFold.layout, afterFold.collapsed], [["ventures"], ["ventures"]]);
    assert.equal((await call("owner", "PATCH", `/${seed.id}/layout`, { layout: ["ventures"], collapsed: [] })).status, 200);
    assert.deepEqual((await (await call("owner")).json())[0].collapsed, [], "unfolding everything is saved too");
    assert.equal((await call("owner", "PATCH", `/${seed.id}`, { ...edited, title: "Renamed", collapsed: ["x"] })).status, 200);
    assert.deepEqual((await (await call("owner")).json())[0].collapsed, [], "editing the text cannot set what is folded");
    await Promise.all([call("owner"), call("owner")]);
    assert.equal((await (await call("owner")).json()).length, 1);
    for (const category of ["finance", "mental-health", "fitness", "relationships"]) {
      const result = await call("other", "POST", "", { category, title: "A goal", date: "2026-10-07", notes: "Private", allocation: [] });
      assert.equal(result.status, 201);
      const created = await result.json();
      assert.equal((await call("owner", "DELETE", `/${created.id}`)).status, 404);
      assert.equal((await call("other", "DELETE", `/${created.id}`)).status, 200);
    }
    const snapshot = (await (await call("owner")).json())[0] as CommandEntry;
    assert.equal((await call("owner", "DELETE", `/${seed.id}`)).status, 200);
    assert.equal((await call("owner", "POST", "/import", importBody)).status, 409);
    assert.deepEqual(await (await call("owner")).json(), []);
    // Undo puts an entry back exactly as it was, over its deletion tombstone or over a newer edit, and only in the caller's own account.
    assert.equal((await call("", "PUT", `/${seed.id}/restore`, snapshot)).status, 401);
    assert.equal((await call("owner", "PUT", "/another-id/restore", snapshot)).status, 400);
    assert.equal((await call("owner", "PUT", `/${seed.id}/restore`, { ...snapshot, title: "" })).status, 400);
    assert.equal((await call("owner", "PUT", `/${seed.id}/restore`, snapshot)).status, 200);
    assert.deepEqual(await (await call("owner")).json(), [snapshot]);
    assert.deepEqual(await (await call("other")).json(), [], "another account sees nothing of it");
    assert.equal((await call("owner", "PATCH", `/${seed.id}`, { ...snapshot, title: "Edited again" })).status, 200);
    assert.equal((await call("owner", "PUT", `/${seed.id}/restore`, snapshot)).status, 200);
    assert.deepEqual(await (await call("owner")).json(), [snapshot], "undoing an edit restores the title, date and the order it had");
    assert.equal((await call("owner", "DELETE", `/${seed.id}`)).status, 200);
    assert.deepEqual(await (await call("owner")).json(), []);
    assert.deepEqual(await (await call("other")).json(), []);
  } finally {
    await close();
  }
});

const entryFor = (id: string, title = "Strategy"): CommandEntry => ({
  id, title, category: "finance", date: "2026-12-16", notes: "Notes", allocation: [], updatedAt: "2026-12-16T12:00:00.000Z",
  briefing: { principles: ["Focus"], metrics: [], businesses: [], funnel: [], diagnostics: [], logs: [{ title: "Promotion", summary: "Why", groups: [] }] },
  layout: ["cc-log-promotion", "principles"],
});

test("deleting a section of an entry removes only that section, and the Recycled bin can put it back", async () => {
  const { store, records } = fakeStore();
  await store.insertOnce("owner", entryFor("finance-2026-12-16"));
  const { call, close } = await serve(store);
  try {
    const path = "/finance-2026-12-16/sections/principles/recycle";
    assert.equal((await call("", "POST", path, { label: "Operating principles" })).status, 401);
    assert.equal((await call("owner", "POST", path, {})).status, 400, "a label is needed for the bin");
    assert.equal((await call("owner", "POST", "/finance-2026-12-16/sections/bad%20id/recycle", { label: "X" })).status, 400);
    assert.equal((await call("other", "POST", path, { label: "Operating principles" })).status, 404, "not another account's entry");
    const deleted = await call("owner", "POST", path, { label: "Operating principles" });
    assert.equal(deleted.status, 200);
    const { recycledId } = await deleted.json();
    const [entry] = await (await call("owner")).json();
    assert.equal(entry.title, "Strategy", "the entry is still there");
    assert.deepEqual(entry.recycledSections, ["principles"], "only that section is set aside");
    assert.deepEqual(entry.briefing, entryFor("x").briefing, "and none of its content is lost");
    const bin = await (await call("owner", "GET", "/recycled")).json();
    assert.equal(bin.length, 1);
    assert.deepEqual({ ...bin[0], deletedAt: undefined }, { id: recycledId, kind: "section", entryId: "finance-2026-12-16", blockId: "principles", label: "Operating principles", entryTitle: "Strategy", entryDate: "2026-12-16", category: "finance", deletedAt: undefined });
    assert.deepEqual(await (await call("other", "GET", "/recycled")).json(), [], "another account's bin is its own");
    assert.equal((await call("other", "POST", `/recycled/${recycledId}/restore`)).status, 404);
    const restored = await call("owner", "POST", `/recycled/${recycledId}/restore`);
    assert.equal(restored.status, 200);
    assert.deepEqual((await restored.json()).entry.recycledSections, []);
    assert.deepEqual((await (await call("owner")).json())[0].recycledSections, [], "the section is back");
    assert.deepEqual(await (await call("owner", "GET", "/recycled")).json(), [], "and out of the bin");
    assert.equal((await call("owner", "POST", `/recycled/${recycledId}/restore`)).status, 404, "it can only be restored once");
    assert.equal((await call("owner", "POST", "/recycled/abc/restore")).status, 400);
    assert.equal(records.size, 1);
  } finally {
    await close();
  }
});

test("a deleted entry waits in the Recycled bin with everything it had, and restoring it brings it all back", async () => {
  const { store } = fakeStore();
  await store.insertOnce("owner", { ...entryFor("finance-2026-12-16"), recycledSections: [] });
  const { call, close } = await serve(store);
  try {
    const before = (await (await call("owner")).json())[0];
    await call("owner", "POST", "/finance-2026-12-16/sections/principles/recycle", { label: "Operating principles" });
    const response = await call("owner", "DELETE", "/finance-2026-12-16");
    assert.equal(response.status, 200);
    const { recycledId } = await response.json();
    assert.deepEqual(await (await call("owner")).json(), [], "gone from the entries");
    const bin = await (await call("owner", "GET", "/recycled")).json();
    assert.deepEqual(bin.map((item: RecycledItem) => [item.kind, item.label]), [["entry", "Strategy"], ["section", "Operating principles"]], "newest first");
    assert.equal("data" in bin[0], false, "the list leaves out the saved copy");
    // A section of an entry that is itself in the bin waits for the entry.
    const sectionId = bin[1].id;
    const early = await call("owner", "POST", `/recycled/${sectionId}/restore`);
    assert.equal(early.status, 409);
    assert.match((await early.json()).message, /Restore the entry “Strategy” first/);
    assert.equal((await call("owner", "POST", `/recycled/${recycledId}/restore`)).status, 200);
    const [back] = await (await call("owner")).json();
    assert.deepEqual(back, { ...before, recycledSections: ["principles"] }, "exactly as it was, with its deleted section still set aside");
    assert.equal((await call("owner", "POST", `/recycled/${sectionId}/restore`)).status, 200, "then the section can come back too");
    assert.deepEqual((await (await call("owner")).json())[0], before);
    assert.deepEqual(await (await call("owner", "GET", "/recycled")).json(), []);
    assert.equal((await call("owner", "DELETE", "/missing")).status, 404);
    assert.deepEqual(await (await call("owner", "GET", "/recycled")).json(), [], "nothing is recycled for an entry that was not there");
  } finally {
    await close();
  }
});

test("the Recycled bin holds up to 3,000 items by default and drops the oldest past its cap", async () => {
  const source = (await import("node:fs")).readFileSync(new URL("./command-center.ts", import.meta.url), "utf8");
  assert.ok(source.includes("{ recycleCap = COMMAND_RECYCLE_CAP } = {}"));
  assert.equal((await import("../shared/command-center")).COMMAND_RECYCLE_CAP, 3000);
  const { store } = fakeStore();
  await store.insertOnce("owner", entryFor("e"));
  const { call, close } = await serve(store, { recycleCap: 3 });
  try {
    for (const blockId of ["one", "two", "three", "four"]) {
      assert.equal((await call("owner", "POST", `/e/sections/${blockId}/recycle`, { label: blockId })).status, 200);
    }
    const bin = await (await call("owner", "GET", "/recycled")).json();
    assert.deepEqual(bin.map((item: RecycledItem) => item.label), ["four", "three", "two"], "the oldest went first");
  } finally {
    await close();
  }
  const store2 = (await import("node:fs")).readFileSync(new URL("./command-center-store.ts", import.meta.url), "utf8");
  const recycle = store2.slice(store2.indexOf("async recycle("), store2.indexOf("async listRecycled("));
  assert.ok(recycle.includes(".orderBy(desc(commandRecycled.deletedAt), desc(commandRecycled.id)).limit(cap)") && recycle.includes("notInArray(commandRecycled.id, keep)"),
    "the database keeps the newest `cap` rows for the account and deletes the rest");
  assert.ok(recycle.includes("eq(commandRecycled.userId, userId)"), "only ever that account's rows");
});

test("a date's Overview saves its priority weights and goals per account, validated, and is never listed as an entry", async () => {
  const { store } = fakeStore();
  await store.insertOnce("owner", entryFor("finance-2026-12-16"));
  const { call, close } = await serve(store);
  const body = { weights: { finance: 40, "mental-health": 40, fitness: 5, relationships: 15 }, goals: { finance: "Secure the promotion", fitness: "  " } };
  try {
    assert.equal((await call("", "GET", "/overviews")).status, 401);
    assert.equal((await call("", "PUT", "/overviews/2026-12-16", body)).status, 401);
    assert.deepEqual(await (await call("owner", "GET", "/overviews")).json(), {}, "none yet");
    assert.equal((await call("owner", "PUT", "/overviews/2026-02-31", body)).status, 400, "a real date");
    assert.equal((await call("owner", "PUT", "/overviews/today", body)).status, 400);
    assert.equal((await call("owner", "PUT", "/overviews/2026-12-16", { weights: { ...body.weights, fitness: 6 } })).status, 400, "the weights must total 100");
    assert.equal((await call("owner", "PUT", "/overviews/2026-12-16", { weights: { ...body.weights, fitness: -5, finance: 50 } })).status, 400, "no negative weight");
    assert.equal((await call("owner", "PUT", "/overviews/2026-12-16", { weights: { finance: 100 } })).status, 400, "all four categories");
    assert.equal((await call("owner", "PUT", "/overviews/2026-12-16", { ...body, goals: { finance: "x".repeat(301) } })).status, 400);
    const saved = await call("owner", "PUT", "/overviews/2026-12-16", body);
    assert.equal(saved.status, 200);
    const overviews = await (await call("owner", "GET", "/overviews")).json();
    assert.deepEqual(Object.keys(overviews), ["2026-12-16"]);
    assert.deepEqual(overviews["2026-12-16"].weights, body.weights);
    assert.equal(overviews["2026-12-16"].goals.finance, "Secure the promotion");
    assert.equal(overviews["2026-12-16"].goals.fitness, "", "blank goals are trimmed, and read as 'use the entry's'");
    assert.ok(Date.parse(overviews["2026-12-16"].updatedAt) > 0);
    assert.deepEqual(await (await call("other", "GET", "/overviews")).json(), {}, "another account does not see it");
    assert.equal((await (await call("owner")).json()).length, 1, "it is not an entry");
    await call("owner", "PUT", "/overviews/2026-12-16", { weights: { finance: 25, "mental-health": 25, fitness: 25, relationships: 25 } });
    assert.deepEqual((await (await call("owner", "GET", "/overviews")).json())["2026-12-16"].weights.finance, 25, "saving again replaces it");
  } finally {
    await close();
  }
  const routes = (await import("node:fs")).readFileSync(new URL("./routes.ts", import.meta.url), "utf8");
  assert.ok(routes.includes("!key.startsWith(COMMAND_OVERVIEW_PREFIX)"), "overviews stay out of the browser's synced storage");
  const storeSource = (await import("node:fs")).readFileSync(new URL("./command-center-store.ts", import.meta.url), "utf8");
  assert.ok(storeSource.includes('COMMAND_OVERVIEW_PREFIX = "command-overview:"') && storeSource.includes("like(userKv.key, COMMAND_OVERVIEW_PREFIX + \"%\")"));
  assert.ok(storeSource.includes("eq(userKv.userId, userId)"), "only that account's");
});
