import { describe, expect, test } from "bun:test";

import { parseRenderRequest } from "./render-params";

const manifest = "/assets/tf2/9000/manifest.json";
const look = (value: unknown) => JSON.stringify(value);

describe("parseRenderRequest", () => {
	test("a full request", () => {
		expect(
			parseRenderRequest({
				bg: "team",
				look: look({
					class: "soldier",
					items: [{ def: 378, effect: 13, paint: 0xe6_e6_e6 }],
					team: "blu",
				}),
				manifest,
				view: "full",
			})
		).toEqual({
			background: "team",
			look: {
				class: "soldier",
				items: [{ def: 378, effect: 13, paint: 0xe6_e6_e6 }],
				team: "blu",
			},
			manifestUrl: manifest,
			view: "full",
		});
	});

	test("defaults: bust, transparent, RED", () => {
		const request = parseRenderRequest({
			look: look({ class: "spy", items: [] }),
			manifest,
		});
		expect(request?.view).toBe("bust");
		expect(request?.background).toBe("transparent");
		expect(request?.look.team).toBe("red");
	});

	test("the head view (bounty trophy); anything unknown is bust", () => {
		const base = { look: look({ class: "spy", items: [] }), manifest };
		expect(parseRenderRequest({ ...base, view: "head" })?.view).toBe("head");
		expect(parseRenderRequest({ ...base, view: "torso" })?.view).toBe("bust");
		expect(parseRenderRequest({ ...base, view: ["head", "full"] })?.view).toBe(
			"head"
		);
	});

	test("the manifest must be the asset tool's own path", () => {
		const good = look({ class: "spy", items: [] });
		for (const bad of [
			"https://evil.example/manifest.json",
			"//evil.example/assets/tf2/1/manifest.json",
			"/assets/tf2/../../api/manifest.json",
			"/assets/tf2/1/2/manifest.json",
			"/assets/other/1/manifest.json",
			"/assets/tf2/1/manifest.json?x=1",
		]) {
			expect(parseRenderRequest({ look: good, manifest: bad })).toBeNull();
		}
		expect(parseRenderRequest({ look: good })).toBeNull();
	});

	test("a malformed look gives null", () => {
		for (const bad of [
			"not json",
			look(null),
			look({ class: "robot", items: [] }),
			look({ class: "spy" }),
			look({ class: "spy", items: [{ def: 1.5 }] }),
			look({ class: "spy", items: [{ def: -1 }] }),
			look({ class: "spy", items: [{ effect: 13 }] }),
			look({ class: "spy", items: [{ def: "378" }] }),
			look({
				class: "spy",
				items: Array.from({ length: 9 }, () => ({ def: 1 })),
			}),
		]) {
			expect(parseRenderRequest({ look: bad, manifest })).toBeNull();
		}
		expect(parseRenderRequest({ manifest })).toBeNull();
	});

	test("unknown fields are dropped", () => {
		const request = parseRenderRequest({
			look: look({ class: "spy", items: [{ def: 1, url: "x" }], extra: 1 }),
			manifest,
		});
		expect(request?.look).toEqual({
			class: "spy",
			items: [{ def: 1 }],
			team: "red",
		});
	});
});
