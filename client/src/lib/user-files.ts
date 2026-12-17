import { MAX_IMAGE_UPLOAD_BYTES, MAX_PDF_UPLOAD_BYTES, UPLOAD_HEADER, type FileScope, type UserFile } from "@shared/user-files";
import type { QuestAttachment } from "@/lib/attachments";

// The private file store, from the browser. Every request carries the session cookie and the upload header; files are
// fetched as bytes and shown from memory, never linked to directly.

export const FILE_ACCEPT = "image/png,image/jpeg,application/pdf,.png,.jpg,.jpeg,.pdf";

const kindOf = (file: File): "image" | "pdf" | null => {
  if (/^image\/(png|jpeg)$/i.test(file.type) || (!file.type && /\.(png|jpe?g)$/i.test(file.name))) return "image";
  if (/^application\/pdf$/i.test(file.type) || ((!file.type || file.type === "application/octet-stream") && /\.pdf$/i.test(file.name))) return "pdf";
  return null;
};

/** Why a picked file will not be sent, or null when it can be. The server checks it again, by its bytes. */
export function checkPickedFile(file: File): string | null {
  const kind = kindOf(file);
  if (!kind) return `"${file.name}" isn't a PNG, JPG or PDF.`;
  if (kind === "image" && file.size > MAX_IMAGE_UPLOAD_BYTES) return `"${file.name}" is over 8 MB. Images must be under 8 MB.`;
  if (kind === "pdf" && file.size > MAX_PDF_UPLOAD_BYTES) return `"${file.name}" is over 10 MB. PDFs must be under 10 MB.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  return null;
}

/** The key an accomplishment's files are kept under: its year and title, e.g. "2026-hung-my-first-curtain-rod". */
export const accomplishmentKey = (item: { year: number; title: string }): string =>
  `${item.year}-${item.title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`.slice(0, 120).replace(/-+$/, "");

async function messageOf(res: Response): Promise<string> {
  try { return ((await res.json()) as { message?: string }).message || res.statusText; } catch { return res.statusText || "Something went wrong."; }
}

async function send(method: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, { ...init, method, credentials: "include", headers: { [UPLOAD_HEADER]: "1", ...(init.headers ?? {}) } });
  if (!res.ok) throw Object.assign(new Error(await messageOf(res)), { status: res.status });
  return res;
}

export const filesKey = (scope: FileScope) => ["/api/files", scope] as const;
export const termsKey = ["/api/files/terms"] as const;

export async function listFiles(scope: FileScope): Promise<UserFile[]> {
  return (await send("GET", `/api/files?scope=${scope}`)).json();
}

export async function uploadFile(scope: FileScope, itemKey: string, file: File): Promise<UserFile> {
  const query = new URLSearchParams({ scope, item: itemKey, name: file.name });
  const res = await send("POST", `/api/files?${query}`, { body: file, headers: { "Content-Type": "application/octet-stream" } });
  return res.json();
}

export async function deleteFile(id: string): Promise<void> {
  await send("DELETE", `/api/files/${encodeURIComponent(id)}`);
  shown.delete(id);
}

export async function getTerms(): Promise<{ version: string; accepted: boolean; acceptedAt: string | null }> {
  return (await send("GET", "/api/files/terms")).json();
}

export async function acceptTerms(version: string): Promise<void> {
  await send("POST", "/api/files/terms", { body: JSON.stringify({ version }), headers: { "Content-Type": "application/json" } });
}

// Each file's bytes, read once per page visit and kept in memory as a data URL for the preview tiles and viewer.
const shown = new Map<string, Promise<string>>();

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Could not read the file."));
    reader.readAsDataURL(blob);
  });
}

export function fileDataUrl(file: UserFile): Promise<string> {
  let pending = shown.get(file.id);
  if (!pending) {
    pending = send("GET", `/api/files/${encodeURIComponent(file.id)}`)
      .then((res) => res.blob())
      .then((blob) => readAsDataUrl(new Blob([blob], { type: file.mime })));
    pending.catch(() => shown.delete(file.id));
    shown.set(file.id, pending);
  }
  return pending;
}

/** A stored file as an attachment tile can show it. */
export const asAttachment = (file: UserFile, dataUrl: string): QuestAttachment =>
  ({ id: file.id, type: file.mime === "application/pdf" ? "pdf" : "image", dataUrl, name: file.name, size: file.size });
