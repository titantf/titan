"use client";

/**
 * The pond, and the one button that plays it. The button lies over the whole
 * scene: a click, a tap, Space or Enter anywhere casts, strikes and reels.
 */
import type { FishingReelResult, FishingState } from "@hype/contracts/fishing";
import { FISHING_RULES } from "@hype/contracts/fishing-rules";
import { Switch } from "@hype/ui/components/switch";
import { useEffect, useRef } from "react";
import { useServerNow } from "@/hooks/use-server-now";
import { useStoredValue } from "@/hooks/use-stored-value";
import { haptic } from "@/lib/haptics";
import {
	playTf2Sound,
	playTf2SoundIn,
	warmTf2Sounds,
} from "@/lib/tf2-sound-player";
import { PondLand, PondShore } from "./fishing-art";
import { FishingLine } from "./fishing-line";
import { FishingNews } from "./fishing-news";
import { FishingTension } from "./fishing-tension";
import { pondLight } from "./fishing-text";
import { usePress } from "./use-press";
import { useReel } from "./use-reel";
import { type Phase, useRound } from "./use-round";

const CALM_KEY = "titan:old-pond-calm";
const SPLASH_IN_MS = 450;

/** What the button does now. */
function actionText(phase: Phase, full: boolean, held: boolean): string {
	switch (phase.kind) {
		case "casting":
			return "Casting";
		case "waiting":
			return "Wait for it";
		case "bite":
			return "Strike!";
		case "striking":
			return "Striking";
		case "reeling": {
			if (phase.setup.calm) {
				return held ? "Tap to let go" : "Tap to reel in";
			}
			return held ? "Reeling in" : "Hold to reel in";
		}
		case "landing":
			return "Pulling it up";
		case "out":
			return "Cut it and cast again";
		default:
			if (full) {
				return "Basket full";
			}
			return phase.kind === "idle" ? "Cast" : "Cast again";
	}
}

/** The sounds and the buzz of a round, once for each change. */
function useRoundSounds(phase: Phase, running: boolean) {
	const last = useRef(phase.kind);
	useEffect(() => {
		if (last.current === phase.kind) {
			return;
		}
		last.current = phase.kind;
		if (phase.kind === "bite") {
			playTf2Sound("jar-splash");
			haptic(60);
		} else if (phase.kind === "waiting") {
			playTf2SoundIn("jar-splash", SPLASH_IN_MS, 0.35);
		} else if (phase.kind === "reeling") {
			playTf2Sound("reel-stop");
		} else if (phase.kind === "landed") {
			const { first, item } = phase.result;
			const dear = (item?.cents ?? 0) >= 40;
			playTf2Sound(first || dear ? "big-win" : "upgrade", { volume: 0.7 });
		}
	}, [phase]);
	useEffect(() => {
		if (running) {
			playTf2Sound("jar-splash", { volume: 0.5 });
			haptic(25);
		}
	}, [running]);
}

export function FishingStage({
	initial,
	onLanded,
	refresh,
	state,
}: {
	initial: FishingState;
	onLanded: (result: FishingReelResult) => void;
	refresh: () => void;
	state: FishingState;
}) {
	const [stored, setStored] = useStoredValue(CALM_KEY);
	const calm = stored === "1";
	const { cast, land, phase, strike } = useRound({
		initial,
		onLanded,
		refresh,
	});
	const down = useRef(false);
	/** The fight, while there is one. */
	const setup = phase.kind === "reeling" ? phase.setup : null;
	const fighting = setup !== null;
	const { flip, hold, view: fight } = useReel(setup, land, down);
	useRoundSounds(phase, fighting && fight.running);
	const light = pondLight(useServerNow(60_000));
	const full = state.basket.length >= FISHING_RULES.basket;
	const over = ["idle", "landed", "missed", "out"].includes(phase.kind);
	const stuck = over && full;

	/** One press of the button; `whole` is false for a click with no hold. */
	const press = (whole: boolean) => {
		down.current = whole;
		if (setup) {
			if (whole && !setup.calm) {
				hold(true);
			} else {
				flip();
			}
			return;
		}
		if (over) {
			if (!stuck) {
				warmTf2Sounds(["jar-splash", "reel-stop", "upgrade", "big-win"]);
				cast(calm);
			}
			return;
		}
		strike();
	};
	const release = () => {
		down.current = false;
		if (setup && !setup.calm) {
			hold(false);
		}
	};
	const button = usePress(press, release);

	return (
		<div className="op-stage" data-kind={phase.kind}>
			<PondLand light={light} />
			<PondShore light={light} />
			<FishingLine fight={fight} kind={phase.kind} />
			<button
				{...button}
				aria-disabled={stuck || undefined}
				className="op-press"
				type="button"
			>
				<span
					className="op-action font-display font-extrabold uppercase"
					data-held={fighting && fight.held ? "" : undefined}
					data-hot={phase.kind === "bite" ? "" : undefined}
					data-off={
						stuck || phase.kind === "casting" || phase.kind === "landing"
							? ""
							: undefined
					}
					data-quiet-look={phase.kind === "waiting" ? "" : undefined}
				>
					{actionText(phase, full, fight.held)}
				</span>
			</button>
			<header className="op-top">
				<h1 className="font-display font-extrabold uppercase">The Old Pond</h1>
				<label className="op-calm">
					<Switch
						checked={calm}
						onCheckedChange={(on: boolean) => setStored(on ? "1" : null)}
						size="sm"
					/>
					Calm line
				</label>
			</header>
			<FishingNews full={full} landed={state.book.length} phase={phase} />
			{fighting ? <FishingTension fight={fight} /> : null}
		</div>
	);
}
