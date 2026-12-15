import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { PlayerLink } from "@/components/social/profile-hover";
import { flagEmoji } from "@/components/stats/format";
import { smallAvatar } from "@/lib/avatar";
import { classAvatar, TF_CLASSES, type TfClass } from "@/lib/class-avatar";
import { PodiumConfetti } from "./podium-confetti";
import { PodiumFigureSlot } from "./podium-figure-slot";
import { PODIUM_METAL, type PodiumEntry, podiumOrdinal } from "./podium-model";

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
 * What stands on a plinth, in order: `figure` (a worn 3D look or its render,
 * see podium-figure-slot.tsx), a flag (`flagCode`, the countries board), the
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
	const places = [...entries]
		.filter((e, i, all) => all.findIndex((o) => o.rank === e.rank) === i)
		.sort((a, b) => a.rank - b.rank);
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
					{places.map((entry) => (
						<Place entry={entry} key={entry.rank} />
					))}
				</ol>
				<span aria-hidden="true" className="podium-floor" />
			</div>
		</div>
	);
}

/** The plaque name: a player opens their hover card, others just link. */
function PlaceName({
	href,
	name,
	steamId,
}: Pick<PodiumEntry, "href" | "name" | "steamId">) {
	if (steamId) {
		return (
			<PlayerLink
				className="podium-name"
				href={href as Route | undefined}
				steamId={steamId}
			>
				{name}
			</PlayerLink>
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

function Place({ entry }: { entry: PodiumEntry }) {
	const { rank, name, href, value, badge, steamId } = entry;
	const figure = <Figure entry={entry} />;
	return (
		<li
			className="podium-place"
			data-metal={PODIUM_METAL[rank]}
			data-rank={rank}
			data-team={entry.team ?? undefined}
		>
			{rank === 1 ? (
				<span aria-hidden="true" className="podium-banner">
					<span className="podium-banner-cloth" />
				</span>
			) : null}
			<span aria-hidden="true" className="podium-beam" />
			<div className="podium-rig">
				<div className="podium-figure">
					<div className="podium-drop">
						{href ? (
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
					{rank === 1 ? <PodiumConfetti /> : null}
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
							<span className="podium-value-text">{value}</span>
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

/** What stands on the plinth (decorative: the plaque carries the words). */
function Figure({ entry }: { entry: PodiumEntry }): ReactNode {
	if (entry.figure) {
		return (
			<PodiumFigureSlot rank={entry.rank}>{entry.figure}</PodiumFigureSlot>
		);
	}
	if (entry.flagCode !== undefined) {
		return (
			<span aria-hidden="true" className="podium-flag">
				<span className="podium-flag-pole" />
				<span className="podium-flag-cloth">
					<span className="podium-flag-emoji">{flagEmoji(entry.flagCode)}</span>
				</span>
				<span className="podium-flag-base" />
			</span>
		);
	}
	// Steam's grey question mark counts as no picture (lib/avatar.ts).
	const src = smallAvatar(entry.avatarUrl) ? entry.avatarUrl : undefined;
	return (
		<span aria-hidden="true" className="podium-standee">
			<span className="podium-card" data-team={entry.team ?? undefined}>
				<span className="podium-card-face">
					{src ? (
						// biome-ignore lint/performance/noImgElement: a remote avatar or worn still at a fixed size; next/image adds nothing here.
						<img alt="" decoding="async" height={184} src={src} width={184} />
					) : (
						<Silhouette name={entry.name} tf2Class={entry.tf2Class} />
					)}
				</span>
			</span>
			<span className="podium-foot" />
		</span>
	);
}

const isTfClass = (value: string | null | undefined): value is TfClass =>
	(TF_CLASSES as readonly string[]).includes(value ?? "");

/** The class silhouette on a TF2 paint (the class given, else one picked from the name). */
function Silhouette({
	name,
	tf2Class,
}: {
	name: string;
	tf2Class?: string | null;
}) {
	const picked = classAvatar(name);
	const given = tf2Class?.toLowerCase();
	const cls = isTfClass(given) ? given : picked.tfClass;
	const { tones } = picked;
	return (
		<span
			className="podium-silhouette"
			style={
				{
					"--lit": tones.lit,
					background: `radial-gradient(80% 70% at 50% 30%, ${tones.glow}, ${tones.base} 55%, ${tones.edge})`,
					color: tones.ink,
				} as CSSProperties
			}
		>
			<svg aria-hidden="true" focusable="false">
				<use href={`/avatars/class/${cls}.svg#s`} />
			</svg>
		</span>
	);
}
