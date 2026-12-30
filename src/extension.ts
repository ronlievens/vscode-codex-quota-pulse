import * as vscode from "vscode";
import { QuotaService, type Limit, type Quota } from "./quotaService";
import { status } from "./statusBar";
import { displayedUsage, planTitle, quotaMenu } from "./quotaMenu";

export function activate(context: vscode.ExtensionContext) {
    const id = "codexQuotaPulse";
    const config = () => vscode.workspace.getConfiguration(id);
    const readPath = () => config().inspect<string>("codexExecutablePath")?.globalValue ?? "";
    let executablePath = readPath();
    const log = vscode.window.createOutputChannel("Codex Quota Pulse", {
        log: true,
    });
    const bar = vscode.window.createStatusBarItem(
        vscode.StatusBarAlignment.Right,
        100,
    );
    bar.name = "Codex Quota Pulse";
    bar.command = id + ".showTooltip";

    const service = new QuotaService(() => {
        quota = undefined;
        lastReset = 0;
        scheduleReset();
        render();
    }, context.extension.packageJSON.version);
    let quota: Quota | undefined,
        failed = false,
        isRefreshing = false;
    let controller = new AbortController();
    let idle: NodeJS.Timeout | undefined;
    function scheduleIdleClose() {
        clearTimeout(idle);
        idle = undefined;
        if (focused || isRefreshing) return;
        idle = setTimeout(() => {
            idle = undefined;
            if (focused || isRefreshing) return;
            // Close the stdio session while retaining the last displayed quota.
            controller.abort();
            controller = new AbortController();
        }, 300000);
    }
    let focused = vscode.window.state.focused;
    let poll: NodeJS.Timeout | undefined,
        refill: NodeJS.Timeout | undefined,
        lastReset = 0;
    let scheduledReset = 0, clockOffset = 0;

    const loadingView = { text: "$(codex-logo) …", background: undefined };
    const unavailableView = { text: "$(codex-logo) Unavailable", background: undefined };

    function render() {
        const sameValues = previous?.short.remaining === quota?.short.remaining &&
            previous?.week.remaining === quota?.week.remaining;
        const previousMenu = cached;
        const { tooltip } = menu();
        // Only countdowns change independently of the visible quota data.
        if (sameValues && previousMenu === cached && quota?.short.remaining && quota.week.remaining) return;
        const view = quota ? status(quota) : failed ? unavailableView : loadingView;
        if (bar.text !== view.text) bar.text = view.text;
        if (bar.backgroundColor?.id !== view.background) {
            bar.backgroundColor = view.background
                ? new vscode.ThemeColor(view.background)
                : undefined;
        }
        if (typeof bar.tooltip === "string" || bar.tooltip?.value !== tooltip.value) {
            bar.tooltip = tooltip;
        }
    }

    let cached: ReturnType<typeof quotaMenu> | undefined;
    let previousTitle = planTitle();
    let previous: Quota | undefined;
    let previousFailure = false, previousFormat = false;
    let shortOffset: number | undefined, weekOffset: number | undefined;
    const readFormat = () => config().get<string>("timeFormat", "24h") === "12h";
    let use12Hour = readFormat();
    const resetDate = new Date();
    function offsetAt(reset?: number) {
        if (!reset) return reset;
        resetDate.setTime(reset);
        return resetDate.getTimezoneOffset();
    }
    function sameLimit(a?: Limit, b?: Limit) {
        if (!a || !b) return a === b;
        return a.reset === b.reset && (a.remaining === b.remaining ||
            displayedUsage(a.remaining) === displayedUsage(b.remaining));
    }
    function menu() {
        const short = quota?.short, week = quota?.week;
        const first = offsetAt(short?.reset);
        const second = offsetAt(week?.reset);
        const title = previous?.plan === quota?.plan ? previousTitle : planTitle(quota?.plan);
        const formatChanged = use12Hour !== previousFormat && (short?.reset || week?.reset);
        if (!cached || failed !== previousFailure || formatChanged ||
            shortOffset !== first || weekOffset !== second ||
            previousTitle !== title ||
            !sameLimit(previous?.short, short) || !sameLimit(previous?.week, week)) {
            previousTitle = title;
            cached = quotaMenu(quota, title, failed, use12Hour, { short: first, week: second });
            previousFailure = failed;
            previousFormat = use12Hour;
            shortOffset = first;
            weekOffset = second;
        }
        previous = quota;
        return cached;
    }

    function eligibleReset(limit: Limit) {
        return !limit.remaining && limit.reset && limit.reset > lastReset ? limit.reset : Infinity;
    }

    function scheduleReset() {
        const next = focused && quota ? Math.min(eligibleReset(quota.short), eligibleReset(quota.week)) : Infinity;
        if (next === Infinity) {
            clearTimeout(refill);
            refill = undefined;
            return;
        }
        const offset = Date.now() - performance.now();
        if (refill && next === scheduledReset && Math.abs(offset - clockOffset) < 2) return;
        clearTimeout(refill);
        refill = undefined;
        if (next - Date.now() > 2147483647) return;
        scheduledReset = next;
        clockOffset = offset;
        refill = setTimeout(
            () => {
                refill = undefined;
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

    let lastStatus: "ok" | "path" | "cli" | undefined;
    async function refresh(manual = false) {
        if ((!focused && !manual) || !vscode.workspace.isTrusted || isRefreshing) return;
        isRefreshing = true;
        if (!focused) clearTimeout(idle);
        const signal = controller.signal;
        let needsRender = true;
        try {
            const value = await service.read(executablePath, signal, manual);
            if (signal.aborted) return;
            quota = value;
            failed = false;
            if (lastStatus !== "ok") log.info("Received both quota windows.");
            lastStatus = "ok";
        } catch (e) {
            if (signal.aborted) return;
            failed = true;
            const reason = e instanceof Error && e.message === "path" ? "path" : "cli";
            if (lastStatus === reason) {
                needsRender = presentationChanged() || (!quota && bar.text !== unavailableView.text);
                return;
            }
            lastStatus = reason;
            log.error(
                reason === "path"
                    ? "Codex executable not found. Set an absolute executable path."
                    : "Quota read failed. Check codex login status and app-server compatibility.",
            );
        } finally {
            if (!signal.aborted) {
                isRefreshing = false;
                if (needsRender) render();
                updateUiTimer();
                if (!focused) scheduleIdleClose();
                scheduleReset();
            }
        }
    }
    function updateInterval() {
        clearInterval(poll);
        poll = undefined;
        if (!focused) return;
        const seconds = config().get<number>("refreshIntervalSeconds", 5);
        poll = setInterval(refresh, Math.min(2147483647, (Number.isFinite(seconds) ? Math.max(1, seconds) : 5) * 1000));
    }
    function start() {
        clearTimeout(idle);
        clearTimeout(refill);
        refill = undefined;
        controller.abort();
        controller = new AbortController();
        lastStatus = undefined;
        quota = undefined;
        isRefreshing = failed = false;
        lastReset = 0;
        updateInterval();
        updateUiTimer();
        void refresh();
    }
    let ui: NodeJS.Timeout | undefined;
    function updateUiTimer() {
        // Keep visible countdowns and local reset times current even when unfocused.
        if (quota?.short.reset || quota?.week.reset || previous !== quota) {
            ui ??= setInterval(updateUi, 30000);
        } else {
            clearInterval(ui);
            ui = undefined;
        }
    }
    function presentationChanged() {
        return previous !== quota || previousFailure !== failed ||
            (!!quota && ((!quota.short.remaining && !!quota.short.reset) ||
                (!quota.week.remaining && !!quota.week.reset) ||
                shortOffset !== offsetAt(quota.short.reset) ||
                weekOffset !== offsetAt(quota.week.reset)));
    }
    function updateUi() {
        if (presentationChanged()) render();
        updateUiTimer();
    }
    const command = (name: string, run: () => unknown) =>
        vscode.commands.registerCommand(id + "." + name, run);
    context.subscriptions.push(
        log,
        bar,
        service,
        command("showTooltip", () =>
            vscode.commands.executeCommand("workbench.action.showHover"),
        ),
        command("showDetails", () => menu().show()),
        command("refresh", () => refresh(true)),
        command("openSettings", () =>
            vscode.commands.executeCommand(
                "workbench.action.openSettings",
                "@ext:" + context.extension.id,
            ),
        ),
        command("showLogs", () => log.show()),
        vscode.window.onDidChangeWindowState(state => {
            if (focused === state.focused) return;
            focused = state.focused;
            scheduleIdleClose();
            updateUiTimer();
            updateInterval();
            if (focused) void refresh();
            else scheduleReset();
        }),
        vscode.window.onDidChangeActiveColorTheme(() => render()),
        vscode.workspace.onDidChangeConfiguration((e) => {
            if (e.affectsConfiguration(id + ".refreshIntervalSeconds")) updateInterval();
            if (e.affectsConfiguration(id + ".codexExecutablePath")) {
                const nextPath = readPath();
                if (nextPath !== executablePath) {
                    executablePath = nextPath;
                    start();
                } else {
                    void refresh();
                }
            }
            if (e.affectsConfiguration(id + ".timeFormat")) {
                use12Hour = readFormat();
                render();
            }
        }),
        {
            dispose() {
                clearTimeout(idle);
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
