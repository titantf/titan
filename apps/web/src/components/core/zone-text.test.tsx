/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";

import { ZoneText } from "./zone-text";

const COMPONENTS = join(import.meta.dir, "..");
/** Text from the viewer's zone that React would leave in the server's UTC. */
const KEPT_SERVER_TIME =
	/suppressHydrationWarning\s*>\s*\{(?:format(?:Date|DateTime|Time|EventRange)|whenLines|timeLine|dateTile)\(/;
/** The hook of a list whose first page is in the server's HTML. */
const SERVER_LIST = "/use-endless";
const PLAIN_DATE = /\bformat(?:Viewer)?(?:Date|DateTime)\(/;

const sources = () =>
	readdirSync(COMPONENTS, { recursive: true })
		.map(String)
		.filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
		.map((name) => ({
			name,
			source: readFileSync(join(COMPONENTS, name), "utf8"),
		}));

describe("ZoneText", () => {
	test("prints the text in a span with its class", () => {
		expect(
			renderToStaticMarkup(
				<ZoneText className="block">{() => "4:00 PM UTC"}</ZoneText>
			)
		).toBe('<span class="block">4:00 PM UTC</span>');
	});

	// The events list showed UTC to everybody after a full load (#1476).
	test("no component keeps the server's date or hours", () => {
		const offenders = sources()
			.filter(({ source }) => KEPT_SERVER_TIME.test(source))
			.map(({ name }) => name);
		expect(offenders).toEqual([]);
	});

	// Another day in the server's UTC than in the browser: React #418 (#5643).
	test("a list from the server writes its dates with ViewerDate or StaffTime", () => {
		const offenders = sources()
			.filter(
				({ source }) => source.includes(SERVER_LIST) && PLAIN_DATE.test(source)
			)
			.map(({ name }) => name);
		expect(offenders).toEqual([]);
	});
});
