// Gameplay XP and career stats (legacy titan/progression/event.sp): kills,
// assists, robots, zombies, bowling pins, rounds, MvM waves/missions/tanks and
// Machine Attacks episodes. Base XP per award comes from the contract
// (ECONOMY_XP_BASE); the server boosts and caps it. A kill or assist on an AFK
// human is reported with the `afkVictim` modifier (the server grants 0 XP) and
// counts no career stats, so idle players can not be farmed.

bool g_bInSpawn[MAXPLAYERS + 1];
bool g_bEpisodeCompleted;

void Progression_Init()
{
	HookEvent("player_death", Event_ProgressionDeath, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_ProgressionRoundWin);
	HookEvent("mvm_wave_complete", Event_ProgressionWaveComplete);
	HookEvent("mvm_mission_complete", Event_ProgressionMissionComplete);
	HookEvent("mvm_tank_destroyed_by_players", Event_ProgressionTankKilled, EventHookMode_PostNoCopy);
	AddCommandListener(Listener_ChangeLevel, "changelevel");

	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "func_respawnroom")) != -1)
	{
		Progression_HookSpawnRoom(entity);
	}
}

void Progression_OnMapStart()
{
	g_bEpisodeCompleted = false;
	for (int i = 1; i <= MaxClients; i++)
	{
		g_bInSpawn[i] = false;
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "func_respawnroom"))
	{
		Progression_HookSpawnRoom(entity);
	}
}

void Progression_HookSpawnRoom(int entity)
{
	SDKHook(entity, SDKHook_StartTouch, Hook_SpawnRoomEnter);
	SDKHook(entity, SDKHook_EndTouch, Hook_SpawnRoomLeave);
}

public Action Hook_SpawnRoomEnter(int room, int client)
{
	if (client > 0 && client <= MaxClients)
	{
		g_bInSpawn[client] = true;
	}
	return Plugin_Continue;
}

public Action Hook_SpawnRoomLeave(int room, int client)
{
	if (client > 0 && client <= MaxClients)
	{
		g_bInSpawn[client] = false;
	}
	return Plugin_Continue;
}

/** `stat:<key>` += 1 for a human. */
void Progression_Stat(int client, const char[] key)
{
	if (!g_bApi || !Economy_IsHuman(client))
	{
		return;
	}
	char counter[48];
	Economy_StatCounterKey(key, counter, sizeof(counter));
	TitanAPI_AddCounter(client, counter, 1);
}

public Action Event_ProgressionDeath(Event event, const char[] name, bool dontBroadcast)
{
	int victim = GetClientOfUserId(event.GetInt("userid"));
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	int assister = GetClientOfUserId(event.GetInt("assister"));
	if (!Titan_IsValidClient(victim) || !Titan_IsValidClient(attacker))
	{
		return Plugin_Continue;
	}
	if (Gamemode_IsFarm() || g_bInSpawn[victim]
		|| GetClientTeam(victim) == GetClientTeam(attacker) || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return Plugin_Continue;
	}
	bool mvm = Gamemode_IsMvM();
	bool botVictim = IsFakeClient(victim);
	// The idle detector's state of the victim; the server applies the 0 XP rule.
	bool afkVictim = !botVictim && Gamemode_IsIdle(victim);
	if (!botVictim && !afkVictim)
	{
		Progression_Stat(victim, IsFakeClient(attacker) && mvm ? "robotDeaths" : "deaths");
	}
	if (victim == attacker)
	{
		return Plugin_Continue;
	}
	bool giant = botVictim && mvm && Gamemode_IsGiantBot(victim);
	if (Titan_IsValidClient(assister, false))
	{
		if (botVictim && mvm)
		{
			if (giant)
			{
				Economy_AwardXP(assister, victim, Awards_Milli(3.0), "giantAssist", "Giant: Assist");
			}
			else
			{
				Economy_AwardXP(assister, victim, Awards_Milli(0.1625), "robotAssist", "Assist");
			}
			Progression_Stat(assister, "robotAssists");
		}
		else if (Gamemode_IsZombie())
		{
			Economy_AwardXP(assister, victim, Awards_Milli(0.05), "zombieAssist", "Assist", afkVictim);
		}
		else if (!botVictim)
		{
			if (!afkVictim)
			{
				Progression_Stat(assister, "assists");
			}
			Economy_AwardXP(assister, victim, Awards_Milli(15.0), "assist", "Assist", afkVictim);
		}
	}
	if (botVictim && mvm)
	{
		if (giant)
		{
			Economy_AwardXP(attacker, victim, Awards_Milli(15.0), "giantKill", "Giant Robot Destroyed");
		}
		else
		{
			Economy_AwardXP(attacker, victim, Awards_Milli(0.325), "robotKill", "Robot Destroyed");
		}
		Progression_Stat(attacker, "robotKills");
	}
	else if (Gamemode_IsBowling())
	{
		Economy_AwardXP(attacker, victim, Awards_Milli(0.1), "pinKnocked", "Pin Knocked", afkVictim);
	}
	else if (Gamemode_IsZombie())
	{
		Economy_AwardXP(attacker, victim, Awards_Milli(0.1), "zombieKill", "Zombie Killed", afkVictim);
	}
	else if (!botVictim)
	{
		Economy_AwardXP(attacker, victim, Awards_Milli(30.0), "kill", "Kill", afkVictim);
		if (!afkVictim)
		{
			Progression_Stat(attacker, "kills");
		}
	}
	return Plugin_Continue;
}

