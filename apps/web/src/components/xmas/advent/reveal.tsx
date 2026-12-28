"use client";

import type { AdventRewardView } from "@hype/contracts/advent";
import { ADVENT_TOTAL_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import { Button } from "@hype/ui/components/button";
import { DrawerGrip } from "@hype/ui/components/drawer-grip";
import { PHONE_QUERY } from "@hype/ui/lib/phone";
import { cn } from "@hype/ui/lib/utils";
import { useEffect, useMemo, useRef, useState } from "react";

import { Gift3D } from "../gift-3d/gift-3d";
import { adventReward } from "../gift-3d/reward-kind";
import { adventWrap } from "../gift-3d/wraps";
import { placedPresent } from "./cabin-layout";
import { PresentArt } from "./present-art";
import { PresentDefs } from "./present-wraps";
import { RewardArt, RewardList } from "./rewards";

export interface Revealed {
	day: number;
	/** The streak keepsake, when this present earned it. */
	keepsake: AdventRewardView[] | null;
	paid: AdventRewardView[];
	reduced: boolean;
}

/** The stage the big present stands on, in its own SVG units. */
const STAGE = { height: 220, width: 300 } as const;
const BOX = { d: 60, h: 80, w: 112, x: 112, y: 206 } as const;

/**
 * The day's present, big, unwrapping once: it shakes, the bow pops off, the
 * ribbon lets go, the lid lifts and falls against the box, light comes up
 * inside, and the first reward rises out of it as its 3D model (#1261). Same
 * paper as in the room. The drawn present stands shut while 3D gets ready, so
 * the unwrap plays once, and unwraps itself when 3D is late or missing (or
 * in low performance mode: `data-lite-plays`).
 */
function UnwrapStage({
	day,
	first,
}: {
	day: number;
	first: AdventRewardView | undefined;
}) {
	const wrap = placedPresent(day)?.wrap ?? day;
	const reward = useMemo(() => (first ? adventReward(first) : null), [first]);
	const [hold, setHold] = useState(true);
	useEffect(() => {
		const timer = setTimeout(() => setHold(false), UNWRAP_HANDOVER_MS);
		return () => clearTimeout(timer);
	}, []);
	return (
		<Gift3D
			className="w-full"
			fallback={<DrawnUnwrap day={day} first={first} hold={hold} wrap={wrap} />}
			framing="stage"
			onLive={(live) => {
				if (!live) {
					setHold(false);
				}
			}}
			phase="unwrap"
			readyWithin={UNWRAP_HANDOVER_MS}
			reward={reward}
			wrap={adventWrap(wrap)}
		/>
	);
}

/**
 * How long the drawn present waits for the 3D one. Past this it starts its own
 * unwrap, and the 3D one no longer takes over.
 */
const UNWRAP_HANDOVER_MS = 1000;

/** The drawn unwrap: the stand-in until the 3D present is ready, and without WebGL. */
function DrawnUnwrap({
	day,
	first,
	hold,
	wrap,
}: {
	day: number;
	first: AdventRewardView | undefined;
	/** Still shut: the 3D present may be ready in a moment. */
	hold: boolean;
	wrap: number;
}) {
	return (
		<div
			className={cn(
				"adv-stage relative aspect-[300/220] w-full",
				hold && "adv-hold"
			)}
			data-lite-plays=""
		>
			<svg
				aria-hidden="true"
				className="absolute inset-0 size-full overflow-visible"
				focusable="false"
				viewBox={`0 0 ${STAGE.width} ${STAGE.height}`}
				xmlns="http://www.w3.org/2000/svg"
			>
				<defs>
					<PresentDefs prefix="rv" />
				</defs>
				<PresentArt
					box={BOX}
					className="pr-unwrap"
					day={day}
					prefix="rv"
					state="opened"
					wrap={wrap}
				/>
			</svg>
			{first ? (
				<div className="adv-rise absolute top-0 left-[62%]">
					<RewardArt className="rounded-2xl shadow-xl" part={first} size="lg" />
				</div>
			) : null}
		</div>
	);
}

/**
 * The unwrap. A dialog over the page: the present opens on a warm stage and
 * what was inside sits on its own solid panel (name, what it does, nothing
 * laid over a glow). On a phone the panel is a bottom sheet of at most half
 * the screen and the present opens above it. "Continue" puts the reward with
 * the others in the collected strip, as do Escape, a tap outside the panel
 * and, on a phone, a pull on its handle (#4582). Focus moves to the button
 * when it appears; the caller moves it back to the present afterwards.
 */
export function RevealCard({
	revealed,
	onDone,
}: {
	revealed: Revealed;
	onDone: () => void;
}) {
	const button = useRef<HTMLButtonElement>(null);
	const veil = useRef<HTMLDivElement>(null);
	const sheet = useRef<HTMLDivElement>(null);
	useEffect(() => {
		button.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				onDone();
			}
		};
		const onClick = (event: MouseEvent) => {
			const target = event.target as Node;
			// On desktop the present is half of the window, not outside it.
			const outside = window.matchMedia(PHONE_QUERY).matches
				? !sheet.current?.contains(target)
				: target === veil.current;
			// Not the second half of a double tap on the present in the room.
			if (outside && event.detail < 2) {
				onDone();
			}
		};
		const page = veil.current;
		window.addEventListener("keydown", onKey);
		page?.addEventListener("click", onClick);
		return () => {
			window.removeEventListener("keydown", onKey);
			page?.removeEventListener("click", onClick);
		};
	}, [onDone]);
	return (
		<div
			className="adv-veil fixed inset-0 z-50 flex flex-col justify-end px-(--sheet-gap) pt-12 pb-(--sheet-gap-bottom) md:items-center md:justify-center md:p-6"
			ref={veil}
		>
			<div
				aria-labelledby="advent-reveal-title"
				aria-modal="true"
				className="flex min-h-0 w-full flex-1 flex-col justify-end overflow-hidden rounded-(--sheet-radius) md:max-w-3xl md:flex-none md:flex-row md:rounded-3xl md:shadow-2xl"
				role="dialog"
			>
				<div className="adv-stage-bg -mb-6 flex min-h-0 flex-1 items-center justify-center px-6 pt-6 pb-10 md:mb-0 md:w-1/2 md:flex-none md:p-8">
					<div className="w-full max-w-80 md:max-w-none">
						<UnwrapStage day={revealed.day} first={revealed.paid[0]} />
					</div>
				</div>
				<div
					className="adv-sheet relative flex max-h-[50dvh] flex-col rounded-(--sheet-radius) bg-popover text-popover-foreground md:max-h-[min(34rem,80dvh)] md:w-1/2 md:rounded-none"
					data-open=""
					ref={sheet}
				>
					<DrawerGrip
						className="mt-0 -mb-4 shrink-0 self-center"
						onDismiss={onDone}
					/>
					<div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 md:p-7">
						<div>
							<p className="font-semibold text-muted-foreground text-sm">
								Day {revealed.day}
							</p>
							<h3
								className="font-display font-extrabold text-2xl uppercase leading-tight"
								id="advent-reveal-title"
							>
								Inside your present
							</h3>
						</div>
						<RewardList onLeave={onDone} parts={revealed.paid} />
						{revealed.reduced ? (
							<p className="text-muted-foreground text-sm">
								Your account is under {ADVENT_TOTAL_PLAY_SECONDS / 3600} hours
								of play, so this present held credits in place of its other
								rewards.
							</p>
						) : null}
						{revealed.keepsake ? (
							<div className="space-y-2 rounded-2xl bg-tint p-3">
								<p className="font-semibold text-sm">
									You opened every present from your first one. Your keepsake:
								</p>
								<RewardList onLeave={onDone} parts={revealed.keepsake} />
							</div>
						) : null}
					</div>
					<div className="p-5 pt-0 md:p-7 md:pt-0">
						<Button className="w-full" onClick={onDone} ref={button} size="lg">
							Continue
						</Button>
					</div>
				</div>
			</div>
		</div>
	);
}
