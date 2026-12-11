// titan-players: AFK handling (legacy titan/external/idle.sp). The idle system
// plugin (optional, include/idlesystem.inc) reports idle/return; we tag the
// name "AFK | name", make the player invulnerable while idle in a spawn room
// on normal game modes, and count `playtime:afk` seconds.
// The AFK emote sprite of the legacy code belonged to the cosmetic effects
// (Store_CreateEmote, items domain) and is not drawn here.

#define AFK_PREFIX "AFK | "

static bool g_bIdle[MAXPLAYERS + 1];
static bool g_bInSpawn[MAXPLAYERS + 1];

void Idle_Init()
{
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
}

void Idle_OnDisconnect(int client)
{
	g_bIdle[client] = false;
	g_bInSpawn[client] = false;
}

bool Idle_IsIdle(int client)
{
	if (g_bIdle[client])
	{
		return true;
	}
	return g_bIdleSystem && IdleSys_IsClientIdle(client);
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

public void Event_IdleSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && g_bIdle[client] && g_bInSpawn[client] && Players_IsNormalMode())
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 0, 1);
	}
}

/** Idle system forward (public function; no include needed). */
public void IdleSys_OnClientIdle(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	g_bIdle[client] = true;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	if (StrContains(name, AFK_PREFIX) != 0)
	{
		Format(name, sizeof(name), "%s%s", AFK_PREFIX, name);
		SetClientName(client, name);
	}
	if (g_bInSpawn[client] && Players_IsNormalMode() && IsPlayerAlive(client))
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 0, 1);
	}
}

public void IdleSys_OnClientReturn(int client, int time)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	g_bIdle[client] = false;
	char name[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	if (ReplaceString(name, sizeof(name), AFK_PREFIX, "") > 0)
	{
		SetClientName(client, name);
	}
	if (IsPlayerAlive(client))
	{
		SetEntProp(client, Prop_Data, "m_takedamage", 2, 1);
	}
}
