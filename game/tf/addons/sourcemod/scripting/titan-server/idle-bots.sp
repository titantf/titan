// titan-server: the bots of the idle server (titantf/titan#1530).
// idle.sp fills the match to 8 with TF2's own bots; one leaves for each player who joins a team, and an
// empty server has none. While `titan_idle` is 1 this file adds what those bots need:
//   - they leave AFK players alone: a bot does not see one as an enemy (a detour on CTFBotVision::IsIgnored),
//     a bot's sentry does not aim at one (CObjectSentrygun::ValidTargetPlayer), and a stray hit does nothing.
//     Players can still fight AFK players. A player who comes back is an enemy again at once.
//   - they fight: a map with flags made them carry the flag all day and leave each other alone, so a bot is told
//     there is none to fetch (CTFBot::GetFlagToFetch). Players can still take the flag;
//   - they get out of a closed spawn room: on achievement_engineer the only way out is a teleport at the
//     spawn point, which a navigation mesh cannot show, so a new bot goes through it by itself;
//   - they do not stay stuck: a mesh is made as if every door is open, so a bot can run into the door of a room
//     that a player locked from the inside. A bot that gets nowhere spawns again.
// The log says how many players and bots there are each time that changes.
// Bots need maps/<map>.nav made for this build of the map, and a map without it gets no bots: .github/workflows/nav-mesh.yml makes one and tries these rules on it.

#include <dhooks>

/** A spawn room's teleport is at most this far from the spawn point (77 units on achievement_engineer). */
#define IDLE_BOTS_EXIT 128.0

/** Seconds between two looks at the number of players and bots. */
#define IDLE_BOTS_COUNT_EVERY 5.0

/** A bot that stays this close to one place for this many looks is stuck (30 seconds). */
#define IDLE_BOTS_STUCK_UNITS 250.0
#define IDLE_BOTS_STUCK_LOOKS 6

/** What a bot holds down to walk somewhere. */
#define IDLE_BOTS_WALKS (IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT)

static DynamicDetour s_hBotIgnores;
static DynamicDetour s_hSentryTarget;
static DynamicDetour s_hBotFlag;
static Handle s_hBotsCount;
static bool s_bIdleBotsOn;
static int s_IdleBotsSeen;   // the last count in the log, packed
static float s_IdleBotPlace[MAXPLAYERS + 1][3];   // where the bot was when it last got somewhere
static int s_IdleBotLooks[MAXPLAYERS + 1];        // looks since then

void IdleBots_Init()
{
	HookEvent("player_spawn", Event_IdleBotSpawn);
}

/** Where a mesh file keeps the size of the map file it was made for: after its magic, version and sub-version. */
#define IDLE_BOTS_NAV_SIZE_AT 12

/**
 * Without a mesh bots stand still in their spawn room, so idle.sp asks for none. The same with a mesh that was made for
 * another build of the map (titantf/titan#3236): the game only warns about it. Such a mesh can also be inside the map file.
 * Like the game, this looks beside the map first: "GAME" alone would find the one inside before ours (titantf/titan#3577).
 */
bool IdleBots_HasMesh()
{
	char map[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	Format(path, sizeof(path), "maps/%s.nav", map);
	File nav = OpenFile(path, "rb", true, "MOD");
	if (nav == null)
	{
		nav = OpenFile(path, "rb", true);
	}
	if (nav == null)
	{
		return false;
	}
	int madeFor;
	bool read = nav.Seek(IDLE_BOTS_NAV_SIZE_AT, SEEK_SET) && nav.ReadInt32(madeFor);
	delete nav;
	Format(path, sizeof(path), "maps/%s.bsp", map);
	int size = FileSize(path, true);
	if (read && madeFor == size)
	{
		return true;
	}
	LogMessage("Idle bots: the mesh of %s is for a map file of %d bytes and this one has %d, so it is not used", map, madeFor, size);
	return false;
}

/** Called by idle.sp when the idle settings go on (on every map with a mesh) and off. */
void IdleBots_Set(bool on)
{
	if (on == s_bIdleBotsOn)
	{
		return;
	}
	s_bIdleBotsOn = on;
	s_IdleBotsSeen = 0;
	if (on)
	{
		IdleBots_LoadDetours();
		s_hBotsCount = CreateTimer(IDLE_BOTS_COUNT_EVERY, Timer_IdleBotsCount, _, TIMER_REPEAT);
	}
	else
	{
		delete s_hBotsCount;
	}
	// Only on an idle server: other servers ask both questions thousands of times a second.
	bool done = IdleBots_Detour(s_hBotIgnores, IdleBots_IsIgnored, on);
	done = IdleBots_Detour(s_hSentryTarget, IdleBots_ValidTargetPlayer, on) && done;
	if (!IdleBots_Detour(s_hBotFlag, IdleBots_GetFlagToFetch, on))
	{
		LogError("Idle bots: the flag detour is missing (gamedata tf2.titan.txt): bots carry the flag instead of fighting (#1530)");
	}
	if (!done)
	{
		LogError("Idle bots: a detour is missing (gamedata tf2.titan.txt): bots still cannot hurt AFK players, but they aim at them (#1530)");
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client))
		{
			continue;
		}
		if (on)
		{
			IdleBots_OnClientPutInServer(client);
		}
		else
		{
			SDKUnhook(client, SDKHook_OnTakeDamage, IdleBots_OnTakeDamage);
		}
	}
}

