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
		const offenders = readdirSync(COMPONENTS, { recursive: true })
			.map(String)
			.filter((name) => name.endsWith(".tsx") && !name.endsWith(".test.tsx"))
			.filter((name) =>
				KEPT_SERVER_TIME.test(readFileSync(join(COMPONENTS, name), "utf8"))
			);
		expect(offenders).toEqual([]);
	});
});
