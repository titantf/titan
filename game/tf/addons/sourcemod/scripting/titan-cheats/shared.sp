// titan-cheats: shared effects. Every player on the server gets the same
// effect at once (legacy `cheatcode.shared`), so nobody gains an edge:
// - Moonwalk: sv_gravity 400;
// - Big Heads: every player's head scale 2.0 (kept each frame, like the
//   inflatable head consumable);
// - Tiny Town: every player of normal size gets model scale 0.6 (a Giant or a
//   giant robot keeps its size, #6498) through the engine's own
//   SetModelScale input, so the movement hull shrinks with the model; at the
//   end a player grows back only where the full-size hull fits, else on the
//   next tick that it fits or at the next spawn;
// - Party Mode: tf_birthday 1.
// Every convar gets back the value it had before the code started: at the
// end, at map end (the code is applied again after the next map's configs
// ran) and when the plugin unloads.

#define CHEAT_GRAVITY "400"
#define CHEAT_HEAD_SCALE 2.0
#define CHEAT_TINY_SCALE 0.6

bool g_bSharedApplied;
bool g_bScaled[MAXPLAYERS + 1];

/** A convar a shared code changed and the value to give back. */
enum struct SavedConVar
{
	bool saved;
	char value[32];
}

SavedConVar g_Gravity;
SavedConVar g_Birthday;

void Shared_ResetClient(int client)
{
	g_bScaled[client] = false;
}

static void Shared_SetConVar(const char[] name, const char[] value, SavedConVar saved)
{
	ConVar cv = FindConVar(name);
	if (cv == null)
	{
		return;
	}
	if (!saved.saved)
	{
		cv.GetString(saved.value, sizeof(saved.value));
		saved.saved = true;
	}
	cv.SetString(value, true);
}

static void Shared_RestoreConVar(const char[] name, SavedConVar saved)
{
	if (!saved.saved)
	{
		return;
	}
	ConVar cv = FindConVar(name);
	if (cv != null)
	{
		cv.SetString(saved.value, true);
	}
	saved.saved = false;
	saved.value[0] = '\0';
}

/** Start (or extend) the server's shared code. `by` is plugin text or a sanitised name. */
void Shared_Start(int cheat, int until, const char[] by)
{
	if (g_iShared != CHEAT_NONE && g_iShared != cheat)
	{
		Shared_Unapply();
	}
	g_iShared = cheat;
	g_iSharedUntil = until;
	strcopy(g_sSharedBy, sizeof(g_sSharedBy), by);
	g_iCooldownUntil = until + CHEAT_SHARED_COOLDOWN;
	if (!g_bSharedApplied)
	{
		Shared_Apply();
	}
}

/** The shared code ran out: effect off, the 600 s pause starts. */
void Shared_End()
{
	if (g_iShared == CHEAT_NONE)
	{
		return;
	}
	Shared_Unapply();
	Titan_PrintPlainAll("The shared cheat code %s has ended.", g_sCheatNames[g_iShared]);
	g_iShared = CHEAT_NONE;
	g_iSharedUntil = 0;
	g_sSharedBy[0] = '\0';
}

/** Switch the effect of the current shared code on (also after a map change). */
void Shared_Apply()
{
	if (g_iShared == CHEAT_NONE)
	{
		return;
	}
	g_bSharedApplied = true;
	switch (g_iShared)
	{
		case Cheat_Moonwalk:
		{
			Shared_SetConVar("sv_gravity", CHEAT_GRAVITY, g_Gravity);
		}
		case Cheat_TinyTown:
		{
			for (int client = 1; client <= MaxClients; client++)
			{
				if (IsClientInGame(client) && IsPlayerAlive(client))
				{
					Shared_Shrink(client);
				}
			}
		}
		case Cheat_Party:
		{
			Shared_SetConVar("tf_birthday", "1", g_Birthday);
		}
	}
	// Big Heads is kept by Shared_OnGameFrame while g_bSharedApplied is set.
}

/** Switch the shared effect off and give every convar back (state is kept for a reapply). */
void Shared_Unapply()
{
	g_bSharedApplied = false;
	Shared_RestoreConVar("sv_gravity", g_Gravity);
	Shared_RestoreConVar("tf_birthday", g_Birthday);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bScaled[client] && IsClientInGame(client) && IsPlayerAlive(client))
		{
			Shared_TryGrow(client);
		}
	}
	// Big Heads: the engine sets the head scale back on its own once the frame hook stops.
}

static void Shared_SetScale(int client, float scale)
{
	char value[24];
	FormatEx(value, sizeof(value), "%.2f 0", scale);
	SetVariantString(value);
	AcceptEntityInput(client, "SetModelScale");
}

static bool Shared_IsSize(int client, float scale)
{
	return FloatAbs(GetEntPropFloat(client, Prop_Send, "m_flModelScale") - scale) < 0.01;
}

