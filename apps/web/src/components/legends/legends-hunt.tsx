import {
	type LegendsHunt as Hunt,
	LEGEND_CLASS_LABEL,
	LEGEND_COUNT,
	type Legend,
} from "@hype/contracts/legends-hunt";
import { fullNumber } from "@hype/contracts/number-format";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { OpenSection } from "@/components/core/open-section";

import { LegendsFight } from "./legends-fight";
import { TitanCrest } from "./legends-glyphs";
import { LegendsHuntTime } from "./legends-hunt-time";
import { LegendsHuntYou } from "./legends-hunt-you";

/** Words for each state, shown on the card's ribbon. */
const STATUS_LABEL: Record<Legend["status"], string> = {
	asleep: "Asleep",
	awake: "Awake now",
	beaten: "Banner raised",
	escaped: "Got away",
};

/** "Legend One" → "L": the stand-in when a legend has no art yet. */
const initial = (name: string) => name.trim().charAt(0).toUpperCase() || "?";

/** Share of the pool left, 0 to 100. */
const healthPercent = (health: number, maxHealth: number) =>
	maxHealth > 0
		? Math.min(100, Math.max(0, (Math.max(0, health) / maxHealth) * 100))
		: 0;

/** The player's art, or their initial on the team colour while there is none. */
function LegendArt({ legend }: { legend: Legend }) {
	const art = legend.art?.startsWith("https://") ? legend.art : null;
	return (
		<div className="rotl-hunt-art">
			{art ? (
				// biome-ignore lint/performance/noImgElement: legend art is an https upload on an arbitrary host
				<img
					alt={legend.name}
					decoding="async"
					height={320}
					loading="lazy"
					src={art}
					width={320}
				/>
			) : (
				<span aria-hidden="true" className="rotl-hunt-initial">
					{initial(legend.name)}
				</span>
			)}
		</div>
	);
}

/** The shared health pool: a labelled bar and the numbers in words. */
function HealthBar({ legend }: { legend: Legend }) {
	const health = Math.max(0, legend.health);
	const text = `${fullNumber(health)} / ${fullNumber(legend.maxHealth)}`;
	return (
		<div className="rotl-hunt-health">
			<div
				aria-label={`${legend.name}: health left`}
				aria-valuemax={legend.maxHealth}
				aria-valuemin={0}
				aria-valuenow={Math.min(health, legend.maxHealth)}
				aria-valuetext={`${text} health left`}
				className="rotl-hunt-bar"
				role="progressbar"
			>
				<span
					className="rotl-hunt-bar-fill"
					style={{ width: `${healthPercent(health, legend.maxHealth)}%` }}
				/>
			</div>
			<p aria-hidden="true" className="rotl-hunt-health-text">
				{text}
			</p>
		</div>
	);
}

/** What the legend is doing now, in a line or two. */
function LegendState({ legend }: { legend: Legend }) {
	switch (legend.status) {
		case "asleep":
			return (
				<p className="rotl-hunt-when">
					Wakes <LegendsHuntTime value={legend.wakesAt} />
				</p>
			);
		case "awake":
			return (
				<>
					<HealthBar legend={legend} />
					<OpenSection href="/servers">
						<Link className="rotl-hunt-fight" href={"/servers" as Route}>
							Fight now
							<ArrowRightIcon aria-hidden="true" className="size-4" />
						</Link>
					</OpenSection>
				</>
			);
		case "beaten":
			return (
				<div className="rotl-hunt-when">
					{legend.beatenAt ? (
						<p>
							Beaten <LegendsHuntTime value={legend.beatenAt} />
						</p>
					) : null}
					{legend.finalBlow ? <p>Final blow: {legend.finalBlow.name}</p> : null}
				</div>
			);
		default:
			return (
				<>
					<HealthBar legend={legend} />
					<p className="rotl-hunt-when">
						The season ended before anyone knocked it down.
					</p>
				</>
			);
	}
}

