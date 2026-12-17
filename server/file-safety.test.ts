import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkInlineAttachments, checkUpload, cleanFileName, MAX_IMAGE_BYTES, MAX_INLINE_ATTACHMENTS, MAX_PDF_BYTES, pdfIsRisky, sniffKind,
  stripJpegMetadata, stripPngMetadata,
} from "./file-safety";

// ── Small, valid-shaped files built byte by byte ──
const segment = (marker: number, payload: Buffer) =>
  Buffer.concat([Buffer.from([0xff, marker, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload]);

function exifPayload(orientation: number, secret: string) {
  const tiff = Buffer.alloc(8 + 2 + 12 * 2 + 4);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(0x2a, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(2, 8);
  tiff.writeUInt16BE(0x0112, 10); tiff.writeUInt16BE(3, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt16BE(orientation, 18);
  tiff.writeUInt16BE(0x8825, 22); tiff.writeUInt16BE(4, 24); tiff.writeUInt32BE(1, 26); tiff.writeUInt32BE(0, 30);
  return Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff, Buffer.from(secret, "latin1")]);
}

const SCAN = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]);
function jpeg({ orientation = 6, secret = "GPS 37.7749 N -122.4194 W" } = {}) {
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    segment(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
    segment(0xe1, exifPayload(orientation, secret)),
    segment(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Creator: Alex</x:xmpmeta>", "latin1")),
    segment(0xe2, Buffer.from("ICC_PROFILE\0\x01\x01colour", "latin1")),
    segment(0xed, Buffer.from("Photoshop 3.0\0IPTC caption", "latin1")),
    segment(0xfe, Buffer.from("Shot at 123 Main Street", "latin1")),
    segment(0xdb, Buffer.alloc(65, 1)),
    SCAN,
  ]);
}

function chunk(type: string, data: Buffer | string) {
  const body = typeof data === "string" ? Buffer.from(data, "latin1") : data;
  const length = Buffer.alloc(4); length.writeUInt32BE(body.length);
  return Buffer.concat([length, Buffer.from(type, "latin1"), body, Buffer.alloc(4)]);
}
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const png = () => Buffer.concat([
  PNG_SIG, chunk("IHDR", Buffer.alloc(13, 1)), chunk("tEXt", "Comment\0taken at home"), chunk("eXIf", "MM\0*GPS"),
  chunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0secret"), chunk("tIME", Buffer.alloc(7)), chunk("pHYs", Buffer.alloc(9)),
  chunk("IDAT", Buffer.from([1, 2, 3, 4])), chunk("IEND", ""),
]);

const PLAIN_PDF = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R /JSONData 3 0 R >> endobj\n%%EOF\n", "latin1");
const dataUrl = (mime: string, bytes: Buffer) => `data:${mime};base64,${bytes.toString("base64")}`;
const has = (bytes: Buffer, text: string) => bytes.toString("latin1").includes(text);

test("a file is identified by its bytes, not its name", () => {
  assert.equal(sniffKind(png()), "png");
  assert.equal(sniffKind(jpeg()), "jpeg");
  assert.equal(sniffKind(PLAIN_PDF), "pdf");
  assert.equal(sniffKind(Buffer.concat([Buffer.alloc(20, 0x20), PLAIN_PDF])), "pdf", "a PDF may start a little way in");
  assert.equal(sniffKind(Buffer.from("<svg onload=alert(1)>")), null);
  assert.equal(sniffKind(Buffer.from("<html><script>alert(1)</script>")), null);
  assert.equal(sniffKind(Buffer.from("GIF89a")), null);
});

test("photo details are removed from a JPEG while the orientation, colour profile and picture stay", () => {
  const original = jpeg();
  const clean = stripJpegMetadata(original);
  for (const secret of ["GPS 37.7749", "xmpmeta", "IPTC", "123 Main Street", "Photoshop"]) assert.ok(!has(clean, secret), secret);
  assert.ok(has(clean, "JFIF"));
  assert.ok(has(clean, "ICC_PROFILE"));
  assert.ok(clean.subarray(clean.length - SCAN.length).equals(SCAN), "the image data is untouched");
  // The orientation comes straight after JFIF, as a tiny EXIF block of its own.
  const jfifEnd = 2 + 2 + clean.readUInt16BE(4);
  assert.deepEqual([...clean.subarray(jfifEnd, jfifEnd + 2)], [0xff, 0xe1]);
  assert.ok(clean.subarray(jfifEnd, jfifEnd + 40).includes(Buffer.from([0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, 0x06])), "orientation 6");
  assert.ok(stripJpegMetadata(clean).equals(clean), "cleaning twice changes nothing");
  assert.ok(!has(stripJpegMetadata(jpeg({ orientation: 1 })), "Exif"), "upright photos need no EXIF at all");
});

