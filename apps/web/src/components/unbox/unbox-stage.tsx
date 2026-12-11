"use client";

import { Button } from "@hype/ui/components/button";
import type { CSSProperties, ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { SfxToggle } from "@/components/core/micro/sfx-toggle";
import { qualityColor } from "@/lib/items";
import { playSfx, rarityTier, revealSfxFor } from "@/lib/sfx";
import { hushRevealSounds, RevealCard } from "./reveal-card";
import type { UnboxItem } from "./types";
import {
	CALM_CRATE_TIMING,
	CRATE_TIMING,
	planReveal,
	sortForReveal,
} from "./types";
import { Burst, CratePit } from "./unbox-crate";

type Phase = "crate" | "burst" | "reveal" | "done";

/** Reduced motion or the Quiet look: the calm version. */
function readCalm() {
	if (typeof window === "undefined") {
		return false;
	}
	return (
		window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
		"quiet" in document.documentElement.dataset
	);
}

interface Schedule {
	/** Runs `fn` after `ms`, cancelled with the stage. */
	at: (ms: number, fn: () => void) => void;
	calm: boolean;
	grid: () => HTMLUListElement | null;
	setBulk: (n: number) => void;
	setCharging: (index: number) => void;
	setKnock: (n: number) => void;
	setPhase: (phase: Phase) => void;
	setRippleStep: (ms: number) => void;
	setShown: (n: number) => void;
}

/** Lays out the whole opening on timers: knocks, the burst, every card. */
function scheduleUnbox(qualities: string[], s: Schedule) {
	const { at, calm } = s;
	const t = calm ? CALM_CRATE_TIMING : CRATE_TIMING;
	if (calm) {
		s.setKnock(3);
	}
	t.knocks.forEach((ms, k) => {
		at(ms, () => {
			s.setKnock(k + 1);
			playSfx("crateRattle", { pitch: 1 + k * 0.07, volume: 0.55 + k * 0.2 });
		});
	});
	if (t.burst >= 0) {
		at(t.burst, () => {
			s.setPhase("burst");
			playSfx("crateBurst");
		});
	}
	const plan = planReveal(qualities, { calm });
	at(t.cards, () => {
		if (calm) {
			playSfx("crateBurst", { volume: 0.45 });
		}
		s.setBulk(plan.bulk);
		s.setRippleStep(plan.rippleStep);
		s.setPhase("reveal");
	});
	const start = t.cards;
	if (plan.bulk > 0) {
		at(start + plan.bulkAt, () => s.setShown(plan.bulk));
	}
	plan.solo.forEach((step, j) => {
		const index = plan.bulk + j;
		if (step.chargeAt >= 0) {
			at(start + step.chargeAt, () => {
				s.setCharging(index);
				bringIntoView(s.grid(), index, calm);
			});
		}
		at(start + step.flipAt, () => {
			s.setCharging(-1);
			s.setShown(index + 1);
			bringIntoView(s.grid(), index, calm);
		});
	});
	at(start + plan.settleAt, () => s.setPhase("done"));
}

/**
 * A crate opening. The crate sits on a lit floor and knocks three times,
 * harder each time, the light of the best item leaking from its seams; the
 * lid blows off in that colour; the cards are dealt face down and turn one by
 * one, the best last. Sacred and up get the 2026 foil and a longer beat.
 * Skip jumps to the settled results. Reduced motion and the Quiet look get a
 * calm version (a glow, then the cards fade in). Styles: unbox.css.
 */
export function UnboxStage({
	items,
	crate,
	onDone,
}: {
	items: UnboxItem[];
	crate?: { name: string; image?: ReactNode };
	onDone?: () => void;
}) {
	const sorted = useMemo(() => sortForReveal(items), [items]);
	const n = sorted.length;
	const best = sorted.at(-1) ?? null;
	const tier = rarityTier(best?.quality);

	const [phase, setPhase] = useState<Phase>("crate");
	const [knock, setKnock] = useState(0);
	/** Cards 0..shown-1 are face up (reveal order is display order). */
	const [shown, setShown] = useState(0);
	/** The card held lit before it turns (-1: none). */
	const [charging, setCharging] = useState(-1);
	/** Skipped before the cards were dealt: they arrive face up, no deal. */
	const [instant, setInstant] = useState(false);
	const [rippleStep, setRippleStep] = useState(0);
	const [bulk, setBulk] = useState(0);

	const timers = useRef<number[]>([]);
	const gridRef = useRef<HTMLUListElement>(null);
	const onDoneRef = useRef(onDone);
	useEffect(() => {
		onDoneRef.current = onDone;
	}, [onDone]);

	// Qualities as of the opening; the schedule is fixed once it starts.
	const qualitiesRef = useRef(sorted.map((i) => i.quality));

	// The sequence is scheduled once per mount (give the stage a new key to
	// replay); it only reads refs and state setters.
	useEffect(() => {
		const qualities = qualitiesRef.current;
		if (qualities.length === 0) {
			setPhase("done");
			return;
		}
		scheduleUnbox(qualities, {
			at: (ms, fn) => {
				timers.current.push(window.setTimeout(fn, ms));
			},
			calm: readCalm(),
			grid: () => gridRef.current,
			setBulk,
			setCharging,
			setKnock,
			setPhase,
			setRippleStep,
			setShown,
		});
		return () => {
			for (const id of timers.current) {
				window.clearTimeout(id);
			}
			timers.current = [];
		};
	}, []);

	useEffect(() => {
		if (phase === "done") {
			onDoneRef.current?.();
		}
	}, [phase]);

	function skip() {
		for (const id of timers.current) {
			window.clearTimeout(id);
		}
		timers.current = [];
		hushRevealSounds(250);
		if (phase === "crate" || phase === "burst") {
			setInstant(true);
		}
		if (shown < n && best) {
			playSfx(revealSfxFor(best.quality));
		}
		setKnock(3);
		setCharging(-1);
		setShown(n);
		setPhase("done");
		// The Skip button goes away; keep focus in the results.
		window.requestAnimationFrame(() =>
			gridRef.current?.focus({ preventScroll: true })
		);
	}

	const showCrate = phase === "crate" || phase === "burst";
	const showCards = phase === "reveal" || phase === "done";
	const lg = n <= 4;
	const summary =
		phase === "done" && best
			? `You got ${n} item${n === 1 ? "" : "s"}. Best: ${best.quality} ${best.name}.`
			: "";

	return (
		<section
			aria-label={
				phase === "done"
					? "Unboxed items"
					: `Opening ${crate?.name ?? "the crate"}`
			}
			className="unbox"
			data-charging={charging >= 0 ? "" : undefined}
			data-knock={knock}
			data-phase={phase}
			data-tier={tier}
			style={
				{
					"--rar": qualityColor(best?.quality),
				} as CSSProperties
			}
		>
			{/* The set: key light, the rarity wash, rays once it bursts. */}
			<div aria-hidden="true" className="unbox-set">
				<span className="unbox-wash" />
				{phase === "crate" ? null : <span className="unbox-rays" />}
			</div>

			<div className="unbox-bar">
				<SfxToggle />
				{phase === "done" ? null : (
					<Button
						className="unbox-skip"
						onClick={skip}
						size="sm"
						type="button"
						variant="ghost"
					>
						Skip
					</Button>
				)}
			</div>

			{showCrate ? <CratePit crate={crate} /> : null}

			{phase === "burst" || phase === "reveal" ? <Burst /> : null}

			{showCards ? (
				<ul
					aria-label="Your items"
					className="unbox-grid"
					data-instant={instant ? "" : undefined}
					data-size={lg ? "lg" : "md"}
					ref={gridRef}
					tabIndex={-1}
				>
					{sorted.map((item, i) => (
						<li
							className="unbox-slot"
							data-charge={i === charging ? "" : undefined}
							key={item.key}
							style={{ "--i": Math.min(i, 18) } as CSSProperties}
						>
							<RevealCard
								delayMs={phase === "done" || i >= bulk ? 0 : i * rippleStep}
								flipped={i < shown}
								item={item}
								size={lg ? "lg" : "md"}
							/>
						</li>
					))}
				</ul>
			) : null}

			<p aria-live="polite" className="sr-only" role="status">
				{summary}
			</p>
		</section>
	);
}

/** Keeps the card that is about to turn in view when the haul scrolls. */
function bringIntoView(
	grid: HTMLUListElement | null,
	index: number,
	calm: boolean
) {
	const el = grid?.children[index];
	if (!(grid && el instanceof HTMLElement)) {
		return;
	}
	if (grid.scrollHeight <= grid.clientHeight) {
		return;
	}
	const top = el.offsetTop - (grid.clientHeight - el.offsetHeight) / 2;
	grid.scrollTo({ behavior: calm ? "auto" : "smooth", top });
}
