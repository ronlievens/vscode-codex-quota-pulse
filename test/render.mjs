import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { runInNewContext } from "node:vm";

test("stable polls reuse the tooltip and reset timer, auth changes clear both", async () => {
    const { outputFiles } = await build({
        entryPoints: ["src/extension.ts"], platform: "node", bundle: true,
        external: ["vscode", "./quotaService"], write: false,
    });
    let invalidate, refresh, timers = 0, menus = 0;
    let dateFormats = 0, offsetReads = 0;
    let ui, uiTimers = 0, offset = 0, remaining = 0;
    let focus, tick, reads = 0, polls = 0, manual;
    let change, format = "24h", formatReads = 0;
    let pathReads = 0, path = "", lastPath, signal, idle, fail = false;
    const now = Date.now();
    const bar = { show() {} };
    const vscode = {
        workspace: {
            isTrusted: true, onDidChangeConfiguration(fn) { change = fn; },
            getConfiguration: () => ({ get(key, fallback) {
                if (key !== "timeFormat") return fallback;
                formatReads++;
                return format;
            }, inspect() { pathReads++; return { globalValue: path }; } }),
        },
        window: {
            state: { focused: true },
            onDidChangeWindowState(fn) { focus = fn; },
            createOutputChannel: () => ({ info() {}, error() {} }),
            createStatusBarItem: () => bar, onDidChangeActiveColorTheme() {},
        },
        StatusBarAlignment: { Right: 1 },
        ThemeColor: class { constructor(id) { this.id = id; } },
        MarkdownString: class {
            constructor() { menus++; this.value = ""; }
            appendText(s) { this.value += s; }
            appendMarkdown(s) { this.value += s; }
            appendCodeblock(s) { this.value += s; }
        },
        commands: { registerCommand(name, fn) {
            if (name.endsWith(".refresh")) refresh = fn;
        } },
    };
    class QuotaService {
        constructor(fn) { invalidate = fn; }
        async read(_path, _signal, force) {
            lastPath = _path;
            signal = _signal;
            if (fail) throw Error("cli");
            reads++;
            manual = force;
            return { plan: reads % 2 ? "Plus" : "codex_plus", short: { remaining, reset: now + 3600000 },
                week: { remaining: 90 }, updated: Date.now() };
        }
    }
    const module = {};
    runInNewContext(outputFiles[0].text, {
        module, require: id => id === "vscode" ? vscode : { QuotaService },
        Date: class extends Date {
            getTimezoneOffset() { offsetReads++; return offset; }
            toLocaleDateString(...args) {
                dateFormats++;
                return super.toLocaleDateString(...args);
            }
        },
        AbortController, performance: { now: () => Date.now() - now },
        setInterval(fn, ms) {
            if (ms === 5000) { polls++; tick = fn; }
            else { assert.equal(ms, 30000); ui = fn; uiTimers++; }
            return ms;
        },
        setTimeout(fn, ms) {
            if (ms === 300000) return idle = fn;
            return ++timers;
        },
        clearTimeout(handle) { if (handle === idle) idle = undefined; },
        clearInterval(ms) { if (ms === 5000) polls--; if (ms === 30000) uiTimers--; },
    });
    module.exports.activate({ subscriptions: [], extension: { packageJSON: { version: "1.2.3" } } });
    await new Promise(resolve => setImmediate(resolve));
    const tooltip = bar.tooltip;
    assert.equal(offsetReads, 1);
    assert.match(tooltip.value, /Codex Plus/);
    assert.match(tooltip.value, /5-Hour Limit[\s\S]*\n\n---\n\n\*\*7-Day Limit/);
    await refresh();
    assert.equal(menus, 2);
    assert.equal(bar.tooltip, tooltip);
    assert.equal(timers, 1);
    assert.equal(formatReads, 1);
    assert.equal(dateFormats, 1);
    format = "12h";
    change({ affectsConfiguration: key => key.endsWith(".timeFormat") });
    assert.match(bar.tooltip.value, /[AP]M/);
    assert.equal(formatReads, 2);
    assert.equal(dateFormats, 2);
    invalidate();
    assert.doesNotMatch(bar.tooltip.value, /Codex Plus/);
    assert.equal(bar.text, "$(codex-logo) …");
    await refresh();
    assert.equal(timers, 2);
    const before = reads;
    focus({ focused: false });
    assert.equal(polls, 0);
    await tick();
    assert.equal(reads, before);
    await refresh();
    assert.equal(manual, true);
    focus({ focused: true });
    assert.equal(idle, undefined);
    assert.equal(polls, 1);
    assert.equal(reads, before + 2);
    assert.equal(manual, false);
    await new Promise(resolve => setImmediate(resolve));
    remaining = 50;
    await tick();
    const stable = menus;
    ui();
    assert.equal(menus, stable);
    remaining = 50.001;
    await tick();
    assert.equal(menus, stable);
    assert.match(bar.text, /50\.001%/);
    assert.equal(dateFormats, 2);
    offset = 60;
    ui();
    assert.equal(menus, stable + 1);
    assert.equal(dateFormats, 3);
    focus({ focused: false });
    assert.equal(uiTimers, 1);
    invalidate();
    ui();
    assert.equal(uiTimers, 0);
    focus({ focused: true });
    assert.equal(uiTimers, 0);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(uiTimers, 1);
    assert.equal(pathReads, 1);
    focus({ focused: false });
    const saved = bar.tooltip;
    idle();
    assert.equal(signal.aborted, true);
    assert.equal(bar.tooltip, saved);
    focus({ focused: true });
    assert.equal(signal.aborted, false);
    await new Promise(resolve => setImmediate(resolve));
    const activeSignal = signal;
    change({ affectsConfiguration: key => key.endsWith(".codexExecutablePath") });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(signal, activeSignal);
    assert.equal(activeSignal.aborted, false);
    path = "/opt/bin/codex";
    fail = true;
    change({ affectsConfiguration: key => key.endsWith(".codexExecutablePath") });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(lastPath, path);
    assert.equal(uiTimers, 0);
    const unavailable = bar.tooltip;
    await tick();
    assert.equal(bar.tooltip, unavailable);
    assert.equal(bar.text, "$(codex-logo) Unavailable");
    assert.equal(pathReads, 3);
    fail = false;
    await tick();
    assert.equal(uiTimers, 1);
    assert.match(bar.tooltip.value, /Codex Plus/);
    fail = true;
    await tick();
    const stale = bar.tooltip;
    assert.match(stale.value, /Showing last known usage/);
    const beforeFailure = menus;
    await tick();
    assert.equal(bar.tooltip, stale);
    assert.equal(menus, beforeFailure);
    offset += 60;
    await tick();
    assert.equal(menus, beforeFailure + 1);
    assert.match(bar.text, /50\.001%/);
});
