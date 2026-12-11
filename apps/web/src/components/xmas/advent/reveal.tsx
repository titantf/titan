"use client";

import type { AdventRewardView } from "@hype/contracts/advent";
import { ADVENT_TOTAL_PLAY_SECONDS } from "@hype/contracts/advent-rules";
import { Button } from "@hype/ui/components/button";
import { useEffect, useRef } from "react";
import type { PlacedDoor } from "./layout";
import { SCENE } from "./layout";
import { RewardList } from "./rewards";

export interface Revealed {
	day: number;
	/** The streak keepsake, when this door earned it. */
	keepsake: AdventRewardView[] | null;
	paid: AdventRewardView[];
	reduced: boolean;
}

const pct = (value: number, of: number) =>
	`${Math.round((value / of) * 100_000) / 1000}%`;

/**
 * What came out of the door, rising from it inside the scene: each part in
 * its quality frame with its name and what it does. "Continue" (or Escape)
 * puts it with the others in the collected strip. Focus moves to the button
 * when it appears; the caller moves it back to the door afterwards.
 */
export function RevealCard({
	door,
	revealed,
	onDone,
}: {
	door: PlacedDoor;
	revealed: Revealed;
	onDone: () => void;
}) {
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		button.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				onDone();
			}
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [onDone]);
	// High doors show the card below them, low doors above: it stays in the scene.
	const below = door.box.y / SCENE.height < 0.5;
	const centre = pct(door.box.x + door.box.w / 2, SCENE.width);
	return (
		<div
			className="absolute z-10 w-68 max-w-[calc(100%-1rem)]"
			style={{
				left: `clamp(8.75rem, ${centre}, calc(100% - 8.75rem))`,
				top: below
					? pct(door.box.y + door.box.h + 12, SCENE.height)
					: pct(door.box.y - 12, SCENE.height),
				transform: below ? "translate(-50%, 0)" : "translate(-50%, -100%)",
			}}
		>
			<div
				aria-labelledby="advent-reveal-title"
				className="adv-reveal space-y-3 rounded-2xl bg-popover p-4 text-popover-foreground shadow-lg"
				role="dialog"
			>
				<h3
					className="font-display font-extrabold text-xl uppercase leading-none"
					id="advent-reveal-title"
				>
					Behind door {revealed.day}
				</h3>
				<RewardList parts={revealed.paid} />
				{revealed.reduced ? (
					<p className="text-muted-foreground text-sm">
						Your account is under {ADVENT_TOTAL_PLAY_SECONDS / 3600} hours of
						play, so this door paid credits in place of its other rewards.
					</p>
				) : null}
				{revealed.keepsake ? (
					<div className="space-y-2 rounded-xl bg-tint p-3">
						<p className="font-semibold text-sm">
							You opened every door from your first one. Your keepsake:
						</p>
						<RewardList parts={revealed.keepsake} />
					</div>
				) : null}
				<Button className="w-full" onClick={onDone} ref={button} size="lg">
					Continue
				</Button>
			</div>
		</div>
	);
}
