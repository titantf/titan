// titan-mvm: Novus MvM stats ingestion (new, §13 presentation-gamemodes).
// Per human and wave: robot kills / assists, deaths, damage to robots, giant
// damage and kills, tank damage, cash picked up, canteens used and score.
// When a wave ends (mvm_wave_complete / mvm_wave_failed) one server-scoped
// `mvm.wave` lists every loaded human on RED; mvm_mission_complete sends
// `mvm.mission.complete`. A game is one `sessionKey` (random, plugin-side)
// from its first wave until the mission is won or the map changes.

enum struct WaveStats
{
	int kills;
	int assists;
	int deaths;
	int damage;
	int giantDamage;
	int giantKills;
	int tankDamage;
	int cash;
	int canteens;
	int scoreStart;
}

WaveStats g_Stats[MAXPLAYERS + 1];

char g_sSessionKey[40];
int g_iWaveNumber;
int g_iWaveStartTick;
float g_flWaveStartTime;
float g_flMissionStartTime;
bool g_bWaveActive;

void Novus_Init()
{
	HookEvent("mvm_wave_complete", Event_WaveComplete);
	HookEvent("mvm_wave_failed", Event_WaveFailed);
	HookEvent("mvm_mission_complete", Event_MissionComplete);
	HookEvent("player_death", Event_NovusDeath);
	HookEvent("player_hurt", Event_NovusHurt);
	HookEvent("mvm_pickup_currency", Event_NovusCurrency);
	HookEvent("player_used_powerup_bottle", Event_NovusCanteen);
}

void Novus_OnMapStart()
{
	g_sSessionKey[0] = '\0';
	g_bWaveActive = false;
	g_iWaveNumber = 0;
}

void Novus_OnDisconnect(int client)
{
	WaveStats empty;
	g_Stats[client] = empty;
}

void Novus_NewSessionKey()
{
	Format(g_sSessionKey, sizeof(g_sSessionKey), "%08x%08x%08x%08x", GetURandomInt(), GetURandomInt(), GetURandomInt(), GetURandomInt());
	g_flMissionStartTime = GetEngineTime();
}

int Novus_Score(int client)
{
	int resource = GetPlayerResourceEntity();
	if (resource == -1)
	{
		return 0;
	}
	return GetEntProp(resource, Prop_Send, "m_iTotalScore", _, client);
}

void Novus_OnWaveStart()
{
	if (!Mvm_Playing())
	{
		return;
	}
	int wave = Mvm_CurrentWave();
	// A new game: first wave seen on this map, or the mission restarted at wave 1.
	if (g_sSessionKey[0] == '\0' || (wave <= 1 && g_iWaveNumber > 1))
	{
		Novus_NewSessionKey();
	}
	g_iWaveNumber = wave;
	g_iWaveStartTick = GetGameTickCount();
	g_flWaveStartTime = GetEngineTime();
	g_bWaveActive = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		WaveStats fresh;
		if (Mvm_IsHuman(client))
		{
			fresh.scoreStart = Novus_Score(client);
		}
		g_Stats[client] = fresh;
	}
}

bool Novus_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client)
		&& GetClientTeam(client) == view_as<int>(TFTeam_Blue);
}

bool Novus_IsGiant(int bot)
{
	return GetEntProp(bot, Prop_Send, "m_bIsMiniBoss") != 0;
}

public void Event_NovusDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bWaveActive)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	if (Mvm_IsHuman(victim))
	{
		g_Stats[victim].deaths++;
		return;
	}
	if (!Novus_IsRobot(victim))
	{
		return;
	}
	bool giant = Novus_IsGiant(victim);
	if (Mvm_IsHuman(attacker))
	{
		g_Stats[attacker].kills++;
		if (giant)
		{
			g_Stats[attacker].giantKills++;
		}
	}
	if (Mvm_IsHuman(assister))
	{
		g_Stats[assister].assists++;
	}
}

public void Event_NovusHurt(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bWaveActive)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	if (!Mvm_IsHuman(attacker) || !Novus_IsRobot(victim))
	{
		return;
	}
	int amount = event.GetInt("damageamount");
	g_Stats[attacker].damage += amount;
	if (Novus_IsGiant(victim))
	{
		g_Stats[attacker].giantDamage += amount;
	}
}

public void Event_NovusCurrency(Event event, const char[] name, bool dontBroadcast)
{
	int client = event.GetInt("player");
	if (g_bWaveActive && Mvm_IsHuman(client))
	{
		g_Stats[client].cash += event.GetInt("currency");
	}
}

public void Event_NovusCanteen(Event event, const char[] name, bool dontBroadcast)
{
	int client = event.GetInt("player");
	if (g_bWaveActive && Mvm_IsHuman(client))
	{
		g_Stats[client].canteens++;
	}
}

void Novus_HookTank(int tank)
{
	SDKHook(tank, SDKHook_OnTakeDamagePost, Hook_TankDamage);
}

