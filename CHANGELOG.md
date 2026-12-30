# Changelog

## [1.0.0] - 2026-12-30

### Added

- Codex status bar icon and remaining five-hour and seven-day quota percentages.
- Warning and error backgrounds with refill countdowns. An exhausted weekly limit takes priority.
- Plan and usage hover with progress bars, local reset timestamps, 12-hour or 24-hour formatting and a settings shortcut.
- Show Details menu with percentages used, Refresh Now, Open Extension Settings and Show Diagnostic Logs.
- Automatic CLI discovery, an absolute executable override and app-server quota reads.
- Silent polling every five seconds by default, configurable intervals, refresh at reset and last-known usage on read failure.
- The extension makes zero outbound HTTP requests or other external network calls. It reads the plan, usage and reset times only from the local Codex CLI over stdio. The CLI may contact OpenAI to retrieve current limits.

### Configuration

- `codexQuotaPulse.refreshIntervalSeconds` defaults to `5`.
- `codexQuotaPulse.timeFormat` supports `24h` (default) and `12h`.
- `codexQuotaPulse.codexExecutablePath` defaults to `""` for automatic discovery.

[1.0.0]: https://github.com/ronlievens/vscode-codex-quota-pulse/commit/b5a13fe
