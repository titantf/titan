// Gameplay XP and career stats (legacy titan/progression/event.sp): kills,
// assists, robots, zombies, bowling pins, rounds and MvM waves/missions/tanks.
// A won Machine Attacks episode is a finished mission: titan-mvm sends its
// mvm_mission_complete (#1789). Base XP per award comes from the contract
// (ECONOMY_XP_BASE); the server boosts and caps it. A kill or assist on an AFK
// human is reported with the `afkVictim` modifier (the server grants 0 XP) and
// counts no career stats, so idle players can not be farmed.
// A player who was AFK for more than half of an MvM wave gets no XP for it, and
// none for the mission after more than half of that (#1985); titan-mvm counts.
// In Slender Fortress only RED wins, also with nobody on BLU: the boss is the
// other side (#2601). Everybody else on RED or BLU gets the XP of a finished round:
// the mode puts who is caught or waits on BLU.
// In a zombie mode the last human is on the zombies' team when they win, so an empty
// losing team was beaten there (#3816). Zombie Mod kills nobody it infects: its forward pays (#3817).
// Spectators and players without a team get no round XP in any mode, also
// not after a stalemate, whose winner is team 0, and in MvM none for a wave or a
// mission (#2747), nor for a tank (#3186).
// Log lines (grep "afk xp:"):
//   afk xp: <reason>: none for <SteamID64>, AFK for <n> of <n> s
//   afk xp: <reason>: none for <SteamID64>, no class (#3179)
//   afk xp: <reason>: paid to <n> players, none to <n> who were AFK or had no class
// The season board stats (#472: damage, healing, headshots, buildings, ...)
// are in stats.sp; the kill based ones come from here through Stats_OnKill.

/** titan-mvm: the part of the usual XP the loaded mission pays, in percent (#1993). */
native int TitanMvm_MissionXpPercent();

/** titan-mvm: AFK for more than half of the wave that ends, or of the mission (#1985). */
native bool TitanMvm_NoXpFor(int client, bool mission, int &afk, int &alive);

/** titan-mvm: Fast mode is on, or its extra cash is still in play in this mission (#2729). */
native bool TitanMvm_FastMission();

bool g_bInSpawn[MAXPLAYERS + 1];

/** From AskPluginLoad2. */
void Progression_MarkOptional()
{
	MarkNativeAsOptional("TitanMvm_MissionXpPercent");
	MarkNativeAsOptional("TitanMvm_NoXpFor");
	MarkNativeAsOptional("TitanMvm_FastMission");
}

void Progression_Init()
{
	HookEvent("player_death", Event_ProgressionDeath, EventHookMode_Pre);
	HookEvent("teamplay_round_win", Event_ProgressionRoundWin);
	HookEvent("mvm_wave_complete", Event_ProgressionWaveComplete);
	HookEvent("mvm_mission_complete", Event_ProgressionMissionComplete);
	HookEvent("mvm_tank_destroyed_by_players", Event_ProgressionTankKilled, EventHookMode_PostNoCopy);

	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "func_respawnroom")) != -1)
	{
		Progression_HookSpawnRoom(entity);
	}
}

