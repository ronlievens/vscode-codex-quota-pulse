import type { Quota, Limit } from "./quotaService";
let cachedMinutes = -1, cachedCountdown = "";
function countdown(limit: Limit, now: number) {
    if (!limit.reset) return "0%";
    const minutes = Math.max(0, Math.ceil((limit.reset - now) / 60000));
    if (minutes === cachedMinutes) return cachedCountdown;
    cachedMinutes = minutes;
    cachedCountdown = [Math.floor(minutes / 60), minutes % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
    return cachedCountdown;
}
type View = { text: string; background?: string };
let lastCountdown: { week: number; time: string; view: View } | undefined;

export function status(q: Quota, now = Date.now()): View {
    const { short, week } = q;
    const logo = "$(codex-logo) ";
    if (short.remaining && week.remaining)
        return {
            text: logo + "5h " + short.remaining + "% - 7d " + week.remaining + "%",
            background: undefined,
        };

    // The displayed time and weekly percentage fully determine the countdown view.
    const time = countdown(week.remaining ? short : week, now);
    if (lastCountdown?.week === week.remaining && lastCountdown.time === time)
        return lastCountdown.view;
    const view = week.remaining
        ? {
              text: logo + "5h " + time + " - 7d " + week.remaining + "%",
              background: "statusBarItem.warningBackground",
          }
        : {
              text: logo + "7d " + time,
              background: "statusBarItem.errorBackground",
          };
    lastCountdown = { week: week.remaining, time, view };
    return view;
}
