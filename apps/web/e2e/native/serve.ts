// Static server for the Expo web export (`expo export --platform web`):
// files from DIST; with output "static" a route's pre-rendered HTML
// (`/market` → market.html, `/events` → events/index.html, `/events/x` →
// events/[id].html, else +not-found.html, like `expo serve`); with output
// "single" (app.json) every other path gets index.html (client routing).
//
//   bun apps/web/e2e/native/serve.ts <dist-dir> [port]
import { existsSync, readdirSync, statSync } from "node:fs";
import { join, normalize } from "node:path";

import { file as bunFile, serve } from "bun";

const [, , distArg, portArg] = process.argv;
const port = Number(portArg ?? 3302);
if (!(distArg && existsSync(join(distArg, "index.html")))) {
	console.error("usage: bun serve.ts <dist-dir-with-index.html> [port]");
	process.exit(1);
}
const dist = normalize(distArg);

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();
const DYNAMIC_RE = /^\[[^\]]+\]$/u;

/** Pre-rendered HTML for `segments` under `dir` (static names win over `[param]`). */
function routeHtml(dir: string, segments: string[]): string | null {
	const [head, ...rest] = segments;
	if (head === undefined) {
		const index = join(dir, "index.html");
		return isFile(index) ? index : null;
	}
	if (rest.length === 0 && isFile(join(dir, `${head}.html`))) {
		return join(dir, `${head}.html`);
	}
	if (existsSync(join(dir, head)) && statSync(join(dir, head)).isDirectory()) {
		const found = routeHtml(join(dir, head), rest);
		if (found) {
			return found;
		}
	}
	if (!existsSync(dir)) {
		return null;
	}
	for (const entry of readdirSync(dir)) {
		const name = entry.replace(/\.html$/u, "");
		if (!DYNAMIC_RE.test(name)) {
			continue;
		}
		if (rest.length === 0 && entry.endsWith(".html")) {
			return join(dir, entry);
		}
		if (statSync(join(dir, entry)).isDirectory()) {
			const found = routeHtml(join(dir, entry), rest);
			if (found) {
				return found;
			}
		}
	}
	return null;
}

const HTML = { "content-type": "text/html; charset=utf-8" };

serve({
	fetch(req) {
		const { pathname } = new URL(req.url);
		const rel = normalize(decodeURIComponent(pathname)).replace(
			/^(?:\.\.[/\\])+/u,
			""
		);
		const file = join(dist, rel);
		if (file.startsWith(dist) && isFile(file)) {
			return new Response(bunFile(file));
		}
		const html = routeHtml(dist, rel.split("/").filter(Boolean));
		if (html) {
			return new Response(bunFile(html), { headers: HTML });
		}
		const notFound = join(dist, "+not-found.html");
		if (isFile(notFound)) {
			return new Response(bunFile(notFound), { headers: HTML, status: 404 });
		}
		return new Response(bunFile(join(dist, "index.html")), { headers: HTML });
	},
	port,
});
console.log(`native web export on http://localhost:${port}`);
