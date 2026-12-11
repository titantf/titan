import type { MapMode } from "@hype/contracts/maps";

/**
 * Display names of the map modes. Chips use one quiet fill for every mode:
 * the colour on a map card comes from its own picture, never a colour per mode.
 */
export const MODE_LABEL: Record<MapMode, string> = {
	arena: "Arena",
	boss: "Boss",
	chill: "Chill",
	cp: "Control Points",
	ctf: "Capture the Flag",
	dodgeball: "Dodgeball",
	jump: "Jump",
	koth: "King of the Hill",
	mvm: "Mann vs. Machine",
	other: "Other",
	pass: "PASS Time",
	pd: "Player Destruction",
	pl: "Payload",
	plr: "Payload Race",
	sd: "Special Delivery",
	surf: "Surf",
	tc: "Territorial Control",
	trade: "Trade",
	vsh: "Versus Saxton Hale",
	zi: "Zombie Infection",
};

/** Short chip text, e.g. "KOTH". */
export function modeChip(mode: MapMode): string {
	return mode === "other" ? "Map" : mode.toUpperCase();
}

const PAINTING: Partial<Record<MapMode, string>> = {
	arena: "gametype_arena",
	boss: "gametype_ff2",
	cp: "gametype_cp",
	ctf: "gametype_ctf",
	dodgeball: "gametype_db",
	koth: "gametype_koth",
	mvm: "main_menu_button_mvm",
	pass: "gametype_passtime",
	pl: "gametype_payload",
	plr: "gametype_plr",
	sd: "gametype_sd",
	tc: "gametype_cp",
	vsh: "gametype_ff2",
	zi: "gametype_halloween",
};

/**
 * TF2's own menu painting of a mode (512 x 128, fading to black on the
 * right), served from the legacy assets: the picture of a map that has none.
 * Modes TF2 has no painting for get the community server one.
 */
export function modePainting(mode: MapMode): string {
	const file = PAINTING[mode] ?? "main_menu_button_community_server";
	return `/assets/images/gamemode/${file}.png`;
}
