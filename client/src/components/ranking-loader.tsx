import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";

const STEPS = ["Reading your quests", "Weighing deadlines and importance", "Picking your top priorities"];

// Shown while the top quests are being ranked: a spinning ring around a pulsing spark, a cycling status line and shimmering placeholder rows.
export function RankingLoader({ compact = false }: { compact?: boolean }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setStep(current => (current + 1) % STEPS.length), 1800);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className={`rank-loader ${compact ? "py-3" : "py-6"}`} role="status" aria-live="polite" data-testid="ranking-loader">
      <div className="rank-loader-wheel" aria-hidden="true">
        <span className="rank-loader-ring" />
        <span className="rank-loader-ring inner" />
        <span className="rank-loader-orbit"><i /></span>
        <Sparkles className="rank-loader-spark" size={compact ? 16 : 20} />
      </div>
      <p className="rank-loader-title">Ranking your most important quests…</p>
      <p className="rank-loader-step" key={step}>{STEPS[step]}</p>
      <div className="rank-loader-rows" aria-hidden="true"><i /><i /><i /></div>
    </div>
  );
}
