// What somebody types to find a player, and how it is compared with a name:
// shared by the site search, the player pickers, the player directory, the
// farm world and the staff search.
import { plainPlayerName } from "@hype/contracts/colour-codes";
import { parsePlayerQuery } from "@hype/contracts/tf2-player-query";
import { tryToSteamId64 } from "@hype/db/lib/steamid";

import { escapeText } from "./text-search";

const DIGITS_RE = /^\d+$/;
const MARKS_RE = /\p{M}+/gu;

/**
 * The SteamID64 of what was typed: any SteamID format, or a Steam profile link
 * with the SteamID64 in it. Null for everything else. A short number is a name
 * ("1337"), not an account id. An /id/ link is null: only Steam knows whose it
 * is.
 */
export function typedSteamId(q: string): string | null {
	const text = q.trim();
	const ref = parsePlayerQuery(text);
	if (ref?.kind === "steam-id") {
		return ref.steamId;
	}
	return DIGITS_RE.test(text) ? null : tryToSteamId64(text);
}

/**
 * A name as the searches compare it: as the site shows it (no colour codes),
 * case and accents ignored. A text that is only a code stays as it is.
 */
export const foldName = (name: string | null | undefined): string =>
	(plainPlayerName(name) || (name ?? ""))
		.normalize("NFD")
		.replace(MARKS_RE, "")
		.toLowerCase()
		.trim();

/** A colour code in a player's name: `<#ef8141>` or `#ef8141`. */
const CODE = "(?:<#[0-9a-f]{6}(?:[0-9a-f]{2})?>|#[0-9a-f]{6})";

/**
 * Players whose name starts with a colour code and then with `term`, as the
 * site shows it: the other searches by start compare the code. Reads only the
 * names that start with "#" or "<#" from the plain { name } index, so run it
 * without a collation. Case is ignored, accents are not.
 */
export function codedPrefix(term: string): Record<string, unknown> {
	// Every letter can have a colour of its own.
	const letters = Array.from(term, (letter) => escapeText(letter)).join(
		`${CODE}*`
	);
	const regex = { $options: "i", $regex: `^(?:${CODE}|\\s)+${letters}` };
	return {
		$or: [
			{ name: { $gte: "<#", $lt: "<$", ...regex } },
			{ name: { $gte: "#", $lt: "$", ...regex } },
		],
	};
}
