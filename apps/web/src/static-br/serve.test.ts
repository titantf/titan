import { describe, expect, test } from "bun:test";

import {
	plainHints,
	sendCopy,
	sendPlainHints,
	sharedStyles,
	takesBrotli,
	withCopies,
} from "./serve";

const COPIES = withCopies([
	"chunks/a.js",
	"chunks/a.js.br",
	"chunks\\b.css.br",
]);

function ask(url: string, accept?: string) {
	const headers: Record<string, unknown> = {};
	const req = { headers: { "accept-encoding": accept }, url };
	sendCopy(COPIES, req, {
		setHeader(name: string, value: unknown) {
			headers[name] = value;
			return this as never;
		},
	});
	return { headers, url: req.url };
}

describe("the Brotli copies of the site's scripts and styles", () => {
	test("a browser that takes Brotli gets the copy, under its own type", () => {
		expect(ask("/_next/static/chunks/a.js?dpl=1", "gzip, br")).toEqual({
			headers: {
				"Content-Encoding": "br",
				"Content-Type": "application/javascript; charset=UTF-8",
				Vary: "Accept-Encoding",
			},
			url: "/_next/static/chunks/a.js.br?dpl=1",
		});
		expect(ask("/_next/static/chunks/b.css", "br").headers).toMatchObject({
			"Content-Type": "text/css; charset=UTF-8",
		});
	});

	test("one that does not gets the file, kept apart in caches", () => {
		expect(ask("/_next/static/chunks/a.js", "gzip")).toEqual({
			headers: { Vary: "Accept-Encoding" },
			url: "/_next/static/chunks/a.js",
		});
	});

	test("a file without a copy, and every page, stays as it is", () => {
		for (const url of ["/_next/static/chunks/c.js", "/forum", "/a.js"]) {
			expect(ask(url, "br")).toEqual({ headers: {}, url });
		}
	});

	test("reads what the browser says it takes", () => {
		expect(takesBrotli("gzip, deflate, br, zstd")).toBe(true);
		expect(takesBrotli("br;q=0.5")).toBe(true);
		expect(takesBrotli("gzip, br;q=0")).toBe(false);
		expect(takesBrotli("gzip, brotli")).toBe(false);
		expect(takesBrotli(undefined)).toBe(false);
	});
});

describe("the files a page names ahead of itself", () => {
	const FONT =
		'</_next/static/media/a.woff2>; rel=preload; as="font"; crossorigin=""';
	const STYLE = '</_next/static/chunks/a.css>; rel=preload; as="style"';
	const SCRIPT =
		'</_next/static/chunks/a.js>; rel=preload; as="script"; nonce="a+/1=="';
	const PICTURE = '<https://cdn.example/a.jpg>; rel=preload; as="image"';

	test("the font and the styles carry no nonce, which Chrome refuses", () => {
		expect(
			plainHints(
				`${FONT}; nonce="a+/1=="; type="font/woff2", ${STYLE}; nonce="a+/1==", ${STYLE}; nonce="a+/1=="`
			)
		).toBe(`${FONT}; type="font/woff2", ${STYLE}, ${STYLE}`);
	});

	test("a script keeps its own, and a picture stays as it is", () => {
		for (const link of [
			SCRIPT,
			PICTURE,
			`${STYLE}, ${SCRIPT}`,
			`${PICTURE}, ${SCRIPT}`,
		]) {
			expect(plainHints(link)).toBe(link);
		}
	});

	test("only the Link header of a response changes", () => {
		const headers: Record<string, unknown> = {};
		const res = {
			setHeader(name: string, value: unknown) {
				headers[name] = value;
				return this as never;
			},
		};
		sendPlainHints(res, () => []);
		const keyed = `${STYLE}; nonce="a"`;
		res.setHeader("link", keyed);
		res.setHeader("Link", [keyed, PICTURE]);
		res.setHeader("X-Other", keyed);
		expect(headers).toEqual({
			Link: `${STYLE}, ${PICTURE}`,
			link: STYLE,
			"X-Other": keyed,
		});
	});

	const sheet = (name: string) =>
		`</_next/static/chunks/${name}.css>; rel=preload; as="style"`;
	const page = (...names: string[]) => [FONT, ...names.map(sheet)].join(", ");

	test("a page that names no styles gets those every other page names", () => {
		const missing = sharedStyles();
		expect(missing(FONT)).toEqual([]);
		expect(missing(page("site", "base", "shop"))).toEqual([]);
		// One page's list does not tell which sheets are its own.
		expect(missing(page("site", "base", "shop"))).toEqual([]);
		expect(missing(FONT)).toEqual([]);
		expect(missing(page("site", "base", "events"))).toEqual([]);
		expect(missing(FONT)).toEqual([sheet("site"), sheet("base")]);
		expect(missing(page("site", "base"))).toEqual([]);
		expect(missing(FONT)).toEqual([sheet("site"), sheet("base")]);
		expect(missing(PICTURE)).toEqual([]);
	});

	test("the added styles follow the font in the same header", () => {
		const headers: Record<string, unknown> = {};
		const missing = sharedStyles();
		const send = (link: string) => {
			const res = {
				setHeader(name: string, value: unknown) {
					headers[name] = value;
					return this as never;
				},
			};
			sendPlainHints(res, missing);
			res.setHeader("Link", link);
			return headers.Link;
		};
		const shop = page("base", "shop");
		expect(send(shop)).toBe(shop);
		expect(send(page("base", "events"))).toBe(page("base", "events"));
		expect(send(FONT)).toBe(page("base"));
	});
});
