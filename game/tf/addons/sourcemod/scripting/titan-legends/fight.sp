// titan-legends: the fight. Every hit on the legend robot is capped at 150 (a
// robot server's legend still takes the whole hit, mvm-boss.sp #1294) and
// scored on `legend:<id>` for a human attacker (law `boss_damage` like
// titan-seasonal/boss.sp); damage no player dealt (falls, map hazards) is
// blocked unless it kills, so the pool loses exactly the robot's pool points
// (its health, but on x1000 only a part of it, spawn-options.sp #1464): the
// scored hits plus `remaining` of `legend.killed`. A lost wave with the
// legend alive is `legend.wave.lost` (once per wave). Everything else a
// player does (a Titan Law code of the damage table, on any server) is
// `legend:do:<code>`: it hits the legend at the front (Fight_OnLaw). The HUD
// shows the legend's health and each player's own damage on this robot.
// On a normal server the legend is neutral (#862, neutral.sp): a hit from
// either team scores the same way, and a fatal hit from its own side of the
// moment moves it across first so TF2 credits a normal kill and assists.
// A legend that is not the pool's (an admin's test, a Legend Egg, #1075;
// admin.sp Legends_ReportsPool) reports no counters, kill or wave lost, and
// the Law codes of hitting or killing it do not hit the front legend.
// Several legends can be out at once (#1080): each hit, kill, credit and HUD
// line is the slot's of the legend that was hit (globals.sp Legends_SlotOf).
// Each hit, Law code and kill carries the attacker's class, weapon and team
// for the contribution ledger (#1118): the last three parts of the counter
// key, and `killerClass`, `killerWeapon`, `killerTeam` of `legend.killed`,
// while titan_legends_ledger_detail is 1 (the default since the API from
// dbf0fff5 is live; 0 is the kill switch for an API older than that, which
// refuses the longer keys and with them the player's whole batch).

/** Userid of the last legend robot killed that was not the pool's, and when (its kill's Law code comes after). */
static int s_iUnreportedVictim;
static float s_fUnreportedAt;

/** titan_legends_ledger_detail: hits, Law codes and kills carry the attacker's detail (#1118). */
static ConVar s_cvLedgerDetail;

void Fight_Init()
{
	s_cvLedgerDetail = CreateConVar("titan_legends_ledger_detail", "1",
		"Legend hits, Law codes and kills send the attacker's class, weapon and team for the contribution ledger (#1118): 1 on (needs the API from dbf0fff5), 0 off",
		_, true, 0.0, true, 1.0);
}

