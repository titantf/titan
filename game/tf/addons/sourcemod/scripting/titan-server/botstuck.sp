// titan-server: bots that are wedged on a normal map get free (titantf/titan#2301).
//
// On maps with a rough nav mesh a TF2 bot can stand against a prop or a ledge for many minutes, its next path point
// right behind or below it. The game notices and logs it about once a second: "<bot>" stuck (position ...)
// (duration "31.50"). A bot that is stuck for 20 seconds goes back to the place where it last spawned. The game chose
// that place, so it is free and on the bot's own side, and the bot keeps its health, weapons and charge.
//
// From its spawn a bot can walk straight back into the same corner: Medics did, up to 38 times on one map (#4739).
// Wedged again within two minutes at the place it was freed from, it goes next to a living teammate far from there.
//
// Not in MvM (titan-mvm/stuck.sp frees robots there), not on Slender Fortress maps (the spawn is the waiting room of
// those who are out), and never a neutral legend, a guest robot or the farm target. `titan_bots_unstick 0` turns it off.

#define BOTSTUCK_LOG_PER_MAP 30

ConVar g_cvBotStuck;
bool g_bBotStuckMap;                        // this map is not left alone
bool g_bBotStuckSpawn[MAXPLAYERS + 1];      // g_BotStuckSpawn is known
float g_BotStuckSpawn[MAXPLAYERS + 1][3];   // where the bot last spawned
int g_BotStuckAt[MAXPLAYERS + 1];           // GetTime() of the last move
float g_BotStuckPlace[MAXPLAYERS + 1][3];   // where it was wedged then
int g_BotStuckMoved;                        // this map

void BotStuck_Init()
{
	g_cvBotStuck = CreateConVar("titan_bots_unstick", "1", "1 = a bot that the game reports stuck for 20 seconds goes back to where it last spawned (#2301). Never in MvM or Slender Fortress.", _, true, 0.0, true, 1.0);
	HookEvent("player_spawn", BotStuck_OnSpawn);
	AddGameLogHook(BotStuck_OnGameLog);
	LogMessage("Stuck bots on: a bot that is wedged for %.0f seconds goes back to its spawn (#2301), and next to a teammate when it is wedged there again (#4739)", BOTSTUCK_SECONDS);
}

void BotStuck_OnMapStart()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	g_bBotStuckMap = StrContains(map, "slender_", false) == -1 && StrContains(map, "sf2_", false) == -1;
	g_BotStuckMoved = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		BotStuck_OnClientDisconnect(client);
	}
}

void BotStuck_OnMapEnd()
{
	if (g_BotStuckMoved > 0)
	{
		LogMessage("Stuck bots: %d moves on this map (#2301)", g_BotStuckMoved);
	}
	g_BotStuckMoved = 0;
}

void BotStuck_OnClientDisconnect(int client)
{
	g_bBotStuckSpawn[client] = false;
	g_BotStuckAt[client] = 0;
}

/** A living bot of the game on a team that nobody else moves. */
static bool BotStuck_IsBot(int client)
{
	return client > 0 && IsClientInGame(client) && IsFakeClient(client)
		&& !IsClientSourceTV(client) && !IsClientReplay(client)
		&& IsPlayerAlive(client) && GetClientTeam(client) >= view_as<int>(TFTeam_Red)
		&& !FarmTarget_Is(client)
		&& (GetFeatureStatus(FeatureType_Native, "TitanLegends_IsNeutral") != FeatureStatus_Available
			|| !TitanLegends_IsNeutral(client));
}

public void BotStuck_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	if (BotStuck_IsBot(GetClientOfUserId(userid)))
	{
		// Next frame: the game and botred.sp have put the bot in its place.
		RequestFrame(BotStuck_SaveSpawn, userid);
	}
}

public void BotStuck_SaveSpawn(int userid)
{
	int client = GetClientOfUserId(userid);
	if (BotStuck_IsBot(client))
	{
		GetClientAbsOrigin(client, g_BotStuckSpawn[client]);
		g_bBotStuckSpawn[client] = true;
	}
}

public Action BotStuck_OnGameLog(const char[] message)
{
	int userid;
	float seconds;
	if (g_bBotStuckMap && g_cvBotStuck.BoolValue && BotStuck_Read(message, userid, seconds) && seconds >= BOTSTUCK_SECONDS)
	{
		// Next frame: the line comes from the middle of the bot's own movement.
		DataPack pack = new DataPack();
		pack.WriteCell(userid);
		pack.WriteFloat(seconds);
		RequestFrame(BotStuck_Move, pack);
	}
	return Plugin_Continue;
}

public void BotStuck_Move(DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	float seconds = pack.ReadFloat();
	delete pack;
	if (!BotStuck_IsBot(client) || !g_bBotStuckSpawn[client] || Titan_IsMvM())
	{
		return;
	}
	float pos[3];
	GetClientAbsOrigin(client, pos);
	int since = GetTime() - g_BotStuckAt[client];
	if (!BotStuck_ShouldMove(seconds, since, GetVectorDistance(pos, g_BotStuckSpawn[client])))
	{
		return;
	}
	int mate = BotStuck_IsRepeat(since, GetVectorDistance(pos, g_BotStuckPlace[client])) ? BotStuck_PickTeammate(client, pos) : 0;
	float place[3];
	place = g_BotStuckSpawn[client];
	if (mate != 0)
	{
		GetClientAbsOrigin(mate, place);
	}
	g_BotStuckAt[client] = GetTime();
	g_BotStuckPlace[client] = pos;
	g_BotStuckMoved++;
	TeleportEntity(client, place, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
	if (g_BotStuckMoved <= BOTSTUCK_LOG_PER_MAP)
	{
		LogMessage("Stuck bots: a %s bot stood wedged at %.0f %.0f %.0f for %.0f s, %s",
			GetClientTeam(client) == view_as<int>(TFTeam_Red) ? "RED" : "BLU", pos[0], pos[1], pos[2], seconds,
			mate != 0 ? "again, now next to a teammate (#4739)" : "back to its spawn (#2301)");
	}
}

/**
 * A random living teammate far from `pos` whose place has room for the bot: on the ground, not ducking, not
 * smaller than the bot, and not a bot that was wedged itself a moment ago. 0 = none.
 */
static int BotStuck_PickTeammate(int client, const float pos[3])
{
	int mates[MAXPLAYERS + 1];
	int count = 0;
	float scale = GetEntPropFloat(client, Prop_Send, "m_flModelScale");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !IsClientInGame(i) || !IsPlayerAlive(i) || GetClientTeam(i) != GetClientTeam(client)
			|| GetEntityMoveType(i) != MOVETYPE_WALK
			|| (GetEntityFlags(i) & (FL_ONGROUND | FL_DUCKING)) != FL_ONGROUND
			|| GetEntPropFloat(i, Prop_Send, "m_flModelScale") < scale - 0.01
			|| GetTime() - g_BotStuckAt[i] <= BOTSTUCK_REPEAT)
		{
			continue;
		}
		float origin[3];
		GetClientAbsOrigin(i, origin);
		if (GetVectorDistance(origin, pos) >= BOTSTUCK_AWAY)
		{
			mates[count++] = i;
		}
	}
	return count > 0 ? mates[GetRandomInt(0, count - 1)] : 0;
}
