// titan-seasonal: crash-safe snow (titantf/titan#1326), included by weather.sp.
//
// The map-wide func_precipitation crashed TF2 clients on big maps
// (AttackonTeufort/AOT#94, "CUtlLinkedList overflow!") and stays off
// (titan_weather_precipitation 0). Snow now falls as one stock particle system
// on each player's own view instead: env_snow_light_001 of particles/water.pcf,
// which every TF2 client preloads ("!particles/water.pcf" in the particle
// manifest), so nothing is downloaded or precached as a file. The system emits
// 128 flakes a second (at most 1000 alive) in a 450-unit disc 900 units above
// the player and lets them fall; the sky hides the ones above the skybox.
//
// No entity, no edict and no transmit hook: the effect is a TFParticleEffect
// temp entity attached to the player (PATTACH_ABSORIGIN_FOLLOW) and sent to
// that player only, so each client draws its own snow and nobody else's.
// Stopping it is the stock "ParticleEffectStop" effect, sent to that player
// only. One timer a second checks the real players (never bots): snow while
// alive, under open sky (two readings in a row before it changes, so a doorway
// does not flicker) and with the `snow` setting on; never more than
// titan_weather_snow_max players at once. Death, disconnect, a map change, the
// weather going off and unloading the plugin all stop it.
//
// Off by default (titantf/titan#900): on 22 Dec three groups of players dropped at once in crowded rounds with
// this snow on, and none since it went off. The crash file stops in a particle sprite. Not proven as the cause.

#define SNOW_PARTICLE             "env_snow_light_001"
#define SNOW_STOP_EFFECT          "ParticleEffectStop"
#define SNOW_CHECK_SECONDS        1.0
#define SNOW_FLIP_CHECKS          2
#define SNOW_ATTACH_FOLLOW        1  // PATTACH_ABSORIGIN_FOLLOW
#define SNOW_DEATH_FEIGN          32 // TF_DEATHFLAG_DEADRINGER: the spy is still alive

static ConVar s_cvSnow;          // titan_weather_snow
static ConVar s_cvSnowMax;       // titan_weather_snow_max
static bool s_bSnowFalling;      // particle snow is on for this map
static Handle s_hSnowTimer;
static bool s_bSnowCapLogged;
static int s_iSnowParticle = INVALID_STRING_INDEX;
static int s_iSnowStop = INVALID_STRING_INDEX;
static bool s_bSnowClient[MAXPLAYERS + 1];  // this player's own snow is on
static bool s_bSnowOutside[MAXPLAYERS + 1]; // the settled sky reading
static int s_iSnowFlip[MAXPLAYERS + 1];     // readings in a row against it; -1 = no reading yet

void Snow_Init()
{
	s_cvSnow = CreateConVar("titan_weather_snow", "0",
		"1 = snow falls as a particle system on each player's own view (titantf/titan#1326). 0 = no snow: full servers dropped players in groups while it was on (titantf/titan#900).",
		_, true, 0.0, true, 1.0);
	s_cvSnowMax = CreateConVar("titan_weather_snow_max", "32",
		"Most players with particle snow at once (one system each, sent to that player only).",
		_, true, 0.0, true, float(MAXPLAYERS));
	s_cvSnow.AddChangeHook(OnWeatherHolidayChanged);
	HookEvent("player_death", Event_SnowDeath);
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_iSnowFlip[client] = -1;
	}
}

void Snow_OnMapStart()
{
	s_bSnowFalling = false; // a running timer stops itself unless the new map snows too
	s_bSnowCapLogged = false;
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_bSnowClient[client] = false;
		s_iSnowFlip[client] = -1;
	}
	s_iSnowParticle = Titan_PrecacheParticle(SNOW_PARTICLE);
	s_iSnowStop = Snow_EffectIndex(SNOW_STOP_EFFECT);
}

/** titan_weather_snow is on. */
bool Snow_Allowed()
{
	return s_cvSnow != null && s_cvSnow.BoolValue;
}

/** Particle snow is on for this map. */
bool Snow_Falling()
{
	return s_bSnowFalling;
}

/** Turns this map's particle snow on or off (cheap when nothing changed). */
void Snow_SetFalling(bool on)
{
	if (on == s_bSnowFalling)
	{
		return;
	}
	s_bSnowFalling = on;
	if (on)
	{
		if (s_hSnowTimer == null) // the timer ends itself once the snow is off
		{
			s_hSnowTimer = CreateTimer(SNOW_CHECK_SECONDS, Timer_Snow, _, TIMER_REPEAT);
		}
		LogMessage("Weather: snow on (particle %s on each player's own view, at most %d players, no func_precipitation)",
			SNOW_PARTICLE, s_cvSnowMax.IntValue);
		return;
	}
	int stopped = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bSnowClient[client])
		{
			Snow_Stop(client);
			stopped++;
		}
	}
	LogMessage("Weather: snow off (particle snow stopped for %d players)", stopped);
}

public Action Timer_Snow(Handle timer)
{
	if (!s_bSnowFalling)
	{
		s_hSnowTimer = null;
		return Plugin_Stop;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		Snow_Update(client);
	}
	return Plugin_Continue;
}

