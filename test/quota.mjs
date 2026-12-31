import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";

import { join } from "node:path";
import { parseQuota, QuotaService } from "../src/quotaService.ts";
import { status } from "../src/statusBar.ts";

const rateLimits = {
    primary: { usedPercent: 60, resetsAt: 8040 },
    secondary: { usedPercent: 9, resetsAt: 167400 },
};
test("weekly day boundaries and fallback", () => {
    const q = parseQuota({ rateLimits });
    q.week.reset = 86_400_001;
    assert.match(status(q, 0).text, /2d 91%$/);
    assert.match(status(q, 1).text, /1d 91%$/);
    assert.match(status(q, 86_400_002).text, /0d 91%$/);
    for (const reset of [undefined, NaN, Infinity, -1]) {
        q.week.reset = reset;
        assert.match(status(q, 0).text, /7d 91%$/);
    }
});
test("remaining, warning, weekly priority, expired reset", () => {
    const q = parseQuota({ rateLimits });
    assert.deepEqual(status(q, 0), {
        text: "$(codex-logo) 5h 40% - 2d 91%",
        background: undefined,
    });
    q.short.remaining = 0;
    assert.deepEqual(status(q, 1), {
        text: "$(codex-logo) 5h 02:14 - 2d 91%",
        background: "statusBarItem.warningBackground",
    });
    assert.equal(status(q, 1), status(q, 59999));
    assert.equal(status(q, 60000).text, "$(codex-logo) 5h 02:13 - 2d 91%");
    q.week.remaining = 80;
    assert.equal(status(q, 60000).text, "$(codex-logo) 5h 02:13 - 2d 80%");
    q.week.remaining = 0;
    assert.deepEqual(status(q, 0), {
        text: "$(codex-logo) 2d 46:30",
        background: "statusBarItem.errorBackground",
    });
    assert.equal(status(q, 167400000).text, "$(codex-logo) 0d 00:00");
    assert.throws(() =>
        parseQuota({ rateLimits: { primary: { usedPercent: 101 } } }),
    );
});
test(
    "stdio initialization and read",
    { skip: process.platform === "win32" },
    async () => {
        const dir = mkdtempSync(join(process.cwd(), "pulse-")),
            file = join(dir, "-codex ; echo $(false)");
        writeFileSync(
            file,
            `#!/usr/bin/env node
if(process.argv.slice(2).join(' ')!=='app-server --listen stdio://')process.exit(1)
let i=0
require('readline').createInterface({input:process.stdin}).on('line',line=>{
const m=JSON.parse(line)
if(m.method!==['initialize','initialized','account/rateLimits/read'][i++])process.exit(2)
if(i===1&&m.params.clientInfo.version!=="1.2.3")process.exit(3)
if(i===1)console.log(JSON.stringify({id:m.id,result:{userAgent:"test"}}))
if(i===3&&m.id===1&&m.jsonrpc==='2.0')console.log(JSON.stringify({id:1,result:{rateLimits:${JSON.stringify(rateLimits)}}}))
})
`,
            { mode: 0o700 },
        );
        try {
            assert.equal(
                (await new QuotaService(undefined, "1.2.3").read(file, AbortSignal.timeout(3000)))
                    .week.remaining,
                91,
            );
        } finally {
            unlinkSync(file);
            rmdirSync(dir);
        }
    },
);

test("reuse, request IDs, stale replies, cancellation and reconnection", {
    skip: process.platform === "win32", timeout: 8000,
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "pulse-"));
    const file = join(dir, "codex");
    const service = new QuotaService();
    t.after(() => {
        service.dispose();
        unlinkSync(file);
        rmdirSync(dir);
    });
    writeFileSync(file, `#!/usr/bin/env node
let next = 0;
const reply = (id, used) => console.log(JSON.stringify({id, result: {
    rateLimits: {primary: {usedPercent: used}, secondary: {usedPercent: used}}
}}));
require("readline").createInterface({input:process.stdin}).on("line", line => {
    const m = JSON.parse(line);
    if (m.method === "initialized") return;
    if (m.id !== next++) process.exit(2);
    if (m.id === 3) return;
    if (m.id > 0) reply(m.id - 1, 99);
    reply(m.id, m.id);
});
`, {mode: 0o700});
    const controller = new AbortController();
    const read = () => service.read(file, controller.signal);
    assert.equal((await read()).short.remaining, 99);
    assert.equal((await read()).short.remaining, 98);
    const pending = read();
    await assert.rejects(read(), /cli/);
    setTimeout(() => controller.abort(), 50);
    await assert.rejects(pending);
    assert.equal((await service.read(file, new AbortController().signal)).short.remaining, 99);
    service.dispose();
    assert.equal(service.session, undefined);
});

test("overload keeps the server and auth changes invalidate data before a failed read", {
    skip: process.platform === "win32", timeout: 8000,
}, async t => {
    const dir = mkdtempSync(join(process.cwd(), "pulse-"));
    const file = join(dir, "codex"), auth = join(dir, "auth.json");
    const home = process.env.CODEX_HOME;
    process.env.CODEX_HOME = dir;
    let changes = 0;
    const service = new QuotaService(() => changes++);
    const signal = new AbortController().signal;
    const read = () => service.read(file, signal);
    t.after(() => {
        service.dispose();
        if (home === undefined) delete process.env.CODEX_HOME;
        else process.env.CODEX_HOME = home;
        unlinkSync(file);
        unlinkSync(auth);
        rmdirSync(dir);
    });
    writeFileSync(file, `#!/usr/bin/env node
require("readline").createInterface({input:process.stdin}).on("line", line => {
    const {id} = JSON.parse(line);
    if (id === undefined) return;
    console.log(JSON.stringify(id === 1
        ? {id, error: {code: -32001, message: "busy"}}
        : {id, result: {rateLimits: ${JSON.stringify(rateLimits)}}}));
});
`, {mode: 0o700});
    writeFileSync(auth, "{}");
    await assert.rejects(read(), /^Error: cli$/);
    assert.equal((await read()).week.remaining, 91);
    assert.equal(changes, 0);
    writeFileSync(auth, "changed");
    await assert.rejects(read(), /^Error: cli$/);
    assert.equal(changes, 1);
    assert.equal((await read()).week.remaining, 91);
    assert.equal(changes, 1);
    // A non-directory CODEX_HOME makes stat fail with ENOTDIR, even under root.
    process.env.CODEX_HOME = file;
    await assert.rejects(read(), /^Error: cli$/);
    await assert.rejects(read(), /^Error: cli$/);
    assert.equal(changes, 2);
    process.env.CODEX_HOME = dir;
    await assert.rejects(read(), /^Error: cli$/);
    assert.equal((await read()).week.remaining, 91);
});
