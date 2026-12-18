import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildAccomplishmentsCSVExport } from "./accomplishments";

const csv = () => buildAccomplishmentsCSVExport().content;

test("the 2026 repair-and-rent real estate cycle is in the accomplishments export", () => {
  const row = csv().split("\n").find(line => line.includes("Full Real Estate Cycle"));
  assert.ok(row, "entry is present");
  assert.ok(row.startsWith('"2026"'));
  assert.ok(row.includes('"financial"'));
  assert.ok(row.includes("general contractor"));
  assert.ok(row.includes("fully rented"));
});

test("the export keeps its header and one row per accomplishment", () => {
  const lines = csv().split("\n");
  assert.ok(lines[0].startsWith('"Year","Year End","Title"'));
  assert.ok(lines.length > 50);
});

test("the 2026 health fix entry notes it was around December 2026", () => {
  const row = csv().split("\n").find(line => line.includes("Solved ED"));
  assert.ok(row, "entry is present");
  assert.ok(row.includes("(Around December 2026.)"));
});

test("the 2026 Ford Explorer dream car is in the accomplishments export", () => {
  const row = csv().split("\n").find(line => line.includes("Made My Little Dream Car"));
  assert.ok(row, "entry is present");
  assert.ok(row.startsWith('"2026"'));
  assert.ok(row.includes("Ford Explorer"));
  assert.ok(row.includes("grill guard"));
  assert.ok(row.includes("little cop"));
  assert.ok(row.includes('"life"'));
});

test("the December 2026 curtain rod timeline entry lists each step", () => {
  const row = csv().split("\n").find(line => line.includes("Hung My First Curtain Rod"));
  assert.ok(row, "entry is present");
  assert.ok(row.startsWith('"2026"') && row.includes('"practical"'));
  for (const step of ["drywall", "stud finder", "live wires", "better stud finder", "plaster", "pliers", "drywall inserts", "hammer", "ladder", "December 2026"]) assert.ok(row.includes(step), step);
});

test("the December 2026 Austin move is one entry with its story in paragraphs, on one CSV row", () => {
  const rows = csv().split("\n").filter(line => line.includes('"Moved to Austin, Texas"'));
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row.startsWith('"2026"') && row.includes('"life"'));
  for (const idea of ["knowledge", "wisdom", "mental health", "still young", "fit", "money", "energy", "ground zero", "December 2026"]) assert.ok(row.includes(idea), idea);
  const source = readFileSync(new URL("./accomplishments.tsx", import.meta.url), "utf8");
  assert.equal((source.match(/whitespace-pre-line/g) ?? []).length, 2, "cards and the detail window keep paragraph breaks");
});

test("the December 2026 car shipping and checked-firearms entries are on the timeline", () => {
  const find = (title: string) => csv().split("\n").filter(line => line.includes(title));
  const car = find("Coordinated Cross-Country Car Shipping");
  const guns = find("Flew With Firearms in Checked Luggage");
  assert.equal(car.length, 1);
  assert.equal(guns.length, 1);
  for (const row of [...car, ...guns]) assert.ok(row.startsWith('"2026"') && row.includes('"practical"') && row.includes("December 2026"));
  assert.ok(car[0].includes("across the country") && car[0].includes("first time"));
  assert.ok(guns[0].includes("legally") && guns[0].includes("suitcase") && guns[0].includes("first time"));
});

test("the December 2026 key hanger and coat rack entry is on the timeline", () => {
  const rows = csv().split("\n").filter(line => line.includes("Mounted a Key Hanger and Coat Rack"));
  assert.equal(rows.length, 1);
  assert.ok(rows[0].startsWith('"2026"') && rows[0].includes('"practical"') && rows[0].includes("December 2026"));
  for (const word of ["stud finder", "drywall", "screws"]) assert.ok(rows[0].includes(word), word);
});
