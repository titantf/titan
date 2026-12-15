import { describe, expect, test } from "bun:test";

import {
	classifyApi,
	classifyPage,
	digestsOf,
	isEmptyData,
	isFailure,
	mainText,
} from "../src/classify";
import { LONG, page } from "./fixtures";

describe("classify", () => {
	test("a healthy page has no flags", () => {
		expect(
			classifyPage({ body: page(LONG), prodGated: false, status: 200 })
		).toEqual([]);
	});

	test("error boundary, digest, 5xx, 404 and empty main are failures", () => {
		const broken = page(
			"Something went wrong on our side. (ref 3227098399)",
			'<script>self.__next_f.push([1,"{\\"digest\\":\\"3227098399\\"}"])</script>'
		);
		const flags = classifyPage({ body: broken, prodGated: false, status: 500 });
		expect(flags).toEqual(["5xx", "error-boundary", "digest:3227098399"]);
		expect(isFailure(flags)).toBe(true);
		expect(
			classifyPage({ body: page(""), prodGated: false, status: 200 })
		).toEqual(["empty-main"]);
		expect(
			classifyPage({ body: page(LONG), prodGated: false, status: 404 })
		).toEqual(["404"]);
	});

	test("a gated 404 and a sign-in redirect are not failures", () => {
		const gated = classifyPage({
			body: page(LONG),
			prodGated: true,
			status: 404,
		});
		expect(gated).toEqual(["gated-404"]);
		expect(isFailure(gated)).toBe(false);
		const login = classifyPage({
			body: "",
			location: "/login?callbackURL=%2Fsettings",
			prodGated: false,
			status: 307,
		});
		expect(login).toEqual(["auth-redirect"]);
	});

	test("a 404 by design: staff pages signed out, a machine page without its query", () => {
		const staff = classifyPage({
			body: page(LONG),
			gate: "staff",
			prodGated: false,
			status: 404,
		});
		expect(staff).toEqual(["staff-404"]);
		expect(isFailure(staff)).toBe(false);
		// Signed in, a person judges whether that session should see it.
		expect(
			classifyPage({
				body: page(LONG),
				gate: "staff",
				prodGated: false,
				signedIn: true,
				status: 404,
			})
		).toEqual(["404"]);
		expect(
			classifyPage({
				body: page(LONG),
				gate: "query",
				prodGated: false,
				signedIn: true,
				status: 404,
			})
		).toEqual(["query-404"]);
	});

	test("maintenance text fails a page, except on /maintenance itself", () => {
		const updating = page(`titan.tf is updating ${LONG}`);
		expect(
			classifyPage({ body: updating, prodGated: false, status: 503 })
		).toEqual(["5xx", "maintenance"]);
		const manual = page(`Under Maintenance ${LONG}`);
		expect(
			classifyPage({
				body: manual,
				prodGated: false,
				route: "/maintenance",
				status: 200,
			})
		).toEqual([]);
		expect(
			classifyPage({ body: manual, prodGated: false, route: "/", status: 200 })
		).toEqual(["maintenance"]);
		for (const text of [
			"titan.tf is importing data.",
			"titan.tf is closed for maintenance.",
		]) {
			expect(
				classifyPage({
					body: page(`${text} ${LONG}`),
					prodGated: false,
					status: 503,
				})
			).toEqual(["5xx", "maintenance"]);
		}
	});

	test("empty states are noted, scripts are not text", () => {
		const body = page(`${LONG} No servers found <script>var x = 1;</script>`);
		expect(mainText(body)).toBe(`${LONG} No servers found`);
		expect(classifyPage({ body, prodGated: false, status: 200 })).toEqual([
			"empty-state:No servers found",
		]);
		expect(
			digestsOf('<template data-dgst="NEXT_HTTP_ERROR_FALLBACK;404">')
		).toEqual([]);
	});

	test("API answers: empty lists, slow calls, errors", () => {
		expect(isEmptyData({ items: [] })).toBe(true);
		expect(isEmptyData([1])).toBe(false);
		expect(classifyApi({ body: '{"items":[]}', ms: 900, status: 200 })).toEqual(
			["empty-data", "slow"]
		);
		expect(classifyApi({ body: "", ms: 10, status: 503 })).toEqual(["5xx"]);
		expect(classifyApi({ body: "", ms: 10, status: 0 })).toEqual(["network"]);
	});

	test("streamed content after </main> counts as the page's text", () => {
		const shell = page(
			"",
			`<div hidden id="S:0"><section>${LONG}</section></div><script>$RC("B:0","S:0")</script>`
		);
		expect(mainText(shell)).toBe(LONG);
		expect(
			classifyPage({ body: shell, prodGated: false, status: 200 })
		).toEqual([]);
	});

	test("a feature switched off is gated, a session wall is noted", () => {
		const off = (code: string) => JSON.stringify({ error: { code } });
		for (const code of ["FEATURE_OFF", "BOT_API_DISABLED"]) {
			const flags = classifyApi({ body: off(code), ms: 10, status: 503 });
			expect(flags).toEqual([`gated:${code}`]);
			expect(isFailure(flags)).toBe(false);
		}
		expect(
			classifyApi({ body: off("FEATURE_OFF"), ms: 10, status: 404 })
		).toEqual(["gated:FEATURE_OFF"]);
		expect(classifyApi({ body: off("INTERNAL"), ms: 10, status: 503 })).toEqual(
			["5xx"]
		);
		const auth = classifyApi({
			body: off("UNAUTHORIZED"),
			ms: 10,
			status: 401,
		});
		expect(auth).toEqual(["auth-required"]);
		expect(isFailure(auth)).toBe(false);
	});

	test("a live stream passes on its first event, silence is noted", () => {
		const event = 'event: online\ndata: {"count":3}\n\n';
		expect(
			classifyApi({ body: event, ms: 20, status: 200, stream: true })
		).toEqual(["stream"]);
		expect(
			classifyApi({ body: "", ms: 5000, status: 200, stream: true })
		).toEqual(["stream-silent"]);
	});
});
