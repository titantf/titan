// titan-consumables: shared state, cvars and small helpers (ports of the
// legacy stocks the effects used: CreateCircle, SetTeleportEndPoint,
// CanSpawnEntity, PrintItemMessage, GetRarityColor).

#define CONS_SLOTS 8
// Free edicts kept for a consumable spawn (1708 of 2048). Below the loot reserve
// (TITAN_ENTITY_RESERVE, 400) so ambient supply loot can never starve a paid
// item (#39: at 460 a busy x1000 or MvM map refused every consumable), and
// still 84 above the edict watchdog's own 256 margin (titan-server/edicts.sp).
#define CONS_ENTITY_RESERVE 340
#define CONS_REANIMATOR_LIMIT 5
// Item refs are a legacy id (digits) or a 24 hex StoreItem id (every item made
// on the new site, Titanium variants included), so 16 chars cut them short.
#define CONS_REF_LEN 32
// The MvM items (#1074, #295), named here because the slot gate uses them first.
#define CASHPACK_FUNCTION "Item_MvMCashPack"
#define CASHPACK_LARGE_FUNCTION "Item_MvMCashPackLarge" // #1437: the bigger sizes
#define CASHPACK_HUGE_FUNCTION "Item_MvMCashPackHuge"
#define CASHPACK_JACKPOT_FUNCTION "Item_MvMCashPackJackpot"
#define CASHPACK_SIZES 4 // standard, large, huge, jackpot (CashPack_Size)
#define TOURTICKET_FUNCTION "Item_MvMTourTicket"
#define GIFTAPULT_FUNCTION "Item_Giftapult" // #276, giftapult.sp
// The #271 / #1340 items, named here for the same reason.
#define CLASSSWAP_FUNCTION "Item_ChangeClass"
#define WARP_FUNCTION "Item_RandomTeleport"
#define RTDALL_CHAOS "Item_ChaosRTD"
#define RTDALL_SAME "Item_SameRTD"
#define RTDALL_NECRO "Item_NecroSmashAll"
#define GIANT_FUNCTION "Item_GiantYourself"
#define ROYALTITAN_FUNCTION "Item_RoyalTitan" // #286, giant.sp with colossus.sp, like the next one
#define MEGAHULK_FUNCTION "Item_MegaHulk"
#define ARMAGEDDON_FUNCTION "Item_Armageddon" // #267, nuke.sp with armageddon.sp
#define SHIELD_FUNCTION "Item_Shield" // #289, fieldgear.sp
#define LAUNCHPAD_FUNCTION "Item_Launchpad" // #277, launchpad.sp
#define SENTRYCALL_FUNCTION "Item_CallOfSentry" // #268, nextdeath.sp
#define RISE_FUNCTION "Item_RiseFromTheDead" // #284, nextdeath.sp
#define SPELLCALLER_FUNCTION "Item_SpellCaller" // #290, conjure.sp
#define CHAINLIGHTNING_FUNCTION "Item_ChainLightning" // #270, conjure_storm.sp
#define METEORSHOWER_FUNCTION "Item_MeteorShower" // #279, conjure_storm.sp
#define AIRDIVE_FUNCTION "Item_AirDive" // #266, conjure.sp
#define DUCKRAIN_FUNCTION "Item_DuckRain" // #935, extras.sp with the next one
#define MOONBOOTS_FUNCTION "Item_MoonBoots"
#define BUDDY_FUNCTION "Item_BuddyBond"
#define ROUNDFIRE_FUNCTION "Item_FireworksFinale"
#define KILLGLOW_FUNCTION "Item_KillFeedGlow"
#define HAUNT_FUNCTION "Item_HauntTicket"
#define MINIEYE_FUNCTION "Item_MiniMonoculus"
#define MIRROR_FUNCTION "Item_Mirror" // #280, trick.sp
#define BLACKHOLE_FUNCTION "Item_BlackHole" // #273, trick_blackhole.sp
#define TIMECONTROLLER_FUNCTION "Item_TimeController" // #294, trick_rewind.sp
#define LIGHTNING_FUNCTION "Item_StruckByLightning" // #292, luck.sp with the next three
#define TEAMCRITS_FUNCTION "Item_TeamCriticals" // #293
#define LUCKYRTD_FUNCTION "Item_LuckyRTD" // #278
#define CASHMAGNET_FUNCTION "Item_CashMagnet" // #269
#define SPINWHEEL_FUNCTION "Item_SpinTheWheel" // #291, spinwheel.sp
#define ROYALDELIVERY_FUNCTION "Item_RoyalDelivery" // #285, spectacle.sp with the next two
#define LOOTRADAR_FUNCTION "Item_LootRadar" // #281
#define EMOTEENLARGER_FUNCTION "Item_EmoteEnlarger" // #275
#define SHOWDOWN_FUNCTION "Item_Showdown" // #274, showdown.sp
#define ROYALEEMOTE_FUNCTION "Item_RoyaleEmote" // #287
#define ROYALEEMOTE_MYTHIC_FUNCTION "Item_RoyaleEmoteMythic" // #287
#define SIMON_FUNCTION "Item_SimonSays" // #1245, simon.sp
#define FINALE_FUNCTION "Item_GrandFinale" // #1382, finale.sp
#define FIREWORKS_FUNCTION "Item_FireworksShow" // #1979, fireworks.sp
#define CRUMPKIN_FUNCTION "Item_CrumpkinPatch" // #891, crumpkin.sp
#define SAXTON_FUNCTION "Item_SaxtonHaleEgg" // #288, saxton.sp
#define BOTSPAWNER_FUNCTION "Item_BotSpawner" // #283, botspawner.sp
#define SPELLS_REPLACE "replace" // #1681: the choice of a spell that takes the place of another
#define ZOMBIEEGG_FUNCTION "Item_ZombieHordeEgg" // #887, zombies.sp
#define GRAVE_FUNCTION "Item_GraveSurprise" // #1252, nextdeath.sp and zombies.sp
#define BALLOON_FUNCTION "Item_BountyBalloon" // #1247, balloon.sp

