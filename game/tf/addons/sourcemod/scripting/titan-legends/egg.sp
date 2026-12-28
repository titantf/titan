// titan-legends: the Legend Eggs (#1075). titan-consumables' seven eggs hatch
// a legend of the roster by slot (Legend I … VII) through the natives of
// <titan/legends>, on the spawn path of sm_spawnlegend (admin.sp
// Legends_SpawnAt): on MvM and Attack on Teufort the nearest robot becomes the
// giant legend where the player aims (during a wave only); on a normal server
// a bot joins and becomes the neutral legend there.
// - An egg hatches any of the seven at any time, awake, asleep or beaten, with
//   the event on or over (#1974): the legends come from egg-roster.sp, not from
//   the awake ones of the poll. It stays until destroyed, out of time or the round ends.
// - An egg legend never touches the shared pool (no `legend:<id>` counters,
//   no `legend.killed`, no `legend.wave.lost`, no Law code for hitting it)
//   and drops no robot loot (`legend.loot`) (#1974). Its Legend contract does
//   count.
// - Several legends may be out at once (#1080): refused only when the cap of
//   titan_legends_max_active legends out or coming is reached. Then a
//   cooldown per player (by Steam account), titan_legends_egg_cooldown seconds
//   from that player's last hatch (it survives map changes and rejoins).
//   titan_legends_eggs 0 turns eggs off.
// - Game modes (#1125): on a normal server an egg hatches only where
//   titan-modes detected a mode in titan_legends_normal_modes (fails closed:
//   no titan-modes, or no mode detected yet, is a refusal) and the map is not
//   in titan_legends_egg_blocked_maps (Gun Game, Deathrun, FF2, VSH, TF2Ware,
//   minigames and the like, a second net that needs no titan-modes).
// - Story-boss maps (#1155): no egg hatches on a Machine Attacks map
//   (titan_legends_story_maps), where the story brings its own boss.
// - Every refusal leaves the egg unspent: titan-consumables asks
//   TitanLegends_CanSpawnFromEgg before it spends. A neutral legend whose bot
//   never comes calls TitanLegends_OnEggFailed so the egg is given back, and
//   that player's cooldown goes back to what it was.
// - Every hatch and refusal of the native is logged: steamid, slot, mode, result.

static ConVar s_cvEggs;
static ConVar s_cvEggCooldown;
static ConVar s_cvEggBlockedMaps;
static GlobalForward s_hEggFailed;
/**
 * Hatches of each player (key: Egg_Key): { GetEngineTime() of the last hatch,
 * the one before it (put back when the last one fails) }. Kept for the
 * plugin's life, so a map change or a rejoin does not reset it.
 */
static StringMap s_hEggHatches;

/** The player's key in s_hEggHatches: the Steam account, else the userid. */
static void Egg_Key(int client, char[] key, int maxlen)
{
	int account = GetSteamAccountID(client);
	if (account != 0)
	{
		FormatEx(key, maxlen, "a%d", account);
	}
	else
	{
		FormatEx(key, maxlen, "u%d", GetClientUserId(client));
	}
}

/** GetEngineTime() of the player's last hatch (-1: none). */
static float Egg_LastHatch(int client)
{
	char key[24];
	Egg_Key(client, key, sizeof(key));
	float hatches[2];
	if (!s_hEggHatches.GetArray(key, hatches, sizeof(hatches)))
	{
		return -1.0;
	}
	return hatches[0];
}

/** AskPluginLoad2: the library and the natives. */
void Egg_RegisterNatives()
{
	RegPluginLibrary(TITAN_LEGENDS_LIBRARY);
	CreateNative("TitanLegends_CanSpawnFromEgg", Native_CanSpawnFromEgg);
	CreateNative("TitanLegends_SpawnFromEgg", Native_SpawnFromEgg);
}