test("PNG text, EXIF, XMP and time chunks are dropped; the picture's chunks stay", () => {
  const clean = stripPngMetadata(png());
  for (const gone of ["tEXt", "eXIf", "iTXt", "tIME", "taken at home", "secret"]) assert.ok(!has(clean, gone), gone);
  for (const kept of ["IHDR", "pHYs", "IDAT", "IEND"]) assert.ok(has(clean, kept), kept);
  assert.ok(stripPngMetadata(clean).equals(clean));
});

test("broken images are called damaged instead of being stored", () => {
  const cut = jpeg().subarray(0, 30);
  assert.deepEqual(checkUpload(cut, "x.jpg"), { ok: false, status: 422, message: "That file looks damaged and can't be attached." });
  const noEnd = Buffer.concat([PNG_SIG, chunk("IHDR", Buffer.alloc(13)), chunk("IDAT", "x")]);
  assert.equal((checkUpload(noEnd, "x.png") as { status: number }).status, 422);
  const noHeader = Buffer.concat([PNG_SIG, chunk("IDAT", "x"), chunk("IEND", "")]);
  assert.equal((checkUpload(noHeader, "x.png") as { status: number }).status, 422);
});

test("PDFs that can run scripts, launch programs or carry files are refused", () => {
  assert.equal(pdfIsRisky(PLAIN_PDF), false, "/JSONData is not /JS");
  for (const risky of ["/OpenAction << /S /JavaScript /JS (app.alert(1)) >>", "<</JS(x)>>", "/S /Launch /F (cmd.exe)", "/EmbeddedFiles << >>", "/Type /EmbeddedFile", "/RichMedia", "/S /J#61vaScript", "/AcroForm << /XFA 5 0 R >>"]) {
    const bytes = Buffer.from(`%PDF-1.7\n1 0 obj << ${risky} >> endobj\n%%EOF`, "latin1");
    assert.equal(pdfIsRisky(bytes), true, risky);
    const checked = checkUpload(bytes, "form.pdf");
    assert.equal(checked.ok, false);
    assert.equal((checked as { status: number }).status, 422);
  }
});

test("uploads are checked for type and size and given a safe name", () => {
  assert.deepEqual(checkUpload(Buffer.alloc(0), "a.png"), { ok: false, status: 400, message: "That file is empty." });
  assert.equal((checkUpload(Buffer.from("<svg/>"), "logo.png") as { status: number }).status, 415, "an SVG named .png");
  assert.equal((checkUpload(Buffer.from("MZ\x90\0"), "photo.jpg") as { status: number }).status, 415, "a program named .jpg");
  const bigImage = Buffer.concat([jpeg(), Buffer.alloc(MAX_IMAGE_BYTES)]);
  assert.deepEqual(checkUpload(bigImage, "big.jpg"), { ok: false, status: 413, message: "Images must be under 8 MB." });
  const bigPdf = Buffer.concat([PLAIN_PDF, Buffer.alloc(MAX_PDF_BYTES)]);
  assert.deepEqual(checkUpload(bigPdf, "big.pdf"), { ok: false, status: 413, message: "PDFs must be under 10 MB." });

  const photo = checkUpload(jpeg(), "../../etc/passwd");
  assert.ok(photo.ok);
  assert.equal(photo.mime, "image/jpeg");
  assert.equal(photo.name, ".. .. etc passwd.jpg");
  assert.ok(!has(photo.data, "GPS 37.7749"));
  const pdf = checkUpload(PLAIN_PDF, "Lease.PDF");
  assert.ok(pdf.ok);
  assert.ok(pdf.data.equals(PLAIN_PDF), "a plain PDF is kept as it is");
});

test("file names lose paths, control characters and the wrong extension", () => {
  assert.equal(cleanFileName("holiday.png", "png"), "holiday.png");
  assert.equal(cleanFileName("C:\\Users\\me\\scan.jpeg", "jpeg"), "C Users me scan.jpg");
  assert.equal(cleanFileName("report\u0000\r\n.pdf", "pdf"), "report.pdf");
  assert.equal(cleanFileName("evil.html", "png"), "evil.png");
  assert.equal(cleanFileName("", "pdf"), "document.pdf");
  assert.equal(cleanFileName(undefined, "png"), "image.png");
  assert.equal(cleanFileName(`${"a".repeat(300)}.png`, "png"), `${"a".repeat(100)}.png`);
  assert.equal(cleanFileName('"quoted" <tag>.jpg', "jpeg"), "quoted tag.jpg");
});

