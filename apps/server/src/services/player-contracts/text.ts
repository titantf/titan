// Player text of a contract (name, description) and the author name the game
// shows: tags and Markdown markup stripped, links removed, cleaned (NFC,
// control characters), length checked after cleaning, and refused when the
// shared blocklist finds a slur or obvious abuse.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import { findBlockedWord } from "@hype/contracts/text-blocklist";

import { cleanText, toPlainText } from "../../lib/sanitize";
import { contractInvalid } from "./errors";

const URL_RE =
	/\b(?:https?:\/\/|www\.)[^\s)]+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|gg|io|tf|xyz|ru|me|co|info|biz|link|ly|be|uk|de)(?:\/[^\s)]*)?\b/giu;
const MARKUP_RE = /[*_`~#>|[\]{}<>\\]/gu;

const ENTITIES: Record<string, string> = {
	"&#39;": "'",
	"&amp;": "&",
	"&gt;": " ",
	"&lt;": " ",
	"&quot;": '"',
};

/** Plain text: no tags, no links, no Markdown markup, single spaces. */
export function plainContractText(input: string): string {
	const text = toPlainText(input).replace(
		/&(?:#39|amp|gt|lt|quot);/gu,
		(e) => ENTITIES[e] ?? " "
	);
	return cleanText(
		text
			.replace(URL_RE, " ")
			.replace(/\(\s*\)/gu, " ")
			.replace(MARKUP_RE, " ")
	)
		.replace(/\s+/gu, " ")
		.trim();
}

function checked(field: string, label: string, value: string): string {
	const blocked = findBlockedWord(value);
	if (blocked) {
		throw contractInvalid(
			`The ${label} contains a word that is not allowed.`,
			field
		);
	}
	return value;
}

/** Name and description of a new contract, cleaned and checked. */
export function cleanContractText(input: {
	description: string;
	name: string;
}) {
	const name = plainContractText(input.name);
	const description = plainContractText(input.description);
	if (name.length < L.nameMin || name.length > L.nameMax) {
		throw contractInvalid(
			`The name must be ${L.nameMin} to ${L.nameMax} characters (links and markup are removed).`,
			"name"
		);
	}
	if (description.length > L.descriptionMax) {
		throw contractInvalid(
			`The description must be at most ${L.descriptionMax} characters.`,
			"description"
		);
	}
	return {
		description: checked("description", "description", description),
		name: checked("name", "name", name),
	};
}

/** Staff contract givers a player name must never pass for (finish_job_saxtonhale). */
const RESERVED_AUTHORS = ["saxton hale"];

/** The author name shown in game (ConTracker "from <author>"), sanitized. */
export function authorDisplayName(name: string): string {
	const plain = plainContractText(name).slice(0, 32) || "Player";
	const safe = findBlockedWord(plain) ? "Player" : plain;
	return RESERVED_AUTHORS.includes(safe.toLowerCase())
		? `${safe} (player)`
		: safe;
}