bool g_bApi;
bool g_bHud;
bool g_bLaw;
bool g_bChat;
bool g_bAttrib;

ConVar g_cvSlotPath;
ConVar g_cvSsfssCommand;
ConVar g_cvNukeCooldown;
ConVar g_cvDeflatorCooldown;
ConVar g_cvMedalShowerCooldown;
ConVar g_cvCrumpkinCooldown;
ConVar g_cvCrumpkinPlayers;
ConVar g_cvPinataCooldown;
ConVar g_cvZombieEggCooldown;
ConVar g_cvZombiesMax;
ConVar g_cvMegaphoneCooldown;
ConVar g_cvTriviaCooldown;
ConVar g_cvHotPotatoCooldown;
ConVar g_cvSimonCooldown;
ConVar g_cvCongaCooldown;
ConVar g_cvBalloonCooldown;
ConVar g_cvCashPackShare[CASHPACK_SIZES];
ConVar g_cvCashPackMin[CASHPACK_SIZES];
ConVar g_cvCashPackMax;
ConVar g_cvRtdAllCooldown;

int g_iBeamSprite;
int g_iHaloSprite;

void Globals_Init()
{
	g_cvSlotPath = CreateConVar("titan_consumables_slot_path", "loadout.slots.consumable%d",
		"Snapshot path of consumable slot N (1-8) in the items `loadout` section; fields .itemRef .name .quality .function.");
	g_cvSsfssCommand = CreateConVar("titan_consumables_ssfss_command", "",
		"Server command run for Item_SSfSS with the player's Steam3 id as argument (legacy hidden command of another plugin). Empty = item disabled.",
		FCVAR_PROTECTED);
	g_cvNukeCooldown = CreateConVar("titan_consumables_nuke_cooldown", "1800",
		"Seconds after a nuke before anyone on this server can launch another (0 = no cooldown; at most 20 during an Armageddon event).", _, true, 0.0);
	g_cvDeflatorCooldown = CreateConVar("titan_consumables_deflator_cooldown", "600",
		"Seconds after a Deflator starts before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	g_cvMedalShowerCooldown = CreateConVar("titan_consumables_medalshower_cooldown", "300",
		"Seconds after a Medal Shower before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	g_cvCrumpkinCooldown = CreateConVar("titan_consumables_crumpkinpatch_cooldown", "300",
		"Seconds after a Crumpkin Patch before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	g_cvCrumpkinPlayers = CreateConVar("titan_consumables_crumpkinpatch_players", "2",
		"Fewest players on RED and BLU, without bots, for a Crumpkin Patch.", _, true, 1.0);
	g_cvPinataCooldown = CreateConVar("titan_consumables_pinata_cooldown", "300",
		"Seconds after a Piñata is hung before anyone on this server can hang another (0 = no cooldown).", _, true, 0.0);
	g_cvTriviaCooldown = CreateConVar("titan_consumables_triviablitz_cooldown", "300",
		"Seconds after a Trivia Blitz question before anyone on this server can ask another (0 = no cooldown).", _, true, 0.0);
	g_cvMegaphoneCooldown = CreateConVar("titan_consumables_megaphone_cooldown", "60",
		"Seconds after a Chat Megaphone message is shown before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	g_cvSimonCooldown = CreateConVar("titan_consumables_simon_cooldown", "300",
		"Seconds after a Simon Says starts before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	g_cvCongaCooldown = CreateConVar("titan_consumables_congaline_cooldown", "300",
		"Seconds after a Conga Line starts before anyone on this server can start another (0 = no cooldown).", _, true, 0.0);
	g_cvHotPotatoCooldown = CreateConVar("titan_consumables_hotpotato_cooldown", "300",
		"Seconds after a Hot Potato is tossed before anyone on this server can toss another (0 = no cooldown).", _, true, 0.0);
	g_cvBalloonCooldown = CreateConVar("titan_consumables_bountyballoon_cooldown", "300",
		"Seconds after a Bounty Balloon is tied before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	// #1437: new names, not titan_cashpack_share and _min: the config file on a
	// server keeps the values of the first start, so the old minimum would stay.
	g_cvCashPackShare[0] = CreateConVar("titan_cashpack_standard_share", "0.25",
		"Share of the wave's cash an MvM Cash Pack gives: the credits the previous wave dropped (tf_mann_vs_machine_stats m_previousWaveStats), so it follows any money scaling.",
		_, true, 0.0, true, 10.0);
	g_cvCashPackMin[0] = CreateConVar("titan_cashpack_standard_min", "500",
		"Fewest credits an MvM Cash Pack gives; also the amount in wave 1, before any wave has dropped cash.", _, true, 0.0);
	g_cvCashPackShare[1] = CreateConVar("titan_cashpack_large_share", "0.5",
		"Share of the previous wave's cash an MvM Cash Crate gives.", _, true, 0.0, true, 10.0);
	g_cvCashPackMin[1] = CreateConVar("titan_cashpack_large_min", "3000",
		"Fewest credits an MvM Cash Crate gives.", _, true, 0.0);
	g_cvCashPackShare[2] = CreateConVar("titan_cashpack_huge_share", "1.0",
		"Share of the previous wave's cash an MvM Cash Cart gives.", _, true, 0.0, true, 10.0);
	g_cvCashPackMin[2] = CreateConVar("titan_cashpack_huge_min", "10000",
		"Fewest credits an MvM Cash Cart gives.", _, true, 0.0);
	g_cvCashPackShare[3] = CreateConVar("titan_cashpack_jackpot_share", "2.0",
		"Share of the previous wave's cash an MvM Cash Trolley gives.", _, true, 0.0, true, 10.0);
	g_cvCashPackMin[3] = CreateConVar("titan_cashpack_jackpot_min", "30000",
		"Fewest credits an MvM Cash Trolley gives.", _, true, 0.0);
	g_cvCashPackMax = CreateConVar("titan_cashpack_max", "0",
		"Most credits the wave share of an MvM Cash Pack can give, any size (0 = no upper limit, so x10 and x1000 missions get their full share). The minimum of a size is always given.", _, true, 0.0);
	g_cvZombieEggCooldown = CreateConVar("titan_consumables_zombiehorde_cooldown", "60",
		"Seconds after a Zombie Horde Egg before anyone on this server can use another (0 = no cooldown).", _, true, 0.0);
	g_cvZombiesMax = CreateConVar("titan_consumables_zombies_max", "10",
		"Most living zombies of the Zombie Horde Egg and the Grave Surprise on this server at once (0 = neither item raises any).", _, true, 0.0, true, 30.0);
	g_cvRtdAllCooldown = CreateConVar("titan_consumables_rtdall_cooldown", "1800",
		"Seconds after a Chaos RTD, Same RTD, Necro Smash Everyone or Grand Finale before anyone on this server can use one of them again (0 = no cooldown).", _, true, 0.0);
	AutoExecConfig(true, "titan-consumables");
	LoadTranslations("common.phrases");
}

void Globals_OnMapStart()
{
	Truce_OnMapStart();
	g_iBeamSprite = PrecacheModel("materials/sprites/laserbeam.vmt");
	g_iHaloSprite = PrecacheModel("materials/sprites/halo01.vmt");
	Aoe_Precache();
	Player_Precache();
	World_Precache();
	Bridge_Precache();
	Horsemann_Precache();
	Party_Precache();
	Field_Precache();
	Giftapult_Precache();
	Dud_Precache();
	Medal_Precache();
	Crumpkin_Precache();
	Pinata_Precache();
	Megaphone_Precache();
	Trivia_Precache();
	Potato_Precache();
	Conga_Precache();
	Balloon_Precache();
	CashPack_Precache();
	RtdAll_Precache();
	Luck_Precache();
	Spectacle_Precache();
	Giant_Precache();
	Finale_Precache();
	PlayerBoss_Precache();
	Saxton_Precache();
	Zombies_Precache();
}

void Globals_OnMapEnd()
{
	PartyItems_OnMapEnd();
	Truce_OnMapEnd();
}

bool Cons_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

bool Cons_IsValid(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client);
}

