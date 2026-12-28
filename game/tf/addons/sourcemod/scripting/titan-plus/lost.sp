// titan-plus: the lost trails (legacy titan/plus/trail/lost.sp, §16 rows
// 171–172). The unusual hat effects are free for everyone, the taunt effects
// and the special point need Titan+ (#1817, lost_pure.sp): checked when one is
// picked and again at every spawn. A saved choice is never cleared: without
// Titan+ it only does not show. Seven points: six particle systems parented to attachments (left
// / right foot, left / right hand, back, head: #253) and a "special" unusual effect
// applied with the `attach particle effect` attribute (changes on respawn).
// Values are a particle name / effect index, "Random" (a new pick on every
// spawn) or "" (off). The menu writes one point (or "Apply To All": the six
// particle points) with `plus.set`, `Copy` emits `plus.lostTrails.copy` for
// a player in game (the server copies their stored trails). "Random (once)"
// in the menu picks one effect now and saves that effect, not "Random".
//
// The trails stay until death, team change, disconnect or while the player is
// hidden (titan/hidden.inc; back after); each particle point is one entity, checked against the limit.
//
// The particle list (lost_data.sp, generated from the game's item schema by
// `bun run game:unusuals`) holds every unusual hat and taunt effect, so a
// particle point first asks for the group, then lists that group.

stock const char g_sLostAttachments[LOST_POINTS - 1][] = { "foot_L", "foot_R", "weapon_bone_L", "weapon_bone", "flag", "head" };

ConVar g_cvLostMax;
StringMap g_LostIndex;                  // particle -> its place in g_sLostParticles
bool g_bLostPlus[MAXPLAYERS + 1];       // Titan+ status the trails were last shown with
bool g_bLostSpecial[MAXPLAYERS + 1];    // the special attribute on the player is ours
bool g_bLostTold[MAXPLAYERS + 1];       // was told that the limit left points out
int g_iLostPeak[2];                     // most particles at once this map, and their wearers
int g_iLostEntity[MAXPLAYERS + 1][LOST_POINTS - 1];
int g_iLostMenuPoint[MAXPLAYERS + 1];   // 0..6 = point, LOST_ALL = Apply To All
int g_iLostMenuFirst[MAXPLAYERS + 1];   // row the list of points was at, for Back
int g_iLostMenuGroup[MAXPLAYERS + 1];   // LOST_GROUP_HATS / LOST_GROUP_TAUNTS
bool g_bLostMenuPicked[MAXPLAYERS + 1]; // a pick was made since the point was chosen

#define LOST_ALL LOST_POINTS
#define LOST_GROUP_HATS 0
#define LOST_GROUP_TAUNTS 1
#define LOST_TAUNT_FROM g_iLostTauntFrom[0] // first taunt effect in g_sLostParticles (lost_data.sp)

void Lost_Init()
{
	for (int client = 0; client <= MaxClients; client++)
	{
		for (int i = 0; i < LOST_POINTS - 1; i++)
		{
			g_iLostEntity[client][i] = INVALID_ENT_REFERENCE;
		}
	}
	g_LostIndex = new StringMap();
	for (int i = 0; i < sizeof(g_sLostParticles); i++)
	{
		g_LostIndex.SetValue(g_sLostParticles[i], i, false);
	}
	RegConsoleCmd("sm_lt", Command_LostTrails, "Lost trails: hat effects for everyone, taunt and special effects with Titan+: sm_lt [effect name]");
	RegConsoleCmd("sm_lost", Command_LostTrails, "Lost trails: hat effects for everyone, taunt and special effects with Titan+: sm_lt [effect name]");
	RegConsoleCmd("sm_losttrail", Command_LostTrails, "Lost trails: hat effects for everyone, taunt and special effects with Titan+: sm_lt [effect name]");
	RegConsoleCmd("sm_losttrails", Command_LostTrails, "Lost trails: hat effects for everyone, taunt and special effects with Titan+: sm_lt [effect name]");
	g_cvLostMax = CreateConVar("titan_lost_points_max", "100", "Lost trail particles that all players without Titan+ share: with more wearers each shows fewer of their six points, at least one (0 = no limit)", _, true, 0.0);
	CreateTimer(60.0, Timer_LostStatus, _, TIMER_REPEAT);
}

/** A new connection: nothing is known or shown yet. */
void Lost_Reset(int client)
{
	g_bLostPlus[client] = false;
	g_bLostSpecial[client] = false;
	g_bLostTold[client] = false;
	g_iLostMenuFirst[client] = 0;
	LostSearch_Reset(client);
}

/* ---------------------------------- Titan+ --------------------------------- */

/**
 * The player's account has Titan+ now. An account that is not loaded (the API is down) has not: the paid
 * effects stay locked. `active` is as old as the last load, so a passed end date ends it too.
 */
bool Lost_HasPlus(int client)
{
	if (!g_bApi || !g_Plus[client].loaded || !g_Plus[client].plus)
	{
		return false;
	}
	int expires = 0;
	return !TitanAPI_GetInt(client, "profile.plus.expiresAt", expires) || expires <= 0 || expires > TitanAPI_Now();
}

