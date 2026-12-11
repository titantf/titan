"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import type { Script, Sim } from "./partner-script";
import { act, advance, play, playSwap, say } from "./partner-script";
import type { SampleState } from "./sample-trade";
import { sampleTrade } from "./sample-trade";
import { TRADE_ERROR_TEXT } from "./table-view";
import type { ViewerAction } from "./trade-machine";
import { applyTrade, seated } from "./trade-machine";

/** How often the preview clock moves. */
const STEP_MS = 250;

/** The things a reviewer can make the scripted player do by hand. */
export type PartnerMove = "swap" | "leave" | "return" | "lose-item" | "cancel";

/**
 * The preview's stand-in for the server: it holds the trade, runs the clock
 * and plays the other player from the script. In the app a hook with the
 * same result (state, messages, now, onAction, onSend) talks to the live
 * trade endpoint instead.
 */
export function useTradeSim({
	freeze,
	now,
	seed,
	state,
}: {
	/** Start with the clock stopped (stable screenshots). */
	freeze: boolean;
	now: number;
	seed: number;
	state: SampleState;
}) {
	const sample = useMemo(
		() => sampleTrade(now, state, seed),
		[now, state, seed]
	);
	const [sim, setSim] = useState<Sim>(sample.sim);
	const ref = useRef(sim);
	const [paused, setPaused] = useState(freeze);
	const [speed, setSpeed] = useState(1);
	const { script, session } = sample;

	const commit = useCallback((next: Sim) => {
		ref.current = next;
		setSim(next);
	}, []);

	useEffect(() => {
		if (paused) {
			return;
		}
		let last = performance.now();
		const timer = setInterval(() => {
			const at = performance.now();
			const next = ref.current.now + (at - last) * speed;
			last = at;
			commit(advance(ref.current, next, script));
		}, STEP_MS);
		return () => clearInterval(timer);
	}, [paused, speed, script, commit]);

	const onAction = useCallback(
		(action: ViewerAction) => {
			const { current } = ref;
			if (!current.trade) {
				return;
			}
			const result = applyTrade(
				current.trade,
				seated(action, session.you, current.trade.version),
				current.now,
				script.ctx
			);
			if (result.ok) {
				commit({ ...current, trade: result.state });
			} else {
				toast.error(TRADE_ERROR_TEXT[result.error]);
			}
		},
		[commit, script, session.you]
	);

	const onSend = useCallback(
		(text: string) => commit(say(ref.current, session.you, text, script.ctx)),
		[commit, script, session.you]
	);

	const partnerMove = useCallback(
		(move: PartnerMove) => commit(movePartner(ref.current, move, script)),
		[commit, script]
	);

	return {
		onAction,
		onSend,
		partnerMove,
		paused,
		session,
		setPaused,
		setSpeed,
		sim,
		speed,
	};
}

/** A hand-triggered move of the scripted player. */
function movePartner(sim: Sim, move: PartnerMove, script: Script): Sim {
	const seat = script.partner;
	const side = sim.trade?.sides[seat];
	switch (move) {
		case "swap":
			return playSwap(sim, {
				...script,
				swap: { add: "p-show-rare", remove: "p-show" },
			});
		case "leave":
			return act(sim, { seat, type: "disconnect" }, script.ctx);
		case "return":
			return act(sim, { seat, type: "reconnect" }, script.ctx);
		case "cancel":
			return act(sim, { seat, type: "cancel" }, script.ctx);
		case "lose-item": {
			const itemId = side?.items[0];
			return itemId
				? act(sim, { itemId, type: "item_unavailable" }, script.ctx)
				: play(
						sim,
						{ do: "say", text: "(nothing on my side to lose)" },
						script
					);
		}
		default:
			return sim;
	}
}
