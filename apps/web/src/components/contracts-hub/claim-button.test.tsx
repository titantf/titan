/// <reference types="bun" />

// Claiming with a bonus still open asks first, by the time of the server: a
// device clock that is ahead must not skip the question (#5945).
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { ClaimButton } from "./claim-button";
import { BLANK, credits, task } from "./sample-parts";
import type { HubContract } from "./types";

const NOW = Date.UTC(2026, 11, 31, 12, 0, 0);
const HOUR = 3_600_000;
const JOB: HubContract = {
	...BLANK,
	deadline: new Date(NOW + 2 * HOUR).toISOString(),
	id: "job",
	kind: "job",
	rewards: [credits(2000)],
	status: "complete",
	tasks: [{ ...task("heal", 400, 1000), bonusCents: 500 }],
};

/** Presses the button once and answers what was claimed without a question. */
function claimedAtOnce(nowMs: number): string[] {
	const claimed: string[] = [];
	let press: (() => void) | undefined;
	function Probe() {
		const shown = ClaimButton({
			contracts: [JOB],
			nowMs,
			onClaim: (ids) => {
				claimed.push(...ids);
			},
		}) as ReactElement<{ children: ReactElement<{ onClick: () => void }>[] }>;
		press = shown.props.children[0]?.props.onClick;
		return null;
	}
	renderToStaticMarkup(<Probe />);
	press?.();
	return claimed;
}

describe("ClaimButton", () => {
	afterEach(() => {
		setSystemTime();
	});

	test("asks while the bonus can be earned, with the device hours ahead", () => {
		setSystemTime(new Date(NOW + 3 * HOUR));
		expect(claimedAtOnce(NOW)).toEqual([]);
	});

	test("claims at once when the time is over, with the device behind", () => {
		setSystemTime(new Date(NOW));
		expect(claimedAtOnce(NOW + 3 * HOUR)).toEqual(["job"]);
	});
});
