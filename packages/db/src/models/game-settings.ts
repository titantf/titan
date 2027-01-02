// The player settings the game servers use (`Profile.gameSettings`), kept out of
// core.ts (that file is on the file-length list and may only shrink). The list
// of settings with limits and labels is `@hype/contracts/player-settings`; a key
// missing here is dropped by Mongoose without an error.
import { Schema } from "mongoose";

export const gameSettingsSchema = new Schema(
	{
		afkAutoplay: { type: Boolean }, // (new) a bot plays for the AFK player on servers that have it, on unless turned off (#1417)
		afkServerOffer: { type: Boolean }, // (new) a busier server is offered to an AFK player, on unless turned off (#181)
		// No default for the choices of #1828 (amplifier, engineerPads, maHints, tradeChat, voicePitch, zombieSkin) and #668 (trailGun) either.
		amplifier: { type: Boolean }, // (new) an Engineer builds an Amplifier in place of a Dispenser, off unless turned on
		autoConvert: { default: false, type: Boolean }, // autoconvert
		autoHatchEggs: { type: Boolean }, // (new) new Pet Eggs hatch by themselves, off unless turned on (#2281)
		autoOpenChests: { type: Boolean }, // (new) new chests open by themselves, off unless turned on (#2281)
		autoSeed: { type: Boolean }, // (new) move to a server that needs players while AFK, off unless turned on (#1691)
		// Sizes and glow (#1376) have no default, so only a choice is stored.
		bodySize: { max: 4, min: 0, type: Number }, // (new) Titan+ body size, 0 normal
		botChat: { default: true, type: Boolean }, // botchat
		challengeNotifications: { default: true, type: Boolean }, // challengenotifications
		bunnyHop: { default: true, type: Boolean }, // (new) bunny hopping on servers that have it (!bhop)
		// No default for the choices of #1494 and #416, so only a choice is stored.
		buildingHats: { type: Boolean }, // (new) hats on the player's buildings, on unless turned off
		campaignNotifications: { type: Boolean }, // (new) other players' finished campaign contracts, told unless turned off (#5080)
		chatBubbles: { default: true, type: Boolean }, // (new) other players' chat bubbles shown
		chatPrefix: { default: "", type: String }, // chatprefix (legacy code referenced a non-existent column; kept for the game plugin)
		connectNotifications: { default: true, type: Boolean }, // connectnotifications
		contractSummary: { type: Boolean }, // (new) which contracts moved, told at round end; on unless turned off (#347)
		dropGems: { default: 1, type: Number }, // dropgems
		dropLucky: { default: 1, type: Number }, // droplucky
		dropXp: { default: 1, type: Number }, // dropxp
		engineerPads: { type: Boolean }, // (new) an Engineer builds pads in place of a teleporter, off unless turned on
		entranceThemes: { type: Boolean }, // (new) themes of players who join, on unless turned off (#303)
		footprints: { max: 18, min: 0, type: Number }, // (new) footprints, 0 off, 18 random
		fov: { default: 0, max: 130, min: 0, type: Number }, // (new) field of view on every server, 0 = the game's own
		globalChat: { default: true, type: Boolean }, // globalchat
		glow: { type: Boolean }, // (new) rainbow outline around the player, off unless turned on (#1376)
		gravestones: { default: true, type: Boolean }, // (new) players' gravestones shown (#255)
		handSize: { max: 4, min: 0, type: Number }, // (new) Titan+ hand size, 0 normal
		headSize: { max: 4, min: 0, type: Number }, // (new) Titan+ head size, 0 normal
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
		levelHudX: { max: 100, min: 0, type: Number }, // (new) level HUD left edge, percent of the screen width; 3 unless moved (#120)
		levelHudY: { max: 100, min: 0, type: Number }, // (new) level HUD top edge, percent of the screen height; 3 unless moved (#120)
		levelTiers: { default: 1, type: Number }, // leveltiers
		levelUpNotifications: { default: 1, type: Number }, // levelupnotifications
		levelUpSounds: { default: true, type: Boolean }, // (new) level-up sounds and voice lines heard
		loadoutPreset: { default: 0, type: Number }, // loadout_preset
		logo: { default: true, type: Boolean }, // logo: "titan.tf" on the screen after a spawn (#7081)
		lootSounds: { default: true, type: Boolean }, // (new) loot sounds heard
		lowPerformance: { type: Boolean }, // (new) heavy effects hidden on the game servers, off unless turned on (#1646)
		maHints: { type: Boolean }, // (new) automatic hints on Machine Attacks maps, on unless turned off
		mentionSound: { min: 0, type: Number }, // (new) the free sound heard when mentioned, its place in FREE_MENTION_SOUNDS; 0 Titan's own (#2013)
		mentionSoundVolume: { max: 100, min: 10, type: Number }, // (new) its volume in percent, 100 unless changed
		mentionSounds: { type: Boolean }, // (new) a sound when mentioned, on unless turned off
		merchantVoices: { type: Boolean }, // (new) voices of the merchants on the map, on unless turned off (#6847)
		missionProgress: { default: true, type: Boolean }, // missionprogress
		missionStats: { default: true, type: Boolean }, // missionstats
		missions: { default: true, type: Boolean }, // missions
		music: { type: Boolean }, // (new) music Titan plays and !radio, on unless turned off (#218)
		mute: { default: false, type: Boolean }, // mute
		mvmAutoUpgrade: { type: Boolean }, // (new) MvM auto-upgrade, on unless turned off; no default here, so only a choice is stored (#1327)
		mvmTimer: { type: Boolean }, // (new) MvM run timer in the center panel, on unless turned off (#1653)
		mvmTimerClock: { max: 2, min: 0, type: Number }, // (new) what it shows: 0 wave and run, 1 wave, 2 run
		mvmTimes: { type: Boolean }, // (new) MvM best times in the side panel, on unless turned off (#1653)
		mvmTimesPr: { type: Boolean }, // (new) their line of the player's best
		mvmTimesStars: { type: Boolean }, // (new) their line of the stars
		mvmTimesWr: { type: Boolean }, // (new) their line of the best on Titan
		mvmUpgradeOrder: { type: String }, // (new) what MvM auto-upgrade buys first, per class; its form: contracts/src/mvm-upgrade-order.ts (#1327)
		ownWeapons: { max: 134_217_727, min: 0, type: Number }, // (new) "Use my own TF2 weapon": a bit per class and weapon slot; no row in the list, no default (#668)
		panelInterval: { default: 8, type: Number }, // (new) seconds per page of the rotating side panel (#1413)
		panelMode: { type: Number }, // (new) side panel: 0 rotates its pages, 1 shows all at once (#1413), which it does unless the player chose; no default here, so only a choice is stored (#6868)
		// The pet picked with !pets (#419): no row in the list, no default, so only a choice is stored.
		petDye: { max: 12, min: 0, type: Number }, // (new) dye, 0 none
		petMessages: { type: Boolean }, // (new) battles for the pet stadium shown and reminders of it, on unless turned off (#6994)
		petName: { maxlength: 32, type: String }, // (new) name of the pet
		petSkin: { max: 49, min: 0, type: Number }, // (new) breed, 0 the pet's own
		petType: { max: 256, min: 0, type: Number }, // (new) number of the pet in configs/pets.cfg, 0 no pet
		pyroVision: { default: false, type: Boolean }, // pyrovision
		questNotifications: { default: true, type: Boolean }, // questnotifications
		radioVolume: { default: 100, max: 100, min: 10, type: Number }, // (new) `!radio` music volume in percent
		reanimators: { default: 1, type: Number }, // reanimators
		reloadConsumable: { default: false, type: Boolean }, // reloadconsumable
		respawnEffectUntilDeath: { default: false, type: Boolean }, // (new) respawn effect kept until death, not 7 s
		roundEndMusic: { type: Boolean }, // (new) other players' music when a round ends, on unless turned off (#5068)
		roundEndMusicTold: { type: Boolean }, // (new) was told in game how to turn it off; no row in the list
		roundNotifications: { default: true, type: Boolean }, // roundnotifications
		roundStartMusic: { type: Boolean }, // (new) a random player's music when a round starts, on unless turned off (#305)
		saySounds: { type: Boolean }, // (new) say sounds heard, on unless turned off
		saySoundsChat: { type: Boolean }, // (new) say sound messages in chat, on unless turned off
		seasonalMusic: { type: Boolean }, // (new) TF2's holiday music in spawn rooms, on unless turned off (#162)
		shortChatPrefix: { default: false, type: Boolean }, // shortchatprefix
		sidePanel: { type: Number }, // (new) side panel: 0 manual, 1 auto; no default here, so only a choice is stored (#1419)
		skinWeapons: { type: Boolean }, // (new) Golden and Ice skins cover weapons, on unless turned off (#1549)
		snow: { default: true, type: Boolean }, // snow
		spectators: { default: 1, type: Number }, // spectators
		sprayRulesSeen: { type: Boolean }, // (new) accepted the spray rules in game; no row in the list
		strangeHud: { type: Boolean }, // (new) rank and kills of the strange weapon in hand on the Idle server, on unless turned off (#1754)
		supplyFaucets: { default: true, type: Boolean }, // supplyfaucets
		syncNotifications: { default: true, type: Boolean }, // syncnotifications
		tankNotifications: { default: true, type: Boolean }, // tanknotifications
		targetHud: { default: true, type: Boolean }, // targethud
		targetHudColor: { default: "", type: String }, // targethudcolor
		targetHudSpawn: { default: true, type: Boolean }, // targethudspawn
		thirdPerson: { default: false, type: Boolean }, // thirdperson
		tips: { default: true, type: Boolean }, // tips
		torsoSize: { max: 4, min: 0, type: Number }, // (new) Titan+ torso size, 0 normal
		tradeAds: { type: Boolean }, // (new) Titan+ trade ads in chat, on unless turned off
		tradeChat: { type: Boolean }, // (new) trade chat shown, on unless turned off
		trailGun: { type: Boolean }, // (new) Titan+ trail gun, on unless turned off (#668)
		unreadNotifications: { default: true, type: Boolean }, // unreadnotifications
		voiceChat: { default: true, type: Boolean }, // (new) teammates' voice commands in chat
		voicePitch: { max: 255, min: 1, type: Number }, // (new) pitch of the player's voice lines in percent, 100 normal
		volume: { default: 100, max: 100, min: 0, type: Number }, // volume (legacy DECIMAL 0.0–1.0 → integer percent 0–100)
		waveNotifications: { default: true, type: Boolean }, // wavenotifications
		zombieSkin: { type: Boolean }, // (new) the zombie skin of !zombie, off unless turned on
	},
	{ _id: false }
);
