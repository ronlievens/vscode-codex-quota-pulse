# Codex Quota Pulse

Track your remaining Codex CLI quota in the VS Code status bar. Hover to see how much you’ve used and when each limit resets.

![Codex Quota Pulse Popover](images/screenshots/tooltip-popover.png)

## 1. Prerequisites and setup

1. Use desktop VS Code 1.100.0 or later. Install the Codex CLI on the machine running the VS Code UI. With npm, run `npm install -g @openai/codex`.
2. Run `codex login`, complete sign-in, then check `codex login status`. The CLI must support the app server and return both quota windows.
3. Make sure VS Code can find `codex` on PATH, or set `codexQuotaPulse.codexExecutablePath` to the absolute path of the executable after installation.
4. Search Extensions for `ronlievens.codex-quota-pulse` and select **Install** if listed, or run the following from the folder containing the VSIX.

   ```sh
   code --install-extension codex-quota-pulse-1.0.0.vsix
   ```

The extension starts automatically after VS Code startup.

## 2. Understanding the status bar

![Codex Quota Pulse status bar](images/screenshots/status-bar.png)

Look on the right. The logo appears as `$(codex-logo)` in the examples below. Percentages show **remaining** quota.

| State | Example | Meaning |
| --- | --- | --- |
| Both limits above zero | `$(codex-logo) 5h 40% - 7d 91%` | 40% left for five hours and 91% left for seven days |
| Five-hour quota empty, weekly quota available | `$(codex-logo) 5h 02:14 - 7d 91%` | Warning background. The short window resets in 2 hours and 14 minutes. |
| Weekly quota empty | `$(codex-logo) 7d 46:30` | Error background. The weekly countdown takes priority and hides the short window. |

Countdowns use total hours and minutes (`hh:mm`), rounded up to the next minute. An empty window without a reset time shows `0%`.

Quota refreshes silently every 5 seconds by default, without a spinner. The extension also redraws every 30 seconds and requests fresh data at a known reset for an empty window.

## 3. Using the quota popover

Hover over the item or click it to request VS Code’s hover. Neither action opens an editor tab.

- **Plan** shows the reported plan, such as Codex Plus, Codex Pro or Codex Free. If no plan is known, the heading reads **Codex**.
- **Sliders** in the upper right open the extension settings.
- **5-Hour Limit** and **7-Day Limit** show the percentage **used**. Each blue bar is 4 pixels high. With 40% remaining, the bar is 60% full.
- **Resets** shows the local date and time for each window, or **Reset time unavailable**.

## 4. Configuration reference

Run **Codex Quota Pulse: Open Extension Settings** from the Command Palette.

| Setting | Type | Default | Effect |
| --- | --- | --- | --- |
| `codexQuotaPulse.codexExecutablePath` | string | `""` | Absolute path to the Codex binary. Leave blank for automatic discovery. Machine-specific. |
| `codexQuotaPulse.refreshIntervalSeconds` | number | `5` | Auto-refresh interval in seconds for Codex quota status bar. Minimum 1 second. |
| `codexQuotaPulse.timeFormat` | string (`24h`, `12h`) | `"24h"` | Time format used for quota reset timestamps in the tooltip (24h or 12h). |

The extension makes zero outbound HTTP requests or other external network calls. It reads the plan, usage and reset times only from the local Codex CLI over stdio. The CLI may contact OpenAI to retrieve current limits.

## 5. Commands and troubleshooting

Open the Command Palette and type **Codex Quota Pulse**.

| Command | ID | Action |
| --- | --- | --- |
| Show Details | `codexQuotaPulse.showDetails` | Open the action menu with percentages used and reset times. |
| Refresh Now | `codexQuotaPulse.refresh` | Request an immediate quota read. |
| Open Extension Settings | `codexQuotaPulse.openSettings` | Filter Settings to this extension. |
| Show Diagnostic Logs | `codexQuotaPulse.showLogs` | Show the Codex Quota Pulse output channel. |

- **Unavailable** or a persistent **…** — Open **Show Diagnostic Logs**. If the executable is missing, use `command -v codex` on macOS/Linux or `where.exe codex` on Windows and set the absolute executable path.
- **Quota read failed** — Check `codex login status` and `codex app-server --help`. Confirm that the CLI supports stdio and both limits, then run **Refresh Now**. A failed refresh keeps previous values and adds a warning to the hover.

## 6. Building from source

From the repository root with Node.js and npm installed, run

```sh
npm ci
npm run vscode:prepublish
npx @vscode/vsce package
```

The prepublish step generates the icon font, checks TypeScript and bundles the extension. The repository’s packaging shortcut is `npm run package`, which passes `--no-dependencies` to VSCE.
