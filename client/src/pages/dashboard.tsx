import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RankingLoader } from "@/components/ranking-loader";
import { FitRows } from "@/components/fit-rows";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { CompactSchedule } from "@/components/dash-schedule-compact";
import { QuestTypeIcon } from "@/components/quest-type-chooser";
import { isNotStartedYet } from "@shared/quest-schedule";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Coins, Trophy, CheckCircle, TrendingUp, User, Settings, LogOut, Calendar, Sparkles, ShoppingCart, Trash2, Clock, ArrowRight, Maximize2, Wrench, Palette, Brain, Briefcase, Sword, Book, Activity, Network, Users as UsersIcon, Crown, Target, ChevronDown, ChevronUp, Plus, DollarSign, GripVertical } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { DashboardOverviewWidget } from "@/components/command-center/dashboard-overview-widget";
import { useIsMobile } from "@/hooks/use-mobile";
import { moveWidget, resolveWidgetOrder } from "@/lib/dash-widget-order";
import { parseDashSizes, readDashSizes, sameDashSizes } from "@/lib/dash-sizes";
import { eventColor, eventsOnDay, eventTimeRange, overlapColumns } from "@/lib/calendar-day";
import { useDayCalendarEvents } from "@/hooks/use-day-calendar-events";
import { queryClient } from "@/lib/queryClient";
import { DEFAULT_DASH_SIZES, type DashSizes } from "@shared/dash-layout";
import type { ImperativePanelGroupHandle } from "react-resizable-panels";
import { useState, useRef, useEffect, useCallback } from "react";
import { allExpanded, readPanelOpen, toggleAll, writePanelOpen } from "@/lib/questline-panel";
import { useTopFocus } from "@/components/smart-focus/use-top-focus";
import { visibleFocusReason } from "@/components/smart-focus/focus-reason";
import { TodaysReminders } from "@/components/todays-reminders";
import { QuoteOfTheDay } from "@/components/quote-of-the-day";
import React from "react";
import type { UserProgress, UserSkill, FinancialItem } from "@/../../shared/schema";
import { getSkillIcon } from "@/lib/skillIcons";
import { rothIraTrueAfterPenalty } from "@/lib/roth-ira-tax";
import { brokerageAfterTax } from "@/lib/brokerage-tax";
import { coinbaseBtcTax, ledgerBtcTax } from "@/lib/btc-tax";
import { Cell, Pie, PieChart as RechartsPieChart, ResponsiveContainer, Legend, Tooltip } from "recharts";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { useTheme } from "@/contexts/theme-context";
import { classifyItem } from "@/pages/finances";
import { DashCard, DashCardHead, StatCard } from "@/components/dash-ui";
import { useNickname } from "@/hooks/use-nickname";
import { useCurrentFinancialItems } from "@/hooks/use-financial-items";
import { cashflowIncomeOf } from "@shared/finance-schedule";
import { useTodayMomentum } from "@/hooks/use-today-momentum";
import "./dashboard-constellation.css";

// The Top priority tasks widget lists up to TOP_TASKS_MAX, as many as its height fits and never fewer than TOP_TASKS_MIN.
const TOP_TASKS_MAX = 12;
const TOP_TASKS_MIN = 3;
// Today's schedule is drawn at this scale; a short event is still drawn tall enough to read.
const SCHEDULE_PX_PER_MIN = 1;
const SCHEDULE_MIN_EVENT_PX = 20;

// Default skill icon mapping for backward compatibility
const skillIcons: Record<string, any> = {
  Craftsman: Wrench,
  Artist: Palette,
  Mindset: Brain,
  Merchant: Briefcase,
  Physical: Sword,
  Scholar: Book,
  Health: Activity,
  Connector: Network,
  Charisma: UsersIcon,
};

// ── Shared dashboard surfaces ─────────────────────────────────────────────
// DashCard/DashCardHead/StatCard now live in @/components/dash-ui so the Shop
// page (and future migrated pages) can reuse the same Life OS surfaces.


