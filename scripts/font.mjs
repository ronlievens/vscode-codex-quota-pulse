import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import { text } from "node:stream/consumers";
import { pipeline } from "node:stream/promises";
import { SVGIcons2SVGFontStream } from "svgicons2svgfont";
import svg2ttf from "svg2ttf";
import ttf2woff from "ttf2woff";

const font = new SVGIcons2SVGFontStream({
    fontName: "codex-icons",
    normalize: true,
    fontHeight: 1024,
});
const glyph = createReadStream("media/codex-glyph.svg");
glyph.metadata = { name: "codex-glyph", unicode: ["\uE001"] };
const svg = await pipeline([glyph], font, text);
const ttf = svg2ttf(svg, { ts: 0 });
await writeFile("media/codex-icons.woff", ttf2woff(ttf.buffer));
