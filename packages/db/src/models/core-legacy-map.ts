// Work package: core. Legacy MySQL table map, split from ./core.

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export interface LegacyTableMapping {
	collection: string;
	/** legacy column → new field path (dot notation) or null when dropped. */
	fields: Record<string, string | null>;
	model: string;
	/** Optional notes for the migrator (value transforms). */
	notes?: string;
	/** legacy column → model it references. */
	refs: Record<string, string>;
	/** Post-process the converted document (null drops the row). */
	transform?: (doc: Record<string, unknown>) => Record<string, unknown> | null;
}

/**
 * Legacy `ban` row → Ban document: every row is imported (expired ones as
 * history), `length = 0` is permanent, else it expires at date + length.
 */
export function legacyBanTransform(
	doc: Record<string, unknown>
): Record<string, unknown> {
	const length = Math.max(0, Number(doc.lengthSeconds ?? 0) || 0);
	const created = doc.createdAt instanceof Date ? doc.createdAt : new Date(0);
	const { expiresAt: _drop, ...rest } = doc;
	return {
		...rest,
		lengthSeconds: length,
		permanent: length === 0,
		reason: String(doc.reason ?? ""),
		...(length === 0
			? {}
			: { expiresAt: new Date(created.getTime() + length * 1000) }),
	};
}

