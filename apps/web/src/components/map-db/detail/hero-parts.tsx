"use client";

import type { MapCreator } from "@hype/contracts/maps";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PauseIcon, PlayIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

/** "A", "A and B", "A, B and C": the text before name `i` of `n`. */
function joiner(i: number, n: number): string {
	if (i === 0) {
		return "";
	}
	return i === n - 1 ? " and " : ", ";
}

/** "by A, B and C", each linked to their titan profile when they have one. */
export function HeroCreators({ creators }: { creators: MapCreator[] }) {
	return (
		<span>
			by{" "}
			{creators.map((c, i) => (
				<span key={`${c.name}-${c.steamId ?? i}`}>
					{joiner(i, creators.length)}
					{c.profileUrl ? (
						<Link
							className="font-medium text-white underline-offset-4 hover:underline"
							href={c.profileUrl as Route}
						>
							{c.name}
						</Link>
					) : (
						<span className="font-medium text-white">{c.name}</span>
					)}
				</span>
			))}
		</span>
	);
}

/**
 * Caption, position, pause and dots of the hero slideshow. The caption is
 * announced when the player moves the pictures, not while they turn by
 * themselves (aria-live off during autoplay).
 */
/** 1 .. count: the picture numbers, one dot each. */
const pictureNumbers = (count: number): number[] =>
	Array.from({ length: count }, (_, i) => i + 1);

export function HeroControls({
	index,
	count,
	caption,
	go,
	autoplay,
	paused,
	reduced,
	setPaused,
}: {
	index: number;
	count: number;
	caption: string | null;
	go: (next: number) => void;
	autoplay: boolean;
	paused: boolean;
	reduced: boolean;
	setPaused: (paused: boolean) => void;
}) {
	return (
		<div className="absolute top-3 right-3 flex flex-col items-end gap-2 sm:top-auto sm:right-6 sm:bottom-6 lg:right-8 lg:bottom-8">
			<p
				aria-live={autoplay ? "off" : "polite"}
				className="rounded-md bg-black/55 px-2 py-1 text-white text-xs tabular-nums"
				role="status"
			>
				{caption ? `${caption} · ` : ""}
				{index + 1} / {count}
			</p>
			<div className="flex items-center gap-1 rounded-full bg-black/55 p-1">
				{reduced ? null : (
					<Button
						aria-label={paused ? "Play the slideshow" : "Pause the slideshow"}
						className="text-white hover:bg-white/15 hover:text-white"
						onClick={() => setPaused(!paused)}
						size="icon-xs"
						variant="ghost"
					>
						{paused ? <PlayIcon /> : <PauseIcon />}
					</Button>
				)}
				{pictureNumbers(count).map((n) => (
					<button
						aria-current={n === index + 1 ? "true" : undefined}
						aria-label={`Show picture ${n} of ${count}`}
						className="grid size-6 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white"
						key={`dot-${n}`}
						onClick={() => go(n - 1)}
						type="button"
					>
						<span
							className={cn(
								"block h-1.5 rounded-full transition-all",
								n === index + 1 ? "w-4 bg-white" : "w-1.5 bg-white/45"
							)}
						/>
					</button>
				))}
			</div>
		</div>
	);
}
