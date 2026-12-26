// Bundles widget/src into public/widget.js and fails when it grows too large.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build, transform } from "esbuild";

const here = path.dirname(fileURLToPath(import.meta.url));
const LIMIT = 20 * 1024;
const TARGET = ["chrome91", "safari15", "firefox91", "edge91"];

/** Makes `import css from "widget-styles"` return styles.css, minified. */
export const styles = {
  name: "widget-styles",
  setup(b) {
    b.onResolve({ filter: /^widget-styles$/ }, () => ({ path: path.join(here, "src/styles.css"), namespace: "widget-styles" }));
    b.onLoad({ filter: /.*/, namespace: "widget-styles" }, async (args) => {
      const { code } = await transform(await readFile(args.path, "utf8"), { loader: "css", minify: true, target: TARGET });
      return { contents: code.trim(), loader: "text", watchFiles: [args.path] };
    });
  },
};

/** Writes widget.js and one widget-<language>.js per extra language. */
export async function buildWidget(outdir = path.join(here, "../public")) {
  await build({
    entryPoints: { widget: path.join(here, "src/index.ts"), "widget-hi": path.join(here, "src/lang/hi.ts") },
    outdir,
    bundle: true,
    minify: true,
    format: "iife",
    target: TARGET,
    charset: "utf8",
    legalComments: "none",
    // Shorten private members (_likeThis) and a few longer names that never leave the bundle.
    mangleProps: /^(_[a-z]\w*|conversationId|hasVisitorMessages|statusText|canRetry|startOver|reattached|showGreeting|transport|scrollable)$/,
    plugins: [styles],
  });
  const size = gzipSync(await readFile(path.join(outdir, "widget.js")), { level: 9 }).length;
  const text = `widget.js: ${(size / 1024).toFixed(1)} KB gzipped (limit ${LIMIT / 1024} KB)`;
  if (size > LIMIT) throw new Error(`${text}. Too large.`);
  return text;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    console.log(await buildWidget());
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