public void Event_ProgressionRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (Round_Seconds() < 60.0)
	{
		return;
	}
	int winner = event.GetInt("team");
	bool mvm = Gamemode_PlayingMvM();
	// Legacy: no win XP when the losing team is empty.
	int loser = winner == view_as<int>(TFTeam_Red) ? view_as<int>(TFTeam_Blue) : view_as<int>(TFTeam_Red);
	bool emptyLoser = (winner == view_as<int>(TFTeam_Red) || winner == view_as<int>(TFTeam_Blue))
		&& GetTeamClientCount(loser) == 0;
	bool arena = FindEntityByClassname(-1, "tf_logic_arena") != -1;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Economy_IsHuman(client))
		{
			continue;
		}
		if (GetClientTeam(client) == winner)
		{
			if (emptyLoser || mvm)
			{
				continue;
			}
			if (arena && !IsPlayerAlive(client))
			{
				Economy_AwardXP(client, 0, Awards_Milli(475.0), "roundWon", "Won");
			}
			else
			{
				Economy_AwardXP(client, 0, Awards_Milli(500.0), "roundWon", arena ? "Won (alive)" : "Won");
			}
			// The server grants the round's lucky coin (+1 on Mondays) per round won.
			Progression_Stat(client, "roundsWon");
		}
		else if (mvm)
		{
			Economy_AwardXP(client, 0, Awards_Milli(100.0), "waveFinished", "Wave Finished");
		}
		else
		{
			Economy_AwardXP(client, 0, Awards_Milli(300.0), "roundComplete", "Round Complete");
		}
	}
}

public void Event_ProgressionWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (Gamemode_MvMWave(false) == Gamemode_MvMWave(true))
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client))
		{
			Economy_AwardXP(client, 0, Awards_Milli(200.0), "waveCompleted", "Wave Completed");
		}
	}
}

public void Event_ProgressionMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client))
		{
			Economy_AwardXP(client, 0, Awards_Milli(2000.0), "missionCompleted", "Mission Completed");
		}
	}
}

public void Event_ProgressionTankKilled(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client))
		{
			Economy_AwardXP(client, 0, Awards_Milli(50.0), "tankDestroyed", "Tank Destroyed");
		}
	}
}

/**
 * Machine Attacks: the episode ends with a changelevel after ≥ 25 min. Award
 * the episode, flush the counters and delay the map change by 5 s (legacy).
 */
public Action Listener_ChangeLevel(int client, const char[] command, int argc)
{
	// Command listeners also see CLIENT-sent commands (`cmd changelevel <map>`):
	// only the server console / engine may end an episode.
	if (client != 0 || !Gamemode_IsMachineAttacks() || g_bEpisodeCompleted || Round_Seconds() < 1500.0)
	{
		return Plugin_Continue;
	}
	g_bEpisodeCompleted = true;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Economy_IsHuman(i))
		{
			Economy_AwardXP(i, 0, Awards_Milli(2000.0), "episodeCompleted", "Episode Completed");
		}
	}
	if (g_bApi)
	{
		TitanAPI_FlushCounters(0, true);
	}
	char map[PLATFORM_MAX_PATH];
	GetCmdArg(1, map, sizeof(map));
	DataPack pack = new DataPack();
	pack.WriteString(map);
	CreateTimer(5.0, Timer_DelayedChangeLevel, pack, TIMER_FLAG_NO_MAPCHANGE | TIMER_DATA_HNDL_CLOSE);
	return Plugin_Stop;
}

public Action Timer_DelayedChangeLevel(Handle timer, DataPack pack)
{
	char map[PLATFORM_MAX_PATH];
	pack.Reset();
	pack.ReadString(map, sizeof(map));
	if (map[0] != '\0' && IsMapValid(map))
	{
		ForceChangeLevel(map, "Machine Attacks episode completed");
	}
	return Plugin_Stop;
}