/** Starts or stops this player's snow to match the weather, their setting, life and sky. */
void Snow_Update(int client)
{
	bool want = s_bSnowFalling && Seasonal_IsHuman(client) && g_bSnowSetting[client]
		&& IsPlayerAlive(client) && Snow_Outside(client);
	if (want && !s_bSnowClient[client])
	{
		Snow_Start(client);
	}
	else if (!want && s_bSnowClient[client])
	{
		Snow_Stop(client);
	}
}

/** Open sky above the player's eyes, settled over SNOW_FLIP_CHECKS readings. */
static bool Snow_Outside(int client)
{
	float eye[3], skyZ;
	GetClientEyePosition(client, eye);
	bool open = Sky_IsOpenAbove(eye, MASK_SOLID_BRUSHONLY, skyZ);
	if (s_iSnowFlip[client] < 0 || open == s_bSnowOutside[client] || ++s_iSnowFlip[client] >= SNOW_FLIP_CHECKS)
	{
		s_bSnowOutside[client] = open;
		s_iSnowFlip[client] = 0;
	}
	return s_bSnowOutside[client];
}

static int Snow_Count()
{
	int count = 0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bSnowClient[client])
		{
			count++;
		}
	}
	return count;
}

/** The player's own snow: one particle system following them, sent to them only. */
static void Snow_Start(int client)
{
	int max = s_cvSnowMax.IntValue;
	if (Snow_Count() >= max)
	{
		if (!s_bSnowCapLogged)
		{
			s_bSnowCapLogged = true;
			LogMessage("Weather: particle snow is at its cap of %d players (titan_weather_snow_max)", max);
		}
		return;
	}
	if (s_iSnowParticle == INVALID_STRING_INDEX)
	{
		s_iSnowParticle = Titan_PrecacheParticle(SNOW_PARTICLE);
		if (s_iSnowParticle == INVALID_STRING_INDEX)
		{
			return;
		}
	}
	float zero[3];
	TE_Start("TFParticleEffect");
	TE_WriteFloat("m_vecOrigin[0]", 0.0);
	TE_WriteFloat("m_vecOrigin[1]", 0.0);
	TE_WriteFloat("m_vecOrigin[2]", 0.0);
	TE_WriteFloat("m_vecStart[0]", 0.0);
	TE_WriteFloat("m_vecStart[1]", 0.0);
	TE_WriteFloat("m_vecStart[2]", 0.0);
	TE_WriteVector("m_vecAngles", zero);
	TE_WriteNum("m_iParticleSystemIndex", s_iSnowParticle);
	TE_WriteNum("entindex", client);
	TE_WriteNum("m_iAttachType", SNOW_ATTACH_FOLLOW);
	TE_WriteNum("m_iAttachmentPointIndex", 0);
	TE_WriteNum("m_bResetParticles", 1); // never two snow systems on one player
	TE_WriteNum("m_bCustomColors", 0);
	TE_WriteNum("m_bControlPoint1", 0);
	TE_SendToClient(client);
	s_bSnowClient[client] = true;
}

/** Stops the player's own snow on their client (flakes already falling finish). */
static void Snow_Stop(int client)
{
	s_bSnowClient[client] = false;
	if (!Seasonal_IsHuman(client))
	{
		return;
	}
	if (s_iSnowStop == INVALID_STRING_INDEX)
	{
		s_iSnowStop = Snow_EffectIndex(SNOW_STOP_EFFECT);
		if (s_iSnowStop == INVALID_STRING_INDEX)
		{
			return;
		}
	}
	TE_Start("EffectDispatch");
	TE_WriteNum("entindex", client);
	TE_WriteNum("m_iEffectName", s_iSnowStop);
	TE_SendToClient(client);
}

/** The index of a client effect in the EffectDispatch table (added when missing), or INVALID_STRING_INDEX. */
int Snow_EffectIndex(const char[] name)
{
	int table = FindStringTable("EffectDispatch");
	if (table == INVALID_STRING_TABLE)
	{
		return INVALID_STRING_INDEX;
	}
	int index = FindStringIndex(table, name);
	if (index == INVALID_STRING_INDEX && GetStringTableNumStrings(table) < GetStringTableMaxStrings(table))
	{
		bool locked = LockStringTables(false);
		AddToStringTable(table, name);
		LockStringTables(locked);
		index = FindStringIndex(table, name);
	}
	return index;
}

/** player_spawn: start over (the timer gives the snow back within a second under open sky). */
void Snow_OnSpawn(int client)
{
	if (client > 0 && client <= MaxClients)
	{
		if (s_bSnowClient[client])
		{
			Snow_Stop(client);
		}
		s_iSnowFlip[client] = -1;
	}
}

public void Event_SnowDeath(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && s_bSnowClient[client] && !(event.GetInt("death_flags") & SNOW_DEATH_FEIGN))
	{
		Snow_Stop(client);
	}
}

void Snow_OnClientDisconnect(int client)
{
	s_bSnowClient[client] = false;
	s_iSnowFlip[client] = -1;
}