/** Item definition index of a weapon entity, -1 when it has none (a sentry, the world). */
static int Fight_Defindex(int weapon)
{
	if (weapon > MaxClients && IsValidEntity(weapon) && HasEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex"))
	{
		return GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex");
	}
	return -1;
}

/**
 * `client`'s ledger detail with the item `defindex` (-1 not known) as the
 * counter key's tail `:<class>:<defindex>:<team>` (#1118); "" while off.
 */
static void Fight_Detail(int client, int defindex, char[] out, int maxlen)
{
	out[0] = '\0';
	if (s_cvLedgerDetail != null && s_cvLedgerDetail.BoolValue)
	{
		char parts[40];
		Legends_DetailParts(view_as<int>(TF2_GetPlayerClass(client)), defindex, GetClientTeam(client), parts, sizeof(parts));
		FormatEx(out, maxlen, ":%s", parts);
	}
}

public Action Fight_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype,
	int &weapon, float damageForce[3], float damagePosition[3], int damagecustom)
{
	int slot = Legends_SlotOf(victim);
	if (slot == -1 || damage <= 0.0)
	{
		return Plugin_Continue;
	}
	int health = GetClientHealth(victim);
	bool world = attacker < 1 || attacker > MaxClients || !IsClientInGame(attacker);
	if (world && damage >= float(health))
	{
		// A kill trigger (pit, trigger_hurt) still kills: its health is `remaining`.
		HitGuard_Before(slot, -1, 0);
		g_iBossFatalRemaining[slot] = health;
		return Plugin_Continue;
	}
	if (world || attacker == victim)
	{
		HitGuard_Before(slot, health, 0); // its own and the world's other hits take nothing (#1152)
		damage = 0.0;
		return Plugin_Changed;
	}
	// Robot servers: the legend's own robots do not score. A neutral legend scores from both teams.
	if (!g_bBossNeutral[slot] && GetClientTeam(attacker) == GetClientTeam(victim))
	{
		HitGuard_Before(slot, -1, 0);
		return Plugin_Continue;
	}
	float capped = Legends_CapHit(damage);
	int credited = Legends_Credit(capped, health);
	float dealt = MvmBoss_FullHits(slot) ? damage : capped; // robot servers: the whole hit (#1294)
	int real = dealt >= float(health) ? health : RoundToNearest(dealt);
	int points = SpawnOpts_PoolCredit(victim, health, real, credited); // what the pool loses (#1081, #1464)
	// Only humans score: another legend's hits never touch the pool or anyone's share (#1080).
	if (points > 0 && g_bApi && !IsFakeClient(attacker) && Legends_ReportsPool(slot) && !TitanNoPay_Is())
	{
		char key[96], detail[40];
		Fight_Detail(attacker, Fight_Defindex(weapon), detail, sizeof(detail));
		Format(key, sizeof(key), "%s:%s%s", TITAN_COUNTER_LEGEND, g_Boss[slot].id, detail);
		TitanAPI_AddCounter(attacker, key, points);
	}
	// The loot goes by this: what a bot does for an AFK player is not theirs (#4250).
	if (real > 0 && !IsFakeClient(attacker) && !TitanAutoplay_Is(attacker))
	{
		FightLog_AddYours(slot, attacker, points, real);
	}
	Legends_Law(attacker, LAW_BOSS_DAMAGE, points);
	if (inflictor != attacker)
	{
		Legends_Law(inflictor, LAW_BOSS_DAMAGE, points);
	}
	if (credited >= health || dealt >= float(health))
	{
		// A neutral legend does not cross sides here (#1079): friendly fire is on,
		// so a kill from its own side of the moment is credited as any other.
		g_iBossFatalRemaining[slot] = health - credited;
	}
	HitGuard_Before(slot, health, MvmBoss_FullHits(slot) ? -1 : RoundToCeil(capped)); // the hit can grow after this hook (#1152)
	if (dealt != damage)
	{
		damage = dealt;
		return Plugin_Changed;
	}
	return Plugin_Continue;
}

public void Fight_OnTakeDamagePost(int victim, int attacker, int inflictor, float damage, int damagetype,
	int weapon, const float damageForce[3], const float damagePosition[3], int damagecustom)
{
	// Runs before TF2 kills the player (health <= 0 here: this hit kills), once a hit above what Fight_OnTakeDamage let through is held to it (#1152).
	int slot = Legends_SlotOf(victim);
	int health = slot != -1 ? HitGuard_After(victim, slot, damage, Fight_Defindex(weapon), damagetype, damagecustom) : 0;
	if (health <= 0)
	{
		return;
	}
	// Still standing: a "fatal" hit that was not (rounding, healing) does not count.
	g_iBossLastHealth[slot] = health;
	g_iBossFatalRemaining[slot] = -1;
	BossBar_Update(victim); // the boss health bar drains (#1082)
}

public void Fight_OnPlayerDeath(Event event, const char[] name, bool dontBroadcast)
{
	int slot = Legends_SlotOfUserId(event.GetInt("userid"));
	if (slot == -1)
	{
		return;
	}
	if (event.GetInt("death_flags") & 32)
	{
		return; // feign death
	}
	int attacker = GetClientOfUserId(event.GetInt("attacker"));
	Fight_Contract(slot, attacker, GetClientOfUserId(event.GetInt("assister")));
	Fight_Killed(slot, attacker, event.GetInt("weapon_def_index", -1));
}

