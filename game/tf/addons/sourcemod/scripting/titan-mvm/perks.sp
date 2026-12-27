// titan-mvm: gauntlet perks (#883, ported from Renown's gauntlet.inc, gauntlet_catalog.inc,
// gauntlet_effects.inc and gauntlet_combat.inc, AGPL-3.0). On mvm_ maps (not Machine Attacks or the
// other special maps) each defender picks one of three perks after every wave they win but the last
// (perks-menu.sp). A perk lasts for the rest of the mission; the same perk again is a level up.
//
// Fifteen of Renown's perks are here, their numbers and lines in perks-pure.sp. Health is a share of
// the player's max health, not a flat number, so a perk is worth the same on x1000 servers. Left
// out: Field Medic, Scrap Collector and Spare Part, which build on Renown's graves, XP and lives.
//
// Perks end when the mission is won, another mission loads or it starts over (a lower wave without
// a jump to it, #3012) and at the map's end. Who leaves and comes back in time has theirs again.
//
// This file keeps who has what; perks-effects.sp makes it work. titan-mvm.sp calls Perks_Init and Perks_On*.

#define PERKS_OFFER_DELAY 4.0

ConVar g_cvPerks;

int g_iPerkLevel[MAXPLAYERS + 1][PERKS_COUNT];
bool g_bPerksAny;                                  // somebody has a perk
static bool g_bPerksLoaded[MAXPLAYERS + 1];        // the levels above are this player's
static StringMap g_hPerksSaved;                    // account id -> levels
static StringMap g_hPerksUsed;                     // account id -> what who left had used up in this wave
static char g_sPerksPopfile[PLATFORM_MAX_PATH];    // the mission the perks are of
static int g_iPerksWave;                           // the wave played now or last
static int g_iPerksHighest;                        // the highest wave seen in the mission

void Perks_Init()
{
	g_cvPerks = CreateConVar("titan_mvm_perks", "1", "Gauntlet perks (#883): after each won wave on mvm_ maps every defender picks one of three perks for the rest of the mission (0 off)", _, true, 0.0, true, 1.0);
	g_cvPerks.AddChangeHook(Perks_OnSwitch);
	g_hPerksSaved = new StringMap();
	g_hPerksUsed = new StringMap();
	HookEvent("mvm_begin_wave", Event_PerksWaveBegin);
	HookEvent("mvm_wave_complete", Event_PerksWaveWon, EventHookMode_PostNoCopy);
	HookEvent("mvm_mission_complete", Event_PerksMissionWon, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Event_PerksJump, EventHookMode_PostNoCopy);
	CreateTimer(5.0, Timer_Perks, _, TIMER_REPEAT);
	PerksMenu_Init();
	PerksEffects_Init();
}

static int g_iPerksGiven; // bits: the waves that gave a perk in this run

void Perks_OnMapStart()
{
	Perks_Reset();
	if (Mvm_MapContains("mvm_"))
	{
		PerksEffects_Precache();
	}
}

void Perks_OnMapEnd()
{
	Perks_Reset();
}

void Perks_OnPluginEnd()
{
	Perks_Reset();
}

void Perks_OnDisconnect(int client)
{
	if (client < 1 || client > MaxClients)
	{
		return;
	}
	Perks_KeepUsed(client);
	Perks_Forget(client);
	PerksMenu_Leave(client);
	PerksEffects_Forget(client);
}

public void Perks_OnSwitch(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (!g_cvPerks.BoolValue)
	{
		Perks_Reset();
	}
}

/** Perks work on this map now. */
bool Perks_Active()
{
	return g_cvPerks.BoolValue && Extras_MapOk();
}

/** The player's level of a perk, 0 for none. */
int Perks_Level(int client, int perk)
{
	return g_iPerkLevel[client][perk];
}

/** One more level of a perk. */
void Perks_Add(int client, int perk)
{
	Perks_Load(client);
	if (perk < 0 || perk >= PERKS_COUNT || g_iPerkLevel[client][perk] >= Perks_MaxLevel(perk))
	{
		return;
	}
	g_iPerkLevel[client][perk]++;
	g_bPerksAny = true;
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	g_hPerksSaved.SetArray(key, g_iPerkLevel[client], PERKS_COUNT);
	PerksEffects_Apply(client);
}

/** One more level of a perk for an account that is not on the server. */
void Perks_AddAway(const char[] key, int perk)
{
	int levels[PERKS_COUNT];
	g_hPerksSaved.GetArray(key, levels, sizeof(levels));
	if (perk < 0 || perk >= PERKS_COUNT || levels[perk] >= Perks_MaxLevel(perk))
	{
		return;
	}
	levels[perk]++;
	g_bPerksAny = true;
	g_hPerksSaved.SetArray(key, levels, sizeof(levels));
}

