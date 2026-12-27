// The `user` and `player` options of /rank and /profile: whom the command is
// about, and the replies for a player it cannot show. One place, so no command
// can say more about a hidden player than another.
import type { Wanted } from "../backend-player";
import type { CommandContext } from "../context";
import {
	escapeName,
	type Interaction,
	type InteractionResponse,
	invoker,
	notice,
	option,
	SNOWFLAKE,
} from "../interaction";
import { cutText } from "../text";

const QUERY_MAX = 64;

/** Whom the options name; without options the caller. Null: nobody. */
export function wantedPlayer(i: Interaction): Wanted | null {
	const me = invoker(i);
	const player = option(i, "player");
	if (typeof player === "string" && player.trim()) {
		return { query: cutText(player.trim(), QUERY_MAX) };
	}
	const user = option(i, "user");
	const discordId = typeof user === "string" ? user : me?.id;
	return discordId && SNOWFLAKE.test(discordId)
		? { discordId, self: discordId === me?.id }
		: null;
}

export const nobodyNamed = () =>
	notice("Tell me which player: use the user or player option.");

/** The private reply for a lookup that found nobody to show. `what`: "rank". */
export function notShown(
	ctx: CommandContext,
	wanted: Wanted,
	what: string
): InteractionResponse {
	if ("query" in wanted) {
		// One answer for "no such player" and "private profile".
		return notice(
			`No player found for "${escapeName(wanted.query)}". Private profiles are not shown.`
		);
	}
	if (wanted.self) {
		return ctx.notLinked(
			"Your Discord is not linked to a Steam account yet. You can also look someone up with the player option."
		);
	}
	// The same words whether the user is not linked, keeps sharing off or has a
	// private profile: the reply must not tell which.
	return notice(
		`There is no ${what} to show for <@${wanted.discordId}>. Someone shows up here only after linking a Steam account and turning sharing on with /sharing, and never with a private profile.`
	);
}
