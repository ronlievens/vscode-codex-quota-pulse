import * as vscode from "vscode";
import type { Limit, Quota } from "./quotaService";

function image(svg: string, alt = "") {
    return `![${alt}](data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")})`;
}

const padding = 12;
const sliders = panel(16, padding + 16, `<svg y="${padding}" width="16" height="16"
    stroke="#999" stroke-width="1.4" stroke-linecap="round" fill="none">
    <path d="M1 3h2m4 0h8M1 8h8m4 0h2M1 13h3m4 0h7"/>
    <circle cx="5" cy="3" r="1.8"/><circle cx="11" cy="8" r="1.8"/><circle cx="6" cy="13" r="1.8"/>
</svg>`, "Open Settings");

// Keep vertical gaps inside SVGs so Markdown paragraph margins cannot expand them.
function panel(width: number, height: number, content: string, alt = "") {
    const kind = vscode.window.activeColorTheme.kind;
    const light = kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight;
    return image(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"
        font-family="system-ui, sans-serif" font-size="13" fill="${light ? "#242424" : "#eee"}">
        ${content}</svg>`, alt);
}

function quotaBlock(label: string, reset: string, used: number) {
    // 16px title row, 4px gap, 24px usage row, 6px gap, 4px bar.
    return `<text y="13" font-weight="600">${label}</text>
        <text x="280" y="13" text-anchor="end" opacity=".75">${reset}</text>
        <text y="39" font-size="20" font-weight="600">${used}%<tspan dx="5"
            font-size="12" font-weight="400" opacity=".75">used</tspan></text>
        <rect y="50" width="280" height="4" rx="2" fill="#888" opacity=".35"/>
        <rect y="50" width="${(280 * used) / 100}" height="4" rx="2" fill="#3794ff"/>`;
}

function resetTime(limit: Limit, use12Hour: boolean) {
    if (!limit.reset) return "Reset time unavailable";
    const date = new Date(limit.reset);
    const day = date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const time = date.toLocaleTimeString("en-US", {
        hour: use12Hour ? "numeric" : "2-digit",
        minute: "2-digit",
        hourCycle: use12Hour ? "h12" : "h23",
    }).replace(/\s+/g, " ");
    return `Resets ${day} at ${time}`;
}

export function quotaMenu(
    quota: Quota | undefined,
    failed: boolean,
    use12Hour = false,
) {
    const plan = quota?.plan?.replace(/^codex[ _-]+/i, "");
    const title = plan && !/^unknown$/i.test(plan)
        ? "Codex " + plan.replace(/[_-]+/g, " ").replace(/\b\w/g, c => c.toUpperCase())
        : "Codex";
    const settings = "codexQuotaPulse.openSettings";
    const tooltip = new vscode.MarkdownString("", true);
    tooltip.supportHtml = true;
    tooltip.isTrusted = { enabledCommands: [settings] };
    const side = panel(padding, 1, "");
    const escapedTitle = title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const heading = panel(280 - 16, padding + 16,
        `<text y="${padding + 8}" dominant-baseline="central" font-weight="600">${escapedTitle}</text>`, "Codex");
    tooltip.appendMarkdown(`${side}${heading}[${sliders}](command:${settings} "Open Settings")${side}<br>`);

    let body = '<rect y="8" width="280" height="1" fill="#808080" opacity=".25"/>';
    let y = 8 + 1;
    const descriptions: string[] = [];
    const details: string[] = [];
    function addLimit(label: string, limit: Limit) {
        const used = Number((100 - limit.remaining).toFixed(2));
        const reset = resetTime(limit, use12Hour);
        y += details.length ? 16 : 10;
        body += `<g transform="translate(0 ${y})">${quotaBlock(label, reset, used)}</g>`;
        y += 54;
        descriptions.push(`${label} · ${reset} · ${used}% used`);
        details.push(`${label} · ${used}% used · ${reset}`);
    }
    if (quota) {
        addLimit("5-Hour Limit", quota.short);
        addLimit("7-Day Limit", quota.week);
    }
    const message = failed
        ? quota ? "Refresh failed. Showing last known usage." : "Quota unavailable."
        : "";
    if (message) {
        y += 10;
        body += `<text y="${y + 13}">${message}</text>`;
        y += 16;
        descriptions.push(message);
    }
    tooltip.appendMarkdown(side + panel(280, y + padding, body, descriptions.join(" · ")) + side);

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
