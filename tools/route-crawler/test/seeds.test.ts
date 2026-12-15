import { describe, expect, test } from "bun:test";

import { apiParamKind, fillPattern, findValue } from "../src/seeds";

describe("seeds", () => {
	test("first value under a key, breadth first", () => {
		const data = { items: [{ owner: { slug: "deep" }, slug: "top" }] };
		expect(findValue(data, ["slug"])).toBe("top");
		expect(findValue({ items: [] }, ["slug"])).toBeUndefined();
		expect(findValue({ items: [{ number: 7 }] }, ["number"])).toBe("7");
	});

	test("a dotted key walks the path, taking the first of each list", () => {
		const data = {
			items: [{ item: { id: "abc" }, seller: { userId: "u1" } }],
			servers: [{ id: "s1", region: "eu" }],
		};
		expect(findValue(data, ["items.item.id"])).toBe("abc");
		expect(findValue(data, ["servers.region"])).toBe("eu");
		expect(findValue(data, ["servers.nope", "items.seller.userId"])).toBe("u1");
		expect(findValue({ servers: [] }, ["servers.id"])).toBeUndefined();
	});

	test("holes filled and encoded; a missing value leaves the route out", () => {
		const values: Record<string, string> = { id: "a b", key: "x" };
		expect(fillPattern("/u/[id]", (name) => values[name])).toBe("/u/a%20b");
		expect(fillPattern("/api/r?key={key}", (name) => values[name])).toBe(
			"/api/r?key=x"
		);
		expect(fillPattern("/u/[nope]", (name) => values[name])).toBeNull();
	});

	test("the longest API prefix decides the kind", () => {
		expect(apiParamKind("/api/events/calendar/{id}", "id")).toBe("calendarId");
		expect(apiParamKind("/api/events/{id}", "id")).toBe("eventId");
		expect(apiParamKind("/api/unknown/{id}", "id")).toBeUndefined();
	});
});
