// titan-plus: who sees the Titan+ trail and the lost-trail particles (legacy titan/effect.sp
// Hook_Effects). The particles are hidden from viewers with `hideEffects`, from their owner in
// first person, and while the owner is dead or hidden (titan/hidden.inc). The viewer's
// settings are cached (no getter on the SetTransmit hot path), and so is the owner's
// state for one tick: a full server asks for up to 32 x 7 points x 32 viewers (#1817).

bool g_bHideEffects[MAXPLAYERS + 1];
bool g_bLowPerformance[MAXPLAYERS + 1];
static int g_iOwnerTick[MAXPLAYERS + 1] = { -1, ... };
static bool g_bOwnerShown[MAXPLAYERS + 1];

/** Seconds between two times that the lost trails start again for players who hide them. */
#define EFFECTS_CLEAR_EVERY 10.0
static float s_flCleared = -EFFECTS_CLEAR_EVERY;
static bool s_bClearWaits;

void Effects_LoadSettings(int client)
{
	if (!g_bApi || !Plus_IsHuman(client))
	{
		return;
	}
	int value = 0;
	g_bHideEffects[client] = TitanAPI_GetSetting(client, "hideEffects", value) && value != 0;
	g_bLowPerformance[client] = Titan_ChoseLowPerformance(client);
}

/** The settings of a player in game changed: `!effects`, a menu or the site. */
void Effects_OnSettings(int client)
{
	bool hid = g_bHideEffects[client];
	Effects_LoadSettings(client);
	// Outdated content hides them too, on every join: nothing of ours was on that screen for long.
	if (g_bHideEffects[client] && !hid && !Titan_IsContentOff(client) && !s_bClearWaits)
	{
		s_bClearWaits = true;
		float wait = s_flCleared + EFFECTS_CLEAR_EVERY - GetEngineTime();
		CreateTimer(wait > 0.1 ? wait : 0.1, Timer_ClearEffects);
	}
}

/**
 * The hook only stops sending an effect: sparks that never fade stay on the screen of the player who hides it
 * (#4448). They go when the effect ends, so each lost trail ends and starts again (#4499).
 */
public Action Timer_ClearEffects(Handle timer)
{
	s_bClearWaits = false;
	s_flCleared = GetEngineTime();
	Lost_Renew();
	Disguise_RenewLost();
	return Plugin_Stop;
}

/** Legacy SetFlags: let the SetTransmit hook decide (drop FL_EDICT_ALWAYS). */
void Effects_SetFlags(int edict)
{
	int flags = GetEdictFlags(edict);
	if (flags & FL_EDICT_ALWAYS)
	{
		SetEdictFlags(edict, flags ^ FL_EDICT_ALWAYS);
	}
}

/**
 * The owner sees their own effects only with a third-person camera, read from the
 * player: titan-cosmetics' !tp / !fp (and the spawn restore of the `thirdPerson`
 * setting) set m_nForceTauntCam, taunts use the taunt camera. A cached copy of
 * the setting was used before; it was read once per connect and !tp / !fp do not
 * refresh it, so a player who turned third person on never saw their own lost
 * trails.
 */
bool Effects_InThirdPerson(int client)
{
	return GetEntProp(client, Prop_Send, "m_nForceTauntCam") != 0 || TF2_IsPlayerInCondition(client, TFCond_Taunting);
}

/** The owner is in game, alive and not hidden: read once per tick for all points and viewers. */
static bool Effects_OwnerShown(int owner)
{
	int tick = GetGameTickCount();
	if (g_iOwnerTick[owner] != tick)
	{
		g_iOwnerTick[owner] = tick;
		g_bOwnerShown[owner] = IsClientInGame(owner) && !IsFakeClient(owner) && IsPlayerAlive(owner) && !Titan_IsHidden(owner);
	}
	return g_bOwnerShown[owner];
}

/**
 * The Titan+ trail: not for a player in Low Performance Mode (#1646), like the item trails.
 * Its sprites are TF2's own, so outdated Titan content does not hide it (titan/lowperf.inc).
 */
public Action Hook_CustomTrailTransmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	return viewer > 0 && viewer <= MaxClients && g_bLowPerformance[viewer] ? Plugin_Handled : Plugin_Continue;
}

public Action Hook_EffectTransmit(int entity, int viewer)
{
	Effects_SetFlags(entity);
	if (viewer <= 0 || viewer > MaxClients || g_bHideEffects[viewer] || !IsClientInGame(viewer) || IsFakeClient(viewer))
	{
		return Plugin_Handled;
	}
	int owner = GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity");
	if (owner <= 0 || owner > MaxClients || !Effects_OwnerShown(owner))
	{
		return Plugin_Handled;
	}
	return (owner == viewer && !Effects_InThirdPerson(viewer)) ? Plugin_Handled : Plugin_Continue;
}
