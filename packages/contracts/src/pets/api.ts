// Requests and answers of /api/pets/* (#1608): hatching, feeding, naming and
// titling a pet, a player's own pets and the public view of one. The server documents
// its routes with the schemas in ./api-schemas, which are checked against
// these types. Hidden genes are never sent: no field here holds one.
//
// Pure types and data, no zod: web and native import this file.
import type { InventoryOwner, ItemDef } from "../inventory";
import type { UnusualEffectView } from "../unusual-effects";
import type { PetBattleStats } from "./battle-bases";
import type { PetFoodKey, PetHunger } from "./care";
import type { PetEarnedTitleKey } from "./earned-titles";
import type { PetGender } from "./gender";
import type { PetMood, PetPerk, PetRarity } from "./genes";

/** Most pets one page of `GET /api/pets` lists. */
export const PETS_PER_PAGE = 100;

/** Most pet titles `GET /api/pets` lists; those on a pet come first. */
export const PET_TITLES_LISTED = 200;

/** The title over a pet (#1949): a pet title item, or one the pet earned. */
export interface PetTitleView {
	/** "RRGGBB". */
	colour: string;
	/** Which earned title it is (./earned-titles); null for an item. */
	earned: PetEarnedTitleKey | null;
	/** Inventory id of the pet title; null for an earned one. */
	id: string | null;
	/** The words over the pet. */
	text: string;
	/** The effect of an Unusual pet title; null for most. */
	unusual: UnusualEffectView | null;
}

/** A perk in tenths of a percent: 45 is 4.5 %. */
export interface PetPerkView {
	key: PetPerk;
	tenths: number;
}

/** What everyone may see of a pet. */
export interface PetView {
	/** ISO time it hatched. */
	born: string;
	/** Tint "RRGGBB"; "" for none. */
	colour: string;
	/** Particle system on it; "" for none, and for an Unusual pet. */
	effect: string;
	/** The food its species likes best. */
	favouriteFood: PetFoodKey;
	gender: PetGender;
	/** 1 for a pet nobody bred. */
	generation: number;
	/** ISO time it is no longer a baby (./age); null for one that never was. */
	grownAt: string | null;
	/** The copy (inventory id). */
	id: string;
	item: ItemDef;
	/** 1 to 10. */
	level: number;
	/** Litters it had (./rest). */
	litters: number;
	mood: PetMood;
	/** The name its owner gave it; "" for none. */
	name: string;
	/** XP the next level starts at; null at the top. */
	nextLevelXp: number | null;
	/** Item serials of its parents; empty for a pet nobody bred. */
	parents: number[];
	/** Its perks when it is fed. */
	perks: PetPerkView[];
	rarity: PetRarity;
	/** ISO time it can breed again; null for one that need not rest. */
	restsUntil: string | null;
	/** The copy's serial number; null when it has none. */
	serial: number | null;
	/** A Shiny copy (#313). */
	shiny?: boolean;
	/** Percent of the species' normal size. */
	size: number;
	/** Skin number of the model. */
	skin: number;
	/** Its number in pets.cfg. */
	species: number;
	speciesName: string;
	/** What it fights other pets with (./battle-stats). */
	stats: PetBattleStats;
	/** The title over its head; null for none. */
	title: PetTitleView | null;
	/** Its TF2 Unusual effect (#1949); null for most pets. */
	unusual: UnusualEffectView | null;
	/** One point is one minute it was worn in play. */
	xp: number;
}

/** A pet as its owner sees it. */
export interface OwnPet extends PetView {
	/** The titles it has earned, worn or not. */
	earnedTitles: PetEarnedTitleKey[];
	/** Worn in the active loadout preset. */
	equipped: boolean;
	/** The heart on the item, not a food. */
	favourite: boolean;
	/** How full it is, 0 to 100. */
	food: number;
	hunger: PetHunger;
	/** Worn in any loadout, also by one class or in one that is not active. */
	inLoadout: boolean;
	/** Its perks now, with hunger applied; empty when it is starving. */
	perksNow: PetPerkView[];
}

/** One kind of food a player has. */
export interface PetFoodStock {
	count: number;
	/** How much it fills, before the bonus of a favourite. */
	fill: number;
	item: ItemDef;
	key: PetFoodKey;
	name: string;
}

/** One kind of egg a player has. */
export interface PetEggStock {
	count: number;
	/** The copy to hatch next: `eggId` of `POST /api/pets/hatch`. */
	id: string;
	item: ItemDef;
}

/** One pet title a player has (#1949). */
export interface PetTitleStock {
	/** "RRGGBB". */
	colour: string;
	/** The copy: `id` of `PUT /api/pets/:id/title`. */
	id: string;
	item: ItemDef;
	/** The pet it is on; null when it is on none. */
	onPet: string | null;
	text: string;
	unusual: UnusualEffectView | null;
}