/** The ten players who hit this legend hardest, folded away. */
function TopDamage({ legend }: { legend: Legend }) {
	if (legend.top.length === 0) {
		return null;
	}
	return (
		<details className="rotl-hunt-top">
			<summary>Top damage</summary>
			<ol>
				{legend.top.map((entry) => (
					<li key={entry.steamId}>
						<span className="rotl-hunt-top-rank">{entry.rank}</span>
						<span className="rotl-hunt-top-name">{entry.name}</span>
						<span className="rotl-hunt-top-damage">
							{fullNumber(entry.damage)}
						</span>
					</li>
				))}
			</ol>
		</details>
	);
}

/** One legend: art, name, class, weapons, power, health and the board. */
function LegendCard({ legend }: { legend: Legend }) {
	const titleId = `rotl-legend-${legend.slot}`;
	return (
		<li
			className="rotl-hunt-card"
			data-status={legend.status}
			data-team={legend.team}
		>
			<article aria-labelledby={titleId} className="rotl-hunt-card-inner">
				<LegendArt legend={legend} />
				<div className="rotl-hunt-body">
					<p className="rotl-hunt-ribbon">{STATUS_LABEL[legend.status]}</p>
					<p className="rotl-hunt-numeral">Legend {legend.numeral}</p>
					<h3 className="rotl-hunt-name" id={titleId}>
						{legend.name}
					</h3>
					<p className="rotl-hunt-class">
						{legend.className
							? LEGEND_CLASS_LABEL[legend.className]
							: "Class not known yet"}
					</p>
					<LegendState legend={legend} />
					<LegendsHuntYou slot={legend.slot} />
					{legend.weapons.length > 0 ? (
						<ul aria-label="Weapons" className="rotl-hunt-weapons">
							{legend.weapons.map((weapon) => (
								<li key={weapon}>{weapon}</li>
							))}
						</ul>
					) : (
						<p className="rotl-hunt-weapons-none">Weapons not known yet</p>
					)}
					{legend.power ? (
						<p className="rotl-hunt-power">{legend.power}</p>
					) : null}
					<TopDamage legend={legend} />
				</div>
			</article>
		</li>
	);
}

/** "2 of 7 beaten. 1 awake now." */
function huntSummary(legends: readonly Legend[]): string {
	const beaten = legends.filter((l) => l.status === "beaten").length;
	const awake = legends.filter((l) => l.status === "awake").length;
	const awakeLine = awake > 0 ? ` ${awake} awake now.` : "";
	return `${beaten} of ${LEGEND_COUNT} beaten.${awakeLine}`;
}

/**
 * Chapter I while Defeat the 7 Legends is on: the seven legend bosses, each
 * a real titan player with one health pool shared by every game server. They
 * wake one by one; when all seven are beaten, the crest flies. Plain cards:
 * art, name, class, weapons in plain words and the bar, in RED, BLU and
 * titan blue.
 */
export function LegendsHunt({ hunt }: { hunt: Hunt }) {
	const home = hunt.allBeaten;
	return (
		<div className="rotl-hunt" data-home={home ? "" : undefined}>
			<p className="rotl-hunt-lede">
				A boss fight for the whole community. Kills, captures, healing,
				contracts and hits on its giant robot, on every Titan server, all come
				off one shared health bar. {huntSummary(hunt.legends)} The hunt ends{" "}
				<LegendsHuntTime value={hunt.endsAt} />.
			</p>

			<LegendsFight legends={hunt.legends} />

			<ol aria-label="The seven legends" className="rotl-hunt-row">
				{hunt.legends.map((legend) => (
					<LegendCard key={legend.slot} legend={legend} />
				))}
			</ol>

			<div className="rotl-hunt-crown">
				<div aria-hidden="true" className="rotl-hunt-crest">
					<svg aria-hidden="true" viewBox="-60 -60 120 120">
						<TitanCrest />
					</svg>
				</div>
				<p className="rotl-hunt-final">
					{home
						? "Every legend is home."
						: "Beat all seven and the crest flies."}
				</p>
			</div>
		</div>
	);
}
