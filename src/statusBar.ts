import type { Quota, Limit } from "./quotaService";
function countdown(limit: Limit, now: number) {
    if (!limit.reset) return "0%";
    const minutes = Math.max(0, Math.ceil((limit.reset - now) / 60000));
    return [Math.floor(minutes / 60), minutes % 60]
        .map((n) => String(n).padStart(2, "0"))
        .join(":");
}
export function status(q: Quota, now = Date.now()) {
    const { short, week } = q;
    const logo = "$(codex-logo) ";
    if (!week.remaining)
        return {
            text: logo + "7d " + countdown(week, now),
            background: "statusBarItem.errorBackground",
        };
    return {
        text:
            logo +
            "5h " +
            (short.remaining ? short.remaining + "%" : countdown(short, now)) +
            " - 7d " +
            week.remaining +
            "%",
        background: short.remaining
            ? undefined
            : "statusBarItem.warningBackground",
    };
}
