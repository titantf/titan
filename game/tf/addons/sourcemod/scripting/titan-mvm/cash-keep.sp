// titan-mvm: cash given by a command or an item stays after a lost wave (titantf/titan#1327).
//
// After a lost wave TF2 sets each defender's cash from its own count: the mission's starting cash plus
// what the team collected minus what the player had spent at the last checkpoint (the end of the last won
// wave). Cash given since then was in neither, so it was gone. Set Cash (game/server/plugins/cash.sp)
// and the Cash Packs (titan-consumables, cashpack.sp) give it through this native:
//
//   native bool TitanMvm_GiveCash(int client, int amount, bool pack = false);
//     // below 0 takes cash; false: nothing was done; pack: an unused one carries over (cash-carry.sp)
//
// The amount goes in as spending below 0, so it is in TF2's count (an upgrade refund keeps it), and is
// remembered per account until the next checkpoint has it. When the wave is lost first, the same amount
// is added once more after TF2 has set the cash back. What was bought with it since the checkpoint is
// taken back by TF2 in the same step, so nobody ends with more than they were given.
//
// Forgotten at a won wave (the checkpoint has it), a mission restart or change, and a map change.
// Who is away or not on RED when the cash comes back gets it at their next spawn.
//
// Log lines (grep "cash:"):
//   cash: gave <n> to <player>, <before> -> <after>
//   cash: lost wave, gave <n> back to <player>, <before> -> <after>

#define KEEP_MOST 2000000000 // TF2 adds what the team collected to it, in 32 bits

static StringMap s_hKeepNew;    // account id: given since the last checkpoint
static StringMap s_hKeepOwed;   // account id: a lost wave took it, not given back yet
static bool s_bKeepWaiting;     // a wave was lost, TF2 has not set the cash back yet

/** From AskPluginLoad2. */
void CashKeep_CreateNative()
{
	CreateNative("TitanMvm_GiveCash", Native_GiveCash);
}

void CashKeep_Init()
{
	s_hKeepNew = new StringMap();
	s_hKeepOwed = new StringMap();
	HookEventEx("mvm_wave_complete", CashKeep_OnCheckpoint, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_failed", CashKeep_OnFailed, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", CashKeep_OnReset, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", CashKeep_OnRoundStart, EventHookMode_PostNoCopy);
	HookEvent("player_spawn", CashKeep_OnSpawn);
}

void CashKeep_OnMapStart()
{
	CashKeep_Forget();
}

static void CashKeep_Forget()
{
	s_hKeepNew.Clear();
	s_hKeepOwed.Clear();
	s_bKeepWaiting = false;
}

/** A won wave: TF2's checkpoint has everything given so far. What is still owed is not in it. */
public void CashKeep_OnCheckpoint(Event event, const char[] name, bool dontBroadcast)
{
	s_hKeepNew.Clear();
}

/** A mission restarted or changed (TF2 also calls its wave lost first): everyone starts afresh. */
public void CashKeep_OnReset(Event event, const char[] name, bool dontBroadcast)
{
	CashKeep_Forget();
}

/** A lost wave: TF2's count is back at the checkpoint, so everything given since then is owed. */
public void CashKeep_OnFailed(Event event, const char[] name, bool dontBroadcast)
{
	s_bKeepWaiting = true;
	StringMapSnapshot keys = s_hKeepNew.Snapshot();
	char key[16];
	for (int i = 0; i < keys.Length; i++)
	{
		int given, owed;
		keys.GetKey(i, key, sizeof(key));
		s_hKeepNew.GetValue(key, given);
		s_hKeepOwed.GetValue(key, owed);
		s_hKeepOwed.SetValue(key, given + owed);
	}
	delete keys;
	s_hKeepNew.Clear();
}

/** TF2 sets the cash of everyone on RED at this event: a second later it is done. */
public void CashKeep_OnRoundStart(Event event, const char[] name, bool dontBroadcast)
{
	if (s_bKeepWaiting)
	{
		CreateTimer(1.0, CashKeep_PayAll, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action CashKeep_PayAll(Handle timer)
{
	s_bKeepWaiting = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		CashKeep_Pay(client);
	}
	return Plugin_Stop;
}

public void CashKeep_OnSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (s_hKeepOwed.Size > 0)
	{
		// After TF2 set the joiner's cash.
		CreateTimer(0.5, CashKeep_PayOne, event.GetInt("userid"), TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action CashKeep_PayOne(Handle timer, any userid)
{
	CashKeep_Pay(GetClientOfUserId(userid));
	return Plugin_Stop;
}

/** What a lost wave took, once. It counts as given again: the next lost wave takes it too. */
static void CashKeep_Pay(int client)
{
	if (s_bKeepWaiting || !CashKeep_Can(client))
	{
		return;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int owed;
	if (!s_hKeepOwed.GetValue(key, owed))
	{
		return;
	}
	s_hKeepOwed.Remove(key);
	int before = GetEntProp(client, Prop_Send, "m_nCurrency");
	int given = CashKeep_Give(client, key, owed);
	LogMessage("cash: lost wave, gave %d back to %L, %d -> %d", given, client, before, before + given);
}

bool CashKeep_Can(int client)
{
	return Mvm_IsHuman(client) && Mvm_Playing() && GetSteamAccountID(client) != 0
		&& GetClientTeam(client) == view_as<int>(TFTeam_Red);
}

/** Adds the cash in TF2's own count and remembers it. Returns what fitted: never below 0 or above KEEP_MOST. */
int CashKeep_Give(int client, const char[] key, int amount)
{
	int before = GetEntProp(client, Prop_Send, "m_nCurrency");
	if (amount < -before)
	{
		amount = -before;
	}
	else if (amount > KEEP_MOST - before)
	{
		amount = before < KEEP_MOST ? KEEP_MOST - before : 0;
	}
	if (amount == 0)
	{
		return 0;
	}
	char code[48];
	FormatEx(code, sizeof(code), "self.RemoveCurrency(%d)", -amount);
	SetVariantString(code);
	AcceptEntityInput(client, "RunScriptCode", client, client); // runs now, in this frame
	if (GetEntProp(client, Prop_Send, "m_nCurrency") != before + amount)
	{
		SetEntProp(client, Prop_Send, "m_nCurrency", before + amount);
	}
	int given;
	s_hKeepNew.GetValue(key, given);
	s_hKeepNew.SetValue(key, given + amount);
	return amount;
}

public any Native_GiveCash(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client < 1 || client > MaxClients || !CashKeep_Can(client))
	{
		return false;
	}
	char key[16];
	IntToString(GetSteamAccountID(client), key, sizeof(key));
	int before = GetEntProp(client, Prop_Send, "m_nCurrency");
	int given = CashKeep_Give(client, key, GetNativeCell(2));
	LogMessage("cash: gave %d to %L, %d -> %d", given, client, before, before + given);
	if (numParams >= 3 && GetNativeCell(3))
	{
		CashCarry_OnPack(client, given);
	}
	Times_Flaw(TIMES_CASH);
	return true;
}
