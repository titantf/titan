// The site's scripts and styles, sent as the Brotli copies the image build
// wrote beside them (write.ts, #1459). Next only knows gzip, and Cloudflare
// packs that again in a hurry; a copy packed once with time to spare is about
// a sixth smaller, and Cloudflare passes it on as it is.
//
// Loaded before the server (apps/web/Dockerfile: `node --import`): a request
// for a file that has a copy is handed to Next as a request for the copy, so
// caching, ranges and the security headers stay Next's own. It also makes the
// pages' early hints usable (plainHints) and complete (sharedStyles). Not
// loaded in dev or by a plain `next start`.

import { existsSync, readdirSync } from "node:fs";
import http, {
	type IncomingMessage,
	type RequestListener,
	type ServerResponse,
} from "node:http";
import { join } from "node:path";

const PREFIX = "/_next/static/";
const COPY = ".br";
const TYPES: Record<string, string> = {
	css: "text/css; charset=UTF-8",
	js: "application/javascript; charset=UTF-8",
};

/** The addresses that have a Brotli copy, from the files of `.next/static`. */
export const withCopies = (files: readonly string[]): Set<string> =>
	new Set(
		files
			.filter((file) => file.endsWith(COPY))
			.map((file) => PREFIX + file.slice(0, -COPY.length).replaceAll("\\", "/"))
	);

/** Whether an Accept-Encoding header takes Brotli (`br;q=0` refuses it). */
export const takesBrotli = (accept: string | undefined): boolean =>
	(accept ?? "").split(",").some((part) => {
		const [name, ...params] = part.split(";").map((word) => word.trim());
		return (
			name === "br" &&
			!params.some(
				(word) => word.startsWith("q=") && Number(word.slice(2)) === 0
			)
		);
	});

/** Points a request at the Brotli copy of its file, when there is one. */
export function sendCopy(
	copies: ReadonlySet<string>,
	req: Pick<IncomingMessage, "headers" | "url">,
	res: Pick<ServerResponse, "setHeader">
): void {
	const url = req.url ?? "";
	const cut = url.indexOf("?");
	const path = cut === -1 ? url : url.slice(0, cut);
	const type = TYPES[path.slice(path.lastIndexOf(".") + 1)];
	if (!(type && copies.has(path))) {
		return;
	}
	res.setHeader("Vary", "Accept-Encoding");
	if (!takesBrotli(req.headers["accept-encoding"])) {
		return;
	}
	req.url = path + COPY + url.slice(path.length);
	res.setHeader("Content-Encoding", "br");
	res.setHeader("Content-Type", type);
}

const KEYED_HINT = /(<[^>]*>[^,<]*; as="(?:font|style)"[^,<]*); nonce="[^"]*"/g;

/**
 * A page's Link header without the nonce on its font and stylesheets.
 * Cloudflare sends these links ahead of the page (103 Early Hints), and Chrome
 * drops a whole link there when it has an attribute it does not know, such as
 * `nonce`. The policy allows both from 'self' (lib/csp.ts), so they need none.
 * A script needs its nonce and keeps it.
 */
export const plainHints = (link: string): string =>
	link.replace(KEYED_HINT, "$1");

const STYLE_HINT = /<[^>]*>[^,<]*; as="style"[^,<]*/g;
const FONT_HINT = '; as="font"';

/**
 * The stylesheets to add to a page's (plain) Link header. React names them
 * there only while a part of the page is still being drawn: a page that is
 * ready in one go names its font alone, and the browser learns of the 100 KB
 * stylesheet every page waits for with the page itself (#1459). So this keeps
 * the stylesheets that every page with a list had in it, once two lists
 * differed: before that a page's own sheet looks like a shared one.
 */
export function sharedStyles(): (link: string) => readonly string[] {
	let shared: readonly string[] = [];
	let lists = 0;
	return (link) => {
		const named: readonly string[] = link.match(STYLE_HINT) ?? [];
		if (named.length === 0) {
			return lists > 1 && link.includes(FONT_HINT) ? shared : [];
		}
		const both =
			lists === 0 ? named : shared.filter((style) => named.includes(style));
		if (both.length !== shared.length || both.length !== named.length) {
			lists += 1;
		}
		shared = both;
		return [];
	};
}

/** Makes a response write its Link header through the two above. */
export function sendPlainHints(
	res: Pick<ServerResponse, "setHeader">,
	missing: ReturnType<typeof sharedStyles>
): void {
	const { setHeader } = res;
	res.setHeader = function set(this: ServerResponse, name, value) {
		if (name.toLowerCase() !== "link") {
			return setHeader.call(this, name, value);
		}
		const link = plainHints([value].flat().join(", "));
		return setHeader.call(this, name, [link, ...missing(link)].join(", "));
	};
}

const folder = join(process.cwd(), ".next/static");
const written = withCopies(
	existsSync(folder)
		? (readdirSync(folder, { recursive: true }) as string[])
		: []
);

const missingStyles = sharedStyles();
const { createServer } = http;
Object.assign(http, {
	createServer(...args: unknown[]) {
		const listener = args.at(-1);
		if (typeof listener === "function") {
			args[args.length - 1] = ((req, res) => {
				sendCopy(written, req, res);
				sendPlainHints(res, missingStyles);
				listener(req, res);
			}) satisfies RequestListener;
		}
		return Reflect.apply(createServer, http, args);
	},
});
if (written.size > 0) {
	console.log(`${written.size} scripts and styles have a Brotli copy`);
}
