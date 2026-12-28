// titan-mvm: an MvM Cash Pack used in setup carries over when the mission changes before the wave
// starts (titantf/titan#1539). The mission change wipes all cash and upgrades, so the item was wasted.
//
// A pack given while no wave runs (TitanMvm_GiveCash with pack = true, cash-keep.sp) counts as unused
// until a wave starts. When the mission changes or restarts, or the map changes, its full amount
// waits, also when it was already spent. The player gets it back once, as soon as they are alive on the players' side
// in their next mission on this server, before auto-upgrade spends (AutoUpgrade_Tick calls
// CashCarry_Tick first). In setup it counts as unused again, so a second change carries it again.
// It is not a new use: the one pack per wave of titan-consumables stays free.
//
// Who waits for what is in data/titan-mvm-carry.txt, written at each change, so it lives through a map
// change, a plugin reload, a server restart and a reconnect. It is taken out of the file before it is
// given. When the full amount does not fit under the cash cap it stays waiting, and the player is told.
// So it does while a ranked run is on: the credits would make it unranked for the whole team (#3764).
// The rules: cash-carry-pure.sp.
//
// Log lines (grep "cash: carry"):
//   cash: carry waits, <n> players (mission change|map start)
//   cash: carry gave <n> to <player>, mission <old> -> <new>, cash <before> -> <after>
//   cash: carry waits for <player>: <n> does not fit on <cash>
//   cash: carry waits for <player>: <n>, a ranked run is on

#define CARRY_FILE "data/titan-mvm-carry.txt"
#define CARRY_SETTLE 1.0 // TF2 is done with everyone's cash this long after a reset or a round start

static ArrayList s_hCarry;
static float s_fCarrySafe;
static int s_iCarryJumpTick = -1;
/** userid already told that the amount does not fit, per client. */
static int s_iCarryTold[MAXPLAYERS + 1];
/** The same for a ranked run that is on. */
static int s_iCarryRanked[MAXPLAYERS + 1];

void CashCarry_Init()
{
	s_hCarry = new ArrayList(sizeof(CarryEntry));
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), CARRY_FILE);
	if (!Carry_FromFile(s_hCarry, path))
	{
		// Written, but not moved into place yet, when the server stopped.
		Format(path, sizeof(path), "%s.new", path);
		Carry_FromFile(s_hCarry, path);
	}
	HookEventEx("mvm_begin_wave", CashCarry_OnWaveStart, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", CashCarry_OnReset, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", CashCarry_OnRoundStart, EventHookMode_PostNoCopy);
	LogMessage("cash: carry ready, %d players in %s (#1539)", s_hCarry.Length, CARRY_FILE);
}

void CashCarry_OnMapStart()
{
	s_fCarrySafe = GetGameTime() + CARRY_SETTLE;
	s_iCarryJumpTick = -1;
	char map[CARRY_NAME], mission[CARRY_NAME];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(mission, sizeof(mission));
	bool changed = Carry_MapStarted(s_hCarry, map, mission, GetGameTickCount());
	if (changed)
	{
		LogMessage("cash: carry waits, %d players (map start)", s_hCarry.Length);
	}
	// Loaded again while a wave runs: that wave used up what was given in its setup.
	if (Carry_InUse(s_hCarry) && Mvm_Playing() && !Mission_BetweenWaves())
	{
		changed = Carry_WaveStarted(s_hCarry) || changed;
	}
	if (changed)
	{
		CashCarry_Save();
	}
}

static void CashCarry_Save()
{
	char path[PLATFORM_MAX_PATH], fresh[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), CARRY_FILE);
	// A stop in the middle of the write leaves the old file or the whole new one.
	Format(fresh, sizeof(fresh), "%s.new", path);
	Carry_ToFile(s_hCarry, fresh);
	DeleteFile(path);
	if (!RenameFile(path, fresh))
	{
		LogError("cash: carry could not write %s", path);
	}
}

