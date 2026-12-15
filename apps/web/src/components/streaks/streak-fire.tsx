"use client";

import { cn } from "@hype/ui/lib/utils";
import { FlameIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import {
	streakFlame,
	streakIntensity,
	streakLabel,
	streakTier,
} from "./streak-tiers";
import type { StreakAuthor } from "./streak-tiers-dialog";

const loadTiersDialog = () => import("./streak-tiers-dialog");
/** Mounted at the first open (see StreakChip), so it never renders on the server. */
const StreakTiersDialog = dynamic(
	() => loadTiersDialog().then((m) => m.StreakTiersDialog),
	{ ssr: false }
);
/** Pointing at or focusing the chip starts the download before the tap. */
const preloadTiersDialog = preloadChunk(loadTiersDialog);

const NO_STREAK = "No streak yet";

/**
 * Fire behind an avatar for a streak: one flame in the tier's colour that
 * wraps the top of the avatar and rises above it, taller as the streak grows
 * (drawn by flame-renderer.ts). It sizes itself to the avatar it wraps.
 * Nothing for 0 or 1 day. Styles: streak-fire.css.
 */
export function StreakFire({
	days,
	children,
	className,
}: {
	days: number;
	/** No longer used: the fire measures the avatar itself. */
	size?: number;
	children: ReactNode;
	className?: string;
}) {
	const tier = streakTier(days);
	const intensity = streakIntensity(days);
	const canvas = useRef<HTMLCanvasElement>(null);
	// No WebGL here: the CSS shows a still glow instead of the flame.
	const [plain, setPlain] = useState(false);
	const tierId = tier?.id;
	useEffect(() => {
		const el = canvas.current;
		const look = streakFlame(intensity);
		if (!(el && look && tierId)) {
			return;
		}
		// The renderer comes as its own chunk, so pages with avatars do not
		// carry it until a flame is lit.
		let stop: (() => void) | undefined;
		let gone = false;
		import("./flame-renderer")
			.then(({ mountFlame }) => {
				if (!gone) {
					stop = mountFlame(el, look, () => setPlain(true));
				}
			})
			.catch(() => setPlain(true));
		return () => {
			gone = true;
			stop?.();
		};
	}, [intensity, tierId]);
	return (
		<div className={cn("relative inline-flex shrink-0", className)}>
			{tier && intensity !== "none" ? (
				<div
					aria-hidden="true"
					className="streak-fire"
					data-intensity={intensity}
					data-plain={plain ? "" : undefined}
					data-streak-tier={tier.id}
				>
					<canvas className="streak-fire__flame" ref={canvas} />
				</div>
			) : null}
			<div className="relative z-10">{children}</div>
		</div>
	);
}

/**
 * A flame and the day count in the tier colour (vephius' streak indicator).
 * Opens the tiers. With no streak it is a grey flame, "No streak yet", that
 * opens the same tiers, so the dialog is always one tap away.
 * `long` spells the count out ("12 days in a row") instead of the bare number.
 */
export function StreakChip({
	days,
	author,
	long = false,
	className,
}: {
	days: number;
	/** The player, drawn with each fire in the tiers dialog. */
	author: StreakAuthor;
	long?: boolean;
	className?: string;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const tier = streakTier(days);
	const text = tier ? streakLabel(days) : NO_STREAK;
	let shown: string | number = NO_STREAK;
	if (tier) {
		shown = long ? text : days;
	}
	return (
		<>
			<button
				aria-label={`Play streak: ${text}. Show the streak tiers`}
				className={cn(
					"streak-chip inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 font-bold text-xs tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
					className
				)}
				data-streak-tier={tier?.id ?? "zero"}
				onClick={() => setOpen(true)}
				onFocus={preloadTiersDialog}
				onPointerEnter={preloadTiersDialog}
				title={text}
				type="button"
			>
				<FlameIcon aria-hidden className="size-3.5" strokeWidth={2.5} />
				{shown}
			</button>
			{mounted ? (
				<StreakTiersDialog
					author={author}
					days={days}
					onOpenChange={setOpen}
					open={open}
				/>
			) : null}
		</>
	);
}
