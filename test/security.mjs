import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseQuota, QuotaService } from "../src/quotaService.ts";

test("workspace settings cannot select a CLI in restricted mode", () => {
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
    assert.equal(manifest.capabilities.untrustedWorkspaces.supported, false);
    assert.equal(manifest.contributes.configuration.properties[
        "codexQuotaPulse.codexExecutablePath"
    ].scope, "machine");
});

test("reject flags, relative paths and embedded NULs before launch", async () => {
    for (const path of ["--help", "../codex", "./-codex", "/bin/sh\0", 42]) {
        await assert.rejects(new QuotaService().read(path, new AbortController().signal), /^Error: path$/);
    }
});

test("tooltip plan labels exclude markup, commands and oversized values", () => {
    const window = { usedPercent: 12 };
    const plan = planType => parseQuota({
        rateLimits: { primary: window, secondary: window, planType },
    }).plan;
    for (const value of ["<script>alert(1)</script>", "[x](command:test)", "$(warning)", "a\nb", "x".repeat(129)])
        assert.equal(plan(value), undefined);
    assert.equal(plan("codex_pro"), "codex_pro");
});

import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";

import { delimiter, join } from "node:path";

test("CLI response limits and cleanup", {
    skip: process.platform === "win32",
    timeout: 10000,
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "quota-test-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const service = new QuotaService();
    const read = body => {
        const file = join(dir, "codex");
        writeFileSync(file, "#!/usr/bin/env node\n" + body, { mode: 0o700 });
        return service.read(file, new AbortController().signal);
    };
    const valid = `
        console.log("invalid JSON");
        console.log(JSON.stringify({ id: 0, result: {} }));
        const window = { usedPercent: 12 };
        console.log(JSON.stringify({ id: 1, result: {
            rateLimits: { primary: window, secondary: window }
        }}));
    `;
    assert.equal((await read(valid)).short.remaining, 88);
    for (const prefix of [
        'console.log(JSON.stringify({ id: 0, result: {}, error: null }));',
        'console.log(JSON.stringify({ id: 0, params: {}, result: {} }));',
        'console.log(JSON.stringify({ id: 0, result: [] }));',
        'console.log(JSON.stringify({ id: 0, result: { userAgent: "x".repeat(1025) } }));',
        'console.log(JSON.stringify({ id: 0, result: { userAgent: 1 } }));',
        'console.log(JSON.stringify({ id: 0, result: { userAgent: " " } }));',
        'console.log(JSON.stringify({ id: 0, jsonrpc: "1.0", result: {} }));',
        'process.stdout.write("0\\r".repeat(8193));',
        'process.stdout.write("x".repeat(1048577) + "\\n");',
        'process.stdout.write(("x".repeat(524288) + "\\n").repeat(9));',
    ]) {
        await assert.rejects(read(prefix + valid), /^Error: cli$/);
    }
    await assert.rejects(read(`
        process.on("SIGTERM", () => {});
        setTimeout(() => process.exit(), 6000);
        process.stdout.write("x".repeat(1048577));
    `), /^Error: cli$/);
    await new Promise(resolve => setTimeout(resolve, 2000));
    assert.equal(service.active.size, 0);
});

test("custom launchers reject writable parent directories", {
    skip: process.platform === "win32",
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "quota-test-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "codex");
    writeFileSync(file, "#!/bin/sh\nexit 1\n", { mode: 0o700 });
    chmodSync(dir, 0o720);
    await assert.rejects(new QuotaService().read(file, new AbortController().signal), /^Error: path$/);
});

test("reconnect rechecks earlier PATH candidates even when the search list is cached", {
    skip: process.platform === "win32", timeout: 8000,
}, async t => {
    const first = mkdtempSync(join(process.cwd(), "quota-first-"));
    const second = mkdtempSync(join(process.cwd(), "quota-second-"));
    const original = process.env.PATH;
    const service = new QuotaService();
    t.after(() => {
        service.dispose();
        process.env.PATH = original;
        for (const dir of [first, second]) rmSync(dir, { recursive: true, force: true });
    });
    process.env.PATH = [first, second].join(delimiter);
    const install = (dir, usedPercent) => writeFileSync(join(dir, "codex"), `#!${process.execPath}
        const limit = { usedPercent: ${usedPercent} };
        console.log(JSON.stringify({ id: 0, result: {} }));
        console.log(JSON.stringify({ id: 1, result: { rateLimits: { primary: limit, secondary: limit } } }));
        process.stdin.resume();
    `, { mode: 0o700 });
    const read = () => service.read("", new AbortController().signal);
    install(second, 20);
    assert.equal((await read()).short.remaining, 80);
    install(first, 10);
    assert.equal((await read()).short.remaining, 90);
});

