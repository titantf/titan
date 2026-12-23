/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { KillstreakLine, killstreakText } from "./killstreak-line";

describe("killstreak line", () => {
	test("names the tier and the sheen", () => {
		expect(killstreakText({ killstreak: 3, sheen: 7 })).toBe(
			"Professional Killstreak, Hot Rod sheen"
		);
		expect(killstreakText({ killstreak: 1 })).toBe("Killstreak");
		expect(killstreakText({})).toBe("");
	});

	test("shows only on a weapon that has one", () => {
		const html = (killstreak?: number) =>
			renderToStaticMarkup(
				<KillstreakLine
					onChange={() => undefined}
					pick={{ defindex: 18, killstreak }}
				/>
			);
		expect(html(2)).toContain("Specialized Killstreak");
		expect(html(2)).toContain("Remove the killstreak");
		expect(html()).toBe("");
	});
});
