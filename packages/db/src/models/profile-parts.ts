// Small Profile sub-documents kept out of core.ts (that file is on the
// file-length list and may only shrink).
import { Schema } from "mongoose";

/** Weekly playtime reward flags, reset by the `reset-weekly-rewards` job. */
export const weeklySchema = new Schema(
	{
		h5: { default: 0, type: Number }, // weekly_5h
		h15: { default: 0, type: Number }, // weekly_15h
		h30: { default: 0, type: Number }, // weekly_30h
	},
	{ _id: false }
);

/**
 * Player birthday (new, opt in from Settings): day and month only, never the
 * year, so no age is stored. Absent until the player saves one. Removing it
 * sets `month` and `day` to null but keeps `lockedUntil`, so remove and re-add
 * cannot skip the change limit. Only `apps/server/src/services/core/birthday.ts`
 * writes it.
 */
export const birthdaySchema = new Schema(
	{
		day: { max: 31, min: 1, type: Number },
		/** No new value can be saved before this (after the edit grace below). */
		lockedUntil: { type: Date },
		month: { max: 12, min: 1, type: Number },
		/** When the current value was first saved; edits are free for a short grace after it. */
		setAt: { type: Date },
	},
	{ _id: false }
);

/**
 * Rebirth (#675), absent until the first one. The level people see is the
 * level of `score - spentXp`; `score` itself never drops. Only
 * `apps/server/src/services/rebirth/rebirth.ts` writes it.
 */
export const rebirthSchema = new Schema(
	{
		at: { required: true, type: Date }, // the last one
		count: { min: 1, required: true, type: Number },
		spentXp: { min: 0, required: true, type: Number },
	},
	{ _id: false }
);

/**
 * Launcher choices that follow the account (`@hype/contracts/player-settings`).
 * No defaults: an absent field means the player never chose, so a launcher can
 * bring in the choice it kept on the PC before.
 */
export const launcherSettingsSchema = new Schema(
	{
		autoUpdateContent: { type: Boolean },
		launchOptions: { maxlength: 512, type: String },
	},
	{ _id: false }
);

/** Site settings (legacy `user` columns; `openGifts` is new). */
export const siteSettingsSchema = new Schema(
	{
		dark: { default: 0, type: Number }, // dark (0 Default, 1 Dark, 2 Light, 3 Lights Out, 4 Classic Titan, 5 Navy)
		darkSidebar: { default: false, type: Boolean }, // dark_sidebar
		/** (new) Featured badge ids in header order (#1430, @hype/contracts/featured-badges); absent is the automatic row. */
		featuredBadges: { default: undefined, type: [String] },
		/** (new) Featured item ids in card order (#1430, @hype/contracts/featured-items); absent is the automatic set. */
		featuredItems: { default: undefined, type: [String] },
		/** (new) Featured stat keys in hero order (#963, @hype/contracts/featured-stats); absent is the default set. */
		featuredStats: { default: undefined, type: [String] },
		// (new) what the activity feed may post about the player (#755); absent is on
		feedAchievements: { default: undefined, type: Boolean },
		feedBattlepass: { default: undefined, type: Boolean },
		feedCoinflips: { default: undefined, type: Boolean },
		feedDrops: { default: undefined, type: Boolean },
		feedGuildFounded: { default: undefined, type: Boolean },
		feedGuildJoins: { default: undefined, type: Boolean },
		feedGuildOwner: { default: undefined, type: Boolean },
		feedJackpots: { default: undefined, type: Boolean },
		feedLevels: { default: undefined, type: Boolean },
		feedRebirths: { default: undefined, type: Boolean },
		feedTitles: { default: undefined, type: Boolean },
		fullWidth: { default: false, type: Boolean }, // (new) "Full width" look; replaced boxed (9 Dec 2026)
		hideAdminLevel: { default: false, type: Boolean }, // (new) hide the admin rank and level from other players (#1242)
		hideContributorLevel: { default: false, type: Boolean }, // (new) hide the contributor level from other players (#1242)
		hideRoleIcons: { default: false, type: Boolean }, // (new) no role icons before the name in game chat (#1342)
		intensity: { default: 600, type: Number }, // intensity (100–800, default 600)
		inverseNavbar: { default: false, type: Boolean }, // inverse_navbar
		navbar: { default: "grey", type: String }, // navbar (colour name)
		openGifts: { default: false, type: Boolean }, // new: gift-only trade offers need no trade URL
		privateInventory: { default: false, type: Boolean }, // private_inventory
		privateProfile: { default: false, type: Boolean }, // private
		setupCompleted: { default: false, type: Boolean }, // returning (setup.php sets 1)
		theme: { default: "grey", type: String }, // theme (colour name)
		timezone: { default: "", type: String }, // timezone: the zone in use; on Auto the last one a browser reported
		timezoneFixed: { default: false, type: Boolean }, // (new) the zone was picked by hand; off is Auto (#1476)
		undercover: { default: false, type: Boolean }, // (new) staff: hide staff tags, admin rank and chat icons from other players (#1242)
		walletLeather: { default: 0, type: Number }, // (new) wallet leather, 0 Onyx 1 Saddle 2 Oxblood 3 Sage (#968)
	},
	{ _id: false }
);