/** The legend of `slot` died, killed by `attacker` with the item `defindex` (-1 not known). */
static void Fight_Killed(int slot, int attacker, int defindex)
{
	int victim = g_iBoss[slot];
	bool report = Legends_ReportsPool(slot);
	if (!report)
	{
		s_iUnreportedVictim = g_iBossUserId[slot];
		s_fUnreportedAt = GetGameTime();
	}
	int remaining = SpawnOpts_Remaining(victim, Legends_Remaining(g_iBossFatalRemaining[slot], g_iBossLastHealth[slot], g_iBossRobotHealth[slot]));
	char legendId[32], title[128], color[8];
	strcopy(legendId, sizeof(legendId), g_Boss[slot].id);
	Legends_Title(g_Boss[slot], title, sizeof(title));
	Legends_TeamColor(g_Boss[slot], color, sizeof(color));
	Spawn_Clear(slot);
	bool byPlayer = attacker != victim && Legends_IsHuman(attacker);
	if (g_bApi && report)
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
		if (byPlayer && s_cvLedgerDetail.BoolValue)
		{
			// The killer's detail for the ledger (#1118); a part not known is left out.
			char cls[16], team[8];
			Legends_ClassKey(view_as<int>(TF2_GetPlayerClass(attacker)), cls, sizeof(cls));
			Legends_TeamKey(GetClientTeam(attacker), team, sizeof(team));
			if (cls[0] != '\0')
			{
				payload.SetString("killerClass", cls);
			}
			if (Legends_IsDefindex(defindex))
			{
				payload.SetInt("killerWeapon", defindex);
			}
			if (team[0] != '\0')
			{
				payload.SetString("killerTeam", team);
			}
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

/** The legend of `slot` left the fight (beaten elsewhere, asleep, removed): no kill is reported. dying: TF2 is killing its robot right now (#1840). */
void Fight_Despawn(int slot, const char[] reason, bool dying = false)
{
	int client = g_iBoss[slot];
	if (client == 0)
	{
		return;
	}
	char title[128], color[8];
	Legends_Title(g_Boss[slot], title, sizeof(title));
	Legends_TeamColor(g_Boss[slot], color, sizeof(color));
	Spawn_Clear(slot);
	if (!dying && IsClientInGame(client) && IsPlayerAlive(client))
	{
		ForcePlayerSuicide(client);
	}
	PrintToChatAll("\x07%s%s\x01 %s.", color, title, reason);
}

void Fight_OnDisconnect(int client)
{
	FightLog_KeepYours(client);
	FightLog_ClearYours(client);
	int slot = Legends_SlotOf(client);
	if (slot != -1)
	{
		Spawn_Clear(slot, true); // no rename while it leaves (#998)
	}
}

/* --------------------------------- waves ---------------------------------- */

static void Fight_OpenWindow()
{
	if (!g_bRobotServer)
	{
		return;
	}
	Spawn_ClearAll();
	g_bWindowOpen = true;
	g_fWindowOpenedAt = GetEngineTime();
	g_bSpawnedThisWindow = false;
	g_bWaveLostSent = false;
	if (!Legends_StoryAllows(g_bStoryMap, false))
	{
		// #1155: the story's own boss takes this wave; the log line is the proof.
		char path[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH];
		GetCurrentMap(path, sizeof(path));
		GetMapDisplayName(path, map, sizeof(map));
		LogMessage("Legends: wave legend skipped on %s: a story-boss map (titan_legends_story_maps, #1155), only sm_spawnlegend brings one", map);
	}
}

static void Fight_CloseWindow()
{
	g_bWindowOpen = false;
	Spawn_ClearAll();
}

/**
 * The robots won with legends alive: each heals 2% of its pool, 4% in its last
 * stand (server side), once per wave. `team`: only the legends of that side (0 any).
 */
static void Fight_WaveLost(int team)
{
	if (g_bWaveLostSent || Legends_CountHumans() == 0)
	{
		return;
	}
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		int boss = g_iBoss[slot];
		if (boss == 0 || !IsPlayerAlive(boss) || (team != 0 && g_iBossTeam[slot] != team)
			|| !Legends_ReportsPool(slot)) // an egg or a test has no pool to heal (#1974)
		{
			continue;
		}
		g_bWaveLostSent = true;
		if (g_bApi)
		{
			JSONObject payload = new JSONObject();
			payload.SetString("legendId", g_Boss[slot].id);
			TitanAPI_Emit(0, TITAN_EV_LEGEND_WAVE_LOST, payload, TITAN_EV_LEGEND_WAVE_LOST_FLAGS);
			delete payload;
		}
		char title[128], color[8];
		Legends_Title(g_Boss[slot], title, sizeof(title));
		Legends_TeamColor(g_Boss[slot], color, sizeof(color));
		bool lastStand = StrEqual(g_Boss[slot].phase, "lastStand");
		PrintToChatAll("\x07%s%s\x01 won the wave and heals %d%% of its health.", color, title, lastStand ? 4 : 2);
	}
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
	Fight_WaveLost(0);
	Fight_CloseWindow();
}

public void Fight_OnRoundWin(Event event, const char[] name, bool dontBroadcast)
{
	// The legend's side won (BLU, or RED while the humans play BLU on Attack on Teufort).
	if (g_bRobotServer)
	{
		Fight_WaveLost(event.GetInt("team"));
	}
	// Neutral legends (#862) leave at the round end; they never count toward a win.
	if (!g_bRobotServer)
	{
		for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
		{
			Fight_Despawn(slot, "left at the round end");
		}
	}
	Fight_CloseWindow();
}

/** The slot `client`'s HUD shows: the legend they hit last, else the one with the lowest health share. */
static int Fight_HudSlot(int client)
{
	int slot = g_iHudSlot[client];
	if (slot != -1 && g_iBoss[slot] != 0 && IsPlayerAlive(g_iBoss[slot]) && g_iBossDealt[slot][client] > 0)
	{
		return slot;
	}
	int best = -1;
	float bestShare = 2.0;
	for (int i = 0; i < MAX_LEGENDS_ACTIVE; i++)
	{
		int boss = g_iBoss[i];
		if (boss == 0 || !IsPlayerAlive(boss))
		{
			continue;
		}
		float share = g_iBossRobotHealth[i] > 0 ? float(GetClientHealth(boss)) / float(g_iBossRobotHealth[i]) : 1.0;
		if (share < bestShare)
		{
			best = i;
			bestShare = share;
		}
	}
	return best;
}

/**
 * The legend's name, its health and "Your damage" on every human's HUD, once a second (the
 * power tick of the first legend out calls it): each human sees the legend they hit last,
 * else the one with the lowest health share, and how many are out. The health is always
 * there, as the points it has now and in total in this fight (#1839). Three lines: the
 * texts under it start at TITAN_HUD_NEWS_Y.
 */
void Fight_ShowHud(int ticking)
{
	if (Legends_SlotOf(ticking) != Legends_FirstSlot())
	{
		return;
	}
	int alive = 0;
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] != 0 && IsPlayerAlive(g_iBoss[slot]))
		{
			alive++;
		}
	}
	if (alive == 0)
	{
		return;
	}
	char title[128], health[16], total[16], yours[16], more[40];
	more[0] = '\0';
	if (alive > 1)
	{
		FormatEx(more, sizeof(more), " · %d legends are out", alive);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Legends_IsHuman(client))
		{
			continue;
		}
		int slot = Fight_HudSlot(client);
		if (slot == -1)
		{
			continue;
		}
		Legends_Title(g_Boss[slot], title, sizeof(title));
		Titan_FormatNumber(GetClientHealth(g_iBoss[slot]), health, sizeof(health));
		Titan_FormatNumber(g_iBossRobotHealth[slot], total, sizeof(total));
		Titan_FormatNumber(g_iBossDealt[slot][client], yours, sizeof(yours));
		if (g_Boss[slot].blu)
		{
			SetHudTextParams(-1.0, TITAN_HUD_TOP_Y, 1.1, 153, 204, 255, 255, 0, 0.0, 0.0, 0.0);
		}
		else
		{
			SetHudTextParams(-1.0, TITAN_HUD_TOP_Y, 1.1, 255, 64, 64, 255, 0, 0.0, 0.0, 0.0);
		}
		ShowSyncHudText(client, g_hHud, "%s\n%s / %s HP\nYour damage: %s%s", title, health, total, yours, more);
	}
}

