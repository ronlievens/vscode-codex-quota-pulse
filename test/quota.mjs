import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseQuota, QuotaService } from "../src/quotaService.ts";
import { status } from "../src/statusBar.ts";

const rateLimits = {
    primary: { usedPercent: 60, resetsAt: 8040 },
    secondary: { usedPercent: 9, resetsAt: 167400 },
};
test("remaining, warning, weekly priority, expired reset", () => {
    const q = parseQuota({ rateLimits });
    assert.deepEqual(status(q, 0), {
        text: "$(codex-logo) 5h 40% - 7d 91%",
        background: undefined,
    });
    q.short.remaining = 0;
    assert.deepEqual(status(q, 1), {
        text: "$(codex-logo) 5h 02:14 - 7d 91%",
        background: "statusBarItem.warningBackground",
    });
    q.week.remaining = 0;
    assert.deepEqual(status(q, 0), {
        text: "$(codex-logo) 7d 46:30",
        background: "statusBarItem.errorBackground",
    });
    assert.equal(status(q, 167400000).text, "$(codex-logo) 7d 00:00");
    assert.throws(() =>
        parseQuota({ rateLimits: { primary: { usedPercent: 101 } } }),
    );
});
test(
    "stdio initialization and read",
    { skip: process.platform === "win32" },
    async () => {
        const dir = mkdtempSync(join(tmpdir(), "pulse-")),
            file = join(dir, "codex");
        writeFileSync(
            file,
            `#!/usr/bin/env node
if(process.argv.slice(2).join(' ')!=='app-server --listen stdio://')process.exit(1)
let i=0
require('readline').createInterface({input:process.stdin}).on('line',line=>{
const m=JSON.parse(line)
if(m.method!==['initialize','initialized','account/rateLimits/read'][i++])process.exit(2)
if(i===1)console.log(JSON.stringify({id:m.id,result:{}}))
if(i===3&&m.id===1&&m.jsonrpc==='2.0')console.log(JSON.stringify({id:1,result:{rateLimits:${JSON.stringify(rateLimits)}}}))
})
`,
            { mode: 0o700 },
        );
        try {
            assert.equal(
                (await new QuotaService().read(file, AbortSignal.timeout(3000)))
                    .week.remaining,
                91,
            );
        } finally {
            unlinkSync(file);
            rmdirSync(dir);
        }
    },
);