void IdleBots_OnClientPutInServer(int client)
{
	if (s_bIdleBotsOn)
	{
		SDKUnhook(client, SDKHook_OnTakeDamage, IdleBots_OnTakeDamage);
		SDKHook(client, SDKHook_OnTakeDamage, IdleBots_OnTakeDamage);
	}
}

static void IdleBots_LoadDetours()
{
	if (s_hBotIgnores != null && s_hSentryTarget != null && s_hBotFlag != null)
	{
		return;
	}
	GameData conf = new GameData("tf2.titan");
	if (conf == null)
	{
		return;
	}
	if (s_hBotIgnores == null)
	{
		s_hBotIgnores = DynamicDetour.FromConf(conf, "CTFBotVision::IsIgnored");
	}
	if (s_hSentryTarget == null)
	{
		s_hSentryTarget = DynamicDetour.FromConf(conf, "CObjectSentrygun::ValidTargetPlayer");
	}
	if (s_hBotFlag == null)
	{
		s_hBotFlag = DynamicDetour.FromConf(conf, "CTFBot::GetFlagToFetch");
	}
	delete conf;
}

static bool IdleBots_Detour(DynamicDetour detour, DHookCallback callback, bool on)
{
	if (detour == null)
	{
		return !on;
	}
	return on ? detour.Enable(Hook_Pre, callback) : detour.Disable(Hook_Pre, callback);
}

/** An AFK player or the farm target, whom the bots leave alone. */
bool IdleBots_Spares(int client)
{
	if (FarmTarget_Is(client))
	{
		return true;
	}
#if defined TITAN_LIVETEST
	// The workflow has no players: this bot stands in for one who is AFK.
	char name[MAX_NAME_LENGTH];
	if (client > 0 && client <= MaxClients && IsClientInGame(client) && GetClientName(client, name, sizeof(name))
		&& StrContains(name, "AFK dummy") != -1)
	{
		return true;
	}
#endif
	return TitanAfk_Is(client);
}

/** Bots ask this about everyone they see and about the enemy they are fighting. */
public MRESReturn IdleBots_IsIgnored(Address vision, DHookReturn ret, DHookParam params)
{
	if (params.IsNull(1) || !IdleBots_Spares(params.Get(1)))
	{
		return MRES_Ignored;
	}
	ret.Value = true;
	return MRES_Supercede;
}

/** Sentries ask this about every player in range, on each look for a target. A player's own sentry shoots anyone. */
public MRESReturn IdleBots_ValidTargetPlayer(int sentry, DHookReturn ret, DHookParam params)
{
	if (params.IsNull(1) || !IdleBots_Spares(params.Get(1)))
	{
		return MRES_Ignored;
	}
	int builder = GetEntPropEnt(sentry, Prop_Send, "m_hBuilder");
	if (builder < 1 || builder > MaxClients || !IsFakeClient(builder))
	{
		return MRES_Ignored;
	}
	ret.Value = false;
	return MRES_Supercede;
}

/** With no flag to fetch a bot looks for enemies. One that walked into a flag still brings it home. */
public MRESReturn IdleBots_GetFlagToFetch(int bot, DHookReturn ret)
{
	if (GetEntPropEnt(bot, Prop_Send, "m_hItem") != -1)
	{
		return MRES_Ignored;
	}
	ret.Value = -1;
	return MRES_Supercede;
}

