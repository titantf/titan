// The player settings the game servers use (`Profile.gameSettings`), kept out of
// core.ts (that file is on the file-length list and may only shrink). The list
// of settings with limits and labels is `@hype/contracts/player-settings`; a key
// missing here is dropped by Mongoose without an error.
import { Schema } from "mongoose";

export const gameSettingsSchema = new Schema(
	{
		autoConvert: { default: false, type: Boolean }, // autoconvert
		botChat: { default: true, type: Boolean }, // botchat
		challengeNotifications: { default: true, type: Boolean }, // challengenotifications
		bunnyHop: { default: true, type: Boolean }, // (new) bunny hopping on servers that have it (!bhop)
		// No default for the choices of #1494 and #416, so only a choice is stored.
		buildingHats: { type: Boolean }, // (new) hats on the player's buildings, on unless turned off
		chatBubbles: { default: true, type: Boolean }, // (new) other players' chat bubbles shown
		chatPrefix: { default: "", type: String }, // chatprefix (legacy code referenced a non-existent column; kept for the game plugin)
		connectNotifications: { default: true, type: Boolean }, // connectnotifications
		dropGems: { default: 1, type: Number }, // dropgems
		dropLucky: { default: 1, type: Number }, // droplucky
		dropXp: { default: 1, type: Number }, // dropxp
		footprints: { max: 18, min: 0, type: Number }, // (new) footprints, 0 off, 18 random
		fov: { default: 0, max: 130, min: 0, type: Number }, // (new) field of view on every server, 0 = the game's own
		globalChat: { default: true, type: Boolean }, // globalchat
		gravestones: { default: true, type: Boolean }, // (new) players' gravestones shown (#255)
		helpMenu: { default: true, type: Boolean }, // helpmenu
		hideChat: { default: false, type: Boolean }, // hidechat
		hideEffects: { default: false, type: Boolean }, // hideeffects
		hideSprays: { default: false, type: Boolean }, // (new) other players' sprays and spray items hidden
		installed: { default: false, type: Boolean }, // installed (game sounds/content installed)
		itemNotifications: { default: true, type: Boolean }, // itemnotifications
		jobProgress: { default: true, type: Boolean }, // jobprogress
		jobStats: { default: true, type: Boolean }, // jobstats
		killstreakAmount: { max: 100, min: 0, type: Number }, // (new) killstreak on spawn, 0 off
		killstreakEffect: { max: 7, min: 0, type: Number }, // (new) killstreaker, 0 off
		killstreakSheen: { max: 7, min: 0, type: Number }, // (new) killstreak sheen, 0 off
		levelHud: { default: 1, type: Number }, // levelhud
		levelHudAnimation: { default: 1, type: Number }, // levelhudanimation
		levelHudPercent: { default: false, type: Boolean }, // levelhudpercent
		levelHudTitle: { default: true, type: Boolean }, // (new) rank title shown in the level HUD
		levelTiers: { default: 1, type: Number }, // leveltiers
		levelUpNotifications: { default: 1, type: Number }, // levelupnotifications
		levelUpSounds: { default: true, type: Boolean }, // (new) level-up sounds and voice lines heard
		loadoutPreset: { default: 0, type: Number }, // loadout_preset
		logo: { default: true, type: Boolean }, // logo
		lootSounds: { default: true, type: Boolean }, // (new) loot sounds heard
		missionProgress: { default: true, type: Boolean }, // missionprogress
		missionStats: { default: true, type: Boolean }, // missionstats
		missions: { default: true, type: Boolean }, // missions
		mute: { default: false, type: Boolean }, // mute
		mvmAutoUpgrade: { type: Boolean }, // (new) MvM auto-upgrade, on unless turned off; no default here, so only a choice is stored (#1327)
		mvmUpgradeOrder: { type: String }, // (new) what MvM auto-upgrade buys first, per class; its form: contracts/src/mvm-upgrade-order.ts (#1327)
		panelInterval: { default: 8, type: Number }, // (new) seconds per page of the rotating side panel (#1413)
		panelMode: { default: 0, type: Number }, // (new) side panel: 0 rotates its pages, 1 shows all at once (#1413)
		// The pet picked with !pets (#419): no row in the list, no default, so only a choice is stored.
		petDye: { max: 12, min: 0, type: Number }, // (new) dye, 0 none
		petName: { maxlength: 32, type: String }, // (new) name of the pet
		petSkin: { max: 49, min: 0, type: Number }, // (new) breed, 0 the pet's own
		petType: { max: 256, min: 0, type: Number }, // (new) number of the pet in configs/pets.cfg, 0 no pet
		pyroVision: { default: false, type: Boolean }, // pyrovision
		questNotifications: { default: true, type: Boolean }, // questnotifications
		radioVolume: { default: 100, max: 100, min: 10, type: Number }, // (new) `!radio` music volume in percent
		reanimators: { default: 1, type: Number }, // reanimators
		reloadConsumable: { default: false, type: Boolean }, // reloadconsumable
		respawnEffectUntilDeath: { default: false, type: Boolean }, // (new) respawn effect kept until death, not 7 s
		roundNotifications: { default: true, type: Boolean }, // roundnotifications
		saySounds: { type: Boolean }, // (new) say sounds heard, on unless turned off
		saySoundsChat: { type: Boolean }, // (new) say sound messages in chat, on unless turned off
		shortChatPrefix: { default: false, type: Boolean }, // shortchatprefix
		sidePanel: { type: Number }, // (new) side panel: 0 manual, 1 auto; no default here, so only a choice is stored (#1419)
		skinWeapons: { type: Boolean }, // (new) Golden and Ice skins cover weapons, on unless turned off (#1549)
		snow: { default: true, type: Boolean }, // snow
		spectators: { default: 1, type: Number }, // spectators
		sprayRulesSeen: { type: Boolean }, // (new) accepted the spray rules in game; no row in the list
		supplyFaucets: { default: true, type: Boolean }, // supplyfaucets
		syncNotifications: { default: true, type: Boolean }, // syncnotifications
		tankNotifications: { default: true, type: Boolean }, // tanknotifications
		targetHud: { default: true, type: Boolean }, // targethud
		targetHudColor: { default: "", type: String }, // targethudcolor
		targetHudSpawn: { default: true, type: Boolean }, // targethudspawn
		thirdPerson: { default: false, type: Boolean }, // thirdperson
		tips: { default: true, type: Boolean }, // tips
		tradeAds: { type: Boolean }, // (new) Titan+ trade ads in chat, on unless turned off
		unreadNotifications: { default: true, type: Boolean }, // unreadnotifications
		voiceChat: { default: true, type: Boolean }, // (new) teammates' voice commands in chat
		volume: { default: 100, max: 100, min: 0, type: Number }, // volume (legacy DECIMAL 0.0–1.0 → integer percent 0–100)
		waveNotifications: { default: true, type: Boolean }, // wavenotifications
	},
	{ _id: false }
);
