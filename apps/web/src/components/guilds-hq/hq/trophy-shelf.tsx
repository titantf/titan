import { shelfSlots, UNLOCKS } from "@hype/contracts/guilds-rules";
import { cn } from "@hype/ui/lib/utils";
import { LockIcon } from "lucide-react";
import { LevelNum } from "@/components/core/num";
import { Panel } from "../parts";
import type { Trophy } from "../types";
import { TROPHY_NAMES, TrophyArt } from "./trophy-art";

const PLANK = "border-foreground/20 border-b-[5px]";

/**
 * What the guild has won, as objects standing on a shelf: weekly podium
 * stands, Rival Cups, gold contract medals, season wreaths. Empty places are
 * dashed, and the next place a level unlocks is shown locked.
 */
export function TrophyShelf({
	className,
	level,
	trophies,
}: {
	className?: string;
	level: number;
	trophies: Trophy[];
}) {
	const slots = shelfSlots(level);
	const shown = trophies.slice(0, slots);
	const empty = Math.max(0, slots - shown.length);
	const more = UNLOCKS.find((u) => u.kind === "shelf" && u.level > level);
	return (
		<Panel
			aside={
				trophies.length > 0
					? `${trophies.length} won · ${slots} places`
					: `${slots} places`
			}
			className={className}
			id="trophies"
			title="Trophy shelf"
		>
			<ul className="grid grid-cols-4 gap-y-4 sm:grid-cols-8">
				{shown.map((trophy) => (
					<li className="min-w-0 text-center" key={trophy.id}>
						<div className={cn("flex h-20 items-end justify-center", PLANK)}>
							<TrophyArt className="h-[70px] w-[60px]" kind={trophy.kind} />
						</div>
						<p className="mt-1.5 text-balance px-0.5 font-semibold text-xs leading-tight">
							<span className="sr-only">{TROPHY_NAMES[trophy.kind]}, </span>
							{trophy.label}
						</p>
						<p className="mt-0.5 truncate px-0.5 text-[11px] text-muted-foreground">
							{trophy.note}
						</p>
					</li>
				))}
				{Array.from({ length: empty }, (_, i) => (
					<li
						aria-hidden="true"
						className="min-w-0"
						// biome-ignore lint/suspicious/noArrayIndexKey: identical empty places.
						key={`empty-${i}`}
					>
						<div
							className={cn("flex h-20 items-end justify-center pb-1", PLANK)}
						>
							<span className="h-12 w-10 rounded-md border border-foreground/25 border-dashed" />
						</div>
					</li>
				))}
				{more ? (
					<li className="min-w-0 text-center">
						<div
							className={cn("flex h-20 items-end justify-center pb-1", PLANK)}
						>
							<span className="flex h-12 w-10 items-center justify-center rounded-md bg-tint-strong">
								<LockIcon aria-hidden="true" className="size-3.5" />
							</span>
						</div>
						<p className="mt-1.5 text-muted-foreground text-xs">
							Level <LevelNum value={more.level} />
						</p>
					</li>
				) : null}
			</ul>
			{trophies.length === 0 ? (
				<p className="mt-4 text-muted-foreground text-sm">
					Nothing yet. Beat a rival, reach gold on a contract or finish a week
					in the top three.
				</p>
			) : null}
		</Panel>
	);
}