test("new quest attachments are checked and cleaned; ones the quest already had pass as they are", () => {
  assert.deepEqual(checkInlineAttachments(undefined), { ok: true, attachments: undefined });
  assert.deepEqual(checkInlineAttachments(null), { ok: true, attachments: [] });
  assert.equal(checkInlineAttachments("nope").ok, false);

  const photo = { id: "a1", type: "image", name: "beach.jpg", size: 1, dataUrl: dataUrl("image/jpeg", jpeg()) };
  const checked = checkInlineAttachments([photo]);
  assert.ok(checked.ok && checked.attachments);
  const cleaned = checked.attachments[0];
  assert.ok(cleaned.dataUrl.startsWith("data:image/jpeg;base64,"));
  assert.ok(!has(Buffer.from(cleaned.dataUrl.split(",")[1], "base64"), "GPS 37.7749"), "location removed");
  assert.equal(cleaned.size, Buffer.from(cleaned.dataUrl.split(",")[1], "base64").length);

  const refused = (item: object, why: RegExp) => {
    const result = checkInlineAttachments([item]);
    assert.equal(result.ok, false, JSON.stringify(item).slice(0, 80));
    assert.match((result as { message: string }).message, why);
  };
  refused({ id: "s", type: "image", name: "logo.svg", size: 1, dataUrl: dataUrl("image/svg+xml", Buffer.from("<svg onload=alert(1)>")) }, /isn't a supported/);
  refused({ id: "h", type: "image", name: "x.png", size: 1, dataUrl: dataUrl("text/html", Buffer.from("<script>")) }, /isn't a supported/);
  refused({ id: "f", type: "image", name: "fake.png", size: 1, dataUrl: dataUrl("image/png", Buffer.from("<html><script>")) }, /isn't really/);
  refused({ id: "g", type: "image", name: "fake.gif", size: 1, dataUrl: dataUrl("image/gif", Buffer.from("nope")) }, /isn't really a GIF/);
  refused({ id: "p", type: "pdf", name: "form.pdf", size: 1, dataUrl: dataUrl("application/pdf", Buffer.from("%PDF-1.7 /JS (x)")) }, /scripts/);
  refused({ id: "v", type: "video", name: "x.png", size: 1, dataUrl: dataUrl("image/png", png()) }, /isn't a supported/);
  refused({ id: "u", type: "image", name: "remote", size: 1, dataUrl: "https://evil.example/tracker.png" }, /isn't a supported/);
  refused({ id: "j", type: "image", name: "x", size: 1, dataUrl: "javascript:alert(1)" }, /isn't a supported/);
  refused({ id: "", type: "image", name: "x", size: 1, dataUrl: dataUrl("image/png", png()) }, /expected shape/);
  refused({ id: "x", type: "script", name: "x", size: 1, dataUrl: dataUrl("image/png", png()) }, /expected shape/);
  assert.equal(checkInlineAttachments(Array.from({ length: MAX_INLINE_ATTACHMENTS + 1 }, (_, i) => ({ ...photo, id: `a${i}` }))).ok, false);

  // An attachment saved before these checks existed keeps saving with its quest, unchanged.
  const legacy = { id: "old", type: "image" as const, name: "old.svg", size: 5, dataUrl: dataUrl("image/svg+xml", Buffer.from("<svg/>")) };
  const kept = checkInlineAttachments([legacy, photo], [legacy]);
  assert.ok(kept.ok && kept.attachments);
  assert.equal(kept.attachments[0].dataUrl, legacy.dataUrl);
  // The same id with different contents is new, so it is checked.
  assert.equal(checkInlineAttachments([{ ...legacy, dataUrl: dataUrl("image/svg+xml", Buffer.from("<svg onload=1/>")) }], [legacy]).ok, false);

  const video = { id: "v1", type: "video", name: "clip.mp4", size: 4, dataUrl: dataUrl("video/mp4", Buffer.from("....ftypmp42")) };
  assert.ok(checkInlineAttachments([video]).ok);
  const pdf = { id: "d1", type: "pdf", name: "plan.pdf", size: 4, dataUrl: dataUrl("application/pdf", PLAIN_PDF) };
  assert.ok(checkInlineAttachments([pdf]).ok);
  const named = checkInlineAttachments([{ ...pdf, name: "bad\u0000name\r\n.pdf" }]);
  assert.ok(named.ok && named.attachments);
  assert.equal(named.attachments[0].name, "badname.pdf");
});