/** The player may wear `value` at `point` (LOST_ALL: at the particle points). */
bool Lost_MayWear(int client, int point, const char[] value)
{
	int index = -1;
	g_LostIndex.GetValue(value, index);
	return !Lost_ValueNeedsPlus(point == LOST_POINTS - 1, value, index, LOST_TAUNT_FROM) || Lost_HasPlus(client);
}

/** A random particle the player may wear: its place in g_sLostParticles. */
int Lost_Roll(int client)
{
	return GetRandomInt(0, Lost_RollSize(Lost_HasPlus(client), LOST_TAUNT_FROM, sizeof(g_sLostParticles)) - 1);
}

/** Players without Titan+ who are on a team with a hat effect: they share titan_lost_points_max. */
int Lost_FreeWearers()
{
	int wearers = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Plus_IsHuman(client) || GetClientTeam(client) <= view_as<int>(TFTeam_Spectator) || Lost_HasPlus(client))
		{
			continue;
		}
		for (int i = 0; i < LOST_PARTICLE_POINTS; i++)
		{
			if (g_sLost[client][i][0] != '\0' && Lost_MayWear(client, i, g_sLost[client][i]))
			{
				wearers++;
				break;
			}
		}
	}
	return wearers;
}

/**
 * Titan+ started or ended while the player is alive: show the trails they may wear now. `first`: the
 * account was just loaded, maybe after the spawn.
 */
void Lost_CheckStatus(int client, bool first)
{
	bool plus = Lost_HasPlus(client);
	bool changed = plus != g_bLostPlus[client];
	g_bLostPlus[client] = plus;
	if ((changed || first) && Lost_HasAny(client) && IsPlayerAlive(client))
	{
		Lost_OnSpawn(client);
	}
}

/** Titan+ can end between two loads of the account; also notes the most particles at once, for the log. */
public Action Timer_LostStatus(Handle timer)
{
	int particles = 0, wearers = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Plus_IsHuman(client) || !g_Plus[client].loaded)
		{
			continue;
		}
		Lost_CheckStatus(client, false);
		int own = 0;
		for (int i = 0; i < LOST_PARTICLE_POINTS; i++)
		{
			own += EntRefToEntIndex(g_iLostEntity[client][i]) > MaxClients ? 1 : 0;
		}
		particles += own;
		wearers += own > 0 ? 1 : 0;
	}
	if (particles > g_iLostPeak[0])
	{
		g_iLostPeak[0] = particles;
		g_iLostPeak[1] = wearers;
	}
	return Plugin_Continue;
}

void Lost_LogStart()
{
	LogMessage("lost trails: %d hat effects free for everyone, %d taunt effects and %d special effects need Titan+, titan_lost_points_max %d",
		LOST_TAUNT_FROM, sizeof(g_sLostParticles) - LOST_TAUNT_FROM, sizeof(g_sLostSpecial), g_cvLostMax.IntValue);
}

void Lost_LogMap()
{
	if (g_iLostPeak[0] > 0)
	{
		LogMessage("lost trails: at most %d particles on %d players at once this map", g_iLostPeak[0], g_iLostPeak[1]);
	}
	g_iLostPeak[0] = 0;
	g_iLostPeak[1] = 0;
}

bool Lost_HasAny(int client)
{
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (g_sLost[client][i][0] != '\0')
		{
			return true;
		}
	}
	return false;
}

/** Legacy Lost_EffectName / Lost_SpecialEffectName. */
void Lost_EffectName(int point, const char[] value, char[] out, int maxlen)
{
	if (value[0] == '\0')
	{
		strcopy(out, maxlen, "Off");
		return;
	}
	if (StrEqual(value, "Random"))
	{
		strcopy(out, maxlen, "Random (each spawn)");
		return;
	}
	out[0] = '\0';
	if (point == LOST_POINTS - 1)
	{
		for (int i = 0; i < sizeof(g_sLostSpecial); i++)
		{
			if (StrEqual(value, g_sLostSpecial[i]))
			{
				strcopy(out, maxlen, g_sLostSpecialNames[i]);
				return;
			}
		}
	}
	else
	{
		for (int i = 0; i < sizeof(g_sLostParticles); i++)
		{
			if (StrEqual(value, g_sLostParticles[i]))
			{
				strcopy(out, maxlen, g_sLostNames[i]);
				return;
			}
		}
	}
}

/* ---------------------------------- spawn ---------------------------------- */

void Lost_OnSpawn(int client)
{
	// Not for RED props on a ph_ map, also before the server type is set. In Prop
	// Hunt on any other map Lost_Spawn asks Titan_IsHidden (#3947).
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	bool propHunt = StrContains(map, "ph_") != -1;
	if (!(propHunt && GetClientTeam(client) == view_as<int>(TFTeam_Red)))
	{
		Lost_Spawn(client);
	}
}

