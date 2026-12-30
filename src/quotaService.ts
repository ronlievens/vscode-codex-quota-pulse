import { execFile, spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, open, realpath, stat } from "node:fs/promises";
import { Transform } from "node:stream";
import { homedir } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join } from "node:path";
import { createInterface } from "node:readline";

export type Limit = { remaining: number; reset?: number };
export type Quota = { short: Limit; week: Limit; updated: number; plan?: string };

function limit(value: any): Limit {
    const used = value?.usedPercent;
    if (!Number.isFinite(used) || used < 0 || used > 100) throw Error("response");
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
            .find(
                (value) =>
                    typeof value === "string" &&
                    value.length <= 128 &&
                    value.trim() &&
                    /^[\p{L}\p{M}\p{N} _+.()-]+$/u.test(value),
            )
            ?.trim(),
        short: limit(data?.primary),
        week: limit(data?.secondary),
        updated: Date.now(),
    };
}
// Pass paths as data only. Check both the launcher and the resolved target.
async function trustedWindowsPath(file: string, resolved: string, signal: AbortSignal) {
    const root = process.env.SystemRoot;
    if (!root || ![root, file, resolved].every(p => /^[a-z]:[\\/]/i.test(p))) return false;
    const powershell = join(root, "System32/WindowsPowerShell/v1.0/powershell.exe");
    const check = `
        $ErrorActionPreference = 'Stop'
        $sid = [System.Security.Principal.SecurityIdentifier]
        $trusted = @([System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value,
            'S-1-5-18', 'S-1-5-32-544',
            'S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464')
        $seen = @{}
        foreach ($path in @($env:PULSE_FILE, $env:PULSE_TARGET)) {
            $leaf = $true
            while ($path -and !$seen.ContainsKey($path)) {
                $seen[$path] = $true
                $acl = Get-Acl -LiteralPath $path
                if ($trusted -notcontains $acl.GetOwner($sid).Value) { exit 1 }
                # Delete, change permissions, take ownership, delete children, generic write/all.
                $mask = 0x500D0040
                if ($leaf) { $mask = $mask -bor 0x116 }
                foreach ($rule in $acl.GetAccessRules($true, $true, $sid)) {
                    if ($rule.AccessControlType -eq 'Allow' -and
                        !($rule.PropagationFlags -band 2) -and
                        ($rule.FileSystemRights.value__ -band $mask) -and
                        $trusted -notcontains $rule.IdentityReference.Value) { exit 1 }
                }
                $leaf = $false
                $path = [IO.Path]::GetDirectoryName($path)
            }
        }
        Write-Output 'trusted'
    `;
    return new Promise<boolean>(resolve => {
        execFile(powershell, ["-NoProfile", "-NonInteractive", "-Command", check], {
            shell: false, windowsHide: true, timeout: 5000, signal,
            env: {
                SystemRoot: root, WINDIR: root,
                TEMP: process.env.TEMP, TMP: process.env.TMP,
                USERPROFILE: process.env.USERPROFILE,
                ProgramFiles: process.env.ProgramFiles,
                PULSE_FILE: file, PULSE_TARGET: resolved,
            },
        }, (error, stdout) => resolve(!error && stdout.trim() === "trusted"));
    });
}

async function usable(file: string, signal: AbortSignal, script = false, candidate = true) {
    signal.throwIfAborted();
    try {
        if (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(file)) return false;
        // Avoid resolving every path component for missing PATH candidates.
        if (candidate) await access(file, constants.F_OK);
        const resolved = await realpath(file);
        const info = await stat(resolved);
        if (!info.isFile()) return false;
        if (process.platform === "win32" && !(await trustedWindowsPath(file, resolved, signal)))
            return false;
        await access(resolved, script ? constants.R_OK : constants.X_OK);
        if (process.platform !== "win32") {
            // Check both the PATH entry and the destination of npm/Homebrew links.
            // Shared ancestors of a symlink and its target need only one stat per check.
            const checked = new Set<string>();
            for (const start of [file, resolved]) {
                for (let current = start; ; current = dirname(current)) {
                    if (checked.has(current)) break;
                    checked.add(current);
                    const { mode, uid, gid } = current === resolved ? info : await stat(current);
                    // Homebrew permits writes by the macOS admin group.
                    const admin = process.platform === "darwin" && gid === 80;
                    if (
                        (uid !== 0 && uid !== process.getuid?.()) ||
                        mode & 0o002 ||
                        (mode & 0o020 && !admin)
                    )
                        return false;
                    if (dirname(current) === current) break;
                }
            }
        }
        signal.throwIfAborted();
        return { resolved, launcher: resolved, dev: info.dev, ino: info.ino, ctimeMs: info.ctimeMs };
    } catch {
        signal.throwIfAborted();
        return false;
    }
}