/** Room for a consumable spawn (no message). */
bool Cons_HasRoom()
{
	return Titan_EntityRoom(CONS_ENTITY_RESERVE);
}

/** Legacy CanSpawnEntity(client): refuse near the entity limit (tell the player, log it). */
bool Cons_CanSpawnEntity(int client = 0)
{
	if (Cons_HasRoom())
	{
		return true;
	}
	if (Cons_IsHuman(client))
	{
		Cons_Refuse(client, "", true, "entity_limit", "The server is too full of entities to spawn this right now. To protect it from crashing, nothing was spawned.");
	}
	return false;
}

/**
 * Free edicts before refusing a spawn (#39): dropped weapons and dropped ammo
 * packs, the clutter that fills a busy server. The engine reuses a freed edict
 * only after about a second, so the caller retries after that.
 */
int Cons_FreeRoom()
{
	static const char clutter[][] = { "tf_dropped_weapon", "tf_ammo_pack" };
	int freed = 0;
	for (int c = 0; c < sizeof(clutter); c++)
	{
		int entity = -1;
		while ((entity = FindEntityByClassname(entity, clutter[c])) != -1)
		{
			if (entity > MaxClients)
			{
				RemoveEntity(entity); // map ammo is item_ammopack_*, never these
				freed++;
			}
		}
	}
	return freed;
}