void Progression_OnMapStart()
{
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

/** `stat:<key>` += 1 for a human. Never on Farm servers. */
void Progression_Stat(int client, const char[] key)
{
	if (!g_bApi || !Economy_IsHuman(client) || Gamemode_IsFarm())
	{
		return;
	}
	char counter[48];
	Economy_StatCounterKey(key, counter, sizeof(counter));
	TitanAPI_AddCounter(client, counter, 1);
}

/** `amount:<key>` += amount for a human (damage, healing, credits). Never on Farm servers. */
void Progression_Amount(int client, const char[] key, int amount)
{
	if (amount <= 0 || !g_bApi || !Economy_IsHuman(client) || Gamemode_IsFarm())
	{
		return;
	}
	char counter[48];
	Economy_AmountCounterKey(key, counter, sizeof(counter));
	TitanAPI_AddCounter(client, counter, amount);
}

/**
 * A hit or kill between two players of one team that is no teamkill: one is a
 * neutral legend, whose team flips with the fight (titan-legends, #1178).
 */
bool Progression_NeutralFight(int victim, int attacker)
{
	return victim != attacker && GetFeatureStatus(FeatureType_Native, "TitanLegends_IsNeutral") == FeatureStatus_Available
		&& (TitanLegends_IsNeutral(victim) || TitanLegends_IsNeutral(attacker));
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
	if (Gamemode_IsFarm())
	{
		if (victim != attacker && Economy_IsHuman(attacker) && !(event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
		{
			Awards_RefuseKill();
		}
		return Plugin_Continue;
	}
	if (g_bInSpawn[victim]
		|| (GetClientTeam(victim) == GetClientTeam(attacker) && !Progression_NeutralFight(victim, attacker))
		|| (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER))
	{
		return Plugin_Continue;
	}
	if (Titan_IsForcedRobot(victim) || Titan_IsForcedRobot(attacker))
	{
		return Plugin_Continue; // staff brought this robot in or changed it: no XP, no stats (#1639)
	}
	if (Titan_IsPlayerBoss(attacker))
	{
		return Plugin_Continue; // a boss through a "Be the …" item: its kills earn nothing (#1229)
	}
	bool mvm = Gamemode_IsMvM();
	bool botVictim = IsFakeClient(victim);
	// The idle detector's state of the victim; the server applies the 0 XP rule.
	// Only the XP goes: the kill, assist and death still count in the stats (#799).
	bool afkVictim = !botVictim && Gamemode_IsIdle(victim);
	if (!botVictim)
	{
		Progression_Stat(victim, IsFakeClient(attacker) && mvm ? "robotDeaths" : "deaths");
	}
	if (victim == attacker)
	{
		return Plugin_Continue;
	}
	Stats_OnKill(event, attacker);
	Breakthroughs_OnKill(attacker, assister, victim);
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
			Progression_Stat(assister, "assists");
			Economy_AwardXP(assister, victim, Awards_Milli(15.0), "assist", "Assist", afkVictim);
		}
	}
	if (botVictim && mvm)
	{
		if (giant)
		{
			Economy_AwardXP(attacker, victim, Awards_Milli(15.0), "giantKill", "Giant Robot Destroyed");
			Progression_Stat(attacker, "giantsKilled");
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
		MultiKill_OnKill(attacker, victim, afkVictim); // first, so the hint ends on the kill; chat names the bonus
		Economy_AwardXP(attacker, victim, Awards_Milli(30.0), "kill", "Kill", afkVictim);
		Progression_Stat(attacker, "kills");
	}
	return Plugin_Continue;
}

/**
 * Zombie Mod (zombiemod.smx): `attacker` infected `client`, 0 when nobody did. Pays like a zombie's kill
 * (#3817). The victim is alive and a zombie by now; one who really died had a player_death that paid.
 */
public void ZM_OnInfected(int client, int attacker)
{
	if (!Titan_IsValidClient(client) || !Titan_IsValidClient(attacker) || client == attacker || !IsPlayerAlive(client)
		|| Titan_IsForcedRobot(client) || Titan_IsForcedRobot(attacker) || Titan_IsPlayerBoss(attacker))
	{
		return;
	}
	Economy_AwardXP(attacker, client, Awards_Milli(0.1), "zombieKill", "Infected", !IsFakeClient(client) && Gamemode_IsIdle(client));
}

public void Event_ProgressionRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (Round_Seconds() < 60.0)
	{
		return;
	}
	int winner = event.GetInt("team");
	bool mvm = Gamemode_PlayingMvM();
	if (mvm && Titan_HumansOnBlu())
	{
		// A lost wave is a round won for BLU, also when the players are there themselves (#4155).
		winner = winner == view_as<int>(TFTeam_Blue) ? view_as<int>(TFTeam_Red) : view_as<int>(TFTeam_Blue);
	}
	// Legacy: no win XP when the losing team is empty (Economy_NobodyBeaten).
	int loser = winner == view_as<int>(TFTeam_Red) ? view_as<int>(TFTeam_Blue) : view_as<int>(TFTeam_Red);
	bool emptyLoser = (winner == view_as<int>(TFTeam_Red) || winner == view_as<int>(TFTeam_Blue))
		&& Economy_NobodyBeaten(GetTeamClientCount(loser), GetTeamClientCount(winner), Gamemode_IsZombie());
	bool arena = FindEntityByClassname(-1, "tf_logic_arena") != -1;
	bool slender = TitanSlender_IsRunning();
	int paid, afk, winners, others;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Economy_IsHuman(client))
		{
			continue;
		}
		if (!mvm && GetClientTeam(client) < view_as<int>(TFTeam_Red))
		{
			continue; // not in the round
		}
		bool won = slender ? TitanSlender_Won(winner, TitanSlender_InRound(client)) : GetClientTeam(client) == winner;
		if (won)
		{
			if (mvm || (emptyLoser && !slender))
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
			winners++;
		}
		else if (mvm)
		{
			Progression_PayMvm(client, 100.0 * Progression_FastShare(), "waveFinished", "Wave Finished", false, paid, afk);
		}
		else
		{
			Economy_AwardXP(client, 0, Awards_Milli(300.0), "roundComplete", "Round Complete");
			others++;
		}
	}
	if (slender)
	{
		LogMessage("Slender round XP: %s, %d players won, %d others finished the round.",
			winner == view_as<int>(TFTeam_Red) ? "RED got out" : "the boss won", winners, others);
	}
	Progression_LogAfk("waveFinished", paid, afk);
}

