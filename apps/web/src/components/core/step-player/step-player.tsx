"use client";

import { cn } from "@hype/ui/lib/utils";
import { useEffect, useRef, useState } from "react";
import type { Dot, StepSize, Wave } from "./motion";
import {
	clamp,
	clampSteps,
	FRAME_MS,
	inkWidth,
	METRICS,
	makeDots,
	nextStep,
	settleFrame,
	startMove,
	trackWidth,
	wakeOf,
	waveAlive,
	waveScale,
} from "./motion";
import { PlayMark } from "./play-mark";
import { useReducedMotion } from "./use-carousel";

/*
 * Step player: the dots under every carousel on the site (announcements, the
 * featured servers). A row of dots and a play button. The dot of the slide
 * that is up is stretched into a bar that fills while the slide shows; when it
 * is full the bar eases over to the next dot and a small wave runs through the
 * dots it crossed.
 *
 * Adapted from the Step Player block by Bencho
 * (https://bencho.dev/blocks/step-player), MIT licence. Its motion is kept as
 * published (see motion.ts and play-mark.tsx). What changed: the carousel
 * owns the step and the play state and this follows them, two steps work, the
 * row wraps around, and the colours are the ink of whatever it sits on.
 *
 * Colour: everything is drawn in `currentColor`, so it takes the text colour
 * of the card or cover under it. Three variables override that when needed:
 * `--step-slab` (the two pills), `--step-dot` (an empty dot), `--step-ink`.
 *
 * Reduced motion: nothing fills and nothing moves by itself; the dots are
 * plain buttons and the play button is not drawn.
 */

const SLAB =
	"var(--step-slab, color-mix(in srgb, currentColor 12%, transparent))";
const EMPTY =
	"var(--step-dot, color-mix(in srgb, currentColor 26%, transparent))";
const INK = "var(--step-ink, currentColor)";

const MARK_SIZE: Record<StepSize, number> = { md: 14, sm: 11 };
const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-current";

export type StepChangeReason = "auto" | "hand";

