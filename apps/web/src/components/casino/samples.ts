// Layout-only sample data for the casino's Skullet skeletons
// (components/site/skullet.tsx). Never shown: it only sets the size of the
// bars drawn while the real data loads. Avatars and images are empty, so a
// sample loads no pictures.

import type { CasinoItem, CasinoUser } from "./types";

/** The `n`th entry of a list, round and round. */
export const pick = <T>(list: readonly [T, ...T[]], n: number): T =>
	list[n % list.length] ?? list[0];

const NAMES = [
	"Heavy Weapons Guy",
	"Mann Co. Courier",
	"Sniper Main",
	"Pyro Enjoyer",
	"Engie on Badwater",
	"Uber Medic",
	"Spy Check",
	"Demoknight",
] as const;

type ItemLook = Pick<CasinoItem, "name" | "price" | "quality" | "type">;

const ITEMS: readonly [ItemLook, ...ItemLook[]] = [
	{ name: "Team Captain", price: 4250, quality: "Unique", type: "Hat" },
	{
		name: "Rocket Launcher",
		price: 1840,
		quality: "Strange",
		type: "Weapon",
	},
	{ name: "Bill's Hat", price: 3100, quality: "Vintage", type: "Hat" },
	{
		name: "Mann Co. Supply Crate Key",
		price: 249,
		quality: "Unique",
		type: "Tool",
	},
	{
		name: "Towering Pillar of Hats",
		price: 980,
		quality: "Genuine",
		type: "Hat",
	},
	{ name: "Minigun", price: 9900, quality: "Strange", type: "Weapon" },
];

/** Made-up SteamIDs, as long as real ones. */
export const sampleSteamId = (n: number) =>
	`7656119800000${String(n).padStart(4, "0")}`;

export const sampleUser = (n: number): CasinoUser => ({
	avatar: "",
	id: `sample-user-${n}`,
	name: pick(NAMES, n),
	nameColor: "",
	steamId: sampleSteamId(n),
});

export const sampleItem = (n: number): CasinoItem => ({
	...pick(ITEMS, n),
	description: "",
	id: `sample-item-${n}`,
	image: "",
});

export const sampleItems = (count: number): CasinoItem[] =>
	Array.from({ length: count }, (_, n) => sampleItem(n));

/** A fixed moment, so samples render the same on the server and the client. */
export const SAMPLE_DATE = "2026-01-01T12:00:00.000Z";

/** Hex of `length` characters, sized like the real seeds and hashes. */
export const sampleHex = (length: number) =>
	"0123456789abcdef".repeat(8).slice(0, length);
