"use client";

import { cn } from "@hype/ui/lib/utils";
import { FlameIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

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
 * Opens the tiers. Nothing for no streak.
 */
export function StreakChip({
	days,
	author,
	className,
}: {
	days: number;
	/** The player, drawn with each fire in the tiers dialog. */
	author: StreakAuthor;
	className?: string;
}) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const tier = streakTier(days);
	if (!tier) {
		return null;
	}
	return (
		<>
			<button
				aria-label={`Play streak: ${streakLabel(days)}. Show the streak tiers`}
				className={cn(
					"streak-chip inline-flex h-6 items-center gap-1 rounded-full px-2 font-bold text-xs tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
					className
				)}
				data-streak-tier={tier.id}
				onClick={() => setOpen(true)}
				onFocus={preloadTiersDialog}
				onPointerEnter={preloadTiersDialog}
				title={streakLabel(days)}
				type="button"
			>
				<FlameIcon aria-hidden className="size-3.5" strokeWidth={2.5} />
				{days}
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
