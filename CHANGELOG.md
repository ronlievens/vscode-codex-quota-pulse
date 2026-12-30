# Changelog

## [1.0.1] - 2026-12-30

### Added

- Detect changes to Codex sign-in metadata and clear the previous account’s readings.
- Check the VSIX file list during prepublish.

### Changed

- Replaced SVG hover graphics with native Markdown and 20-segment text bars. The settings gear is available through Show Details.
- Reuse the CLI session across reads. Pause polling when VS Code loses focus, close idle sessions after five minutes and refresh on return.
- Cache unchanged hover content and run the 30-second display timer only while needed.

### Security

- Require a trusted workspace and read the executable override from machine-level User Settings.
- Validate launchers, interpreters and directory permissions, filter the child environment and launch without a shell.
- Bound CLI output, validate responses and escape plan labels in the hover.

## [1.0.0] - 2026-12-30

### Added

- Read five-hour and weekly quotas through the Codex CLI app server.
- Show remaining percentages beside the Codex logo, switch exhausted windows to countdowns and give weekly exhaustion priority.
- Show plan, usage and local reset times on hover or click. Warn when a refresh fails and the last reading is still visible.
- Provide Show Details, Refresh Now, Open Extension Settings and Show Diagnostic Logs.
- Support automatic CLI discovery, an absolute executable override, a configurable five-second polling default and 24-hour or 12-hour reset times.

[1.0.1]: https://github.com/ronlievens/vscode-codex-quota-pulse/compare/v1.0.0...0111e92
[1.0.0]: https://github.com/ronlievens/vscode-codex-quota-pulse/releases/tag/v1.0.0
