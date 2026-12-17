// Checks for files people upload: what a file really is (from its bytes, never its name or the type the browser
// claims), size limits, removing hidden details from photos (GPS location, camera, dates), and refusing PDFs that carry
// scripts or embedded files. Shared by the private file store and the attachments saved inside quests.
import { INLINE_IMAGE_TYPES, INLINE_VIDEO_TYPES } from "@shared/user-files";

export type SafeKind = "png" | "jpeg" | "pdf";
export const SAFE_MIME: Record<SafeKind, string> = { png: "image/png", jpeg: "image/jpeg", pdf: "application/pdf" };
const EXTENSION: Record<SafeKind, string> = { png: "png", jpeg: "jpg", pdf: "pdf" };
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_SAFE_BYTES: Record<SafeKind, number> = { png: MAX_IMAGE_BYTES, jpeg: MAX_IMAGE_BYTES, pdf: MAX_PDF_BYTES };

const startsWith = (bytes: Uint8Array, prefix: readonly number[], at = 0) => prefix.every((b, i) => bytes[at + i] === b);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** What a file is, from its first bytes. A PDF may start a little way in, as the format allows. */
export function sniffKind(bytes: Uint8Array): SafeKind | null {
  if (startsWith(bytes, PNG_SIGNATURE)) return "png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (head.includes("%PDF-")) return "pdf";
  return null;
}

class Damaged extends Error {}

// ── JPEG ────────────────────────────────────────────────────────────────────
// Every APP1 (EXIF and XMP: GPS, camera, dates, thumbnails), APP3 to APP13 and APP15 and comment segment is dropped.
// JFIF (APP0), the colour profile (APP2 ICC) and Adobe's colour flag (APP14) stay, as they change how the picture looks.
// The EXIF orientation is put back on its own, so a phone photo is not shown sideways.
function exifOrientation(segment: Buffer): number | null {
  const tiff = segment.subarray(10); // FF E1, length (2), "Exif\0\0"
  if (tiff.length < 8) return null;
  const little = tiff.toString("latin1", 0, 2) === "II";
  if (!little && tiff.toString("latin1", 0, 2) !== "MM") return null;
  const u16 = (at: number) => (at + 2 <= tiff.length ? (little ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at)) : -1);
  const u32 = (at: number) => (at + 4 <= tiff.length ? (little ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at)) : -1);
  const ifd = u32(4);
  const count = u16(ifd);
  if (ifd < 0 || count < 0) return null;
  for (let i = 0; i < Math.min(count, 200); i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === 0x0112) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

function orientationSegment(orientation: number): Buffer {
  const payload = Buffer.alloc(32);
  payload.write("Exif\0\0", 0, "latin1");
  payload.write("MM", 6, "latin1");
  payload.writeUInt16BE(0x2a, 8);
  payload.writeUInt32BE(8, 10); // IFD0 straight after the header
  payload.writeUInt16BE(1, 14); // one entry
  payload.writeUInt16BE(0x0112, 16); // Orientation
  payload.writeUInt16BE(3, 18); // SHORT
  payload.writeUInt32BE(1, 20);
  payload.writeUInt16BE(orientation, 24);
  payload.writeUInt32BE(0, 28); // no next IFD
  return Buffer.concat([Buffer.from([0xff, 0xe1, 0x00, payload.length + 2]), payload]);
}

export function stripJpegMetadata(input: Uint8Array): Buffer {
  const bytes = Buffer.from(input);
  if (!startsWith(bytes, [0xff, 0xd8])) throw new Damaged("not a JPEG");
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  let orientation: number | null = null;
  let afterHeader = 1; // where the orientation goes: after SOI, and after JFIF when there is one
  let pos = 2;
  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) throw new Damaged("bad marker");
    let markerAt = pos;
    while (bytes[markerAt + 1] === 0xff) markerAt++; // fill bytes
    const marker = bytes[markerAt + 1];
    if (marker === undefined) throw new Damaged("truncated");
    if (marker === 0xda || marker === 0xd9) { kept.push(bytes.subarray(markerAt)); pos = bytes.length; break; } // the picture itself, to the end
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { kept.push(bytes.subarray(markerAt, markerAt + 2)); pos = markerAt + 2; continue; }
    if (markerAt + 4 > bytes.length) throw new Damaged("truncated");
    const length = bytes.readUInt16BE(markerAt + 2);
    const end = markerAt + 2 + length;
    if (length < 2 || end > bytes.length) throw new Damaged("bad length");
    const segment = bytes.subarray(markerAt, end);
    const label = segment.toString("latin1", 4, 18);
    const isApp = marker >= 0xe0 && marker <= 0xef;
    if (marker === 0xe1) {
      if (label.startsWith("Exif\0\0")) orientation = exifOrientation(segment) ?? orientation;
    } else if (marker === 0xfe || (isApp && !(marker === 0xe0 || (marker === 0xe2 && label.startsWith("ICC_PROFILE")) || (marker === 0xee && label.startsWith("Adobe"))))) {
      // dropped: comments and other application data
    } else {
      kept.push(segment);
      if (marker === 0xe0 && kept.length === 2) afterHeader = 2;
    }
    pos = end;
  }
  if (orientation && orientation !== 1) kept.splice(afterHeader, 0, orientationSegment(orientation));
  return Buffer.concat(kept);
}

