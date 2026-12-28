// titan-mvm: run modifiers (#883, ported from Renown's playlist.inc, playlist_effects.inc and
// playlist_no_respawn.inc, AGPL-3.0). On mvm_ maps (not Machine Attacks or the other special
// maps) the defenders may turn modifiers on for the
// rest of the mission, between waves: an admin at once, anyone else by a vote (mods-menu.sp).
//
//   Glass Cannon: defender hits on robots and tanks do titan_mvm_mods_glass (1.5x) damage, and
//     robot hits on defenders too.
//   Low Gravity: every player falls at titan_mvm_mods_gravity (40%) of the normal gravity.
//   Bloodlust: a defender who destroys a robot heals titan_mvm_mods_bloodlust (10%) of their max
//     health (a share, not Renown's flat 40, so it still matters at x1000 health).
//   Hardcore and No Respawns: mods-respawn.sp.
//
// Low Gravity sets each player's own gravity, not sv_gravity: titan-server puts sv_gravity back to
// 800 every minute on MvM servers, with a chat line each time. It waits while Chaos mode (#693) is
// on, which has a Low Gravity of its own for the defenders.
//
// Modifiers end when the mission is won, another mission loads or it starts over (a lower wave
// without a jump to it, #3012), when everyone left (#3630) and at the map's end.
//
// titan-mvm.sp calls Mods_Init, Mods_OnMapStart, Mods_OnMapEnd, Mods_OnPluginEnd,
// Mods_OnDisconnect and Mods_OnEntityCreated.

ConVar g_cvMods;
ConVar g_cvModsGlass;
ConVar g_cvModsGravity;
ConVar g_cvModsBloodlust;

int g_iMods;                                    // bits of the modifiers on
int g_iModsSerial;                              // goes up each time every modifier ends
static char g_sModsPopfile[PLATFORM_MAX_PATH];  // the mission they came on in
static int g_iModsWave;                         // the highest wave seen since
static bool g_bModsGravity;                     // players' gravity is set by Low Gravity

void Mods_Init()
{
	g_cvMods = CreateConVar("titan_mvm_mods", "1", "Run modifiers (#883): Glass Cannon, Low Gravity, Bloodlust, Hardcore and No Respawns for the rest of a mission on mvm_ maps (sm_mvmmod; 0 off)", _, true, 0.0, true, 1.0);
	g_cvModsGlass = CreateConVar("titan_mvm_mods_glass", "1.5", "Glass Cannon: damage scale of defender hits on robots and tanks, and of robot hits on defenders", _, true, 1.0, true, 5.0);
	g_cvModsGravity = CreateConVar("titan_mvm_mods_gravity", "0.4", "Low Gravity: each player's share of the normal gravity", _, true, 0.1, true, 1.0);
	g_cvModsBloodlust = CreateConVar("titan_mvm_mods_bloodlust", "10", "Bloodlust: percent of their max health a defender heals for each robot they destroy", _, true, 1.0, true, 100.0);
	HookEvent("player_spawn", Event_ModsSpawn);
	HookEvent("player_death", Event_ModsDeath);
	HookEvent("player_team", Event_ModsTeam);
	HookEvent("mvm_mission_complete", Event_ModsMissionComplete, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_ModsJump, EventHookMode_PostNoCopy);
	CreateTimer(1.0, Timer_Mods, _, TIMER_REPEAT);
	Mods_MenuInit();
	Mods_RespawnInit();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			Mods_HookDamage(client);
		}
	}
	int tank = -1;
	while ((tank = FindEntityByClassname(tank, "tank_boss")) != -1)
	{
		Mods_HookDamage(tank);
	}
}

void Mods_OnMapStart()
{
	Mods_Clear(false);
	g_sModsPopfile[0] = '\0';
	g_iModsWave = 0;
}

void Mods_OnMapEnd()
{
	Mods_Clear(false);
}

void Mods_OnPluginEnd()
{
	Mods_Clear(false);
}

void Mods_OnDisconnect(int client)
{
	if (client < 1 || client > MaxClients)
	{
		return;
	}
	Mods_ForgetDown(client);
	if (g_iMods != 0 && Mvm_LastLeaves(client))
	{
		Mods_Clear(false);
		LogMessage("titan-mvm: run modifiers ended: everyone left");
		return;
	}
	// The last defender standing may be leaving.
	Mods_CheckWipeSoon();
}

void Mods_OnEntityCreated(int entity, const char[] classname)
{
	if (entity <= MaxClients)
	{
		return;
	}
	if (StrEqual(classname, "tank_boss", false))
	{
		Mods_HookDamage(entity);
	}
	else if (StrEqual(classname, "entity_revive_marker", false))
	{
		Mods_MarkerCreated(entity);
	}
}

/** Modifiers may run here now: the convar, a normal mvm_ map and MvM on. */
bool Mods_Allowed()
{
	return g_cvMods.BoolValue && Mvm_MapContains("mvm_") && !Mvm_IsSpecial() && Mvm_Playing();
}

bool Mods_Has(int mod)
{
	return Mods_BitOn(g_iMods, mod);
}

