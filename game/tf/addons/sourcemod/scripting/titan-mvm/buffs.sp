// titan-mvm: !buffs, a menu that turns leftover MvM cash into buffs (#2006). Since the 30,000 cash limit is
// gone (#1381) players end a mission with cash they cannot use: everything at the station is maxed.
//
//   for the buyer, until the wave ends   damage, resistance, reload, move speed, health regeneration
//   for the team, at once                speed, full health and ammo, respawn everyone, crits, uber
//   for an Engineer                      repairs and refills their own buildings
//
// Prices and limits: buffs-pure.sp. What they do: buffs-effects.sp. Paying: buffs-buy.sp.
// The menu, !buffs and chipping in: buffs-menu.sp. Maps and missions without upgrades: buffs-station.sp.
// Crits and uber that a canteen would end too early: buffs-keep.sp.
//
// Cash. TF2 has its own count of what each player spent, and sets their cash from it at a refund, a lost wave and
// a rejoin. A buff is paid with TF2's own CTFPlayer::RemoveCurrency, which takes the cash and adds to that count:
//   a full refund      gives back upgrades only, the buff stays paid
//   a lost wave        puts the count back to the last won wave, so the buff's cash is back, and the buff is gone
//   a jump to a wave   takes the count as it is, so the buff stays paid, and stays (#2711)
//   a class change or a rejoin leaves the count alone
//
// Buffs end when the wave is won or lost, on a class change, when the mission starts over, and at the map's end.
// One bought between waves lasts through the next wave. A player who leaves and comes back in the same wave has theirs.
//
// A run with a bought buff counts with the runs that had the extended upgrades (UpExt_Run, #1640), never with stock runs.
//
// Off with titan_mvm_buffs 0, on maps without an upgrade station and while the mission keeps the station switched off.
//
// Log lines (grep "buffs:"):
//   buffs: menu loaded with <n> items
//   buffs: <player> bought <name> (<nth> this wave) for <n>, <before> -> <after>
//   buffs: mission over, <player> has <n> cash left
//
// titan-mvm.sp calls Buffs_Init, _OnMapStart, _OnConfigsExecuted, _OnMapEnd, _OnPluginEnd, _OnDisconnect and
// _OnEntityCreated; novus.sp Buffs_OnMissionEnd; upgrade-extended.sp Buffs_InRun.

#include "buffs-pure.sp"

#define BUFFS_CLASS BUFFS_SELF // the last cell of the levels: the class they were bought as
#define BUFFS_WHY_LEN 128

ConVar g_cvBuffs;
static StringMap s_hBuffsSaved;                         // "l<key>" levels and class, "b<key>" buys, of this wave
int g_iBuffLevel[MAXPLAYERS + 1][BUFFS_SELF + 1];
int g_iBuffBuys[MAXPLAYERS + 1][BUFFS_COUNT];
static bool s_bBuffsLoaded[MAXPLAYERS + 1];
int g_iBuffsTeam[BUFFS_COUNT];                   // team buffs bought this wave
float g_fBuffsNext;                              // no team buff before this
bool g_bBuffsRun;                                // one was bought in this run

#include "buffs-keep.sp"
#include "buffs-station.sp"
#include "buffs-effects.sp"
#include "buffs-buy.sp"
#include "buffs-menu.sp"

void Buffs_Init()
{
	g_cvBuffs = CreateConVar("titan_mvm_buffs", "1", "Players spend leftover MvM cash on buffs for a wave with !buffs (#2006, 0 off)", _, true, 0.0, true, 1.0);
	g_cvBuffs.AddChangeHook(Buffs_OnSwitch);
	s_hBuffsSaved = new StringMap();
	HookEvent("mvm_wave_complete", Buffs_OnWaveWon, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Buffs_OnWaveLost, EventHookMode_PostNoCopy);
	HookEvent("mvm_reset_stats", Buffs_OnReset, EventHookMode_PostNoCopy);
	CreateTimer(1.0, Timer_Buffs, _, TIMER_REPEAT);
	BuffsStation_Init();
	BuffsEffects_Init();
	BuffsMenu_Init();
}

void Buffs_OnMapStart()
{
	Buffs_NewRun();
	BuffsStation_Reset();
}

void Buffs_OnConfigsExecuted()
{
	if (!Mvm_MapContains("mvm_"))
	{
		return;
	}
	int items = 0;
	for (int item = 0; item < BUFFS_COUNT; item++)
	{
		items += BuffsEffects_Can(item) ? 1 : 0;
	}
	LogMessage("buffs: menu loaded with %d items%s (#2006)", items, g_cvBuffs.BoolValue ? "" : ", switched off");
}

void Buffs_OnMapEnd()
{
	Buffs_NewRun();
}

void Buffs_OnPluginEnd()
{
	Buffs_EndAll();
}

void Buffs_OnDisconnect(int client)
{
	BuffsMenu_Forget(client);
	Buffs_Forget(client);
	BuffsKeep_Forget(client);
	BuffsStation_Forget(client);
}

public void Buffs_OnSwitch(ConVar convar, const char[] oldValue, const char[] newValue)
{
	if (!g_cvBuffs.BoolValue)
	{
		Buffs_EndAll();
	}
}

// ---- where ----

/** The menu is on for this mission. */
bool Buffs_On()
{
	return g_cvBuffs.BoolValue && Mvm_Playing() && BuffsStation_On();
}

/** Whoever can buy: a human on the players' side (RED, or BLU on Attack on Teufort, #3560). The server test
 * builds with TITAN_BOTS_BUY, where bots can. */
