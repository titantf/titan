"use client";

import { cn } from "@hype/ui/lib/utils";
import { FlameIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { preloadChunk, useOpenedOnce } from "@/components/core/lazy-dialog";
import { streakLabel, streakTier } from "./streak-tiers";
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
					"streak-chip focus-visible:ring-ring inline-flex h-6 items-center gap-1 rounded-full px-2 text-xs font-bold tabular-nums transition-colors outline-none focus-visible:ring-2",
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
