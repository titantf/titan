// titan-mvm: Novus MvM stats ingestion (new, §13 presentation-gamemodes).
// Per human and wave: robot kills / assists, deaths, damage to robots, giant
// damage and kills, tank damage, cash picked up, canteens used and score.
// When a wave ends (mvm_wave_complete / mvm_wave_failed) one server-scoped
// `mvm.wave` lists every loaded human on RED; mvm_mission_complete makes
// `mvm.mission.complete`, which rating.sp sends once the last money is counted
// (#1483). A game is one `sessionKey` (random, plugin-side)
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
	g_bWaveActive = true;
	// A new game: first wave seen on this map, another mission, or one restarted at wave 1.
	bool newGame = Times_OnWaveStart(wave);
	Rating_OnWaveStart(wave);
	if (newGame || g_sSessionKey[0] == '\0')
	{
		Novus_NewSessionKey();
	}
	g_iWaveNumber = wave;
	g_iWaveStartTick = GetGameTickCount();
	g_flWaveStartTime = GetEngineTime();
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

/** Miniboss flag or giant size; a Sentry Buster is no giant (titan/giant.inc, #812). */
bool Novus_IsGiant(int bot)
{
	return Titan_IsGiant(bot);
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
	if (!g_bWaveActive || !Mvm_Playing())
	{
		g_bWaveActive = false;
		return;
	}
	int wave = g_iWaveNumber < 1 ? 1 : g_iWaveNumber;
	int seconds = RoundFloat(GetEngineTime() - g_flWaveStartTime);
	Times_OnWaveEnd(wave, success, seconds);
	if (success)
	{
		Rating_OnWaveEnd(wave);
	}
	g_bWaveActive = false;
	if (!g_bApi)
	{
		return;
	}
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
		payload.SetInt("wave", wave);
		payload.SetBool("success", success);
		payload.SetInt("durationSec", seconds);
		payload.SetInt("startTick", g_iWaveStartTick);
		payload.SetInt("endTick", GetGameTickCount());
		payload.Set("players", players);
		Times_AddTo(payload);
		// Sent at once: the players see the best time in the answer. The wave is over, so no deadline.
		TitanAPI_EmitWithCallback(0, TITAN_EV_MVM_WAVE, payload, TITAN_EV_MVM_WAVE_FLAGS | TitanEmit_Immediate | TitanEmit_NoDeadline,
			Times_OnAnswer, Times_Pack(wave, seconds));
		delete payload;
	}
	delete players;
}

public void Event_MissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (!Mvm_Playing() || g_sSessionKey[0] == '\0')
	{
		return;
	}
	int waves = Mvm_TotalWaves();
	Times_OnMissionEnd(waves);
	if (g_bApi)
	{
		Novus_SendMission(waves);
	}
	// The next wave 1 starts a new game.
	Times_Close();
	g_sSessionKey[0] = '\0';
	g_iWaveNumber = 0;
}

static void Novus_SendMission(int waves)
{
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
		int duration = Times_RunSeconds();
		payload.SetInt("durationSec", duration < 1 ? 1 : duration);
		payload.SetInt("fightSec", Times_FightSeconds());
		payload.SetInt("waves", waves < 1 ? 1 : waves);
		payload.Set("players", players);
		Times_AddTo(payload);
		Rating_OnMission(payload, duration); // sends it with the credits, and deletes it
	}
	delete players;
}
