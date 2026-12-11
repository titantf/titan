// The bot's bearer token, as the API knows it: sha256 hashes only
// (DISCORD_BOT_API_TOKEN_SHA256, "new,old" during a rotation).

const HEX64 = /^[0-9a-f]{64}$/iu;

export interface BotTokenHashes {
	/** Usable hashes. Empty = the bot API answers 401 to everyone (bot off). */
	hashes: string[];
	/** Listed entries that are not 64 hex characters, so they can match nothing. */
	ignored: number;
}

export function parseBotTokenHashes(raw: string | undefined): BotTokenHashes {
	const entries = (raw ?? "")
		.split(",")
		.map((entry) => entry.trim())
		.filter(Boolean);
	const hashes = entries.filter((entry) => HEX64.test(entry));
	return { hashes, ignored: entries.length - hashes.length };
}

export interface BotTokenWarning {
	accepted: number;
	action: "discord.bot.token_hash_ignored";
	ignored: number;
}

/**
 * A typo in the variable used to turn the bot off without a trace. This is
 * the boot warning for it: counts only, never the configured values.
 */
export function botTokenWarning(
	tokens: BotTokenHashes
): BotTokenWarning | null {
	return tokens.ignored > 0
		? {
				accepted: tokens.hashes.length,
				action: "discord.bot.token_hash_ignored",
				ignored: tokens.ignored,
			}
		: null;
}
