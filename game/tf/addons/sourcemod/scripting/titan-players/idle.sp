// titan-players: AFK handling (legacy titan/external/idle.sp). The idle system
// plugin (optional, include/idlesystem.inc) reports idle/return; we tag the
// name "AFK | name" (name_pure.sp), protect the player in the spawn room
// (spawn_protect.sp, from the spawn on: #171) and count `playtime:afk` seconds.
// `!afk` (#116) sets the same state by hand; moving, shooting or `!afk` again
// clears it.
// This is the one AFK state of the server: other plugins read it, and hear of
// every change, through include/titan/afk.inc (#1418). The AFK sprite is drawn by
// titan-effects. In arena modes an AFK player also sits out in spectator
// (arena_afk.sp, #1210). In spectator the clock is in spec_afk.sp (#3174).
// While the server plays for an AFK player
// (titan-autoplay, #1417) the keys are the bot's: they never count as being
// back, and titan-autoplay reports the real return. When it stops for another
// reason the next key of the player counts, because the idle system saw them
// return long ago and does not say it again.

#define AFK_MOVE_BUTTONS (IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT | IN_JUMP | IN_DUCK | IN_ATTACK | IN_ATTACK2)

#define IDLE_HOLD_STEP 5.0      // seconds: a new input this soon after the last one starts no new hold
#define IDLE_SAY_RETURN 0.2     // seconds: idlesystem hears the chat line `!afk` just before the command runs

static bool g_bIdle[MAXPLAYERS + 1];
static bool g_bManualAfk[MAXPLAYERS + 1];
static float g_flManualAfkAt[MAXPLAYERS + 1];
static bool g_bAfterBot[MAXPLAYERS + 1];        // still AFK after the server stopped playing for them (#1417)
static float g_flActiveUntil[MAXPLAYERS + 1];   // used a vote without a key press: active until then (#1408)
static float g_flReturnedAt[MAXPLAYERS + 1];    // idlesystem brought them back from AFK (#4811)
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
	if (client > 0 && client <= MaxClients && Players_IsHuman(client))
	{
		Idle_MarkActive(client); // also before they are AFK: else idlesystem marks them seconds after the vote (#4063)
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
	Idle_Hold(client);
	SpecAfk_OnInput(client, "vote");
	if (g_bIdle[client])
	{
		Idle_SetBack(client);
	}
}

/** They did something that idlesystem does not see: its answer waits. Also for spec_afk.sp. */
void Idle_Hold(int client)
{
	float until = GetEngineTime() + TITAN_AFK_HOLD;
	if (until - g_flActiveUntil[client] < IDLE_HOLD_STEP)
	{
		return; // one timer is enough for somebody who clicks fast
	}
	g_flActiveUntil[client] = until;
	CreateTimer(TITAN_AFK_HOLD + 0.5, Timer_IdleRecheck, GetClientUserId(client));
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
	SpawnProtect_Init();
}

void Idle_OnClientPutInServer(int client)
{
	g_bIdle[client] = false;
	SpawnProtect_Reset(client);
	g_bManualAfk[client] = false;
	g_flActiveUntil[client] = 0.0;
	g_flReturnedAt[client] = 0.0;
	g_bAfterBot[client] = false;
	ArenaAfk_OnClientReset(client);
	SpecAfk_Reset(client);
}

void Idle_OnDisconnect(int client)
{
	g_bIdle[client] = false;
	SpawnProtect_Reset(client);
	g_bManualAfk[client] = false;
	g_flActiveUntil[client] = 0.0;
	g_flReturnedAt[client] = 0.0;
	g_bAfterBot[client] = false;
	ArenaAfk_OnClientReset(client);
	SpecAfk_Reset(client);
}

/**
 * titan-autoplay plays for them. A player who was AFK before the map changed is not marked here yet: only the
 * idle system says so, and it takes the first key of the bot for the player's return. So mark them now.
 * No spawn protection in a fight; god mode from staff or the round end stays (#6429).
 */
public void Titan_OnAutoplayStart(int client)
{
	if (!g_bIdle[client])
	{
		Idle_SetAway(client);
	}
	SpawnProtect_End(client);
}

/** titan-autoplay: the keys are the player's own again. */
public void Titan_OnAutoplayStop(int client)
{
	g_bAfterBot[client] = g_bIdle[client];
}

