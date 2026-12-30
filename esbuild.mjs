import { build } from "esbuild";
await build({
    entryPoints: ["src/extension.ts"],
    bundle: true,
    external: ["vscode"],
    platform: "node",
    target: "node20",
    outfile: "dist/extension.js",
    charset: "utf8",
    minify: true,
});
