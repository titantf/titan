/// <reference types="bun" />

// A finger opens a hint only on a real button (TapTip): on a plain span the
// ping, the boost and the badges said nothing on an iPad or a phone.
import { describe, expect, test } from "bun:test";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { BoostBadge } from "./boosts/boost-badge";
import type { RowPing } from "./browser-model";
import { PingMeter } from "./ping-meter";
import { TapHint } from "./tap-hint";

const html = (node: Parameters<typeof renderWithSwitches>[0]) =>
	renderWithSwitches(node, null);

describe("hints of a server open for a finger", () => {
	test("a hint is a button with a touch area of its own", () => {
		const hint = html(
			<TapHint label="Locked" tip="Needs a password">
				<i />
			</TapHint>
		);
		expect(hint).toStartWith("<button");
		expect(hint).toContain('type="button"');
		expect(hint).toContain('aria-label="Locked"');
		expect(hint).toContain("pointer-coarse:after:absolute");
	});

	test("the ping, with a number and without one", () => {
		const pings: RowPing[] = [
			{ state: "none" },
			{ state: "failed" },
			{
				at: 1,
				grade: "great",
				jitter: 0,
				ms: 18,
				refreshing: false,
				state: "ok",
			},
		];
		for (const ping of pings) {
			expect(html(<PingMeter ping={ping} />)).toStartWith("<button");
		}
	});

	test("who boosts a server", () => {
		expect(
			html(
				<BoostBadge
					boost={{
						boosts: 1,
						level: 1,
						mode: "play",
						players: [],
						xpEndsAt: null,
					}}
				/>
			)
		).toStartWith("<button");
	});
});