void Egg_Init()
{
	s_cvEggs = CreateConVar("titan_legends_eggs", "1", "Legend Eggs (#1075) can hatch a legend on this server: 1 on, 0 off (refused, the egg is not spent)", _, true, 0.0, true, 1.0);
	s_cvEggCooldown = CreateConVar("titan_legends_egg_cooldown", "600", "Seconds after a player's Legend Egg hatched before that player's next egg can hatch", _, true, 0.0);
	s_cvEggBlockedMaps = CreateConVar("titan_legends_egg_blocked_maps", LEGENDS_EGG_BLOCKED_MAPS, "Map prefixes (space separated, any case) where a Legend Egg never hatches, whatever the game mode (#1125)");
	s_hEggFailed = new GlobalForward("TitanLegends_OnEggFailed", ET_Ignore, Param_Cell, Param_Cell);
	s_hEggHatches = new StringMap();
}

/** The game mode's short name for the log. */
static void Egg_ModeName(char[] out, int maxlen)
{
	if (Legends_IsMvM())
	{
		strcopy(out, maxlen, "mvm");
	}
	else if (g_bRobotServer)
	{
		strcopy(out, maxlen, "aot");
	}
	else
	{
		strcopy(out, maxlen, "normal");
	}
}

/** A normal server's map and game mode let an egg hatch (#1125, playerlook.sp too); else `reason` says why. */
bool Egg_ModeAllows(char[] reason, int maxlen)
{
	char path[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH], blocked[512];
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map)); // workshop maps: the name alone
	s_cvEggBlockedMaps.GetString(blocked, sizeof(blocked));
	if (Legends_EggMapBlocked(map, blocked))
	{
		FormatEx(reason, maxlen, "map %s is in titan_legends_egg_blocked_maps", map);
		return false;
	}
	bool running = LibraryExists("titan-modes") && GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available;
	char id[64], allowed[256];
	id[0] = '\0';
	if (running && !TitanMode_GetId(id, sizeof(id)))
	{
		id[0] = '\0';
	}
	g_cvNeutralModes.GetString(allowed, sizeof(allowed));
	if (!Legends_EggModeAllowed(running, id, allowed))
	{
		FormatEx(reason, maxlen, "mode %s is not in titan_legends_normal_modes",
			!running ? "(titan-modes not running)" : id[0] == '\0' ? "(none detected)" : id);
		return false;
	}
	return true;
}

/** Index in g_EggRoster of the legend of `slot`, awake or not (#1974); -1 while this server does not know it. */
int Egg_FindSlot(int slot)
{
	return Legends_EggSlotValid(slot) && g_EggRoster[slot - 1].id[0] != '\0' ? slot - 1 : -1;
}

/** Every egg rule for `client` and `slot`; on Ok `index` is the legend's index in g_EggRoster. */
static TitanLegendsEgg Egg_Check(int client, int slot, bool dryRun, int &index, int &seconds, char[] reason, int maxlen)
{
	reason[0] = '\0';
	index = Egg_FindSlot(slot);
	seconds = client > 0 && IsClientInGame(client) ? Legends_EggCooldownLeft(GetEngineTime(), Egg_LastHatch(client), s_cvEggCooldown.FloatValue) : 0;

	LegendEggGate gate;
	gate.enabled = s_cvEggs.BoolValue;
	gate.storyMap = gate.enabled && !Legends_StoryAllows(g_bStoryMap, false);
	if (gate.storyMap)
	{
		strcopy(reason, maxlen, "a story-boss map (titan_legends_story_maps, #1155)");
	}
	gate.wrongMode = gate.enabled && !gate.storyMap && !g_bRobotServer && !Egg_ModeAllows(reason, maxlen);
	gate.ready = g_bAttrib && client > 0 && IsClientInGame(client) && IsPlayerAlive(client);
	gate.capReached = Legends_ActiveCount() + Neutral_ComingCount() >= Legends_MaxActive();
	gate.cooldownLeft = seconds;
	gate.legendFound = index != -1;
	gate.robotServer = g_bRobotServer;
	gate.hasRobot = true; // Legends_SpawnAt tells the wave and the place
	gate.hasPlace = true;
	TitanLegendsEgg result = Legends_EggRefusal(gate);
	if (result == TitanLegendsEgg_AlreadyAlive)
	{
		Legends_CapReached(reason, maxlen);
	}
	else if (result == TitanLegendsEgg_NotLoaded)
	{
		strcopy(reason, maxlen, g_bAttrib ? "the player is not alive" : "tf2attributes is not loaded");
	}
	else if (result == TitanLegendsEgg_UnknownLegend)
	{
		strcopy(reason, maxlen, "the API never sent this legend here and there is no saved copy");
	}
	if (result != TitanLegendsEgg_Ok)
	{
		return result;
	}
	return Legends_SpawnAt(client, g_EggRoster[index], LEGENDS_ORIGIN_EGG, dryRun, reason, maxlen);
}

