// The per-copy data of a custom weapon, kept from Mann vs. Machine (#1348) or
// rolled by the site with random stats (#1838), used by the
// inventory row, the bank row (./items) and a parcel (./parcel-parts).
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { Schema } from "mongoose";

/**
 * Where a kept weapon came from (`KEPT_WEAPON_SOURCES`, @hype/game-contract
 * items-weapons), or `titan`: one of Titan's own weapons (#1650, apps/server
 * services/inventory/titan-weapons), which no game server sends. `find` and
 * `chest` are weapons the site rolled (#1838, services/inventory/random-weapons).
 */
const KEPT_WEAPON_SOURCES = [
	"robot",
	"giant",
	"legend",
	"find",
	"chest",
	"titan",
] as const;

const keptWeaponAttrSchema = new Schema(
	{
		/** TF2 attribute definition index. */
		id: { max: 65_535, min: 1, required: true, type: Number },
		value: { required: true, type: Number },
	},
	{ _id: false }
);

/** What dropped with it (`KEPT_WEAPON_TIERS`, @hype/game-contract items-weapons). */
const KEPT_WEAPON_TIERS = ["base", "mythic", "exotic"] as const;

/**
 * The robot that dropped a kept weapon (#1656, #1657): what a Mythic or Exotic
 * weapon gives the player who holds it. Saved for every tier.
 */
const keptWeaponRobotSchema = new Schema(
	{
		/** The robot's own player attributes, not the weapon's. */
		attrs: { default: [], type: [keptWeaponAttrSchema] },
		/** Its full health. */
		health: { min: 1, required: true, type: Number },
		/** Its player model ("models/bots/heavy_boss/bot_heavy_boss.mdl"). */
		model: { required: true, type: String },
		/** Its name ("Giant Soldier"); only when the site drew it for a weapon with random stats (#2929). */
		name: { type: String },
		/** Its size: 1 is a normal player. */
		scale: { min: 0.1, required: true, type: Number },
	},
	{ _id: false }
);

/** Where a kept weapon dropped (#1652); file names, shown with their readable ones. */
const keptWeaponFromSchema = new Schema(
	{
		/** The robot or Legend that carried it. */
		carrier: { type: String },
		/** Map file name ("mvm_coaltown"). */
		map: { required: true, type: String },
		/** Mission file name without folder and `.pop`. */
		mission: { type: String },
		/** The server it was picked up on, added by the site. */
		serverId: { type: Schema.Types.ObjectId },
		/** That server's name on that day. */
		serverName: { type: String },
		/** Wave it dropped in, from 1. */
		wave: { min: 1, type: Number },
	},
	{ _id: false }
);

/** One stat the site rolled (#1838), with the range it was rolled in that day. */
const keptWeaponRollSchema = new Schema(
	{
		best: { required: true, type: Number },
		good: { required: true, type: Boolean },
		/** TF2 attribute definition index; the value is in `attrs`. */
		id: { max: 65_535, min: 1, required: true, type: Number },
		/** Where the value is between `worst` (0) and `best` (1). */
		quality: { max: 1, min: 0, required: true, type: Number },
		/** The rare special effect of an Exotic. */
		special: { type: Boolean },
		worst: { required: true, type: Number },
	},
	{ _id: false }
);

/**
 * A weapon kept from an MvM robot, giant robot or Legend (#1348), exactly as
 * it dropped: the shape of `KeptWeapon` (@hype/game-contract items-weapons).
 * Per-copy data, carried like the serial (ITEM_COPY_FIELDS, BANK_COPY_FIELDS,
 * parcels), so two copies of one kept weapon name keep their own stats. The
 * game server builds the weapon from it. Absent on every other copy.
 */
export const keptWeaponSchema = new Schema(
	{
		/** Every item attribute of the dropped weapon with its exact value. */
		attrs: { default: [], type: [keptWeaponAttrSchema] },
		/**
		 * When it broke (#1599), absent = not broken. A broken weapon stays in the
		 * inventory for good, with durability 0, and nothing can be done with it
		 * (services/inventory/broken.ts).
		 */
		brokenAt: { type: Date },
		/** TF2 class (TFClassType 1..9). */
		classType: { max: 9, min: 1, required: true, type: Number },
		/** TF2 item definition index. */
		defindex: { max: 65_535, min: 0, required: true, type: Number },
		/** Durability left (#1599), absent = full; wear lowers it (`items.weapon.wear`), a kit raises it (#1658). Never set on a Legend's or a Titan weapon. */
		durability: { min: 0, type: Number },
		/** Weapon entity class for `classType` ("tf_weapon_minigun"). */
		entityClass: { required: true, type: String },
		/** Where it dropped; absent on weapons kept before #1652. */
		from: { default: undefined, type: keptWeaponFromSchema },
		/**
		 * Until when a game server says this weapon is out of its owner's hands
		 * (#7016): dropped, or borrowed by a teammate (`items.weapon.lend`). Until
		 * then it cannot leave its owner (services/inventory/lent.ts). Absent or
		 * past = it is not.
		 */
		lentUntil: { type: Date },
		/** Durability when fresh; absent = its source's (@hype/contracts/weapon-wear). */
		maxDurability: { min: 1, type: Number },
		/** Rarity decided when it dropped (#1656); absent = kept before that and not worked out yet. */
		rarity: { enum: ITEM_QUALITIES, type: String },
		/**
		 * How often a kit changed `durability` (#1658), absent = 0. The game sends
		 * the number it knows with every wear report; a report with another number
		 * is from before the kit and changes nothing.
		 */
		repairs: { min: 0, type: Number },
		/** The robot that dropped it, or the one a Mythic or Exotic with random stats comes with (#2929); absent on weapons kept before #1656. */
		robot: { default: undefined, type: keptWeaponRobotSchema },
		/** The stats the site rolled (#1838), for the website; absent on a weapon that dropped in a mission. */
		rolls: { default: undefined, type: [keptWeaponRollSchema] },
		/** Size it is drawn at (a giant's weapon is bigger); absent = 1. */
		scale: { max: 3, min: 1, type: Number },
		/** Weapon slot it replaces: 0 primary, 1 secondary, 2 melee. */
		slot: { max: 2, min: 0, required: true, type: Number },
		source: { enum: KEPT_WEAPON_SOURCES, required: true, type: String },
		/** Rolled once when it dropped (#1656); absent = base. */
		tier: { enum: KEPT_WEAPON_TIERS, type: String },
		/** Plain-text name ("Giant Heavy's Minigun"), the definition's name; of a weapon with random stats its own name. */
		title: { required: true, type: String },
	},
	{ _id: false }
);
