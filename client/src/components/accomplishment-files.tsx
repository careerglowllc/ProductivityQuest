import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Paperclip, ShieldCheck } from "lucide-react";
import { AttachmentArea } from "@/components/attachment-area";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { UNDO_REMOVE_MS, type QuestAttachment } from "@/lib/attachments";
import {
  FILE_ACCEPT,
  acceptTerms,
  asAttachment,
  checkPickedFile,
  deleteFile,
  fileDataUrl,
  filesKey,
  getTerms,
  listFiles,
  termsKey,
  uploadFile,
} from "@/lib/user-files";
import { MAX_FILES_PER_ITEM, UPLOAD_TERMS, UPLOAD_TERMS_VERSION } from "@shared/user-files";

/** Every accomplishment file of the signed-in person, shared by the page (for counts) and each card. */
export const useAccomplishmentFiles = () =>
  useQuery({ queryKey: filesKey("accomplishment"), queryFn: () => listFiles("accomplishment"), staleTime: 60_000, retry: false });

// The notice read before the first upload, and again whenever its wording changes.
export function UploadTermsDialog({ open, onOpenChange, onAgree }: { open: boolean; onOpenChange: (open: boolean) => void; onAgree?: () => void }) {
  const [agreed, setAgreed] = useState(false);
  useEffect(() => { if (open) setAgreed(false); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto border-yellow-600/40 bg-slate-900 text-slate-200 sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-yellow-100">
            <ShieldCheck className="h-5 w-5 text-emerald-400" aria-hidden /> {UPLOAD_TERMS.title}
          </DialogTitle>
          <DialogDescription className="text-slate-400">Please read this before attaching anything.</DialogDescription>
        </DialogHeader>
        <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-300">
          {UPLOAD_TERMS.points.map((point) => <li key={point}>{point}</li>)}
        </ul>
        {onAgree && (
          <label className="mt-2 flex cursor-pointer items-start gap-2 text-sm text-slate-200">
            <Checkbox checked={agreed} onCheckedChange={(value) => setAgreed(value === true)} aria-label="I understand and agree" className="mt-0.5" />
            <span>I understand and agree.</span>
          </label>
        )}
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>{onAgree ? "Cancel" : "Close"}</Button>
          {onAgree && (
            <Button disabled={!agreed} onClick={onAgree} className="bg-yellow-600 text-slate-950 hover:bg-yellow-500">
              Agree and choose files
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The files attached to one accomplishment: a paperclip to add PNG, JPG or PDF files, and their previews. Files go to the
 * private, encrypted file store and are read back only by their owner.
 */
export function AccomplishmentFiles({ itemKey, title }: { itemKey: string; title: string }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const input = useRef<HTMLInputElement>(null);
  const { data: all = [], isLoading } = useAccomplishmentFiles();
  const terms = useQuery({ queryKey: termsKey, queryFn: getTerms, staleTime: Infinity, retry: false });
  const [termsOpen, setTermsOpen] = useState<"agree" | "read" | null>(null);
  // The acceptance being sent, so files picked straight after agreeing wait for it.
  const accepting = useRef<Promise<void> | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  // Removed files stay in the store until the Undo window has passed.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const pending = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const files = useMemo(() => all.filter((file) => file.itemKey === itemKey), [all, itemKey]);
  const visible = files.filter((file) => !hidden.has(file.id));

  useEffect(() => {
    let live = true;
    for (const file of files) {
      if (urls[file.id]) continue;
      fileDataUrl(file)
        .then((url) => { if (live) setUrls((prev) => ({ ...prev, [file.id]: url })); })
        .catch(() => undefined);
    }
    return () => { live = false; };
  }, [files]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => queryClient.invalidateQueries({ queryKey: filesKey("accomplishment") });

  const remove = (id: string) => {
    pending.current.delete(id);
    deleteFile(id)
      .then(refresh)
      .catch((error: Error) => {
        setHidden((prev) => { const next = new Set(prev); next.delete(id); return next; });
        toast({ title: "Couldn't delete the file", description: error.message, variant: "destructive" });
      });
  };

  // Leaving the page inside the Undo window still deletes what was removed.
  useEffect(() => () => {
    pending.current.forEach((timer, id) => { clearTimeout(timer); remove(id); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const attachments: QuestAttachment[] = visible.filter((file) => urls[file.id]).map((file) => asAttachment(file, urls[file.id]));

  const onChange = (next: QuestAttachment[]) => {
    const keep = new Set(next.map((attachment) => attachment.id));
    const removed = visible.filter((file) => !keep.has(file.id)).map((file) => file.id);
    const restored = Array.from(hidden).filter((id) => keep.has(id));
    for (const id of restored) {
      clearTimeout(pending.current.get(id));
      pending.current.delete(id);
    }
    for (const id of removed) pending.current.set(id, setTimeout(() => remove(id), UNDO_REMOVE_MS + 500));
    setHidden((prev) => {
      const next = new Set(prev);
      restored.forEach((id) => next.delete(id));
      removed.forEach((id) => next.add(id));
      return next;
    });
  };

  const choose = () => input.current?.click();

  const startAttach = () => {
    if (terms.data?.accepted) choose();
    else setTermsOpen("agree");
  };

  const agree = () => {
    accepting.current = acceptTerms(UPLOAD_TERMS_VERSION).then(() => {
      queryClient.setQueryData(termsKey, { version: UPLOAD_TERMS_VERSION, accepted: true, acceptedAt: new Date().toISOString() });
    });
    accepting.current.catch(() => undefined);
    setTermsOpen(null);
    // Opened inside the click, so the browser lets the file picker show.
    choose();
  };

  const upload = async (picked: File[]) => {
    const room = MAX_FILES_PER_ITEM - visible.length;
    const problems = picked.map(checkPickedFile).filter((problem): problem is string => problem !== null);
    let queue = picked.filter((file) => checkPickedFile(file) === null);
    if (queue.length > room) {
      problems.push(`Each accomplishment can hold up to ${MAX_FILES_PER_ITEM} files.`);
      queue = queue.slice(0, Math.max(0, room));
    }
    if (problems.length) {
      toast({ title: queue.length ? "Some files were skipped" : "Couldn't attach", description: problems[0] + (problems.length > 1 ? ` (+${problems.length - 1} more)` : ""), variant: "destructive" });
    }
    if (!queue.length) return;
    setProgress({ done: 0, total: queue.length });
    try {
      if (accepting.current) await accepting.current;
      for (let index = 0; index < queue.length; index++) {
        await uploadFile("accomplishment", itemKey, queue[index]);
        setProgress({ done: index + 1, total: queue.length });
      }
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status === 428) queryClient.setQueryData(termsKey, { version: UPLOAD_TERMS_VERSION, accepted: false, acceptedAt: null });
      toast({ title: "Upload failed", description: (error as Error).message || "Please try again.", variant: "destructive" });
    } finally {
      accepting.current = null;
      setProgress(null);
      refresh();
    }
  };

  const loading = visible.length - attachments.length;

  return (
    // Clicks in here (and in its dialogs and viewer) must not fold the card they sit in.
    <div className="mt-3 space-y-2" onClick={(event) => event.stopPropagation()} data-testid={`accomplishment-files-${itemKey}`}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={startAttach}
          disabled={!!progress || terms.isLoading}
          aria-label={`Attach files to ${title}`}
          title="Attach PNG, JPG or PDF"
          className="inline-flex items-center gap-1.5 rounded-full border border-yellow-500/40 bg-yellow-500/10 px-3 py-1 text-xs text-yellow-200 transition-colors hover:bg-yellow-500/20 disabled:opacity-60"
        >
          {progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Paperclip className="h-3.5 w-3.5" aria-hidden />}
          {progress ? `Uploading ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : "Attach"}
        </button>
        <p className="text-[10px] leading-snug text-slate-500">
          PNG, JPG or PDF · private to you · no IDs, financial or medical documents.{" "}
          <button type="button" onClick={() => setTermsOpen("read")} className="underline decoration-dotted hover:text-slate-300">Upload notice</button>
        </p>
      </div>
      <input
        ref={input}
        type="file"
        accept={FILE_ACCEPT}
        multiple
        hidden
        data-testid="accomplishment-file-input"
        onChange={(event) => {
          const picked = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (picked.length) void upload(picked);
        }}
      />
      {(isLoading || loading > 0) && files.length > 0 && (
        <p role="status" className="text-[10px] text-slate-500">Loading {loading || files.length} file{(loading || files.length) === 1 ? "" : "s"}…</p>
      )}
      {attachments.length > 0 && (
        <AttachmentArea attachments={attachments} onChange={onChange} pickable={false} showHint={false} confirmRemove itemNoun="accomplishment">
          {null}
        </AttachmentArea>
      )}
      <UploadTermsDialog
        open={termsOpen !== null}
        onOpenChange={(open) => { if (!open) setTermsOpen(null); }}
        onAgree={termsOpen === "agree" ? agree : undefined}
      />
    </div>
  );
}
