// Private files attached to things in the app (for now, accomplishments on the timeline). Shared by the server, which
// enforces all of it, and the client, which checks early so a person is told before a file is sent.

export const FILE_SCOPES = ["accomplishment"] as const;
export type FileScope = (typeof FILE_SCOPES)[number];
export const isFileScope = (value: unknown): value is FileScope => typeof value === "string" && (FILE_SCOPES as readonly string[]).includes(value);

/** What a file is attached to within its scope, e.g. "2026-hung-my-first-curtain-rod". */
export const ITEM_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,119}$/;

export type UserFileMime = "image/png" | "image/jpeg" | "application/pdf";
export interface UserFile {
  id: string;
  scope: FileScope;
  itemKey: string;
  name: string;
  mime: UserFileMime;
  size: number;
  createdAt: string;
}

export const MAX_FILES_PER_ITEM = 10;
export const MAX_FILES_PER_USER = 500;
export const MAX_BYTES_PER_USER = 300 * 1024 * 1024;
export const MAX_IMAGE_UPLOAD_BYTES = 8 * 1024 * 1024;
export const MAX_PDF_UPLOAD_BYTES = 10 * 1024 * 1024;

/** Sent with every upload and delete; a form or image on another site cannot send it. */
export const UPLOAD_HEADER = "x-pq-upload";

// The media types a quest attachment may have, checked in the browser and again by the server. No SVG, HTML or anything
// else that can run code.
export const INLINE_IMAGE_TYPES = /^image\/(png|jpeg|jpg|gif|webp|heic|heif|avif|bmp|tiff)$/i;
export const INLINE_VIDEO_TYPES = /^video\/(mp4|quicktime|webm|x-m4v|3gpp|ogg)$/i;

// The notice shown before the first upload. Bump the version when it changes, so everyone is asked again.
export const UPLOAD_TERMS_VERSION = "2026-12-16";
export const UPLOAD_TERMS: { title: string; points: string[] } = {
  title: "Before you attach files",
  points: [
    "Only PNG, JPG and PDF files can be attached. Images can be up to 8 MB and PDFs up to 10 MB.",
    "Don't upload sensitive personal information: government IDs, Social Security or passport numbers, bank, card or tax statements, medical records, passwords or recovery codes, or anything you would not want seen if your account were ever compromised.",
    "Only upload files you own or have the right to share, and nothing unlawful.",
    "Your files are private to your account. They are stored encrypted, sent only over HTTPS, shown only to you when you are signed in, and never shared, sold or used to train AI.",
    "Location, camera and other hidden details are removed from photos when they are uploaded. PDFs that contain scripts or embedded files are refused.",
    "You are responsible for what you upload. ProductivityQuest is provided \"as is\", without warranties of any kind, and to the fullest extent permitted by law we are not liable for any loss, exposure or misuse of the files you choose to upload, including any personal or sensitive information in them.",
    "Keep your own copies of anything important. Deleting a file removes it from your account; encrypted database backups can hold it for a limited time afterwards.",
  ],
};