/** A Cash Pack was given (cash-keep.sp). While a wave runs it is used up at once. */
void CashCarry_OnPack(int client, int amount)
{
	if (amount <= 0 || !Mission_BetweenWaves())
	{
		return;
	}
	char map[CARRY_NAME], mission[CARRY_NAME];
	GetCurrentMap(map, sizeof(map));
	Mvm_Popfile(mission, sizeof(mission));
	Carry_Use(s_hCarry, GetSteamAccountID(client), amount, map, mission, GetGameTickCount());
	CashCarry_Save();
}

public void CashCarry_OnWaveStart(Event event, const char[] name, bool dontBroadcast)
{
	if (Carry_WaveStarted(s_hCarry))
	{
		CashCarry_Save();
	}
}

/** From times.sp: TF2 sends mvm_reset_stats for a jump to another wave too, and that keeps the cash. */
void CashCarry_OnJump()
{
	s_iCarryJumpTick = GetGameTickCount();
}

/** This tick is a jump to another wave of the same mission: cash, upgrades and buffs stay. */
bool CashCarry_Jumping()
{
	return s_iCarryJumpTick == GetGameTickCount();
}

/** Another mission, or this one from the start. TF2 has set everyone's cash back. */
public void CashCarry_OnReset(Event event, const char[] name, bool dontBroadcast)
{
	s_fCarrySafe = GetGameTime() + CARRY_SETTLE;
	if (CashCarry_Jumping())
	{
		return;
	}
	if (Carry_MissionChanged(s_hCarry))
	{
		LogMessage("cash: carry waits, %d players (mission change)", s_hCarry.Length);
		CashCarry_Save();
	}
}

public void CashCarry_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	s_fCarrySafe = GetGameTime() + CARRY_SETTLE;
}

/** The most cash a player can hold without losing some at the next pickup. */
static int CashCarry_Limit()
{
	return Cash_Uncapped() ? KEEP_MOST : CASH_TF2_CAP;
}

/**
 * Every second, for each human: gives what waits for them. True while they are about to get it, so
 * auto-upgrade does not spend first.
 */
bool CashCarry_Tick(int client)
{
	if (s_hCarry.Length == 0 || !CashKeep_Can(client) || !IsPlayerAlive(client))
	{
		return false;
	}
	int account = GetSteamAccountID(client);
	int waiting = Carry_Waiting(s_hCarry, account);
	if (waiting == 0)
	{
		return false;
	}
	if (GetGameTime() < s_fCarrySafe)
	{
		return true;
	}
	if (Times_CanLose() && Times_Why() == TIMES_RANKED)
	{
		if (s_iCarryRanked[client] != GetClientUserId(client))
		{
			s_iCarryRanked[client] = GetClientUserId(client);
			LogMessage("cash: carry waits for %L: %d, a ranked run is on", client, waiting);
			Titan_PrintToChat(client, "Your unused MvM Cash Pack ($%d) waits for the next mission: it would make this run unranked for your team.", waiting);
		}
		return false;
	}
	int before = GetEntProp(client, Prop_Send, "m_nCurrency");
	if (!Carry_Fits(before, waiting, CashCarry_Limit()))
	{
		if (s_iCarryTold[client] != GetClientUserId(client))
		{
			s_iCarryTold[client] = GetClientUserId(client);
			LogMessage("cash: carry waits for %L: %d does not fit on %d", client, waiting, before);
			Titan_PrintToChat(client, "Your unused MvM Cash Pack ($%d) waits: spend some credits first.", waiting);
		}
		return false;
	}
	char old[CARRY_NAME], mission[CARRY_NAME], key[16];
	Carry_Take(s_hCarry, account, old, sizeof(old));
	CashCarry_Save(); // out of the file first: never given twice
	IntToString(account, key, sizeof(key));
	CashKeep_Give(client, key, waiting);
	CashCarry_OnPack(client, waiting);
	Times_Flaw(TIMES_CASH);
	Mvm_Popfile(mission, sizeof(mission));
	LogMessage("cash: carry gave %d to %L, mission %s -> %s, cash %d -> %d", waiting, client, old, mission,
		before, GetEntProp(client, Prop_Send, "m_nCurrency"));
	Titan_PrintToChat(client, "Your unused MvM Cash Pack carried over: +$%d.", waiting);
	return false;
}