/**
 * What the game shows of the worn pet in place of its own look (#366). Its size
 * and its effect stay.
 */
export type WornPetLook = Pick<
	PetView,
	"colour" | "skin" | "species" | "speciesName"
>;

/** `GET /api/pets?page=1`. Wrapped presents are left out everywhere. */
export interface PetsResponse {
	eggs: PetEggStock[];
	foods: PetFoodStock[];
	/** The player skin the worn pet is shown as in game; null for its own look. */
	look: WornPetLook | null;
	page: number;
	pages: number;
	/** The highest level first; the worn pet is among them. */
	pets: OwnPet[];
	/** The player's pet titles, the same on every page. */
	titles: PetTitleStock[];
	total: number;
	/** The pet worn in the active preset, on every page. */
	worn: OwnPet | null;
}

/** Body of `POST /api/pets/hatch`. */
export interface HatchPetRequest {
	/** Inventory id of the egg. */
	eggId: string;
}

export interface HatchPetResponse {
	/** The egg that was used up. */
	eggId: string;
	/** The picture of its item. */
	eggImage: string;
	pet: OwnPet;
}

/** Body of `POST /api/pets/:id/feed`. */
export interface FeedPetRequest {
	food: PetFoodKey;
}

export interface FeedPetResponse {
	/** The food was the favourite of its species. */
	favourite: boolean;
	/** How many of this food are left. */
	left: number;
	/** The pet after the meal. */
	pet: OwnPet;
}

/** Body of `PUT /api/pets/:id/name`; "" takes the name off. */
export interface RenamePetRequest {
	name: string;
}

export interface RenamePetResponse {
	pet: OwnPet;
}

/** Body of `PUT /api/pets/:id/title`: one of the two, or neither to take it off. */
export interface SetPetTitleRequest {
	/** A title this pet has earned. */
	earned: PetEarnedTitleKey | null;
	/** Inventory id of a pet title; it leaves the pet it was on. */
	id: string | null;
}

export interface SetPetTitleResponse {
	pet: OwnPet;
}

/** One player skin a pet can be shown as (#366). */
export interface PetLookOption {
	/** Its number in pets.cfg. */
	id: number;
	name: string;
	/** The player may pick it now: it is free, or they have Titan+. */
	owned: boolean;
	/** A path on the website, like the `image` of an item. */
	picture: string;
	/** Part of Titan+. */
	plus: boolean;
}

/** `GET /api/pets/look`: the look of the player's pet, whichever one they wear. */
export interface PetLooksResponse {
	/** The `id` they picked; null for the pet's own look. */
	look: number | null;
	/** Every look, the free ones first. */
	options: PetLookOption[];
}

/** Body of `PUT /api/pets/look`; null for the pet's own look. */
export interface SetPetLookRequest {
	look: number | null;
}

export interface SetPetLookResponse {
	look: number | null;
}

/** `POST /api/pets/:id/release` (#3610): the id of the pet that is gone. */
export interface ReleasePetResponse {
	released: string;
}

/** `GET /api/pets/:id`: one pet, for everyone. */
export interface PublicPetResponse {
	owner: { avatar: string; name: string; steamId: string };
	pet: PetView;
}

/**
 * `GET /api/pets/odds?egg=PetEgg_rare`: what an egg can give, by the `function`
 * of its item (./eggs); without one the egg the shop sells. Every chance is in
 * percent.
 */
export interface PetOddsResponse {
	/** Pets with a tint; each tint is as likely as the others. */
	colourPct: number;
	/** The perks a pet can have; each is as likely as the others. */
	perks: PetPerk[];
	/** Rarest last. */
	rarities: {
		chancePct: number;
		/** Pets of this rarity with an effect. */
		effectPct: number;
		rarity: PetRarity;
		/** Pets of this rarity with a second perk. */
		secondPerkPct: number;
	}[];
	/** Pets with another skin than the normal one, of species that have more. */
	skinPct: number;
	/** What this egg can hold; each species is as likely as the others. */
	species: { chancePct: number; id: number; name: string }[];
	/** Unusual pets (#1949), of every rarity; each effect is as likely as the others. */
	unusual: { chancePct: number; effects: number };
}

/**
 * `GET /api/pets/book/:user` (#2592): every kind of pet there is, and which of
 * them the player has had. A pet that was sold or traded away still counts.
 */
export interface PetBookResponse {
	/** Every tint a pet can have, as "RRGGBB". */
	colours: { colour: string; found: boolean }[];
	owner: InventoryOwner;
	/** Rarest last. */
	rarities: { found: boolean; rarity: PetRarity }[];
	/** Every species; `now` is how many of it the player has. */
	species: { found: boolean; id: number; name: string; now: number }[];
	/** The Unusual effects they have had, of `total` a pet can hatch with. */
	unusual: { found: UnusualEffectView[]; total: number };
}
