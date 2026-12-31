# Codex Quota Pulse

Check your remaining five-hour and weekly Codex quota in the VS Code status bar. Hover to see how much you’ve used and when each limit resets.

![Codex Quota Pulse Popover](images/screenshots/tooltip-popover.png)

## 1. Prerequisites and setup

1. Open a trusted workspace in desktop VS Code 1.100.0 or later. The extension runs locally, including when you edit a remote project.
2. Install Codex CLI locally. With npm, run `npm install -g @openai/codex`. Make sure VS Code can find `codex` on your `PATH`, or set the absolute executable path in section 4.
3. Run `codex login`, complete sign-in and check `codex login status`. The extension uses the CLI session. It checks file metadata for `~/.codex/auth.json` (or `auth.json` under `CODEX_HOME`) to detect account changes. You do not need to create the file or paste credentials into VS Code.
4. In Extensions, search for `ronlievens.codex-quota-pulse` and select **Install** if available. To install a local VSIX, run this from its directory.

   ```sh
   code --install-extension codex-quota-pulse-1.0.2.vsix
   ```

## 2. Read the status bar

Find the Codex logo on the right. Percentages show **remaining** quota. The `5h` label stays fixed whenever it appears.

The weekly label counts down **days until the weekly reset**, even while you still have quota. It rounds up to the next whole day. For example, `5h 40% - 3d 91%` means you have 91% of your weekly quota left and the reset is more than 48 and at most 72 hours away. The label shows `1d` for the final 24 hours and `0d` once the reset time arrives.

| State | Status bar | Meaning |
| --- | --- | --- |
| Both windows available | ![5h 40% - 7d 91%](images/screenshots/status-bar.png) | 40% of the five-hour quota and 91% of the weekly quota remain. |
| Five-hour quota exhausted | ![5h 02:14 - 7d 91%](images/screenshots/status-bar-5h-expired.png) | The short window resets in 2 hours 14 minutes. Weekly quota is still 91%. |
| Weekly quota exhausted | ![2d 46:30](images/screenshots/status-bar-7d-expired.png) | Both values describe the same wait. `46:30` means 46 hours 30 minutes, which rounds up to `2d`. The status bar hides the five-hour window. |

An exhausted window shows hours and minutes (`hh:mm`), rounded up to the next minute. Without a reset time, it shows `0%`. A missing weekly reset defaults to the label `7d`.

Refresh runs silently every 5 seconds by default, without a spinner. Polling pauses when the window loses focus and resumes with an immediate read when you return.

## 3. Check usage in the popover

Hover over the Codex item to read both limits. Clicking the item requests VS Code’s native hover. Neither action opens an editor tab.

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
| `codexQuotaPulse.codexExecutablePath` | `string` | `""` | Set an absolute CLI path in User Settings on this machine. Leave blank for automatic discovery. |
| `codexQuotaPulse.refreshIntervalSeconds` | `number` | `5` | Seconds between automatic reads while focused. Minimum 1 second. |
| `codexQuotaPulse.timeFormat` | `string` | `"24h"` | Use `24h` or `12h` for local reset times. Countdowns always show hours and minutes. |

## 5. Commands and troubleshooting

Search for **Codex Quota Pulse** in the Command Palette.

| Command | ID | Action |
| --- | --- | --- |
| Show Details | `codexQuotaPulse.showDetails` | Open a Quick Pick with available readings and the three actions below. |
| Refresh Now | `codexQuotaPulse.refresh` | Request a new reading immediately if no read is in progress. |
| Open Extension Settings | `codexQuotaPulse.openSettings` | Show only this extension’s settings. |
| Show Diagnostic Logs | `codexQuotaPulse.showLogs` | Open the Codex Quota Pulse log in Output. |

### If quota is missing or stale

An ellipsis indicates loading. **Unavailable** means there is no reading to show. If a refresh fails after a successful read, the hover warns that the displayed values are from the last successful read.

1. Check workspace trust and run **Show Diagnostic Logs**.
2. If the executable is missing, locate it with `command -v codex` on macOS/Linux or `where.exe codex` on Windows. Set `codexQuotaPulse.codexExecutablePath` to an absolute path without arguments. The extension checks file and directory permissions before launch.
3. For a failed read, verify `codex login status` and use a CLI that supports `codex app-server --listen stdio://` and returns both quota windows. If you need a proxy, configure it for the CLI in the environment that starts VS Code, then restart VS Code. There is no extension proxy setting.
4. Run **Refresh Now** and check the hover again.

## 6. Build from source

From the repository root with a compatible Node.js version and npm installed, run

```sh
npm ci
npm run vscode:prepublish
npx @vscode/vsce package
```

Install the resulting VSIX using the command in section 1.