// Mini Today Calendar Widget Component
// Reads the same cached month lists and the same day rules as the Calendar page, so the two always show the same events.
function TodayCalendarWidget() {
  const isMobile = useIsMobile();
  // Ticks each minute so the now line moves and the widget turns over to the new day at midnight.
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setTick(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const today = new Date(tick);
  const { events: safeCalendarEvents } = useDayCalendarEvents(today);
  const { allDay, timed } = eventsOnDay(safeCalendarEvents, today);

  // Time slots for today (full 24 hours to match main calendar)
  const timeSlots = Array.from({ length: 24 }, (_, i) => {
    const hour = i;
    const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    const ampm = hour < 12 ? 'AM' : 'PM';
    return {
      hour,
      label: `${displayHour}:00 ${ampm}`
    };
  });

  // One pixel per minute; events overlapping in time sit side by side, as on the Calendar page.
  const minuteOf = (iso: string) => { const d = new Date(iso); return d.getHours() * 60 + d.getMinutes(); };
  const columns = overlapColumns(timed, SCHEDULE_MIN_EVENT_PX / SCHEDULE_PX_PER_MIN);

  const now = today;
  const currentHour = now.getHours();
  const currentMinute = now.getMinutes();
  
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  
  // Auto-scroll to the current hour on mount
  useEffect(() => {
    if (scrollContainerRef.current && currentHour >= 6 && currentHour <= 23) {
      setTimeout(() => {
        if (!scrollContainerRef.current || !gridRef.current) return;
        scrollContainerRef.current.scrollTo({ top: gridRef.current.offsetTop + currentHour * 60 * SCHEDULE_PX_PER_MIN, behavior: 'smooth' });
      }, 100);
    }
  }, [currentHour]);
  
  // On a phone only a short window is shown (30 minutes back to 3 hours ahead), so the widget stays a few lines tall.
  if (isMobile) return <CompactSchedule events={safeCalendarEvents} />;

  return (
    <DashCard className="flex h-full flex-col overflow-hidden">
      <DashCardHead
        title="Today's schedule"
        subtitle={today.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
        href="/calendar"
        linkLabel="Full calendar"
      />
      <div className="min-h-0 flex-1 overflow-hidden p-3">
        <div ref={scrollContainerRef} className="relative h-full overflow-auto">
          {allDay.length === 0 && timed.length === 0 && (
            <p className="px-1 py-6 text-center text-xs text-[var(--dash-muted)]">No events scheduled today.</p>
          )}
          {allDay.length > 0 && (
            <div className="mb-2 grid grid-cols-[52px_1fr] gap-2 sm:grid-cols-[60px_1fr]" data-testid="dash-all-day">
              <div className="dash-mono pr-2 pt-1 text-right text-[var(--dash-muted-2)]">All day</div>
              <div className="flex flex-wrap gap-1">
                {allDay.map((event) => (
                  <span key={event.id} className={`max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-medium text-white ${event.completed ? "line-through opacity-60" : ""}`} style={{ backgroundColor: eventColor(event) }}>{event.title}</span>
                ))}
              </div>
            </div>
          )}
          <div ref={gridRef} className="grid grid-cols-[52px_1fr] gap-2 sm:grid-cols-[60px_1fr]" data-testid="dash-schedule-grid">
            <div className="relative" style={{ height: 24 * 60 * SCHEDULE_PX_PER_MIN }} aria-hidden="true">
              {timeSlots.map(({ hour, label }) => (
                <div key={hour} className="dash-mono absolute right-0 pr-2 text-right text-[var(--dash-muted-2)]" style={{ top: hour * 60 * SCHEDULE_PX_PER_MIN + 2 }}>{label}</div>
              ))}
            </div>
            <div className="relative overflow-hidden rounded bg-[var(--dash-surface-2)]" style={{ height: 24 * 60 * SCHEDULE_PX_PER_MIN }}>
              {timeSlots.map(({ hour }) => (
                <div key={hour} id={`hour-${hour}`} className="absolute left-0 right-0 border-t border-[var(--dash-line)]" style={{ top: hour * 60 * SCHEDULE_PX_PER_MIN }} />
              ))}
              {timed.map((event) => {
                const color = eventColor(event);
                const start = minuteOf(event.start);
                const minutes = Math.max(0, (new Date(event.end).getTime() - new Date(event.start).getTime()) / 60_000);
                const height = Math.max(SCHEDULE_MIN_EVENT_PX, Math.min(minutes, 24 * 60 - start) * SCHEDULE_PX_PER_MIN - 2);
                const { col, cols } = columns.get(event.id) ?? { col: 0, cols: 1 };
                const time = `${eventTimeRange(event)}${event.calendarName ? ` · ${event.calendarName}` : ""}`;
                return (
                  <div
                    key={event.id}
                    data-testid="dash-schedule-event"
                    title={`${event.title}\n${time}`}
                    className={`absolute overflow-hidden rounded border px-1.5 ${height < 34 ? "py-0.5" : "py-1"} text-xs ${event.completed ? "opacity-60" : ""}`}
                    style={{ top: start * SCHEDULE_PX_PER_MIN + 1, height, left: `calc(${(col / cols) * 100}% + 3px)`, width: `calc(${100 / cols}% - 6px)`, backgroundColor: color, borderColor: color, color: '#ffffff' }}
                  >
                    {height < 34 ? (
                      // Too short for two lines: the title, then the time on the same line.
                      <div className={`truncate text-[11px] font-medium leading-tight ${event.completed ? "line-through" : ""}`}>{event.title}<span className="ml-1.5 text-[9px] font-normal opacity-80">{eventTimeRange(event)}</span></div>
                    ) : <>
                      <div className={`text-[11px] font-medium leading-tight ${cols > 1 ? "truncate" : "break-words"} ${event.completed ? "line-through" : ""}`}>{event.title}</div>
                      <div className="truncate text-[9px] leading-tight opacity-80">{time}</div>
                    </>}
                  </div>
                );
              })}
              <div className="pointer-events-none absolute left-0 right-0 z-20 flex items-center" style={{ top: (currentHour * 60 + currentMinute) * SCHEDULE_PX_PER_MIN }} data-testid="dash-schedule-now">
                <div className="-ml-1 h-1.5 w-1.5 rounded-full bg-[var(--dash-coral)]"></div>
                <div className="h-0.5 flex-1 bg-[var(--dash-coral)]"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashCard>
  );
}

// Finance Widget Component
function FinanceWidget() {
  const contentRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(400);

  useEffect(() => {
    if (!contentRef.current) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) setContentHeight(entry.contentRect.height);
    });
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, []);

  const financialItems = useCurrentFinancialItems();

  const totalIncome = financialItems.filter(i => classifyItem(i.category, i.tags) === "income").reduce((s, i) => s + i.monthlyCost, 0);
  const totalRetirement = financialItems.filter(i => classifyItem(i.category, i.tags) === "retirement").reduce((s, i) => s + i.monthlyCost, 0);
  const totalExpenses = financialItems.filter(i => classifyItem(i.category, i.tags) === "expense").reduce((s, i) => s + i.monthlyCost, 0);
  const netCashFlow = totalIncome - totalExpenses;
  const savingsRate = totalIncome > 0 ? (netCashFlow / totalIncome) * 100 : 0;

  const pieData = [
    { name: "Income", value: totalIncome, color: "var(--dash-mint)" },
    { name: "Investments", value: totalRetirement, color: "var(--dash-amber)" },
    { name: "Expenses", value: totalExpenses, color: "var(--dash-coral)" },
  ].filter(d => d.value > 0);

  const fmt = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

  return (
    <DashCard className="flex h-full flex-col overflow-hidden">
      <DashCardHead
        title="Financial overview"
        subtitle="Monthly income & expenses"
        href="/finances"
        linkLabel="View details"
      />
      <div className="min-h-0 flex-1 overflow-hidden p-3" ref={contentRef}>
        {pieData.length === 0 ? (
          <div className="py-12 text-center text-[var(--dash-muted)]">
            <DollarSign aria-hidden className="mx-auto mb-3 h-10 w-10 opacity-40" />
            <p className="text-sm">No finance records yet.</p>
            <Link href="/finances">
              <a className="dash-focus mt-1 inline-block text-xs font-semibold text-[var(--dash-blue)] hover:underline">
                Add your first item
              </a>
            </Link>
          </div>
        ) : (
          <div className="flex h-full flex-col">
            <p className="sr-only">
              Income {fmt(totalIncome)} per month, investments {fmt(totalRetirement)} per month,
              expenses {fmt(totalExpenses)} per month. Net cash flow {fmt(netCashFlow)} per month,
              a {savingsRate.toFixed(1)} percent savings rate.
            </p>
            <div className="relative min-h-0 flex-1">
              <ResponsiveContainer width="100%" height="100%">
                <RechartsPieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius="45%"
                    outerRadius="70%"
                    labelLine={false}
                    label={false}
                    stroke="var(--dash-surface)"
                    strokeWidth={2}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value: number) => fmt(value)}
                    contentStyle={{
                      backgroundColor: "var(--dash-surface)",
                      border: "1px solid var(--dash-line)",
                      borderRadius: "10px",
                      color: "var(--dash-ink)",
                    }}
                    labelStyle={{ color: "var(--dash-ink)", fontWeight: "bold" }}
                  />
                  {contentHeight > 280 && (
                    <Legend wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }} iconType="circle"
                      formatter={(value) => <span style={{ color: "var(--dash-muted)" }}>{value}</span>}
                    />
                  )}
                </RechartsPieChart>
              </ResponsiveContainer>
            </div>
            {contentHeight > 200 && (
              <div className={`${contentHeight > 280 ? "mt-3 space-y-2" : "mt-1 space-y-1"} flex-shrink-0`}>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="dash-mono text-[var(--dash-muted)]">Income</p>
                    <p className={`font-bold text-[var(--dash-mint)] ${contentHeight > 280 ? "text-base" : "text-xs"}`}>{fmt(totalIncome)}</p>
                  </div>
                  <div>
                    <p className="dash-mono text-[var(--dash-muted)]">Investments</p>
                    <p className={`font-bold text-[var(--dash-amber)] ${contentHeight > 280 ? "text-base" : "text-xs"}`}>{fmt(totalRetirement)}</p>
                  </div>
                  <div>
                    <p className="dash-mono text-[var(--dash-muted)]">Expenses</p>
                    <p className={`font-bold text-[var(--dash-coral)] ${contentHeight > 280 ? "text-base" : "text-xs"}`}>{fmt(totalExpenses)}</p>
                  </div>
                </div>
                <div className={`flex items-center justify-between rounded-lg border border-[var(--dash-line)] bg-[var(--dash-surface-2)] ${contentHeight > 280 ? "p-2.5" : "p-1.5"}`}>
                  <span className="text-sm font-medium text-[var(--dash-muted)]">Net cash flow</span>
                  <span className={`font-bold ${contentHeight > 280 ? "text-base" : "text-sm"}`} style={{ color: netCashFlow >= 0 ? "var(--dash-mint)" : "var(--dash-coral)" }}>
                    {fmt(netCashFlow)}/mo
                  </span>
                </div>
                <div className={`flex items-center justify-between rounded-lg border border-[var(--dash-line)] bg-[var(--dash-surface-2)] ${contentHeight > 280 ? "p-2.5" : "p-1.5"}`}>
                  <span className="text-sm font-medium text-[var(--dash-muted)]">Savings rate</span>
                  <span className={`font-bold text-[var(--dash-amber)] ${contentHeight > 280 ? "text-base" : "text-sm"}`}>{savingsRate.toFixed(1)}%</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </DashCard>
  );
}

