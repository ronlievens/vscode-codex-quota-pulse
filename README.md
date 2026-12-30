# Codex Quota Pulse

See how much Codex CLI quota remains in the VS Code status bar. Hover to check usage and local reset times.

![Codex Quota Pulse Popover](images/screenshots/tooltip-popover.png)

## 1. Prerequisites and setup

1. Open a trusted workspace in desktop VS Code 1.100.0 or later. The extension runs locally, including when you edit a remote project.
2. Install Codex CLI locally. With npm, run `npm install -g @openai/codex`. Make sure VS Code can find `codex` on your `PATH`, or set the absolute executable path in section 4.
3. Run `codex login`, complete sign-in and check `codex login status`. The extension uses the CLI session. It checks file metadata for `~/.codex/auth.json` (or `auth.json` under `CODEX_HOME`) to detect account changes. You do not need to create the file or paste credentials into VS Code.
4. In Extensions, search for `ronlievens.codex-quota-pulse` and select **Install** if available. To install a local VSIX, run this from its directory.

   ```sh
   code --install-extension codex-quota-pulse-1.0.1.vsix
   ```

## 2. Read the status bar

Look for the Codex logo on the right. Percentages show **remaining** quota. A countdown shows hours and minutes until reset, rounded up to the next whole minute.

| State | Status bar | Meaning |
| --- | --- | --- |
| Both windows available | ![5h 40% - 7d 91%](images/screenshots/status-bar.png) | 40% remains for five hours and 91% for the week. |
| Five-hour quota exhausted | ![5h 02:14 - 7d 91%](images/screenshots/status-bar-5h-expired.png) | The short window resets in 2 hours 14 minutes. Weekly quota is still 91%. |
| Weekly quota exhausted | ![7d 46:30](images/screenshots/status-bar-7d-expired.png) | The weekly reset is 46 hours 30 minutes away. The status bar hides the short window. |

If a reset time is missing, an exhausted window shows `0%`. Refresh runs silently every 5 seconds by default, without a spinner. Polling pauses when the window loses focus and resumes with an immediate read when you return.

## 3. Check usage in the popover

Hover over or click the status item to open the native VS Code hover without opening an editor tab.

- The heading shows the reported plan, such as **Codex Plus**, **Codex Pro** or **Codex Free**. It falls back to **Codex**.
- **5-Hour Limit** and **7-Day Limit** show **used** quota. For example, 40% remaining means 60% used. Each of the 20 text blocks represents about 5 percentage points.
- Each bar has a local reset date and time or **Reset time unavailable**. The countdown appears in the status bar.
- For the settings gear, run **Codex Quota Pulse: Show Details** in the Command Palette and choose **Open Extension Settings**.

| Five-hour quota exhausted | Weekly quota exhausted |
| --- | --- |
| ![Short window at 100% used](images/screenshots/tooltip-popover-5h-expired.png) | ![Weekly window at 100% used](images/screenshots/tooltip-popover-7d-expired.png) |

The hover always shows both reported windows when data is available. The weekly limit can reach 100% while the short window still has capacity.

## 4. Configure the extension

Run **Codex Quota Pulse: Open Extension Settings**.

| Setting | Type | Default | Effect |
| --- | --- | --- | --- |
| `codexQuotaPulse.codexExecutablePath` | `string` | `""` | Absolute path to the Codex binary. Leave blank for automatic discovery. Set in User Settings on this machine. |
| `codexQuotaPulse.refreshIntervalSeconds` | `number` | `5` | Auto-refresh interval in seconds for Codex quota status bar. Minimum 1 second. |
| `codexQuotaPulse.timeFormat` | `string` | `"24h"` | Time format used for quota reset timestamps in the tooltip (24h or 12h). Choose `24h` or `12h`. Countdowns stay in hours and minutes. |

## 5. Commands and troubleshooting

Search for **Codex Quota Pulse** in the Command Palette.

| Command | ID | Action |
| --- | --- | --- |
| Show Details | `codexQuotaPulse.showDetails` | Show both readings when available and choose an action. |
| Refresh Now | `codexQuotaPulse.refresh` | Request a reading without waiting for the next poll. |
| Open Extension Settings | `codexQuotaPulse.openSettings` | Filter Settings to this extension. |
| Show Diagnostic Logs | `codexQuotaPulse.showLogs` | Open the Codex Quota Pulse output channel. |

An ellipsis indicates loading. **Unavailable** means there is no reading to show. If a refresh fails after a successful read, the hover warns that the displayed values are from the last successful read.

1. Check workspace trust and run **Show Diagnostic Logs**.
2. If the executable is missing, locate it with `command -v codex` on macOS/Linux or `where.exe codex` on Windows. Set `codexQuotaPulse.codexExecutablePath` to an absolute path without arguments. The extension checks file and directory permissions before launch.
3. For a failed read, verify `codex login status` and use a CLI that supports `codex app-server --listen stdio://` and returns both quota windows. If your network requires a proxy, check the CLI environment inherited from VS Code. There is no extension proxy setting.
4. Run **Refresh Now** and check the hover again.

## 6. Build from source

From the repository root with Node.js 22 or later and npm installed, run

```sh
npm ci
npm run vscode:prepublish
npx @vscode/vsce package
```

Install the resulting VSIX using the command in section 1.