/**
 * Titan_OnLaw: while a legend is awake, a human's Law code of the damage table
 * becomes counter `legend:do:[<legendId>:]<code>:<class>:<defindex>:<team>`
 * (the count, or the amount for heal and headshot damage; the weapon in hand
 * for a code that has one, #1118); the API turns it into damage on that legend
 * (Target_PlayLegend, #871), else the rotation's target. Not when `victim` is
 * a legend robot that is not the pool's (test, egg).
 */
void Fight_OnLaw(int client, const char[] code, int amount, int victim)
{
	if (!g_bApi || amount <= 0 || !Legends_IsHuman(client) || !Poll_IsLive() || !Legends_IsPlayCode(code))
	{
		return;
	}
	int slot = Legends_SlotOf(victim);
	if (victim > 0 && victim <= MaxClients && IsClientInGame(victim)
		&& ((slot != -1 && !Legends_ReportsPool(slot))
			|| (GetClientUserId(victim) == s_iUnreportedVictim && GetGameTime() - s_fUnreportedAt < 2.0)))
	{
		return;
	}
	char key[112], detail[40], id[40];
	int weapon = Legends_CodeHasWeapon(code) ? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
	Fight_Detail(client, Fight_Defindex(weapon), detail, sizeof(detail));
	Target_PlayLegend(client, slot, id, sizeof(id)); // the legend it counts for (#871), "" the target
	FormatEx(key, sizeof(key), "legend:do:%s%s%s", id, code, detail);
	TitanAPI_AddCounter(client, key, amount);
}
