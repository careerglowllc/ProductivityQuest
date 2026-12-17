import { useEffect, useRef, useState } from "react";
import { closeMark, draftAfterRefresh, settleOpenDays, type OpenDays, type SessionDraft } from "@shared/fitness-session";
import type { DayStore } from "@/lib/fitness-draft";
import { subscribeUserDataRefresh } from "@/lib/synced-storage";

/**
 * The day being logged, and any earlier day left open, kept in step with storage and other devices. An earlier day is
 * moved out of the way as soon as it is seen (on load, after every sync, and when the log changes), so today's log
 * always starts fresh. `isDone` says when a day is already in the log (a copy of an ended day sent back by another
 * device); `doneKey` is what it reads, so the days are sorted out again when it changes.
 */
export function useOpenDays<T extends { date: string }>(store: DayStore<T>, isDone: (draft: SessionDraft<T>) => boolean, doneKey: unknown) {
  const done = useRef(isDone);
  done.current = isDone;

  const settle = (open: SessionDraft<T> | null): OpenDays<T> => {
    const unended = store.loadUnended();
    const next = settleOpenDays({ open, unended }, store.loadMarks(), new Date(), done.current);
    if (next.open !== open) store.saveOpen(next.open);
    if (JSON.stringify(next.unended) !== JSON.stringify(unended)) store.saveUnended(next.unended);
    return next;
  };

  const [days, setDays] = useState<OpenDays<T>>(() => settle(store.loadOpen()));
  const current = useRef(days);
  const apply = (next: OpenDays<T>) => {
    if (next.open === current.current.open && JSON.stringify(next.unended) === JSON.stringify(current.current.unended)) return;
    current.current = next;
    setDays(next);
  };

  // Another device may have added to, ended or replaced the open day, or left an earlier one open.
  useEffect(() => subscribeUserDataRefresh(() => apply(settle(draftAfterRefresh(current.current.open, store.loadOpen())))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { apply(settle(current.current.open)); }, [doneKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The day being logged changes (a message, undo, another date) or is closed (null). A closed day is marked, so a copy
  // of it never opens again.
  const setOpen = (next: SessionDraft<T> | null) => {
    const previous = current.current.open;
    if (next === null && previous) store.saveMarks(closeMark(store.loadMarks(), previous));
    store.saveOpen(next);
    apply({ ...current.current, open: next });
  };

  // A day that was saved or discarded, wherever it was.
  const close = (draft: SessionDraft<T>) => {
    if (current.current.open?.id === draft.id) { setOpen(null); return; }
    store.saveMarks(closeMark(store.loadMarks(), draft));
    const unended = current.current.unended.filter((d) => d.id !== draft.id);
    store.saveUnended(unended);
    apply({ ...current.current, unended });
  };

  // Undo for a discarded earlier day: it waits again, as it was.
  const restore = (draft: SessionDraft<T>) => {
    store.saveMarks(store.loadMarks().filter((m) => m.id !== draft.id));
    const unended = [draft, ...current.current.unended.filter((d) => d.id !== draft.id)].sort((a, b) => b.date.localeCompare(a.date));
    store.saveUnended(unended);
    apply({ ...current.current, unended });
  };

  return { draft: days.open, unended: days.unended, setOpen, close, restore };
}
