// titan-mvm: no 30,000 MvM cash cap (#1381).
// TF2 clamps a defender's cash in CTFPlayer::AddCurrency (tf_player.cpp):
//   if ( nAmount + m_nCurrency > 30000 ) m_nCurrency = 30000;
// Every MvM payout goes through it (cash packs, wave bonuses, robots that
// force-distribute, CTFGameRules::DistributeCurrencyAmount), so cash stopped at
// 30,000, and cash a plugin set above it (Fast mode, cash packs) fell back to
// 30,000 at the next pickup. SetCurrency, RemoveCurrency (spending, which
// floors at 0) and the checkpoint restore have no cap, and m_nCurrency is a
// full 32-bit varint netprop, so the HUD and the upgrade station show any
// amount. A detour on AddCurrency (gamedata tf2.titan.txt) does the same add
// without the 30,000 clamp while MvM is played: at most titan_mvm_cash_max
// (0 = no cap, up to the int limit), never below 0. On load it logs
//   titan-mvm: MvM cash cap lifted (CTFPlayer::AddCurrency, #1381)
// and the first time a connected player passes 30,000:
//   titan-mvm: cash above 30000 account=... cash=31250 (#1381)
// Without the gamedata it logs an error and TF2's cap stays.
// titan_mvm_cash_uncapped is 1 only while the detour runs: titan-consumables
// reads it before a Cash Pack takes a player above 30,000 (#1437).

#include <dhooks>

#define CASH_TF2_CAP 30000
#define CASH_INT_MAX 2147483647

static DynamicDetour s_hAddCurrency;
static ConVar s_cvCashMax;
static ConVar s_cvCashUncapped;
/** userid already logged above 30,000, per client (a reconnect gets a new one). */
static int s_iCashLogged[MAXPLAYERS + 1];

void Cash_Init()
{
	s_cvCashMax = CreateConVar("titan_mvm_cash_max", "0",
		"Most MvM cash a defender can hold (0 = no cap; TF2's own cap is 30,000)", _, true, 0.0);
	s_cvCashUncapped = CreateConVar("titan_mvm_cash_uncapped", "0",
		"Set by titan-mvm, not by hand: 1 while TF2's 30,000 MvM cash cap is lifted", FCVAR_DONTRECORD, true, 0.0, true, 1.0);
	s_cvCashUncapped.SetBool(false);
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		s_hAddCurrency = DynamicDetour.FromConf(conf, "CTFPlayer::AddCurrency");
		delete conf;
	}
	if (s_hAddCurrency == null || !s_hAddCurrency.Enable(Hook_Pre, Cash_OnAddCurrency))
	{
		delete s_hAddCurrency;
		LogError("titan-mvm: no CTFPlayer::AddCurrency detour (gamedata tf2.titan.txt): MvM cash stays capped at 30,000 (#1381)");
		return;
	}
	s_cvCashUncapped.SetBool(true);
	LogMessage("titan-mvm: MvM cash cap lifted (CTFPlayer::AddCurrency, #1381)");
}

/** Whether TF2's 30,000 cap is lifted. */
bool Cash_Uncapped()
{
	return s_cvCashUncapped.BoolValue;
}

/** The detour goes with the plugin: TF2's cap is back. */
void Cash_OnPluginEnd()
{
	s_cvCashUncapped.SetBool(false);
}

public MRESReturn Cash_OnAddCurrency(int client, DHookParam params)
{
	if (client < 1 || client > MaxClients || !IsClientInGame(client) || !Mvm_Playing())
	{
		return MRES_Ignored;
	}
	int amount = params.Get(1);
	int cash = GetEntProp(client, Prop_Send, "m_nCurrency");
	int total = Cash_Add(cash, amount, s_cvCashMax.IntValue);
	if (total <= CASH_TF2_CAP && cash <= CASH_TF2_CAP)
	{
		// TF2 gives the same result: leave it to the game.
		return MRES_Ignored;
	}
	SetEntProp(client, Prop_Send, "m_nCurrency", total);
	if (total > CASH_TF2_CAP && !IsFakeClient(client))
	{
		int userid = GetClientUserId(client);
		if (s_iCashLogged[client] != userid)
		{
			s_iCashLogged[client] = userid;
			LogMessage("titan-mvm: cash above %d account=%d cash=%d (#1381)", CASH_TF2_CAP, GetSteamAccountID(client), total);
		}
	}
	return MRES_Supercede;
}

/** cash + amount, between 0 and max (0 = the int limit), without overflow. */
static int Cash_Add(int cash, int amount, int max)
{
	int limit = max > 0 ? max : CASH_INT_MAX;
	if (amount > 0 && cash > CASH_INT_MAX - amount)
	{
		return limit;
	}
	int total = cash + amount;
	if (total < 0)
	{
		return 0;
	}
	// Never take away cash a player already holds above the cap (set by a plugin).
	if (total > limit)
	{
		return cash > limit ? cash : limit;
	}
	return total;
}
