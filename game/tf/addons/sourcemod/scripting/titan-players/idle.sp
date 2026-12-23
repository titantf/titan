// titan-players: AFK handling (legacy titan/external/idle.sp). The idle system
// plugin (optional, include/idlesystem.inc) reports idle/return; we tag the
// name "AFK | name" (name_pure.sp), make the player invulnerable while idle in a spawn room
// on normal game modes (not on achievement maps or an idle server, #1530), and count `playtime:afk` seconds. `!afk` (#116) sets
// the same state by hand; moving, shooting or `!afk` again clears it.
// This is the one AFK state of the server: other plugins read it, and hear of
// every change, through include/titan/afk.inc (#1418). The AFK sprite is drawn by
// titan-effects. In arena modes an AFK player also sits out in spectator
// (arena_afk.sp, #1210). While the server plays for an AFK player
// (titan-autoplay, #1417) the keys are the bot's: they never count as being
// back, and titan-autoplay reports the real return.

#define AFK_MOVE_BUTTONS (IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT | IN_JUMP | IN_DUCK | IN_ATTACK | IN_ATTACK2)

static bool g_bIdle[MAXPLAYERS + 1];
static bool g_bInSpawn[MAXPLAYERS + 1];
static bool g_bManualAfk[MAXPLAYERS + 1];
static float g_flManualAfkAt[MAXPLAYERS + 1];
static float g_flActiveUntil[MAXPLAYERS + 1];   // used a vote without a key press: active until then (#1408)
static GlobalForward g_hFwdAway;
static GlobalForward g_hFwdBack;

/** The shared AFK state (include/titan/afk.inc, #1408, #1418). */
void Idle_CreateNatives()
{
	CreateNative("Titan_IsClientAfk", Native_IsClientAfk);
	CreateNative("Titan_GetManualAfkTime", Native_GetManualAfkTime);
	CreateNative("Titan_SetClientActive", Native_SetClientActive);
	g_hFwdAway = new GlobalForward("Titan_OnClientAfk", ET_Ignore, Param_Cell);
	g_hFwdBack = new GlobalForward("Titan_OnClientBack", ET_Ignore, Param_Cell);
	RegPluginLibrary("titan-afk");
}

public any Native_IsClientAfk(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client > 0 && client <= MaxClients && Players_IsHuman(client) && Idle_IsIdle(client);
}

public any Native_GetManualAfkTime(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !Players_IsHuman(client) || !g_bManualAfk[client])
	{
		return -1.0;
	}
	return GetEngineTime() - g_flManualAfkAt[client];
}

public any Native_SetClientActive(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client > 0 && client <= MaxClients && Players_IsHuman(client) && Idle_IsIdle(client))
	{
		Idle_MarkActive(client);
	}
	return 0;
}

/** Voting is being there. idlesystem only sees keys, so its answer waits TITAN_AFK_HOLD seconds. */
static void Idle_MarkActive(int client)
{
	if (g_bManualAfk[client] && GetEngineTime() - g_flManualAfkAt[client] <= TITAN_AFK_MANUAL_GRACE)
	{
		return; // `!afk` picked in a menu a moment ago
	}
	g_flActiveUntil[client] = GetEngineTime() + TITAN_AFK_HOLD;
	CreateTimer(TITAN_AFK_HOLD + 0.5, Timer_IdleRecheck, GetClientUserId(client));
	if (g_bIdle[client])
	{
		Idle_SetBack(client);
	}
}

public Action Timer_IdleRecheck(Handle timer, any userid)
{
	int client = GetClientOfUserId(userid);
	if (client > 0 && Players_IsHuman(client) && !g_bIdle[client] && Idle_IsIdle(client))
	{
		Idle_SetAway(client);
	}
	return Plugin_Stop;
}

static void Idle_Announce(GlobalForward fwd, int client)
{
	Call_StartForward(fwd);
	Call_PushCell(client);
	Call_Finish();
}

void Idle_Init()
{
	RegConsoleCmd("sm_afk", Command_Afk, "Mark yourself AFK, or back again.");
	HookEvent("player_spawn", Event_IdleSpawn, EventHookMode_Post);
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "func_respawnroom")) != -1)
	{
		Idle_HookSpawnRoom(entity);
	}
}

void Idle_OnClientPutInServer(int client)
{
	g_bIdle[client] = false;
	g_bInSpawn[client] = false;
	g_bManualAfk[client] = false;
	g_flActiveUntil[client] = 0.0;
	ArenaAfk_OnClientReset(client);
}

void Idle_OnDisconnect(int client)
{
	g_bIdle[client] = false;
	g_bInSpawn[client] = false;
	g_bManualAfk[client] = false;
	g_flActiveUntil[client] = 0.0;
	ArenaAfk_OnClientReset(client);
}

/** Back from AFK by picking a team in an arena mode (arena_afk.sp). */
void Idle_Return(int client)
{
	if (g_bIdle[client])
	{
		Idle_SetBack(client);
		Titan_PrintToChat(client, "Welcome back! You are no longer AFK.");
	}
}