test("missing CLI cache expires after 30 seconds and manual refresh bypasses it", {
    skip: process.platform === "win32", timeout: 8000,
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "quota-cache-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    let now = 0;
    t.mock.method(performance, "now", () => now);
    for (const manual of [true, false]) {
        const service = new QuotaService();
        const signal = new AbortController().signal;
        const file = join(dir, manual ? "manual" : "auto");
        const read = () => service.read(file, signal);
        try {
            await assert.rejects(read(), /^Error: path$/);
            writeFileSync(file, `#!${process.execPath}
                const limit = { usedPercent: 20 };
                console.log(JSON.stringify({ id: 0, result: {} }));
                console.log(JSON.stringify({ id: 1, result: { rateLimits: { primary: limit, secondary: limit } } }));
                process.stdin.resume();
            `, { mode: 0o700 });
            now += 29999;
            await assert.rejects(read(), /^Error: path$/);
            if (!manual) now++;
            assert.equal((await service.read(file, signal, manual)).short.remaining, 80);
        } finally {
            service.dispose();
        }
    }
});

for (const stage of ["initialization", "first quota request"]) {
    test(`failed ${stage} backs off, manual retry and expiry allow launch`, {
        skip: process.platform === "win32", timeout: 8000,
    }, async t => {
        const dir = mkdtempSync(join(process.cwd(), "quota-retry-"));
        const file = join(dir, "codex");
        const service = new QuotaService();
        t.after(() => {
            service.dispose();
            rmSync(dir, { recursive: true, force: true });
        });
        let now = 0;
        t.mock.method(performance, "now", () => now);
        const signal = new AbortController().signal;
        const read = manual => service.read(file, signal, manual);
        const script = stage === "initialization" ? "exit 1" : `
            read -r init
            echo '{"id":0,"result":{}}'
            read -r initialized
            read -r request
            echo '{"id":1,"error":{"code":-1,"message":"failed"}}'
        `;
        writeFileSync(file, "#!/bin/sh\n" + script, { mode: 0o700 });
        for (let i = 0; i < 3; i++) await assert.rejects(read(), /^Error: cli$/);
        rmSync(file);
        now = 29999;
        await assert.rejects(read(), /^Error: cli$/);
        await assert.rejects(read(true), /^Error: path$/);
        now += 30000;
        await assert.rejects(read(), /^Error: path$/);
    });
}

test("env node skips an untrusted interpreter and uses a validated absolute path", {
    skip: process.platform === "win32", timeout: 8000,
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "quota-node-"));
    const original = process.env.PATH;
    const service = new QuotaService();
    t.after(() => {
        service.dispose();
        process.env.PATH = original;
        rmSync(dir, { recursive: true, force: true });
    });
    const node = join(dir, "node");
    writeFileSync(node, "#!/bin/sh\nexit 1\n");
    chmodSync(node, 0o722);
    process.env.PATH = dir + delimiter + original;
    const file = join(dir, "codex");
    writeFileSync(file, `#!/usr/bin/env node
        console.log(JSON.stringify({ id: 0, result: {} }));
        const limit = { usedPercent: 10 };
        console.log(JSON.stringify({ id: 1, result: { rateLimits: { primary: limit, secondary: limit } } }));
        process.stdin.resume();
    `, { mode: 0o700 });
    assert.equal((await service.read(file, new AbortController().signal)).short.remaining, 90);
});

test("validated env sh drops startup hooks and backs off after short successful sessions", {
    skip: process.platform === "win32", timeout: 8000,
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "quota-short-"));
    const file = join(dir, "codex");
    const service = new QuotaService();
    const debug = process.env.NODE_DEBUG;
    const old = process.env.NODE_OPTIONS;
    t.after(() => {
        service.dispose();
        if (debug === undefined) delete process.env.NODE_DEBUG;
        else process.env.NODE_DEBUG = debug;
        if (old === undefined) delete process.env.NODE_OPTIONS;
        else process.env.NODE_OPTIONS = old;
        rmSync(dir, { recursive: true, force: true });
    });
    let now = 0;
    t.mock.method(performance, "now", () => now);
    process.env.NODE_DEBUG = "http";
    process.env.NODE_OPTIONS = "--trace-warnings";
    writeFileSync(file, `#!/usr/bin/env sh
        test -z "$NODE_OPTIONS$NODE_DEBUG" || exit 1
        read -r init
        echo '{"id":0,"result":{}}'
        read -r initialized
        read -r request
        echo '{"id":1,"result":{"rateLimits":{"primary":{"usedPercent":10},"secondary":{"usedPercent":20}}}}'
    `, { mode: 0o700 });
    const signal = new AbortController().signal;
    const read = manual => service.read(file, signal, manual);
    async function successfulExit(manual = false) {
        assert.equal((await read(manual)).short.remaining, 90);
        while (service.session || service.active.size)
            await new Promise(resolve => setTimeout(resolve, 5));
    }
    for (let i = 0; i < 3; i++) await successfulExit();
    await assert.rejects(read(), /^Error: cli$/);
    await successfulExit(true);
    now = 30000;
    await successfulExit();
    assert.equal(process.env.NODE_OPTIONS, "--trace-warnings");
    writeFileSync(file, "#!/usr/bin/env -S sh -e\nexit 1\n");
    await assert.rejects(read(true), /^Error: path$/);
});