function searchPaths(envPath: string, appData: string, home: string) {
    const windows = process.platform === "win32";
    const absolute = (file: string) =>
        isAbsolute(file) &&
        !file.includes("\0") &&
        (!windows || /^[a-z]:[\\/]/i.test(file));
    const dirs = [...new Set([
        ...envPath.split(delimiter),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        join(home, ".local/bin"),
        join(home, ".npm-global/bin"),
        join(appData, "npm"),
        join(home, ".cargo/bin"),
    ].filter(absolute))];
    const candidates = dirs.flatMap(dir =>
        windows ? ["codex.exe", "codex.cmd"].map(name => join(dir, name)) : [join(dir, "codex")],
    );
    return { envPath, appData, home, dirs, candidates };
}

function sanitizedEnvironment() {
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
        if (/^(NODE_OPTIONS|NODE_PATH|NODE_DEBUG|NODE_DEBUG_NATIVE|NODE_V8_COVERAGE|BASH_FUNC_.*|SHELLOPTS|BASHOPTS|LD_PRELOAD|LD_AUDIT|LD_LIBRARY_PATH|DYLD_.*|BASH_ENV|ENV)$/i.test(key))
            delete env[key];
    }
    return env;
}

// Keep a direct interpreter's optional argument as one literal argv entry.
async function interpreterFor(target: Exclude<Awaited<ReturnType<typeof usable>>, false>) {
    const handle = await open(target.resolved, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const info = await handle.stat();
        if (info.dev !== target.dev || info.ino !== target.ino || info.ctimeMs !== target.ctimeMs)
            throw Error("path");
        const buffer = Buffer.alloc(512);
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
        const line = buffer.toString("utf8", 0, bytesRead).split("\n", 1)[0].trimEnd();
        if (!line.startsWith("#!")) return;
        if (bytesRead === buffer.length && !buffer.includes(10)) throw Error("path");
        const match = /^#![ \t]*(\/[^\s\0]+)(?:[ \t]+([^\0]+))?$/.exec(line);
        if (!match) throw Error("path");
        const [, file, arg] = match;
        if (basename(file) !== "env") return { file, args: arg ? [arg] : [] };
        if (!arg || (!isAbsolute(arg) && !/^[\w][\w.+-]*$/.test(arg))) throw Error("path");
        return { file: arg, args: [] };
    } finally {
        await handle.close();
    }
}

async function executable(path: string, signal: AbortSignal, paths: ReturnType<typeof searchPaths>) {
    const windows = process.platform === "win32";
    if (typeof path !== "string" || (path && (!isAbsolute(path) || path.includes("\0"))))
        throw Error("path");
    for (const file of path ? [path] : paths.candidates) {
        const target = await usable(file, signal, false, !path);
        if (!target) continue;
        const { resolved } = target;
        if (windows && /\.cmd$/i.test(file)) {
            const script = join(dirname(file), "node_modules/@openai/codex/bin/codex.js");
            const entry = await usable(script, signal, true);
            if (!entry) continue;
            for (const dir of paths.dirs) {
                const node = await usable(join(dir, "node.exe"), signal);
                if (node && /\.exe$/i.test(node.resolved)) return { file: node.resolved, args: [entry.resolved], targets: [node, entry] };
            }
            continue;
        }
        // Preserve explicitly configured launcher names (e.g. multicall shims).
        if (windows && !/\.exe$/i.test(resolved)) continue;
        let launcher = path && basename(file) !== basename(resolved) ? file : resolved;
        const args: string[] = [];
        const targets = [{ ...target, launcher }];
        if (!windows) {
            // Validate nested interpreter shims too, bounding cycles and startup work.
            for (;;) {
                const interpreter = await interpreterFor(targets[0]).catch(() => { throw Error("path"); });
                if (!interpreter) break;
                if (targets.length >= 5) throw Error("path");
                const candidates = isAbsolute(interpreter.file)
                    ? [interpreter.file]
                    : paths.dirs.map(dir => join(dir, interpreter.file));
                let next;
                for (const candidate of candidates) {
                    const runtime = await usable(candidate, signal);
                    if (!runtime) continue;
                    next = { ...runtime, launcher: candidate };
                    break;
                }
                if (!next) throw Error("path");
                args.unshift(...interpreter.args, launcher);
                targets.unshift(next);
                launcher = next.launcher;
            }
        }
        return { file: launcher, args, targets };
    }
    signal.throwIfAborted();
    throw Error("path");
}