export function StepPlayer({
	className,
	hold = false,
	label,
	labelOf,
	loop = true,
	onPlayingChange,
	onStepChange,
	pace = 6,
	playing,
	size = "md",
	step,
	steps,
	wake = 100,
}: {
	className?: string;
	/** Wait without changing the play state (pointer over the slides, a video). */
	hold?: boolean;
	/** What the dots page through, for screen readers: "Announcements". */
	label: string;
	/** Name of one dot: "Announcement 2 of 3: Double XP weekend". */
	labelOf?: (index: number) => string;
	/** After the last step, go on with the first (true) or stop (false). */
	loop?: boolean;
	onPlayingChange: (playing: boolean) => void;
	/** "auto" when a step finished filling, "hand" when a dot was pressed. */
	onStepChange: (step: number, reason: StepChangeReason) => void;
	/** Seconds a step takes to fill. */
	pace?: number;
	playing: boolean;
	size?: StepSize;
	/** The slide that is up, from 0. */
	step: number;
	/** How many slides. Fewer than two draws nothing. */
	steps: number;
	/** How far back the ripple runs, 0..100. */
	wake?: number;
}) {
	// Drawn from refs the frame loop moves, once per frame: the React Compiler
	// must not memoise this render, or the dots would stand still.
	"use no memo";
	const count = clampSteps(steps);
	const at = clamp(Math.round(step), 0, count - 1);
	const still = useReducedMotion();
	const m = METRICS[size];
	const wk = wakeOf(clamp(wake, 0, 100) / 100);

	// Bumped each frame something moves; nothing reads it.
	const [, setTick] = useState(0);
	const progress = useRef(0);
	const dots = useRef<Dot[]>([]);
	const frame = useRef<number>(0);
	const wave = useRef<Wave | null>(null);
	/** The step the dots are laid out for. */
	const shown = useRef(at);
	/** The fill is full and the owner has been told: wait for its answer. */
	const told = useRef(false);
	const live = useRef({
		at,
		count,
		hold,
		loop,
		m,
		onPlayingChange,
		onStepChange,
		pace,
		playing,
		still,
		wk,
	});
	live.current = {
		at,
		count,
		hold,
		loop,
		m,
		onPlayingChange,
		onStepChange,
		pace,
		playing,
		still,
		wk,
	};

	// The dots follow the count; new ones start where they belong, and the
	// slide that is up gets its whole time.
	if (dots.current.length !== count) {
		dots.current = makeDots(m, count, at);
		shown.current = at;
		progress.current = 0;
	}

	/*
	 * The one loop. It runs while anything is moving or the step is filling
	 * and stops itself when neither is true, so a paused player costs nothing.
	 * Everything in it reads refs, so it is started once per wake.
	 */
	const run = useRef(() => {
		if (frame.current) {
			return;
		}
		// The fill, and what happens when it is full. True while it fills.
		const fillStep = (now: typeof live.current, dt: number) => {
			if (!now.playing || now.hold || now.still || told.current) {
				return false;
			}
			const stepMs = Math.max(0.5, now.pace) * 1000;
			progress.current += (dt * FRAME_MS) / stepMs;
			if (progress.current >= 1) {
				progress.current = 1;
				told.current = true;
				const next = nextStep(now.at, now.count, now.loop);
				if (next === null) {
					now.onPlayingChange(false);
				} else {
					now.onStepChange(next, "auto");
				}
			}
			return true;
		};
		let previous = 0;
		const tick = (time: number) => {
			const dt = previous ? clamp((time - previous) / FRAME_MS, 0, 2.5) : 1;
			previous = time;
			const now = live.current;
			let busy = fillStep(now, dt);

			// Reduced motion has no fill to watch: the bar of the slide that is
			// up is simply full.
			const fill = now.still ? 1 : progress.current;
			const moving = settleFrame(
				dots.current,
				now.m,
				now.at,
				fill,
				dt,
				time,
				now.still
			);
			if (moving) {
				busy = true;
			}
			if (wave.current && waveAlive(wave.current, now.wk, time)) {
				busy = true;
			} else {
				wave.current = null;
			}

			setTick((value) => value + 1);
			frame.current = busy ? requestAnimationFrame(tick) : 0;
		};
		frame.current = requestAnimationFrame(tick);
	}).current;

	// The handle is cleared as well as cancelled: `run` reads a non-zero
	// handle as "already running", and StrictMode's rehearsal unmount would
	// otherwise leave one behind that nothing is running under.
	useEffect(
		() => () => {
			cancelAnimationFrame(frame.current);
			frame.current = 0;
		},
		[]
	);

	// A new step from the owner: every edge gets one timed move to its new
	// place, the wave starts from where the bar left, and the fill starts over.
	useEffect(() => {
		const from = shown.current;
		if (from !== at) {
			shown.current = at;
			progress.current = 0;
			told.current = false;
			wave.current = still
				? null
				: startMove(dots.current, m, from, at, performance.now());
		}
		run();
	}, [at, m, run, still]);

	// Anything else that changed is a reason to wake the loop and re-settle.
	// biome-ignore lint/correctness/useExhaustiveDependencies: these are the triggers; the loop reads them from a ref
	useEffect(() => {
		told.current = false;
		run();
	}, [count, hold, pace, playing, run]);

	if (steps < 2) {
		return null;
	}

	const toggle = () => {
		if (playing) {
			onPlayingChange(false);
			return;
		}
		// From the end of a row that does not loop, a press starts over.
		if (!loop && at === count - 1 && progress.current >= 1) {
			progress.current = 0;
			onStepChange(0, "hand");
		}
		onPlayingChange(true);
	};

	const height = m.dot + m.pad * 2;
	const paintedAt = performance.now();

	return (
		// biome-ignore lint/a11y/useSemanticElements: a group of buttons, not a form fieldset
		<div
			aria-label={label}
			className={cn("flex items-center", className)}
			data-playing={playing && !still}
			data-slot="step-player"
			role="group"
			style={{ gap: m.gap }}
		>
			<div
				className="flex items-center justify-center"
				style={{
					background: SLAB,
					borderRadius: height / 2,
					padding: m.pad,
				}}
			>
				<div
					className="relative flex-none"
					style={{ height: m.dot, width: trackWidth(m, count) }}
				>
					{dots.current.map((dot, i) => {
						const width = Math.max(0, dot.r.x - dot.l.x);
						const lift = waveScale(wave.current, wk, i, paintedAt);
						return (
							<button
								aria-current={i === at ? "true" : undefined}
								aria-label={labelOf?.(i) ?? `${i + 1} of ${count}`}
								className={cn(
									"absolute top-0 left-0 h-full cursor-pointer rounded-full p-0 after:absolute after:-inset-x-1 after:-inset-y-3 after:content-['']",
									FOCUS
								)}
								// biome-ignore lint/suspicious/noArrayIndexKey: the dots are positions, not items
								key={i}
								onClick={() => {
									if (i !== at) {
										onStepChange(i, "hand");
									}
								}}
								style={{
									background: EMPTY,
									transform: `translateX(${dot.l.x.toFixed(2)}px) scaleY(${lift.toFixed(3)})`,
									width,
								}}
								type="button"
							>
								<span
									className="absolute top-0 left-0 block h-full rounded-full"
									style={{
										background: INK,
										// The dot of ink fades in over the first few per cent,
										// or a step that only just started looks like one done.
										opacity: i === at ? Math.min(1, dot.ink * 14) : 1,
										width: inkWidth(m, width, dot.ink),
									}}
								/>
							</button>
						);
					})}
				</div>
			</div>

			{still ? null : (
				<div
					className="flex-none [transition:scale_160ms_cubic-bezier(0.22,1,0.36,1)] has-[button:active]:scale-[0.96]"
					style={{
						background: SLAB,
						borderRadius: height / 2,
						height,
						width: height,
					}}
				>
					<button
						aria-label={playing ? "Pause" : "Play"}
						className={cn(
							"grid size-full cursor-pointer place-items-center rounded-[inherit] p-0 transition-opacity hover:opacity-60",
							FOCUS
						)}
						onClick={toggle}
						type="button"
					>
						<PlayMark playing={playing} size={MARK_SIZE[size]} still={still} />
					</button>
				</div>
			)}
		</div>
	);
}
