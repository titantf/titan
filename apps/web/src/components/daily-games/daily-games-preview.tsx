"use client";

import { useEffect, useRef, useState } from "react";

import { DailyGamesView } from "./daily-games-view";
import { viewPlay } from "./rules/play";
import { weeklyBonusBase } from "./rules/rewards";
import type { SampleStateName, SampleWorld } from "./sample-daily-games";
import {
	SAMPLE_NOW,
	SAMPLE_POOL,
	sampleWorld,
	worldState,
} from "./sample-daily-games";
import {
	claimInWorld,
	clearPlay,
	moveInWorld,
	startInWorld,
} from "./sample-server";
import type { Reward } from "./types";

/** How long the sample server takes to answer. */
const LATENCY_MS = 250;
const PUBLIC_BONUS = weeklyBonusBase(SAMPLE_POOL);

/**
 * Daily Games on sample data (dev preview, no API call). The sample server
 * runs the real rules, so the coin can be claimed and every game played to
 * the end. The clock stands still at `SAMPLE_NOW`.
 */
export function DailyGamesPreview({ state }: { state: SampleStateName }) {
	const [world, setWorld] = useState<SampleWorld | null>(() =>
		sampleWorld(state)
	);
	const [pending, setPending] = useState(false);
	const [weeklyBonus, setWeeklyBonus] = useState<Reward[] | null>(null);
	const timer = useRef<number | undefined>(undefined);
	const latest = useRef(world);
	useEffect(() => {
		latest.current = world;
	}, [world]);
	useEffect(() => () => window.clearTimeout(timer.current), []);

	/** Answers like a server would: a moment later. Null changes nothing. */
	const request = (answer: (current: SampleWorld) => SampleWorld | null) => {
		if (pending) {
			return;
		}
		setPending(true);
		timer.current = window.setTimeout(() => {
			const next = latest.current ? answer(latest.current) : null;
			if (next) {
				setWorld(next);
			}
			setPending(false);
		}, LATENCY_MS);
	};

	return (
		<DailyGamesView
			now={SAMPLE_NOW}
			onClaim={() =>
				request((current) => {
					const claimed = claimInWorld(current, SAMPLE_NOW);
					setWeeklyBonus(claimed?.weeklyBonus ?? null);
					return claimed?.world ?? null;
				})
			}
			onClosePlay={() => setWorld((current) => current && clearPlay(current))}
			onDismissBonus={() => setWeeklyBonus(null)}
			onMove={(move) => request((current) => moveInWorld(current, move))}
			onStart={(game) =>
				request((current) => startInWorld(current, game, SAMPLE_NOW))
			}
			pending={pending}
			play={world?.record ? viewPlay(world.record, SAMPLE_POOL) : null}
			publicBonus={PUBLIC_BONUS}
			state={world ? worldState(world, SAMPLE_NOW) : null}
			weeklyBonus={weeklyBonus}
		/>
	);
}
