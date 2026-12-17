# Quest Attachments

Attach images, videos and PDFs to a quest, then preview them, open them full screen, and download them. The same attachment area is used for quest details, journal entries, weekly planning and beliefs, so it works the same way everywhere.

## Adding files

- Click the paperclip in the description field, pick files, or drag and drop them onto the field.
- Allowed: images up to 8 MB, videos up to 25 MB, PDFs up to 10 MB. A PDF is recognised by its type or by a `.pdf` ending, so a PDF a browser reports as "unknown" still works.
- Anything else, or a file over its limit, is skipped with a message such as `"notes.docx" isn't a supported image, video or PDF.` or `"x.pdf" is 12 MB — PDFs must be under 10 MB.` Other files in the same drop are still added.

## Previewing

Each attachment is a tile under the description with its name and size.

| Kind | Tile | Opening it (click) |
| --- | --- | --- |
| Image | The picture | Full-screen image |
| Video | A video player with controls | Plays in the tile |
| PDF | A picture of the first page, with "PDF · 3 pages" | Full-screen viewer showing every page, scrollable |

The PDF viewer shows at most the first 50 pages and says so for longer files; download the file to read the rest. Press Esc or click outside the pages to close. If a PDF cannot be read (for example a text file renamed to `.pdf`), its tile shows a plain PDF icon and the viewer says "This PDF can't be previewed. Use Download to open it."

## Downloading

- Every tile has a download button in its top-left corner, for images, videos and PDFs alike. On a computer it appears when you hover over the tile; on a phone it is always visible. It is also there in read-only views, where the remove button is not.
- The full-screen viewer has a labelled **Download** button.
- The file is saved under its own name. If the name had no extension, one is added from the file type (`scan` becomes `scan.pdf`).

## Removing an attachment

- In a quest's **detail view**, the X on a tile asks "Remove this attachment?" with the file's name. **Cancel** leaves it alone; **Remove** takes it off the quest and saves.
- Right after, a toast says "Attachment removed" with an **Undo** button. It stays for **8 seconds**. Undo puts the file back in the same place in the list (and saves it again), even if you attached other files in the meantime. Pressing it again does nothing, and the quest stays open while you do.
- Everywhere else the X works as before, with no question: the quest create form, the journal, Daily GEWS, Sparks, beliefs and weekly planning. It is switched on with the `confirmRemove` option of `AttachmentArea` (`client/src/components/attachment-area.tsx`).
- The rules (find, remove, restore in place, never twice) are in `client/src/lib/attachments.ts`: `removeWithUndo`, `restoreAttachment`, `UNDO_REMOVE_MS`.

## How it works

- Files are stored as base64 text inside the quest's `attachments` column (JSONB), so they sync everywhere with the quest and survive redeploys. There is no separate file storage.
- Because of that, base64 adds about a third to the size, each change re-sends the quest's whole attachment list, and the quest list loads every attachment. Keep files modest. The server accepts requests up to 40 MB in total.
- PDFs are drawn by [PDF.js](https://mozilla.github.io/pdf.js/) (`pdfjs-dist`, the broadest-compatibility build) instead of the browser's built-in PDF viewer. That is deliberate: a browser set to "download PDFs" (a Chrome setting) shows an Open button instead of a preview, and the iOS app has no reliable built-in viewer. PDF.js is loaded only the first time a PDF is shown, as its own chunk plus a worker file of about 1.3 MB, so it does not slow the rest of the app.
- Previews are drawn on the device from the stored file and remembered while the page is open; nothing extra is stored.
- Downloads go through a temporary blob link, because browsers refuse or cut off downloads from very long `data:` links.
- `pdfjs-dist` needs Node 22.13 or newer to install. Render runs Node 22.16, so this is fine there.

## Known limits

- In the iOS app, saving a downloaded file may not work from inside the app; open the site in Safari for that.
- Very large or image-heavy PDFs take a moment to preview.
- Higher size limits would slow every quest-list load and risk the server's memory; the fix for that is storing files outside the database, which is not done yet.

## Code

| File | Role |
| --- | --- |
| `client/src/lib/attachments.ts` | Types, limits, validation, reading a file, download and file-name helpers |
| `client/src/lib/pdf-render.ts` | Loads PDF.js on demand, draws pages, makes first-page previews |
| `client/src/components/attachment-area.tsx` | The tiles, the PDF preview tile, the viewer and the download buttons |
| `shared/schema.ts` | `tasks.attachments` shape (`image`, `video` or `pdf`) |

## Tests

`npm run test:unit` runs `client/src/lib/attachments.test.ts` and `client/src/lib/pdf-render.test.ts`. Manual steps: [ATTACHMENTS_TEST_CASES.md](ATTACHMENTS_TEST_CASES.md).

## Accomplishment files (private file store)

Expanded accomplishment cards (and the horizontal view's detail window) have an **Attach** button for PNG, JPG and PDF files. Collapsed cards and bars show a paperclip with the file count.

- **Notice every time.** Each click on Attach opens the "I understand and agree" notice; files can only be picked after ticking the box. It covers allowed files, not uploading sensitive personal information, ownership, privacy, the "as is" / not-liable terms and keeping your own copies. Each agreement is recorded per account (`user_kv` key `files-terms`, not synced to the browser), and the server refuses uploads until the current version (`UPLOAD_TERMS_VERSION` in `shared/user-files.ts`) has been agreed to.
- **Per account.** Files live in the `user_files` table, tied to the user (deleted with the account). Every read, list and delete is filtered by the signed-in user; another account's file id returns 404.
- **Checked by content.** The server identifies files from their bytes (not name or claimed type), enforces 8 MB images / 10 MB PDFs, 10 files per item, 500 files / 300 MB per account, and 60 uploads per 10 minutes per account. Photo metadata (EXIF GPS, camera, XMP, IPTC, comments, PNG text chunks) is removed; orientation and colour profile are kept. PDFs with JavaScript, launch actions, embedded files, rich media or XFA are refused. File names are cleaned.
- **Encrypted at rest.** AES-256-GCM with a fresh nonce per file, bound to `userId:fileId`, so a copied or moved row doesn't decrypt. Key from `FILE_ENCRYPTION_KEY` (recommended) or derived from `SESSION_SECRET`; older keys keep working when a new one is added.
- **Served safely.** Only to the owner, as `attachment` with `nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cross-Origin-Resource-Policy: same-origin`, `no-store` caching and no referrer. The app fetches the bytes and previews them itself; PDFs are drawn by PDF.js without XFA or scripting.
- **Cross-site protection.** Uploads, deletes and accepting the notice need the `x-pq-upload: 1` header, which another site's form or image cannot send, on top of the SameSite session cookie. File API responses are not written to the request log.
- **Removing** asks first and offers Undo for 8 seconds; the file is deleted from the server after that.

Quest attachments (data URLs saved with the quest) now go through the same checks when new: an allowlist of image/video/PDF types (no SVG), magic-byte checks for PNG/JPG/PDF/GIF/WebP, size limits, metadata removal for JPG/PNG and the risky-PDF check. Attachments a quest already had are left as they are.

Not covered: HEIC/WebP metadata isn't removed (quests only), and journal attachments stored in synced browser data don't go through the server checks.

Tests: `server/file-safety.test.ts`, `server/file-crypto.test.ts`, `server/user-files.test.ts`, `client/src/lib/user-files.test.ts`.
