// Small Profile sub-documents kept out of core.ts (that file is on the
// file-length list and may only shrink).
import { PRESET_ID_MAX } from "@hype/contracts/loadout-presets";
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
 * One time staff ended the player's Titan+ early (#6163), for the loyalty
 * crest. Absent until the first one. Only
 * `apps/server/src/services/commerce` (subscriber-end, plus-ends) writes it.
 */
export const plusEndSchema = new Schema(
	{
		at: { required: true, type: Date },
		/** Time used under the lifetime membership that ended, in ms. */
		lifetimeMs: { required: true, type: Number },
		/** Counted time taken away unused, in ms; a later refund lowers it. */
		takenMs: { required: true, type: Number },
	},
	{ _id: false }
);

/**
 * The loadout preset a player tied to one game server (#169), kept under the
 * server's id in `serverPresets`; `at` is the last write (last write wins).
 * Only `apps/server/src/services/inventory/loadout-servers.ts` writes it.
 */
export const serverPresetSchema = new Schema(
	{
		at: { required: true, type: Date },
		preset: { max: PRESET_ID_MAX, min: 0, required: true, type: Number },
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
		feedAdvent: { default: undefined, type: Boolean },
		feedAnniversaries: { default: undefined, type: Boolean },
		feedBattlepass: { default: undefined, type: Boolean },
		feedBirthday: { default: undefined, type: Boolean },
		feedBounties: { default: undefined, type: Boolean },
		feedCards: { default: undefined, type: Boolean },
		feedClimb: { default: undefined, type: Boolean },
		feedCoinflips: { default: undefined, type: Boolean },
		feedCollection: { default: undefined, type: Boolean },
		feedCommunity: { default: undefined, type: Boolean },
		feedContracts: { default: undefined, type: Boolean },
		feedCrafting: { default: undefined, type: Boolean },
		feedDrops: { default: undefined, type: Boolean },
		feedFlair: { default: undefined, type: Boolean },
		feedGuildFounded: { default: undefined, type: Boolean },
		feedGuildJoins: { default: undefined, type: Boolean },
		feedGuildOwner: { default: undefined, type: Boolean },
		feedJackpots: { default: undefined, type: Boolean },
		feedLevels: { default: undefined, type: Boolean },
		feedLoadouts: { default: undefined, type: Boolean },
		feedMedals: { default: undefined, type: Boolean },
		feedMissions: { default: undefined, type: Boolean },
		feedPacks: { default: undefined, type: Boolean },
		feedPlaytime: { default: undefined, type: Boolean },
		feedPurchases: { default: undefined, type: Boolean },
		feedRebirths: { default: undefined, type: Boolean },
		feedReputation: { default: undefined, type: Boolean },
		feedSanta: { default: undefined, type: Boolean },
		feedScreenshots: { default: undefined, type: Boolean },
		feedSeasons: { default: undefined, type: Boolean },
		feedThreads: { default: undefined, type: Boolean },
		feedTitles: { default: undefined, type: Boolean },
		feedTrades: { default: undefined, type: Boolean },
		feedUnusuals: { default: undefined, type: Boolean },
		feedWeapons: { default: undefined, type: Boolean },
		feedWeddings: { default: undefined, type: Boolean },
		feedWorkshop: { default: undefined, type: Boolean },
		friendsList: { default: undefined, type: String }, // (new) who sees the friends, followers and following lists; unset is everyone (#149)
		fullWidth: { default: false, type: Boolean }, // (new) "Full width" look; replaced boxed (9 Dec 2026)
		hideAdminLevel: { default: false, type: Boolean }, // (new) hide the admin rank and level from other players (#1242)
		hideContributorLevel: { default: false, type: Boolean }, // (new) hide the contributor level from other players (#1242)
		hideRoleIcons: { default: false, type: Boolean }, // (new) no role icons before the name in game chat (#1342)
		intensity: { default: 600, type: Number }, // intensity (100–800, default 600)
		inverseNavbar: { default: false, type: Boolean }, // inverse_navbar
		language: { default: undefined, type: String }, // (new) language of the site; unset follows the browser (#223)
		navbar: { default: "grey", type: String }, // navbar (colour name)
		navDock: { default: undefined, type: Boolean }, // (new) "Menu beside the page" look; unset is not chosen yet (#668)
		openGifts: { default: false, type: Boolean }, // new: gift-only trade offers need no trade URL
		othersFlair: { default: undefined, type: Boolean }, // (new) draw other players' flair; unset is on (#668)
		privateContracts: { default: undefined, type: Boolean }, // (new) only the player and moderators see the Contracts tab; unset is off (#3638)
		privateInventory: { default: false, type: Boolean }, // private_inventory
		privateMessages: { default: undefined, type: String }, // (new) who may send private messages; unset is everyone (#249)
		privateMessagesInGame: { default: undefined, type: Boolean }, // (new) private messages show in the game chat; unset is on (#1967)
		privateProfile: { default: false, type: Boolean }, // private
		/** (new) Section ids of the profile's left column in the player's order (#1613, @hype/contracts/profile-sections); absent is the default order. */
		profileSections: { default: undefined, type: [String] },
		quietLook: { default: undefined, type: Boolean }, // (new) "Quiet look"; unset is not chosen yet (#668)
		readTicks: { default: undefined, type: Boolean }, // (new) read ticks in private messages; unset is on (#249)
		setupCompleted: { default: false, type: Boolean }, // returning (setup.php sets 1)
		siteMusic: { default: undefined, type: Boolean }, // (new) Holiday music on the site; unset is on (#668)
		siteSnow: { default: undefined, type: Boolean }, // (new) snow over the site; unset is on (#668)
		siteSounds: { default: undefined, type: Boolean }, // (new) sounds on the site; unset is on (#668)
		skipChestRoll: { default: undefined, type: Boolean }, // (new) open chests without the reel; unset is off (#668)
		steamGroupInvites: { default: undefined, type: Boolean }, // (new) the Steam bot may invite a new player to the group; unset is on (#164)
		theme: { default: "grey", type: String }, // theme (colour name)
		timezone: { default: "", type: String }, // timezone: the zone in use; on Auto the last one a browser reported
		timezoneFixed: { default: false, type: Boolean }, // (new) the zone was picked by hand; off is Auto (#1476)
		tradeOffersSteam: { default: undefined, type: String }, // (new) who sees the Steam trade link; unset is unlisted (#1738)
		tradeOffersTitan: { default: undefined, type: String }, // (new) who may send Titan trade offers; unset is unlisted (#1738)
		undercover: { default: false, type: Boolean }, // (new) staff: hide staff tags, admin rank and chat icons from other players (#1242)
		walletLeather: { default: 0, type: Number }, // (new) wallet leather, 0 Onyx 1 Saddle 2 Oxblood 3 Sage (#968)
		wishlist: { default: undefined, type: String }, // (new) who sees the wishlist; unset is nobody else (#4987)
		wishlistAsk: { default: undefined, type: Boolean }, // (new) a list of old hearts: ask once who may see it (#4987)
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
		/** What the figure does in the picture, "" for his usual pose
		 * (wornPose); absent on one drawn before #1969 ("loadout" only). */
		act: { type: String },
		at: { type: Date },
		/** Storage keys of the look drawn on each backdrop so far ("loadout" only). */
		drawn: { default: undefined, type: [String] },
		kind: { enum: ["steam", "class", "loadout"], required: true, type: String },
		/** The film of an act that moves: the upload of its sheet ("loadout"
		 * only). */
		motion: {
			default: undefined,
			type: new Schema(
				{
					frames: { required: true, type: Number },
					ms: { required: true, type: Number },
					upload: { required: true, type: String },
				},
				{ _id: false }
			),
		},
		/** The class portrait's paint id ("class" only). */
		paint: { type: String },
		/** The team wall behind the look without a backdrop item ("loadout" only). */
		team: { enum: ["red", "blu"], type: String },
		tfClass: { type: String },
		/** The see-through picture upload of the look ("loadout" only). */
		upload: { type: String },
	},
	{ _id: false }
);
