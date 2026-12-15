/// <reference types="bun" />
// What the app serves, read from the files of src/app and the docs content,
// for the tests that follow links (legacy-redirects, internal-links).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export const WEB = join(import.meta.dir, "../../..");
export const APP = join(WEB, "src/app");
export const DOCS_CONTENT = join(WEB, "../fumadocs/content/docs");

/** A route group's folder: not a part of the URL. */
export const GROUP = /^\(.+\)$/;
/** One `:name`, `:name(regex)` or `:name*` segment of a redirect source. */
export const PARAM = /^:(\w+)(?:\((.+)\))?([*+])?$/;
const SOURCE_FILE = /\.(tsx?|mdx?)$/;
const CATCH_ALL = /^\[\.\.\.\w+\]$/;
const OPTIONAL_CATCH_ALL = /^\[\[\.\.\.\w+\]\]$/;
const DYNAMIC = /^\[\w+\]$/;
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const DOCS_INDEX = /(?:^|\/)index$/;
const BACKSLASH = /\\/g;
const MDX = /\.mdx$/;
const CODE_FENCE = /^```[\s\S]*?^```/gm;
const HEADING = /^#{1,6}\s+(.+)$/gm;
const CUSTOM_ID = /\s*\[#([\w-]+)\]\s*$/;
const NOT_SLUG = /[^\p{L}\p{N}\s_-]/gu;
const SPACE = /\s/g;

const escapeRegex = (text: string) => text.replace(REGEX_SPECIAL, "\\$&");

/** Every page or route handler of the app as a path regex. */
export function servedRoutes(
	dir = APP,
	prefix = "",
	out: { pattern: RegExp; route: string }[] = []
): { pattern: RegExp; route: string }[] {
	if (existsSync(join(dir, "page.tsx")) || existsSync(join(dir, "route.ts"))) {
		out.push({ pattern: new RegExp(`^${prefix || "/"}$`), route: prefix });
	}
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (!statSync(path).isDirectory()) {
			continue;
		}
		let part: string;
		if (GROUP.test(name)) {
			part = "";
		} else if (OPTIONAL_CATCH_ALL.test(name)) {
			part = "(?:/.*)?";
		} else if (CATCH_ALL.test(name)) {
			part = "/.+";
		} else if (DYNAMIC.test(name)) {
			part = "/[^/]+";
		} else {
			part = `/${escapeRegex(name)}`;
		}
		servedRoutes(path, prefix + part, out);
	}
	return out;
}

/** A Next.js redirect `source` as a regex (the forms this file uses). */
export function sourcePattern(source: string): RegExp {
	let re = "";
	for (const part of source.split("/").slice(1)) {
		const param = PARAM.exec(part);
		if (!param) {
			re += `/${escapeRegex(part)}`;
		} else if (param[3] === "*") {
			re += "(?:/.*)?";
		} else if (param[3] === "+") {
			re += "/.+";
		} else {
			re += `/(?:${param[2] ?? "[^/]+"})`;
		}
	}
	return new RegExp(`^${re || "/"}$`);
}

/** Every source file below a folder (ts, tsx, md, mdx). */
export function sourceFiles(dir: string, out: string[] = []): string[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) {
			if (name !== "node_modules") {
				sourceFiles(path, out);
			}
		} else if (SOURCE_FILE.test(name)) {
			out.push(path);
		}
	}
	return out;
}

/** The heading anchors of one docs page, as the docs renderer names them. */
function anchorsOf(mdx: string): Set<string> {
	const anchors = new Set<string>();
	for (const [, heading = ""] of mdx
		.replace(CODE_FENCE, "")
		.matchAll(HEADING)) {
		const custom = CUSTOM_ID.exec(heading)?.[1];
		anchors.add(
			custom ??
				heading.trim().toLowerCase().replace(NOT_SLUG, "").replace(SPACE, "-")
		);
	}
	return anchors;
}

/** Every docs page (`/docs/help/tickets`) with its heading anchors. */
export function docsPages(): Map<string, Set<string>> {
	return new Map(
		sourceFiles(DOCS_CONTENT)
			.filter((file) => MDX.test(file))
			.map((file) => {
				const slug = relative(DOCS_CONTENT, file)
					.replace(BACKSLASH, "/")
					.replace(MDX, "")
					.replace(DOCS_INDEX, "");
				return [
					slug ? `/docs/${slug}` : "/docs",
					anchorsOf(readFileSync(file, "utf8")),
				];
			})
	);
}
