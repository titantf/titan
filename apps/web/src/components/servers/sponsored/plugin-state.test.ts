import { describe, expect, test } from "bun:test";
import {
	SPONSORED_PLUGIN_ROLLOUTS,
	SPONSORED_PLUGIN_STATES,
	type SponsoredPlugin,
} from "@hype/contracts/sponsored-plugin-uploads";

import { canRemovePlugin, sponsoredPluginState } from "./plugin-state";

const stateOf = (over: Partial<SponsoredPlugin>) =>
	sponsoredPluginState({
		message: "",
		reason: "",
		rollout: null,
		state: "waiting",
		...over,
	});

describe("canRemovePlugin", () => {
	test("only an approved plugin the server has or is about to get", () => {
		expect(
			SPONSORED_PLUGIN_ROLLOUTS.filter((rollout) =>
				canRemovePlugin({ rollout, state: "approved" })
			)
		).toEqual(["waiting", "loaded", "failed", "off"]);
		expect(canRemovePlugin({ rollout: null, state: "waiting" })).toBe(false);
		expect(canRemovePlugin({ rollout: null, state: "refused" })).toBe(false);
	});
});

describe("sponsoredPluginState", () => {
	test("every state and every step of an approved plugin has a name", () => {
		for (const state of SPONSORED_PLUGIN_STATES) {
			expect(stateOf({ state }).label).not.toBe("");
		}
		const labels = SPONSORED_PLUGIN_ROLLOUTS.map(
			(rollout) => stateOf({ rollout, state: "approved" }).label
		);
		expect(new Set(labels).size).toBe(SPONSORED_PLUGIN_ROLLOUTS.length);
	});

	test("a refused plugin says why", () => {
		expect(stateOf({ reason: "It reads keys", state: "refused" })).toEqual({
			label: "Refused",
			text: "It reads keys",
			tone: "bad",
		});
	});

	test("one that did not load says what SourceMod said", () => {
		expect(
			stateOf({
				message: "Native Foo was not found",
				rollout: "failed",
				state: "approved",
			}).text
		).toContain("Native Foo was not found");
	});
});
