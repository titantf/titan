"use client";

import {
	LEGEND_TIERS,
	type Legend,
	type LegendTier,
	legendNextTier,
	legendTierOf,
} from "@hype/contracts/legends-hunt";
import { compactNumber, fullNumber } from "@hype/contracts/number-format";
import { type Level, levelsAt } from "@hype/contracts/steps";

import {
	CurrencyAmount,
	CurrencyText,
} from "@/components/core/currency-amount";
import { SteamSignInButton } from "@/components/site/steam-sign-in-button";
import { Timeline } from "@/components/steps/timeline";

import { FIGHT_HREF } from "./legends-fight-text";
import { LegendsLoadFailed } from "./legends-load-failed";
import { type LegendYou, useLegendYou } from "./legends-me";

/** "+2,000 XP". */
const xpText = (tier: LegendTier) => `+${fullNumber(tier.xp)} XP`;

/** The next reward in a line: "37.6K more damage for Gold: +2,000 XP." */
function nextRewardText(damage: number): string {
	const next = legendNextTier(damage);
	if (!next) {
		return "Top tier reached.";
	}
	const amount = compactNumber(next.toGo);
	const more = damage > 0 ? `${amount} more` : amount;
	const reward = `${next.tier.label}: ${xpText(next.tier)}`;
	return `${more} damage for ${reward}.`;
}

/** The viewer's standing: damage, place, tier and the next reward. */
function Standing({ legend, you }: { legend: Legend; you?: LegendYou }) {
	const damage = Math.max(0, you?.damage ?? 0);
	if (damage <= 0) {
		return (
			<p className="rotl-tiers-you">
				No damage on {legend.name} yet.{" "}
				<CurrencyText>{nextRewardText(0)}</CurrencyText>
			</p>
		);
	}
	const tier = legendTierOf(damage);
	const extras = [
		you?.finalBlow ? "You landed the final blow." : "",
		you?.bannerEarned ? "Banner earned." : "",
	].filter(Boolean);
	return (
		<div className="rotl-tiers-you">
			<p className="rotl-tiers-damage">
				<b title={fullNumber(damage)}>{compactNumber(damage)}</b> damage
				{you?.rank ? <span>Rank {fullNumber(you.rank)}</span> : null}
				{tier ? <span data-tier={tier.id}>{tier.label}</span> : null}
			</p>
			<p>
				<CurrencyText>
					{[nextRewardText(damage), ...extras].join(" ")}
				</CurrencyText>
			</p>
		</div>
	);
}

/**
 * The reward track of the legend on the stage: Bronze to Australium by the
 * viewer's own damage, each with the XP it pays, the viewer's tier lit and
 * their next reward spelled out. Paid when the legend falls or gets away.
 * Signed out, a Steam sign-in in place of the standing.
 */
export function FightTiers({ legend }: { legend: Legend }) {
	const { failed, ready, retry, signedIn, you } = useLegendYou(legend.slot);
	const damage = Math.max(0, you?.damage ?? 0);
	const next = legendNextTier(damage);
	const { lead, levels } = levelsAt(
		LEGEND_TIERS.map(({ minDamage }) => minDamage),
		damage
	);
	const titleId = "rotl-tiers-title";
	let standing = <p aria-busy="true" className="rotl-tiers-wait" />;
	if (failed) {
		standing = (
			<LegendsLoadFailed onRetry={retry} what="record of your damage" />
		);
	} else if (ready && signedIn) {
		standing = <Standing legend={legend} you={you} />;
	} else if (ready) {
		standing = (
			<div className="rotl-tiers-signin">
				<p>Sign in to see your damage, your place and your next reward.</p>
				<SteamSignInButton callbackURL={FIGHT_HREF} />
			</div>
		);
	}
	return (
		<section aria-labelledby={titleId} className="rotl-board-card rotl-tiers">
			<header className="rotl-board-head">
				<h4 id={titleId}>You and your reward</h4>
				<p>XP is paid when {legend.name} falls or gets away.</p>
			</header>
			{standing}
			<Timeline
				label="Reward track"
				lead={lead}
				noun="Tier"
				stops={LEGEND_TIERS.map((tier, i) => ({
					...(levels[i] as Level),
					art: <span className="rotl-tier-medal" data-tier={tier.id} />,
					id: tier.id,
					over: (
						<>
							<b>{tier.label}</b>
							{damage > 0 && next?.tier.id === tier.id
								? `${compactNumber(damage)} / ${compactNumber(tier.minDamage)} damage`
								: `${compactNumber(tier.minDamage)} damage`}
						</>
					),
					under: <CurrencyAmount amount={tier.xp} currency="xp" sign="+" />,
				}))}
			/>
		</section>
	);
}