char g_sConsLastLog[96]; // `what` of the last Cons_Log (the result of an inventory Use, #1316)

/** One line per consumable use or refusal (#39): logs/titan-consumables.log. */
void Cons_Log(int client, const char[] fn, const char[] what)
{
	strcopy(g_sConsLastLog, sizeof(g_sConsLastLog), what);
	static char s_File[PLATFORM_MAX_PATH];
	if (s_File[0] == '\0')
	{
		BuildPath(Path_SM, s_File, sizeof(s_File), "logs/titan-consumables.log");
	}
	char auth[24], map[64];
	if (!Cons_IsValid(client) || !GetClientAuthId(client, AuthId_SteamID64, auth, sizeof(auth)))
	{
		strcopy(auth, sizeof(auth), "-");
	}
	GetCurrentMap(map, sizeof(map));
	LogToFileEx(s_File, "%s fn=%s player=%s map=%s", what, fn[0] != '\0' ? fn : "-", auth, map);
}

/**
 * A consumable use that did not happen: tell the player why (never a silent
 * no-op) and log it. `fault` = not a game rule (link down, entity limit, a
 * missing mode plugin, an undeliverable effect), the refusals #39 removes.
 */
void Cons_Refuse(int client, const char[] fn, bool fault, const char[] reason, const char[] format, any ...)
{
	char message[256], what[96];
	VFormat(message, sizeof(message), format, 6);
	if (Cons_IsHuman(client))
	{
		Titan_PrintPlain(client, "\x07FF4040%s", message);
	}
	Format(what, sizeof(what), "refuse kind=%s reason=%s", fault ? "fault" : "rule", reason);
	Cons_Log(client, fn, what);
}

