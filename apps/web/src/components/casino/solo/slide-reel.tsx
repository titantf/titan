// From beUI's Slide Game (https://beui.dev/casino/slide-game), MIT licence:
// ../../beui/LICENSE. Kept: the reel, its cards that turn as they pass, the
// clicks and the last short spring. Changed for titan (#6313): only the reel is
// here, the server says where it stops, and a timer ends the run, so a hidden
// tab can't hold a result back.
"use client";

import { cn } from "@hype/ui/lib/utils";
import {
	animate,
	type MotionValue,
	motion,
	useMotionValue,
	useMotionValueEvent,
	useTransform,
} from "motion/react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import { EASE_OUT } from "@/components/beui/ease";
import { type Heat, heat, useStable } from "@/components/beui/game-parts";
import { createGameSounds } from "@/components/beui/game-sounds";
import { createTickPlayer } from "@/components/beui/tick-sound";
import { useStaysStill } from "../crash/use-crash";
import {
	CARD_GAP,
	CARD_WIDTH,
	cardAt,
	distanceAt,
	FIRST_STRIP,
	nextStrip,
	type SlideCard,
} from "./slide-strip";

/** Seconds of the run. It starts fast and creeps through the last cards. */
const RUN_TIME = 3.6;
const RUN_EASE = [0.12, 0.7, 0.16, 1] as const;
const CLICK_IN = { bounce: 0.2, duration: 0.35, type: "spring" } as const;
/** When the result counts, whatever the animation does (ms). */
const RUN_ENDS = (RUN_TIME + CLICK_IN.duration) * 1000;
/** At most one click in this time (ms): the first rush is a whirr. */
const TICK_GAP = 40;

// How a card lies by its distance from the middle, in cards: the middle one is
// larger and flat, the others turn towards it and fade.
const CENTER_SCALE = 1.12;
const SCALE_STEP = 0.1;
const MIN_SCALE = 0.8;
const TURN_STEP = 30;
const MAX_TURN = 50;
const FADE_STEP = 0.16;
const MIN_FADE = 0.3;

// Cards are things, so they keep their colours in both themes.
const FACE: Record<Heat, string> = {
	cool: "bg-zinc-700 text-white",
	hot: "bg-brand text-brand-foreground",
	jackpot: "bg-violet-600 text-white",
	warm: "bg-emerald-700 text-white",
};
const face = (multiplier: number): Heat =>
	multiplier >= 5000 ? "jackpot" : heat(multiplier / 100);

interface SlideRun {
	id: number;
	/** Hundredths. */
	result: number;
}

export interface SlideReelProps {
	/** Once per id, when the reel stands. */
	onStop: (id: number) => void;
	/** The reel spins to it when the id changes; null before the first. */
	round: SlideRun | null;
	/** Hundredths; cards that reach it have a mark. */
	target: number;
}

type Stand = "lost" | "running" | "waiting" | "won";

/** One card. Memoized: a reel has many, and the target changes often. */
const Card = memo(function ReelCard({
	index,
	landed,
	multiplier,
	quiet,
	wins,
	x,
}: {
	index: number;
	/** The result, once the reel stands. */
	landed: boolean;
	multiplier: number;
	/** Another card has won the look. */
	quiet: boolean;
	wins: boolean;
	x: MotionValue<number>;
}) {
	const scale = useTransform(x, (value) =>
		Math.max(
			MIN_SCALE,
			CENTER_SCALE - SCALE_STEP * Math.abs(distanceAt(value, index))
		)
	);
	const rotateY = useTransform(x, (value) =>
		Math.max(
			-MAX_TURN,
			Math.min(MAX_TURN, distanceAt(value, index) * TURN_STEP)
		)
	);
	const opacity = useTransform(x, (value) =>
		Math.max(MIN_FADE, 1 - FADE_STEP * Math.abs(distanceAt(value, index)))
	);
	const [whole, rest] = (multiplier / 100).toFixed(2).split(".");
	return (
		<motion.div
			className="h-27 shrink-0"
			style={{ opacity, rotateY, scale, width: CARD_WIDTH }}
		>
			<motion.div
				animate={landed ? { scale: [1, 1.08, 1] } : { scale: 1 }}
				className={cn(
					"relative grid size-full place-items-center rounded-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.3),inset_0_-3px_0_rgb(0_0_0/0.18),0_12px_24px_-10px_rgb(0_0_0/0.6)] transition-opacity duration-200",
					FACE[face(multiplier)],
					quiet && "opacity-55"
				)}
				transition={{ duration: 0.4, ease: EASE_OUT }}
			>
				<span className="font-semibold text-xl tabular-nums leading-none tracking-tight">
					{whole}
					<span className="text-[0.7em]">.{rest}x</span>
				</span>
				{wins ? (
					<span className="absolute bottom-2.5 h-1 w-5 rounded-full bg-current opacity-70" />
				) : null}
			</motion.div>
		</motion.div>
	);
});