// Financial Independence — % progress toward the FIRE goal, fixed to
// Thailand/comfortable/4% standard-SWR (matches the Finances FIRE tab defaults).
// Self-contained: fetches its own financial items, live market prices, and "nw-*"
// localStorage net-worth settings, so it doesn't depend on the Finances page being mounted.
function useFireGoal() {
  const readNum = (key: string, fallback: number) => {
    try { return parseFloat(localStorage.getItem(key) || String(fallback)); } catch { return fallback; }
  };
  const readCachedPrice = (key: string) => {
    try { return parseFloat(localStorage.getItem(key) ?? "0") || 0; } catch { return 0; }
  };

  const financialItems = useCurrentFinancialItems();
  const { data: btcData } = useQuery<{ price: number }>({ queryKey: ["/api/market/bitcoin"], staleTime: 60_000, retry: 2 });
  const { data: vtsaxData } = useQuery<{ price: number }>({ queryKey: ["/api/market/vtsax"], staleTime: 60_000, retry: 2 });
  const { data: vooData } = useQuery<{ price: number }>({ queryKey: ["/api/market/voo"], staleTime: 60_000, retry: 2 });
  const { data: vxusData } = useQuery<{ price: number }>({ queryKey: ["/api/market/vxus"], staleTime: 60_000, retry: 2 });
  const { data: ibitData } = useQuery<{ price: number }>({ queryKey: ["/api/market/ibit"], staleTime: 60_000, retry: 2 });
  const { data: viiixData } = useQuery<{ price: number }>({ queryKey: ["/api/market/sso"], staleTime: 60_000, retry: 2 });
  const homeAddress = (() => {
    try { return localStorage.getItem("nw-home-address") || "2605 Plumbago Court, Rocklin, CA 95677"; } catch { return "2605 Plumbago Court, Rocklin, CA 95677"; }
  })();
  const { data: propertyData } = useQuery<{ price: number }>({
    queryKey: ["/api/market/property", homeAddress],
    queryFn: async () => {
      const res = await fetch(`/api/market/property?address=${encodeURIComponent(homeAddress)}`);
      if (!res.ok) throw new Error("Property fetch failed");
      return res.json();
    },
    staleTime: 6 * 60 * 60 * 1000,
    retry: 1,
    enabled: !!homeAddress,
  });

  const classifyItem = (category: string, tags?: string[] | null): "income" | "retirement" | "expense" => {
    const tagList = Array.isArray(tags) ? tags : [];
    const incomeCats = ["Income", "Investment"];
    const retirementCats = ["Retirement"];
    if (incomeCats.includes(category) || tagList.some(t => incomeCats.includes(t))) return "income";
    if (retirementCats.includes(category) || tagList.some(t => retirementCats.includes(t))) return "retirement";
    return "expense";
  };

  const totalRetirement = financialItems.filter(i => classifyItem(i.category, i.tags) === "retirement").reduce((s, i) => s + i.monthlyCost, 0);
  const totalExpenses = financialItems.filter(i => classifyItem(i.category, i.tags) === "expense").reduce((s, i) => s + i.monthlyCost, 0);
  const cashflowNetRaw = cashflowIncomeOf(financialItems, "Post-Tax W2 Salary Income").income - totalExpenses;

  // Net worth pieces (mirrors the Finances page's Overview calc)
  const btcPrice = btcData?.price ?? readCachedPrice("cache_btc_price");
  const vtsaxPrice = vtsaxData?.price ?? readCachedPrice("cache_vtsax_price");
  const vooPrice = vooData?.price ?? readCachedPrice("cache_voo_price");
  const vxusPrice = vxusData?.price ?? readCachedPrice("cache_vxus_price");
  const ibitPrice = ibitData?.price ?? readCachedPrice("cache_ibit_price");
  const viiixPrice = viiixData?.price ?? readCachedPrice("cache_viiix_price");

  const btcHoldings = readNum("nw-btc", 0);
  const coinbaseBtcHoldings = readNum("nw-coinbase-btc", 0.81346271);
  const totalBtcValue = btcHoldings * btcPrice + coinbaseBtcHoldings * btcPrice;
  const vtsaxValue = readNum("nw-vtsax", 58.792) * vtsaxPrice;
  const vooValue = readNum("nw-voo", 241.3667) * vooPrice;
  const vxusValue = readNum("nw-vxus", 60.0572) * vxusPrice;
  const vanguardTotal = vtsaxValue + vooValue + vxusValue;
  const vanguardSettlement = readNum("nw-vanguard-settlement", 0);
  const rothIraValue = (readNum("nw-roth-ibit", 697) * ibitPrice) + (readNum("nw-roth-vtsax", 145.188) * vtsaxPrice);
  const k401Value = readNum("nw-401k-sso", 1734.032) * viiixPrice;

  const homeEstValue = readNum("nw-home-value", 642000);
  const homeLoanBalance = readNum("nw-home-loan", 607798.98);
  const homeEscrowBalance = readNum("nw-home-escrow", 2544.22);
  const homePurchasePrice = readNum("nw-home-purchase", 636000);
  const homeSellerFee = readNum("nw-home-fee", 6);
  const homeOtherCosts = readNum("nw-home-other-costs", 0);
  const homeCapImprovements = readNum("nw-home-cap-imp", 0);
  const homeDepreciation = readNum("nw-home-depreciation", 0);
  const homePrimaryExclusion = readNum("nw-home-exclusion", 0);
  const homeFedCapGainsRate = readNum("nw-home-fed-cg", 15);
  const homeCaCapGainsRate = readNum("nw-home-ca-cg", 9.3);
  const homeSalePrice = (propertyData?.price && propertyData.price > 0) ? propertyData.price : homeEstValue;
  const homeAgentCommission = homeSalePrice * (homeSellerFee / 100);
  const homeTransferTax = homeSalePrice * 0.0022;
  const homeTotalSellingCosts = homeAgentCommission + homeTransferTax + homeOtherCosts;
  const homeNetCashAfterSale = homeSalePrice - homeLoanBalance + homeEscrowBalance - homeTotalSellingCosts;
  const homeAdjustedBasis = homePurchasePrice + homeCapImprovements - homeDepreciation;
  const homeTaxableGain = Math.max(0, homeSalePrice - homeTotalSellingCosts - homeAdjustedBasis - homePrimaryExclusion);
  const homeCapGainsTax = homeTaxableGain * ((homeFedCapGainsRate + homeCaCapGainsRate) / 100);
  const homeAfterTaxNetCash = homeNetCashAfterSale - homeCapGainsTax;

  const checkingBalance = readNum("nw-checking", 40000);
  const careerglowBalance = 8440;
  const hsaBalance = 1.62;
  const velunaDomainValue = readNum("nw-veluna-domain", 2400);
  const velunaDomainPurchasePrice = readNum("nw-veluna-domain-purchase", 4001.17);
  const domainCapGain = Math.max(0, velunaDomainValue - velunaDomainPurchasePrice);
  const domainAfterTax = velunaDomainValue - domainCapGain * 0.15;
  const eTradeRsuValue = readNum("nw-etrade-rsu", 0);
  const fordExplorerValue = readNum("nw-ford-explorer", 13000);

  const btcAfterTax = ledgerBtcTax(btcHoldings, btcPrice).afterTaxValue + coinbaseBtcTax(coinbaseBtcHoldings, btcPrice).afterTaxValue;
  const vanguardAfterTax = brokerageAfterTax(vooValue, vtsaxValue, vxusValue, vanguardSettlement);

  // FIRE calc (Thailand · Comfortable · 4% standard SWR — the Finances FIRE tab's own defaults)
  const fgRoth = rothIraTrueAfterPenalty(rothIraValue);
  const fg401k = k401Value * 0.68;
  const fgHsa = hsaBalance * 0.58;
  const fgLiquid =
    btcAfterTax + vanguardAfterTax + fgRoth + fg401k +
    (homeAfterTaxNetCash > 0 ? homeAfterTaxNetCash : 0) +
    checkingBalance + careerglowBalance + fgHsa +
    domainAfterTax + eTradeRsuValue + fordExplorerValue;

  const fireSwr = 0.04;
  const fireColInflation = 0.05;
  const fireBuffer = 0.05 + 0.10 + 0.05; // currency + healthcare + lifestyle buffers
  // Thailand · comfortable tier monthly cost-of-living baseline
  const tierData = { rent: 750, food: 500, transport: 120, health: 150, entertainment: 250, utilities: 100, visa: 230 };
  const fgMonthlyToday = Math.round(Object.values(tierData).reduce((s, v) => s + v, 0) * (1 + fireBuffer));
  const fgAnnualToday = fgMonthlyToday * 12;
  const fgBaseGoal = fgAnnualToday / fireSwr;

  const fgInvestable = btcAfterTax + vanguardAfterTax + fgRoth + fg401k + eTradeRsuValue;
  const fgHomeBase = Math.max(0, homeAfterTaxNetCash);
  const fgCashFixed = checkingBalance + careerglowBalance + fgHsa + domainAfterTax + fordExplorerValue;
  const fgAnnualSavings = Math.max(0, cashflowNetRaw) * 12 + Math.min(totalRetirement * 12, 23_500) * 0.68;
  const fgFV = (n: number) =>
    fgInvestable * Math.pow(1.08, n) +
    (fgAnnualSavings > 0 ? fgAnnualSavings * (Math.pow(1.08, n) - 1) / 0.08 : 0) +
    fgHomeBase * Math.pow(1.04, n) + fgCashFixed;

  let fgYrs1 = 15;
  for (let n = 1; n <= 80; n++) { if (fgFV(n) >= fgBaseGoal) { fgYrs1 = n; break; } }
  const fgInflatedAnnual = fgAnnualToday * Math.pow(1 + fireColInflation, fgYrs1);
  const FIRE_GOAL = Math.round(fgInflatedAnnual / fireSwr);

  const fgPct = Math.min((fgLiquid / FIRE_GOAL) * 100, 100);

  return { pct: fgPct, goal: FIRE_GOAL, liquid: fgLiquid };
}

const CONSTELLATION_ORDER = ["Mindset", "Scholar", "Charisma", "Physical", "Artist", "Connector", "Craftsman", "Explorer", "Merchant", "Health"];
const CONSTELLATION_COLORS: Record<string, string> = {
  Mindset: "#66e3e1", Scholar: "#b596ee", Charisma: "#e68eb4", Physical: "#f0d879", Artist: "#d77f8c",
  Connector: "#66e3e1", Craftsman: "#b596ee", Explorer: "#e68eb4", Merchant: "#f0d879", Health: "#d77f8c",
};

/** A deliberately compact atlas: the same trunk / bough / leaf language as
 * the production Skills constellation, with no chart chrome competing for space. */