bool Mods_IsDefender(int client)
{
	return Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Red);
}

bool Mods_IsRobot(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && IsFakeClient(client)
		&& !IsClientSourceTV(client) && !IsClientReplay(client) && GetClientTeam(client) == view_as<int>(TFTeam_Blue);
}

/** What a modifier does, with this server's numbers. */
void Mods_Describe(int mod, char[] out, int maxlen)
{
	switch (mod)
	{
		case MODS_GLASS:
		{
			Format(out, maxlen, "defenders deal and take %d%% more damage", RoundToNearest((g_cvModsGlass.FloatValue - 1.0) * 100.0));
		}
		case MODS_GRAVITY:
		{
			Format(out, maxlen, "gravity drops to %d%%", RoundToNearest(g_cvModsGravity.FloatValue * 100.0));
		}
		case MODS_BLOODLUST:
		{
			Format(out, maxlen, "each robot you destroy heals %d%% of your max health", RoundToNearest(g_cvModsBloodlust.FloatValue));
		}
		case MODS_HARDCORE:
		{
			strcopy(out, maxlen, "no grave revives, the downed are back when the wave ends");
		}
		case MODS_NO_RESPAWNS:
		{
			strcopy(out, maxlen, "the downed stay down until a grave revive, and a wipe restarts the wave");
		}
		default:
		{
			out[0] = '\0';
		}
	}
}

/** Turns one modifier on or off, with its effects. The caller tells the players. */
void Mods_Set(int mod, bool on)
{
	if (mod < 0 || mod >= MODS_COUNT || Mods_Has(mod) == on)
	{
		return;
	}
	if (g_iMods == 0)
	{
		Mvm_Popfile(g_sModsPopfile, sizeof(g_sModsPopfile));
		g_iModsWave = Mvm_CurrentWave();
	}
	g_iMods = Mods_With(g_iMods, mod, on);
	if (g_iMods == 0)
	{
		g_iModsSerial++;
	}
	if (mod == MODS_HARDCORE && on)
	{
		Mods_KillMarkers();
	}
	Mods_SyncGravity();
	Mods_TickRespawns();
	char name[32];
	Mods_Name(mod, name, sizeof(name));
	LogMessage("titan-mvm: run modifier %s %s (popfile %s, wave %d)", name, on ? "on" : "off", g_sModsPopfile, Mvm_CurrentWave());
}

/** Chat line for a modifier turned on or off by `by` (a styled name or "The defenders"). */
void Mods_Announce(int mod, bool on, const char[] by)
{
	char name[32], line[128];
	Mods_Name(mod, name, sizeof(name));
	Mods_Describe(mod, line, sizeof(line));
	if (on)
	{
		Titan_PrintToChatAll("%s turned %s%s%s on for the rest of the mission: %s.", by, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT, line);
		if (mod == MODS_GRAVITY && g_bChaosOn) // Mods_SyncGravity waits (#3774)
		{
			Titan_PrintToChatAll("%s starts when Chaos mode ends: Chaos has a Low Gravity of its own.", name);
		}
	}
	else
	{
		Titan_PrintToChatAll("%s turned %s%s%s off.", by, TITAN_COLOR_GOLD, name, TITAN_COLOR_DEFAULT);
	}
}

/** Every modifier ends, with a chat line. */
void Mods_EndAll(const char[] why)
{
	if (g_iMods == 0)
	{
		return;
	}
	Mods_Clear(true);
	LogMessage("titan-mvm: run modifiers ended: %s", why);
	Titan_PrintToChatAll("The run modifiers ended: %s.", why);
}

/** Every modifier off: gravity and RED's respawn time go back. */
static void Mods_Clear(bool respawnDowned)
{
	if (g_iMods != 0)
	{
		g_iModsSerial++;
	}
	g_iMods = 0;
	Mods_SyncGravity();
	Mods_ReleaseRespawns(respawnDowned);
}

public Action Timer_Mods(Handle timer)
{
	if (g_iMods != 0)
	{
		Mods_CheckMission();
	}
	Mods_SyncGravity();
	Mods_TickRespawns();
	Mods_TickDown();
	return Plugin_Continue;
}

/** A jump to another wave (a vote or staff) is the same run: the modifiers stay (#3012). */
public void Event_ModsJump(Event event, const char[] name, bool dontBroadcast)
{
	if (CashCarry_Jumping())
	{
		g_iModsWave = 0; // the next look takes the wave as it is
	}
}

/** Ends the modifiers when another mission loads or the mission starts over. */
static void Mods_CheckMission()
{
	if (!Mods_Allowed())
	{
		Mods_EndAll("they cannot run here");
		return;
	}
	if (Mvm_ObjectiveResource() == -1)
	{
		return;
	}
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	int wave = Mvm_CurrentWave();
	if (Mods_MissionChanged(wave, g_iModsWave, popfile, g_sModsPopfile))
	{
		Mods_EndAll(StrEqual(popfile, g_sModsPopfile, false) ? "the mission started over" : "another mission loaded");
		return;
	}
	if (wave > g_iModsWave)
	{
		g_iModsWave = wave;
	}
}

