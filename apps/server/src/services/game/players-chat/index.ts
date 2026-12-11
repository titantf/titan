// Game domain: players-chat — owned by the players-chat domain (docs/game/ARCHITECTURE.md §15.2).
//
// Events: players.name, players.discordInvited, players.contentInstalled,
// chat.message, support.report, social.wedding. Counter prefix: playtime.
// Section: social. Read endpoints live in routes/game/domains/players-chat.ts.
//
// Exported to other domains (§15.2):
// - `onPlaytime(listener)`: the clamped `playtime:*` seconds of every flush,
//   inside the event transaction (economy derives time-based rewards from
//   `total - afk`, §6.1). The `playtime` prefix has exactly one registered
//   handler (this domain's); listeners are how other domains hook in.
import { registerChat } from "./chat";
import { registerPlayers } from "./players";
import { registerPlaytime } from "./playtime";
import { registerSocialSection } from "./section";
import { registerSocial } from "./social";

export type { PlaytimeListener, PlaytimeSeconds } from "./playtime";
export { onPlaytime } from "./playtime";

/** Register the players-chat domain's handlers. */
export function register(): void {
	registerPlayers();
	registerChat();
	registerSocial();
	registerPlaytime();
	registerSocialSection();
}
