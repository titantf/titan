// Game domain: players-chat — owned by the players-chat domain (docs/game/ARCHITECTURE.md §15.2).
//
// Events: players.name, players.discordInvited, players.contentInstalled,
// players.look, player.settings.seen (#3001), chat.message, support.report, social.wedding/divorce/coupleScore,
// the built-in weddings social.propose/accept/decline/cancelProposal (#764).
// Counter prefixes: playtime, couple.
// Sections: social, party (#4954); server section chatReplace (#177). Read endpoints live in routes/game/domains/players-chat.ts.
//
// Exported to other domains (§15.2):
// - `onPlaytime(listener)`: the clamped `playtime:*` seconds of every flush,
//   inside the event transaction (economy derives time-based rewards from
//   `total - afk`, §6.1). The `playtime` prefix has exactly one registered
//   handler (this domain's); listeners are how other domains hook in.
import { registerChat } from "./chat";
import { registerLook } from "./look";
import { registerNewSettings } from "./new-settings";
import { registerPartySection } from "./party/section";
import { registerPlayers } from "./players";
import { registerPlaytime } from "./playtime";
import { registerChatReplaceSection } from "./replace-section";
import { registerSocialSection } from "./section";
import { registerSocial } from "./social";
import { registerWeddings } from "./weddings";

export type { PlaytimeListener, PlaytimeSeconds } from "./playtime";
export { onPlaytime } from "./playtime";

/** Register the players-chat domain's handlers. */
export function register(): void {
	registerPlayers();
	registerLook();
	registerNewSettings();
	registerChat();
	registerSocial();
	registerWeddings();
	registerPlaytime();
	registerSocialSection();
	registerPartySection();
	registerChatReplaceSection();
}
