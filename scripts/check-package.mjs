import { listFiles, PackageManager } from "@vscode/vsce";
import assert from "node:assert/strict";

const files = await listFiles({ packageManager: PackageManager.None });
assert.deepEqual(files.map(file => file.replaceAll("\\", "/")).sort(), [
    "CHANGELOG.md",
    "LICENSE",
    "README.md",
    "dist/extension.js",
    "images/icon.png",
    "media/codex-icons.woff",
    "package.json",
], "Unexpected or missing VSIX files");