bool Buffs_IsBuyer(int client)
{
#if defined TITAN_BOTS_BUY
	return client > 0 && client <= MaxClients && IsClientInGame(client) && GetClientTeam(client) == Mvm_HumanTeam();
#else
	return Mvm_IsDefender(client);
#endif
}

/** Who this is across a rejoin. False: Steam does not know them yet, so they cannot buy. */
bool Buffs_Key(int client, char[] key, int maxlen)
{
	int account = GetSteamAccountID(client);
	if (account != 0)
	{
		IntToString(account, key, maxlen);
		return true;
	}
#if defined TITAN_BOTS_BUY
	return GetClientName(client, key, maxlen);
#else
	return false;
#endif
}

// ---- when they end ----

public void Buffs_OnWaveWon(Event event, const char[] name, bool dontBroadcast)
{
	Buffs_EndAll();
}

/** TF2 gives the cash back by itself: its count goes back to the last won wave. */
public void Buffs_OnWaveLost(Event event, const char[] name, bool dontBroadcast)
{
	if (CashCarry_Jumping())
	{
		return;
	}
	Buffs_EndAll();
	if (Mvm_CurrentWave() <= 1)
	{
		g_bBuffsRun = false; // the run starts again from nothing
	}
}

public void Buffs_OnReset(Event event, const char[] name, bool dontBroadcast)
{
	if (!CashCarry_Jumping())
	{
		Buffs_NewRun();
	}
}

/** From novus.sp, after the run was sent. */
void Buffs_OnMissionEnd()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsDefender(client))
		{
			LogMessage("buffs: mission over, %L has %d cash left", client, Buffs_Cash(client));
		}
	}
	Buffs_NewRun();
}

static void Buffs_NewRun()
{
	g_bBuffsRun = false;
	Buffs_EndAll();
}

/** Every buff, buy and pledge of this wave is gone. */
static void Buffs_EndAll()
{
	BuffsMenu_EndPot("");
	s_hBuffsSaved.Clear();
	g_fBuffsNext = 0.0;
	for (int item = 0; item < BUFFS_COUNT; item++)
	{
		g_iBuffsTeam[item] = 0;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		bool had = Buffs_HasAny(client);
		Buffs_Forget(client);
		BuffsKeep_Forget(client);
		if (had && IsClientInGame(client))
		{
			BuffsEffects_Apply(client);
		}
	}
	BuffsEffects_CheckHooks();
}

static void Buffs_Forget(int client)
{
	s_bBuffsLoaded[client] = false;
	for (int item = 0; item < BUFFS_COUNT; item++)
	{
		g_iBuffBuys[client][item] = 0;
	}
	for (int item = 0; item <= BUFFS_SELF; item++)
	{
		g_iBuffLevel[client][item] = 0;
	}
}

/** Back in the same wave: theirs again. */
void Buffs_Load(int client)
{
	char id[MAX_NAME_LENGTH], key[MAX_NAME_LENGTH + 2];
	if (s_bBuffsLoaded[client] || !Buffs_Key(client, id, sizeof(id)))
	{
		return;
	}
	s_bBuffsLoaded[client] = true;
	FormatEx(key, sizeof(key), "b%s", id);
	s_hBuffsSaved.GetArray(key, g_iBuffBuys[client], BUFFS_COUNT);
	FormatEx(key, sizeof(key), "l%s", id);
	s_hBuffsSaved.GetArray(key, g_iBuffLevel[client], BUFFS_SELF + 1);
}

void Buffs_Save(int client)
{
	char id[MAX_NAME_LENGTH], key[MAX_NAME_LENGTH + 2];
	if (Buffs_Key(client, id, sizeof(id)))
	{
		FormatEx(key, sizeof(key), "b%s", id);
		s_hBuffsSaved.SetArray(key, g_iBuffBuys[client], BUFFS_COUNT);
		FormatEx(key, sizeof(key), "l%s", id);
		s_hBuffsSaved.SetArray(key, g_iBuffLevel[client], BUFFS_SELF + 1);
	}
}

/** They got their weapons: another class than the one that bought ends the buffs. The buys still count. */
void Buffs_Refresh(int client)
{
	Buffs_Load(client);
	if (!Buffs_HasAny(client))
	{
		return;
	}
	if (view_as<int>(TF2_GetPlayerClass(client)) != g_iBuffLevel[client][BUFFS_CLASS])
	{
		for (int item = 0; item <= BUFFS_SELF; item++)
		{
			g_iBuffLevel[client][item] = 0;
		}
		Buffs_Save(client);
		Titan_PrintToChat(client, "You changed class, so your buffs from !buffs are over.");
	}
	BuffsEffects_Apply(client);
}

public Action Timer_Buffs(Handle timer)
{
	if (!Mvm_Playing())
	{
		return Plugin_Continue;
	}
	BuffsStation_CheckMission();
	BuffsMenu_TickPot();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Buffs_HasAny(client) && Buffs_IsBuyer(client) && IsPlayerAlive(client))
		{
			BuffsEffects_Tick(client);
		}
	}
	return Plugin_Continue;
}

// ---- what the other files ask ----

/** A buff was bought in this run: its times are not compared with stock runs. */
bool Buffs_InRun()
{
	return g_bBuffsRun;
}

int Buffs_Level(int client, int item)
{
	return g_iBuffLevel[client][item];
}

bool Buffs_HasAny(int client)
{
	for (int item = 0; item < BUFFS_SELF; item++)
	{
		if (g_iBuffLevel[client][item] > 0)
		{
			return true;
		}
	}
	return false;
}

int Buffs_Cash(int client)
{
	return GetEntProp(client, Prop_Send, "m_nCurrency");
}
