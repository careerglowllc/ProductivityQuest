import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFocusActions, useFocusPlacement } from "./use-smart-focus";
import { useFocusHold } from "./focus-hold";
import { feedbackLabel, feedbackPlaceholder, focusActionOptions } from "./feedback-actions";
import type { FocusAction } from "@shared/smart-focus-ai";
import "./smart-focus.css";

export function FocusFeedbackDialog({ taskId, taskTitle, open, onOpenChange }: {
  taskId: number; taskTitle: string; open: boolean; onOpenChange: (open: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [action, setAction] = useState<FocusAction | null>(null);
  const inFocus = useFocusPlacement(taskId);
  const { feedback } = useFocusActions();
  useFocusHold(open);
  // A reason is optional once you pick what should happen to the quest; without a choice it is the whole preference.
  const valid = text.length <= 3000 && (action !== null || text.trim().length >= 1);
  return (
    <Dialog open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) { setText(""); setAction(null); } }}>
      <DialogContent className="sf-dialog sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Help Smart Focus understand you</DialogTitle>
          <DialogDescription className="sf-muted">Feedback for “{taskTitle}”. Choose what should happen to it, and add why if you like, so Smart Focus can learn from it.</DialogDescription>
        </DialogHeader>
        {/* Saving and re-ranking carry on in the background (see useFocusActions), so the dialog closes on submit. */}
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          feedback.mutate({ taskId, text: text.trim(), ...(action ? { action, ...(inFocus !== undefined ? { inFocus } : {}) } : {}) });
          onOpenChange(false);
        }}>
            <label htmlFor={`focus-feedback-${taskId}`} className="text-sm font-medium">{feedbackLabel(action)}</label>
            <Textarea id={`focus-feedback-${taskId}`} className="sf-textarea min-h-32" value={text} maxLength={3000} required={action === null} onChange={(event) => setText(event.target.value)} placeholder={feedbackPlaceholder(action, inFocus)} />
            <div className="flex justify-between gap-3 text-xs sf-muted"><span>{action ? "Optional, up to 3,000 characters." : "1–3,000 characters."} Stored privately on your account.</span><span>{text.length}/3000</span></div>
            <div role="group" aria-label="What should happen to this quest" data-testid="focus-actions" className="space-y-2">
              {inFocus !== undefined && <p className="text-xs sf-muted">Right now this quest is {inFocus ? "in" : "not in"} your Smart Focus list.</p>}
              <div className="flex flex-wrap gap-2">
                {focusActionOptions(inFocus).map((option) => {
                  const selected = action === option.action;
                  return (
                    <Button key={option.action} type="button" variant="outline" size="sm" data-focus-action={option.action}
                      aria-pressed={selected} title={option.hint} disabled={option.disabled}
                      className={`sf-button h-auto whitespace-normal text-left text-xs ${selected ? "border-[var(--dash-violet)] bg-[var(--dash-violet-soft)] font-semibold ring-1 ring-[var(--dash-violet)]" : ""}`}
                      onClick={() => setAction(selected ? null : option.action)}>
                      {option.label}
                    </Button>
                  );
                })}
              </div>
              <p className="text-xs sf-muted">{action ? "Adding why is optional, but it teaches Smart Focus. Click the choice again to unselect it." : "Optional: pick one, or just write a preference."}</p>
            </div>
            <p className="text-xs sf-muted">If Smart Focus is enabled, relevant quest content and your preferences are sent to OpenAI. You can save feedback while it is off.</p>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" className="sf-button" onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button type="submit" className="sf-primary" disabled={!valid}>Submit</Button>
            </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
