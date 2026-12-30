import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";

export type Limit = { remaining: number; reset?: number };
export type Quota = { short: Limit; week: Limit; updated: number; plan?: string };

function limit(value: any): Limit {
    const used = value?.usedPercent;
    if (!Number.isFinite(used) || used < 0 || used > 100)
        throw Error("response");
    const reset = value.resetsAt;
    return {
        remaining: 100 - used,
        reset:
            Number.isSafeInteger(reset) && reset > 0 && reset < 8640000000000
                ? reset * 1000
                : undefined,
    };
}
export function parseQuota(result: any): Quota {
    const data = result?.rateLimitsByLimitId?.codex ?? result?.rateLimits;
    return {
        plan: [data?.planType, result?.rateLimits?.planType, result?.planType]
            .find(value => typeof value === "string" && value.trim())?.trim(),
        short: limit(data?.primary),
        week: limit(data?.secondary),
        updated: Date.now(),
    };
}
function executable(path: string) {
    const windows = process.platform === "win32";
    if (path && !isAbsolute(path)) throw Error("path");
    const dirs = [
        ...(process.env.PATH ?? "").split(delimiter),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        join(homedir(), ".local/bin"),
        join(homedir(), ".npm-global/bin"),
        join(process.env.APPDATA ?? "", "npm"),
        join(homedir(), ".cargo/bin"),
    ].filter(isAbsolute);
    for (const file of path
        ? [path]
        : dirs.flatMap((dir) =>
              windows
                  ? ["codex.exe", "codex.cmd"].map((n) => join(dir, n))
                  : [join(dir, "codex")],
          )) {
        if (!existsSync(file)) continue;
        if (windows && /\.cmd$/i.test(file)) {
            const script = join(
                dirname(file),
                "node_modules/@openai/codex/bin/codex.js",
            );
            const node = dirs
                .map((d) => join(d, "node.exe"))
                .find((f) => existsSync(f));
            if (node && existsSync(script))
                return { file: node, args: [script] };
            continue;
        }
        return { file, args: [] };
    }
    throw Error("path");
}

export class QuotaService {
    async read(path: string, signal: AbortSignal): Promise<Quota> {
        const { file, args } = executable(path);
        signal.throwIfAborted();
        return new Promise((resolve, reject) => {
            const child = spawn(
                file,
                [...args, "app-server", "--listen", "stdio://"],
                {
                    cwd: homedir(),
                    windowsHide: true,
                    stdio: ["pipe", "pipe", "ignore"],
                },
            );
            const lines = createInterface({ input: child.stdout });
            let done = false,
                ready = false;
            const cancel = () => finish();
            const timer = setTimeout(() => finish(), 20000);
            function finish(value?: Quota) {
                if (done) return;
                done = true;
                clearTimeout(timer);
                signal.removeEventListener("abort", cancel);
                lines.close();
                child.stdin.end();
                child.kill();
                if (value) resolve(value);
                else reject(Error("cli"));
            }
            signal.addEventListener("abort", cancel, { once: true });
            child.on("error", cancel).on("close", cancel);
            child.stdin.on("error", cancel);
            lines.on("error", cancel);
            const send = (message: object) =>
                child.stdin.write(
                    JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n",
                );
            lines.on("line", (line) => {
                if (done) return;
                let msg;
                try {
                    msg = JSON.parse(line);
                } catch {
                    return;
                }
                if (msg?.method || msg?.id !== (ready ? 1 : 0)) return;
                if (msg.error || !msg.result) return finish();
                if (!ready) {
                    ready = true;
                    send({ method: "initialized" });
                    send({ id: 1, method: "account/rateLimits/read" });
                } else {
                    try {
                        finish(parseQuota(msg.result));
                    } catch {
                        finish();
                    }
                }
            });
            send({
                id: 0,
                method: "initialize",
                params: {
                    clientInfo: {
                        name: "codex_quota_pulse",
                        title: "Codex Quota Pulse",
                        version: "1.0.0",
                    },
                },
            });
        });
    }
}