public void Hook_TankDamage(int victim, int attacker, int inflictor, float damage, int damagetype)
{
	if (g_bWaveActive && Mvm_IsHuman(attacker))
	{
		g_Stats[attacker].tankDamage += RoundFloat(damage);
	}
}

public void Event_WaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	Novus_EndWave(true);
}

public void Event_WaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	Novus_EndWave(false);
}

/** Novus class index (1 Scout, 2 Soldier, 3 Pyro, 4 Demoman, 5 Heavy, 6 Engineer, 7 Medic, 8 Sniper, 9 Spy). */
int Novus_Class(int client)
{
	switch (TF2_GetPlayerClass(client))
	{
		case TFClass_Scout:
		{
			return 1;
		}
		case TFClass_Soldier:
		{
			return 2;
		}
		case TFClass_Pyro:
		{
			return 3;
		}
		case TFClass_DemoMan:
		{
			return 4;
		}
		case TFClass_Heavy:
		{
			return 5;
		}
		case TFClass_Engineer:
		{
			return 6;
		}
		case TFClass_Medic:
		{
			return 7;
		}
		case TFClass_Sniper:
		{
			return 8;
		}
		case TFClass_Spy:
		{
			return 9;
		}
	}
	return 0;
}

/** Loaded humans on RED (the server checks every listed player is present). */
bool Novus_Participant(int client)
{
	return Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red) && g_bApi
		&& TitanAPI_IsPlayerLoaded(client);
}

void Novus_EndWave(bool success)
{
	if (!g_bWaveActive || !g_bApi || !Mvm_Playing())
	{
		g_bWaveActive = false;
		return;
	}
	g_bWaveActive = false;
	JSONArray players = new JSONArray();
	char steamId[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Novus_Participant(client) || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			continue;
		}
		JSONObject row = new JSONObject();
		row.SetString("steamId", steamId);
		row.SetInt("class", Novus_Class(client));
		row.SetInt("kills", g_Stats[client].kills);
		row.SetInt("assists", g_Stats[client].assists);
		row.SetInt("deaths", g_Stats[client].deaths);
		row.SetInt("damage", g_Stats[client].damage);
		row.SetInt("giantDamage", g_Stats[client].giantDamage);
		row.SetInt("giantKills", g_Stats[client].giantKills);
		row.SetInt("tankDamage", g_Stats[client].tankDamage);
		row.SetInt("cash", g_Stats[client].cash);
		row.SetInt("canteens", g_Stats[client].canteens);
		int score = Novus_Score(client) - g_Stats[client].scoreStart;
		row.SetInt("score", score < 0 ? 0 : score);
		players.Push(row);
		delete row;
	}
	if (players.Length > 0)
	{
		char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		Mvm_Popfile(popfile, sizeof(popfile));
		JSONObject payload = new JSONObject();
		payload.SetString("sessionKey", g_sSessionKey);
		payload.SetString("map", map);
		payload.SetString("popfile", popfile);
		payload.SetInt("wave", g_iWaveNumber < 1 ? 1 : g_iWaveNumber);
		payload.SetBool("success", success);
		payload.SetInt("durationSec", RoundFloat(GetEngineTime() - g_flWaveStartTime));
		payload.SetInt("startTick", g_iWaveStartTick);
		payload.SetInt("endTick", GetGameTickCount());
		payload.Set("players", players);
		TitanAPI_Emit(0, TITAN_EV_MVM_WAVE, payload, TITAN_EV_MVM_WAVE_FLAGS);
		delete payload;
	}
	delete players;
}

public void Event_MissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bApi || !Mvm_Playing() || g_sSessionKey[0] == '\0')
	{
		return;
	}
	JSONArray players = new JSONArray();
	char steamId[24];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Novus_Participant(client) && TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			players.PushString(steamId);
		}
	}
	if (players.Length > 0)
	{
		char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH];
		GetCurrentMap(map, sizeof(map));
		Mvm_Popfile(popfile, sizeof(popfile));
		JSONObject payload = new JSONObject();
		payload.SetString("sessionKey", g_sSessionKey);
		payload.SetString("map", map);
		payload.SetString("popfile", popfile);
		int duration = RoundFloat(GetEngineTime() - g_flMissionStartTime);
		payload.SetInt("durationSec", duration < 1 ? 1 : duration);
		int waves = Mvm_TotalWaves();
		payload.SetInt("waves", waves < 1 ? 1 : waves);
		payload.Set("players", players);
		TitanAPI_Emit(0, TITAN_EV_MVM_MISSION_COMPLETE, payload, TITAN_EV_MVM_MISSION_COMPLETE_FLAGS);
		delete payload;
	}
	delete players;
	// The next wave 1 starts a new game.
	g_sSessionKey[0] = '\0';
	g_iWaveNumber = 0;
}
