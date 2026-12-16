import { Link, useLocation } from "wouter";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft, ChevronRight, ChevronUp, Coins, LogOut, Monitor, Moon, RotateCcw, Settings, Sun, User,
} from "lucide-react";
import { useTheme } from "@/contexts/theme-context";
import { useNickname } from "@/hooks/use-nickname";
import { useNavOrder } from "@/hooks/use-nav-order";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { isCustomNavOrder, movedNavOrder, orderNav } from "@/lib/nav-order";
import { clearSyncedLocalData, flushNow, hydrateUserData, resetUserDataSync } from "@/lib/synced-storage";
import { useToast } from "@/hooks/use-toast";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ReorderableNavRow } from "@/components/reorderable-nav-row";
import {
  PRIMARY_NAV, SECONDARY_NAV, breadcrumbFor, isJournalPath, type NavLink,
} from "@/components/nav-config";

const SIDEBAR_MIN_W = 220;
const SIDEBAR_MAX_W = 420;
const SIDEBAR_DEFAULT_W = 300;
const SIDEBAR_COLLAPSED_W = 68;
// Dragging the handle past this point (while still wider than the collapsed
// rail) snaps to collapsed on release, mirroring VS Code / most app rails.
const SIDEBAR_COLLAPSE_THRESHOLD = 150;

function RailLink({
  label, path, icon: Icon, active, indent = false, collapsed = false,
}: { label: string; path: string; icon: any; active: boolean; indent?: boolean; collapsed?: boolean }) {
  return (
    <Link href={path}>
      <a
        aria-current={active ? "page" : undefined}
        title={collapsed ? label : undefined}
        className={`dash-focus dash-rail-text relative flex items-center gap-3 rounded-lg py-3 transition-colors ${
          collapsed ? "justify-center px-0" : indent ? "pl-9 pr-3 text-[0.85em]" : "pl-3.5 pr-9"
        } ${
          active
            ? "bg-[var(--dash-violet-soft)] font-semibold text-[var(--dash-ink)] shadow-[inset_3px_0_0_var(--dash-violet)]"
            : "text-[var(--dash-muted)] hover:bg-[var(--dash-surface-2)] hover:text-[var(--dash-ink)]"
        }`}
      >
        {!indent && <Icon aria-hidden className={`dash-rail-icon shrink-0 ${active ? "text-[var(--dash-violet)]" : ""}`} />}
        {!collapsed && <span className="truncate">{label}</span>}
      </a>
    </Link>
  );
}

function RailSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="dash-mono px-3 pb-1.5 pt-4 text-[var(--dash-muted-2)]">{children}</div>
  );
}

/** Fixed left rail, resizable by dragging its right edge. Follows the app
 *  theme (white surface in light mode, navy-ish surface in dark mode), same
 *  as the rest of the shell. Collapses to a slim icon rail either by
 *  dragging past the threshold or clicking the edge toggle button. */
