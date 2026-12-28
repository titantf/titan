import type { MapRating } from "@hype/contracts/maps";

import { countLabel, formatCompact, formatNumber } from "@/lib/format";

const SECONDS_PER_HOUR = 3600;
/** A map or a version without any recorded play time. */
export const NO_PLAY_YET = "No play recorded yet";
const ONLY_DIGITS = /^\d*$/;

/**
 * Player-seconds as hours, never rounded to a misleading 0:
 * short "0 h", "< 1 h", "2.5 h", "1,234 h", "12.3K h";
 * long "0 hours", "Under 1 hour", "1 hour", "2.5 hours", "12.3K hours".
 */
export function formatHours(
	seconds: number,
	{ long = false }: { long?: boolean } = {}
): string {
	const unit = (value: number) => {
		if (!long) {
			return " h";
		}
		return value === 1 ? " hour" : " hours";
	};
	if (!(seconds > 0)) {
		return `0${unit(0)}`;
	}
	const hours = seconds / SECONDS_PER_HOUR;
	if (hours < 1) {
		return long ? "Under 1 hour" : "< 1 h";
	}
	if (hours < 10) {
		const value = Math.round(hours * 10) / 10;
		return `${formatNumber(value)}${unit(value)}`;
	}
	if (hours < 10_000) {
		const value = Math.round(hours);
		return `${formatNumber(value)}${unit(value)}`;
	}
	return `${formatCompact(hours)}${unit(hours)}`;
}

/** Average stars with one decimal: 4.25 -> "4.3". */
export function formatStars(average: number): string {
	return (Math.round(average * 10) / 10).toFixed(1);
}

/** Screen reader and tooltip text for a rating. */
export function ratingLabel(rating: Pick<MapRating, "average" | "count">) {
	if (rating.count <= 0) {
		return "Not rated yet";
	}
	return `Rated ${formatStars(rating.average)} of 5 by ${countLabel(rating.count, "player")}`;
}

/** "No one playing now", "1 player playing now", "12 players playing now". */
export function playersNowLabel(players: number): string {
	if (players <= 0) {
		return "No one playing now";
	}
	return `${countLabel(players, "player")} playing now`;
}

/**
 * An old version on a card: "rc1", or the whole file name when the version is
 * missing or a bare number, which says nothing by itself (#3177).
 */
export const versionLabel = (name: string, version: string): string =>
	ONLY_DIGITS.test(version) ? name : version;

/** "by Valve", "by A and B", "by A, B and 2 more"; null without creators. */
export function creatorsLine(names: readonly string[]): string | null {
	const clean = names.map((n) => n.trim()).filter(Boolean);
	if (clean.length === 0) {
		return null;
	}
	if (clean.length === 1) {
		return `by ${clean[0]}`;
	}
	if (clean.length === 2) {
		return `by ${clean[0]} and ${clean[1]}`;
	}
	const rest = clean.length - 2;
	return `by ${clean[0]}, ${clean[1]} and ${rest} more`;
}
