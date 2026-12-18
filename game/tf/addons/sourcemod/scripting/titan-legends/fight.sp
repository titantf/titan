// titan-legends: the fight. Every hit on the legend robot is capped at 150 and
// scored on `legend:<id>` for a human attacker (law `boss_damage` like
// titan-seasonal/boss.sp); damage no player dealt (falls, map hazards) is
// blocked unless it kills, so the pool loses exactly the robot health: the
// scored hits plus `remaining` of `legend.killed`. A lost wave with the
// legend alive is `legend.wave.lost` (once per wave). Everything else a
// player does (a Titan Law code of the damage table, on any server) is
// `legend:do:<code>`: it hits the legend at the front (Fight_OnLaw).

public Action Fight_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype,
	int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	if (victim != g_iBoss || damage <= 0.0)
	{
		return Plugin_Continue;
	}
	int health = GetClientHealth(victim);
	if (attacker == victim)
	{
		damage = 0.0;
		return Plugin_Changed;
	}
	if (attacker < 1 || attacker > MaxClients || !IsClientInGame(attacker))
	{
		// A kill trigger (pit, trigger_hurt) still kills: its health is `remaining`.
		if (damage >= float(health))
		{
			g_iBossFatalRemaining = health;
			return Plugin_Continue;
		}
		damage = 0.0;
		return Plugin_Changed;
	}
	if (GetClientTeam(attacker) == GetClientTeam(victim))
	{
		return Plugin_Continue;
	}
	float capped = Legends_CapHit(damage);
	int credited = Legends_Credit(capped, health);
	if (credited > 0 && g_bApi && !IsFakeClient(attacker) && !Legends_IsTestBoss())
	{
		char key[48];
		Format(key, sizeof(key), "%s:%s", TITAN_COUNTER_LEGEND, g_Boss.id);
		TitanAPI_AddCounter(attacker, key, credited);
	}
	Legends_Law(attacker, LAW_BOSS_DAMAGE, credited);
	if (inflictor != attacker)
	{
		Legends_Law(inflictor, LAW_BOSS_DAMAGE, credited);
	}
	if (credited >= health)
	{
		g_iBossFatalRemaining = health - credited;
	}
	if (capped != damage)
	{
		damage = capped;
		return Plugin_Changed;
	}
	return Plugin_Continue;
}

public void Fight_OnTakeDamagePost(int victim, int attacker, int inflictor, float damage, int damagetype,
	int weapon, const float damageForce[3], const float damagePosition[3], int damagecustom)
{
	// Runs before TF2 kills the player: health <= 0 here means this hit kills.
	int health = victim == g_iBoss ? GetClientHealth(victim) : 0;
	if (health <= 0)
	{
		return;
	}
	// Still standing: a "fatal" hit that was not (rounding, healing) does not count.
	g_iBossLastHealth = health;
	g_iBossFatalRemaining = -1;
}

public void Fight_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	if (g_iBoss == 0 || event.GetInt("userid") != g_iBossUserId)
	{
		return;
	}
	if (event.GetInt("death_flags") & 32)
	{
		return; // feign death
	}
	Fight_Killed(GetClientOfUserId(event.GetInt("attacker")));
}

static void Fight_Killed(int attacker)
{
	int victim = g_iBoss;
	bool test = Legends_IsTestBoss();
	int remaining = Legends_Remaining(g_iBossFatalRemaining, g_iBossLastHealth, g_iBossRobotHealth);
	char legendId[32], title[128], color[8];
	strcopy(legendId, sizeof(legendId), g_Boss.id);
	Legends_Title(g_Boss, title, sizeof(title));
	Legends_TeamColor(g_Boss, color, sizeof(color));
	Spawn_Clear();
	bool byPlayer = attacker != victim && Legends_IsHuman(attacker);
	if (g_bApi && !test)
	{
		TitanAPI_FlushCounters(0, true);
		JSONObject payload = new JSONObject();
		char steamId[32];
		if (byPlayer && TitanAPI_GetSteamId64(attacker, steamId, sizeof(steamId)))
		{
			payload.SetString("killer", steamId);
		}
		else
		{
			payload.SetNull("killer");
		}
		payload.SetString("legendId", legendId);
		payload.SetInt("remaining", remaining);
		TitanAPI_Emit(0, TITAN_EV_LEGEND_KILLED, payload, TITAN_EV_LEGEND_KILLED_FLAGS);
		delete payload;
	}
	if (byPlayer)
	{
		char attackerName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(attacker, attackerName, sizeof(attackerName), "\x05");
		Titan_PrintNamed(0, "\x07%s%s\x01 was destroyed by %s!", color, title, attackerName);
	}
	else
	{
		PrintToChatAll("\x07%s%s\x01 was destroyed!", color, title);
	}
	EmitSoundToAll(LEGENDS_KILL_SOUND);
}

