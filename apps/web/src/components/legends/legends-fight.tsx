import {
	frontLegend,
	LEGEND_CLASS_LABEL,
	LEGEND_DAMAGE_RULES,
	LEGEND_HEAL_SHARE,
	LEGEND_WEAK_POINT_MULTIPLIER,
	type Legend,
	type LegendDamageRule,
	legendWeakPoint,
	nextLegend,
} from "@hype/contracts/legends-hunt";
import { fullNumber } from "@hype/contracts/number-format";
import { ArrowRightIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";

import { OpenSection } from "@/components/core/open-section";

import { LegendsHuntTime } from "./legends-hunt-time";
import { LegendsHuntYou } from "./legends-hunt-you";

/** Players on the stage's own damage board. */
const FIGHT_TOP_COUNT = 5;

/** Share of the pool left, 0 to 100, to one decimal. */
export function fightHealthPercent(health: number, maxHealth: number): number {
	if (maxHealth <= 0) {
		return 0;
	}
	const share = (Math.max(0, health) / maxHealth) * 100;
	return Math.round(Math.min(100, share) * 10) / 10;
}

/**
 * "+25", "1 per 20 health healed", "1 per point of damage"; times
 * `multiplier` on the legend's weak point ("+100" for a +50 line).
 */
export function damageValueText(
	rule: LegendDamageRule,
	multiplier = 1
): string {
	const damage = rule.damage * multiplier;
	if (!rule.unit) {
		return `+${fullNumber(damage)}`;
	}
	const per = rule.per === 1 ? "" : `${fullNumber(rule.per)} `;
	return `${fullNumber(damage)} per ${per}${rule.unit}`;
}

/** The legend's art, or its initial on the team colour. */
function FightArt({ legend }: { legend: Legend }) {
	const art = legend.art?.startsWith("https://") ? legend.art : null;
	return (
		<div className="rotl-fight-art">
			{art ? (
				// biome-ignore lint/performance/noImgElement: legend art is an https upload on an arbitrary host
				<img
					alt={legend.name}
					decoding="async"
					height={480}
					src={art}
					width={480}
				/>
			) : (
				<span aria-hidden="true" className="rotl-fight-initial">
					{legend.name.trim().charAt(0).toUpperCase() || "?"}
				</span>
			)}
		</div>
	);
}

/** The big shared bar: percent, numbers, and a tick every tenth. */
function FightBar({ legend }: { legend: Legend }) {
	const health = Math.max(0, legend.health);
	const percent = fightHealthPercent(health, legend.maxHealth);
	const numbers = `${fullNumber(health)} of ${fullNumber(legend.maxHealth)}`;
	return (
		<div className="rotl-fight-health">
			<div className="rotl-fight-health-head">
				<span>Health left</span>
				<b>{percent}%</b>
			</div>
			<div
				aria-label={`${legend.name}: health left`}
				aria-valuemax={legend.maxHealth}
				aria-valuemin={0}
				aria-valuenow={Math.min(health, legend.maxHealth)}
				aria-valuetext={`${numbers} health left`}
				className="rotl-fight-bar"
				role="progressbar"
			>
				<span
					className="rotl-fight-bar-fill"
					style={{ width: `${percent}%` }}
				/>
			</div>
			<p aria-hidden="true" className="rotl-fight-health-numbers">
				{numbers}
			</p>
		</div>
	);
}

/** The few players who hit it hardest so far. */
function FightTop({ legend }: { legend: Legend }) {
	const top = legend.top.slice(0, FIGHT_TOP_COUNT);
	if (top.length === 0) {
		return null;
	}
	return (
		<div className="rotl-fight-top">
			<h4>Hardest hitters</h4>
			<ol>
				{top.map((entry) => (
					<li key={entry.steamId}>
						<span className="rotl-fight-top-rank">{entry.rank}</span>
						<span className="rotl-fight-top-name">{entry.name}</span>
						<span className="rotl-fight-top-damage">
							{fullNumber(entry.damage)}
						</span>
					</li>
				))}
			</ol>
		</div>
	);
}

/** Every way to hurt it, with its weak point first and doubled. */
function DealDamage({ legend, awake }: { awake: boolean; legend: Legend }) {
	const weak = legendWeakPoint(legend.className);
	const weakInTable = LEGEND_DAMAGE_RULES.some((r) => r.code === weak?.code);
	const heal = Math.round(LEGEND_HEAL_SHARE * 100);
	return (
		<section aria-labelledby="rotl-fight-deal" className="rotl-fight-deal">
			<h3 id="rotl-fight-deal">Deal damage</h3>
			<p className="rotl-fight-deal-lede">
				{awake
					? `Everything you do on any Titan server hits ${legend.name}.`
					: `Once ${legend.name} wakes, everything you do on any Titan server hits it.`}{" "}
				Every player shares the one health bar.
			</p>
			{weak && !weakInTable ? (
				<p className="rotl-fight-weak">
					<span>Weak point</span>
					<b>{weak.label}</b>
					<em>x{LEGEND_WEAK_POINT_MULTIPLIER} damage</em>
				</p>
			) : null}
			<ul className="rotl-fight-rules">
				{LEGEND_DAMAGE_RULES.map((rule) => {
					const isWeak = rule.code === weak?.code;
					return (
						<li data-weak={isWeak ? "" : undefined} key={rule.code}>
							<span className="rotl-fight-rule-label">
								{rule.label}
								{isWeak ? (
									<em>Weak point x{LEGEND_WEAK_POINT_MULTIPLIER}</em>
								) : null}
							</span>
							<span className="rotl-fight-rule-value">
								{damageValueText(
									rule,
									isWeak ? LEGEND_WEAK_POINT_MULTIPLIER : 1
								)}
							</span>
						</li>
					);
				})}
			</ul>
			<p className="rotl-fight-deal-note">
				The final blow on its giant robot also deals all the health the robot
				had left. Lose a wave or a round to it and it heals {heal}%.
			</p>
		</section>
	);
}

/**
 * The boss fight at the top of the hunt: the legend at the front (awake the
 * longest) on a big stage with the shared health bar, what hurts it and who
 * hits it hardest. Before the first wakes, the next one waits on the stage.
 * Nothing shows once none is awake or asleep (all beaten or got away).
 */
export function LegendsFight({ legends }: { legends: readonly Legend[] }) {
	const front = frontLegend(legends);
	const legend = front ?? nextLegend(legends);
	if (!legend) {
		return null;
	}
	const awake = legend === front;
	const titleId = "rotl-fight-name";
	return (
		<section
			aria-labelledby={titleId}
			className="rotl-fight"
			data-awake={awake ? "" : undefined}
			data-team={legend.team}
		>
			<div className="rotl-fight-stage">
				<FightArt legend={legend} />
				<div className="rotl-fight-boss">
					<p className="rotl-fight-kicker">
						<span className="rotl-fight-tag" data-live={awake ? "" : undefined}>
							{awake ? "Boss fight" : "Up next"}
						</span>
						Legend {legend.numeral}
					</p>
					<h3 className="rotl-fight-name" id={titleId}>
						{legend.name}
					</h3>
					<p className="rotl-fight-class">
						{legend.className
							? LEGEND_CLASS_LABEL[legend.className]
							: "Class not known yet"}
						{legend.weapons.length > 0 ? (
							<span> with {legend.weapons.join(", ")}</span>
						) : null}
					</p>
					{legend.power ? (
						<p className="rotl-fight-power">{legend.power}</p>
					) : null}
					{awake ? (
						<>
							<FightBar legend={legend} />
							<div className="rotl-fight-actions">
								<OpenSection href="/servers">
									<Link className="rotl-hunt-fight" href={"/servers" as Route}>
										Fight now
										<ArrowRightIcon aria-hidden="true" className="size-4" />
									</Link>
								</OpenSection>
								<LegendsHuntYou slot={legend.slot} />
							</div>
						</>
					) : (
						<p className="rotl-fight-wakes">
							Wakes <LegendsHuntTime value={legend.wakesAt} />
						</p>
					)}
					{awake ? <FightTop legend={legend} /> : null}
				</div>
			</div>
			<DealDamage awake={awake} legend={legend} />
		</section>
	);
}
