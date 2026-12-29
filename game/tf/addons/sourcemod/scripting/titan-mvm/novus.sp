// titan-mvm: Novus MvM stats ingestion (new, §13 presentation-gamemodes).
// Per human and wave: robot kills / assists, deaths, damage to robots, giant
// damage and kills, tank damage, healing of teammates, cash picked up, canteens
// used, score, and every class they played in the wave (#1893). Cash is TF2's own count, which knows
// what a Sniper's kill paid (titan/mvm-cash.inc). Nothing of it counts
// while a bot plays for an AFK player (#4249).
// When a wave ends (mvm_wave_complete / mvm_wave_failed) one server-scoped
// `mvm.wave` lists every loaded human who fights it (Mvm_IsDefender); mvm_mission_complete makes
// `mvm.mission.complete`, which rating.sp sends once the last money is counted
// (#1483). Money picked up after a won wave follows it (late-cash.sp, #4723). A game is one `sessionKey` (random, plugin-side)
// from its first wave until the mission is won or the map changes. A won Machine
// Attacks episode gets its mvm_mission_complete from episode.sp (#1789).

#include "wave-stats-pure.sp"
#include "late-cash.sp"

WaveStats g_Stats[MAXPLAYERS + 1];
static int s_iCashSeen[MAXPLAYERS + 1] = { -1, ... };

char g_sSessionKey[40];
int g_iWaveNumber;
int g_iWaveStartTick;
bool g_bWaveActive;

void Novus_Init()
{
	HookEvent("mvm_wave_complete", Event_WaveComplete);
	HookEvent("mvm_wave_failed", Event_WaveFailed);
	HookEvent("mvm_mission_complete", Event_MissionComplete);
	HookEvent("player_death", Event_NovusDeath);
	HookEvent("player_hurt", Event_NovusHurt);
	HookEvent("player_healed", Event_NovusHealed);
	HookEvent("player_spawn", Event_NovusSpawn);
	HookEvent("player_used_powerup_bottle", Event_NovusCanteen);
	WaveAfk_Init();
	CreateTimer(1.0, Timer_NovusCash, _, TIMER_REPEAT);
}

void Novus_OnMapStart()
{
	g_sSessionKey[0] = '\0';
	g_bWaveActive = false;
	g_iWaveNumber = 0;
}

void Novus_OnDisconnect(int client)
{
	Novus_ReadCash(client);
	s_iCashSeen[client] = -1;
	WaveAfk_Forget(client); // keeps g_Stats for a return in the wave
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

/** A human who plays themselves. The flag, not the native: this runs at every hit. */
static bool Novus_Counts(int client)
{
	return Mvm_IsHuman(client) && !g_Stats[client].bot;
}

public void Titan_OnAutoplayStart(int client)
{
	Novus_ReadCash(client);
	WaveStats_BotStarts(g_Stats[client], Novus_Score(client));
}

public void Titan_OnAutoplayStop(int client)
{
	Novus_ReadCash(client);
	WaveStats_BotStops(g_Stats[client], Novus_Score(client));
}

void Novus_OnWaveStart()
{
	if (!Mvm_Playing())
	{
		return;
	}
	Novus_ReadCashAll(); // from before the wave
	int wave = Mvm_CurrentWave();
	g_bWaveActive = true;
	// A new game: first wave seen on this map, another mission, or one restarted at wave 1.
	bool newGame = Times_OnWaveStart(wave);
	bool newRun = newGame || g_sSessionKey[0] == '\0';
	Rating_OnWaveStart(wave, newRun);
	if (newRun)
	{
		Novus_NewSessionKey();
	}
	Episode_OnWaveStart();
	g_iWaveNumber = wave;
	g_iWaveStartTick = GetGameTickCount();
	WaveAfk_OnWaveStart(newRun);
	for (int client = 1; client <= MaxClients; client++)
	{
		WaveStats fresh;
		if (Mvm_IsHuman(client))
		{
			fresh.scoreStart = Novus_Score(client);
		}
		g_Stats[client] = fresh;
		if (Mvm_IsHuman(client) && TitanAutoplay_Is(client))
		{
			WaveStats_BotStarts(g_Stats[client], fresh.scoreStart);
		}
		Novus_AddClass(client);
	}
}

/** The class `client` has now is one they played in this wave. */
void Novus_AddClass(int client)
{
	if (Mvm_IsDefender(client))
	{
		g_Stats[client].classes |= 1 << Novus_Class(client);
	}
}

/** A class change takes effect at a spawn. */
public void Event_NovusSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bWaveActive)
	{
		Novus_AddClass(GetClientOfUserId(event.GetInt("userid")));
	}
}

bool Novus_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client)
		&& GetClientTeam(client) == Mvm_RobotTeam();
}

/** Miniboss flag or giant size; a Sentry Buster is no giant (titan/giant.inc, #812). */
bool Novus_IsGiant(int bot)
{
	return Titan_IsGiant(bot);
}

public void Event_NovusDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bWaveActive || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER)) // nobody died in a feign
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	if (Mvm_IsHuman(victim))
	{
		if (Novus_Counts(victim))
		{
			g_Stats[victim].deaths++;
		}
		return;
	}
	if (!Novus_IsRobot(victim) || Special_IsForced(victim)) // staff's robots count for nothing (#1639)
	{
		return;
	}
	bool giant = Novus_IsGiant(victim);
	if (Novus_Counts(attacker))
	{
		g_Stats[attacker].kills++;
		if (giant)
		{
			g_Stats[attacker].giantKills++;
		}
	}
	if (Novus_Counts(assister))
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
	if (!Novus_Counts(attacker) || !Novus_IsRobot(victim) || Special_IsForced(victim))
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