/** Legacy GetRarityColor (hex, no "#"). */
void Cons_RarityColor(const char[] rarity, char[] out, int maxlen)
{
	static const char names[][] = { "Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythic", "Holy", "Divine", "Grand", "Sacred", "Exotic", "Corrupted", "Lost", "Iconic", "Titanium" };
	static const char colors[][] = { "7E7E7E", "00AA4C", "008EC1", "ac00e6", "DB9E1C", "FFD700", "1AA691", "6C70E8", "E66E32", "c887ec", "921B54", "7A1515", "0BB2D4", "FF4F9A", "EB4B4B" };
	for (int i = 0; i < sizeof(names); i++)
	{
		if (StrEqual(rarity, names[i]))
		{
			strcopy(out, maxlen, colors[i]);
			return;
		}
	}
	strcopy(out, maxlen, "7E7E7E");
}

bool Cons_WantsItemMessages(int client)
{
	int enabled = 1;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, "itemNotifications", enabled);
	}
	return enabled != 0;
}

/**
 * Legacy PrintItemMessage(All): "<actor> has <verb>: <item>" in the rarity
 * colour, to players who keep item notifications on. `team` > 0 limits it.
 */
void Cons_PrintItemMessage(int actor, const char[] verb, const char[] quality, const char[] name, int team = 0)
{
	char color[8], display[128];
	Cons_RarityColor(quality, color, sizeof(color));
	strcopy(display, sizeof(display), name);
	Titan_RemoveHexColors(display, sizeof(display));
	char actorName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(actor, actorName, sizeof(actorName), "\x01");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i) && (team == 0 || GetClientTeam(i) == team) && Cons_WantsItemMessages(i))
		{
			Titan_PrintNamed(i, "\x01%s has %s: \x07%s%s", actorName, verb, color, display);
		}
	}
}

