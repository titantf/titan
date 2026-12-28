import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { withCurrency } from "@/components/core/currency-amount";
import { Flag } from "@/components/core/flag";
import { PlayerRole } from "@/components/player/player-level";
import { PlayerLink } from "@/components/social/profile-hover";
import { PodiumConfetti } from "./podium-confetti";
import {
	PODIUM_METAL,
	type PodiumEntry,
	type PodiumRank,
	podiumOrdinal,
} from "./podium-model";
import { PodiumStandee } from "./podium-standee";
import "@/podium.css";

export {
	type PodiumEntry,
	podiumLabel,
	toPodiumEntries,
} from "./podium-model";

/**
 * The top three of a board on a stage: metal plinths in perspective (second
 * left, first in the middle and tallest, third right), each lit by a beam,
 * with the player standing on top and a plaque on the front. The winner
 * stands before a drifting banner in the 2026 colours.
 *
 * What stands on a plinth, in order: `figure` (the worn merc of podium-merc.tsx,
 * which links to the profile itself), a flag (`flagCode`, the countries board), the
 * avatar as a cardboard standee, the class silhouette.
 *
 * Read out as an ordered list, best first: "1st place, Name, 1,204 kills".
 * Every layer that only paints is hidden from screen readers. Styles:
 * podium.css. The entry plays once on mount (plinths rise 3, 2, 1, figures
 * drop in, a burst over the winner); static with reduced motion or the
 * Quiet look.
 */
export function LeaderboardPodium({
	entries,
	metricLabel,
	accent,
	className,
}: {
	entries: PodiumEntry[];
	/** What the board ranks by, e.g. "score" ("Top three by score"). */
	metricLabel: string;
	/** A CSS colour for the light behind the stage (default: 2026 amber). */
	accent?: string;
	className?: string;
}) {
	// Tied players share a rank, each on a plinth of their own.
	const places = entries.toSorted((a, b) => a.rank - b.rank);
	if (places.length === 0) {
		return null;
	}
	return (
		<div
			className={cn("podium", className)}
			style={
				accent ? ({ "--podium-accent": accent } as CSSProperties) : undefined
			}
		>
			<div className="podium-scene">
				<p aria-hidden="true" className="podium-kicker">
					Top three <span>by {metricLabel}</span>
				</p>
				<ol aria-label={`Top three by ${metricLabel}`} className="podium-stage">
					{PLINTHS.map((plinth) => {
						const entry = places[plinth - 1];
						return entry ? (
							<Place entry={entry} key={plinth} plinth={plinth} />
						) : null;
					})}
				</ol>
				<span aria-hidden="true" className="podium-floor" />
			</div>
		</div>
	);
}

/** The plinths, tallest first. */
const PLINTHS: readonly PodiumRank[] = [1, 2, 3];

/** The plaque name: a player opens their hover card, others just link. */
function PlaceName({
	href,
	name,
	steamId,
}: Pick<PodiumEntry, "href" | "name" | "steamId">) {
	if (steamId) {
		// Marks that do not fit beside the name go under it, so a phone never cuts
		// a short name for them (#766).
		return (
			<span className="flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5">
				<PlayerLink
					className="podium-name max-w-full"
					href={href as Route | undefined}
					steamId={steamId}
				>
					{name}
				</PlayerLink>
				<PlayerRole marks="icon" steamId={steamId} />
			</span>
		);
	}
	if (href) {
		return (
			<Link className="podium-name" href={href as Route} prefetch={false}>
				{name}
			</Link>
		);
	}
	return <span className="podium-name">{name}</span>;
}

/** `plinth` is where they stand; `rank` what they hold, shared by a tie. */
function Place({ entry, plinth }: { entry: PodiumEntry; plinth: PodiumRank }) {
	const { rank, name, href, value, badge, steamId } = entry;
	const figure = <Figure entry={entry} />;
	return (
		<li
			className="podium-place"
			data-metal={PODIUM_METAL[rank]}
			data-rank={plinth}
			data-team={entry.team ?? undefined}
		>
			{plinth === 1 ? (
				<span aria-hidden="true" className="podium-banner">
					<span className="podium-banner-shade" />
					<span className="podium-banner-cloth" />
				</span>
			) : null}
			<span aria-hidden="true" className="podium-beam" />
			<div className="podium-rig">
				<div className="podium-figure">
					<div className="podium-drop">
						{href && !entry.figure ? (
							<Link
								aria-hidden="true"
								className="podium-figure-link"
								href={href as Route}
								prefetch={false}
								tabIndex={-1}
							>
								{figure}
							</Link>
						) : (
							figure
						)}
					</div>
					{plinth === 1 ? <PodiumConfetti /> : null}
				</div>
				<div className="podium-block">
					<span aria-hidden="true" className="podium-face-top">
						<span className="podium-shadow" />
					</span>
					<span
						aria-hidden="true"
						className="podium-face-side"
						data-side="left"
					/>
					<span
						aria-hidden="true"
						className="podium-face-side"
						data-side="right"
					/>
					<p className="podium-plaque">
						<span className="sr-only">{podiumOrdinal(rank)} place, </span>
						<PlaceName href={href} name={name} steamId={steamId} />
						<span className="sr-only">, </span>
						<span className="podium-value">
							<span className="podium-value-text">{withCurrency(value)}</span>
							{badge ? (
								<span className="podium-badge">
									<span className="sr-only">, </span>
									{badge}
								</span>
							) : null}
						</span>
					</p>
					<span aria-hidden="true" className="podium-numeral">
						{rank}
					</span>
				</div>
			</div>
		</li>
	);
}

/**
 * What stands on the plinth (decorative: the plaque carries the words). A
 * given `figure` stands as it is (podium-merc.tsx: the worn merc, its still,
 * or a standee while it loads).
 */
function Figure({ entry }: { entry: PodiumEntry }): ReactNode {
	if (entry.figure) {
		return entry.figure;
	}
	if (entry.flagCode !== undefined) {
		return (
			<span aria-hidden="true" className="podium-flag">
				<span className="podium-flag-pole" />
				<span className="podium-flag-cloth">
					{/* No code: the plain cloth, a white flag. */}
					{entry.flagCode ? (
						<Flag
							className="size-full rounded-none ring-0"
							code={entry.flagCode}
						/>
					) : null}
				</span>
				<span className="podium-flag-base" />
			</span>
		);
	}
	return (
		<PodiumStandee
			avatarUrl={entry.avatarUrl}
			name={entry.name}
			team={entry.team}
			tf2Class={entry.tf2Class}
		/>
	);
}