/** The legend left the fight (beaten elsewhere, asleep): no kill is reported. */
void Fight_Despawn(const char[] reason)
{
	if (g_iBoss == 0)
	{
		return;
	}
	int client = g_iBoss;
	char title[128], color[8];
	Legends_Title(g_Boss, title, sizeof(title));
	Legends_TeamColor(g_Boss, color, sizeof(color));
	Spawn_Clear();
	if (IsClientInGame(client) && IsPlayerAlive(client))
	{
		ForcePlayerSuicide(client);
	}
	PrintToChatAll("\x07%s%s\x01 %s.", color, title, reason);
}

void Fight_OnDisconnect(int client)
{
	if (client == g_iBoss)
	{
		Spawn_Clear();
	}
}

/* --------------------------------- waves ---------------------------------- */

static void Fight_OpenWindow()
{
	if (!g_bRobotServer)
	{
		return;
	}
	if (g_iBoss != 0)
	{
		Spawn_Clear();
	}
	g_bWindowOpen = true;
	g_fWindowOpenedAt = GetEngineTime();
	g_bSpawnedThisWindow = false;
	g_bWaveLostSent = false;
}

static void Fight_CloseWindow()
{
	g_bWindowOpen = false;
	if (g_iBoss != 0)
	{
		Spawn_Clear();
	}
}

/** The robots won with the legend alive: it heals 2% of its pool (server side). */
static void Fight_WaveLost()
{
	if (g_bWaveLostSent || g_iBoss == 0 || !IsPlayerAlive(g_iBoss) || Legends_CountHumans() == 0)
	{
		return;
	}
	g_bWaveLostSent = true;
	if (g_bApi && !Legends_IsTestBoss())
	{
		JSONObject payload = new JSONObject();
		payload.SetString("legendId", g_Boss.id);
		TitanAPI_Emit(0, TITAN_EV_LEGEND_WAVE_LOST, payload, TITAN_EV_LEGEND_WAVE_LOST_FLAGS);
		delete payload;
	}
	char title[128], color[8];
	Legends_Title(g_Boss, title, sizeof(title));
	Legends_TeamColor(g_Boss, color, sizeof(color));
	PrintToChatAll("\x07%s%s\x01 won the wave and heals 2%% of its health.", color, title);
}

public void Fight_OnWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	Fight_OpenWindow();
}

public void Fight_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	// Machine Attacks opens on mvm_begin_wave; Attack on Teufort on each round.
	if (!Legends_IsMvM())
	{
		Fight_OpenWindow();
	}
}

public void Fight_OnWaveComplete(Event event, const char[] name, bool dontBroadcast)
{
	Fight_CloseWindow();
}

public void Fight_OnWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	Fight_WaveLost();
	Fight_CloseWindow();
}

public void Fight_OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	if (event.GetInt("team") == view_as<int>(TFTeam_Blue))
	{
		Fight_WaveLost();
	}
	Fight_CloseWindow();
}

/** The legend's robot and pool on every human's HUD (each power tick). */
void Fight_ShowHud()
{
	if (g_iBoss == 0 || !IsPlayerAlive(g_iBoss))
	{
		return;
	}
	char title[128], robot[16], robotMax[16], pool[16];
	Legends_Title(g_Boss, title, sizeof(title));
	Titan_FormatNumber(GetClientHealth(g_iBoss), robot, sizeof(robot));
	Titan_FormatNumber(g_iBossRobotHealth, robotMax, sizeof(robotMax));
	Titan_FormatNumber(g_Boss.health, pool, sizeof(pool));
	if (g_Boss.blu)
	{
		SetHudTextParams(-1.0, 0.12, 1.1, 153, 204, 255, 255, 0, 0.0, 0.0, 0.0);
	}
	else
	{
		SetHudTextParams(-1.0, 0.12, 1.1, 255, 64, 64, 255, 0, 0.0, 0.0, 0.0);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Legends_IsHuman(client))
		{
			ShowSyncHudText(client, g_hHud, "%s\nRobot %s / %s HP · Legend %s HP left", title, robot, robotMax, pool);
		}
	}
}

/**
 * Titan_OnLaw: while a legend is awake, a human's Law code of the damage table
 * becomes counter `legend:do:<code>` (the count, or the amount for heal and
 * headshot damage); the API turns it into damage on the front legend.
 */
void Fight_OnLaw(int client, const char[] code, int amount)
{
	if (!g_bApi || amount <= 0 || !Legends_IsHuman(client) || !Poll_IsLive() || !Legends_IsPlayCode(code))
	{
		return;
	}
	char key[64];
	FormatEx(key, sizeof(key), "legend:do:%s", code);
	TitanAPI_AddCounter(client, key, amount);
}