/** Back from AFK by picking a team in an arena mode (arena_afk.sp). */
void Idle_Return(int client)
{
	if (g_bIdle[client])
	{
		Idle_SetBack(client);
		Idle_Hold(client); // the pick itself is no key: else the next round start takes them for AFK again
		Titan_PrintToChat(client, "Welcome back! You are no longer AFK.");
	}
}

bool Idle_IsIdle(int client)
{
	if (g_bIdle[client])
	{
		return true;
	}
	return g_bIdleSystem && !SpecAfk_Decides(client) && GetEngineTime() >= g_flActiveUntil[client]
		&& IdleSys_IsClientIdle(client);
}

/** Marked AFK by us (spawn_protect.sp). */
bool Idle_IsAway(int client)
{
	return g_bIdle[client];
}

/** Marked AFK with `!afk` (spawn_protect.sp). */
bool Idle_IsManual(int client)
{
	return g_bManualAfk[client];
}

/** Idle system forward (public function; no include needed). */
public void IdleSys_OnClientIdle(int client)
{
	if (!Players_IsHuman(client))
	{
		return;
	}
	if (SpecAfk_Decides(client))
	{
		SpecAfk_OnIdleSystem(client);
		return;
	}
	if (GetEngineTime() < g_flActiveUntil[client])
	{
		return; // they voted a moment ago: Timer_IdleRecheck marks them when they do nothing after it (#4063)
	}
	Idle_SetAway(client);
}

public void IdleSys_OnClientReturn(int client, int time)
{
	// the bot's own keys look like a return to the idle system
	if (Players_IsHuman(client) && !TitanAutoplay_Is(client))
	{
		if (g_bIdle[client])
		{
			g_flReturnedAt[client] = GetEngineTime();
		}
		Idle_SetBack(client);
	}
}

public Action Command_Afk(int client, int args)
{
	if (!Players_IsHuman(client))
	{
		return Plugin_Handled;
	}
	// `!afk` is a chat line too, and idlesystem took it for their return a moment ago: they are back, not away again.
	bool returned = g_flReturnedAt[client] > 0.0 && GetEngineTime() - g_flReturnedAt[client] < IDLE_SAY_RETURN;
	g_flReturnedAt[client] = 0.0;
	if (g_bIdle[client] || returned)
	{
		if (g_bIdle[client])
		{
			Idle_SetBack(client);
		}
		SpecAfk_OnInput(client, "!afk"); // in spectator the time starts again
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

/** A player marked AFK by `!afk`, or left AFK by the bot, comes back on the first movement or shot. */
public void OnPlayerRunCmdPost(int client, int buttons, int impulse, const float vel[3], const float angles[3],
	int weapon, int subtype, int cmdnum, int tickcount, int seed, const int mouse[2])
{
	bool turned = mouse[0] != 0 || mouse[1] != 0;
	SpawnProtect_OnInput(client, buttons, turned);
	SpecAfk_OnKeys(client, buttons, turned);
	if ((buttons & AFK_MOVE_BUTTONS) != 0 && (g_bAfterBot[client]
		|| (g_bManualAfk[client] && GetEngineTime() - g_flManualAfkAt[client] > TITAN_AFK_MANUAL_GRACE))
		&& !TitanAutoplay_Is(client))
	{
		Idle_SetBack(client);
		Titan_PrintToChat(client, "Welcome back! You are no longer AFK.");
	}
}

/** AFK on: name tag, spawn-room protection on normal modes, `playtime:afk`. */
void Idle_SetAway(int client)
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
	SpawnProtect_Try(client);
	ArenaAfk_OnAway(client); // arena modes: sit out in spectator (#1210)
	if (!was)
	{
		Idle_Announce(g_hFwdAway, client);
	}
}

void Idle_SetBack(int client)
{
	bool was = g_bIdle[client];
	g_bIdle[client] = false;
	g_bManualAfk[client] = false;
	g_bAfterBot[client] = false;
	char name[MAX_NAME_LENGTH], full[MAX_NAME_LENGTH];
	GetClientName(client, name, sizeof(name));
	Name_Remembered(client, full, sizeof(full));
	// No tag left: the player took another name while AFK, and keeps it.
	if (Name_Untag(name, sizeof(name), full) && name[0] != '\0')
	{
		SetClientName(client, name);
	}
	SpawnProtect_End(client);
	ArenaAfk_OnBack(client);
	if (was)
	{
		Idle_Announce(g_hFwdBack, client);
	}
}