/** A rocket for somebody else can still hit an AFK player. */
public Action IdleBots_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (attacker < 1 || attacker > MaxClients || attacker == victim || !IsClientInGame(attacker)
		|| !IsFakeClient(attacker) || !IdleBots_Spares(victim))
	{
		return Plugin_Continue;
	}
	return Plugin_Handled;
}

public void Event_IdleBotSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (s_bIdleBotsOn)
	{
		s_IdleBotLooks[GetClientOfUserId(event.GetInt("userid"))] = 0;
		RequestFrame(IdleBots_LeaveSpawn, event.GetInt("userid"));
	}
}

/** Through the teleport next to the spawn point, if the map has one there. */
public void IdleBots_LeaveSpawn(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client < 1 || !IsClientInGame(client) || !IsFakeClient(client) || !IsPlayerAlive(client))
	{
		return;
	}
	float pos[3], origin[3], best = IDLE_BOTS_EXIT;
	GetClientAbsOrigin(client, pos);
	int door = -1, entity = -1;
	while ((entity = FindEntityByClassname(entity, "trigger_teleport")) != -1)
	{
		GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
		float distance = GetVectorDistance(pos, origin);
		if (distance < best && !GetEntProp(entity, Prop_Data, "m_bDisabled"))
		{
			best = distance;
			door = entity;
		}
	}
	if (door == -1)
	{
		return;
	}
	char target[64], targetname[64];
	GetEntPropString(door, Prop_Data, "m_target", target, sizeof(target));
	if (target[0] == '\0')
	{
		return;
	}
	entity = -1;
	while ((entity = FindEntityByClassname(entity, "info_*")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", targetname, sizeof(targetname));
		if (StrEqual(target, targetname, false))
		{
			float angles[3];
			GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", origin);
			GetEntPropVector(entity, Prop_Data, "m_angAbsRotation", angles);
			TeleportEntity(client, origin, angles, NULL_VECTOR);
			return;
		}
	}
}

/** Engineers and Snipers stay in one place on purpose, but then they stand still: one that keeps walking is stuck. */
static void IdleBots_Unstick(int bot)
{
	TFClassType class = TF2_GetPlayerClass(bot);
	bool stays = (class == TFClass_Engineer || class == TFClass_Sniper) && !(GetClientButtons(bot) & IDLE_BOTS_WALKS);
	if (!IsPlayerAlive(bot) || stays || IdleBots_Spares(bot))
	{
		s_IdleBotLooks[bot] = 0;
		return;
	}
	float pos[3];
	GetClientAbsOrigin(bot, pos);
	if (s_IdleBotLooks[bot] == 0 || GetVectorDistance(pos, s_IdleBotPlace[bot]) > IDLE_BOTS_STUCK_UNITS)
	{
		s_IdleBotPlace[bot] = pos;
		s_IdleBotLooks[bot] = 1;
		return;
	}
	if (++s_IdleBotLooks[bot] > IDLE_BOTS_STUCK_LOOKS)
	{
		LogMessage("Idle bots: %N got nowhere at %.0f %.0f %.0f and spawns again", bot, pos[0], pos[1], pos[2]);
		TF2_RespawnPlayer(bot);
	}
}

public Action Timer_IdleBotsCount(Handle timer)
{
	int players, bots, red, blue;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || IsClientSourceTV(client) || IsClientReplay(client))
		{
			continue;
		}
		TFTeam team = TF2_GetClientTeam(client);
		if (FarmTarget_Is(client))
		{
			continue;
		}
		if (!IsFakeClient(client))
		{
			players++;
		}
		else if (team == TFTeam_Red)
		{
			bots++;
			red++;
		}
		else if (team == TFTeam_Blue)
		{
			bots++;
			blue++;
		}
		if (IsFakeClient(client) && (team == TFTeam_Red || team == TFTeam_Blue))
		{
			IdleBots_Unstick(client);
		}
	}
#if defined TITAN_LIVETEST
	IdleName_Tick(1); // the workflow has no players
	FarmTarget_Tick(1);
#else
	IdleName_Tick(players);
	FarmTarget_Tick(players);
#endif
	int seen = players << 16 | red << 8 | blue;
	if (seen != s_IdleBotsSeen)
	{
		s_IdleBotsSeen = seen;
		LogMessage("Idle bots: %d players, %d bots (%d RED, %d BLU)", players, bots, red, blue);
	}
	return Plugin_Continue;
}