// ── PNG ─────────────────────────────────────────────────────────────────────
// Only the chunks that draw the picture are kept; text, EXIF, time stamps and private chunks are dropped.
const PNG_KEEP = new Set(["IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD", "pHYs", "acTL", "fcTL", "fdAT"]);

export function stripPngMetadata(input: Uint8Array): Buffer {
  const bytes = Buffer.from(input);
  if (!startsWith(bytes, PNG_SIGNATURE)) throw new Damaged("not a PNG");
  const kept: Buffer[] = [bytes.subarray(0, 8)];
  let pos = 8;
  let first = true;
  while (pos < bytes.length) {
    if (pos + 12 > bytes.length) throw new Damaged("truncated");
    const length = bytes.readUInt32BE(pos);
    const type = bytes.toString("latin1", pos + 4, pos + 8);
    const end = pos + 12 + length;
    if (end > bytes.length || !/^[A-Za-z]{4}$/.test(type)) throw new Damaged("bad chunk");
    if (first && type !== "IHDR") throw new Damaged("no header");
    first = false;
    if (PNG_KEEP.has(type)) kept.push(bytes.subarray(pos, end));
    pos = end;
    if (type === "IEND") return Buffer.concat(kept);
  }
  throw new Damaged("no end");
}

// ── PDF ─────────────────────────────────────────────────────────────────────
// A PDF that can run scripts, launch programs or carry other files is refused. This reads the file as written, so it
// is one layer of several: files are also only ever served as downloads, under a sandbox, and drawn by PDF.js with
// scripting off.
const RISKY_PDF = /\/(JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|XFA)(?=[\s/<>[\]()%]|$)/;
// Names can be written with #xx escapes (/J#61vaScript), so those are decoded before looking.
export const pdfIsRisky = (bytes: Uint8Array): boolean =>
  RISKY_PDF.test(Buffer.from(bytes).toString("latin1").replace(/#([0-9a-fA-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))));

/** A file name safe to show and to send back in a download header: no paths or control characters, the right extension. */
export function cleanFileName(name: unknown, kind: SafeKind): string {
  const raw = typeof name === "string" ? name.normalize("NFC") : "";
  const base = raw.replace(/[\u0000-\u001f\u007f-\u009f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim()
    .replace(/\.(png|jpe?g|pdf|[a-z0-9]{1,5})$/i, "").slice(0, 100).trim();
  return `${base || (kind === "pdf" ? "document" : "image")}.${EXTENSION[kind]}`;
}

export type CheckedUpload =
  | { ok: true; kind: SafeKind; mime: string; data: Buffer; name: string }
  | { ok: false; status: number; message: string };

/** Everything a new file goes through before it is stored. */
export function checkUpload(bytes: Uint8Array, name: unknown): CheckedUpload {
  if (bytes.length === 0) return { ok: false, status: 400, message: "That file is empty." };
  const kind = sniffKind(bytes);
  if (!kind) return { ok: false, status: 415, message: "Only PNG, JPG and PDF files can be attached." };
  if (bytes.length > MAX_SAFE_BYTES[kind]) {
    return { ok: false, status: 413, message: kind === "pdf" ? "PDFs must be under 10 MB." : "Images must be under 8 MB." };
  }
  try {
    const data = kind === "png" ? stripPngMetadata(bytes) : kind === "jpeg" ? stripJpegMetadata(bytes) : Buffer.from(bytes);
    if (kind === "pdf" && pdfIsRisky(data)) return { ok: false, status: 422, message: "This PDF contains scripts, actions or embedded files, which can't be attached. Save or print it as a plain PDF and try again." };
    return { ok: true, kind, mime: SAFE_MIME[kind], data, name: cleanFileName(name, kind) };
  } catch (error) {
    if (error instanceof Damaged) return { ok: false, status: 422, message: "That file looks damaged and can't be attached." };
    throw error;
  }
}

// ── Attachments saved inside quests ────────────────────────────────────────
// Those are data URLs in the quest's own row. New ones are checked here: a media type from the allowed list (no SVG,
// HTML or anything that can run code), bytes that match it for the common formats, the size limits, and photos with
// their hidden details removed. Ones the quest already had are left exactly as they are, so older quests keep saving.
type InlineAttachment = { id: string; type: "image" | "video" | "pdf"; dataUrl: string; name: string; size: number };
const INLINE_MIME: Record<InlineAttachment["type"], RegExp> = {
  image: INLINE_IMAGE_TYPES,
  video: INLINE_VIDEO_TYPES,
  pdf: /^application\/pdf$/,
};
const INLINE_LIMIT: Record<InlineAttachment["type"], number> = { image: MAX_IMAGE_BYTES, video: 25 * 1024 * 1024, pdf: MAX_PDF_BYTES };
export const MAX_INLINE_ATTACHMENTS = 30;

export type InlineCheck = { ok: true; attachments: InlineAttachment[] | undefined } | { ok: false; message: string };

export function checkInlineAttachments(value: unknown, previous: readonly InlineAttachment[] = []): InlineCheck {
  if (value === undefined || value === null) return { ok: true, attachments: value === null ? [] : undefined };
  if (!Array.isArray(value)) return { ok: false, message: "Attachments must be a list." };
  if (value.length > MAX_INLINE_ATTACHMENTS) return { ok: false, message: `A quest can hold up to ${MAX_INLINE_ATTACHMENTS} attachments.` };
  const known = new Map(previous.map((a) => [a.id, a.dataUrl]));
  const out: InlineAttachment[] = [];
  for (const item of value as InlineAttachment[]) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id || item.id.length > 100 || typeof item.dataUrl !== "string" || !(item.type in INLINE_MIME)) {
      return { ok: false, message: "An attachment is not in the expected shape." };
    }
    const name = typeof item.name === "string" ? item.name.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 200) : "attachment";
    if (known.get(item.id) === item.dataUrl) { out.push({ ...item, name }); continue; }
    const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]*)$/i.exec(item.dataUrl);
    const mime = match?.[1].toLowerCase() ?? "";
    if (!match || !INLINE_MIME[item.type].test(mime)) return { ok: false, message: `"${name}" isn't a supported image, video or PDF.` };
    let bytes = Buffer.from(match[2], "base64");
    if (bytes.length > INLINE_LIMIT[item.type]) return { ok: false, message: `"${name}" is too large.` };
    const kind = sniffKind(bytes);
    const expected: SafeKind | null = mime === "image/png" ? "png" : mime === "image/jpeg" || mime === "image/jpg" ? "jpeg" : mime === "application/pdf" ? "pdf" : null;
    if (expected && kind !== expected) return { ok: false, message: `"${name}" isn't really the kind of file its name says.` };
    if (mime === "image/gif" && !bytes.toString("latin1", 0, 4).startsWith("GIF8")) return { ok: false, message: `"${name}" isn't really a GIF.` };
    if (mime === "image/webp" && !(bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP")) return { ok: false, message: `"${name}" isn't really a WebP image.` };
    try {
      if (kind === "jpeg") bytes = stripJpegMetadata(bytes);
      else if (kind === "png") bytes = stripPngMetadata(bytes);
      else if (kind === "pdf" && pdfIsRisky(bytes)) return { ok: false, message: `"${name}" contains scripts, actions or embedded files, which can't be attached.` };
    } catch (error) {
      if (error instanceof Damaged) return { ok: false, message: `"${name}" looks damaged and can't be attached.` };
      throw error;
    }
    out.push({ id: item.id, type: item.type, name, size: bytes.length, dataUrl: `data:${mime === "image/jpg" ? "image/jpeg" : mime};base64,${bytes.toString("base64")}` });
  }
  return { ok: true, attachments: out };
}
