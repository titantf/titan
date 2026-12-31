/// <reference types="bun" />
// The first minutes of January: the game is closed, and a December run that
// the server did not answer for can still wait in this browser.
import { expect, test } from "bun:test";
import { sleighSeason } from "@hype/contracts/sleigh-season";
import {
	Children,
	isValidElement,
	type ReactElement,
	type ReactNode,
} from "react";

import { SleighClosed } from "./sleigh-closed";
import { SleighLateRuns } from "./sleigh-late-runs";
import { readUnsent, UNSENT_KEY } from "./sleigh-unsent";

const NEW_YEAR = Date.UTC(2027, 0, 1);
const MINUTE = 60_000;

test("the closed page sends the runs that wait (#6063)", () => {
	const season = sleighSeason(new Date(NEW_YEAR + MINUTE));
	expect(season.open).toBe(false);
	const page: ReactElement<{ children: ReactNode }> = SleighClosed({
		season,
	});
	const parts = Children.toArray(page.props.children);
	expect(
		parts.some((part) => isValidElement(part) && part.type === SleighLateRuns)
	).toBe(true);
});

test("a run of the last evening still waits after midnight", () => {
	const flight = {
		body: { steers: [], throws: [], ticks: 600 },
		key: "key",
		runId: "run",
		startedAt: new Date(NEW_YEAR - 10 * MINUTE).toISOString(),
	};
	const storage = {
		getItem: (key: string) =>
			key === UNSENT_KEY ? JSON.stringify([flight]) : null,
		setItem: () => undefined,
	};
	expect(readUnsent(storage, NEW_YEAR + 5 * MINUTE)).toHaveLength(1);
	expect(readUnsent(storage, NEW_YEAR + 60 * MINUTE)).toHaveLength(0);
});
