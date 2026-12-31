"use client";

import type { CrashView } from "@hype/contracts/crash";

import { CrashGraph } from "@/components/beui/crash-graph";
import { CRASH_RATE, flightOf } from "./crash-state";
import { useFlight, useStaysStill } from "./use-crash";

/** 231 hundredths as the 2.31 of the drawing. */
const plain = (multiplier: number | null) =>
	multiplier === null ? null : multiplier / 100;

/**
 * The paper plane of a round, from the server's answer and clock only. Loaded
 * by itself (climb.tsx), so no other page gets the animation library.
 */
export function CrashFlight({
	boarding,
	clockOffset,
	flying,
	ms,
	view,
}: {
	boarding: boolean;
	clockOffset: number;
	flying: boolean;
	/** The table's clock, which is there before this one has started. */
	ms: number;
	view: CrashView;
}) {
	const still = useStaysStill();
	const smooth = useFlight(view.round.startsAt, clockOffset, flying, true);
	const flight = flightOf({
		boarding,
		flying,
		ms: Math.max(ms, smooth),
		still,
		view,
	});
	return (
		<CrashGraph
			cashed={plain(flight.cashed)}
			crashed={flight.phase === "crashed"}
			others={flight.others.map((multiplier) => multiplier / 100)}
			rate={CRASH_RATE}
			round={flight.round}
			seconds={flight.seconds}
			still={still}
			target={plain(flight.target)}
		/>
	);
}
