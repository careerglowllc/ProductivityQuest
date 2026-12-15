/**
 * Calendar Page — Apple Calendar-style UI
 *
 * Features:
 *   • Day / 3-Day / Week / Month views
 *   • Long-press → drag to reposition events (changes scheduled time)
 *   • Edge-drag on top/bottom borders → resize event duration
 *   • Tap → event detail sheet
 *   • Double-tap empty space → create new event
 *   • Swipe → navigate dates
 *   • Google Calendar + PQ task + standalone event sync
 */

import React, { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useIsMobile } from "@/hooks/use-mobile";
import { useTheme } from "@/contexts/theme-context";
import { apiRequest, invalidateCalendarEvents } from "@/lib/queryClient";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Settings,
  X,
  Clock,
  Trash2,
  CheckCircle2,
  Eye,
  SlidersHorizontal,
  Undo2,
  ArrowUpDown,
  Coins,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { QuestTypeIcon } from "@/components/quest-type-chooser";
import { RemindersStrip } from "@/components/reminders-strip";
import { TaskDetailModal } from "@/components/task-detail-modal";
import { questTypeLabel } from "@shared/quest-type";
import { reminderShowsToday, sortReminders } from "@shared/quest-schedule";

// ─── Types ──────────────────────────────────────────────────────────────

interface CalendarEvent {
  id: string;
  title: string;
  start: string;
  end: string;
  description?: string;
  completed?: boolean;
  importance?: string;
  questType?: string;
  goldValue?: number;
  campaign?: string;
  skillTags?: string[];
  duration?: number;
  source?: string;
  calendarColor?: string;
  calendarName?: string;
  recurType?: string;
  googleEventId?: string;
  allDay?: boolean;
}

type ViewMode = "day" | "3day" | "week" | "month";

/** What kind of interaction is active */
type DragMode = "move" | "resize-top" | "resize-bottom";

interface DragState {
  event: CalendarEvent;
  mode: DragMode;
  /** For move: current start minute. For resize-top: new start minute. For resize-bottom: new end minute. */
  minute: number;
  /** Original start minute of the event */
  origStartMin: number;
  /** Original end minute of the event */
  origEndMin: number;
}

// ─── Constants ──────────────────────────────────────────────────────────

const HOUR_HEIGHT = 60;
const TOTAL_HEIGHT = 24 * HOUR_HEIGHT;
const SNAP_MINUTES = 5;
const MIN_DURATION = 15; // minimum event length in minutes
const MOVE_THRESHOLD = 15; // px of movement before cancelling a long-press (forgiving for finger wobble)
const EDGE_ZONE = 18; // px from top/bottom edge that triggers resize (generous for finger taps)

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAY_NAMES_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_NAMES_NARROW = ["S", "M", "T", "W", "T", "F", "S"];

// ─── Helpers ────────────────────────────────────────────────────────────

function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function formatHour(h: number): string {
  if (h === 0) return "12 AM";
  if (h < 12) return `${h} AM`;
  if (h === 12) return "12 PM";
  return `${h - 12} PM`;
}

function formatHourCompact(h: number): string {
  if (h === 0) return "12a";
  if (h < 12) return `${h}a`;
  if (h === 12) return "12p";
  return `${h - 12}p`;
}

function formatTime(d: Date): string {
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
}

function formatTimeShort(d: Date): string {
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).replace(/ /g, "").toLowerCase();
}