export const coreLegacyTableMap: Record<string, LegacyTableMapping> = {
	ban: {
		collection: "bans",
		fields: {
			date: "createdAt", // unix → Date
			id: "legacyId",
			length: "lengthSeconds", // also permanent = length === 0, expiresAt = date + length
			reason: "reason",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId when the user exists)
		},
		model: "Ban",
		notes:
			"permanent = length === 0; expiresAt = date + length (legacyBanTransform). Every row is imported (expired ones as history); active bans are also mirrored to user.banned/banReason/banExpires.",
		refs: { steamid: "User" },
		transform: legacyBanTransform,
	},
	notification: {
		collection: "notifications",
		fields: {
			date: "createdAt",
			id: "legacyId",
			message: "message",
			message_read: "read", // tinyint → boolean
			parameters: "payload.parameters", // deep-link parameter, resolved by services/core/notifications linkFor()
			recipient_id: "recipientId", // Steam3 → User._id
			sender_id: "senderId", // 'BOT' → unset, Steam3 → User._id
			sender_name: "category", // 'Titan.TF Trading' → 'trading' (lower-cased suffix)
			title: "title",
			viewed: "viewed",
		},
		model: "Notification",
		notes:
			"type = 'legacy'. category = sender_name without the 'Titan.TF ' prefix, lower-cased (unknown → 'system').",
		refs: { recipient_id: "User", sender_id: "User" },
	},
	referral: {
		collection: "referrals",
		fields: {
			date: "createdAt",
			id: "legacyId",
			referrer: "referrerSteamId", // Steam3 → SteamID64 (+ referrerId)
			steamid: "referredSteamId", // Steam3 → SteamID64 (+ referredId)
		},
		model: "Referral",
		refs: { referrer: "User", steamid: "User" },
	},
	role: {
		collection: "role_grants",
		fields: {
			expire: "expiresAt", // 0 → unset (permanent)
			flags: "flags", // "abc:80" → flags "abc" + immunity 80
			id: "legacyId",
			nickname: "nickname",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId)
		},
		model: "RoleGrant",
		notes:
			"Also derive user.role (z → root, b → admin, o → mod) and profile.plusUntil (any of r/b/o/z; expire 0 → far future) for active grants.",
		refs: { steamid: "User" },
	},
	session: {
		collection: "device_sessions",
		fields: {
			browser: "browser",
			country: "country",
			date: "createdAt",
			id: "legacyId",
			ip: "ip",
			mobile: "mobile",
			name: "name",
			os: "os",
			steamid: "steamId", // Steam3 → SteamID64 (+ userId)
			token: null, // dropped: plaintext legacy tokens must never be migrated (all users sign in again via Better Auth)
		},
		model: "DeviceSession",
		notes:
			"Imported rows are login history only (sessionId unset). Rows from the novus game-session table with the same name are NOT this table.",
		refs: { steamid: "User" },
	},
	user: {
		collection: "profiles",
		fields: {
			activity_streak: "activityStreak",
			admincolor: "customTitleColor",
			admintag: "customTitle",
			assists: "stats.assists",
			autoconvert: "gameSettings.autoConvert",
			avatar: "avatar", // also user.image
			background: "background",
			banned: "stats.aprilFools2019Bans", // April Fools 2019 counter, not a ban
			"battlepass_<campaign>": "campaignProgress.<campaign>.level", // dynamic columns
			battlepass_killingcamp: "stats.battlepassKillingCamp",
			battlepass_tourofdestruction: "stats.battlepassTourOfDestruction",
			bio: "bio",
			botchat: "gameSettings.botChat",
			boxed: null, // dropped: "Boxed layout" gave way to "Full width" (9 Dec 2026); boxed players get the default
			challengenotifications: "gameSettings.challengeNotifications",
			chatprefix: "gameSettings.chatPrefix", // never a real column (buggy $$ reference)
			class: null, // dropped: lives on heartbeat_players (servers package)
			coin_summerwar2017: "stats.coinSummerWar2017",
			connectnotifications: "gameSettings.connectNotifications",
			country: "country",
			currency: "credits", // DECIMAL dollars → integer cents (× 100, rounded)
			customurl: "customUrl", // empty → unset
			daily: "daily.lastDaily",
			dailycomment: "daily.comment",
			dailyforumcomment: "daily.forumComment",
			dailyforumreact: "daily.forumReact",
			dailyforumthread: "daily.forumThread",
			dailylike: "daily.like",
			dailypost: "daily.post",
			dailytokens: "tokens",
			dailyvisit: "daily.visit",
			dark: "settings.dark",
			dark_sidebar: "settings.darkSidebar",
			deaths: "stats.deaths",
			description: "statusText",
			dropgems: "gameSettings.dropGems",
			droplucky: "gameSettings.dropLucky",
			dropxp: "gameSettings.dropXp",
			email: "contactEmail",
			gems: "gems",
			globalchat: "gameSettings.globalChat",
			helpmenu: null, // dropped: no plugin read it (#3311)
			hidechat: "gameSettings.hideChat",
			hideeffects: "gameSettings.hideEffects",
			id: "legacyId", // public profile id used by /profiles/<id> and @mentions
			installed: "gameSettings.installed",
			intensity: "settings.intensity",
			inverse_navbar: "settings.inverseNavbar",
			ip: null, // dropped: the last IP the old site saw is not kept (services/retention clears old copies)
			itemnotifications: "gameSettings.itemNotifications",
			jobprogress: "gameSettings.jobProgress",
			jobstats: "gameSettings.jobStats",
			joined: "joinedAt", // 0 (1st-gen account) → unset
			kills: "stats.kills",
			lastplayed: "lastPlayedAt",
			lastseen_web: "lastSeenWebAt",
			levelhud: "gameSettings.levelHud",
			levelhudanimation: "gameSettings.levelHudAnimation",
			levelhudpercent: "gameSettings.levelHudPercent",
			leveltiers: "gameSettings.levelTiers",
			levelupnotifications: "gameSettings.levelUpNotifications",
			loadout_preset: "gameSettings.loadoutPreset",
			logo: "gameSettings.logo",
			luckycoins: "luckycoins",
			maxslots: "maxSlots",
			missionprogress: "gameSettings.missionProgress",
			missions: "gameSettings.missions",
			missionstats: "gameSettings.missionStats",
			mute: "gameSettings.mute",
			name: "name", // also user.name
			namecolor_site: "nameColor",
			navbar: "settings.navbar",
			private: "settings.privateProfile",
			private_inventory: "settings.privateInventory",
			pyrovision: "gameSettings.pyroVision",
			quest_completed: "stats.questsCompleted",
			reanimators: "gameSettings.reanimators",
			reloadconsumable: "gameSettings.reloadConsumable",
			returning: "settings.setupCompleted",
			robotassists: "stats.robotAssists",
			robotdeaths: "stats.robotDeaths",
			robotkills: "stats.robotKills",
			roundnotifications: "gameSettings.roundNotifications",
			rounds_won: "stats.roundsWon",
			score: "score",
			secretkey: "secretKey",
			serverip: "serverIp",
			sessiontime: null, // dropped: lives on heartbeat_players (servers package)
			sh_dodgeball_s2: "stats.shDodgeballS2",
			shortchatprefix: "gameSettings.shortChatPrefix",
			snow: "gameSettings.snow",
			spectators: "gameSettings.spectators",
			speed_db: "stats.speedDodgeball",
			speed_db_s2: "stats.speedDodgeballS2",
			sr_dodgeball: "stats.srDodgeball",
			sr_dodgeball_s2: "stats.srDodgeballS2",
			status: "status", // numeric legacy values (timestamps) → "" (offline)
			steamid: "steamId", // Steam3 → SteamID64
			summerchallenge: "stats.summerChallenge",
			supplyfaucets: "gameSettings.supplyFaucets",
			"swords_<campaign>": "campaignProgress.<campaign>.swords", // dynamic columns
			syncnotifications: "gameSettings.syncNotifications",
			tanknotifications: "gameSettings.tankNotifications",
			targethud: "gameSettings.targetHud",
			targethudcolor: "gameSettings.targetHudColor",
			targethudspawn: "gameSettings.targetHudSpawn",
			theme: "settings.theme",
			thirdperson: "gameSettings.thirdPerson",
			timezone: "settings.timezone",
			tips: "gameSettings.tips",
			tradeurl: "tradeUrl",
			trailcolor: "trailColor",
			trailtype: "trailType",
			unreadnotifications: "gameSettings.unreadNotifications",
			username: "username", // empty → unset
			volume: "gameSettings.volume", // DECIMAL 0.0–1.0 → integer percent
			wavenotifications: "gameSettings.waveNotifications",
			weekly_5h: "weekly.h5",
			weekly_15h: "weekly.h15",
			weekly_30h: "weekly.h30",
		},
		model: "Profile",
		notes:
			"Unix INT timestamps → Date (0 → unset). A Better Auth `user` row is created lazily on first Steam sign-in (ensureProfile attaches by steamId).",
		refs: {},
	},
};
