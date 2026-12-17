import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FILE_ACCEPT, accomplishmentKey, asAttachment, checkPickedFile } from "./user-files";
import { ITEM_KEY_PATTERN, MAX_IMAGE_UPLOAD_BYTES, MAX_PDF_UPLOAD_BYTES, UPLOAD_TERMS, UPLOAD_TERMS_VERSION } from "@shared/user-files";
import { buildAccomplishmentsCSVExport } from "../pages/accomplishments";

const file = (name: string, type: string, bytes = 4) => ({ name, type, size: bytes }) as File;
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// The export's rows, read back: Year, Year End, Title, ...
function accomplishments() {
  const rows = buildAccomplishmentsCSVExport().content.split("\n").slice(1).filter(Boolean);
  return rows.map((row) => {
    const cells = Array.from(row.matchAll(/"((?:[^"]|"")*)"/g), (m) => m[1].replace(/""/g, '"'));
    return { year: Number(cells[0]), title: cells[2] };
  });
}

test("each accomplishment has its own valid file key, made from its year and title", () => {
  assert.equal(accomplishmentKey({ year: 2026, title: "Hung My First Curtain Rod" }), "2026-hung-my-first-curtain-rod");
  assert.equal(accomplishmentKey({ year: 2019, title: "Café & Résumé — Done!" }), "2019-cafe-resume-done");
  assert.equal(accomplishmentKey({ year: 2020, title: "🚀" }), "2020");
  assert.ok(accomplishmentKey({ year: 2021, title: "x ".repeat(200) }).length <= 120);
  const all = accomplishments();
  assert.ok(all.length > 50);
  const keys = all.map(accomplishmentKey);
  for (const key of keys) assert.match(key, ITEM_KEY_PATTERN);
  assert.equal(new Set(keys).size, keys.length, "no two accomplishments share files");
});

test("only PNG, JPG and PDF files within the limits are sent", () => {
  assert.equal(checkPickedFile(file("a.png", "image/png")), null);
  assert.equal(checkPickedFile(file("a.jpg", "image/jpeg")), null);
  assert.equal(checkPickedFile(file("a.pdf", "application/pdf")), null);
  assert.equal(checkPickedFile(file("Scan.PDF", "")), null, "no type reported");
  assert.equal(checkPickedFile(file("photo.JPEG", "")), null);
  assert.match(checkPickedFile(file("logo.svg", "image/svg+xml"))!, /isn't a PNG, JPG or PDF/);
  assert.match(checkPickedFile(file("a.gif", "image/gif"))!, /isn't a PNG, JPG or PDF/);
  assert.match(checkPickedFile(file("a.heic", "image/heic"))!, /isn't a PNG, JPG or PDF/);
  assert.match(checkPickedFile(file("page.html", "text/html"))!, /isn't a PNG, JPG or PDF/);
  assert.match(checkPickedFile(file("a.png", "image/png", MAX_IMAGE_UPLOAD_BYTES + 1))!, /under 8 MB/);
  assert.equal(checkPickedFile(file("a.png", "image/png", MAX_IMAGE_UPLOAD_BYTES)), null);
  assert.match(checkPickedFile(file("a.pdf", "application/pdf", MAX_PDF_UPLOAD_BYTES + 1))!, /under 10 MB/);
  assert.match(checkPickedFile(file("a.png", "image/png", 0))!, /empty/);
  assert.equal(FILE_ACCEPT, "image/png,image/jpeg,application/pdf,.png,.jpg,.jpeg,.pdf");
});

test("a stored file shows as an image or PDF tile", () => {
  const base = { id: "f1", scope: "accomplishment" as const, itemKey: "2026-x", name: "a.pdf", size: 9, createdAt: "2026-12-16T00:00:00Z" };
  assert.deepEqual(asAttachment({ ...base, mime: "application/pdf" }, "data:application/pdf;base64,AA=="), { id: "f1", type: "pdf", dataUrl: "data:application/pdf;base64,AA==", name: "a.pdf", size: 9 });
  assert.equal(asAttachment({ ...base, mime: "image/png", name: "a.png" }, "data:image/png;base64,AA==").type, "image");
});

test("the upload notice covers what to leave out, privacy, liability and keeping copies", () => {
  assert.match(UPLOAD_TERMS_VERSION, /^\d{4}-\d{2}-\d{2}$/);
  const text = UPLOAD_TERMS.points.join(" ");
  for (const phrase of ["PNG, JPG and PDF", "Don't upload sensitive personal information", "government IDs", "medical records", "right to share", "encrypted", "HTTPS", "never shared, sold or used to train AI", "Location", "scripts", "\"as is\"", "not liable", "Keep your own copies", "backups"]) {
    assert.ok(text.includes(phrase), phrase);
  }
});

test("every request to the file store carries the session cookie and the app header", () => {
  const lib = source("./user-files.ts");
  assert.match(lib, /credentials: "include"/);
  assert.match(lib, /\[UPLOAD_HEADER\]: "1"/);
  assert.match(lib, /Content-Type": "application\/octet-stream"/);
  assert.doesNotMatch(lib, /createObjectURL|<a /, "files are shown from memory, never linked to");
});

test("accomplishment cards ask for the notice before every upload and keep clicks inside", () => {
  const component = source("../components/accomplishment-files.tsx");
  assert.match(component, /const startAttach = \(\) => setTermsOpen\("agree"\);/);
  assert.doesNotMatch(component, /accepted\) choose\(\)/, "agreeing once does not skip the notice next time");
  assert.match(component, /accepting\.current = acceptTerms\(UPLOAD_TERMS_VERSION\);/);
  assert.match(component, /disabled=\{!agreed\}/);
  assert.match(component, /I understand and agree\./);
  assert.match(component, /UPLOAD_TERMS\.points\.map/);
  assert.match(component, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
  assert.match(component, /accept=\{FILE_ACCEPT\}/);
  assert.match(component, /no IDs, financial or medical documents/);
  assert.match(component, /pickable=\{false\}[^>]*confirmRemove itemNoun="accomplishment"/);
  assert.match(component, /UNDO_REMOVE_MS \+ 500/);

  const page = source("../pages/accomplishments.tsx");
  assert.match(page, /<AccomplishmentFiles itemKey=\{accomplishmentKey\(item\)\} title=\{item\.title\} \/>/);
  assert.match(page, /<AccomplishmentFiles itemKey=\{accomplishmentKey\(modalItem\)\} title=\{modalItem\.title\} \/>/);
  assert.match(page, /<Paperclip className="h-3 w-3" aria-hidden \/>\{fileCount\(item\)\}/);

  const area = source("../components/attachment-area.tsx");
  assert.match(area, /!disabled && pickable && \(/);
  assert.match(area, /will be taken off this \{itemNoun\}/);
});