function DashboardConstellation({ skills }: { skills: UserSkill[] }) {
  const ordered = React.useMemo(
    () => CONSTELLATION_ORDER.map(name => skills.find(skill => skill.skillName === name)).filter(Boolean) as UserSkill[],
    [skills],
  );
  const particles = React.useMemo(() => Array.from({ length: 42 }, (_, index) => ({
    x: (index * 83 + 31) % 600,
    y: (index * 47 + 19) % 360,
    r: index % 5 === 0 ? 1.15 : .55,
    opacity: .18 + (index % 6) * .07,
  })), []);
  const center: [number, number] = [300, 177];
  const polar = (radius: number, degrees: number): [number, number] => {
    const angle = degrees * Math.PI / 180;
    return [center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius];
  };
  const trees = ordered.map((skill, index) => {
    const angle = -90 + index * 36;
    const hub = polar(75, angle);
    const trunk = polar(105, angle);
    const milestones = Array.isArray(skill.constellationMilestones) ? skill.constellationMilestones : [];
    const completed = new Set(Array.isArray(skill.completedMilestones) ? skill.completedMilestones : []);
    const ratio = milestones.length
      ? completed.size / milestones.length
      : Math.min(1, Math.max(0, (skill.xp || 0) / Math.max(1, skill.maxXp || 100)));
    const activeLeaves = Math.round(ratio * 6);
    const boughs = [-1, 1].map(side => {
      const boughAngle = angle + side * 7;
      const point = polar(133, boughAngle);
      const leaves = [-1, 0, 1].map((leafAngle, leafIndex) => ({
        end: polar(157 + (leafAngle === 0 ? 8 : 0), boughAngle + leafAngle * 4.5),
        active: (side === -1 ? leafIndex : 3 + leafIndex) < activeLeaves,
      }));
      return { point, leaves };
    });
    const label = polar(160, angle);
    return { skill, angle, hub, trunk, boughs, label };
  });
  if (!ordered.length) return null;

  return (
    <div className="dashboard-constellation" aria-label="Skills constellation overview">
      <svg viewBox="0 0 600 360" role="img" aria-label={`${ordered.length} skills arranged around a growth constellation`}>
        <defs>
          <radialGradient id="dash-constellation-nebula" cx="50%" cy="50%">
            <stop offset="0%" stopColor="#fff" stopOpacity=".82" />
            <stop offset="30%" stopColor="#e8b5df" stopOpacity=".3" />
            <stop offset="100%" stopColor="#e8b5df" stopOpacity="0" />
          </radialGradient>
          <filter id="dash-constellation-glow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        {particles.map((particle, index) => (
          <circle key={`particle-${index}`} cx={particle.x} cy={particle.y} r={particle.r} fill="#f3f0ff" opacity={particle.opacity} />
        ))}
        <circle className="dashboard-constellation-aura" cx={center[0]} cy={center[1]} r="70" fill="url(#dash-constellation-nebula)" />
        <circle className="dashboard-constellation-core" cx={center[0]} cy={center[1]} r="4" fill="#fff" filter="url(#dash-constellation-glow)" />
        {trees.map(({ skill, hub, trunk, boughs }, index) => (
          <g key={skill.id} className="dashboard-constellation-tree" style={{ color: CONSTELLATION_COLORS[skill.skillName] || "#b596ee" }}>
            <path className="dashboard-constellation-path trunk" d={`M${hub[0]} ${hub[1]} Q${(hub[0] + trunk[0]) / 2} ${(hub[1] + trunk[1]) / 2} ${trunk[0]} ${trunk[1]}`} />
            {boughs.map((bough, boughIndex) => (
              <g key={`${skill.id}-bough-${boughIndex}`}>
                <path className="dashboard-constellation-path" d={`M${trunk[0]} ${trunk[1]} Q${(trunk[0] + bough.point[0]) / 2} ${(trunk[1] + bough.point[1]) / 2} ${bough.point[0]} ${bough.point[1]}`} />
                {bough.leaves.map((leaf, leafIndex) => (
                  <path key={`${skill.id}-leaf-${boughIndex}-${leafIndex}`} className={`dashboard-constellation-path ${leaf.active ? "active" : "faint"}`} d={`M${bough.point[0]} ${bough.point[1]} Q${(bough.point[0] + leaf.end[0]) / 2} ${(bough.point[1] + leaf.end[1]) / 2} ${leaf.end[0]} ${leaf.end[1]}`} />
                ))}
                <circle cx={bough.point[0]} cy={bough.point[1]} r="2.8" className="dashboard-constellation-junction" />
                {bough.leaves.map((leaf, leafIndex) => <circle key={`leaf-dot-${boughIndex}-${leafIndex}`} cx={leaf.end[0]} cy={leaf.end[1]} r="2.1" className={`dashboard-constellation-leaf ${leaf.active ? "active" : ""}`} />)}
              </g>
            ))}
            <circle cx={trunk[0]} cy={trunk[1]} r="3.2" className="dashboard-constellation-junction trunk-junction" />
            <circle cx={hub[0]} cy={hub[1]} r="23" className="dashboard-constellation-hub-halo" />
            <circle cx={hub[0]} cy={hub[1]} r="18" className="dashboard-constellation-hub" />
            <text x={trees[index].label[0]} y={trees[index].label[1]} textAnchor="middle" className="dashboard-constellation-label">{skill.skillName}{skill.level ? ` · L${skill.level}` : ""}</text>
          </g>
        ))}
      </svg>
    </div>
  );
}