export function AppSidebar() {
  const [location, setLocation] = useLocation();
  const { preference, cycleTheme, isDark } = useTheme();
  const { toast } = useToast();

  const [expandedWidth, setExpandedWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("pq-sidebar-width"));
    return saved >= SIDEBAR_MIN_W && saved <= SIDEBAR_MAX_W ? saved : SIDEBAR_DEFAULT_W;
  });
  const [collapsed, setCollapsed] = useState<boolean>(() => localStorage.getItem("pq-sidebar-collapsed") === "1");
  const [dragging, setDragging] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const dragState = useRef<{ startX: number; startWidth: number } | null>(null);

  // Apply the live width to the shared CSS var that every fixed-offset
  // consumer (`.pq-shell`, the top bar, floating action bars) reads from.
  // useLayoutEffect (not useEffect) so the correct width is set before paint.
  useLayoutEffect(() => {
    if (dragging) return; // during drag we set this imperatively for smoothness
    document.documentElement.style.setProperty("--dash-sidebar-w", `${collapsed ? SIDEBAR_COLLAPSED_W : expandedWidth}px`);
  }, [collapsed, expandedWidth, dragging]);

  useEffect(() => { localStorage.setItem("pq-sidebar-width", String(expandedWidth)); }, [expandedWidth]);
  useEffect(() => { localStorage.setItem("pq-sidebar-collapsed", collapsed ? "1" : "0"); }, [collapsed]);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const state = dragState.current;
      if (!state) return;
      const next = Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_COLLAPSED_W, state.startWidth + (e.clientX - state.startX)));
      document.documentElement.style.setProperty("--dash-sidebar-w", `${next}px`);
    };
    const onUp = (e: PointerEvent) => {
      const state = dragState.current;
      setDragging(false);
      dragState.current = null;
      if (!state) return;
      const released = Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_COLLAPSED_W, state.startWidth + (e.clientX - state.startX)));
      if (released <= SIDEBAR_COLLAPSE_THRESHOLD) {
        setCollapsed(true);
      } else {
        setCollapsed(false);
        setExpandedWidth(Math.max(SIDEBAR_MIN_W, released));
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragging]);

  const handleDragStart = (e: React.PointerEvent) => {
    e.preventDefault();
    dragState.current = { startX: e.clientX, startWidth: collapsed ? SIDEBAR_COLLAPSED_W : expandedWidth };
    setDragging(true);
  };

  const toggleCollapsed = () => setCollapsed((c) => !c);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    let localDataCleared = false;
    try {
      const saved = await flushNow();
      if (!saved) throw new Error("Pending changes could not be saved");
      clearSyncedLocalData();
      localDataCleared = true;
      await apiRequest("POST", "/api/auth/logout");
      resetUserDataSync();
      queryClient.clear();
      window.location.assign("/login");
    } catch {
      if (localDataCleared) await hydrateUserData();
      setSigningOut(false);
      toast({
        title: "Could not sign out",
        description: "Please try again.",
        variant: "destructive",
      });
    }
  };

  const { nickname, initials } = useNickname();
  const { data: progress } = useQuery<{ goldTotal?: number; tasksCompleted?: number }>({
    queryKey: ["/api/progress"],
  });

  const ThemeIcon = preference === "light" ? Sun : preference === "dark" ? Moon : Monitor;
  const themeLabel = preference === "light" ? "Light" : preference === "dark" ? "Dark" : "Auto";

  // The buttons in the order this account arranged them, within the main list and within "More".
  const { order: navOrder, save: saveNavOrder, reset: resetNavOrder } = useNavOrder();
  const navGroups = [PRIMARY_NAV, SECONDARY_NAV];
  const customNavOrder = isCustomNavOrder(navOrder, navGroups);
  const [navDrag, setNavDrag] = useState<{ group: number; from: number; over: number | null } | null>(null);
  const moveNav = (group: number, from: number, to: number) => {
    if (from !== to) saveNavOrder(movedNavOrder(navOrder, navGroups, group, from, to));
  };
  const isActive = (link: NavLink) =>
    link.label === "Journal"
      ? isJournalPath(location)
      : link.label === "Fitness"
      ? location.startsWith("/fitness") && location !== "/fitness/calories"
      : link.path === "/settings"
      ? location.startsWith("/settings")
      : location === link.path || (link.path === "/tasks" && location === "/campaigns");
  const navRows = (group: number, links: NavLink[]) => orderNav(links, navOrder).map((link, index) => (
    <ReorderableNavRow
      key={link.path}
      label={link.label}
      collapsed={collapsed}
      dragging={navDrag?.group === group && navDrag.from === index}
      dropTarget={navDrag?.group === group && navDrag.over === index && navDrag.from !== index}
      onDragStart={() => setNavDrag({ group, from: index, over: null })}
      onDragEnd={() => setNavDrag(null)}
      onDragOver={(e) => {
        if (navDrag?.group !== group) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (navDrag.over !== index) setNavDrag({ ...navDrag, over: index });
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (navDrag?.group === group) moveNav(group, navDrag.from, index);
        setNavDrag(null);
      }}
      onMove={(delta) => moveNav(group, index, index + delta)}
    >
      <RailLink {...link} active={isActive(link)} collapsed={collapsed} />
    </ReorderableNavRow>
  ));

  return (
    <aside
      aria-label="Primary"
      className={`group fixed inset-y-0 left-0 z-50 hidden w-[var(--dash-sidebar-w)] flex-col border-r border-[var(--dash-line)] bg-[var(--dash-surface)] md:flex ${dragging ? "" : "transition-[width] duration-150"}`}
    >
      <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto py-6 ${collapsed ? "px-2" : "px-4"}`}>
      <div className={`mb-5 flex min-w-0 items-center gap-3 ${collapsed ? "justify-center px-0" : "px-2"}`}>
        <Link href="/dashboard">
          <a className="dash-focus dash-rail-brand-icon grid shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#d8c4ff] to-[#7c5dff] font-black text-[#0d1325]">
            {initials}
          </a>
        </Link>
        {!collapsed && (
          <span className="dash-rail-brand-text min-w-0 flex-1 truncate font-bold tracking-tight text-[var(--dash-ink)]">
            {nickname}
          </span>
        )}
      </div>

      {/* Gold + theme — the only status controls that used to live in the top bar */}
      <div className={`mb-5 flex items-center gap-2 ${collapsed ? "flex-col px-0" : "px-1"}`}>
        <div
          title={collapsed ? `${(progress?.goldTotal ?? 0).toLocaleString()} gold` : undefined}
          className={`flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 ${collapsed ? "justify-center px-2 py-2" : "flex-1 px-3.5 py-2"}`}
        >
          <Coins aria-hidden className="h-4 w-4 shrink-0 text-amber-400" />
          {!collapsed && <span className="text-[15px] font-bold text-amber-300">{(progress?.goldTotal ?? 0).toLocaleString()}</span>}
        </div>
        <button
          onClick={cycleTheme}
          aria-label={`Theme: ${themeLabel}. Click to change.`}
          title={`Theme: ${themeLabel} — click to change`}
          className="dash-focus grid h-9 w-9 shrink-0 place-items-center rounded-full border border-[var(--dash-line-strong)] bg-[var(--dash-surface-2)] text-[var(--dash-muted)] transition-colors hover:text-[var(--dash-ink)]"
        >
          <ThemeIcon aria-hidden className={`h-[18px] w-[18px] ${isDark ? "text-amber-300" : ""}`} />
        </button>
      </div>

      <nav className="flex flex-col gap-1">
        {navRows(0, PRIMARY_NAV)}

        {!collapsed && <RailSectionLabel>More</RailSectionLabel>}
        {navRows(1, SECONDARY_NAV)}
      </nav>

      {/* Profile summary — pinned to the bottom of the rail */}
      <div className="mt-auto border-t border-[var(--dash-line)] pt-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title={collapsed ? `${nickname} — open account menu` : undefined}
              aria-label={collapsed ? `Open account menu for ${nickname}` : undefined}
              className={`dash-focus flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-[var(--dash-surface-2)] data-[state=open]:bg-[var(--dash-surface-2)] ${collapsed ? "justify-center" : ""}`}
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#f7bd61] to-[#ed688d] text-[#0a1020]">
                <User aria-hidden className="h-[18px] w-[18px]" />
              </span>
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[var(--dash-ink)]">{nickname}</span>
                    <span className="block truncate text-[12px] text-[var(--dash-muted)]">
                      {(progress?.goldTotal ?? 0).toLocaleString()} gold · {(progress?.tasksCompleted ?? 0).toLocaleString()} quests done
                    </span>
                  </span>
                  <ChevronUp aria-hidden className="h-4 w-4 shrink-0 text-[var(--dash-muted)]" />
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            sideOffset={8}
            className="w-56 border-[var(--dash-line-strong)] bg-[var(--dash-surface)] text-[var(--dash-ink)] shadow-xl"
          >
            <DropdownMenuItem
              onSelect={() => setLocation("/settings")}
              className="cursor-pointer focus:bg-[var(--dash-surface-2)]"
            >
              <Settings aria-hidden />
              Settings
            </DropdownMenuItem>
            {customNavOrder && (
              <DropdownMenuItem
                onSelect={() => resetNavOrder()}
                className="cursor-pointer focus:bg-[var(--dash-surface-2)]"
              >
                <RotateCcw aria-hidden />
                Reset menu order
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator className="bg-[var(--dash-line)]" />
            <DropdownMenuItem
              disabled={signingOut}
              onSelect={(event) => {
                event.preventDefault();
                void handleSignOut();
              }}
              className="cursor-pointer text-red-500 focus:bg-red-500/10 focus:text-red-500"
            >
              <LogOut aria-hidden />
              {signingOut ? "Signing out…" : "Sign out"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      </div>

      {/* Drag-to-resize handle */}
      <div
        onPointerDown={handleDragStart}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize sidebar"
        className="absolute inset-y-0 right-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-[var(--dash-violet)]/50"
      />

      {/* Collapse / expand toggle — a subtle arrow at the rail's edge */}
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        className="dash-focus absolute -right-3 top-[70px] z-20 grid h-6 w-6 place-items-center rounded-full border border-[var(--dash-line-strong)] bg-[var(--dash-surface-2)] text-[var(--dash-muted)] opacity-0 shadow transition-opacity hover:text-[var(--dash-ink)] group-hover:opacity-100"
      >
        {collapsed ? <ChevronRight aria-hidden className="h-3.5 w-3.5" /> : <ChevronLeft aria-hidden className="h-3.5 w-3.5" />}
      </button>
    </aside>
  );
}

/** Fixed 64px utility bar sitting to the right of the rail. Gold, theme, and
 *  profile now live in the sidebar — this stays a plain breadcrumb strip. */
export function AppTopBar() {
  const [location] = useLocation();

  return (
    <header className="fixed inset-x-0 top-0 z-40 hidden h-16 border-b border-[var(--dash-line)] bg-[var(--dash-surface)] md:block md:left-[var(--dash-sidebar-w)]">
      <div className="flex h-full items-center px-8">
        <p className="dash-mono truncate text-[var(--dash-muted)]">
          {breadcrumbFor(location)} <span className="opacity-40">/</span> Today
        </p>
      </div>
    </header>
  );
}
