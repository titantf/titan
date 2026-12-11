/**
 * TF2 chat colours as the Titan plugins print them (`titan-chat/globals.sp`
 * and `say.sp`), and whether a player's colour can be read on the chat
 * background. Plain values: server and client components share them.
 */
import { hex6 } from "@hype/contracts/workshop-tags";

import { contrastRatio } from "@/lib/name-color";

/** `\x01`: TF2's default chat text. */
export const TF2_DEFAULT = "fbeccb";
/** `C_WHITE`: text after a name, and a name tag without a colour. */
export const TF2_WHITE = "ffffff";
/** `C_TEAM_RED` / `C_TEAM_BLU`: a name without a name dye. */
export const TF2_RED = "b8383b";
export const TF2_BLU = "5885a2";
/** `titan-hud/item-cards.sp`: the name in front of a Death Card in chat. */
export const TF2_CARD_NAME = "c8cbc2";
/** A name with no team (joining, spectating). */
export const TF2_NEUTRAL = "cccccc";

export type ChatTeam = "blu" | "red" | "spec";

export const TEAM_LABEL: Record<ChatTeam, string> = {
	blu: "BLU",
	red: "RED",
	spec: "Spectator",
};

export const teamColor = (team: ChatTeam): string => {
	if (team === "red") {
		return TF2_RED;
	}
	return team === "blu" ? TF2_BLU : TF2_NEUTRAL;
};

/**
 * What chat text sits on in the game: the HUD's see-through black chat box
 * over the map. This is that box over a mid-toned map (the preview strip's
 * black at 55% over its backdrop), the colour the warning measures against.
 * The stock team colours pass it; anything darker is hard to read.
 */
export const TF2_CHAT_BACKGROUND = "#1a1612";
/** Below this contrast against the chat box, text is hard to read. */
const MIN_CHAT_CONTRAST = 3;

/** Plain words when a colour is hard to read in game chat, else null. */
export function chatColorWarning(
	raw: string | null | undefined
): string | null {
	const color = hex6(raw);
	if (!color) {
		return null;
	}
	return contrastRatio(`#${color}`, TF2_CHAT_BACKGROUND) < MIN_CHAT_CONTRAST
		? "Hard to read in game chat: too dark"
		: null;
}

/** `#rrggbb` for a style, falling back when the value is not a colour. */
export const cssHex = (
	raw: string | null | undefined,
	fallback: string
): string => `#${hex6(raw) ?? fallback}`;