public void Event_ModsMissionComplete(Event event, const char[] name, bool dontBroadcast)
{
	Mods_EndAll("the mission is won");
}

public void Event_ModsSpawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client == 0)
	{
		return;
	}
	Mods_HookDamage(client);
	Mods_SpawnedAgain(client);
	if (g_bModsGravity)
	{
		RequestFrame(Frame_ModsGravity, GetClientUserId(client));
	}
}

public void Frame_ModsGravity(any userid)
{
	int client = GetClientOfUserId(userid);
	if (client != 0 && g_bModsGravity && IsClientInGame(client) && IsPlayerAlive(client))
	{
		SetEntityGravity(client, g_cvModsGravity.FloatValue);
	}
}

public void Event_ModsTeam(Event event, const char[] name, bool dontBroadcast)
{
	// The last defender standing may be joining the spectators. A disconnect has Mods_OnDisconnect.
	if (event.GetInt("oldteam") == view_as<int>(TFTeam_Red) && event.GetInt("team") != view_as<int>(TFTeam_Red)
		&& !event.GetBool("disconnect") && Mvm_IsHuman(GetClientOfUserId(event.GetInt("userid"))))
	{
		Mods_CheckWipeSoon();
	}
}

public void Event_ModsDeath(Event event, const char[] name, bool dontBroadcast)
{
	// A Dead Ringer feign is no death.
	if (g_iMods == 0 || (event.GetInt("death_flags") & TF_DEATHFLAG_DEADRINGER) != 0)
	{
		return;
	}
	int victim = GetClientOfUserId(event.GetInt("userid"));
	if (victim == 0)
	{
		return;
	}
	if (Mods_IsRobot(victim))
	{
		Mods_Bloodlust(GetClientOfUserId(event.GetInt("attacker")));
	}
	else if (Mods_IsDefender(victim))
	{
		Mods_DefenderDown(victim);
	}
}

// ---- Glass Cannon ----

static void Mods_HookDamage(int entity)
{
	SDKUnhook(entity, SDKHook_OnTakeDamage, Mods_OnTakeDamage);
	SDKHook(entity, SDKHook_OnTakeDamage, Mods_OnTakeDamage);
}

/** Players and tanks (tank_boss). */
public Action Mods_OnTakeDamage(int victim, int &attacker, int &inflictor, float &damage, int &damagetype)
{
	if (!Mods_Has(MODS_GLASS) || attacker < 1 || attacker > MaxClients || !IsClientInGame(attacker))
	{
		return Plugin_Continue;
	}
	bool victimClient = victim >= 1 && victim <= MaxClients;
	bool victimRobot = !victimClient || Mods_IsRobot(victim);
	bool victimDefender = victimClient && Mods_IsDefender(victim);
	if (!Mods_GlassScales(Mods_IsDefender(attacker), Mods_IsRobot(attacker), victimRobot, victimDefender, victim == attacker))
	{
		return Plugin_Continue;
	}
	damage *= g_cvModsGlass.FloatValue;
	return Plugin_Changed;
}

// ---- Low Gravity ----

/** Each second: Low Gravity on every living player who is not lower yet (an Anomaly, 0.0 is normal). At its end all have theirs back, also the dead and spectators. */
static void Mods_SyncGravity()
{
	bool want = Mods_Has(MODS_GRAVITY) && !g_bChaosOn;
	if (!want && !g_bModsGravity)
	{
		return;
	}
	g_bModsGravity = want;
	float scale = want ? g_cvModsGravity.FloatValue : 1.0;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && (!want || IsPlayerAlive(client)) && !IsClientSourceTV(client) && !IsClientReplay(client)
			&& (want ? (GetEntityGravity(client) <= 0.0 || GetEntityGravity(client) > scale) : GetEntityGravity(client) != scale))
		{
			SetEntityGravity(client, scale);
		}
	}
}

// ---- Bloodlust ----

static void Mods_Bloodlust(int attacker)
{
	if (!Mods_Has(MODS_BLOODLUST) || !Mods_IsDefender(attacker) || !IsPlayerAlive(attacker))
	{
		return;
	}
	int health = GetClientHealth(attacker);
	int healed = Mods_BloodlustHealth(health, Mods_MaxHealth(attacker), g_cvModsBloodlust.FloatValue);
	if (healed > health)
	{
		SetEntityHealth(attacker, healed);
	}
}

/** Max health with upgrades and attributes (the player resource), else the player's own. */
static int Mods_MaxHealth(int client)
{
	int resource = GetPlayerResourceEntity();
	if (resource > 0 && IsValidEntity(resource) && HasEntProp(resource, Prop_Send, "m_iMaxHealth"))
	{
		int maxHealth = GetEntProp(resource, Prop_Send, "m_iMaxHealth", _, client);
		if (maxHealth > 0)
		{
			return maxHealth;
		}
	}
	return HasEntProp(client, Prop_Data, "m_iMaxHealth") ? GetEntProp(client, Prop_Data, "m_iMaxHealth") : 0;
}
