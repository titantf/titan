"use client";

import {
	formatCredits,
	LUNAR_NEW_YEAR_DAYS,
	lunarNewYearNow,
	RED_PACKET_ODDS_TEXT,
	RED_PACKET_PLAY_SECONDS,
	RED_PACKET_PRIZES,
} from "@hype/contracts/lunar-new-year";
import { Button } from "@hype/ui/components/button";
import { GiftIcon } from "lucide-react";

import { RedPacketArt } from "./red-packet-art";

/** What the viewer can do with this year's packet. */
export type RedPacketBannerState =
	| "claimed"
	| "loading"
	| "need-play"
	| "preview"
	| "ready"
	| "signed-out"
	| "taken";

const cents = RED_PACKET_PRIZES.map((p) => p.cents);
const LOW = formatCredits(Math.min(...cents));
const HIGH = formatCredits(Math.max(...cents));
const HOURS = RED_PACKET_PLAY_SECONDS / 3600;

/** "20 February", the same on the server and in the browser. */
const LAST_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
});

function Action({
	onClaim,
	onOpen,
	pending,
	state,
}: {
	onClaim?: () => void;
	onOpen?: () => void;
	pending: boolean;
	state: RedPacketBannerState;
}) {
	if (state === "claimed") {
		return (
			<Button className="lny-button" onClick={onOpen}>
				<GiftIcon /> Open your red packet
			</Button>
		);
	}
	if (state === "ready" || state === "preview" || state === "loading") {
		return (
			<Button
				className="lny-button"
				disabled={state !== "ready" || pending || !onClaim}
				onClick={onClaim}
			>
				<GiftIcon /> Take your red packet
			</Button>
		);
	}
	return null;
}

function introLine(): string {
	return `Every player gets one red packet this year, with ${LOW} to ${HIGH} of credits inside.`;
}

function oddsLine(): string {
	return `Odds: ${RED_PACKET_ODDS_TEXT}. One free packet per player for the ${LUNAR_NEW_YEAR_DAYS} days of the festival.`;
}

function stateLine(state: RedPacketBannerState): string {
	switch (state) {
		case "claimed":
			return "Your red packet is in your inventory. Open it, or give it to a friend in a trade.";
		case "need-play":
			return `Red packets go to players with ${HOURS} hours on Titan servers. Play a little more to take yours.`;
		case "preview":
			return "Preview: the button works on the day.";
		case "signed-out":
			return "Sign in to take yours.";
		case "taken":
			return "You took yours. Happy Lunar New Year!";
		default:
			return "Open it for credits, or give it to a friend in a trade.";
	}
}

/**
 * The Lunar New Year banner (#187, @hype/contracts/lunar-new-year): a red
 * panel with gold, the year's animal and the red packet. Renders nothing
 * outside the festival. Who sees which state, and the claim, are the
 * caller's (./red-packet-slot.tsx). Styles: `.lny` in lunar-new-year.css.
 */
export function RedPacketBanner({
	now = Date.now(),
	onClaim,
	onOpen,
	pending = false,
	state,
}: {
	now?: number;
	onClaim?: () => void;
	/** Shows the packet the player holds. */
	onOpen?: () => void;
	pending?: boolean;
	state: RedPacketBannerState;
}) {
	const festival = lunarNewYearNow(now);
	if (!festival) {
		return null;
	}
	const lastDay = LAST_DAY.format(new Date(festival.until - 1));
	return (
		<section
			aria-label="Lunar New Year"
			className="lny relative isolate overflow-hidden rounded-3xl px-5 py-7 sm:px-8 sm:py-9"
		>
			<span aria-hidden="true" className="lny-glow" />
			<div className="relative z-10 flex flex-col-reverse gap-6 sm:flex-row sm:items-center sm:gap-8">
				<div className="min-w-0 flex-1 space-y-3">
					<p className="lny-eyebrow font-bold text-[13px] uppercase tracking-[0.18em]">
						Lunar New Year {festival.year} · until {lastDay}
					</p>
					<h2 className="font-display font-extrabold text-[clamp(2rem,7vw,3.25rem)] leading-[0.95]">
						Year of the <span className="lny-gold">{festival.animal}</span>
					</h2>
					<p className="text-sm text-white/85 sm:text-base">
						{introLine()} {stateLine(state)}
					</p>
					<Action
						onClaim={onClaim}
						onOpen={onOpen}
						pending={pending}
						state={state}
					/>
					<p className="text-white/60 text-xs">{oddsLine()}</p>
				</div>
				<span className="lny-packet self-start sm:self-center">
					<RedPacketArt />
				</span>
			</div>
		</section>
	);
}
