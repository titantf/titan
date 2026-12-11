"use client";

import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";

import { PageContainer } from "@/components/site/page-header";
import type { SampleState } from "./sample-trade";
import { SAMPLE_STATES } from "./sample-trade";
import type { PartnerMove } from "./use-trade-sim";

const MOVES: [PartnerMove, string][] = [
	["swap", "swaps a look-alike in"],
	["leave", "leaves the table"],
	["return", "comes back"],
	["lose-item", "loses an item elsewhere"],
	["cancel", "cancels"],
];

/**
 * The reviewer's panel under the preview: jump to a state, stop or speed up
 * the clock, and make the scripted player do the things a script would
 * otherwise do on its own time. Not part of the design.
 */
export function PreviewControls({
	onMove,
	onPause,
	onSpeed,
	partner,
	paused,
	speed,
	state,
}: {
	onMove: (move: PartnerMove) => void;
	onPause: (paused: boolean) => void;
	onSpeed: (speed: number) => void;
	partner: string;
	paused: boolean;
	speed: number;
	state: SampleState;
}) {
	return (
		<PageContainer>
			<details className="rounded-2xl border border-dashed p-3 text-sm">
				<summary className="cursor-pointer font-medium">
					Preview controls (not part of the page)
				</summary>
				<div className="mt-3 space-y-3">
					<div className="flex flex-wrap gap-1.5">
						{SAMPLE_STATES.map((name) => (
							<Link
								className={cn(
									"hover:bg-muted rounded-md px-2 py-1 text-xs",
									name === state ? "bg-muted font-semibold" : "bg-tint"
								)}
								href={`/live-trade-preview?state=${name}` as Route}
								key={name}
							>
								{name}
							</Link>
						))}
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<Button
							onClick={() => onPause(!paused)}
							size="sm"
							variant="outline"
						>
							{paused ? "Start the clock" : "Stop the clock"}
						</Button>
						<Button
							onClick={() => onSpeed(speed === 1 ? 4 : 1)}
							size="sm"
							variant="outline"
						>
							{speed === 1 ? "Play 4 times faster" : "Play at normal speed"}
						</Button>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						<span className="text-muted-foreground text-xs">{partner}:</span>
						{MOVES.map(([move, label]) => (
							<Button
								key={move}
								onClick={() => onMove(move)}
								size="sm"
								variant="outline"
							>
								{label}
							</Button>
						))}
					</div>
				</div>
			</details>
		</PageContainer>
	);
}