/** Game statistics written by the game servers. */
export const statsSchema = new Schema(
	{
		aprilFools2019Bans: { default: 0, type: Number }, // banned (April Fools 2019 counter — NOT a real ban)
		assists: { default: 0, type: Number }, // assists
		backstabs: { default: 0, type: Number }, // new (#472)
		battlepassKillingCamp: { default: 0, type: Number }, // battlepass_killingcamp
		battlepassTourOfDestruction: { default: 0, type: Number }, // battlepass_tourofdestruction
		buildingsBuilt: { default: 0, type: Number }, // new (#472)
		buildingsDestroyed: { default: 0, type: Number }, // new (#472)
		captures: { default: 0, type: Number }, // new (#472)
		coinSummerWar2017: { default: 0, type: Number }, // coin_summerwar2017
		creditsCollected: { default: 0, type: Number }, // new (#472)
		critKills: { default: 0, type: Number }, // new (#472)
		damage: { default: 0, type: Number }, // new (#472)
		damageTaken: { default: 0, type: Number }, // new (#472)
		deaths: { default: 0, type: Number }, // deaths
		giantsKilled: { default: 0, type: Number }, // new (#472)
		headshots: { default: 0, type: Number }, // new (#472)
		healing: { default: 0, type: Number }, // new (#472)
		kills: { default: 0, type: Number }, // kills
		questsCompleted: { default: 0, type: Number }, // quest_completed
		revives: { default: 0, type: Number }, // new (#472)
		robotAssists: { default: 0, type: Number }, // robotassists
		robotDeaths: { default: 0, type: Number }, // robotdeaths
		robotKills: { default: 0, type: Number }, // robotkills
		roundsWon: { default: 0, type: Number }, // rounds_won
		sentryKills: { default: 0, type: Number }, // new (#472)
		shDodgeballS2: { default: 0, type: Number }, // sh_dodgeball_s2
		speedDodgeball: { default: 0, type: Number }, // speed_db
		speedDodgeballS2: { default: 0, type: Number }, // speed_db_s2
		srDodgeball: { default: 0, type: Number }, // sr_dodgeball
		srDodgeballS2: { default: 0, type: Number }, // sr_dodgeball_s2
		summerChallenge: { default: 0, type: Number }, // summerchallenge
		uberchargesDeployed: { default: 0, type: Number }, // new (#472)
	},
	{ _id: false }
);

/**
 * The avatar the player chose in the Loadout (#434), absent until the first
 * choice (absent is "steam"). `avatar` on the profile holds the picture it
 * resolves to, so readers need not know about it; `steamAvatar` keeps the
 * Steam picture meanwhile. Only `apps/server/src/services/core/avatar-choice.ts`
 * writes it; the Steam sign-in and refresh leave `avatar` alone unless the
 * kind is "steam". Values: @hype/contracts/avatar-choice.
 */
export const avatarChoiceSchema = new Schema(
	{
		at: { type: Date },
		/** What stands behind the look ("loadout" only). */
		backdrop: { type: String },
		kind: { enum: ["steam", "class", "loadout"], required: true, type: String },
		/** The class portrait's paint id ("class" only). */
		paint: { type: String },
		tfClass: { type: String },
		/** The picture upload of the look ("loadout" only). */
		upload: { type: String },
	},
	{ _id: false }
);