/** Counts the money the client collected since the last time: for the wave, or for the one just won. */
static void Novus_ReadCash(int client)
{
	if (!Mvm_IsHuman(client))
	{
		return;
	}
	int amount = Titan_MvmCashNew(client, s_iCashSeen[client]);
	if (amount <= 0 || !Novus_Counts(client))
	{
		return;
	}
	if (g_bWaveActive)
	{
		g_Stats[client].cash += amount;
	}
	else
	{
		LateCash_Add(client, amount);
	}
}

static void Novus_ReadCashAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		Novus_ReadCash(client);
	}
}

public Action Timer_NovusCash(Handle timer)
{
	Novus_ReadCashAll();
	LateCash_Tick();
	return Plugin_Continue;
}

/** Health given to another player, by any weapon or building; like the healing of the season boards (#472). */
public void Event_NovusHealed(Event event, const char[] name, bool dontBroadcast)
{
	int healer = GetClientOfUserId(event.GetInt("healer"));
	int amount = event.GetInt("amount");
	if (g_bWaveActive && amount > 0 && Novus_Counts(healer) && healer != GetClientOfUserId(event.GetInt("patient")))
	{
		g_Stats[healer].healing += amount;
	}
}

public void Event_NovusCanteen(Event event, const char[] name, bool dontBroadcast)
{
	int client = event.GetInt("player");
	if (g_bWaveActive && Novus_Counts(client))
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
	if (g_bWaveActive && Novus_Counts(attacker))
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

/** The classes played in the wave, as Novus_Class has them. */
void Novus_AddClassesTo(JSONObject row, int client)
{
	Novus_AddClass(client);
	JSONArray classes = new JSONArray();
	for (int class = 1; class <= 9; class++)
	{
		if (g_Stats[client].classes & (1 << class))
		{
			classes.PushInt(class);
		}
	}
	row.Set("classes", classes);
	delete classes;
}

/** Loaded humans who fight the wave (the server checks every listed player is present). */
bool Novus_Participant(int client)
{
	return Mvm_IsDefender(client) && g_bApi && TitanAPI_IsPlayerLoaded(client);
}

void Novus_EndWave(bool success)
{
	if (!g_bWaveActive || !Mvm_Playing())
	{
		g_bWaveActive = false;
		return;
	}
	Novus_ReadCashAll();
	int wave = g_iWaveNumber < 1 ? 1 : g_iWaveNumber;
	int ms = Times_SinceStart();
	Times_OnWaveEnd(wave, success, ms);
	if (success)
	{
		Rating_OnWaveEnd(wave);
		LateCash_OnWaveWon(g_sSessionKey, wave, g_iWaveStartTick);
	}
	g_bWaveActive = false;
	Timer_OnWaveEnd(wave, success);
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
		Novus_AddClassesTo(row, client);
		row.SetInt("kills", g_Stats[client].kills);
		row.SetInt("assists", g_Stats[client].assists);
		row.SetInt("deaths", g_Stats[client].deaths);
		row.SetInt("damage", g_Stats[client].damage);
		row.SetInt("giantDamage", g_Stats[client].giantDamage);
		row.SetInt("giantKills", g_Stats[client].giantKills);
		row.SetInt("tankDamage", g_Stats[client].tankDamage);
		row.SetInt("healing", g_Stats[client].healing);
		row.SetInt("cash", g_Stats[client].cash);
		row.SetInt("canteens", g_Stats[client].canteens);
		row.SetInt("score", WaveStats_Points(g_Stats[client], Novus_Score(client)));
		WaveAfk_AddTo(row, client, steamId, wave);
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
		payload.SetInt("durationSec", RoundToNearest(float(ms) / 1000.0));
		payload.SetInt("durationMs", ms);
		payload.SetInt("startTick", g_iWaveStartTick);
		payload.SetInt("endTick", GetGameTickCount());
		payload.SetInt("teamSize", Rating_Team());
		payload.Set("players", players);
		Times_AddTo(payload);
		Load_AddToEvent(payload, Rating_Team());
		// Sent at once: the players see the best time in the answer. The wave is over, so no deadline.
		TitanAPI_EmitWithCallback(0, TITAN_EV_MVM_WAVE, payload, TITAN_EV_MVM_WAVE_FLAGS | TitanEmit_Immediate | TitanEmit_NoDeadline,
			Times_OnAnswer, Times_Pack(wave, ms));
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
	Timer_OnMissionEnd();
	if (g_bApi)
	{
		Novus_SendMission(waves);
	}
	// The next wave 1 starts a new game.
	Times_Close();
	g_sSessionKey[0] = '\0';
	g_iWaveNumber = 0;
	Buffs_OnMissionEnd();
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
		int ms = Times_RunMs();
		int seconds = RoundToNearest(float(ms) / 1000.0);
		payload.SetInt("durationSec", seconds < 1 ? 1 : seconds);
		payload.SetInt("fightSec", seconds);
		payload.SetInt("fightMs", ms);
		payload.SetInt("waves", waves < 1 ? 1 : waves);
		payload.SetInt("teamSize", Rating_Team());
		payload.Set("players", players);
		Times_AddTo(payload);
		Load_AddToEvent(payload, Rating_Team());
		Rating_OnMission(payload, ms); // sends it with the credits, and deletes it
	}
	delete players;
}