public Action Timer_LostTrail(Handle timer, int userid)
{
	int client = GetClientOfUserId(userid);
	if (Plus_IsHuman(client) && IsPlayerAlive(client))
	{
		Lost_Spawn(client);
	}
	return Plugin_Stop;
}

void Lost_Spawn(int client)
{
	if (!Plus_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	Lost_Remove(client);
	bool plus = Lost_HasPlus(client);
	g_bLostPlus[client] = plus;
	if (Titan_IsHidden(client) || !Lost_HasAny(client)) // hidden: they come back when the player shows again (#1446)
	{
		return;
	}
	int share = plus ? LOST_PARTICLE_POINTS : Lost_PointShare(g_cvLostMax.IntValue, Lost_FreeWearers());
	int shown = 0;
	char particle[LOST_VALUE_MAX];
	for (int i = 0; i < LOST_POINTS - 1; i++)
	{
		g_bLostOver[client][i] = false;
		// A custom player model (skin) may lack the attachment: SetParentAttachment would fail.
		if (g_sLost[client][i][0] == '\0' || LookupEntityAttachment(client, g_sLostAttachments[i]) == 0)
		{
			continue;
		}
		if (!Lost_MayWear(client, i, g_sLost[client][i])) // stays saved, shows again with Titan+
		{
			continue;
		}
		if (shown >= share)
		{
			g_bLostOver[client][i] = true;
			Lost_TellShare(client, share);
			continue;
		}
		if (StrEqual(g_sLost[client][i], "Random"))
		{
			strcopy(particle, sizeof(particle), g_sLostParticles[Lost_Roll(client)]);
			strcopy(g_sLostPicked[client][i], LOST_VALUE_MAX, particle);
		}
		else
		{
			strcopy(particle, sizeof(particle), g_sLost[client][i]);
		}
		int entity = Lost_Create(client, particle);
		if (entity == -1)
		{
			continue;
		}
		SetVariantString(g_sLostAttachments[i]);
		AcceptEntityInput(entity, "SetParentAttachment", entity, entity, 0);
		g_iLostEntity[client][i] = EntIndexToEntRef(entity);
		Effects_SetFlags(entity);
		SDKHook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
		shown++;
	}
	char special[LOST_VALUE_MAX];
	strcopy(special, sizeof(special), g_sLost[client][LOST_POINTS - 1]);
	if (special[0] != '\0' && g_bAttrib && Lost_MayWear(client, LOST_POINTS - 1, special))
	{
		if (StrEqual(special, "Random"))
		{
			strcopy(special, sizeof(special), g_sLostSpecial[GetRandomInt(0, sizeof(g_sLostSpecial) - 1)]);
		}
		Address attrib = TF2Attrib_GetByName(client, "attach particle effect");
		if (attrib == Address_Null || TF2Attrib_GetValue(attrib) < 1.0)
		{
			TF2Attrib_SetByName(client, "attach particle effect", StringToFloat(special));
			g_bLostSpecial[client] = true;
			strcopy(g_sLostPicked[client][LOST_POINTS - 1], LOST_VALUE_MAX, special);
		}
	}
}

/** Once per connection: why some points do not show. */
void Lost_TellShare(int client, int share)
{
	if (!g_bLostTold[client])
	{
		g_bLostTold[client] = true;
		Plus_Reply(client, "Many players wear lost trails right now, so %d of yours can show.", share);
	}
}

/** The particle system `particle` on `client`, or -1. The caller puts it at its point and hooks who sees it. */
int Lost_Create(int client, const char[] particle)
{
	if (!Titan_CanSpawnEntity())
	{
		return -1;
	}
	int entity = CreateEntityByName("info_particle_system");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return -1;
	}
	float pos[3];
	GetEntPropVector(client, Prop_Send, "m_vecOrigin", pos);
	DispatchKeyValueVector(entity, "origin", pos);
	DispatchKeyValue(entity, "effect_name", particle);
	AcceptEntityInput(entity, "start");
	DispatchSpawn(entity);
	ActivateEntity(entity);
	SetVariantString("!activator");
	AcceptEntityInput(entity, "SetParent", client, entity, 0);
	SetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity", client);
	return entity;
}

void Lost_Remove(int client)
{
	if (client <= 0 || client > MaxClients)
	{
		return;
	}
	for (int i = 0; i < LOST_POINTS - 1; i++)
	{
		int entity = EntRefToEntIndex(g_iLostEntity[client][i]);
		if (entity > MaxClients && IsValidEntity(entity))
		{
			SDKUnhook(entity, SDKHook_SetTransmit, Hook_EffectTransmit);
			RemoveEntity(entity);
		}
		g_iLostEntity[client][i] = INVALID_ENT_REFERENCE;
	}
	if (g_bLostSpecial[client] && g_bAttrib && IsClientInGame(client))
	{
		TF2Attrib_RemoveByName(client, "attach particle effect");
	}
	g_bLostSpecial[client] = false;
}