/** Only who has the normal size: another size is from an item, a mode or the mission, which also takes it away. */
static void Shared_Shrink(int client)
{
	if (Shared_IsSize(client, 1.0))
	{
		Shared_SetScale(client, CHEAT_TINY_SCALE);
		g_bScaled[client] = true;
	}
	else if (Shared_IsSize(client, CHEAT_TINY_SCALE))
	{
		g_bScaled[client] = true;
	}
}

/** Full size for who is still tiny. Something else may have set another size since: that one stays. */
static void Shared_Grow(int client)
{
	if (Shared_IsSize(client, CHEAT_TINY_SCALE))
	{
		Shared_SetScale(client, 1.0);
	}
	g_bScaled[client] = false;
}

public bool Trace_CheatHullFilter(int entity, int contentsMask, any self)
{
	return entity != self;
}

/** Back to full size only where the full-size hull fits (never inside a wall). */
static void Shared_TryGrow(int client)
{
	if (!Shared_IsSize(client, CHEAT_TINY_SCALE))
	{
		g_bScaled[client] = false;
		return;
	}
	float origin[3], mins[3], maxs[3];
	GetClientAbsOrigin(client, origin);
	GetClientMins(client, mins);
	GetClientMaxs(client, maxs);
	float factor = 1.0 / CHEAT_TINY_SCALE;
	ScaleVector(mins, factor);
	ScaleVector(maxs, factor);
	TR_TraceHullFilter(origin, origin, mins, maxs, MASK_PLAYERSOLID, Trace_CheatHullFilter, client);
	if (TR_DidHit())
	{
		return; // stays small, Shared_Tick tries again
	}
	Shared_Grow(client);
}

/** Plugin end: nobody may stay small once the plugin that would grow them back is gone. */
void Shared_ForceFullSize()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bScaled[client] && IsClientInGame(client))
		{
			Shared_Grow(client);
		}
		g_bScaled[client] = false;
	}
}

/** Spawn: Tiny Town shrinks the new body; a player still small after the code grows back here. */
void Shared_OnSpawn(int client)
{
	if (g_bSharedApplied && g_iShared == Cheat_TinyTown)
	{
		g_bScaled[client] = false;
		Shared_Shrink(client);
	}
	else if (g_bScaled[client])
	{
		Shared_Grow(client);
	}
}

/** Party Mode: the holiday calendar (titan-seasonal) sets the convar again when the server data or a map loads. */
static void Shared_KeepParty()
{
	if (!g_bSharedApplied || g_iShared != Cheat_Party)
	{
		return;
	}
	ConVar birthday = FindConVar("tf_birthday");
	if (birthday != null && !birthday.BoolValue)
	{
		Shared_SetConVar("tf_birthday", "1", g_Birthday);
	}
}

/**
 * Per tick: Party Mode stays on, Tiny Town shrinks who is back to normal size (their
 * Giant item wore off), and players left small by it try to grow back.
 */
void Shared_Tick()
{
	Shared_KeepParty();
	bool tiny = g_bSharedApplied && g_iShared == Cheat_TinyTown;
	for (int client = 1; client <= MaxClients; client++)
	{
		if ((!tiny && !g_bScaled[client]) || !IsClientInGame(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		if (tiny)
		{
			Shared_Shrink(client);
		}
		else
		{
			Shared_TryGrow(client);
		}
	}
}

/** Big Heads: set every frame like the inflatable head consumable, so the engine cannot reset it (cached bool only). */
void Shared_OnGameFrame()
{
	if (!g_bSharedApplied || g_iShared != Cheat_BigHeads)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			SetEntPropFloat(client, Prop_Send, "m_flHeadScale", CHEAT_HEAD_SCALE);
		}
	}
}

/** Bootstrap: the server section `cheats` (the recovery path after a reload or a map change). */
void Shared_LoadSection()
{
	if (!g_bApi)
	{
		return;
	}
	int cooldown = 0;
	if (TitanAPI_GetServerInt("cheats.cooldownUntil", cooldown) && cooldown > g_iCooldownUntil)
	{
		g_iCooldownUntil = cooldown;
	}
	char key[32];
	int until = 0;
	if (!TitanAPI_GetServerString("cheats.shared.key", key, sizeof(key)) || key[0] == '\0'
		|| !TitanAPI_GetServerInt("cheats.shared.expiresAt", until) || until <= Cheats_Now())
	{
		return;
	}
	int cheat = Cheats_IndexOf(key);
	if (cheat == CHEAT_NONE || !g_bCheatShared[cheat])
	{
		return;
	}
	char by[MAX_NAME_LENGTH];
	TitanAPI_GetServerString("cheats.shared.name", by, sizeof(by));
	TitanAPI_SanitizeRemoteText(by, sizeof(by));
	if (g_iShared != cheat || until > g_iSharedUntil)
	{
		Shared_Start(cheat, until, by);
	}
}