const TAB_COLOUR: Record<Stand, string> = {
	lost: "text-destructive",
	running: "text-brand-text",
	waiting: "text-muted-foreground",
	won: "text-success",
};

/** Hangs from the edge and points at the card in the middle. */
function Tab({ bottom = false, stand }: { bottom?: boolean; stand: Stand }) {
	return (
		<svg
			aria-hidden="true"
			className={cn(
				"absolute left-1/2 h-3.75 w-9 -translate-x-1/2 fill-current transition-colors duration-150",
				bottom ? "bottom-0 rotate-180" : "top-0",
				TAB_COLOUR[stand]
			)}
			viewBox="0 0 36 15"
		>
			<path d="M0 0h36v2a2 2 0 0 1-2 2h-9.5l-5.2 9.4a1.5 1.5 0 0 1-2.6 0L11.5 4H2a2 2 0 0 1-2-2Z" />
		</svg>
	);
}

/** A strip of multipliers that runs past two marks and stops on the result. */
export function SlideReel({ onStop, round, target }: SlideReelProps) {
	const still = useStaysStill();
	const [strip, setStrip] = useState(FIRST_STRIP);
	const [stopped, setStopped] = useState<{ id: number; won: boolean } | null>(
		null
	);
	const x = useMotionValue(FIRST_STRIP.rest);
	const told = useRef<number | null>(null);
	const under = useRef(FIRST_STRIP.landed);
	const ticked = useRef(0);
	const [sounds] = useState(() => ({
		game: createGameSounds(),
		tick: createTickPlayer(),
	}));

	const stop = useStable((id: number, result: number) => {
		if (told.current === id) {
			return;
		}
		told.current = id;
		// Kept: the next target must not turn a loss into a win.
		const won = result >= target;
		setStopped({ id, won });
		if (won) {
			sounds.game.cashOut();
		}
		onStop(id);
	});

	// A layout effect: the new strip must be there before the browser draws it
	// at the old place.
	useLayoutEffect(() => {
		if (round && round.id !== strip.round) {
			setStrip(nextStrip(strip, x.get(), round));
		}
	}, [round, strip, x]);

	useLayoutEffect(() => {
		if (strip.round === null) {
			return;
		}
		// The cards have new places: this move is not a card passing by.
		under.current = cardAt(strip.from, strip.cards.length);
		if (still || document.hidden || told.current === strip.round) {
			under.current = strip.landed;
			x.jump(strip.rest);
			return;
		}
		x.jump(strip.from);
		let run = animate(x, strip.to, {
			duration: RUN_TIME,
			ease: RUN_EASE,
			onComplete: () => {
				run = animate(x, strip.rest, CLICK_IN);
			},
		});
		return () => run.stop();
	}, [still, strip, x]);

	useEffect(() => {
		const id = strip.round;
		const result = strip.cards[strip.landed]?.multiplier ?? 0;
		if (id === null) {
			return;
		}
		const timer = setTimeout(
			() => stop(id, result),
			still || document.hidden ? 0 : RUN_ENDS
		);
		return () => clearTimeout(timer);
	}, [still, stop, strip]);

	useMotionValueEvent(x, "change", (value) => {
		const card = cardAt(value, strip.cards.length);
		if (card === under.current) {
			return;
		}
		under.current = card;
		const now = performance.now();
		if (now - ticked.current >= TICK_GAP) {
			ticked.current = now;
			sounds.tick.play();
		}
	});

	const stands = strip.round !== null && stopped?.id === strip.round;
	let stand: Stand = strip.round === null ? "waiting" : "running";
	if (stands) {
		stand = stopped?.won ? "won" : "lost";
	}
	return (
		<div
			aria-hidden="true"
			className="relative h-44 overflow-hidden rounded-xl bg-linear-to-t from-brand/15 to-60% to-transparent bg-tint"
		>
			<div className="mask-x-from-85% absolute inset-0 perspective-[56rem]">
				<motion.div
					className="transform-3d absolute inset-y-0 left-1/2 flex items-center"
					style={{ gap: CARD_GAP, x }}
				>
					{strip.cards.map((card: SlideCard, index) => (
						<Card
							index={index}
							key={card.id}
							landed={stands && index === strip.landed}
							multiplier={card.multiplier}
							quiet={stands && index !== strip.landed}
							wins={card.multiplier >= target}
							x={x}
						/>
					))}
				</motion.div>
			</div>
			{/* After the strip, so they lie over the cards that turn. */}
			<Tab stand={stand} />
			<Tab bottom stand={stand} />
		</div>
	);
}