/** Who leaves with a Second Wind or Phoenix used does not have it again when they come back in the same wave. */
static void Perks_KeepUsed(int client)
{
	int used[2];
	PerksEffects_GetUsed(client, used);
	if (!g_bPerksLoaded[client] || (used[0] == 0 && used[1] == 0))
	{
		return;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	g_hPerksUsed.SetArray(key, used, sizeof(used));
}

/** The levels of a player who was here before in this mission. */
void Perks_Load(int client)
{
	if (g_bPerksLoaded[client])
	{
		return;
	}
	g_bPerksLoaded[client] = true;
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	g_hPerksSaved.GetArray(key, g_iPerkLevel[client], PERKS_COUNT);
	int used[2];
	if (g_hPerksUsed.GetArray(key, used, sizeof(used)))
	{
		PerksEffects_SetUsed(client, used);
		g_hPerksUsed.Remove(key);
	}
}

static void Perks_Forget(int client)
{
	g_bPerksLoaded[client] = false;
	for (int perk = 0; perk < PERKS_COUNT; perk++)
	{
		g_iPerkLevel[client][perk] = 0;
	}
}

/** Every perk and offer goes, with what it does. */
static void Perks_Reset()
{
	PerksMenu_Reset();
	for (int client = 1; client <= MaxClients; client++)
	{
		Perks_Forget(client);
	}
	if (g_bPerksAny)
	{
		PerksEffects_Clear();
	}
	g_bPerksAny = false;
	g_hPerksSaved.Clear();
	g_hPerksUsed.Clear();
	g_sPerksPopfile[0] = '\0';
	g_iPerksWave = 0;
	g_iPerksHighest = 0;
	g_iPerksGiven = 0;
}

// ---- the mission ----

/** A jump to another wave (a vote or staff) is the same run: the perks stay, like cash and buffs (#3012). */
public void Event_PerksJump(Event event, const char[] name, bool dontBroadcast)
{
	if (CashCarry_Jumping())
	{
		g_iPerksHighest = 0; // the next look takes the wave as it is
	}
}

/** Perks are of one run of one mission: another one, or a start over, begins without any. */
static void Perks_CheckMission()
{
	if (Mvm_ObjectiveResource() == -1)
	{
		return;
	}
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	int wave = Mvm_CurrentWave();
	if (g_sPerksPopfile[0] != '\0' && Mods_MissionChanged(wave, g_iPerksHighest, popfile, g_sPerksPopfile))
	{
		bool had = g_bPerksAny;
		Perks_Reset();
		if (had)
		{
			LogMessage("titan-mvm: gauntlet perks ended (popfile %s, wave %d)", popfile, wave);
			Titan_PrintToChatAll("A new run: everybody starts without perks.");
		}
	}
	strcopy(g_sPerksPopfile, sizeof(g_sPerksPopfile), popfile);
	if (wave > g_iPerksHighest)
	{
		g_iPerksHighest = wave;
	}
}

public Action Timer_Perks(Handle timer)
{
	if ((g_bPerksAny || PerksMenu_Open()) && g_cvPerks.BoolValue)
	{
		Perks_CheckMission();
	}
	return Plugin_Continue;
}

public void Event_PerksWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	if (!Perks_Active())
	{
		return;
	}
	Perks_CheckMission();
	g_iPerksWave = event.GetInt("wave_index") + 1;
	PerksMenu_Close(); // who has not picked gets the first one
	g_hPerksUsed.Clear();
	PerksEffects_WaveBegin();
}

public void Event_PerksWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	PerksEffects_WaveEnd();
	if (Perks_Active())
	{
		CreateTimer(PERKS_OFFER_DELAY, Timer_PerksOffer, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_PerksOffer(Handle timer)
{
	// Nothing after the last wave: the mission is over.
	if (Perks_Active() && !Extras_WaveRunning() && g_iPerksWave > 0 && g_iPerksWave < Mvm_TotalWaves())
	{
		Perks_CheckMission();
		if (Perks_WaveGives(g_iPerksWave, g_iPerksGiven))
		{
			g_iPerksGiven = Perks_WithWave(g_iPerksWave, g_iPerksGiven);
			PerksMenu_OfferAll(g_iPerksWave);
		}
	}
	return Plugin_Stop;
}

public void Event_PerksMissionWon(Event event, const char[] name, bool dontBroadcast)
{
	Perks_Reset();
}
