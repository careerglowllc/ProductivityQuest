import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReminderNudgeToast } from "./reminder-nudge";

test("the reminder toast shows the reminder's name and a close button", () => {
  const html = renderToStaticMarkup(<ReminderNudgeToast reminder={{ id: 1, title: "Good Posture", emoji: "🧘" }} onClose={() => {}} />);
  assert.ok(html.includes("🧘 Good Posture") && html.includes(">Reminder<"));
  assert.ok(html.includes('aria-label="Close reminder"') && html.includes('role="status"') && html.includes('aria-live="polite"'));
  assert.ok(html.includes('data-testid="reminder-nudge"'));
  const plain = renderToStaticMarkup(<ReminderNudgeToast reminder={{ id: 2, title: "Caloric Goals" }} onClose={() => {}} />);
  assert.ok(plain.includes(">Caloric Goals<"), "no emoji, no stray space");
});