/** The server log line of every egg the native saw (`index`: the legend in g_EggRoster, -1 when none). */
static void Egg_Log(int client, int slot, const char[] what, TitanLegendsEgg result, const char[] reason, int index)
{
	char steamId[32], mode[16], name[24], legendId[32];
	strcopy(legendId, sizeof(legendId), "-");
	if (index != -1)
	{
		strcopy(legendId, sizeof(legendId), g_EggRoster[index].id);
	}
	if (client <= 0 || !IsClientInGame(client) || !GetClientAuthId(client, AuthId_SteamID64, steamId, sizeof(steamId)))
	{
		strcopy(steamId, sizeof(steamId), "-");
	}
	Egg_ModeName(mode, sizeof(mode));
	Legends_EggResultName(result, name, sizeof(name));
	// #1125: the map and the titan-modes id, so a hatch on a wrong mode shows in the log
	char path[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH], gameMode[64];
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map));
	strcopy(gameMode, sizeof(gameMode), "-");
	if (LibraryExists("titan-modes") && GetFeatureStatus(FeatureType_Native, "TitanMode_GetId") == FeatureStatus_Available
		&& (!TitanMode_GetId(gameMode, sizeof(gameMode)) || gameMode[0] == '\0'))
	{
		strcopy(gameMode, sizeof(gameMode), "-");
	}
	LogMessage("Legend egg: %s steamid %s slot %d mode %s map %s gamemode %s result %s legend %s%s%s", what, steamId,
		slot, mode, map, gameMode, name, legendId, reason[0] != '\0' ? " reason " : "", reason);
}

public any Native_CanSpawnFromEgg(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int slot = GetNativeCell(2);
	int index, seconds;
	char reason[128];
	TitanLegendsEgg result = Egg_Check(client, slot, true, index, seconds, reason, sizeof(reason));
	SetNativeCellRef(3, seconds);
	if (result != TitanLegendsEgg_Ok)
	{
		Egg_Log(client, slot, "refused", result, reason, index);
	}
	return result;
}

public any Native_SpawnFromEgg(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int slot = GetNativeCell(2);
	int maxlen = GetNativeCell(4);
	int index, seconds;
	char reason[128];
	TitanLegendsEgg result = Egg_Check(client, slot, false, index, seconds, reason, sizeof(reason));
	SetNativeCellRef(5, seconds);
	if (result != TitanLegendsEgg_Ok)
	{
		Egg_Log(client, slot, "refused", result, reason, index);
		return result;
	}
	char title[128];
	Legends_Title(g_EggRoster[index], title, sizeof(title));
	if (maxlen > 0)
	{
		SetNativeString(3, title, maxlen);
	}
	char key[24];
	Egg_Key(client, key, sizeof(key));
	float hatches[2];
	hatches[1] = Egg_LastHatch(client);
	hatches[0] = GetEngineTime();
	s_hEggHatches.SetArray(key, hatches, sizeof(hatches));
	if (!g_bRobotServer)
	{
		Neutral_TagEgg(GetClientUserId(client), slot);
	}
	Egg_Log(client, slot, "hatched", result, "", index);
	return result;
}

/** neutral.sp: the neutral legend of the egg of player `userid` will not come (its bot never joined or spawned). */
void Egg_OnFailed(int userid, int slot)
{
	int client = GetClientOfUserId(userid);
	if (client != 0)
	{
		char key[24];
		Egg_Key(client, key, sizeof(key));
		float hatches[2];
		if (s_hEggHatches.GetArray(key, hatches, sizeof(hatches)))
		{
			hatches[0] = hatches[1];
			s_hEggHatches.SetArray(key, hatches, sizeof(hatches));
		}
	}
	LogMessage("Legend egg: failed userid %d slot %d: the neutral legend's bot never came, the egg goes back", userid, slot);
	if (userid != 0)
	{
		Call_StartForward(s_hEggFailed);
		Call_PushCell(userid);
		Call_PushCell(slot);
		Call_Finish();
	}
}
