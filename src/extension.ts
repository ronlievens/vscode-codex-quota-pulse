import * as vscode from "vscode";
import { QuotaService, type Quota } from "./quotaService";
import { status } from "./statusBar";
import { quotaMenu } from "./quotaMenu";

export function activate(context: vscode.ExtensionContext) {
    const id = "codexQuotaPulse";
    const config = () => vscode.workspace.getConfiguration(id);
    const log = vscode.window.createOutputChannel("Codex Quota Pulse", {
        log: true,
    });
    const bar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100,
    );
    bar.name = "Codex Quota Pulse";
    bar.command = id + ".showTooltip";

    const service = new QuotaService();
    let quota: Quota | undefined,
        failed = false,
        isRefreshing = false;
    let controller = new AbortController();
    let poll: NodeJS.Timeout,
        refill: NodeJS.Timeout | undefined,
        lastReset = 0;

    function render() {
        const view = quota
            ? status(quota)
            : {
                  text: "$(codex-logo) " + (failed ? "Unavailable" : "…"),
                  background: undefined,
              };
        if (bar.text !== view.text) bar.text = view.text;
        if (bar.backgroundColor?.id !== view.background) {
            bar.backgroundColor = view.background
                ? new vscode.ThemeColor(view.background)
                : undefined;
        }
        const { tooltip } = menu();
        if (typeof bar.tooltip === "string" || bar.tooltip?.value !== tooltip.value) {
            bar.tooltip = tooltip;
        }
    }

    function menu() {
        return quotaMenu(
            quota,
            failed,
            config().get<string>("timeFormat", "24h") === "12h",
        );
    }

    function scheduleReset() {
        clearTimeout(refill);
        if (!quota) return;
        const next = [quota.short, quota.week]
            .filter((l) => !l.remaining && l.reset && l.reset > lastReset)
            .map((l) => l.reset!)
            .sort((a, b) => a - b)[0];
        if (!next || next - Date.now() > 2147483647) return;
        refill = setTimeout(
            () => {
                lastReset = next;
                if (isRefreshing) {
                    controller.abort();
                    controller = new AbortController();
                    isRefreshing = false;
                }
                void refresh();
            },
            Math.max(0, next - Date.now()),
        );
    }

    async function refresh() {
        if (isRefreshing) return;
        isRefreshing = true;
        const cfg = config(),
            signal = controller.signal;
        try {
            const value = await service.read(
                cfg.get("codexExecutablePath", ""),
                signal,
            );
            if (signal.aborted) return;
            quota = value;
            failed = false;
            log.info("Received both quota windows.");
        } catch (e) {
            if (signal.aborted) return;
            failed = true;
            log.error(
                e instanceof Error && e.message === "path"
                    ? "Codex executable not found. Set an absolute executable path."
                    : "Quota read failed. Check codex login status and app-server compatibility.",
            );
        } finally {
            if (!signal.aborted) {
                isRefreshing = false;
                render();
                scheduleReset();
            }
        }
    }
    function updateInterval() {
        clearInterval(poll);
        const seconds = config().get<number>("refreshIntervalSeconds", 5);
        poll = setInterval(refresh, Math.min(2147483647, Math.max(1, seconds) * 1000));
    }
    function start() {
        clearTimeout(refill);
        controller.abort();
        controller = new AbortController();
        quota = undefined;
        isRefreshing = failed = false;
        lastReset = 0;
        updateInterval();
        void refresh();
    }
    const ui = setInterval(render, 30000);
    const command = (name: string, run: () => unknown) =>
        vscode.commands.registerCommand(id + "." + name, run);
    context.subscriptions.push(
        log,
        bar,
        command("showTooltip", () =>
            vscode.commands.executeCommand("workbench.action.showHover"),
        ),
        command("showDetails", () => menu().show()),
        command("refresh", refresh),
        command("openSettings", () =>
            vscode.commands.executeCommand(
                "workbench.action.openSettings",
                "@ext:" + context.extension.id,
            ),
        ),
        command("showLogs", () => log.show()),
        vscode.window.onDidChangeActiveColorTheme(() => render()),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration(id + ".refreshIntervalSeconds")) updateInterval();
            if (e.affectsConfiguration(id + ".codexExecutablePath")) start();
            else if (e.affectsConfiguration(id + ".timeFormat")) render();
        }),
        {
            dispose() {
                controller.abort();
                clearInterval(ui);
                clearInterval(poll);
                clearTimeout(refill);
            },
        },
    );
    render();
    start();
    bar.show();
}