/** Legacy CreateCircle: a ring of beams (horizontal or vertical) for `time` seconds. */
void Cons_CreateCircle(const float pos[3], float radius, float time, float width, const int color[4], bool vertical)
{
	float point[3], prev[3];
	prev[0] = pos[0];
	prev[1] = pos[1] + radius;
	prev[2] = pos[2];
	for (float angle = 0.0; angle <= 2.0 * FLOAT_PI; angle += DegToRad(6.0))
	{
		float x = radius * Cosine(angle);
		float y = radius * Sine(angle);
		if (vertical)
		{
			point[0] = pos[0];
			point[1] = pos[1] + x;
			point[2] = pos[2] + y;
		}
		else
		{
			point[0] = pos[0] + y;
			point[1] = pos[1] + x;
			point[2] = pos[2];
		}
		TE_SetupBeamPoints(point, prev, g_iBeamSprite, g_iHaloSprite, 0, 0, time, width, width, 5, 0.0, color, 3);
		TE_SendToAll();
		prev = point;
	}
}

public bool Cons_TraceIgnorePlayers(int entity, int contentsMask)
{
	return entity > MaxClients || entity == 0;
}

/** Legacy SetTeleportEndPoint: the point 35 units before what the player aims at. */
bool Cons_AimPoint(int client, float out[3])
{
	float origin[3], angles[3], hit[3], dir[3];
	GetClientEyePosition(client, origin);
	GetClientEyeAngles(client, angles);
	Handle trace = TR_TraceRayFilterEx(origin, angles, MASK_SHOT, RayType_Infinite, Cons_TraceIgnorePlayers);
	bool ok = TR_DidHit(trace);
	if (ok)
	{
		TR_GetEndPosition(hit, trace);
		GetAngleVectors(angles, dir, NULL_VECTOR, NULL_VECTOR);
		for (int i = 0; i < 3; i++)
		{
			out[i] = hit[i] - dir[i] * 35.0;
		}
	}
	delete trace;
	return ok;
}

/**
 * Remove an entity by reference after `seconds` (legacy Timer_EntityCleanup / Timer_Delete).
 * CreateEntityByName already returns a (negative) reference for entities that are not networked,
 * such as env_shake and point_push; EntIndexToEntRef throws on those.
 */
void Cons_KillLater(int entity, float seconds)
{
	int ref = entity < 0 ? entity : EntIndexToEntRef(entity);
	CreateTimer(seconds, Timer_KillEntity, ref, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_KillEntity(Handle timer, int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (entity > MaxClients && IsValidEntity(entity))
	{
		AcceptEntityInput(entity, "StopShake");
		RemoveEntity(entity);
	}
	return Plugin_Stop;
}

/** Seconds left of a server cooldown that started at GetTime() `at` (0 = never) and lasts `cv`. */
int Cons_CooldownLeft(int at, ConVar cv)
{
	if (at == 0)
	{
		return 0;
	}
	int left = at + cv.IntValue - GetTime();
	return left > 0 ? left : 0;
}

/** The refusal of a server cooldown: "A <item> was used recently…". */
void Cons_PrintCooldown(int client, const char[] item, int left)
{
	int minutes = (left + 59) / 60;
	Titan_PrintPlain(client, "\x07FF4040A %s was used recently. The next one is ready in %d minute%s. The item was not consumed.",
		item, minutes, minutes == 1 ? "" : "s");
}

/**
 * An item whose only point is XP would be spent for nothing where play pays
 * nothing (<titan/nopay>, #4500): tells the player and returns true.
 */
bool Cons_RefusePayless(int client, const char[] item)
{
	if (!TitanNoPay_Is())
	{
		return false;
	}
	Titan_PrintPlain(client, "\x07FF4040There is no XP to win with a %s on this server. The item was not consumed.", item);
	return true;
}

/** Legacy ShowParticle(pos, name, lifetime). */
void Cons_Particle(const float pos[3], const char[] name, float lifetime)
{
	Titan_CreateParticleAt(name, pos, lifetime);
}

void Cons_LawProgress(int client, const char[] code, int points = 1)
{
	if (g_bLaw && Cons_IsHuman(client))
	{
		Law_Progress(client, 0, code, points);
	}
}
