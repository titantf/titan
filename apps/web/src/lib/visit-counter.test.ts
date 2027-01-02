/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { buildCsp } from "@/lib/csp";
import {
	COUNTER_DOMAIN,
	COUNTER_SRC,
	VISIT_COUNTER_SCRIPT,
} from "@/lib/visit-counter";

interface Added {
	async?: boolean;
	attributes: Record<string, string>;
	src?: string;
}
type Listener = (event: { isTrusted: boolean }) => void;

/** Runs the script in a page that `referrer` sent. */
function open(referrer: string) {
	const added: Added[] = [];
	const listeners = new Map<string, Listener>();
	new Function(
		"document",
		"location",
		"addEventListener",
		"removeEventListener",
		VISIT_COUNTER_SCRIPT
	)(
		{
			createElement: () => {
				const attributes: Record<string, string> = {};
				return {
					attributes,
					setAttribute: (name: string, value: string) => {
						attributes[name] = value;
					},
				};
			},
			head: { appendChild: (script: Added) => added.push(script) },
			referrer,
		},
		{ host: "titan.tf" },
		(name: string, listener: Listener) => listeners.set(name, listener),
		(name: string) => listeners.delete(name)
	);
	return { added, listeners };
}

describe("the visit counter of a signed-out visitor", () => {
	test("waits for input when no site sent the visit", () => {
		const { added, listeners } = open("");
		expect(added).toHaveLength(0);
		listeners.get("pointermove")?.({ isTrusted: false });
		expect(added).toHaveLength(0);
		listeners.get("pointermove")?.({ isTrusted: true });
		expect(added).toHaveLength(1);
		expect(added[0]?.src).toBe(COUNTER_SRC);
		expect(added[0]?.async).toBe(true);
		expect(added[0]?.attributes["data-domain"]).toBe(COUNTER_DOMAIN);
		expect(listeners.size).toBe(0);
	});

	test("counts a phone and a keyboard too", () => {
		for (const name of ["touchstart", "keydown", "wheel", "pointerdown"]) {
			const { added, listeners } = open("");
			listeners.get(name)?.({ isTrusted: true });
			expect(added).toHaveLength(1);
		}
	});

	test("counts at once when another site sent the visit", () => {
		const { added, listeners } = open("https://www.google.com/");
		expect(added).toHaveLength(1);
		expect(listeners.size).toBe(0);
	});

	test("waits when the source is this site or no address", () => {
		expect(open("https://titan.tf/u/abc").added).toHaveLength(0);
		expect(open("about").added).toHaveLength(0);
	});

	test("the page policy lets it reach the counter", () => {
		expect(buildCsp("n")).toContain(new URL(COUNTER_SRC).origin);
	});
});