// Retained for compatibility with older dashboard snapshots.
function SpiderChart({ skills }: { skills: UserSkill[] }) {
  // Ensure skills is an array
  if (!Array.isArray(skills) || skills.length === 0) {
    return null;
  }

  const [hoveredSkillIndex, setHoveredSkillIndex] = React.useState<number | null>(null);
  // Calculate max chart value: highest skill level + 10, capped at 99
  const highestSkillLevel = Math.max(...skills.map(s => s.level), 0);
  const chartMax = Math.min(highestSkillLevel + 10, 99);
  
  const size = 400;
  const center = size / 2;
  const radius = size / 2 - 90;
  const numSkills = skills.length;

  // Helper function to get skill icon
  const getSkillIconComponent = (skill: UserSkill) => {
    if (skill.skillIcon) {
      return getSkillIcon(skill.skillIcon);
    }
    return skillIcons[skill.skillName] || Target;
  };

  // Calculate polygon points for skill levels
  const getPoint = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / numSkills - Math.PI / 2;
    const distance = (value / chartMax) * radius;
    return {
      x: center + distance * Math.cos(angle),
      y: center + distance * Math.sin(angle),
    };
  };

  // Create subtle grid levels
  const gridLevels = [chartMax * 0.25, chartMax * 0.5, chartMax * 0.75, chartMax];
  
  // Create polygon points for skill levels
  const skillPoints = skills.map((skill, i) => getPoint(i, skill.level));
  const polygonPointsString = skillPoints.map(p => `${p.x},${p.y}`).join(' ');

  // Generate random background stars
  const bgStars = React.useMemo(() => {
    const stars: { x: number; y: number; r: number; opacity: number; delay: number }[] = [];
    const rng = (seed: number) => {
      let s = seed;
      return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    };
    const rand = rng(42);
    for (let i = 0; i < 60; i++) {
      stars.push({
        x: rand() * size,
        y: rand() * size,
        r: rand() * 1.2 + 0.3,
        opacity: rand() * 0.5 + 0.15,
        delay: rand() * 4,
      });
    }
    return stars;
  }, []);

  return (
    <div className="flex items-center justify-center w-full h-full">
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full h-full" preserveAspectRatio="xMidYMid meet">
        <defs>
          {/* Glow filter for constellation lines */}
          <filter id="starGlow" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* Stronger glow for nodes */}
          <filter id="nodeGlow" x="-100%" y="-100%" width="300%" height="300%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {/* Center star glow */}
          <radialGradient id="centerGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(250, 204, 21, 0.3)" />
            <stop offset="50%" stopColor="rgba(250, 204, 21, 0.08)" />
            <stop offset="100%" stopColor="rgba(250, 204, 21, 0)" />
          </radialGradient>
        </defs>

        {/* Scattered background stars */}
        {bgStars.map((star, i) => (
          <circle
            key={`bg-${i}`}
            cx={star.x}
            cy={star.y}
            r={star.r}
            fill="white"
            opacity={star.opacity}
          >
            <animate
              attributeName="opacity"
              values={`${star.opacity};${star.opacity * 0.3};${star.opacity}`}
              dur={`${3 + star.delay}s`}
              repeatCount="indefinite"
              begin={`${star.delay}s`}
            />
          </circle>
        ))}

        {/* Subtle center glow */}
        <circle cx={center} cy={center} r={radius * 0.6} fill="url(#centerGlow)" />

        {/* Very subtle radial grid circles - dotted, faint */}
        {gridLevels.map((level, i) => (
          <circle
            key={i}
            cx={center}
            cy={center}
            r={(level / chartMax) * radius}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="0.5"
            strokeDasharray="2 6"
            opacity={0.12}
          />
        ))}

        {/* Very subtle axis lines - thin, faint */}
        {skills.map((skill, i) => {
          const endPoint = getPoint(i, chartMax);
          return (
            <line
              key={i}
              x1={center}
              y1={center}
              x2={endPoint.x}
              y2={endPoint.y}
              stroke="#94a3b8"
              strokeWidth="0.5"
              strokeDasharray="1 8"
              opacity={0.1}
            />
          );
        })}

        {/* Constellation lines - thin, glowing connections between adjacent skill points */}
        {skillPoints.length > 1 && (
          <polygon
            points={polygonPointsString}
            fill="none"
            stroke="rgba(250, 204, 21, 0.5)"
            strokeWidth="1"
            strokeLinejoin="round"
            strokeLinecap="round"
            filter="url(#starGlow)"
            className="transition-all duration-500"
          />
        )}

        {/* Thin lines from center to each node - constellation spoke lines */}
        {skillPoints.map((point, i) => (
          <line
            key={`spoke-${i}`}
            x1={center}
            y1={center}
            x2={point.x}
            y2={point.y}
            stroke="rgba(250, 204, 21, 0.2)"
            strokeWidth="0.5"
            className="transition-all duration-500"
          />
        ))}

        {/* Very subtle filled area */}
        {skillPoints.length > 0 && (
          <polygon
            points={polygonPointsString}
            fill="rgba(250, 204, 21, 0.06)"
            className="transition-all duration-500"
          />
        )}

        {/* Star nodes at each skill point */}
        {skillPoints.map((point, i) => (
          <g key={`node-${i}`}>
            {/* Outer glow halo */}
            <circle
              cx={point.x}
              cy={point.y}
              r="5"
              fill="rgba(250, 204, 21, 0.15)"
              filter="url(#nodeGlow)"
            />
            {/* Core star point */}
            <circle
              cx={point.x}
              cy={point.y}
              r="3"
              fill="rgb(250, 204, 21)"
              className="transition-all duration-300"
              style={{ filter: 'drop-shadow(0 0 4px rgba(250, 204, 21, 0.9))' }}
            />
            {/* Bright center */}
            <circle
              cx={point.x}
              cy={point.y}
              r="1.2"
              fill="white"
              opacity="0.9"
            />
          </g>
        ))}

        {/* Skill icon labels - positioned at edges */}
        {skills.map((skill, i) => {
          const labelPoint = getPoint(i, chartMax + 3);
          const angle = (Math.PI * 2 * i) / numSkills - Math.PI / 2;
          
          let textAnchor = 'middle';
          if (Math.abs(Math.cos(angle)) > 0.5) {
            textAnchor = Math.cos(angle) > 0 ? 'start' : 'end';
          }

          const SkillIcon = getSkillIconComponent(skill);

          // Icon circle with gold ring
          const iconSize = 36;

          return (
            <g key={i}>
              {/* Icon container - circular with border */}
              <foreignObject
                x={labelPoint.x - iconSize / 2}
                y={labelPoint.y - iconSize / 2 - 8}
                width={iconSize}
                height={iconSize}
              >
                <div className="flex items-center justify-center w-full h-full">
                  <div className={`w-8 h-8 rounded-full bg-gradient-to-br from-yellow-500/90 to-yellow-600/90 border flex items-center justify-center shadow-lg shadow-yellow-500/20 transition-all duration-150 ${hoveredSkillIndex === i ? "border-white scale-110 shadow-white/30" : "border-yellow-400/80"}`}>
                    <SkillIcon className="w-4 h-4 text-slate-900" strokeWidth={2.5} />
                  </div>
                </div>
              </foreignObject>

              {/* Level badge - small, above/beside the icon */}
              <foreignObject
                x={labelPoint.x + iconSize / 2 - 18}
                y={labelPoint.y - iconSize / 2 - 14}
                width={22}
                height={16}
              >
                <div className="flex items-center justify-center">
                  <span className="text-[8px] font-bold text-yellow-300/90 bg-slate-900/70 rounded-full px-1 border border-yellow-500/30">
                    {skill.level}
                  </span>
                </div>
              </foreignObject>

              {/* Transparent hit target for hover */}
              <rect
                x={labelPoint.x - iconSize / 2 - 4}
                y={labelPoint.y - iconSize / 2 - 16}
                width={iconSize + 8}
                height={iconSize + 8}
                fill="transparent"
                style={{ cursor: "pointer" }}
                onMouseEnter={() => setHoveredSkillIndex(i)}
                onMouseLeave={() => setHoveredSkillIndex(null)}
              />
            </g>
          );
        })}

        {/* Center star */}
        <circle cx={center} cy={center} r="3" fill="rgb(250, 204, 21)" filter="url(#nodeGlow)" />
        <circle cx={center} cy={center} r="1.5" fill="white" opacity="0.8" />

        {/* Hover tooltip */}
        {hoveredSkillIndex !== null && (() => {
          const skill = skills[hoveredSkillIndex];
          const labelPoint = getPoint(hoveredSkillIndex, chartMax + 3);
          const tooltipW = 110;
          const tooltipH = 36;
          // Clamp tooltip so it stays inside the SVG
          const tx = Math.min(Math.max(labelPoint.x - tooltipW / 2, 4), size - tooltipW - 4);
          const ty = labelPoint.y - tooltipH - 14 < 4
            ? labelPoint.y + 24
            : labelPoint.y - tooltipH - 14;
          return (
            <foreignObject x={tx} y={ty} width={tooltipW} height={tooltipH} style={{ pointerEvents: "none" }}>
              <div className="flex flex-col items-center justify-center h-full bg-slate-900/95 border border-yellow-500/60 rounded-lg px-2 py-1 shadow-lg shadow-black/60">
                <span className="text-[11px] font-bold text-yellow-200 leading-tight">{skill.skillName}</span>
                <span className="text-[10px] text-yellow-400/80 leading-tight">Level {skill.level}</span>
              </div>
            </foreignObject>
          );
        })()}
      </svg>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const isMobile = useIsMobile();
  const { isDark } = useTheme();
  const [expandedCampaigns, setExpandedCampaigns] = useState<{ [key: string]: boolean }>({});
  
  // Fetch questlines from API (same source as questlines/campaigns page)
  const { data: questlinesData = [] } = useQuery<any[]>({
    queryKey: ["/api/questlines"],
  });
  
  // Show only active (non-completed) questlines on dashboard
  const selectedCampaigns = questlinesData.filter((q: any) => !q.completed);
  
  const toggleCampaign = (campaignId: string | number) => {
    setExpandedCampaigns(prev => ({
      ...prev,
      [String(campaignId)]: !prev[String(campaignId)]
    }));
  };

  const [panelOpen, setPanelOpen] = useState(() => readPanelOpen());
  const togglePanel = () => { const next = !panelOpen; setPanelOpen(next); writePanelOpen(next); };
  const campaignIds = selectedCampaigns.map((q: any) => q.id);
  const everyOpen = allExpanded(campaignIds, expandedCampaigns);

  const { data: tasks = [], isLoading: tasksLoading } = useQuery({
    queryKey: ["/api/tasks"],
  });

  // Ensure tasks is always an array
  const safeTasks = Array.isArray(tasks) ? tasks : [];

  const { data: progress = { goldTotal: 0, tasksCompleted: 0 } } = useQuery<UserProgress>({
    queryKey: ["/api/progress"],
  });

  const { data: stats = { completedToday: 0, totalToday: 0, goldEarnedToday: 0 } } = useQuery<{
    completedToday: number;
    totalToday: number;
    goldEarnedToday: number;
  }>({
    queryKey: ["/api/stats"],
  });

  // Fetch user skills dynamically from API
  const { data: skills = [], isLoading: skillsLoading } = useQuery<UserSkill[]>({
    queryKey: ["/api/skills"],
  });

  // Ensure skills is always an array
  const safeSkills = Array.isArray(skills) ? skills : [];

  const momentum = useTodayMomentum();
  const fire = useFireGoal();

  const now = new Date();
  const hour = now.getHours();
  const greetingWord = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  // "Welcome back" nickname — shared with the sidebar so they always agree.
  // Set from Settings > Nickname, not editable inline here.
  const { nickname } = useNickname();

  // Priority ranking: Pareto > High > Med-High > Medium > Med-Low > Low
  const getPriorityValue = (importance: string | null) => {
    const priorityMap: { [key: string]: number } = {
      'Pareto': 6,
      'High': 5,
      'Med-High': 4,
      'Medium': 3,
      'Med-Low': 2,
      'Low': 1,
    };
    return priorityMap[importance || ''] || 0;
  };

  // Top 3 uncompleted tasks with advanced priority logic (only used if Smart Focus cannot load)
  const getTopTasks = () => {
    // Ensure tasks is an array before filtering
    if (!Array.isArray(safeTasks)) {
      return [];
    }
    const now = new Date();
    // Quests that start later (and aren't close to their deadline) stay out of the top tasks.
    const incompleteTasks = (safeTasks as any[]).filter((task: any) => !task.completed && !isNotStartedYet(task, now));
    // Use local midnight for "today" so comparisons are relative to the user's calendar day
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const todayTime = today.getTime();
    
    // Helper to get days until due date.
    // dueDates are stored as midnight UTC ISO strings (e.g. "2026-05-29T00:00:00.000Z").
    // We extract the UTC calendar date (Y/M/D) and build a local midnight Date so the
    // displayed date matches what the user entered — avoids a -1 day shift in UTC-N zones.
    const getDaysUntilDue = (task: any) => {
      if (!task.dueDate) return Infinity;
      const d = new Date(task.dueDate);
      // Treat stored date as a calendar date in UTC, then compare to local today
      const dueLocal = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
      const diffTime = dueLocal.getTime() - todayTime;
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      return diffDays;
    };
    
    // Priority tiers based on requirements
    const categorizedTasks = {
      tier1: [] as any[], // Due today or earlier + High priority
      tier2: [] as any[], // Next 3 days + High priority
      tier3: [] as any[], // Next 3 days + Med-High priority
      tier4: [] as any[], // Next 7 days + High priority
      tier5: [] as any[], // Next 7 days + Med-High priority
      tier6: [] as any[], // Everything else
    };
    
    incompleteTasks.forEach(task => {
      const daysUntilDue = getDaysUntilDue(task);
      const importance = task.importance || '';
      
      // Tier 1: Due today or earlier + High priority
      if (daysUntilDue <= 0 && importance === 'High') {
        categorizedTasks.tier1.push(task);
      }
      // Tier 2: Next 3 days (1-3 days) + High priority
      else if (daysUntilDue >= 1 && daysUntilDue <= 3 && importance === 'High') {
        categorizedTasks.tier2.push(task);
      }
      // Tier 3: Next 3 days (1-3 days) + Med-High priority
      else if (daysUntilDue >= 1 && daysUntilDue <= 3 && importance === 'Med-High') {
        categorizedTasks.tier3.push(task);
      }
      // Tier 4: Next week (4-7 days) + High priority
      else if (daysUntilDue >= 4 && daysUntilDue <= 7 && importance === 'High') {
        categorizedTasks.tier4.push(task);
      }
      // Tier 5: Next week (4-7 days) + Med-High priority
      else if (daysUntilDue >= 4 && daysUntilDue <= 7 && importance === 'Med-High') {
        categorizedTasks.tier5.push(task);
      }
      // Tier 6: Everything else
      else {
        categorizedTasks.tier6.push(task);
      }
    });
    
    // Within each tier, sort by due date (closest first), then by importance
    const sortTier = (tasks: any[]) => {
      return tasks.sort((a, b) => {
        const aDays = getDaysUntilDue(a);
        const bDays = getDaysUntilDue(b);
        
        // First by due date
        if (aDays !== bDays) return aDays - bDays;
        
        // Then by importance
        return getPriorityValue(b.importance) - getPriorityValue(a.importance);
      });
    };
    
    // Sort each tier
    Object.keys(categorizedTasks).forEach(tier => {
      categorizedTasks[tier as keyof typeof categorizedTasks] = 
        sortTier(categorizedTasks[tier as keyof typeof categorizedTasks]);
    });
    
    // Combine tiers in order and take first 3
    return [
      ...categorizedTasks.tier1,
      ...categorizedTasks.tier2,
      ...categorizedTasks.tier3,
      ...categorizedTasks.tier4,
      ...categorizedTasks.tier5,
      ...categorizedTasks.tier6,
    ].slice(0, TOP_TASKS_MAX);
  };

  const topFocus = useTopFocus(safeTasks, tasksLoading, TOP_TASKS_MAX);
  const topTasks = topFocus.status === "ready" ? topFocus.tasks : topFocus.status === "error" ? getTopTasks() : [];

  // ── Dashboard widget drag-to-reorder ────────────────────────────────────
  type DashWidgetKey = "skills" | "schedule" | "tasks" | "finance";
  const DEFAULT_DASH_ORDER: DashWidgetKey[] = ["tasks", "schedule", "skills", "finance"];
  const [dashWidgetOrder, setDashWidgetOrder] = useState<DashWidgetKey[]>(() => {
    try {
      const saved = localStorage.getItem("dash-widget-order");
      if (saved) return resolveWidgetOrder(JSON.parse(saved) as DashWidgetKey[], DEFAULT_DASH_ORDER);
    } catch {}
    return DEFAULT_DASH_ORDER;
  });
  const [dashDragOverIdx, setDashDragOverIdx] = useState<number | null>(null);
  const dashDragSrcIdx = useRef<number | null>(null);
  // Phones cannot drag widgets (touch has no HTML5 drag and drop), so they reorder with up/down buttons instead.
  const [reorderMode, setReorderMode] = useState(false);
  const DASH_WIDGET_LABELS: Record<DashWidgetKey, string> = {
    skills: "Skills overview", schedule: "Today's calendar", tasks: "Top priority tasks", finance: "Finances",
  };

  // Server-persisted dashboard widget preferences: the order of the four widgets and how the grid is divided, per account.
  const dashWidgetPrefsDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { data: dashWidgetPrefs, isSuccess: dashPrefsLoaded } = useQuery<{ dashOrder?: string[]; dashSizes?: unknown }>({
    queryKey: ["/api/widget-preferences"],
    staleTime: Infinity,
    retry: false,
  });

  // Apply server prefs once loaded (server wins over localStorage for order)
  useEffect(() => {
    if (!dashWidgetPrefs?.dashOrder?.length) return;
    const merged = resolveWidgetOrder(dashWidgetPrefs.dashOrder as DashWidgetKey[], DEFAULT_DASH_ORDER);
    setDashWidgetOrder(merged);
    try { localStorage.setItem("dash-widget-order", JSON.stringify(merged)); } catch {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dashWidgetPrefs]);

  const postDashPrefs = useCallback((body: { dashOrder?: DashWidgetKey[]; dashSizes?: DashSizes }, keepalive = false) => {
    fetch("/api/widget-preferences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      keepalive,
      body: JSON.stringify(body),
    }).catch(() => {/* silent */});
  }, []);
  const saveDashWidgetPrefs = useCallback((order: DashWidgetKey[]) => {
    queryClient.setQueryData<Record<string, unknown>>(["/api/widget-preferences"], old => ({ ...(old ?? {}), dashOrder: order }));
    if (dashWidgetPrefsDebounce.current) clearTimeout(dashWidgetPrefsDebounce.current);
    dashWidgetPrefsDebounce.current = setTimeout(() => postDashPrefs({ dashOrder: order }, true), 800);
  }, [postDashPrefs]);

  // ── Panel sizes (desktop grid), remembered on the account ─────────────────
  // The panels also keep their own copy in this browser so the grid draws at the right size straight away;
  // the account's copy wins once loaded, and an account with none yet takes the sizes this browser already has.
  const verticalGroup = useRef<ImperativePanelGroupHandle>(null);
  const topGroup = useRef<ImperativePanelGroupHandle>(null);
  const bottomGroup = useRef<ImperativePanelGroupHandle>(null);
  const sizesReady = useRef(false);
  const lastSavedSizes = useRef<DashSizes | null>(null);
  const sizesDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentSizes = () => readDashSizes({ vertical: verticalGroup.current?.getLayout(), top: topGroup.current?.getLayout(), bottom: bottomGroup.current?.getLayout() });
  const saveSizes = useCallback((sizes: DashSizes, immediately = false) => {
    lastSavedSizes.current = sizes;
    queryClient.setQueryData<Record<string, unknown>>(["/api/widget-preferences"], old => ({ ...(old ?? {}), dashSizes: sizes }));
    if (sizesDebounce.current) clearTimeout(sizesDebounce.current);
    if (immediately) postDashPrefs({ dashSizes: sizes }, true);
    else sizesDebounce.current = setTimeout(() => postDashPrefs({ dashSizes: sizes }, true), 800);
  }, [postDashPrefs]);
  const handleGridResized = () => {
    if (!sizesReady.current) return;
    const sizes = currentSizes();
    if (sizes && !sameDashSizes(sizes, lastSavedSizes.current)) saveSizes(sizes);
  };
  useEffect(() => {
    if (isMobile || !dashPrefsLoaded || !user) return;
    const userId = (user as { id?: string }).id ?? "";
    const frame = requestAnimationFrame(() => {
      const saved = parseDashSizes(dashWidgetPrefs?.dashSizes);
      const ownerKey = "pq-dash-sizes-owner";
      const owner = localStorage.getItem(ownerKey);
      if (saved) {
        lastSavedSizes.current = saved;
        if (!sameDashSizes(saved, currentSizes())) {
          verticalGroup.current?.setLayout(saved.vertical);
          topGroup.current?.setLayout(saved.top);
          bottomGroup.current?.setLayout(saved.bottom);
        }
      } else if (!owner || owner === userId) {
        const mine = currentSizes();
        if (mine) saveSizes(mine, true);
      } else {
        // These sizes were left by another account on this browser; this account starts from the default.
        lastSavedSizes.current = DEFAULT_DASH_SIZES;
        verticalGroup.current?.setLayout(DEFAULT_DASH_SIZES.vertical);
        topGroup.current?.setLayout(DEFAULT_DASH_SIZES.top);
        bottomGroup.current?.setLayout(DEFAULT_DASH_SIZES.bottom);
      }
      try { localStorage.setItem(ownerKey, userId); } catch {}
      sizesReady.current = true;
    });
    return () => cancelAnimationFrame(frame);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, dashPrefsLoaded, user]);
  // A resize made just before closing the tab is still saved.
  useEffect(() => {
    const flush = () => {
      if (!sizesDebounce.current) return;
      clearTimeout(sizesDebounce.current);
      sizesDebounce.current = null;
      if (lastSavedSizes.current) postDashPrefs({ dashSizes: lastSavedSizes.current }, true);
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [postDashPrefs]);

  const handleDashDragStart = (e: React.DragEvent, idx: number) => {
    dashDragSrcIdx.current = idx;
    e.dataTransfer.effectAllowed = "move";
  };
  const handleDashDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDashDragOverIdx(idx);
  };
  const handleDashDrop = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    if (dashDragSrcIdx.current === null || dashDragSrcIdx.current === idx) {
      setDashDragOverIdx(null); return;
    }
    moveDashWidget(dashDragSrcIdx.current, idx);
    dashDragSrcIdx.current = null;
    setDashDragOverIdx(null);
  };
  const handleDashDragEnd = () => { dashDragSrcIdx.current = null; setDashDragOverIdx(null); };
  function moveDashWidget(from: number, to: number) {
    const next = moveWidget(dashWidgetOrder, from, to);
    setDashWidgetOrder(next);
    try { localStorage.setItem("dash-widget-order", JSON.stringify(next)); } catch {}
    saveDashWidgetPrefs(next);
  }
  // The moved widget can land off screen, so bring it back into view.
  const nudgeDashWidget = (idx: number, delta: -1 | 1) => {
    const key = dashWidgetOrder[idx];
    moveDashWidget(idx, idx + delta);
    window.setTimeout(() => document.querySelector(`[data-dash-widget="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60);
  };

  const getImportanceBadgeColor = (importance: string | null) => {
    switch (importance) {
      case 'Pareto': return 'bg-red-500 text-white';
      case 'High': return 'bg-orange-500 text-white';
      case 'Med-High': return 'bg-yellow-500 text-white';
      case 'Medium': return 'bg-blue-500 text-white';
      case 'Med-Low': return 'bg-green-500 text-white';
      case 'Low': return 'bg-gray-500 text-white';
      default: return 'bg-gray-400 text-white';
    }
  };

  // Render a dashboard widget by key — used for drag-to-reorder
  const renderDashWidget = (key: DashWidgetKey, idx: number) => {
    const isDraggingOver = dashDragOverIdx === idx && dashDragSrcIdx.current !== idx;
    const dragHandleBar = isMobile ? null : (
      <div
        className="absolute right-2 top-2 z-10 flex cursor-grab select-none items-center text-[var(--dash-muted-2)] transition-colors hover:text-[var(--dash-violet)] active:cursor-grabbing"
        title="Drag to reorder"
      >
        <GripVertical aria-hidden className="h-4 w-4" />
        <GripVertical aria-hidden className="-ml-2.5 h-4 w-4" />
      </div>
    );

    const wrapCard = (children: React.ReactNode, extraClass = "") => (
      <div
        className={`relative h-full p-2 ${extraClass}`}
        draggable={!isMobile}
        onDragStart={e => handleDashDragStart(e, idx)}
        onDragOver={e => handleDashDragOver(e, idx)}
        onDrop={e => handleDashDrop(e, idx)}
        onDragEnd={handleDashDragEnd}
      >
        {isDraggingOver && (
          <div className="pointer-events-none absolute inset-2 z-20 rounded-[10px] ring-2 ring-[var(--dash-violet)] transition-all" />
        )}
        {children}
      </div>
    );

    if (key === "skills") return wrapCard(
      <DashCard className="relative flex h-full flex-col overflow-hidden">
        {dragHandleBar}
        <DashCardHead title="Skills overview" href="/skills" linkLabel="View details" />
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
          <Dialog>
            <DialogTrigger asChild>
              <button className="dash-focus group relative flex h-full w-full items-center justify-center rounded-lg" aria-label="Enlarge skills overview">
                <div className="h-full w-full">
                  {skillsLoading ? (
                    <div className="flex h-full items-center justify-center text-sm text-[var(--dash-muted)]">Loading skills…</div>
                  ) : safeSkills.length === 0 ? (
                    <div className="flex h-full flex-col items-center justify-center gap-1 text-sm text-[var(--dash-muted)]">
                      <Sparkles aria-hidden className="h-8 w-8 opacity-40" />
                      <span>No skills yet.</span>
                    </div>
                  ) : (
                    <DashboardConstellation skills={safeSkills} />
                  )}
                </div>
                {safeSkills.length > 0 && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
                    <span className="flex items-center gap-2 rounded-lg border border-[var(--dash-line)] bg-[var(--dash-surface)] px-4 py-2 text-sm text-[var(--dash-ink)] shadow-[var(--dash-shadow)]">
                      <Maximize2 aria-hidden className="h-4 w-4" /> Click to enlarge
                    </span>
                  </span>
                )}
              </button>
            </DialogTrigger>
            <DialogContent className="dashboard-constellation-dialog max-w-2xl border-[var(--dash-line)] bg-[var(--dash-surface)] text-[var(--dash-ink)]">
              <DialogHeader>
                <DialogTitle className="text-[var(--dash-ink)]">Skills overview</DialogTitle>
              </DialogHeader>
              {skillsLoading ? (
                <div className="flex h-[500px] items-center justify-center text-[var(--dash-muted)]">Loading skills…</div>
              ) : (
                <div className="dashboard-constellation-dialog-stage"><DashboardConstellation skills={safeSkills} /></div>
              )}
              <p className="mt-4 text-center text-sm text-[var(--dash-muted)]">
                Complete quests to level up your skills and expand your constellation
              </p>
            </DialogContent>
          </Dialog>
        </div>
      </DashCard>
    );

    if (key === "schedule") return wrapCard(
      <div className="relative h-full">
        {dragHandleBar}
        <TodayCalendarWidget />
      </div>
    );

    if (key === "tasks") return wrapCard(
      <DashCard className="relative flex h-full flex-col overflow-hidden">
        {dragHandleBar}
        <DashCardHead title="Top priority tasks" href="/tasks" linkLabel="View all" compact={isMobile} />
        <FitRows enabled={!isMobile} min={TOP_TASKS_MIN} className={`min-h-0 flex-1 overflow-y-auto ${isMobile ? "p-2" : "p-3"}`}>
          {topFocus.status === "loading" ? (
            <RankingLoader compact={isMobile} />
          ) : topTasks.length === 0 ? (
            <div className={`${isMobile ? "py-4" : "py-8"} text-center`}>
              <CheckCircle aria-hidden className={`mx-auto ${isMobile ? "mb-1.5 h-7 w-7" : "mb-3 h-10 w-10"} text-[var(--dash-mint)] opacity-50`} />
              <p className="text-sm text-[var(--dash-muted)]">Nothing pending — you're clear.</p>
            </div>
          ) : (
            <ul className={isMobile ? "space-y-1.5" : "space-y-2"}>
              {topTasks.map((task: any, index: number) => (
                <li key={task.id} data-fit-row>
                  <Link href={`/tasks?taskId=${task.id}`}>
                    <a className={`dash-focus flex items-start rounded-[10px] border border-[var(--dash-line)] transition-colors hover:border-[var(--dash-violet)] ${isMobile ? "gap-2 px-2 py-1.5" : "gap-3 p-3"}`}>
                      <span className={`grid shrink-0 place-items-center rounded-full bg-[var(--dash-violet-soft)] font-bold text-[var(--dash-violet)] ${isMobile ? "h-5 w-5 text-[10px]" : "h-7 w-7 text-xs"}`}>
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`flex items-start break-words font-semibold text-[var(--dash-ink)] ${isMobile ? "mb-0.5 gap-1 text-[13px] leading-snug" : "mb-1 gap-1.5 text-sm"}`}><span className="mt-0.5"><QuestTypeIcon type={task.questType} /></span><span>{task.title}</span></p>
                        <div className={`flex flex-wrap items-center ${isMobile ? "gap-x-1.5 gap-y-0.5" : "gap-2"}`}>
                          {task.importance && <Badge className={`${getImportanceBadgeColor(task.importance)} ${isMobile ? "px-1.5 py-0 text-[10px]" : "text-xs"}`}>{task.importance}</Badge>}
                          {task.duration && <span className={`flex items-center text-[var(--dash-muted)] ${isMobile ? "text-[11px]" : "text-xs"}`}><Clock aria-hidden className={`mr-1 ${isMobile ? "h-2.5 w-2.5" : "h-3 w-3"}`} />{task.duration} min</span>}
                          {task.dueDate && <span className={`flex items-center text-[var(--dash-muted)] ${isMobile ? "text-[11px]" : "text-xs"}`}><Calendar aria-hidden className={`mr-1 ${isMobile ? "h-2.5 w-2.5" : "h-3 w-3"}`} />{(() => { const d = new Date(task.dueDate); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).toLocaleDateString(); })()}</span>}
                        </div>
                        {topFocus.status === "ready" && visibleFocusReason(topFocus.reasons[task.id]) && (
                          <p className={`text-[11px] text-[var(--dash-muted)] ${isMobile ? "mt-0.5 line-clamp-1" : "mt-1.5 line-clamp-2"}`}>{visibleFocusReason(topFocus.reasons[task.id])}</p>
                        )}
                      </div>
                      {task.goldValue ? (
                        <span className={`shrink-0 whitespace-nowrap font-bold text-[var(--dash-amber)] ${isMobile ? "text-[11px]" : "text-xs"}`}>+{task.goldValue}</span>
                      ) : null}
                    </a>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </FitRows>
      </DashCard>
    );

    // finance
    return wrapCard(
      <div className="relative h-full">
        {dragHandleBar}
        <FinanceWidget />
      </div>
    );
  };

  // Render the Active Questlines panel (shared by the mobile and desktop layouts)
  const renderQuestlines = (className = "") => (
    <section
      aria-label="Active questlines"
      className={`rounded-[10px] border ${panelOpen ? "p-[18px]" : "px-[14px] py-0.5"} ${className}`}
      style={{ borderColor: "var(--dash-violet)", background: "var(--dash-violet-soft)" }}
    >
      <div className={`flex items-center justify-between gap-3 ${panelOpen ? "mb-3" : ""}`}>
        <h2 className="min-w-0 flex-1 text-sm font-bold text-[var(--dash-ink)]">
          <button
            type="button"
            onClick={togglePanel}
            aria-expanded={panelOpen}
            className={`dash-focus flex w-full items-center gap-2 rounded text-left ${panelOpen ? "min-h-[44px]" : "min-h-[36px]"}`}
          >
            <Target aria-hidden className="h-4 w-4 shrink-0 text-[var(--dash-violet)]" />
            <span>Active questlines</span>
            {!panelOpen && selectedCampaigns.length > 0 && (
              <span className="text-[11px] font-semibold text-[var(--dash-muted)]">({selectedCampaigns.length})</span>
            )}
            {panelOpen
              ? <ChevronUp aria-hidden className="h-4 w-4 shrink-0 text-[var(--dash-muted)]" />
              : <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-[var(--dash-muted)]" />}
          </button>
        </h2>
        {panelOpen && selectedCampaigns.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const next = toggleAll(campaignIds, everyOpen);
              setExpandedCampaigns(next.expanded);
              setPanelOpen(next.panelOpen);
              writePanelOpen(next.panelOpen);
            }}
            className="dash-focus shrink-0 rounded px-1 text-[11px] font-semibold text-[var(--dash-blue)] hover:underline"
          >
            {everyOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
        {panelOpen && (
          <Link href="/campaigns">
            <a className="dash-focus shrink-0 rounded text-[11px] font-semibold text-[var(--dash-blue)] hover:underline">
              Manage ↗
            </a>
          </Link>
        )}
      </div>

      {!panelOpen ? null : selectedCampaigns.length === 0 ? (
        <div className="py-6 text-center">
          <Target aria-hidden className="mx-auto mb-2 h-9 w-9 text-[var(--dash-violet)] opacity-40" />
          <p className="mb-3 text-sm text-[var(--dash-muted)]">
            No questlines yet — create one to track a long-term objective.
          </p>
          <Link href="/campaigns">
            <a className="dash-focus inline-flex items-center gap-1.5 rounded-lg bg-[var(--dash-violet)] px-3 py-2 text-xs font-semibold text-white">
              <Plus aria-hidden className="h-3.5 w-3.5" /> Create questline
            </a>
          </Link>
        </div>
      ) : (
        <div className="space-y-2">
          {selectedCampaigns.map((campaign) => {
            const totalTasks = (campaign.tasks || []).length;
            const completedTasks = (campaign.tasks || []).filter((t: any) => t.completed || t.recycled).length;
            const progress = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;
            const isOpen = !!expandedCampaigns[campaign.id];

            return (
              <div
                key={campaign.id}
                className="rounded-[10px] border border-[var(--dash-line)] bg-[var(--dash-surface)] transition-colors hover:border-[var(--dash-violet)]"
              >
                <button
                  type="button"
                  onClick={() => toggleCampaign(campaign.id)}
                  aria-expanded={isOpen}
                  className="dash-focus flex w-full min-h-[44px] items-center gap-3 px-3.5 py-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="mb-1 flex items-baseline justify-between gap-3">
                      <span className="min-w-0 break-words text-[13px] font-semibold text-[var(--dash-ink)]">
                        {campaign.title}
                      </span>
                      <span className="shrink-0 text-[11px] font-bold text-[var(--dash-violet)]">{progress}%</span>
                    </span>
                    <span className="dash-meter block h-1" style={{ height: 4 }}>
                      <i style={{ width: `${progress}%` }} />
                    </span>
                    {!isOpen && campaign.description && (
                      <span className="mt-1.5 line-clamp-2 block text-[11px] text-[var(--dash-muted)]">
                        {campaign.description}
                      </span>
                    )}
                  </span>
                  {isOpen
                    ? <ChevronUp aria-hidden className="h-4 w-4 shrink-0 text-[var(--dash-muted)]" />
                    : <ChevronDown aria-hidden className="h-4 w-4 shrink-0 text-[var(--dash-muted)]" />}
                </button>

                {isOpen && (
                  <div className="border-t border-[var(--dash-line)] px-3.5 py-3">
                    {campaign.description && (
                      <p className="mb-3 text-[11px] text-[var(--dash-muted)]">{campaign.description}</p>
                    )}
                    <ul className="space-y-1">
                      {(campaign.tasks || []).map((task: any) => {
                        const done = task.completed || task.recycled;
                        const indent = task.indentLevel || 0;
                        return (
                          <li
                            key={task.id}
                            className="flex items-center gap-2 rounded bg-[var(--dash-surface-2)] px-2 py-1.5"
                            style={{ marginLeft: `${indent * 10}px` }}
                          >
                            {done
                              ? <CheckCircle aria-hidden className="h-3.5 w-3.5 shrink-0 text-[var(--dash-mint)]" />
                              : <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-[var(--dash-violet)]" />}
                            <span className={`text-[11px] ${done ? "text-[var(--dash-muted)] line-through" : "font-medium text-[var(--dash-ink)]"}`}>
                              {task.title}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const quickLinks = [
    { label: "Quests", path: "/tasks", icon: CheckCircle },
    { label: "Skills", path: "/skills", icon: Sparkles },
    { label: "Shop", path: "/shop", icon: ShoppingCart },
    { label: "Recycle", path: "/recycling-bin", icon: Trash2 },
    { label: "NPCs", path: "/npcs", icon: UsersIcon },
    { label: "Calendar", path: "/calendar", icon: Calendar },
    { label: "Finances", path: "/finances", icon: DollarSign },
    { label: "All", path: "/more", icon: Target },
  ];

  return (
    <div className="min-h-screen bg-[var(--dash-bg)] md:pt-16">
      <main className="dash-content">
        {/* Greeting */}
        <header className="mb-[25px] flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-baseline gap-x-1.5 text-2xl font-bold leading-tight tracking-[-0.04em] text-[var(--dash-ink)] md:text-[28px]">
              <span>Welcome back, {nickname}.</span>
            </h1>
            <p className="mt-1 text-sm text-[var(--dash-muted)]">{greetingWord} — your next best move is ready.</p>
          </div>
          <p className="dash-mono shrink-0 pt-1 text-[25px] text-[var(--dash-muted)]">
            {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
          </p>
        </header>

        {/* Progress metrics */}
        <div className="dash-stats">
          <StatCard
            featured
            tone="mint"
            label="Today's momentum"
            value={momentum.totalToday > 0 ? String(Math.round(momentum.pct)) : "—"}
            unit={momentum.totalToday > 0 ? "%" : undefined}
            caption={momentum.totalToday > 0
              ? `${momentum.completedToday} of ${momentum.totalToday} quests done today`
              : "Nothing due today"}
            pct={momentum.pct}
            loading={momentum.isLoading}
          />
          <StatCard
            tone="amber"
            label="Financial independence"
            value={fire.pct.toFixed(1)}
            unit="%"
            caption={`of $${Math.round(fire.goal).toLocaleString("en-US")} goal`}
            pct={fire.pct}
          />
        </div>

        {/* Active questlines */}
        {renderQuestlines("mb-[18px]")}

        {/* Today's reminders, then the quote of the day */}
        <TodaysReminders tasks={safeTasks as any[]} className="mb-[18px]" />
        <QuoteOfTheDay className="mb-[18px]" />

        {/* Quick links — mobile only; desktop already has these in the sidebar rail */}
        <nav aria-label="Quick links" className="mb-[18px] grid grid-cols-4 gap-2 md:hidden">
          {quickLinks.map(({ label, path, icon: Icon }) => (
            <Link key={path} href={path}>
              <a className="dash-focus flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-[10px] border border-[var(--dash-line)] bg-[var(--dash-surface)] p-2 transition-colors hover:border-[var(--dash-violet)]">
                <Icon aria-hidden className="h-5 w-5 text-[var(--dash-violet)]" />
                <span className="text-[11px] font-medium text-[var(--dash-ink)]">{label}</span>
              </a>
            </Link>
          ))}
        </nav>

        <DashboardOverviewWidget />

        {/* Dashboard modules — two columns on desktop, one full-width column on mobile */}
        {isMobile ? (
          <>
            <div className="mb-2 flex justify-end">
              <button
                type="button"
                onClick={() => setReorderMode((on) => !on)}
                aria-pressed={reorderMode}
                data-testid="reorder-widgets-toggle"
                className="dash-focus inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--dash-line)] bg-[var(--dash-surface)] px-3 text-xs font-semibold text-[var(--dash-ink)]"
              >
                <GripVertical aria-hidden className="h-4 w-4 text-[var(--dash-violet)]" />
                {reorderMode ? "Done" : "Reorder widgets"}
              </button>
            </div>
            <div className="dash-modules">
              {dashWidgetOrder.map((key, i) => (
                <div key={key} data-dash-widget={key}>
                  {reorderMode && (
                    <div
                      data-testid={`reorder-bar-${key}`}
                      className="mb-1.5 flex items-center justify-between gap-2 rounded-[10px] border border-[var(--dash-violet)] bg-[var(--dash-violet-soft)] py-1 pl-3 pr-1"
                    >
                      <span className="min-w-0 truncate text-xs font-semibold text-[var(--dash-ink)]">{DASH_WIDGET_LABELS[key]}</span>
                      <div className="flex shrink-0 gap-1.5">
                        {([[-1, "up", ChevronUp], [1, "down", ChevronDown]] as const).map(([delta, name, Icon]) => (
                          <button
                            key={name}
                            type="button"
                            aria-label={`Move ${DASH_WIDGET_LABELS[key]} ${name}`}
                            disabled={i + delta < 0 || i + delta >= dashWidgetOrder.length}
                            onClick={() => nudgeDashWidget(i, delta)}
                            className="dash-focus grid h-11 w-11 place-items-center rounded-lg border border-[var(--dash-line)] bg-[var(--dash-surface)] text-[var(--dash-ink)] disabled:opacity-30"
                          >
                            <Icon aria-hidden className="h-5 w-5" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className={key === "tasks" || key === "schedule" ? "" : "min-h-[340px]"}>{renderDashWidget(key, i)}</div>
                </div>
              ))}
            </div>
          </>
        ) : (
          /* Desktop: resizable module grid */
          <div className="min-h-[620px]" style={{ height: 'calc(100vh - 340px)' }}>
            <ResizablePanelGroup
              ref={verticalGroup}
              onLayout={handleGridResized}
              direction="vertical"
              autoSaveId="dashboard-grid-vertical"
              className="h-full rounded-lg"
            >
                  {/* Top Row */}
                  <ResizablePanel defaultSize={50} minSize={25}>
                    <ResizablePanelGroup
                      ref={topGroup}
                      onLayout={handleGridResized}
                      direction="horizontal"
                      autoSaveId="dashboard-grid-top"
                    >
                      {/* Top Left */}
                      <ResizablePanel defaultSize={50} minSize={20}>
                        {renderDashWidget(dashWidgetOrder[0], 0)}
                      </ResizablePanel>

                      <ResizableHandle className="bg-[var(--dash-line)] transition-colors hover:bg-[var(--dash-violet)] data-[resize-handle-active]:bg-[var(--dash-violet)]" />

                      {/* Top Right */}
                      <ResizablePanel defaultSize={50} minSize={20}>
                        {renderDashWidget(dashWidgetOrder[1], 1)}
                      </ResizablePanel>
                    </ResizablePanelGroup>
                  </ResizablePanel>

                  <ResizableHandle className="bg-[var(--dash-line)] transition-colors hover:bg-[var(--dash-violet)] data-[resize-handle-active]:bg-[var(--dash-violet)]" />

                  {/* Bottom Row */}
                  <ResizablePanel defaultSize={50} minSize={25}>
                    <ResizablePanelGroup
                      ref={bottomGroup}
                      onLayout={handleGridResized}
                      direction="horizontal"
                      autoSaveId="dashboard-grid-bottom"
                    >
                      {/* Bottom Left */}
                      <ResizablePanel defaultSize={50} minSize={20}>
                        {renderDashWidget(dashWidgetOrder[2], 2)}
                      </ResizablePanel>

                      <ResizableHandle className="bg-[var(--dash-line)] transition-colors hover:bg-[var(--dash-violet)] data-[resize-handle-active]:bg-[var(--dash-violet)]" />

                      {/* Bottom Right */}
                      <ResizablePanel defaultSize={50} minSize={20}>
                        {renderDashWidget(dashWidgetOrder[3], 3)}
                      </ResizablePanel>
                    </ResizablePanelGroup>
                  </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        )}
      </main>
    </div>
  );
}