/** The plain XP of an MvM wave or mission, for a player who was there for it. Counts who got it. */
static void Progression_PayMvm(int client, float xp, const char[] reason, const char[] label, bool mission, int &paid, int &afk)
{
	if (GetClientTeam(client) < view_as<int>(TFTeam_Red))
	{
		return; // watches only (#2747)
	}
	int away, alive;
	// Asked, it knows who was there; without it nobody a bot plays for is paid (#4247).
	bool asked = GetFeatureStatus(FeatureType_Native, "TitanMvm_NoXpFor") == FeatureStatus_Available;
	if (asked && TitanMvm_NoXpFor(client, mission, away, alive))
	{
		char steamId[24];
		if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
		{
			strcopy(steamId, sizeof(steamId), "unknown");
		}
		if (away == 0)
		{
			LogMessage("afk xp: %s: none for %s, no class", reason, steamId);
		}
		else
		{
			LogMessage("afk xp: %s: none for %s, AFK for %d of %d s", reason, steamId, away, alive);
		}
		afk++;
		return;
	}
	if (Economy_AwardXP(client, 0, Awards_Milli(xp), reason, label, false, asked) > 0)
	{
		paid++;
	}
}

static void Progression_LogAfk(const char[] reason, int paid, int afk)
{
	if (afk > 0)
	{
		LogMessage("afk xp: %s: paid to %d players, none to %d who were AFK or had no class", reason, paid, afk);
	}
}

/**
 * MvM Fast mode (titan-mvm, titan_mvm_fast, #1150): 30,000 starting cash and waves
 * that ready up on their own make missions quick, so wave and mission XP is halved. Also
 * after it was voted off, for the rest of a mission somebody got the extra cash in (#2729).
 */
static float Progression_FastShare()
{
	if (GetFeatureStatus(FeatureType_Native, "TitanMvm_FastMission") == FeatureStatus_Available)
	{
		return TitanMvm_FastMission() ? 0.5 : 1.0;
	}
	ConVar fast = FindConVar("titan_mvm_fast");
	return fast != null && fast.BoolValue ? 0.5 : 1.0;
}

public void Event_ProgressionWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	if (Gamemode_MvMWave(false) == Gamemode_MvMWave(true))
	{
		return;
	}
	int paid, afk;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client))
		{
			Progression_PayMvm(client, 200.0 * Progression_FastShare(), "waveCompleted", "Wave Completed", false, paid, afk);
		}
	}
	Progression_LogAfk("waveCompleted", paid, afk);
}

/** 1.0, and less for a mission that is too short for rewards. */
static float Progression_MissionShare()
{
	return GetFeatureStatus(FeatureType_Native, "TitanMvm_MissionXpPercent") == FeatureStatus_Available
		? float(TitanMvm_MissionXpPercent()) / 100.0
		: 1.0;
}

public void Event_ProgressionMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	float xp = 2000.0 * Progression_FastShare() * Progression_MissionShare();
	int paid, afk;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client))
		{
			Progression_PayMvm(client, xp, "missionCompleted", "Mission Completed", true, paid, afk);
		}
	}
	Progression_LogAfk("missionCompleted", paid, afk);
}

public void Event_ProgressionTankKilled(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Economy_IsHuman(client) && GetClientTeam(client) >= view_as<int>(TFTeam_Red))
		{
			Economy_AwardXP(client, 0, Awards_Milli(50.0), "tankDestroyed", "Tank Destroyed");
		}
	}
}