bool Idle_IsIdle(int client)
{
	if (g_bIdle[client])
	{
		return true;
	}
	return g_bIdleSystem && GetEngineTime() >= g_flActiveUntil[client] && IdleSys_IsClientIdle(client);
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "func_respawnroom"))
	{
		SDKHook(entity, SDKHook_SpawnPost, Hook_SpawnRoomSpawned);
	}
}

public void Hook_SpawnRoomSpawned(int entity)
{
	Idle_HookSpawnRoom(entity);
}

static void Idle_HookSpawnRoom(int entity)
{
	SDKHook(entity, SDKHook_StartTouchPost, Hook_SpawnRoomEnter);
	SDKHook(entity, SDKHook_EndTouchPost, Hook_SpawnRoomLeave);
}

public void Hook_SpawnRoomEnter(int entity, int other)
{
	if (other > 0 && other <= MaxClients)
	{
		g_bInSpawn[other] = true;
	}
}

public void Hook_SpawnRoomLeave(int entity, int other)
{
	if (other > 0 && other <= MaxClients)
	{
		g_bInSpawn[other] = false;
	}
}

/** Achievement maps and idle servers (`titan_idle 1`) are for fighting and farming: no AFK protection there (#1530). */
static bool Idle_MapProtects()
{
	ConVar idle = FindConVar("titan_idle");
	if (idle != null && idle.BoolValue)
	{
		return false;
	}
	char map[PLATFORM_MAX_PATH], title[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	GetMapDisplayName(map, title, sizeof(title)); // a workshop map without its folder and number
	return StrContains(title, "achievement_", false) != 0;
}

/** An AFK player in the spawn room takes no damage, on normal modes and maps. */
static void Idle_Protect(int client)
{
	if (g_bInSpawn[client] && Players_IsNormalMode() && !TitanAutoplay_Is(client) && Idle_MapProtects())
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 0, 1);
	}
}

public void Event_IdleSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_bIdle[client])
	{
		Idle_Protect(client);
	}
}

/** Idle system forward (public function; no include needed). */
public void IdleSys_OnClientIdle(int client)
{
	if (Players_IsHuman(client))
	{
		Idle_SetAway(client);
	}
}

public void IdleSys_OnClientReturn(int client, int time)
{
	// the bot's own keys look like a return to the idle system
	if (Players_IsHuman(client) && !TitanAutoplay_Is(client))
	{
		Idle_SetBack(client);
	}
}

public Action Command_Afk(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (g_bIdle[client])
	{
		Idle_SetBack(client);
		Titan_PrintToChat(client, "Welcome back! You are no longer AFK.");
		return Plugin_Handled;
	}
	// Before the away forward: whoever hears it can ask whether it was by hand.
	g_bManualAfk[client] = true;
	g_flManualAfkAt[client] = GetEngineTime();
	Idle_SetAway(client);
	Titan_PrintToChat(client, "You are now AFK. Move or type !afk again to come back.");
	return Plugin_Handled;
}

/** A player marked AFK by `!afk` comes back on the first movement or shot. */
public void OnPlayerRunCmdPost(int client, int buttons)
{
	if (g_bManualAfk[client] && (buttons & AFK_MOVE_BUTTONS) != 0
		&& GetEngineTime() - g_flManualAfkAt[client] > TITAN_AFK_MANUAL_GRACE
		&& !TitanAutoplay_Is(client))
	{
		Idle_SetBack(client);
		Titan_PrintToChat(client, "Welcome back! You are no longer AFK.");
	}
}

/** AFK on: name tag, spawn-room protection on normal modes, `playtime:afk`. */
static void Idle_SetAway(int client)
{
	bool was = g_bIdle[client];
	g_bIdle[client] = true;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	if (!Name_HasTag(name))
	{
		// Before SetClientName: the chat line and the name event come from inside it.
		Name_Remember(client, name);
		char tagged[MAX_NAME_LENGTH];
		Name_Tag(name, tagged, sizeof(tagged));
		SetClientName(client, tagged);
	}
	if (IsPlayerAlive(client))
	{
		Idle_Protect(client);
	}
	ArenaAfk_OnAway(client); // arena modes: sit out in spectator (#1210)
	if (!was)
	{
		Idle_Announce(g_hFwdAway, client);
	}
}

static void Idle_SetBack(int client)
{
	bool was = g_bIdle[client];
	g_bIdle[client] = false;
	g_bManualAfk[client] = false;
	char name[MAX_NAME_LENGTH], full[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	Name_Remembered(client, full, sizeof(full));
	// No tag left: the player took another name while AFK, and keeps it.
	if (Name_Untag(name, sizeof(name), full) && name[0] != '\0')
	{
		SetClientName(client, name);
	}
	if (IsPlayerAlive(client))
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 2, 1);
	}
	ArenaAfk_OnBack(client);
	if (was)
	{
		Idle_Announce(g_hFwdBack, client);
	}
}