function minuteOfDay(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/** Compute origEndMin that is always >= origStartMin.
 *  Uses timestamp diff to avoid midnight-wrap issues where minuteOfDay(end) < minuteOfDay(start). */
function safeEndMinute(start: Date, end: Date): number {
  const startMin = minuteOfDay(start);
  const durMin = Math.round((end.getTime() - start.getTime()) / 60000);
  return Math.max(startMin + MIN_DURATION, startMin + durMin);
}

function snap(m: number): number {
  return Math.round(m / SNAP_MINUTES) * SNAP_MINUTES;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function eventColor(ev: CalendarEvent): string {
  if (ev.calendarColor) return ev.calendarColor;
  if (ev.completed) return "#6b7280";
  switch (ev.importance) {
    case "Pareto": case "High": return "#ef4444";
    case "Med-High": return "#f97316";
    case "Medium": return "#eab308";
    case "Med-Low": return "#3b82f6";
    case "Low": return "#22c55e";
    default: return "#a855f7";
  }
}

function isDraggable(ev: CalendarEvent): boolean {
  return ev.source === "productivityquest" || ev.source === "standalone";
}

function layoutEvents(events: CalendarEvent[]): Map<string, { col: number; total: number }> {
  const result = new Map<string, { col: number; total: number }>();
  if (!events.length) return result;

  // Sort by start time, then by longest duration first (so wide events get col 0)
  const sorted = [...events].sort((a, b) => {
    const diff = new Date(a.start).getTime() - new Date(b.start).getTime();
    if (diff !== 0) return diff;
    return new Date(b.end).getTime() - new Date(a.end).getTime();
  });

  // Step 1: Assign columns greedily (pack into first available column)
  const columns: { end: number; id: string }[][] = [];
  const colAssignment = new Map<string, number>();
  for (const ev of sorted) {
    const start = minuteOfDay(new Date(ev.start));
    const end = Math.max(minuteOfDay(new Date(ev.end)), start + 1); // at least 1 min
    let placed = false;
    for (let c = 0; c < columns.length; c++) {
      const col = columns[c];
      if (start >= col[col.length - 1].end) {
        col.push({ end, id: ev.id });
        colAssignment.set(ev.id, c);
        placed = true;
        break;
      }
    }
    if (!placed) {
      columns.push([{ end, id: ev.id }]);
      colAssignment.set(ev.id, columns.length - 1);
    }
  }

  // Step 2: Build overlap groups — events that ACTUALLY overlap share a group
  // Each group gets its own "total columns" count
  type EvInfo = { id: string; start: number; end: number; col: number };
  const evInfos: EvInfo[] = sorted.map((ev) => ({
    id: ev.id,
    start: minuteOfDay(new Date(ev.start)),
    end: Math.max(minuteOfDay(new Date(ev.end)), minuteOfDay(new Date(ev.start)) + 1),
    col: colAssignment.get(ev.id) || 0,
  }));

  // Find connected overlap groups via sweep
  const groups: EvInfo[][] = [];
  let currentGroup: EvInfo[] = [];
  let groupEnd = 0;

  for (const info of evInfos) {
    if (currentGroup.length === 0 || info.start < groupEnd) {
      // Overlaps with current group
      currentGroup.push(info);
      groupEnd = Math.max(groupEnd, info.end);
    } else {
      // New group — no overlap
      groups.push(currentGroup);
      currentGroup = [info];
      groupEnd = info.end;
    }
  }
  if (currentGroup.length > 0) groups.push(currentGroup);

  // Step 3: For each group, determine the max column used and set total
  for (const group of groups) {
    const maxCol = Math.max(...group.map((e) => e.col));
    const totalCols = maxCol + 1;
    for (const e of group) {
      result.set(e.id, { col: e.col, total: totalCols });
    }
  }

  return result;
}

function getEventsForDate(events: CalendarEvent[], date: Date): CalendarEvent[] {
  return events.filter((ev) => sameDay(new Date(ev.start), date));
}

// ─── Main Component ─────────────────────────────────────────────────────

export default function CalendarPage() {
  const isMobile = useIsMobile();
  const { isDark } = useTheme();
  const queryClient = useQueryClient();
  const { toast, dismiss } = useToast();

  const [currentDate, setCurrentDate] = useState(new Date());
  const [view, setView] = useState<ViewMode>(() => {
    const saved = localStorage.getItem("calendarView");
    return (saved as ViewMode) || (isMobile ? "3day" : "week");
  });
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null);
  const [showNewEventModal, setShowNewEventModal] = useState(false);
  const [newEventDate, setNewEventDate] = useState("");
  const [newEventTime, setNewEventTime] = useState("09:00");
  const [newEventTitle, setNewEventTitle] = useState("");
  const [newEventDuration, setNewEventDuration] = useState("60");

  // Unified drag state: covers move + resize-top + resize-bottom
  const [drag, setDrag] = useState<DragState | null>(null);
  // Keep a ref mirror of drag state so callbacks in stale closures can read the latest value
  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  // Mobile action bubble: which event was tapped (shows View + Adjust)
  const [tappedEvent, setTappedEvent] = useState<CalendarEvent | null>(null);
  const [tapPosition, setTapPosition] = useState<{ x: number; y: number } | null>(null);

  // Resize mode: which event is currently in "adjust" mode (shows big edge handles)
  const [resizeEventId, setResizeEventId] = useState<string | null>(null);

  // Persistent undo action — shown as a button near the + button
  const [lastUndoAction, setLastUndoAction] = useState<{ label: string; undo: () => void } | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);

  // Imperatively set touch-action on scroll container when in resize mode
  // (CSS via React state may not be applied before browser processes the touch)
  // Prevent touch-initiated scroll during resize mode, but keep overflow: auto
  // so programmatic auto-scroll works during drag
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (resizeEventId) {
      el.style.touchAction = "none";
      // Don't set overflowY: hidden — auto-scroll needs overflow: auto to work
    } else {
      el.style.touchAction = "";
    }
  }, [resizeEventId]);

  useEffect(() => { localStorage.setItem("calendarView", view); }, [view]);

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const today = useMemo(() => new Date(), []);

  // ── Data fetching ──
  const { data: settings } = useQuery<any>({ queryKey: ["/api/settings"] });
  const { data: tasks = [] } = useQuery<any[]>({ queryKey: ["/api/tasks"] });
  const [detailTaskId, setDetailTaskId] = useState<number | null>(null);
  const reminders = useMemo(() => {
    const now = new Date();
    return { now, list: sortReminders(tasks.filter((task) => reminderShowsToday(task, now)), now) };
  }, [tasks]);

  const { data: calendarData, isLoading } = useQuery<{ events: CalendarEvent[]; stats?: any }>({
    queryKey: [`/api/google-calendar/events?year=${year}&month=${month}`],
    refetchOnWindowFocus: false,
  });
  const events = calendarData?.events || [];

  const prevMonth = month === 0 ? 11 : month - 1;
  const prevYear = month === 0 ? year - 1 : year;
  const nextMonth = month === 11 ? 0 : month + 1;
  const nextYear = month === 11 ? year + 1 : year;

  const { data: prevData } = useQuery<{ events: CalendarEvent[] }>({
    queryKey: [`/api/google-calendar/events?year=${prevYear}&month=${prevMonth}`],
    enabled: view !== "month", refetchOnWindowFocus: false,
  });
  const { data: nextData } = useQuery<{ events: CalendarEvent[] }>({
    queryKey: [`/api/google-calendar/events?year=${nextYear}&month=${nextMonth}`],
    enabled: view !== "month", refetchOnWindowFocus: false,
  });

  const allEvents = useMemo(() => {
    const merged = [...events];
    if (prevData?.events) merged.push(...prevData.events);
    if (nextData?.events) merged.push(...nextData.events);
    const seen = new Set<string>();
    return merged.filter((e) => { if (seen.has(e.id)) return false; seen.add(e.id); return true; });
  }, [events, prevData, nextData]);

  // ── Mutations ──
  // Delayed invalidation — let optimistic UI settle before refetching from server
  const pendingInvalidation = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleInvalidation = useCallback(() => {
    if (pendingInvalidation.current) clearTimeout(pendingInvalidation.current);
    pendingInvalidation.current = setTimeout(() => {
      invalidateCalendarEvents(queryClient);
      pendingInvalidation.current = null;
    }, 1500); // 1.5s delay so optimistic UI stays stable
  }, [queryClient]);

  const updateStandaloneEvent = useMutation({
    mutationFn: async ({ id, startTime, duration }: { id: string; startTime: string; duration?: number }) => {
      const numId = id.replace("standalone-", "");
      const body: Record<string, unknown> = { startTime };
      if (duration !== undefined) body.duration = duration;
      return apiRequest("PATCH", `/api/standalone-events/${numId}`, body);
    },
    onSuccess: () => scheduleInvalidation(),
  });

  const updateTaskSchedule = useMutation({
    mutationFn: async ({ id, scheduledTime, duration }: { id: string; scheduledTime: string; duration?: number }) => {
      const body: Record<string, unknown> = { scheduledTime };
      if (duration !== undefined) body.duration = duration;
      return apiRequest("PATCH", `/api/tasks/${id}`, body);
    },
    onSuccess: () => {
      scheduleInvalidation();
      // Delay task list invalidation too
      setTimeout(() => queryClient.invalidateQueries({ queryKey: ["/api/tasks"] }), 1500);
    },
  });

  const createStandaloneEvent = useMutation({
    mutationFn: async (data: { title: string; startTime: string; duration: number; color?: string }) =>
      apiRequest("POST", "/api/standalone-events", data),
    onSuccess: () => invalidateCalendarEvents(queryClient),
  });

  const deleteStandaloneEvent = useMutation({
    mutationFn: async (id: string) => {
      const numId = id.replace("standalone-", "");
      return apiRequest("DELETE", `/api/standalone-events/${numId}`);
    },
    onSuccess: () => invalidateCalendarEvents(queryClient),
  });

  // ── Navigation ──
  const navigate = useCallback((dir: -1 | 1) => {
    setCurrentDate((prev) => {
      const d = new Date(prev);
      if (view === "day") d.setDate(d.getDate() + dir);
      else if (view === "3day") d.setDate(d.getDate() + 3 * dir);
      else if (view === "week") d.setDate(d.getDate() + 7 * dir);
      else { d.setMonth(d.getMonth() + dir); d.setDate(1); }
      return d;
    });
  }, [view]);

  const goToToday = useCallback(() => setCurrentDate(new Date()), []);

  // Auto-scroll to current time when calendar loads or view/date changes
  // Use a key to avoid re-scrolling on data refetches
  const lastScrollKeyRef = useRef("");
  useEffect(() => {
    if (view === "month" || isLoading) return;
    const scrollKey = `${view}-${currentDate.toDateString()}`;
    if (lastScrollKeyRef.current === scrollKey) return; // already scrolled for this view+date
    lastScrollKeyRef.current = scrollKey;
    // Use a short delay to ensure the scroll container is laid out after render
    const timer = setTimeout(() => {
      if (!scrollRef.current) return;
      const now = new Date();
      const top = now.getHours() * HOUR_HEIGHT + (now.getMinutes() / 60) * HOUR_HEIGHT - 100;
      scrollRef.current.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }, 150);
    return () => clearTimeout(timer);
  }, [view, currentDate, isLoading]);

  // ── Swipe navigation ──
  const swipeRef = useRef<{ x: number; y: number } | null>(null);
  const onSwipeStart = useCallback((e: React.TouchEvent) => {
    if (drag) return;
    swipeRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, [drag]);
  const onSwipeEnd = useCallback((e: React.TouchEvent) => {
    if (!swipeRef.current || drag) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - swipeRef.current.x;
    const dy = t.clientY - swipeRef.current.y;
    swipeRef.current = null;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 60) navigate(dx > 0 ? -1 : 1);
  }, [navigate, drag]);

  // ── Commit drag/resize result to API ──
  // Helper: format minutes as readable duration
  const fmtDur = (mins: number) => {
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  };

  // Helper: revert an event to its original time/duration
  const revertEvent = useCallback((ev: CalendarEvent, origStartISO: string, origDuration: number) => {
    if (ev.source === "standalone") {
      updateStandaloneEvent.mutate({ id: ev.id, startTime: origStartISO, duration: origDuration });
    } else if (ev.source === "productivityquest") {
      updateTaskSchedule.mutate({ id: ev.id, scheduledTime: origStartISO, duration: origDuration });
    }
    // Also optimistically revert in cache
    optimisticUpdateEvent(ev.id, origStartISO, origDuration);
  }, [updateStandaloneEvent, updateTaskSchedule]);

  // Helper: optimistically update an event in the query cache (instant visual feedback)
  const optimisticUpdateEvent = useCallback((eventId: string, newStartISO: string, newDuration?: number) => {
    queryClient.setQueriesData<{ events: CalendarEvent[]; stats?: any }>(
      { predicate: (q) => typeof q.queryKey[0] === "string" && q.queryKey[0].includes("/api/google-calendar/events") },
      (old) => {
        if (!old?.events) return old;
        return {
          ...old,
          events: old.events.map((e) => {
            if (e.id !== eventId) return e;
            const start = new Date(newStartISO);
            const dur = newDuration ?? Math.round((new Date(e.end).getTime() - new Date(e.start).getTime()) / 60000);
            const end = new Date(start.getTime() + dur * 60000);
            return { ...e, start: start.toISOString(), end: end.toISOString(), duration: dur };
          }),
        };
      },
    );
  }, [queryClient]);

  // Helper: set persistent undo action (persists until used or replaced)
  const setUndoAction = useCallback((label: string, undoFn: () => void) => {
    setLastUndoAction({ label, undo: undoFn });
  }, []);

  // ── Sort / auto-schedule ──────────────────────────────────────────────
  // Sorts PQ tasks on the current day:
  //   • Only reschedules tasks whose source is "productivityquest" (not Google / standalone)
  //   • Orders by importance (Pareto > High > Med-High > Medium > Med-Low > Low)
  //   • Places events after the current time (rounded up to next 5-min)
  //   • Avoids overlapping with fixed events (Google Calendar, standalone, completed PQ)
  //   • All events must finish by 9:30 PM
  //   • "Evening Routine" task is pinned at 9:00 PM
  const [isSorting, setIsSorting] = useState(false);

  const PRIORITY_ORDER: Record<string, number> = {
    Pareto: 0, High: 1, "Med-High": 2, Medium: 3, "Med-Low": 4, Low: 5,
  };
  const SORT_END_MINUTE = 23 * 60; // 11:00 PM = 1380
  const EVENING_ROUTINE_MINUTE = 21 * 60; // 9:00 PM = 1260

  const handleSort = useCallback((opts?: { auto?: boolean }) => {
    // Work with the current view's first date (for day view) or today
    const targetDate = view === "day" ? new Date(currentDate) : new Date();
    const dayEvents = getEventsForDate(allEvents, targetDate);

    // Separate into: movable PQ tasks vs fixed events
    const movable: CalendarEvent[] = [];
    const fixed: CalendarEvent[] = [];
    for (const ev of dayEvents) {
      if (ev.source === "productivityquest" && !ev.completed) {
        movable.push(ev);
      } else {
        fixed.push(ev);
      }
    }

    if (movable.length === 0) {
      if (!opts?.auto) toast({ title: "Nothing to sort", description: "No unscheduled tasks on this day." });
      return;
    }

    // Save originals for undo
    const originals = movable.map((ev) => ({
      id: ev.id,
      startISO: ev.start,
      duration: Math.round((new Date(ev.end).getTime() - new Date(ev.start).getTime()) / 60000),
    }));

    // Build "blocked" intervals from fixed events (in minutes of day)
    const blocked: { start: number; end: number }[] = fixed.map((ev) => ({
      start: minuteOfDay(new Date(ev.start)),
      end: minuteOfDay(new Date(ev.end)),
    }));

    // Determine start minute: now (rounded up to next 5-min) or 8:00 AM, whichever is later
    const now = new Date();
    let startCursor: number;
    if (sameDay(targetDate, now)) {
      startCursor = snap(minuteOfDay(now) + 4); // round up to next 5-min slot
      startCursor = Math.max(startCursor, 8 * 60); // no earlier than 8 AM
    } else {
      startCursor = 8 * 60; // 8:00 AM for future dates
    }

    // Separate evening routine from regular tasks
    const isEveningRoutine = (ev: CalendarEvent) =>
      ev.title.toLowerCase().includes("evening routine");

    const eveningRoutineTask = movable.find(isEveningRoutine);
    const regularTasks = movable.filter((ev) => !isEveningRoutine(ev));

    // Sort regular tasks by priority (highest first), then by duration (longest first for tiebreaker)
    regularTasks.sort((a, b) => {
      const pa = PRIORITY_ORDER[a.importance || "Medium"] ?? 3;
      const pb = PRIORITY_ORDER[b.importance || "Medium"] ?? 3;
      if (pa !== pb) return pa - pb;
      const da = (new Date(a.end).getTime() - new Date(a.start).getTime()) / 60000;
      const db = (new Date(b.end).getTime() - new Date(b.start).getTime()) / 60000;
      return db - da; // longer tasks first
    });

    // Schedule function: find next available slot that doesn't overlap blocked intervals
    const scheduledBlocked = [...blocked]; // mutable copy — we add each placed task to this

    const findSlot = (durationMin: number, fromMinute: number, beforeMinute: number): number | null => {
      let cursor = snap(fromMinute);
      while (cursor + durationMin <= beforeMinute) {
        const slotEnd = cursor + durationMin;
        // Check for conflicts with any blocked interval
        const conflict = scheduledBlocked.find(
          (b) => cursor < b.end && slotEnd > b.start
        );
        if (!conflict) return cursor;
        // Jump past the conflicting block
        cursor = snap(conflict.end);
      }
      return null; // no room before deadline
    };

    // Force-place as last resort: find the slot with fewest/least overlap after fromMinute
    const forceSlot = (durationMin: number, fromMinute: number): number => {
      // Try every 5-min slot from fromMinute to midnight, pick first that ends by midnight
      let cursor = snap(fromMinute);
      while (cursor + durationMin <= 24 * 60) {
        return cursor; // just return the first available time regardless of overlap
      }
      return snap(fromMinute); // absolute fallback
    };

    // If there's an evening routine, block out its slot at 9 PM
    if (eveningRoutineTask) {
      const erDuration = Math.round(
        (new Date(eveningRoutineTask.end).getTime() - new Date(eveningRoutineTask.start).getTime()) / 60000
      ) || 30;
      scheduledBlocked.push({
        start: EVENING_ROUTINE_MINUTE,
        end: EVENING_ROUTINE_MINUTE + erDuration,
      });
    }

    // Place regular tasks — advance cursor after each placement so tasks don't pile up at same time
    const updates: { ev: CalendarEvent; newStartMin: number }[] = [];
    let cursor = startCursor;

    for (const ev of regularTasks) {
      const dur = Math.round(
        (new Date(ev.end).getTime() - new Date(ev.start).getTime()) / 60000
      ) || 30;

      // Try to find a clean non-overlapping slot from current cursor up to SORT_END_MINUTE
      let slotStart = findSlot(dur, cursor, SORT_END_MINUTE);

      if (slotStart === null) {
        // No clean slot before 11 PM — try from startCursor ignoring cursor (earlier tasks may have freed up gaps)
        slotStart = findSlot(dur, startCursor, SORT_END_MINUTE);
      }

      if (slotStart === null) {
        // Last resort: force-place after current cursor (allow overlap) so task is still moved to today
        slotStart = forceSlot(dur, cursor);
      }

      updates.push({ ev, newStartMin: slotStart });
      scheduledBlocked.push({ start: slotStart, end: slotStart + dur });
      // Advance cursor to end of this placed task (so next task starts after it by default)
      cursor = Math.max(cursor, slotStart + dur);
    }

    // Place evening routine at 9 PM
    if (eveningRoutineTask) {
      updates.push({ ev: eveningRoutineTask, newStartMin: EVENING_ROUTINE_MINUTE });
    }

    if (updates.length === 0) {
      toast({ title: "No room", description: "Could not fit any tasks in the remaining schedule." });
      return;
    }

    // Apply updates — optimistic + API
    setIsSorting(true);
    for (const { ev, newStartMin } of updates) {
      const newStart = new Date(targetDate);
      newStart.setHours(Math.floor(newStartMin / 60), newStartMin % 60, 0, 0);
      const dur = Math.round(
        (new Date(ev.end).getTime() - new Date(ev.start).getTime()) / 60000
      ) || 30;
      optimisticUpdateEvent(ev.id, newStart.toISOString(), dur);
      updateTaskSchedule.mutate({ id: ev.id, scheduledTime: newStart.toISOString(), duration: dur });
    }
    setIsSorting(false);

    // Undo function
    const doUndo = () => {
      for (const orig of originals) {
        optimisticUpdateEvent(orig.id, orig.startISO, orig.duration);
        updateTaskSchedule.mutate({ id: orig.id, scheduledTime: orig.startISO, duration: orig.duration });
      }
      setLastUndoAction(null);
    };

    setUndoAction(`Sorted ${updates.length} tasks`, doUndo);
    toast({
      title: `${opts?.auto ? "Auto-sorted" : "Sorted"} ${updates.length} task${updates.length > 1 ? "s" : ""}`,
      description: opts?.auto
        ? "Synced tasks were ordered by priority on today's schedule."
        : "Tasks ordered by priority, placed after current time. Overlaps only if unavoidable.",
      duration: 10000,
      action: <ToastAction altText="Undo" onClick={() => { dismiss(); doUndo(); toast({ title: "Action undone", duration: 1000 }); }}>Undo</ToastAction>,
    });
  }, [allEvents, currentDate, view, toast, dismiss, optimisticUpdateEvent, updateTaskSchedule, setUndoAction]);

  // Auto-apply the priority sort once after a Calendar sync. The Quests page sets the
  // "pq-autosort-after-sync" flag when a sync completes; when the calendar next loads with
  // events ready, we run the same sort the manual button uses (silent if nothing to sort).
  const lastAutoSortTsRef = useRef<number>(0);
  useEffect(() => {
    if (isLoading) return; // wait until events are loaded
    let flag: string | null = null;
    try { flag = localStorage.getItem("pq-autosort-after-sync"); } catch {}
    if (!flag) return;
    const ts = parseInt(flag, 10);
    // Ignore stale (>5 min) or already-handled signals
    if (Number.isNaN(ts) || Date.now() - ts > 5 * 60 * 1000) {
      try { localStorage.removeItem("pq-autosort-after-sync"); } catch {}
      return;
    }
    if (ts <= lastAutoSortTsRef.current) return;
    lastAutoSortTsRef.current = ts;
    try { localStorage.removeItem("pq-autosort-after-sync"); } catch {}
    // Defer so allEvents/state are fully settled before sorting
    const t = setTimeout(() => handleSort({ auto: true }), 400);
    return () => clearTimeout(t);
  }, [isLoading, allEvents, handleSort]);

  const commitDrag = useCallback((ds: DragState) => {
    const ev = ds.event;
    const origStart = new Date(ev.start);
    const origEnd = new Date(ev.end);
    const origDuration = Math.round((origEnd.getTime() - origStart.getTime()) / 60000);
    const origStartISO = origStart.toISOString();

    const doUndo = () => {
      revertEvent(ev, origStartISO, origDuration);
      setLastUndoAction(null);
    };

    if (ds.mode === "move") {
      const newStart = new Date(origStart);
      const snapped = snap(clamp(ds.minute, 0, 1440 - MIN_DURATION));
      newStart.setHours(Math.floor(snapped / 60), snapped % 60, 0, 0);
      // Optimistic update — instant visual
      optimisticUpdateEvent(ev.id, newStart.toISOString());
      // Fire API call in background
      if (ev.source === "standalone") {
        updateStandaloneEvent.mutate({ id: ev.id, startTime: newStart.toISOString() });
      } else if (ev.source === "productivityquest") {
        updateTaskSchedule.mutate({ id: ev.id, scheduledTime: newStart.toISOString() });
      }
      setUndoAction(`Moved to ${formatTimeShort(newStart)}`, doUndo);
      toast({
        title: `Event set to ${formatTimeShort(newStart)}`,
        description: `Moved from ${formatTimeShort(origStart)}`,
        duration: 10000,
        action: <ToastAction altText="Undo" onClick={() => { dismiss(); doUndo(); toast({ title: "Action undone", duration: 1000 }); }}>Undo</ToastAction>,
      });
    } else if (ds.mode === "resize-top") {
      const newStartMin = snap(clamp(ds.minute, 0, ds.origEndMin - MIN_DURATION));
      const newDuration = ds.origEndMin - newStartMin;
      const newStart = new Date(origStart);
      newStart.setHours(Math.floor(newStartMin / 60), newStartMin % 60, 0, 0);
      // Optimistic update
      optimisticUpdateEvent(ev.id, newStart.toISOString(), newDuration);
      if (ev.source === "standalone") {
        updateStandaloneEvent.mutate({ id: ev.id, startTime: newStart.toISOString(), duration: newDuration });
      } else if (ev.source === "productivityquest") {
        updateTaskSchedule.mutate({ id: ev.id, scheduledTime: newStart.toISOString(), duration: newDuration });
      }
      setUndoAction(`Duration → ${fmtDur(newDuration)}`, doUndo);
      toast({
        title: "Duration changed",
        description: `${fmtDur(origDuration)} → ${fmtDur(newDuration)}`,
        duration: 10000,
        action: <ToastAction altText="Undo" onClick={() => { dismiss(); doUndo(); toast({ title: "Action undone", duration: 1000 }); }}>Undo</ToastAction>,
      });
    } else if (ds.mode === "resize-bottom") {
      const newEndMin = snap(clamp(ds.minute, ds.origStartMin + MIN_DURATION, 1440));
      const newDuration = newEndMin - ds.origStartMin;
      // Optimistic update
      optimisticUpdateEvent(ev.id, origStart.toISOString(), newDuration);
      if (ev.source === "standalone") {
        updateStandaloneEvent.mutate({ id: ev.id, startTime: origStart.toISOString(), duration: newDuration });
      } else if (ev.source === "productivityquest") {
        updateTaskSchedule.mutate({ id: ev.id, scheduledTime: origStart.toISOString(), duration: newDuration });
      }
      setUndoAction(`Duration → ${fmtDur(newDuration)}`, doUndo);
      toast({
        title: "Duration changed",
        description: `${fmtDur(origDuration)} → ${fmtDur(newDuration)}`,
        duration: 10000,
        action: <ToastAction altText="Undo" onClick={() => { dismiss(); doUndo(); toast({ title: "Action undone", duration: 1000 }); }}>Undo</ToastAction>,
      });
    }
  }, [updateStandaloneEvent, updateTaskSchedule, toast, dismiss, revertEvent, optimisticUpdateEvent, setUndoAction]);

  // ── Create new event ──
  const openNewEvent = useCallback((date?: Date, minute?: number) => {
    const d = date || currentDate;
    const m = minute !== undefined ? snap(minute) : 9 * 60;
    setNewEventDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
    setNewEventTime(`${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`);
    setNewEventTitle("");
    setNewEventDuration("60");
    setShowNewEventModal(true);
  }, [currentDate]);

  const handleCreateEvent = useCallback(() => {
    if (!newEventTitle.trim()) return;
    const [y, mo, d] = newEventDate.split("-").map(Number);
    const [h, mi] = newEventTime.split(":").map(Number);
    const start = new Date(y, mo - 1, d, h, mi);
    createStandaloneEvent.mutate(
      { title: newEventTitle.trim(), startTime: start.toISOString(), duration: parseInt(newEventDuration) || 60, color: "#a855f7" },
      { onSuccess: () => { setShowNewEventModal(false); toast({ title: "Event created" }); } }
    );
  }, [newEventTitle, newEventDate, newEventTime, newEventDuration, createStandaloneEvent, toast]);

  // ── Delete event ──
  const handleDeleteEvent = useCallback((ev: CalendarEvent) => {
    if (ev.source === "standalone") {
      deleteStandaloneEvent.mutate(ev.id, {
        onSuccess: () => { setSelectedEvent(null); toast({ title: "Event deleted" }); },
      });
    } else if (ev.source === "productivityquest") {
      apiRequest("POST", `/api/tasks/${ev.id}/unschedule`, { removeFromGoogleCalendar: true }).then(() => {
        invalidateCalendarEvents(queryClient);
        queryClient.invalidateQueries({ queryKey: ["/api/tasks"] });
        setSelectedEvent(null);
        toast({ title: "Removed from calendar" });
      });
    }
  }, [deleteStandaloneEvent, queryClient, toast]);

  // ── View dates ──
  const viewDates = useMemo((): Date[] => {
    if (view === "day") return [new Date(currentDate)];
    if (view === "3day") return [0, 1, 2].map((i) => { const d = new Date(currentDate); d.setDate(d.getDate() + i); return d; });
    if (view === "week") {
      const start = new Date(currentDate);
      start.setDate(start.getDate() - start.getDay());
      return Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
    }
    return [];
  }, [view, currentDate]);

  // ── Title ──
  const titleStr = useMemo(() => {
    if (view === "month") return `${MONTH_NAMES[month]} ${year}`;
    if (view === "day") return currentDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
    if (viewDates.length > 1) {
      const first = viewDates[0], last = viewDates[viewDates.length - 1];
      if (first.getMonth() === last.getMonth())
        return `${MONTH_NAMES[first.getMonth()].slice(0, 3)} ${first.getDate()}\u2013${last.getDate()}, ${first.getFullYear()}`;
      return `${MONTH_NAMES[first.getMonth()].slice(0, 3)} ${first.getDate()} \u2013 ${MONTH_NAMES[last.getMonth()].slice(0, 3)} ${last.getDate()}`;
    }
    return `${MONTH_NAMES[month]} ${year}`;
  }, [view, currentDate, viewDates, month, year]);

  const isViewingToday = sameDay(currentDate, today) || (view === "month" && month === today.getMonth() && year === today.getFullYear());

  // ═════════════════════════════════════════════════════════════════════
  //  RENDER
  // ═════════════════════════════════════════════════════════════════════

  return (
    <div
      className={`${isDark ? "bg-gradient-to-br from-slate-900 via-purple-950 to-slate-900" : "bg-gray-50"} ${isMobile ? "fixed inset-0 overflow-hidden" : "min-h-screen pt-24 pb-8 px-8"}`}
      style={isMobile ? { top: 0, bottom: "calc(4rem + env(safe-area-inset-bottom, 0px))", left: 0, right: 0, paddingTop: "env(safe-area-inset-top, 0px)", overflowX: "hidden" } : undefined}
    >
      <div className={isMobile ? "h-full flex flex-col w-full min-w-0 overflow-x-hidden" : "max-w-7xl mx-auto"}>
        {/* Desktop: the card fills the window (minus page padding and the sync footer) so only the grid scrolls and the header stays put. */}
        <div className={isMobile ? "flex-1 flex flex-col min-h-0 w-full min-w-0" : `${isDark ? "bg-gray-900/60 border border-purple-500/20" : "bg-white border border-purple-300/40 shadow-sm"} rounded-xl p-4 flex flex-col h-[calc(100vh-10rem)] min-h-[32rem]`}>
          {/* Top bar */}
          <div className={`flex items-center justify-between ${isMobile ? "px-2 pt-1.5 pb-1" : "mb-4"} flex-shrink-0 w-full min-w-0`}>
            <div className="flex items-center gap-1 min-w-0 flex-shrink overflow-hidden">
              <Button variant="ghost" size="sm" onClick={() => navigate(-1)} className="h-7 w-7 p-0 flex-shrink-0 text-purple-500 hover:bg-purple-500/10"><ChevronLeft className="w-4 h-4" /></Button>
              <span className={`font-bold truncate ${isMobile ? "text-sm" : "text-lg"} ${isDark ? "text-white" : "text-gray-900"} min-w-0`}>{titleStr}</span>
              <Button variant="ghost" size="sm" onClick={() => navigate(1)} className="h-7 w-7 p-0 flex-shrink-0 text-purple-500 hover:bg-purple-500/10"><ChevronRight className="w-4 h-4" /></Button>
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {!isViewingToday && <Button size="sm" onClick={goToToday} className={`${isMobile ? "h-7 px-2 text-xs" : "h-8 px-3 text-sm"} bg-purple-600 hover:bg-purple-500`}>Today</Button>}
              <Button
                size="sm"
                variant="ghost"
                disabled={!lastUndoAction}
                onClick={() => { if (lastUndoAction) { dismiss(); lastUndoAction.undo(); setLastUndoAction(null); toast({ title: "Action undone", duration: 1000 }); } }}
                className={`${isMobile ? "h-7 w-7 p-0" : "h-8 px-2"} ${lastUndoAction ? "text-yellow-400 hover:text-yellow-300 hover:bg-yellow-500/10" : "text-gray-600"} transition-colors`}
                title={lastUndoAction?.label || "No action to undo"}
              >
                <Undo2 className="w-4 h-4" />
              </Button>
              {!isMobile && <Link href="/settings/google-calendar"><Button variant="ghost" size="sm" className="h-8 px-2 text-purple-300"><Settings className="w-4 h-4" /></Button></Link>}
              {view !== "month" && (
                <Button size="sm" variant="ghost" onClick={() => handleSort()} disabled={isSorting} className={`${isMobile ? "h-7 w-7 p-0" : "h-8 px-2"} text-purple-300 hover:text-purple-100 hover:bg-purple-500/10`} title="Sort tasks by priority">
                  <ArrowUpDown className={isMobile ? "w-3.5 h-3.5" : "w-4 h-4"} />
                </Button>
              )}
              <Button size="sm" onClick={() => openNewEvent()} className={`${isMobile ? "h-7 w-7 p-0" : "h-8 px-3"} bg-purple-600 hover:bg-purple-500`}>
                <Plus className={isMobile ? "w-4 h-4" : "w-4 h-4 mr-1"} />{!isMobile && "New Event"}
              </Button>
              {isMobile && <Link href="/settings/google-calendar"><Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-purple-300"><Settings className="w-3.5 h-3.5" /></Button></Link>}
            </div>
          </div>

          {/* View switcher */}
          <div className={`flex gap-0 ${isDark ? "bg-gray-800/60 border-purple-500/20" : "bg-gray-100 border-gray-200"} ${isMobile ? "mx-2 p-0.5 rounded-md mb-1 w-[calc(100%-1rem)]" : "p-1 rounded-lg mb-4 max-w-md"} border flex-shrink-0 overflow-hidden`}>
            {(["day", "3day", "week", "month"] as ViewMode[]).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`flex-1 ${isMobile ? "py-0.5 text-[11px]" : "py-1.5 text-sm"} rounded font-medium transition-colors ${view === v ? "bg-purple-600 text-white" : isDark ? "text-gray-400 hover:text-white hover:bg-gray-700/50" : "text-gray-500 hover:text-gray-900 hover:bg-gray-200/70"}`}>
                {v === "3day" ? "3 Day" : v.charAt(0).toUpperCase() + v.slice(1)}
              </button>
            ))}
          </div>

          <RemindersStrip reminders={reminders.list} now={reminders.now} onOpen={setDetailTaskId} className={`flex-shrink-0 ${isMobile ? "mx-2 mb-1" : "mb-4"}`} />

          {isLoading && <div className="flex-1 flex items-center justify-center"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-400" /></div>}

          {!isLoading && view === "month" && (
            <MonthView year={year} month={month} allEvents={allEvents} today={today} isMobile={isMobile} isDark={isDark} onSwipeStart={onSwipeStart} onSwipeEnd={onSwipeEnd} onDayClick={(d) => { setCurrentDate(d); setView("day"); }} onEventClick={setSelectedEvent} />
          )}
          {!isLoading && view !== "month" && (
            <TimeGridView
              dates={viewDates} allEvents={allEvents} today={today} isMobile={isMobile} isDark={isDark} scrollRef={scrollRef}
              drag={drag}
              resizeEventId={resizeEventId}
              onSwipeStart={onSwipeStart} onSwipeEnd={onSwipeEnd}
              onEventTap={(ev, pos) => {
                // Both mobile and desktop: tap/click shows action bubble
                if (tappedEvent?.id === ev.id) {
                  setTappedEvent(null);
                  setTapPosition(null);
                } else {
                  setTappedEvent(ev);
                  setTapPosition(pos || null);
                }
                setResizeEventId(null);
              }}
              onDragStart={(ds) => setDrag(ds)}
              onDragUpdate={(minute) => setDrag((prev) => prev ? { ...prev, minute } : null)}
              onDragEnd={() => {
                // Read from dragRef to avoid stale closure — the inline onDragEnd
                // may be captured before React re-renders with the latest drag state.
                const d = dragRef.current;
                if (d) { const wasMove = d.mode === "move"; commitDrag(d); setDrag(null); if (wasMove) setResizeEventId(null); }
              }}
              onDragCancel={() => setDrag(null)}
              onEmptyTap={(date, minute) => {
                setTappedEvent(null);
                if (resizeEventId) {
                  // In resize mode: just exit resize mode (like pressing Done)
                  setResizeEventId(null);
                } else {
                  openNewEvent(date, minute);
                }
              }}
            />
          )}
        </div>

        {!isMobile && (
          <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
            <div className="flex items-center gap-1.5"><div className="w-2 h-2 rounded-full bg-green-500/60" /><span>Google Calendar synced</span></div>
            {settings?.googleCalendarLastSync && <span>Last sync: {new Date(settings.googleCalendarLastSync).toLocaleString()}</span>}
          </div>
        )}
      </div>

      {detailTaskId && (
        <TaskDetailModal
          task={tasks.find((task) => task.id === detailTaskId)}
          open
          onOpenChange={(open) => { if (!open) setDetailTaskId(null); }}
        />
      )}

      {selectedEvent && (
        <EventDetailSheet
          event={selectedEvent}
          isMobile={isMobile}
          onClose={() => setSelectedEvent(null)}
          onDelete={() => handleDeleteEvent(selectedEvent)}
          onAdjust={isDraggable(selectedEvent) ? () => {
            setResizeEventId(selectedEvent.id);
            setSelectedEvent(null);
          } : undefined}
        />
      )}

      {/* Action bubble — tap event to see View / Adjust options */}
      {tappedEvent && !resizeEventId && tapPosition && (
        <EventActionBubble
          event={tappedEvent}
          tapX={tapPosition.x}
          tapY={tapPosition.y}
          onView={() => { setSelectedEvent(tappedEvent); setTappedEvent(null); setTapPosition(null); }}
          onAdjust={() => { setResizeEventId(tappedEvent.id); setTappedEvent(null); setTapPosition(null); }}
          onDelete={() => { handleDeleteEvent(tappedEvent); setTappedEvent(null); setTapPosition(null); }}
          onDismiss={() => { setTappedEvent(null); setTapPosition(null); }}
        />
      )}

      {/* Resize mode banner — centered at top */}
      {resizeEventId && (
        <div className={`fixed ${isMobile ? "top-[env(safe-area-inset-top,0px)]" : "top-4 md:left-[var(--dash-sidebar-w)]"} left-0 right-0 z-40 flex justify-center pointer-events-none`} style={isMobile ? { paddingTop: 6 } : undefined}>
          <div className="flex items-center gap-3 bg-gray-900/95 border border-purple-500/40 rounded-full px-6 py-2.5 shadow-xl shadow-purple-500/20 backdrop-blur-sm pointer-events-auto">
            <SlidersHorizontal className="w-4 h-4 text-purple-400" />
            <span className="text-sm text-white font-medium whitespace-nowrap">{isMobile ? "Drag edges to resize" : "Drag edges to resize · Click body to move"}</span>
            <button
              onClick={() => setResizeEventId(null)}
              className="ml-1 bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold px-3 py-1 rounded-full"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {showNewEventModal && (
        <NewEventModal date={newEventDate} time={newEventTime} title={newEventTitle} duration={newEventDuration}
          onDateChange={setNewEventDate} onTimeChange={setNewEventTime} onTitleChange={setNewEventTitle} onDurationChange={setNewEventDuration}
          onCreate={handleCreateEvent} onClose={() => setShowNewEventModal(false)} />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  TimeGridView
// ═══════════════════════════════════════════════════════════════════════

interface TimeGridViewProps {
  dates: Date[];
  allEvents: CalendarEvent[];
  today: Date;
  isMobile: boolean;
  isDark: boolean;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  drag: DragState | null;
  resizeEventId: string | null;
  onSwipeStart: (e: React.TouchEvent) => void;
  onSwipeEnd: (e: React.TouchEvent) => void;
  onEventTap: (ev: CalendarEvent, pos?: { x: number; y: number }) => void;
  onDragStart: (ds: DragState) => void;
  onDragUpdate: (minute: number) => void;
  onDragEnd: () => void;
  onDragCancel: () => void;
  onEmptyTap: (date: Date, minute: number) => void;
}

function TimeGridView({ dates, allEvents, today, isMobile, isDark, scrollRef, drag, resizeEventId, onSwipeStart, onSwipeEnd, onEventTap, onDragStart, onDragUpdate, onDragEnd, onDragCancel, onEmptyTap }: TimeGridViewProps) {
  const numCols = dates.length;
  const timeLabelWidth = isMobile ? (numCols > 3 ? 28 : 36) : 56;

  return (
    <div ref={scrollRef as React.RefObject<HTMLDivElement>} className="flex-1 min-h-0 overflow-auto relative" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
      {/* Sticky day headers */}
      <div className={`sticky top-0 z-20 flex ${isDark ? "bg-gray-900/95" : "bg-white/95"} backdrop-blur-sm border-b ${isDark ? "border-purple-500/20" : "border-gray-200"}`}>
        <div style={{ width: timeLabelWidth, flexShrink: 0 }} />
        {dates.map((date, i) => {
          const isToday = sameDay(date, today);
          return (
            <div key={i} className={`flex-1 text-center py-1 border-l ${isDark ? "border-purple-500/10" : "border-gray-100"} ${isToday ? `border-b-2 ${isDark ? "border-b-purple-400" : "border-b-purple-500"}` : ""}`}>
              <div className={`text-[10px] font-semibold ${isToday ? "text-purple-500" : isDark ? "text-gray-400" : "text-gray-500"}`}>
                {isMobile && numCols > 3 ? DAY_NAMES_NARROW[date.getDay()] : DAY_NAMES_SHORT[date.getDay()]}
              </div>
              <div className={`text-sm font-bold ${isToday ? (isDark ? "text-purple-300" : "text-purple-600") : isDark ? "text-white" : "text-gray-900"}`}>{date.getDate()}</div>
            </div>
          );
        })}
      </div>

      {/* All-day events banner */}
      {(() => {
        const hasAnyAllDay = dates.some((d) => getEventsForDate(allEvents, d).some((ev) => ev.allDay));
        if (!hasAnyAllDay) return null;
        return (
          <div className={`flex border-b ${isDark ? "border-purple-500/20 bg-gray-900/80" : "border-gray-200 bg-gray-50"}`}>
            <div style={{ width: timeLabelWidth, flexShrink: 0 }} className="flex items-center justify-end pr-1">
              <span className={`text-[9px] ${isDark ? "text-gray-500" : "text-gray-400"}`}>all-day</span>
            </div>
            {dates.map((date, i) => {
              const dayAllDay = getEventsForDate(allEvents, date).filter((ev) => ev.allDay);
              return (
                <div key={i} className="flex-1 border-l border-purple-500/10 p-0.5 min-h-[24px] flex flex-col gap-0.5">
                  {dayAllDay.map((ev) => (
                    <div
                      key={ev.id}
                      className={`truncate rounded-sm px-1 py-0.5 text-[10px] leading-tight cursor-pointer hover:brightness-110 ${isDark ? "text-white" : "text-gray-800"}`}
                      style={{ backgroundColor: eventColor(ev) + "80" }}
                      onClick={() => onEventTap(ev)}
                    >
                      {ev.title}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Time grid body */}
      <div className="flex relative" style={{ height: TOTAL_HEIGHT }}>
        <div style={{ width: timeLabelWidth, flexShrink: 0 }} className="relative">
          {Array.from({ length: 24 }, (_, h) => (
            <div key={h} className={`absolute right-1 ${isDark ? "text-gray-500" : "text-gray-400"}`} style={{ top: h * HOUR_HEIGHT - 6, fontSize: isMobile ? (numCols > 3 ? 8 : 9) : 11 }}>
              {isMobile ? formatHourCompact(h) : formatHour(h)}
            </div>
          ))}
        </div>
        {dates.map((date, colIdx) => {
          // Filter out all-day events from the time grid — they're shown in the banner above
          const timedEvents = getEventsForDate(allEvents, date).filter((ev) => !ev.allDay);
          return (
            <DayColumn key={`${date.toISOString()}-${colIdx}`} date={date} events={timedEvents}
              isToday={sameDay(date, today)} isMobile={isMobile} numCols={numCols} isDark={isDark}
              drag={drag} resizeEventId={resizeEventId}
              onEventTap={onEventTap} onDragStart={onDragStart} onDragUpdate={onDragUpdate} onDragEnd={onDragEnd} onDragCancel={onDragCancel}
              onEmptyTap={(minute) => onEmptyTap(date, minute)} />
          );
        })}
      </div>
      {/* Extra scroll space below end-of-day so bottom events aren't cropped */}
      <div style={{ height: 200 }} />
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  MonthView
// ═══════════════════════════════════════════════════════════════════════

interface MonthViewProps {
  year: number; month: number; allEvents: CalendarEvent[]; today: Date; isMobile: boolean;
  onSwipeStart: (e: React.TouchEvent) => void; onSwipeEnd: (e: React.TouchEvent) => void;
  onDayClick: (date: Date) => void; onEventClick: (ev: CalendarEvent) => void;
  isDark: boolean;
}

function MonthView({ year, month, allEvents, today, isMobile, isDark, onSwipeStart, onSwipeEnd, onDayClick, onEventClick }: MonthViewProps) {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startDow = firstDay.getDay();
  const totalDays = lastDay.getDate();
  const weeks = Math.ceil((startDow + totalDays) / 7);

  return (
    <div className="flex-1 min-h-0 overflow-auto flex flex-col" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
      <div className={`grid grid-cols-7 border-b ${isDark ? "border-purple-500/20" : "border-gray-200"} flex-shrink-0`}>
        {DAY_NAMES_SHORT.map((d) => (
          <div key={d} className={`text-center py-1 text-[10px] font-semibold ${isDark ? "text-gray-400" : "text-gray-500"}`}>{isMobile ? d[0] : d}</div>
        ))}
      </div>
      <div className="flex-1 grid" style={{ gridTemplateRows: `repeat(${weeks}, 1fr)` }}>
        {Array.from({ length: weeks }, (_, w) => (
          <div key={w} className={`grid grid-cols-7 border-b ${isDark ? "border-purple-500/10" : "border-gray-100"}`}>
            {Array.from({ length: 7 }, (__, dow) => {
              const dayNum = w * 7 + dow - startDow + 1;
              const isValid = dayNum >= 1 && dayNum <= totalDays;
              const date = isValid ? new Date(year, month, dayNum) : null;
              const isToday = date ? sameDay(date, today) : false;
              const dayEvents = date ? getEventsForDate(allEvents, date) : [];
              const maxShow = isMobile ? 2 : 4;
              return (
                <div key={dow} className={`min-h-0 p-0.5 border-r ${isDark ? "border-purple-500/5" : "border-gray-100"} overflow-hidden ${isValid ? "cursor-pointer" : isDark ? "bg-gray-900/30" : "bg-gray-50/70"}`} onClick={() => date && onDayClick(date)}>
                  {isValid && (<>
                    <div className={`text-xs font-semibold text-center mb-0.5 ${isToday ? "bg-purple-500 text-white rounded-full w-5 h-5 flex items-center justify-center mx-auto text-[10px]" : isDark ? "text-gray-300" : "text-gray-700"}`}>{dayNum}</div>
                    <div className="space-y-px">
                      {dayEvents.slice(0, maxShow).map((ev) => (
                        <div key={ev.id} className={`truncate rounded-sm px-0.5 text-[9px] leading-tight ${isDark ? "text-white" : "text-gray-800"}`} style={{ backgroundColor: eventColor(ev) + "80" }} onClick={(e) => { e.stopPropagation(); onEventClick(ev); }}>{ev.title}</div>
                      ))}
                      {dayEvents.length > maxShow && <div className={`text-[8px] ${isDark ? "text-gray-400" : "text-gray-400"} text-center`}>+{dayEvents.length - maxShow} more</div>}
                    </div>
                  </>)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  DayColumn — events + touch/mouse drag + edge resize
// ═══════════════════════════════════════════════════════════════════════

interface DayColumnProps {
  date: Date; events: CalendarEvent[]; isToday: boolean; isMobile: boolean; numCols: number;
  drag: DragState | null;
  resizeEventId: string | null;
  isDark: boolean;
  onEventTap: (ev: CalendarEvent, pos?: { x: number; y: number }) => void;
  onDragStart: (ds: DragState) => void;
  onDragUpdate: (minute: number) => void;
  onDragEnd: () => void;
  onDragCancel: () => void;
  onEmptyTap: (minute: number) => void;
}

const DayColumn = React.memo(function DayColumn({
  date, events, isToday, isMobile, numCols, drag, resizeEventId, isDark,
  onEventTap, onDragStart, onDragUpdate, onDragEnd, onDragCancel, onEmptyTap,
}: DayColumnProps) {
  const colRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => layoutEvents(events), [events]);

  // Flag to suppress onClick after a drag/resize interaction
  const didInteractRef = useRef(false);

  // Auto-scroll state for edge dragging
  const autoScrollRef = useRef<{
    raf: number | null;
    speed: number; // px per frame, negative = up, positive = down
    lastTouch: { clientX: number; clientY: number } | null;
  }>({ raf: null, speed: 0, lastTouch: null });

  const stopAutoScroll = useCallback(() => {
    const as = autoScrollRef.current;
    if (as.raf) { cancelAnimationFrame(as.raf); as.raf = null; }
    as.speed = 0;
    as.lastTouch = null;
  }, []);

  // Auto-scroll loop: runs every frame while speed != 0
  const runAutoScroll = useCallback(() => {
    const as = autoScrollRef.current;
    const scrollContainer = colRef.current?.closest("[class*='overflow-auto']") as HTMLElement | null;
    if (!scrollContainer || as.speed === 0) { as.raf = null; return; }

    scrollContainer.scrollTop += as.speed;

    // While scrolling, also update the drag position so the event follows
    if (as.lastTouch) {
      const rect = colRef.current!.getBoundingClientRect();
      const y = as.lastTouch.clientY - rect.top;
      const currentMinute = Math.max(0, Math.min(1439, (y / TOTAL_HEIGHT) * 1440));
      const ts = touchState.current;
      if (ts?.active && ts.mode) {
        const deltaMinutes = currentMinute - ts.startMinute;
        if (ts.mode === "move") {
          const duration = ts.origEndMin - ts.origStartMin;
          const newStart = snap(ts.origStartMin + deltaMinutes);
          onDragUpdateRef.current(clamp(newStart, 0, 1440 - duration));
        } else if (ts.mode === "resize-top") {
          const newTop = snap(ts.origStartMin + deltaMinutes);
          onDragUpdateRef.current(clamp(newTop, 0, ts.origEndMin - MIN_DURATION));
        } else if (ts.mode === "resize-bottom") {
          const newBottom = snap(ts.origEndMin + deltaMinutes);
          onDragUpdateRef.current(clamp(newBottom, ts.origStartMin + MIN_DURATION, 1440));
        }
      }
    }

    as.raf = requestAnimationFrame(runAutoScroll);
  }, []);

  // Check if touch is near edge and start/stop auto-scroll
  const updateAutoScroll = useCallback((clientY: number, clientX?: number) => {
    const scrollContainer = colRef.current?.closest("[class*='overflow-auto']") as HTMLElement | null;
    if (!scrollContainer) return;

    const rect = scrollContainer.getBoundingClientRect();
    const EDGE_THRESHOLD = 60; // px from edge where scrolling kicks in
    const MAX_SPEED = 12; // px per frame at the very edge

    const distFromTop = clientY - rect.top;
    const distFromBottom = rect.bottom - clientY;
    const as = autoScrollRef.current;

    let speed = 0;
    if (distFromTop < EDGE_THRESHOLD && distFromTop >= 0) {
      // Near top — scroll up (negative)
      const factor = 1 - (distFromTop / EDGE_THRESHOLD); // 0 at threshold, 1 at edge
      speed = -MAX_SPEED * factor * factor; // quadratic acceleration
    } else if (distFromBottom < EDGE_THRESHOLD && distFromBottom >= 0) {
      // Near bottom — scroll down (positive)
      const factor = 1 - (distFromBottom / EDGE_THRESHOLD);
      speed = MAX_SPEED * factor * factor;
    }

    as.speed = speed;
    as.lastTouch = { clientX: clientX ?? 0, clientY };

    // Start the animation loop if not already running
    if (speed !== 0 && !as.raf) {
      as.raf = requestAnimationFrame(runAutoScroll);
    } else if (speed === 0 && as.raf) {
      cancelAnimationFrame(as.raf);
      as.raf = null;
    }
  }, [runAutoScroll]);

  // Touch state ref for long-press detection + drag
  const touchState = useRef<{
    ev: CalendarEvent;
    mode: DragMode | null; // null until determined
    startX: number;
    startY: number;
    startMinute: number;
    offsetInEvent: number; // how far down in the event the touch started (for move)
    origStartMin: number;
    origEndMin: number;
    timer: ReturnType<typeof setTimeout> | null;
    active: boolean;
    moved: boolean;
  } | null>(null);

  const getMinuteFromY = useCallback((clientY: number): number => {
    if (!colRef.current) return 0;
    const rect = colRef.current.getBoundingClientRect();
    // getBoundingClientRect already accounts for scroll position,
    // so clientY - rect.top gives position within the 1440px column
    const y = clientY - rect.top;
    return Math.max(0, Math.min(1439, (y / TOTAL_HEIGHT) * 1440));
  }, []);

  /** Detect whether touch/click is near the top or bottom edge of an event element.
   *  The resize zone extends OUTSIDE the event bounds only, so touching inside
   *  the event body always triggers a move (no accidental resize). */
  const detectEdge = useCallback((clientY: number, eventEl: HTMLElement): DragMode => {
    const rect = eventEl.getBoundingClientRect();
    const topDist = clientY - rect.top;      // positive = inside, negative = above
    const bottomDist = rect.bottom - clientY; // positive = inside, negative = below
    const isResizeActive = resizeEventId !== null;
    const zone = isResizeActive ? 36 : (isMobile ? EDGE_ZONE + 4 : EDGE_ZONE);
    // Only trigger resize if touch is OUTSIDE the event (above top or below bottom)
    // or right at the very edge (within 4px inside) for precision
    const insideTolerance = 4;
    if (topDist < insideTolerance && topDist > -zone) return "resize-top";
    if (bottomDist < insideTolerance && bottomDist > -zone) return "resize-bottom";
    return "move";
  }, [isMobile, resizeEventId]);

  // ── Touch handlers (mobile) — 100% native listeners ──
  // We use refs for values that the native handlers need so closures always
  // read fresh state without requiring the effect to re-register on every render.
  const eventsRef = useRef(events);
  eventsRef.current = events;
  const resizeEventIdRef = useRef(resizeEventId);
  resizeEventIdRef.current = resizeEventId;
  const onEventTapRef = useRef(onEventTap);
  onEventTapRef.current = onEventTap;
  const onDragStartRef = useRef(onDragStart);
  onDragStartRef.current = onDragStart;
  const onDragUpdateRef = useRef(onDragUpdate);
  onDragUpdateRef.current = onDragUpdate;
  const onDragEndRef = useRef(onDragEnd);
  onDragEndRef.current = onDragEnd;
  const onDragCancelRef = useRef(onDragCancel);
  onDragCancelRef.current = onDragCancel;
  const onEmptyTapRef = useRef(onEmptyTap);
  onEmptyTapRef.current = onEmptyTap;

  useEffect(() => {
    const col = colRef.current;
    if (!col) return;

    // Find the event id from a touch target by walking up the DOM
    const findEventId = (el: HTMLElement | null): string | null => {
      while (el && el !== col) {
        if (el.dataset.eventId) return el.dataset.eventId;
        el = el.parentElement;
      }
      return null;
    };

    const findEventEl = (el: HTMLElement | null): HTMLElement | null => {
      while (el && el !== col) {
        if (el.dataset.eventId) return el;
        el = el.parentElement;
      }
      return null;
    };

    const handleTouchStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      const touch = e.touches[0];

      // ── When in resize/adjust mode, the resizing event ALWAYS takes priority ──
      // Touch may land on a different overlapping event or empty space, but if
      // it's near the resize event's edges we should still start the resize.
      const resId = resizeEventIdRef.current;
      if (resId) {
        // Find the resizing event's DOM element directly (don't rely on touch target)
        const resizeEl = col.querySelector(`[data-event-id="${resId}"]`) as HTMLElement | null;
        const resEv = eventsRef.current.find((ev) => ev.id === resId);
        if (resizeEl && resEv && isDraggable(resEv)) {
          const rect = resizeEl.getBoundingClientRect();
          const topDist = touch.clientY - rect.top;
          const bottomDist = rect.bottom - touch.clientY;
          const horizontalOk = touch.clientX >= rect.left - 10 && touch.clientX <= rect.right + 10;
          const zone = 36; // generous zone for finger-sized touch targets
          const insideTolerance = 4;

          // Check if touch is near the resize handles (or inside the event body)
          const nearTop = topDist < insideTolerance && topDist > -zone && horizontalOk;
          const nearBottom = bottomDist < insideTolerance && bottomDist > -zone && horizontalOk;
          const insideBody = topDist >= insideTolerance && bottomDist >= insideTolerance && horizontalOk;

          if (nearTop || nearBottom || insideBody) {
            // Touch is on/near the resize event — handle it as a resize/move
            let mode: DragMode;
            if (nearTop) mode = "resize-top";
            else if (nearBottom) mode = "resize-bottom";
            else mode = "move"; // body = long-press to move

            const origStartMin = minuteOfDay(new Date(resEv.start));
            const origEndMin = safeEndMinute(new Date(resEv.start), new Date(resEv.end));
            const touchMinute = getMinuteFromY(touch.clientY);

            if (mode === "move") {
              // Body tap — long-press to enter MOVE mode
              touchState.current = {
                ev: resEv, mode: "move",
                startX: touch.clientX, startY: touch.clientY,
                startMinute: touchMinute,
                offsetInEvent: touchMinute - origStartMin,
                origStartMin, origEndMin,
                timer: null, active: false, moved: false,
              };
              touchState.current.timer = setTimeout(() => {
                const ts = touchState.current;
                if (!ts || ts.active) return;
                ts.active = true;
                didInteractRef.current = true;
                e.preventDefault();
                onDragStartRef.current({ event: resEv, mode: "move", minute: origStartMin, origStartMin, origEndMin });
              }, 200);
              return;
            }

            // resize-top or resize-bottom — start immediately
            e.preventDefault();
            touchState.current = {
              ev: resEv, mode, startX: touch.clientX, startY: touch.clientY, startMinute: touchMinute,
              offsetInEvent: touchMinute - origStartMin, origStartMin, origEndMin,
              timer: null, active: true, moved: false,
            };
            didInteractRef.current = true;
            const startVal = mode === "resize-top" ? origStartMin : origEndMin;
            onDragStartRef.current({ event: resEv, mode, minute: startVal, origStartMin, origEndMin });
            return;
          }

          // Touch is NOT near the resize event at all — exit resize mode
          onEmptyTapRef.current(getMinuteFromY(touch.clientY));
          return;
        }
      }

      const eventId = findEventId(target);
      if (!eventId) return; // touch on empty space — let swipe/scroll handle it

      const ev = eventsRef.current.find((ev) => ev.id === eventId);
      if (!ev) return;

      // Not in resize mode — just record for tap detection in touchEnd
      touchState.current = {
        ev, mode: null,
        startX: touch.clientX, startY: touch.clientY,
        startMinute: 0, offsetInEvent: 0, origStartMin: 0, origEndMin: 0,
        timer: null, active: false, moved: false,
      };
    };

    const handleTouchMove = (e: TouchEvent) => {
      const ts = touchState.current;
      if (!ts) return;
      const touch = e.touches[0];
      const dy = touch.clientY - ts.startY;

      if (!ts.active) {
        // Not in active drag — only cancel if VERTICAL movement is too large
        // (horizontal wobble is natural and shouldn't cancel a long-press)
        const absY = Math.abs(dy);
        if (absY > MOVE_THRESHOLD) {
          if (ts.timer) clearTimeout(ts.timer);
          touchState.current = null;
          return;
        }
        return;
      }

      // Active drag — use RELATIVE movement for precision
      e.preventDefault();
      ts.moved = true;

      // Auto-scroll when near viewport edges
      updateAutoScroll(touch.clientY, touch.clientX);

      const currentMinute = getMinuteFromY(touch.clientY);
      const deltaMinutes = currentMinute - ts.startMinute;
      const mode = ts.mode!;

      if (mode === "move") {
        const duration = ts.origEndMin - ts.origStartMin;
        const newStart = snap(ts.origStartMin + deltaMinutes);
        onDragUpdateRef.current(clamp(newStart, 0, 1440 - duration));
      } else if (mode === "resize-top") {
        const newTop = snap(ts.origStartMin + deltaMinutes);
        onDragUpdateRef.current(clamp(newTop, 0, ts.origEndMin - MIN_DURATION));
      } else if (mode === "resize-bottom") {
        const newBottom = snap(ts.origEndMin + deltaMinutes);
        onDragUpdateRef.current(clamp(newBottom, ts.origStartMin + MIN_DURATION, 1440));
      }
    };

    const handleTouchEnd = () => {
      stopAutoScroll();
      const ts = touchState.current;
      if (!ts) return;
      if (ts.timer) clearTimeout(ts.timer);
      if (ts.active && ts.moved) {
        onDragEndRef.current();
      } else if (ts.active) {
        onDragCancelRef.current();
      } else {
        // Simple tap
        onEventTapRef.current(ts.ev, { x: ts.startX, y: ts.startY });
        didInteractRef.current = true;
      }
      touchState.current = null;
    };

    const handleTouchCancel = () => {
      stopAutoScroll();
      const ts = touchState.current;
      if (ts?.timer) clearTimeout(ts.timer);
      if (ts?.active) onDragCancelRef.current();
      touchState.current = null;
    };

    col.addEventListener("touchstart", handleTouchStart, { passive: false });
    col.addEventListener("touchmove", handleTouchMove, { passive: false });
    col.addEventListener("touchend", handleTouchEnd, { passive: true });
    col.addEventListener("touchcancel", handleTouchCancel, { passive: true });
    return () => {
      col.removeEventListener("touchstart", handleTouchStart);
      col.removeEventListener("touchmove", handleTouchMove);
      col.removeEventListener("touchend", handleTouchEnd);
      col.removeEventListener("touchcancel", handleTouchCancel);
      stopAutoScroll();
    };
  }, [getMinuteFromY, updateAutoScroll, stopAutoScroll]); // Stable deps only — callbacks accessed via refs

  // ── Mouse handlers for desktop ──

  const handleMouseDown = useCallback((ev: CalendarEvent, e: React.MouseEvent) => {
    if (isMobile) return;
    e.stopPropagation();

    // For non-draggable events, just show action bubble via click handler
    if (!isDraggable(ev)) {
      didInteractRef.current = true;
      onEventTap(ev, { x: e.clientX, y: e.clientY });
      return;
    }

    // ── In resize/adjust mode: allow immediate drag (like mobile) ──
    if (resizeEventId === ev.id) {
      e.preventDefault();
      const eventEl = e.currentTarget as HTMLElement;
      const mode = detectEdge(e.clientY, eventEl);
      const origStartMin = minuteOfDay(new Date(ev.start));
      const origEndMin = safeEndMinute(new Date(ev.start), new Date(ev.end));
      const clickMinute = getMinuteFromY(e.clientY);
      const offsetInEvent = clickMinute - origStartMin;
      const startX = e.clientX;
      const startY = e.clientY;
      let dragStarted = false;

      const handleMouseMove = (me: MouseEvent) => {
        const dx = Math.abs(me.clientX - startX);
        const dy = Math.abs(me.clientY - startY);

        if (!dragStarted) {
          if (dx < 5 && dy < 5) return; // very small threshold in resize mode
          dragStarted = true;
          didInteractRef.current = true;
          const startVal = mode === "resize-top" ? origStartMin : mode === "resize-bottom" ? origEndMin : origStartMin;
          onDragStart({ event: ev, mode, minute: startVal, origStartMin, origEndMin });
          document.body.style.cursor = mode === "move" ? "grabbing" : "ns-resize";
        }

        const currentMinute = getMinuteFromY(me.clientY);
        if (mode === "move") {
          const duration = origEndMin - origStartMin;
          onDragUpdate(clamp(snap(currentMinute - offsetInEvent), 0, 1440 - duration));
        } else if (mode === "resize-top") {
          onDragUpdate(clamp(snap(currentMinute), 0, origEndMin - MIN_DURATION));
        } else if (mode === "resize-bottom") {
          onDragUpdate(clamp(snap(currentMinute), origStartMin + MIN_DURATION, 1440));
        }
      };

      const handleMouseUp = () => {
        window.removeEventListener("mousemove", handleMouseMove);
        window.removeEventListener("mouseup", handleMouseUp);
        document.body.style.cursor = "";

        if (dragStarted) {
          // Use ref to avoid stale closure — onDragEnd reads `drag` state which
          // has changed since handleMouseDown captured it. The ref always points
          // to the latest onDragEnd from the most recent render.
          setTimeout(() => onDragEndRef.current(), 0);
        }
        // If no movement in resize mode, just stay in resize mode (no-op)
      };

      window.addEventListener("mousemove", handleMouseMove);
      window.addEventListener("mouseup", handleMouseUp);
      return;
    }

    // ── Not in resize mode: click shows action bubble (via onClick handler) ──
    // Don't start drag — let the click event fire naturally to trigger onEventTap
  }, [isMobile, detectEdge, getMinuteFromY, onDragStart, onDragUpdate, onEventTap, resizeEventId]);

  // Click on empty space: single click exits resize mode, double-click creates event
  const lastTap = useRef<number>(0);
  const handleEmptyClick = useCallback((e: React.MouseEvent) => {
    // In resize mode, single click on empty space exits resize mode
    if (resizeEventId) {
      onEmptyTap(getMinuteFromY(e.clientY));
      return;
    }
    // Otherwise, double-click to create a new event
    const now = Date.now();
    if (now - lastTap.current < 350) {
      onEmptyTap(getMinuteFromY(e.clientY));
    }
    lastTap.current = now;
  }, [getMinuteFromY, onEmptyTap, resizeEventId]);

  // Current time indicator
  const now = new Date();
  const nowMinute = now.getHours() * 60 + now.getMinutes();

  return (
    <div ref={colRef} className="flex-1 relative border-l border-purple-500/10" style={{ height: TOTAL_HEIGHT }} onClick={handleEmptyClick}>
      {/* Hour grid lines */}
      {Array.from({ length: 24 }, (_, h) => (
        <div key={h} className="absolute left-0 right-0 border-b border-purple-500/[0.08]" style={{ top: h * HOUR_HEIGHT, height: HOUR_HEIGHT }} />
      ))}

      {/* Current time indicator */}
      {isToday && (
        <div className="absolute left-0 right-0 z-10 flex items-center pointer-events-none" style={{ top: (nowMinute / 1440) * TOTAL_HEIGHT }}>
          <div className="w-2 h-2 rounded-full bg-red-500 -ml-1 shadow-lg shadow-red-500/50" />
          <div className="flex-1 h-0.5 bg-red-500 shadow-sm shadow-red-500/50" />
        </div>
      )}

      {/* Events */}
      {events.map((ev) => {
        const l = layout.get(ev.id) || { col: 0, total: 1 };
        const start = new Date(ev.start);
        const end = new Date(ev.end);
        const evStartMin = minuteOfDay(start);
        const evEndMin = minuteOfDay(end);
        const evDurMin = (end.getTime() - start.getTime()) / 60000;

        // If this event is being dragged/resized, compute visual position from drag state
        const isDragging = drag?.event.id === ev.id;
        let visTop: number, visHeight: number;

        if (isDragging && drag) {
          if (drag.mode === "move") {
            visTop = (drag.minute / 1440) * TOTAL_HEIGHT;
            visHeight = Math.max(15, (evDurMin / 1440) * TOTAL_HEIGHT);
          } else if (drag.mode === "resize-top") {
            const newStart = clamp(drag.minute, 0, drag.origEndMin - MIN_DURATION);
            const newDur = drag.origEndMin - newStart;
            visTop = (newStart / 1440) * TOTAL_HEIGHT;
            visHeight = Math.max(15, (newDur / 1440) * TOTAL_HEIGHT);
          } else {
            // resize-bottom
            const newEnd = clamp(drag.minute, drag.origStartMin + MIN_DURATION, 1440);
            const newDur = newEnd - drag.origStartMin;
            visTop = (drag.origStartMin / 1440) * TOTAL_HEIGHT;
            visHeight = Math.max(15, (newDur / 1440) * TOTAL_HEIGHT);
          }
        } else {
          visTop = (evStartMin / 1440) * TOTAL_HEIGHT;
          visHeight = Math.max(15, (evDurMin / 1440) * TOTAL_HEIGHT);
        }

        const colW = 100 / l.total;
        const left = `${l.col * colW}%`;
        const width = `calc(${colW}% - 2px)`;
        const color = eventColor(ev);
        const draggable = isDraggable(ev);
        const isInResizeMode = resizeEventId === ev.id && draggable;
        // When another event is in resize/adjust mode, demote this event so touches pass through
        const isOtherResizing = resizeEventId !== null && !isInResizeMode && !isDragging;

        return (
          <div
            key={ev.id}
            data-event-id={ev.id}
            className={`absolute rounded-md border-l-[3px] select-none ${
              isDragging ? "z-30 shadow-xl shadow-purple-500/30 opacity-90 scale-x-[1.02]" :
              isInResizeMode ? "z-30 ring-2 ring-purple-400/70 shadow-lg shadow-purple-500/30 transition-shadow duration-150" :
              "z-10 hover:brightness-110 transition-all duration-150"
            } ${ev.completed ? "opacity-50" : ""} ${isInResizeMode ? "cursor-grab" : "cursor-pointer"}`}
            style={{
              top: visTop, height: visHeight,
              // During move drag: expand to full column width for free-form feel
              left: isDragging && drag?.mode === "move" ? 0 : left,
              width: isDragging && drag?.mode === "move" ? "calc(100% - 2px)" : width,
              borderLeftColor: color,
              backgroundColor: isInResizeMode ? color + "40" : color + "25",
              overflow: isInResizeMode ? "visible" : "hidden",
              touchAction: isInResizeMode ? "none" : undefined,
              // Demote overlapping events so they don't steal touches from the resize target
              pointerEvents: isOtherResizing ? "none" : undefined,
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (didInteractRef.current) {
                didInteractRef.current = false;
                return;
              }
              if (!isDragging) onEventTap(ev, { x: e.clientX, y: e.clientY });
            }}
            onMouseDown={(e) => handleMouseDown(ev, e)}
          >
            {/* Top resize handle — prominent in resize/adjust mode */}
            {isInResizeMode && (
              <div
                className={`absolute left-0 right-0 z-20 flex justify-center items-start ${!isMobile ? "cursor-ns-resize" : ""}`}
                style={{ top: -20, height: 36 }}
              >
                <div className="bg-purple-400 shadow-md shadow-purple-400/50 -translate-y-1.5 rounded-full"
                  style={{ width: 40, height: 6 }} />
              </div>
            )}

            {/* Event content */}
            <div className="px-2 py-0.5 h-full flex flex-col justify-start overflow-hidden" style={{ paddingTop: isInResizeMode ? 6 : 2 }}>
              <div className="flex items-center gap-1 min-w-0">
                {ev.completed && <CheckCircle2 className="w-3 h-3 text-green-400 flex-shrink-0" />}
                {ev.source === "productivityquest" && visHeight > 25 && <QuestTypeIcon type={ev.questType} className="h-3 w-3" />}
                <span className={`${visHeight > 25 ? "text-xs" : "text-[10px]"} font-semibold truncate ${ev.completed ? "line-through text-gray-400" : isDark ? "text-white" : "text-gray-800"}`}>{ev.title}</span>
              </div>
              {visHeight > 30 && (
                <span className={`text-[10px] truncate ${isDark ? "text-white/60" : "text-gray-600"}`}>
                  {formatTime(start)}{visHeight > 45 && ` \u2013 ${formatTime(end)}`}
                </span>
              )}
              {visHeight > 55 && ev.campaign && (
                <span className={`text-[9px] truncate mt-0.5 ${isDark ? "text-white/40" : "text-gray-500"}`}>{ev.campaign}</span>
              )}
              {visHeight > 55 && ev.source === "google" && ev.calendarName && (
                <span className={`text-[9px] truncate ${isDark ? "text-white/40" : "text-gray-500"}`}>{ev.calendarName}</span>
              )}
            </div>

            {/* Bottom resize handle — in resize/adjust mode */}
            {isInResizeMode && (
              <div
                className={`absolute left-0 right-0 z-20 flex justify-center items-end ${!isMobile ? "cursor-ns-resize" : ""}`}
                style={{ bottom: -20, height: 36 }}
              >
                <div className="bg-purple-400 shadow-md shadow-purple-400/50 translate-y-1.5 rounded-full"
                  style={{ width: 40, height: 6 }} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
});



// ═══════════════════════════════════════════════════════════════════════
//  EventActionBubble — speech bubble submenu near the tapped event
// ═══════════════════════════════════════════════════════════════════════

function EventActionBubble({ event, tapX, tapY, onView, onAdjust, onDelete, onDismiss }: {
  event: CalendarEvent;
  tapX: number;
  tapY: number;
  onView: () => void;
  onAdjust: () => void;
  onDelete: () => void;
  onDismiss: () => void;
}) {
  const canAdjust = isDraggable(event);
  const canDelete = isDraggable(event);
  const backdropRef = useRef<HTMLDivElement>(null);
  const viewBtnRef = useRef<HTMLButtonElement>(null);
  const adjustBtnRef = useRef<HTMLButtonElement>(null);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);

  // Find actual event element position for bubble alignment
  const [pos, setPos] = useState<{ top: number; left: number; right: number; centerY: number } | null>(null);

  useEffect(() => {
    const el = document.querySelector(`[data-event-id="${event.id}"]`) as HTMLElement | null;
    if (el) {
      const rect = el.getBoundingClientRect();
      setPos({ top: rect.top, left: rect.left, right: rect.right, centerY: rect.top + rect.height / 2 });
    } else {
      setPos({ top: tapY - 20, left: tapX - 50, right: tapX + 50, centerY: tapY });
    }
  }, [event.id, tapX, tapY]);

  // Callbacks in ref so native listeners always see fresh values
  const cbRef = useRef({ onView, onAdjust, onDelete, onDismiss });
  cbRef.current = { onView, onAdjust, onDelete, onDismiss };

  // Native DOM listeners — no React synthetic events
  useEffect(() => {
    if (!pos) return;
    const backdrop = backdropRef.current;
    const viewBtn = viewBtnRef.current;
    const adjustBtn = adjustBtnRef.current;
    const deleteBtn = deleteBtnRef.current;
    if (!backdrop) return;

    let handled = false;

    const doView = (e: Event) => {
      if (handled) return;
      handled = true;
      e.stopPropagation();
      e.preventDefault();
      cbRef.current.onView();
    };

    const doAdjust = (e: Event) => {
      if (handled) return;
      handled = true;
      e.stopPropagation();
      e.preventDefault();
      cbRef.current.onAdjust();
    };

    const doDelete = (e: Event) => {
      if (handled) return;
      handled = true;
      e.stopPropagation();
      e.preventDefault();
      cbRef.current.onDelete();
    };

    const doDismiss = (e: Event) => {
      if (handled) return;
      handled = true;
      e.stopPropagation();
      e.preventDefault();
      cbRef.current.onDismiss();
    };

    // Button listeners: touchstart fires immediately on iOS
    viewBtn?.addEventListener("touchstart", doView, { passive: false });
    viewBtn?.addEventListener("click", doView);
    adjustBtn?.addEventListener("touchstart", doAdjust, { passive: false });
    adjustBtn?.addEventListener("click", doAdjust);
    deleteBtn?.addEventListener("touchstart", doDelete, { passive: false });
    deleteBtn?.addEventListener("click", doDelete);

    // Backdrop dismiss: delayed so the originating tap doesn't dismiss immediately
    let dismissTimer: ReturnType<typeof setTimeout>;
    const enableDismiss = () => {
      backdrop.addEventListener("touchstart", doDismiss, { passive: false });
      backdrop.addEventListener("click", doDismiss);
    };
    dismissTimer = setTimeout(enableDismiss, 200);

    return () => {
      clearTimeout(dismissTimer);
      viewBtn?.removeEventListener("touchstart", doView);
      viewBtn?.removeEventListener("click", doView);
      adjustBtn?.removeEventListener("touchstart", doAdjust);
      adjustBtn?.removeEventListener("click", doAdjust);
      deleteBtn?.removeEventListener("touchstart", doDelete);
      deleteBtn?.removeEventListener("click", doDelete);
      backdrop.removeEventListener("touchstart", doDismiss);
      backdrop.removeEventListener("click", doDismiss);
    };
  }, [pos]);

  // All hooks above — safe to early-return below
  if (!pos) return null;

  const screenW = window.innerWidth;
  const screenH = window.innerHeight;
  const onRightHalf = pos.right > screenW * 0.6;

  const bubbleW = canAdjust ? (canDelete ? 260 : 190) : (canDelete ? 170 : 100);
  const bubbleH = 48;
  const arrowSize = 8;
  const gap = 6;

  let bubbleLeft: number;
  if (onRightHalf) {
    bubbleLeft = pos.left - bubbleW - arrowSize - gap;
  } else {
    bubbleLeft = pos.right + arrowSize + gap;
  }
  bubbleLeft = Math.max(8, Math.min(bubbleLeft, screenW - bubbleW - 8));

  let bubbleTop = pos.centerY - bubbleH / 2;
  bubbleTop = Math.max(8, Math.min(bubbleTop, screenH - bubbleH - 8));

  const arrowTop = Math.max(10, Math.min(pos.centerY - bubbleTop, bubbleH - 10));

  return (
    <>
      {/* Backdrop — SEPARATE div behind the bubble */}
      <div ref={backdropRef} className="fixed inset-0 z-50" />

      {/* Bubble — ABOVE the backdrop */}
      <div
        className="fixed z-[51] animate-in fade-in zoom-in-95 duration-150"
        style={{ top: bubbleTop, left: bubbleLeft, width: bubbleW }}
      >
        <div className="flex items-center gap-1 bg-gray-900/95 border border-purple-500/40 rounded-2xl px-1.5 py-1.5 shadow-2xl shadow-black/50 backdrop-blur-md">
          <button
            ref={viewBtnRef}
            type="button"
            className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl active:bg-purple-500/30 transition-colors cursor-pointer select-none bg-transparent border-0 outline-none"
            style={{ WebkitTapHighlightColor: 'transparent' }}
          >
            <Eye className="w-5 h-5 text-purple-300 pointer-events-none" />
            <span className="text-sm font-medium text-white pointer-events-none select-none">View</span>
          </button>

          {canAdjust && <div className="w-px h-6 bg-purple-500/30" />}

          {canAdjust && (
            <button
              ref={adjustBtnRef}
              type="button"
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl active:bg-purple-500/30 transition-colors cursor-pointer select-none bg-transparent border-0 outline-none"
              style={{ WebkitTapHighlightColor: 'transparent' }}
            >
              <SlidersHorizontal className="w-5 h-5 text-purple-300 pointer-events-none" />
              <span className="text-sm font-medium text-white pointer-events-none select-none">Adjust</span>
            </button>
          )}

          {canDelete && <div className="w-px h-6 bg-purple-500/30" />}

          {canDelete && (
            <button
              ref={deleteBtnRef}
              type="button"
              className="flex items-center gap-1 px-2.5 py-2.5 rounded-xl active:bg-red-500/30 transition-colors cursor-pointer select-none bg-transparent border-0 outline-none"
              style={{ WebkitTapHighlightColor: 'transparent' }}
            >
              <Trash2 className="w-4.5 h-4.5 text-red-400 pointer-events-none" />
            </button>
          )}
        </div>

        {/* Speech bubble arrow */}
        <div
          className="absolute pointer-events-none"
          style={{
            top: arrowTop - arrowSize,
            [onRightHalf ? "right" : "left"]: -arrowSize * 2 + 1,
            width: 0,
            height: 0,
            borderTop: `${arrowSize}px solid transparent`,
            borderBottom: `${arrowSize}px solid transparent`,
            ...(onRightHalf
              ? { borderLeft: `${arrowSize}px solid rgb(168 85 247 / 0.4)` }
              : { borderRight: `${arrowSize}px solid rgb(168 85 247 / 0.4)` }),
          }}
        />
      </div>
    </>
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  EventDetailSheet
// ═══════════════════════════════════════════════════════════════════════

function EventDetailSheet({ event, isMobile, onClose, onDelete, onAdjust }: { event: CalendarEvent; isMobile: boolean; onClose: () => void; onDelete: () => void; onAdjust?: () => void }) {
  const start = new Date(event.start);
  const end = new Date(event.end);
  const color = eventColor(event);
  const canModify = isDraggable(event);
  const sourceLabel = event.source === "google"
    ? `Google Calendar${event.calendarName ? ` \u00b7 ${event.calendarName}` : ""}`
    : event.source === "productivityquest" ? "Quest" : "Calendar Event";

  // ── Swipe-down-to-dismiss (mobile) ──
  const sheetRef = useRef<HTMLDivElement>(null);
  const [dragY, setDragY] = useState(0);
  const [dismissing, setDismissing] = useState(false);
  const swipeState = useRef<{ startY: number; startX: number; tracking: boolean } | null>(null);

  // Slide-up entrance animation
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    requestAnimationFrame(() => setEntered(true));
  }, []);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (!isMobile) return;
    const t = e.touches[0];
    swipeState.current = { startY: t.clientY, startX: t.clientX, tracking: true };
  }, [isMobile]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const s = swipeState.current;
    if (!s || !s.tracking) return;
    const t = e.touches[0];
    const dy = t.clientY - s.startY;
    const dx = Math.abs(t.clientX - s.startX);
    // Only track vertical swipe down, ignore horizontal scroll
    if (dx > 30 && dy < 30) { s.tracking = false; return; }
    if (dy > 0) {
      setDragY(dy);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    const s = swipeState.current;
    swipeState.current = null;
    if (!s) return;
    if (dragY > 100) {
      // Dismiss with slide-down animation
      setDismissing(true);
      setDragY(window.innerHeight);
      setTimeout(onClose, 250);
    } else {
      // Snap back
      setDragY(0);
    }
  }, [dragY, onClose]);

  const sheetTransform = dismissing
    ? `translateY(${window.innerHeight}px)`
    : entered
    ? `translateY(${dragY}px)`
    : "translateY(100%)";

  const backdropOpacity = dismissing ? 0 : entered ? Math.max(0, 1 - dragY / 300) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
      style={{ backgroundColor: `rgba(0,0,0,${0.5 * backdropOpacity})`, transition: dismissing || !entered ? "background-color 0.25s ease" : undefined }}
      onClick={onClose}
    >
      <div
        ref={sheetRef}
        className={`bg-gray-900 border-t sm:border border-purple-500/30 ${isMobile ? "w-full rounded-t-2xl max-h-[70vh]" : "rounded-xl max-w-md w-full"} overflow-auto`}
        style={{
          transform: isMobile ? sheetTransform : undefined,
          transition: (dragY === 0 || dismissing) && entered ? "transform 0.25s cubic-bezier(0.2, 0, 0, 1)" : "none",
        }}
        onClick={(e) => e.stopPropagation()}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {isMobile && <div className="flex justify-center pt-2 pb-1"><div className="w-10 h-1 rounded-full bg-gray-600" /></div>}
        <div className="h-1.5 rounded-t-xl" style={{ backgroundColor: color }} />
        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-lg font-bold text-white leading-tight">{event.title}</h3>
            <button onClick={onClose} className="text-gray-500 hover:text-white p-1 -mt-1"><X className="w-5 h-5" /></button>
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-300">
            <Clock className="w-4 h-4 text-purple-400" />
            {event.allDay ? (
              <span>{start.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} {"\u00b7"} All Day</span>
            ) : (
              <span>{start.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })} {"\u00b7"} {formatTime(start)} {"\u2013"} {formatTime(end)}</span>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="text-[10px] border-purple-500/30 text-purple-300">{sourceLabel}</Badge>
            {event.source === "productivityquest" && (
              <Badge variant="outline" className="gap-1 text-[10px] border-purple-500/30 text-purple-300">
                <QuestTypeIcon type={event.questType} className="h-3 w-3" />
                {questTypeLabel(event.questType)}
              </Badge>
            )}
            {event.importance && event.source === "productivityquest" && <Badge variant="outline" className="text-[10px]" style={{ borderColor: color + "60", color }}>{event.importance}</Badge>}
            {event.completed && <Badge className="text-[10px] bg-green-600/20 text-green-300 border-green-600/30">Completed</Badge>}
          </div>
          {event.description && <p className="text-sm text-gray-400 whitespace-pre-wrap">{event.description}</p>}
          {event.skillTags && event.skillTags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {event.skillTags.map((s) => <Badge key={s} variant="outline" className="text-[10px] text-yellow-300 border-yellow-600/30">{s}</Badge>)}
            </div>
          )}
          {event.goldValue && event.goldValue > 0 && <div className="flex items-center gap-1.5 text-sm text-yellow-400"><Coins className="w-4 h-4" /> {event.goldValue} gold</div>}
          {event.campaign && <div className="text-sm text-purple-300">{"\ud83d\udccb"} {event.campaign}</div>}
          {canModify && (
            <div className="pt-2 border-t border-gray-800 space-y-2">
              {onAdjust && (
                <Button variant="outline" size="sm" onClick={onAdjust} className="w-full border-purple-500/30 text-purple-300 hover:bg-purple-500/20">
                  <SlidersHorizontal className="w-4 h-4 mr-2" />Adjust Duration
                </Button>
              )}
              <Button variant="destructive" size="sm" onClick={onDelete} className="w-full">
                <Trash2 className="w-4 h-4 mr-2" />{event.source === "productivityquest" ? "Remove from Calendar" : "Delete Event"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════
//  NewEventModal
// ═══════════════════════════════════════════════════════════════════════

function NewEventModal({ date, time, title, duration, onDateChange, onTimeChange, onTitleChange, onDurationChange, onCreate, onClose }: {
  date: string; time: string; title: string; duration: string;
  onDateChange: (v: string) => void; onTimeChange: (v: string) => void;
  onTitleChange: (v: string) => void; onDurationChange: (v: string) => void;
  onCreate: () => void; onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-gray-900 border border-purple-500/30 rounded-xl p-5 w-full max-w-sm space-y-4" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-bold text-white">New Event</h3>
        <input className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500"
          placeholder="Event title" value={title} onChange={(e) => onTitleChange(e.target.value)} autoFocus onKeyDown={(e) => e.key === "Enter" && onCreate()} />
        <div className="flex gap-2">
          <input type="date" className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500" value={date} onChange={(e) => onDateChange(e.target.value)} />
          <input type="time" className="flex-1 bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500" value={time} onChange={(e) => onTimeChange(e.target.value)} />
        </div>
        <select className="w-full bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-purple-500" value={duration} onChange={(e) => onDurationChange(e.target.value)}>
          <option value="15">15 min</option><option value="30">30 min</option><option value="60">1 hour</option>
          <option value="90">1.5 hours</option><option value="120">2 hours</option><option value="180">3 hours</option>
        </select>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={onClose} className="flex-1 text-gray-400">Cancel</Button>
          <Button onClick={onCreate} className="flex-1 bg-purple-600 hover:bg-purple-500" disabled={!title.trim()}>Create</Button>
        </div>
      </div>
    </div>
  );
}
