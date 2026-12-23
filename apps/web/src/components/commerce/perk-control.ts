// Where each Titan+ perk of the Site Look shelf is set (#1525): its dialog in
// the shop shows that control to a player with Titan+.
import type { PlayerSettingKey } from "@hype/contracts/player-settings";

import type { SITE_PERK_TITLES } from "./site-shop";

/**
 * The Titan+ profile card (address, banner and name colour), or these
 * settings of the in-game card, both from the Loadout (loadout/plus-*.tsx).
 */
export type PerkControl =
	| { card: "in-game"; keys: readonly PlayerSettingKey[] }
	| { card: "profile" };

type PerkTitle = (typeof SITE_PERK_TITLES)[number];

const CONTROLS: Readonly<Record<PerkTitle, PerkControl | null>> = {
	"Custom banner": { card: "profile" },
	"Custom tag": { card: "in-game", keys: ["customTitle", "customTitleColor"] },
	"Custom URL": { card: "profile" },
	"Name color": { card: "profile" },
	"Target HUD": { card: "in-game", keys: ["targetHudColor"] },
	// Worn by every Titan+ player: there is nothing to set.
	"Titan+ badge": null,
	"Trails+": { card: "in-game", keys: ["trailType", "trailColor"] },
};

/** The control of the perk with this title, or null when it has none. */
export const perkControl = (title: string): PerkControl | null =>
	(CONTROLS as Readonly<Record<string, PerkControl | null>>)[title] ?? null;
