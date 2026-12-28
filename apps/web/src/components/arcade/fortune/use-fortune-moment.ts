"use client";

/**
 * The attack or raid on show over the map (the "moment"): it starts when the
 * server has one waiting, keeps a copy of the target while it plays, and ends
 * when the player presses Continue. Every number still comes from the
 * server's answers (see ./use-fortune).
 */
import type {
	FortuneAttackResult,
	FortunePending,
	FortunePendingAttack,
	FortunePendingRaid,
} from "@hype/contracts/fortune";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import type { FarmQueryState } from "@/components/arcade/farm/farm-refetch";
import { playTf2Sound } from "@/lib/tf2-sound-player";
import { newestAttack } from "./fortune-attack-view";
import type { FortuneRaidCrate } from "./fortune-raid";
import { askFortuneAgainIn } from "./fortune-refetch";
import {
	FORTUNE_KEY,
	type useFortuneActions,
	useSecondsSince,
} from "./use-fortune";

/** A crate shakes at least this long before it opens. */
const MIN_OPEN_MS = 450;

interface AttackMoment {
	aimed: string | null;
	kind: "attack";
	pending: FortunePendingAttack;
	result: FortuneAttackResult | null;
	/** When `pending` arrived, for its countdown. */
	since: number;
}

interface RaidMoment {
	crates: FortuneRaidCrate[];
	done: boolean;
	kind: "raid";
	pending: FortunePendingRaid;
	picking: number | null;
	since: number;
	total: number;
}

export type FortuneMoment = AttackMoment | RaidMoment;

/**
 * Asks for the game again when one of its countdowns runs out, and after a
 * pause when that failed (see ./fortune-refetch).
 */
export function useRefetchAtZero(
	seconds: number | null,
	query: FarmQueryState
) {
	const queryClient = useQueryClient();
	const wait = askFortuneAgainIn(seconds, query);
	useEffect(() => {
		if (wait === null) {
			return;
		}
		const timer = setTimeout(() => {
			queryClient.invalidateQueries({ exact: true, queryKey: FORTUNE_KEY });
		}, wait);
		return () => clearTimeout(timer);
	}, [wait, queryClient]);
}

export function useFortuneMoment({
	actions,
	held,
	live,
	query,
	reduced,
}: {
	actions: ReturnType<typeof useFortuneActions>;
	/** A spin is playing: nothing new shows until it ends. */
	held: boolean;
	/** The attack or raid waiting on the server, or null. */
	live: FortunePending | null;
	/** The game's query, for the pause after a failed refresh. */
	query: FarmQueryState;
	reduced: boolean;
}) {
	const [moment, setMoment] = useState<FortuneMoment | null>(null);

	// An attack or a raid waiting on the server becomes the moment on show,
	// once no spin is playing.
	useEffect(() => {
		if (held || moment || !live) {
			return;
		}
		if (live.kind === "attack") {
			setMoment({
				aimed: null,
				kind: "attack",
				pending: live,
				result: null,
				since: Date.now(),
			});
			return;
		}
		setMoment({
			crates: live.opened.map((crate) => ({ ...crate, how: "opened" })),
			done: false,
			kind: "raid",
			pending: live,
			picking: null,
			since: Date.now(),
			total: live.opened.reduce((sum, crate) => sum + crate.coins, 0),
		});
	}, [held, moment, live]);

	// The target may build, repair or finish their map while an attack waits.
	useEffect(() => {
		const attack = live?.kind === "attack" ? live : null;
		if (attack && !held) {
			setMoment((m) =>
				m?.kind === "attack" ? newestAttack(m, attack, Date.now()) : m
			);
		}
	}, [held, live]);

	// The server closed a moment that was not played to the end (its time ran
	// out, or an attack had nothing left to hit): an attack not fired goes; a
	// raid shows what it took.
	useEffect(() => {
		if (!moment || held || live) {
			return;
		}
		if (moment.kind === "attack" && moment.aimed === null) {
			setMoment(null);
		}
		if (moment.kind === "raid" && !moment.done && moment.picking === null) {
			setMoment(moment.total > 0 ? { ...moment, done: true } : null);
		}
	}, [held, live, moment]);

	const elapsed = useSecondsSince(moment?.since ?? 0);
	const secondsLeft = moment
		? Math.max(0, moment.pending.expiresInSeconds - elapsed)
		: null;
	useRefetchAtZero(
		moment?.kind === "raid" && !moment.done ? secondsLeft : null,
		query
	);
	useRefetchAtZero(
		moment?.kind === "attack" && moment.aimed === null ? secondsLeft : null,
		query
	);

	const onAim = (landmarkId: string) => {
		playTf2Sound("rocket-shot");
		setMoment((m) => (m?.kind === "attack" ? { ...m, aimed: landmarkId } : m));
		actions.attack.mutate(landmarkId, {
			onError: () =>
				setMoment((m) => (m?.kind === "attack" ? { ...m, aimed: null } : m)),
			onSuccess: (answer) =>
				setMoment((m) => (m?.kind === "attack" ? { ...m, result: answer } : m)),
		});
	};

	const onSwitch = (steamId: string) =>
		actions.attackTarget.mutate(steamId, {
			onSuccess: (answer) =>
				setMoment((m) =>
					m?.kind === "attack"
						? { ...m, pending: answer.pending, since: Date.now() }
						: m
				),
		});

	const onPick = (spot: number) => {
		const started = Date.now();
		setMoment((m) => (m?.kind === "raid" ? { ...m, picking: spot } : m));
		actions.raidPick.mutate(spot, {
			onError: () =>
				setMoment((m) => (m?.kind === "raid" ? { ...m, picking: null } : m)),
			onSuccess: (answer) => {
				const wait = Math.max(0, MIN_OPEN_MS - (Date.now() - started));
				window.setTimeout(
					() => {
						playTf2Sound("crate-open");
						setMoment((m) => {
							if (m?.kind !== "raid") {
								return m;
							}
							const opened: FortuneRaidCrate[] = [
								...m.crates,
								{ coins: answer.coins, how: "opened", spot: answer.spot },
							];
							const rest = (answer.revealed ?? [])
								.filter((c) => !opened.some((o) => o.spot === c.spot))
								.map((c): FortuneRaidCrate => ({ ...c, how: "shown" }));
							return {
								...m,
								crates: [...opened, ...rest],
								done: answer.done,
								picking: null,
								total: answer.totalCoins,
							};
						});
					},
					reduced ? 0 : wait
				);
			},
		});
	};

	return {
		end: () => setMoment(null),
		moment,
		onAim,
		onPick,
		onSwitch,
		secondsLeft,
	};
}
