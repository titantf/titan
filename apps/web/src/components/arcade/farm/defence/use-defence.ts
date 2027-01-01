"use client";

import type { DefenceRunView } from "@hype/contracts/farm-defence";
import {
	type DefenceMove,
	doMove,
	moveRefusal,
	newDefence,
} from "@hype/contracts/farm-defence-game";
import {
	DEFENCE_LIMITS,
	defenceTwist,
} from "@hype/contracts/farm-defence-rules";
import { useCallback, useEffect, useRef, useState } from "react";

import {
	type DefenceRun,
	type DefenceView,
	playTicks,
	ticksDue,
	viewOf,
} from "./defence-loop";
import type { Refusal } from "./defence-text";
import type { FinishedDefence } from "./use-defence-save";

/** How long the field still shows once the barn is lost. */
const OVER_MS = 2200;

const finishedOf = ({ game, orders }: DefenceRun): FinishedDefence => ({
	barn: game.barn,
	body: { orders: [...orders], ticks: game.tick },
	destroyed: game.destroyed,
	waves: game.held,
});

/**
 * The fight in this browser: it plays the shared engine ten ticks a second and
 * notes every order with its tick, which is all the server is sent. The frames
 * stop while the tab is hidden, and the fight with them; `pause` holds it too.
 */
export function useDefence({
	onLeave,
	onOver,
}: {
	/** Another page of the site opens in the middle of a run. */
	onLeave: (finished: FinishedDefence) => void;
	onOver: (finished: FinishedDefence) => void;
}) {
	const run = useRef<DefenceRun | null>(null);
	const calls = useRef({ onLeave, onOver });
	const paused = useRef(false);
	const closing = useRef<ReturnType<typeof setTimeout>>(undefined);
	const [view, setView] = useState<DefenceView | null>(null);
	const [playing, setPlaying] = useState(false);

	useEffect(() => {
		calls.current = { onLeave, onOver };
	}, [onLeave, onOver]);

	/** Hands in the run; the last picture of the field stays. */
	const handIn = useCallback(() => {
		const done = run.current;
		run.current = null;
		setPlaying(false);
		if (done) {
			calls.current.onOver(finishedOf(done));
		}
	}, []);

	const finish = useCallback(() => {
		clearTimeout(closing.current);
		handIn();
		setView(null);
	}, [handIn]);

	useEffect(() => {
		if (!playing) {
			return;
		}
		let last = performance.now();
		let frame = 0;
		const draw = (now: number) => {
			const fight = run.current;
			if (!fight) {
				return;
			}
			if (paused.current) {
				last = now;
			}
			const { ticks, usedMs } = ticksDue(now - last);
			if (ticks > 0) {
				last += usedMs;
				playTicks(fight, ticks);
				setView(viewOf(fight));
				if (fight.game.phase === "over") {
					handIn();
					closing.current = setTimeout(() => setView(null), OVER_MS);
					return;
				}
			}
			frame = requestAnimationFrame(draw);
		};
		frame = requestAnimationFrame(draw);
		return () => cancelAnimationFrame(frame);
	}, [handIn, playing]);

	/**
	 * A closed tab or another page in the middle of a run: the waves held so far
	 * still count. What is sent is final, so the fight ends here too: Back can
	 * bring this page back as it was, and waves held after that would be lost
	 * (#6442).
	 */
	useEffect(() => {
		const held = () => (run.current?.game.held ?? 0) > 0;
		const leave = () => {
			if (held()) {
				finish();
			}
		};
		window.addEventListener("pagehide", leave);
		return () => {
			window.removeEventListener("pagehide", leave);
			if (run.current && held()) {
				calls.current.onLeave(finishedOf(run.current));
			}
			run.current = null;
			clearTimeout(closing.current);
		};
	}, [finish]);

	const begin = useCallback(({ day, seed }: DefenceRunView) => {
		const fight: DefenceRun = {
			effects: [],
			game: newDefence(seed, defenceTwist(day)),
			orders: [],
		};
		clearTimeout(closing.current);
		run.current = fight;
		setView(viewOf(fight));
		setPlaying(true);
	}, []);

	/** Does a move, or says why it is not possible. */
	const act = useCallback((move: DefenceMove): Refusal | null => {
		const fight = run.current;
		if (!fight) {
			return "over";
		}
		if (fight.orders.length >= DEFENCE_LIMITS.maxOrders) {
			return "full";
		}
		const refusal = moveRefusal(fight.game, move);
		if (refusal) {
			return refusal;
		}
		doMove(fight.game, move);
		fight.orders.push({ ...move, tick: fight.game.tick });
		setView(viewOf(fight));
		return null;
	}, []);

	/** Holds the clock (while the field loads), or lets it go on. */
	const pause = useCallback((on: boolean) => {
		paused.current = on;
	}, []);

	return { act, begin, end: finish, pause, view };
}
