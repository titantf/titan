// A new best time of a mission is told in the chat of every other game server
// (#1980). The server it was played on says it itself. Players who keep first
// finishes out of the feed are not named.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { missionWithMap } from "@hype/contracts/map-names";
import { ProfileModel } from "@hype/db";
import { fasterText } from "@hype/game-contract";

import { queueInGameBroadcast, rconSafe } from "../../casino/common";
import { sharesMoment } from "../../social/moment-posts";
import { missionNamed } from "../../stats/mission-records";
import type { EventCtx } from "../core/registry";
import type { TimeField } from "./mvm-times";

/** Names in one line; the others are counted. */
const MOST_NAMES = 3;
const NAME_LENGTH = 24;

/** A name as its reader sees it, without colour codes, cut to fit the line. */
export const nameInLine = (name: string | undefined): string =>
	[...rconSafe(plainPlayerName(name))].slice(0, NAME_LENGTH).join("").trim();

/** "1:02:03.456", "12:03.4" cut to what is known: a whole second has no part. */
export function clockText(seconds: number): string {
	const ms = Math.round(seconds * 1000);
	const whole = Math.floor(ms / 1000);
	const hours = Math.floor(whole / 3600);
	const minutes = Math.floor(whole / 60) % 60;
	const two = (n: number) => String(n).padStart(2, "0");
	const part = ms % 1000;
	return [
		hours > 0 ? `${hours}:${two(minutes)}` : String(minutes),
		`:${two(whole % 60)}`,
		part > 0 ? `.${String(part).padStart(3, "0")}` : "",
	].join("");
}

/**
 * "Disk Deletion x1000 with extended upgrades": x1000 and the extended upgrades
 * have records of their own, so the line says which one it is.
 */
const recordName = (
	name: string,
	{ extendedUpgrades, x1000 }: Pick<TimeField, "extendedUpgrades" | "x1000">
): string =>
	[
		name,
		x1000 ? " x1000" : "",
		extendedUpgrades ? " with extended upgrades" : "",
	].join("");

/** "Ann, Ben and 4 more", or the size of the team when nobody may be named. */
export function teamText(names: readonly string[], size: number): string {
	const named = names.slice(0, MOST_NAMES);
	const left = size - named.length;
	if (named.length === 0) {
		return size === 1 ? "A player" : `A team of ${size}`;
	}
	if (left > 0) {
		return `${named.join(", ")} and ${left} more`;
	}
	return named.length > 1
		? `${named.slice(0, -1).join(", ")} and ${named.at(-1)}`
		: String(named[0]);
}

export async function tellRecord(
	ctx: EventCtx,
	run: {
		field: TimeField;
		players: readonly string[];
		seconds: number;
		/** The best time before this run. */
		was: number;
	}
): Promise<void> {
	const { field, players, seconds, was } = run;
	const profiles = await ProfileModel.find(
		{ steamId: { $in: [...players] } },
		{ name: 1, settings: 1 },
		{ session: ctx.session }
	).lean<
		{
			name?: string;
			settings?: Parameters<typeof sharesMoment>[0]["settings"];
		}[]
	>();
	const names = profiles
		.filter((player) => sharesMoment(player, "mission_done"))
		.map((player) => nameInLine(player.name))
		.filter(Boolean);
	const { name } = await missionNamed(field);
	const told = missionWithMap({ map: field.map, name });
	const mission = recordName(rconSafe(told), field);
	await queueInGameBroadcast(
		{
			chat: `{titanblue}${teamText(names, players.length)}{titanwhite} set a new record on {titanblue}${mission}{titanwhite}: ${clockText(seconds)}, ${fasterText(was - seconds)}`,
			notOn: ctx.server._id,
		},
		ctx.session
	);
}
