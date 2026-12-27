import { cn } from "@hype/ui/lib/utils";
import { ClockIcon, LayersIcon, SwordIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Num } from "@/components/core/num";
import type {
	BattlepassProgressView,
	CampaignSummary,
} from "@/components/progression/types";
import { seasonAt, seasonColor } from "@/components/seasons/season-look";
import { longestWord } from "@/lib/longest-word";
import {
	hasStarted,
	passProgress,
	passWhen,
	tiersWithXp,
} from "./campaign-look";
import "@/battlepass.css";

/**
 * The top of a campaign pass, a major-update poster: a night stage with the
 * campaign's banner (or its month's spot of the 2026 gradient) on a skewed
 * slab, the name in big painted type, the tier reached on a paper ticket and
 * a strip of the whole pass lit up to it, with the XP to the next tier while
 * the pass runs and the swords of an old campaign. Signed out, the ticket shows
 * the size of the pass and the strip asks to sign in. Styles: `.bp-hero` in
 * battlepass-hero.css, `.bpc-*` in battlepass-campaign.css.
 */
export function CampaignHero({
	campaign,
	maxLevel,
	rewardCount,
	progress,
	now,
	className,
}: {
	campaign: CampaignSummary;
	maxLevel: number;
	rewardCount: number;
	progress: BattlepassProgressView | null;
	/** Render time, so the server and the browser agree on "Ends in". */
	now: number;
	className?: string;
}) {
	const look = { startsAt: campaign.startsAt };
	const reached = progress ? Math.min(progress.level, maxLevel) : null;
	const complete = reached !== null && reached >= maxLevel;
	const earning = !(complete || campaign.ended) && hasStarted(campaign, now);
	return (
		<header
			className={cn("bp-hero bpc-hero", className)}
			style={
				{
					"--season-at": `${seasonAt(look)}%`,
					"--season-color": seasonColor(look),
				} as CSSProperties
			}
		>
			{campaign.banner ? (
				<span
					aria-hidden="true"
					className="bp-hero-slab bpc-hero-art"
					style={{ backgroundImage: `url("${campaign.banner}")` }}
				/>
			) : (
				<span aria-hidden="true" className="bp-hero-slab bpc-paint" />
			)}
			<span aria-hidden="true" className="bp-hero-grid" />

			<div className="bp-hero-main">
				<p className="bp-kicker">Battle pass</p>
				<h1
					className="bp-title bpc-title"
					style={
						{
							"--bpc-longest": longestWord(campaign.name),
						} as CSSProperties
					}
				>
					<span className="bp-title-paint bpc-paint">{campaign.name}</span>
				</h1>
			</div>

			<div className="bp-hero-meta">
				<p className="bp-chip">
					<ClockIcon aria-hidden="true" />
					{passWhen(campaign, now)}
				</p>
				<p className="bp-chip">
					<LayersIcon aria-hidden="true" />
					{maxLevel} tiers, <Num value={rewardCount} /> rewards
				</p>
			</div>

			<div className="bp-ticket">
				<span className="bp-ticket-kicker">
					{reached === null ? "Tiers" : "Tier"}
				</span>
				<span className="bp-ticket-num">{reached ?? maxLevel}</span>
				<span className="bp-ticket-of" data-done={complete ? "" : undefined}>
					{ticketStub(reached, maxLevel)}
				</span>
			</div>

			<div className="bp-hero-xp">
				{progress && reached !== null ? (
					<>
						<div className="bp-xp-line">
							<span>
								{complete ? (
									<strong>Every tier reached.</strong>
								) : (
									<>
										<strong>Tier {reached}</strong> of {maxLevel} reached
									</>
								)}
							</span>
							{earning ? (
								<span className="bp-xp-count">
									<CurrencyAmount
										amount={progress.xp}
										currency="battlepass-xp"
									/>{" "}
									/ <Num value={progress.xpPerLevel} /> to tier {reached + 1}
								</span>
							) : null}
							{progress.swords > 0 ? (
								<Swords count={progress.swords} max={progress.maxSwords} />
							) : null}
						</div>
						<div
							aria-label="Pass progress"
							aria-valuemax={maxLevel}
							aria-valuemin={0}
							aria-valuenow={reached}
							className="bp-xp"
							role="progressbar"
							style={
								{
									"--bp-xp": `${passProgress(tiersWithXp(reached, progress), maxLevel)}%`,
								} as CSSProperties
							}
						>
							<span className="bp-xp-fill" />
						</div>
					</>
				) : (
					<p className="bp-xp-line">
						<span>
							<Link
								className="bpc-signin"
								href={`/login?callbackURL=${encodeURIComponent(`/battlepass/${campaign.slug}`)}`}
							>
								Sign in
							</Link>{" "}
							to see your tier and the rewards you earned.
						</span>
					</p>
				)}
			</div>
		</header>
	);
}

/** The ticket's stub: the size of the pass, or that all of it is done. */
function ticketStub(reached: number | null, maxLevel: number): string {
	if (reached === null) {
		return "in the pass";
	}
	return reached >= maxLevel ? "Complete" : `of ${maxLevel}`;
}

/** The swords earned, one pip each. */
function Swords({ count, max }: { count: number; max: number }) {
	const total = Math.max(0, Math.min(20, max));
	return (
		<span className="bpc-swords">
			<SwordIcon aria-hidden="true" className="bpc-swords-icon" />
			<span className="sr-only">
				{count} of {max} swords
			</span>
			<span aria-hidden="true" className="bpc-swords-pips">
				{Array.from({ length: total }, (_, i) => i + 1).map((pip) => (
					<span data-lit={pip <= count ? "" : undefined} key={pip} />
				))}
			</span>
			<span aria-hidden="true" className="bp-xp-count">
				{count}/{max}
			</span>
		</span>
	);
}
