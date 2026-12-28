// The HUDs and mods the launcher installs like packs (src-tauri/src/content/
// mods/): their pictures, who made them and what a player should know. Names,
// sizes and versions come from Rust with the pack list.
import { type Art, artIn } from "./pack-art";
import type { Team } from "./pack-look";

export interface ModInfo {
	art: Art;
	by: string;
	/** The short word on its card, before the size. */
	kind: string;
	/** Where its author publishes it, and what it is. */
	links: [label: string, url: string][];
	/** Good to know before or after installing. */
	note: string;
	team: Team;
}

const ONE_STATION =
	"TF2 uses one upgrade station at a time. Installing another one turns this one off.";

const MVM_UPGRADES: ModInfo = {
	art: artIn("/extras/mvm-hud", 3),
	by: "kamuixmod, released 4 Feb 2023",
	kind: "Upgrade station",
	links: [["GameBanana", "https://gamebanana.com/mods/425789"]],
	note: ONE_STATION,
	team: "blu",
};

export const MODS: Record<string, ModInfo> = {
	"main-menu": {
		art: artIn("/extras/main-menu", 4, "/packs/menu.webp"),
		by: "AstralFaif, ported by myst, released 29 Aug 2021",
		kind: "Main menu",
		links: [],
		note: "A HUD with its own main menu hides these backgrounds.",
		team: "red",
	},
	"mvm-upgrades": MVM_UPGRADES,
	"mvm-upgrades-ma": MVM_UPGRADES,
	"mvm-upgrades-premium": {
		...MVM_UPGRADES,
		art: artIn("/extras/premium-hud", 3, "/packs/upgrades.webp"),
		by: "redmyclan, released 30 Mar 2018",
		links: [["GameBanana", "https://gamebanana.com/mods/26837"]],
	},
	mysthud: {
		art: artIn("/extras/mysthud", 2, "/packs/hud.webp"),
		by: "myst",
		kind: "HUD",
		links: [["Website", "https://mysthud.titan.tf"]],
		note: "TF2 uses one HUD at a time. Files you edit in its folder stay when it updates.",
		team: "brand",
	},
	"particle-reduction": {
		art: artIn("/extras/particles", 3, "/packs/particles.webp"),
		by: "hamn, released 13 Aug 2022",
		kind: "Performance",
		links: [["GameBanana", "https://gamebanana.com/mods/395747"]],
		note: "It changes how some weapons look on your PC only.",
		team: "red",
	},
	"payload-bar": {
		art: artIn("/packs/maps-payload", 0, "/packs/hud.webp"),
		by: "Titan",
		kind: "HUD tweak",
		links: [],
		note: "The meter moves to the right edge of the screen, and still shows the bomb in bomb missions. It only works with TF2's default HUD, and turns itself off when you use another one.",
		team: "brand",
	},
	"qr-spray": {
		art: { ...artIn("/extras/spray", 0, "/packs/spray.webp"), fit: true },
		by: "Titan",
		kind: "Spray",
		links: [],
		note: "In TF2, open Options, Multiplayer and pick titan-qr as your spray.",
		team: "brand",
	},
};

export const isMod = (key: string) => Object.hasOwn(MODS, key);

/** One that changes the whole screen: the HUDs page lists it. */
export const isHud = (key: string) => MODS[key]?.kind === "HUD";

/** TF2 uses one of these at a time: HUDs and upgrade stations. */
export const isOneAtATime = (key: string) =>
	isHud(key) || MODS[key]?.kind === "Upgrade station";

/** What to call a `tf/custom` entry: a mod's name, else the entry's own. */
export function entryName(
	entry: string,
	packs: readonly { key: string; name: string }[]
): string {
	return packs.find((p) => `titan-${p.key}` === entry)?.name ?? entry;
}
