import * as vscode from "vscode";
import type { Limit, Quota } from "./quotaService";

export function displayedUsage(remaining: number) {
    return Number((100 - remaining).toFixed(2));
}

type ResetLabel = { reset: number; offset: number; use12Hour: boolean; text: string };
const resetLabels: Partial<Record<"short" | "week", ResetLabel>> = {};

function resetTime(slot: "short" | "week", limit: Limit, use12Hour: boolean, offset?: number) {
    if (!limit.reset || offset === undefined) return "Reset time unavailable";
    const cached = resetLabels[slot];
    if (cached?.reset === limit.reset && cached.offset === offset && cached.use12Hour === use12Hour)
        return cached.text;
    const date = new Date(limit.reset);
    const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const time = date.toLocaleTimeString("en-US", {
        hour: use12Hour ? "numeric" : "2-digit",
        minute: "2-digit",
        hourCycle: use12Hour ? "h12" : "h23",
    }).replace(/\s+/g, " ");
    const text = `Resets ${day} at ${time}`;
    resetLabels[slot] = { reset: limit.reset, offset, use12Hour, text };
    return text;
}

export function planTitle(raw?: string) {
    const plan = raw?.replace(/^codex[ _-]+/i, "");
    return plan && !/^unknown$/i.test(plan)
        ? "Codex " + plan.replace(/[_-]+/g, " ").replace(/\b\w/g, c => c.toUpperCase())
        : "Codex";
}

export function quotaMenu(
    quota: Quota | undefined,
    title: string,
    failed: boolean,
    use12Hour: boolean,
    offsets: Record<"short" | "week", number | undefined>,
) {
    const settings = "codexQuotaPulse.openSettings";
    const tooltip = new vscode.MarkdownString("", true);
    tooltip.appendMarkdown("**");
    tooltip.appendText(title);
    tooltip.appendMarkdown(`**\n\n---\n\n`);

    const details: string[] = [];
    function addLimit(slot: "short" | "week", label: string, limit: Limit) {
        const used = displayedUsage(limit.remaining);
        const reset = resetTime(slot, limit, use12Hour, offsets[slot]);
        const filled = Math.max(0, Math.min(20, Math.round(used / 5)));
        const bar = "█".repeat(filled) + "░".repeat(20 - filled);
        tooltip.appendMarkdown(`**${label}** · ${used}% used  \n`);
        tooltip.appendCodeblock(bar);
        tooltip.appendMarkdown(`\n${reset}\n\n`);
        details.push(`${label} · ${used}% used · ${reset}`);
    }
    if (quota) {
        addLimit("short", "5-Hour Limit", quota.short);
        tooltip.appendMarkdown("---\n\n");
        addLimit("week", "7-Day Limit", quota.week);
    }
    const message = failed
        ? quota ? "Refresh failed. Showing last known usage." : "Quota unavailable."
        : "";
    if (message) tooltip.appendMarkdown(`$(warning) ${message}`);

    async function show() {
        const action = await vscode.window.showQuickPick([
            { label: "$(refresh) Refresh Now", command: "codexQuotaPulse.refresh",
              description: details[0], detail: details[1] },
            { label: "$(settings-gear) Open Extension Settings", command: settings },
            { label: "$(output) Show Diagnostic Logs", command: "codexQuotaPulse.showLogs" },
        ], {
            title,
            placeHolder: message || "Choose an action",
        });
        if (action) await vscode.commands.executeCommand(action.command);
    }
    return { tooltip, show };
}
