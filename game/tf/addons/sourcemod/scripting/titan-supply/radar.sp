// titan-supply: TitanSupply_RevealLoot, the Loot Radar of titan-consumables
// (titantf/titan#281). While it runs, its user sees the glow of every pickup
// this plugin made, at any distance and through walls: supply drops, chests,
// faucets, vaults, fragments and item drops have one already (outline.sp), floor
// loot gets one that only a radar user ever sees. Oddities are not shown: they
// are there to be found.

#define RADAR_TICK 0.5
#define RADAR_MOST 120 // most floor pickups with a glow at once

static float s_flRadarUntil[MAXPLAYERS + 1]; // game time the player's radar ends at, 0.0 = off
static int s_iRadarGlow[TITAN_ENTITY_SLOTS]; // by pickup: reference of the glow made here (0 = none)
static Handle s_hRadarTimer;

/** `client` has a radar on. */
bool Radar_Sees(int client)
{
	return s_flRadarUntil[client] > GetGameTime();
}

/** Glow of floor loot: only for the user of a radar. */
public Action Hook_RadarOutline(int glow, int client)
{
	return Outline_OwnerFor(glow, client) > 0 && Radar_Sees(client) ? Plugin_Continue : Plugin_Handled;
}

public any Native_RevealLoot(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	float seconds = GetNativeCell(2);
	if (client < 1 || client > MaxClients)
	{
		return false;
	}
	if (seconds <= 0.0)
	{
		Radar_ResetClient(client);
		return true;
	}
	if (!IsClientInGame(client) || !IsPlayerAlive(client) || !Util_IsLootTime())
	{
		return false;
	}
	s_flRadarUntil[client] = GetGameTime() + seconds;
	Radar_Mark();
	if (s_hRadarTimer == null)
	{
		s_hRadarTimer = CreateTimer(RADAR_TICK, Timer_Radar, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
	return true;
}

/** New loot gets its glow, and the glows go with the last radar. */
public Action Timer_Radar(Handle timer)
{
	if (Radar_Any())
	{
		Radar_Mark();
		return Plugin_Continue;
	}
	s_hRadarTimer = null;
	Radar_Unmark();
	return Plugin_Stop;
}

static bool Radar_Any()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Radar_Sees(client))
		{
			return true;
		}
	}
	return false;
}

/** Every floor pickup made here gets a glow while there is room. */
static void Radar_Mark()
{
	int glows = 0;
	int entity = -1;
	float pos[3];
	while (glows < RADAR_MOST && (entity = FindEntityByClassname(entity, "tf_halloween_pickup")) != -1)
	{
		if (entity >= TITAN_ENTITY_SLOTS || g_iFloorLoot[entity] != EntIndexToEntRef(entity) || Floor_Doomed(entity))
		{
			continue;
		}
		if (EntRefToEntIndex(g_iOwnOutline[entity]) <= 0)
		{
			if (!Titan_CanSpawnEntity())
			{
				return;
			}
			GetEntPropVector(entity, Prop_Data, "m_vecAbsOrigin", pos);
			Outline_Create(entity, pos, Hook_RadarOutline);
			s_iRadarGlow[entity] = g_iOwnOutline[entity];
		}
		glows++;
	}
}

static void Radar_Unmark()
{
	for (int entity = MaxClients + 1; entity < TITAN_ENTITY_SLOTS; entity++)
	{
		// The slot may hold another prop by now, with a glow of its own.
		if (s_iRadarGlow[entity] != 0 && g_iOwnOutline[entity] == s_iRadarGlow[entity])
		{
			Outline_RemoveOf(entity);
		}
		s_iRadarGlow[entity] = 0;
	}
}

/** Disconnect, or the radar is switched off. The timer takes the glows away. */
void Radar_ResetClient(int client)
{
	s_flRadarUntil[client] = 0.0;
}

/** Map end: TIMER_FLAG_NO_MAPCHANGE closes the timer, and game time starts over. */
void Radar_OnMapEnd()
{
	s_hRadarTimer = null;
	Radar_StopAll();
}

/** Round end and plugin unload. */
void Radar_StopAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		s_flRadarUntil[client] = 0.0;
	}
	delete s_hRadarTimer;
	Radar_Unmark();
}