function boundedOutput() {
    let total = 0,
        frames = 0,
        line = 0;
    const stream = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
            total += chunk.length;
            if (total > 4 * 1024 * 1024) return callback(Error("cli"));
            // readline accepts both CR and LF. Bound parsing work even for tiny frames.
            for (const byte of chunk) {
                if (byte === 10 || byte === 13) {
                    if (++frames > 8192) return callback(Error("cli"));
                    line = 0;
                } else if (++line > 1024 * 1024) {
                    return callback(Error("cli"));
                }
            }
            callback(null, chunk);
        },
    });
    return {
        stream,
        reset() {
            frames = total = 0;
        },
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Detect external login/logout without opening or retaining credentials.
async function authRevision() {
    const home = process.env.CODEX_HOME || join(homedir(), ".codex");
    try {
        const info = await stat(join(home, "auth.json"));
        return [home, info.dev, info.ino, info.ctimeMs, info.size].join("/");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw Error("cli");
        return home + "/missing";
    }
}

type Session = {
    path: string;
    revision?: string;
    signal: AbortSignal;
    read(): Promise<Quota>;
    close(): void;
};

export class QuotaService {
    private readonly active = new Set<ReturnType<typeof spawn>>();
    private session?: Session;
    private paths?: ReturnType<typeof searchPaths>;
    private missing?: { path: string; until: number };
    private startup?: { path: string; signal: AbortSignal; failures: number; until: number };
    private readonly lifetime = new AbortController();
    private reading?: AbortSignal;
    private disposed = false;
    private revision?: string;
    private hasRevision = false;
    private readonly onAuthChange?: () => void;

    private readonly version: string;

    constructor(onAuthChange?: () => void, version = "0.0.0") {
        this.version = version;
        this.onAuthChange = onAuthChange;
    }

    dispose() {
        this.disposed = true;
        this.lifetime.abort();
        this.session?.close();
    }

    async read(path: string, signal: AbortSignal, manual = false): Promise<Quota> {
        signal.throwIfAborted();
        if (this.disposed || (this.reading && !this.reading.aborted)) throw Error("cli");
        this.reading = signal;
        try {
            let revision: string | undefined;
            try {
                revision = await authRevision();
            } catch (error) {
                signal.throwIfAborted();
                if (!this.disposed && this.hasRevision) {
                    this.session?.close();
                    this.hasRevision = false;
                    this.revision = undefined;
                    this.onAuthChange?.();
                }
                throw error;
            }
            signal.throwIfAborted();
            if (this.disposed) throw Error("cli");
            if (!this.hasRevision || this.revision !== revision) {
                this.startup = undefined;
                if (this.hasRevision) this.onAuthChange?.();
            }
            this.hasRevision = true;
            this.revision = revision;
            const current = this.session;
            if (
                current &&
                (current.path !== path ||
                    current.signal !== signal ||
                    current.revision !== revision)
            )
                current.close();
            if (!this.session) {
                // Cache only candidate names. Revalidate every launch in current PATH order.
                const { PATH = "", APPDATA = "" } = process.env;
                const home = homedir();
                if (!this.paths || this.paths.envPath !== PATH ||
                    this.paths.appData !== APPDATA || this.paths.home !== home) {
                    this.paths = searchPaths(PATH, APPDATA, home);
                    this.startup = undefined;
                    this.missing = undefined;
                }
                if (this.startup?.path !== path || this.startup.signal !== signal)
                    this.startup = { path, signal, failures: 0, until: 0 };
                if (!manual && performance.now() < this.startup.until) throw Error("cli");
                if (!manual && this.missing?.path === path && performance.now() < this.missing.until)
                    throw Error("path");
                this.missing = undefined;
                const launchSignal = AbortSignal.any([signal, this.lifetime.signal]);
                const command = await executable(path, launchSignal, this.paths).catch(error => {
                    if (!launchSignal.aborted && error instanceof Error && error.message === "path")
                        this.missing = { path, until: performance.now() + 30000 };
                    throw error;
                });
                // Recheck the actual launch paths, including any Node script, just before spawn.
                await Promise.all(command.targets.map(async target => {
                    const file = target.launcher;
                    if (file !== target.resolved && await realpath(file) !== target.resolved)
                        throw Error("path");
                    const current = await stat(file);
                    if (current.dev !== target.dev || current.ino !== target.ino ||
                        current.ctimeMs !== target.ctimeMs) throw Error("path");
                })).catch(() => { throw Error("path"); });
                signal.throwIfAborted();
                if (this.disposed || this.active.size >= 2) throw Error("cli");
                const startup = this.startup;
                const started = performance.now();
                this.session = this.connect(command, path, signal, revision, receivedQuota => {
                    if (receivedQuota && performance.now() - started >= 30000) {
                        startup.failures = startup.until = 0;
                    } else if (!signal.aborted && !this.disposed && ++startup.failures >= 3) {
                        startup.until = performance.now() + 30000;
                    }
                });
            }
            return await this.session.read();
        } finally {
            if (this.reading === signal) this.reading = undefined;
        }
    }

    private connect(
        command: { file: string; args: string[] },
        path: string,
        signal: AbortSignal,
        revision: string | undefined,
        onUnexpectedClose: (receivedQuota: boolean) => void,
    ): Session {
        const child = spawn(command.file, [...command.args, "app-server", "--listen", "stdio://"], {
            shell: false,
            env: sanitizedEnvironment(),
            cwd: homedir(),
            windowsHide: true,
            stdio: ["pipe", "pipe", "ignore"],
        });
        const active = this.active;
        active.add(child);
        let forceKill: NodeJS.Timeout | undefined;
        const release = () => {
            clearTimeout(forceKill);
            active.delete(child);
        };
        child.once("exit", release).once("close", release);
        const output = boundedOutput();
        const lines = createInterface({ input: output.stream });
        let receivedQuota = false;
        let closed = false,
            id = 0;
        let pending:
            | { resolve(value: Quota): void; reject(error: Error): void; timer: NodeJS.Timeout }
            | undefined;

        let intentional = false;
        const close = () => {
            if (closed) return;
            closed = true;
            if (!intentional && !signal.aborted && !this.disposed) onUnexpectedClose(receivedQuota);
            if (this.session === session) this.session = undefined;
            signal.removeEventListener("abort", close);
            clearTimeout(pending?.timer);
            pending?.reject(Error("cli"));
            pending = undefined;
            lines.close();
            child.stdout.destroy();
            output.stream.destroy();
            child.stdin.end();
            if (child.pid && active.has(child)) {
                forceKill = setTimeout(() => {
                    if (active.has(child)) child.kill("SIGKILL");
                }, 1500);
                forceKill.unref();
                child.kill();
            }
        };
        const send = (message: object) =>
            child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
        const request = () => send({ id: ++id, method: "account/rateLimits/read" });
        const session: Session = {
            path,
            signal,
            revision,
            close: () => {
                intentional = true;
                close();
            },
            read: () =>
                new Promise<Quota>((resolve, reject) => {
                    if (closed || pending) return reject(Error("cli"));
                    pending = { resolve, reject, timer: setTimeout(close, 20000) };
                    if (id) request();
                    else
                        send({
                            id,
                            method: "initialize",
                            params: {
                                clientInfo: {
                                    name: "codex_quota_pulse",
                                    title: "Codex Quota Pulse",
                                    version: this.version,
                                },
                            },
                        });
                }),
        };
        signal.addEventListener("abort", close, { once: true });
        child.on("error", close).on("close", close);
        child.stdin.on("error", close);
        child.stdout.on("error", close).on("end", close);
        output.stream.on("error", close);
        lines.on("error", close);
        lines.on("line", (line) => {
            if (closed || !pending || !line) return;
            let msg: unknown;
            try {
                msg = JSON.parse(line);
            } catch {
                return;
            }
            if (!isRecord(msg) || "method" in msg || msg.id !== id) return;
            if ("params" in msg || ("jsonrpc" in msg && msg.jsonrpc !== "2.0")) return close();
            if (Object.hasOwn(msg, "result") === Object.hasOwn(msg, "error")) return close();
            // Server overload is retryable on the next regular poll.
            if (id && !("result" in msg) && isRecord(msg.error) &&
                msg.error.code === -32001 && typeof msg.error.message === "string") {
                clearTimeout(pending.timer);
                pending.reject(Error("cli"));
                pending = undefined;
                output.reset();
                return;
            }
            if (msg.error != null || !isRecord(msg.result)) return close();
            if (!id) {
                // Older servers can omit initialization metadata.
                if ("userAgent" in msg.result &&
                    (typeof msg.result.userAgent !== "string" || msg.result.userAgent.length > 1024 ||
                        !msg.result.userAgent.trim()))
                    return close();
                send({ method: "initialized" });
                request();
                return;
            }
            try {
                const quota = parseQuota(msg.result);
                clearTimeout(pending.timer);
                receivedQuota = true;
                pending.resolve(quota);
                pending = undefined;
                output.reset();
            } catch {
                close();
            }
        });
        child.stdout.pipe(output.stream);
        return session;
    }
}
