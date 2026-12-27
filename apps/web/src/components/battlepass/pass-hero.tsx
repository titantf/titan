"use client";

import { cn } from "@hype/ui/lib/utils";
import { ClockIcon } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { RollingNumber } from "@/components/core/micro/rolling-number";
import { Num } from "@/components/core/num";
import {
	seasonAt,
	seasonColor,
	seasonTitle,
} from "@/components/seasons/season-look";
import {
	formatCountdown,
	isComplete,
	PASS_TIERS,
	tierProgress,
	unlocksOnPurchase,
	xpToNext,
} from "./pass-look";
import type { PassData } from "./types";
import "@/seasons.css";
import "@/battlepass.css";

function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const id = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(id);
	}, []);
	return now;
}

/**
 * The top of /battlepass, built like a major-update poster: a night stage
 * with a slab of the season's own colour behind, the month in big painted
 * type, the tier reached struck on a paper ticket, the XP bar to the next
 * tier and the true time left. Premium shows as a rubber stamp once owned,
 * else a ticket-shaped button with the credit price.
 *
 * `onBuyPremium` gets the button, so the page can start the purchase and,
 * on success, call `usePurchaseMoment().celebrate({ from: button, big: true,
 * label: "Premium pass" })`. Return a promise to show the button busy until
 * it settles. Styles: `.bp-hero` in battlepass.css.
 */
export function PassHero({
	pass,
	onBuyPremium,
	className,
}: {
	pass: PassData;
	onBuyPremium?: (button: HTMLButtonElement) => unknown;
	className?: string;
}) {
	const now = useNow();
	const left = formatCountdown(pass.season.endsAt, now);
	const over = left === null;
	const complete = isComplete(pass);
	const pct = tierProgress(pass);
	const look = { ...pass.season, status: "active" as const };

	// Stamp the seal only when premium arrives while watching.
	const wasPremium = useRef(pass.premium);
	const [stamp, setStamp] = useState(0);
	useEffect(() => {
		if (pass.premium && !wasPremium.current) {
			setStamp((n) => n + 1);
		}
		wasPremium.current = pass.premium;
	}, [pass.premium]);

	return (
		<header
			className={cn("bp-hero", className)}
			data-complete={complete ? "" : undefined}
			style={
				{
					"--season-at": `${seasonAt(look)}%`,
					"--season-color": seasonColor(look),
				} as CSSProperties
			}
		>
			<span aria-hidden="true" className="bp-hero-slab season-paint" />
			<span aria-hidden="true" className="bp-hero-grid" />

			<div className="bp-hero-main">
				<p className="bp-kicker">Season {pass.season.number} pass</p>
				<h1 className="bp-title">
					<span className="bp-title-paint season-paint">
						{seasonTitle(look)}
					</span>
				</h1>
			</div>

			<div className="bp-hero-meta">
				<p className="bp-chip">
					<ClockIcon aria-hidden="true" />
					{over ? "Season over" : `Ends in ${left}`}
				</p>
				{pass.premium ? (
					<p
						className="bp-seal"
						data-stamp={stamp > 0 ? "" : undefined}
						key={stamp}
					>
						<span className="bp-seal-word">Premium</span>
						{pass.viaTitanPlus ? (
							<span className="bp-seal-note">with Titan+</span>
						) : null}
					</p>
				) : null}
				{pass.premium || over ? null : (
					<BuyButton onBuy={onBuyPremium} pass={pass} />
				)}
			</div>

			<div className="bp-ticket">
				<span className="bp-ticket-kicker">Tier</span>
				<span className="bp-ticket-num">
					<RollingNumber value={pass.tier} />
				</span>
				<span className="bp-ticket-of" data-done={complete ? "" : undefined}>
					{complete ? "Complete" : `of ${PASS_TIERS}`}
				</span>
			</div>

			<div className="bp-hero-xp">
				{complete ? (
					<p className="bp-xp-line">
						<strong>Pass complete.</strong> Every tier is yours this season.
					</p>
				) : (
					<>
						<div className="bp-xp-line">
							<span>
								<strong>
									<CurrencyAmount
										amount={xpToNext(pass)}
										currency="battlepass-xp"
									/>
								</strong>{" "}
								to tier {pass.tier + 1}
							</span>
							<span className="bp-xp-count">
								<CurrencyAmount
									amount={pass.xpIntoTier}
									currency="battlepass-xp"
								/>{" "}
								/ <Num value={pass.xpPerTier} />
							</span>
						</div>
						<div
							aria-label={`Tier ${pass.tier + 1} progress`}
							aria-valuemax={100}
							aria-valuemin={0}
							aria-valuenow={Math.round(pct)}
							className="bp-xp"
							role="progressbar"
							style={{ "--bp-xp": `${pct}%` } as CSSProperties}
						>
							<span className="bp-xp-fill" />
						</div>
					</>
				)}
			</div>
		</header>
	);
}

function BuyButton({
	pass,
	onBuy,
}: {
	pass: PassData;
	onBuy?: (button: HTMLButtonElement) => unknown;
}) {
	const [busy, setBusy] = useState(false);
	const unlocks = unlocksOnPurchase(pass).length;
	return (
		<div className="bp-buy-wrap">
			<button
				aria-busy={busy || undefined}
				className="bp-buy"
				disabled={busy || !onBuy}
				onClick={async (e) => {
					if (!onBuy) {
						return;
					}
					const button = e.currentTarget;
					setBusy(true);
					try {
						await onBuy(button);
					} finally {
						setBusy(false);
					}
				}}
				type="button"
			>
				<span className="bp-buy-label">{busy ? "Buying" : "Get premium"}</span>
				<span className="bp-buy-price">
					<CreditsIcon />
					<Num value={pass.premiumPriceCredits} />
					<span className="sr-only"> credits</span>
				</span>
			</button>
			<p className="bp-buy-note">
				{unlocks > 0
					? `Unlocks the ${unlocks} premium ${unlocks === 1 ? "reward" : "rewards"} you've reached. Included with Titan+.`
					: "Cosmetics and credits on every tier. Included with Titan+."}
			</p>
		</div>
	);
}
