// titan-consumables: the MvM Cash Packs (titantf/titan#1074, #1437, #1625). MvM credits
// at once, a share of the wave's cash or the minimum of the pack's size,
// whichever is higher: titan_cashpack_<size>_share of the credits the previous
// wave dropped (tf_mann_vs_machine_stats m_previousWaveStats, the game's own
// count, so it follows any money scaling, up to titan_cashpack_max) and
// titan_cashpack_<size>_min. Wave 1 has no previous wave, so it gives the minimum.
//
// The full amount goes on top of what the player holds, or nothing is spent.
// TF2 cuts cash above 30,000 at the next pickup unless titan-mvm lifts that cap
// (cash.sp, titan_mvm_cash_uncapped): a pack that would pass 30,000 without the
// lift is refused, and refunded if that happens after the consume.
//
// Only on MvM servers, during a mission (setup or a running wave), on the players' side
// (RED, or BLU on Attack on Teufort, #3560). One
// per player per wave, shared by all sizes, keyed by SteamID so a reconnect keeps
// it; a lost wave starts a fresh attempt. The consume waits for the server
// (results.sp): the credits are given only on `applied`, and refunded as
// undelivered otherwise.

// Of titan-mvm (cash-keep.sp, cash-carry.sp), optional: the credits stay after a lost wave (#1327), and
// a pack used in setup carries over when the mission changes before the wave starts (#1539).
native bool TitanMvm_GiveCash(int client, int amount, bool pack = false);

#define CASHPACK_SOUND "MVM.MoneyPickup"
#define CASHPACK_TF2_CAP 30000 // CTFPlayer::AddCurrency
#define CASHPACK_MOST 2000000000 // most credits a player may hold after a pack (32-bit netprop)

static const char s_Functions[CASHPACK_SIZES][] = {
	CASHPACK_FUNCTION, CASHPACK_LARGE_FUNCTION, CASHPACK_HUGE_FUNCTION, CASHPACK_JACKPOT_FUNCTION
};
/** With the article, for the call-out; the name in color. */
static const char s_Names[CASHPACK_SIZES][] = {
	"an \x0700B140MvM Cash Pack", "an \x0700B140MvM Cash Crate",
	"an \x0700B140MvM Cash Cart", "an \x0700B140MvM Cash Trolley"
};

static StringMap s_UsedWave; // SteamID64 → the wave of the player's last Cash Pack

void CashPack_Init()
{
	s_UsedWave = new StringMap();
	HookEvent("mvm_begin_wave", CashPack_OnBeginWave, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", CashPack_OnWaveFailed, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", CashPack_OnResetStats, EventHookMode_PostNoCopy);
}

/** Runs on every map start (Globals_OnMapStart): a new map is a new mission. */
void CashPack_Precache()
{
	s_UsedWave.Clear();
	PrecacheScriptSound(CASHPACK_SOUND);
}

/** The size (0 = standard, 1 = Crate, 2 = Cart, 3 = Trolley) of a Cash Pack function, -1 for any other item. */
int CashPack_Size(const char[] fn)
{
	for (int i = 0; i < CASHPACK_SIZES; i++)
	{
		if (StrEqual(fn, s_Functions[i]))
		{
			return i;
		}
	}
	return -1;
}

static bool CashPack_SteamId(int client, char[] out, int maxlen)
{
	return GetClientAuthId(client, AuthId_SteamID64, out, maxlen);
}

static bool CashPack_UsedThisWave(int client)
{
	char auth[24];
	int wave = 0;
	return CashPack_SteamId(client, auth, sizeof(auth)) && s_UsedWave.GetValue(auth, wave)
		&& wave == Gamemode_MvMWave();
}

/** mvm_begin_wave: the next wave opens a new use for everyone; older marks go. */
public void CashPack_OnBeginWave(Event event, const char[] name, bool dontBroadcast)
{
	CashPack_ForgetWave(false);
}

/** mvm_wave_failed: the wave is played again, as a fresh attempt. */
public void CashPack_OnWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	CashPack_ForgetWave(true);
}

/** mvm_reset_stats: the mission restarted or changed. */
public void CashPack_OnResetStats(Event event, const char[] name, bool dontBroadcast)
{
	s_UsedWave.Clear();
}

/** Drop the marks of the current wave (`current`) or of every other wave. */
static void CashPack_ForgetWave(bool current)
{
	int wave = Gamemode_MvMWave();
	StringMapSnapshot keys = s_UsedWave.Snapshot();
	char auth[24];
	int used;
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, auth, sizeof(auth));
		if (s_UsedWave.GetValue(auth, used) && (used == wave) == current)
		{
			s_UsedWave.Remove(auth);
		}
	}
	delete keys;
}

/** Refusals before the consume: the pack is not spent. */
bool CashPack_CheckUsable(int client, int size)
{
	if (!Gamemode_PlayingMvM())
	{
		Titan_PrintPlain(client, "\x07FF4040The MvM Cash Pack works only on MvM servers. The item was not consumed.");
		return false;
	}
	if (!Gamemode_MvMMissionOpen())
	{
		Titan_PrintPlain(client, "\x07FF4040Use the MvM Cash Pack during a mission, in setup or while a wave runs. The item was not consumed.");
		return false;
	}
	if (GetClientTeam(client) != Titan_HumanTeam())
	{
		Titan_PrintPlain(client, "\x07FF4040Join %s to use the MvM Cash Pack. The item was not consumed.", Titan_HumansOnBlu() ? "BLU" : "RED");
		return false;
	}
	if (CashPack_UsedThisWave(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You already used an MvM Cash Pack this wave. The next one works from the next wave. The item was not consumed.");
		return false;
	}
	int waveCash;
	int amount = CashPack_Amount(size, waveCash);
	int cash = GetEntProp(client, Prop_Send, "m_nCurrency");
	if (!CashPack_Fits(cash, amount))
	{
		Titan_PrintPlain(client, "\x07FF4040This pack gives $%d, and with your $%d you would hold more than this server allows. Spend some credits first. The item was not consumed.", amount, cash);
		return false;
	}
	return true;
}

/** Whether titan-mvm lifts TF2's 30,000 cash cap on this server right now. */
static bool CashPack_Uncapped()
{
	ConVar uncapped = FindConVar("titan_mvm_cash_uncapped");
	return uncapped != null && uncapped.BoolValue;
}

/** Whether `amount` credits can be added to `cash` without any of them being lost. */
static bool CashPack_Fits(int cash, int amount)
{
	return cash <= (CashPack_Uncapped() ? CASHPACK_MOST : CASHPACK_TF2_CAP) - amount;
}

/** One credit count of a wave stats table of tf_mann_vs_machine_stats (0 = not readable). */
static int CashPack_StatsCredits(const char[] table)
{
	int stats = FindEntityByClassname(-1, "tf_mann_vs_machine_stats");
	if (stats == -1)
	{
		return 0;
	}
	// Every wave table has the same members: the member's offset inside its
	// table, added to the table's own offset, reads it from that table.
	PropFieldType type;
	int bits, member = -1;
	// The class name comes from the entity (CMannVsMachineStats, without the TF of other classes).
	int base = -1;
	char class[64];
	if (GetEntityNetClass(stats, class, sizeof(class)))
	{
		base = FindSendPropInfo(class, table);
	}
	if (base <= 0 || FindSendPropInfo(class, "nCreditsDropped", type, bits, member) <= 0 || member < 0)
	{
		static bool told;
		if (!told)
		{
			told = true;
			LogError("cash pack: %s.nCreditsDropped of \"%s\" can not be read, so packs give their minimum", table, class);
		}
		return 0;
	}
	int credits = GetEntData(stats, base + member);
	return credits > 0 ? credits : 0;
}

/** The credits a Cash Pack of `size` gives now, and the wave cash it is a share of. */
static int CashPack_Amount(int size, int &waveCash)
{
	waveCash = CashPack_StatsCredits("m_previousWaveStats");
	float share = float(waveCash) * g_cvCashPackShare[size].FloatValue;
	int amount = share < float(CASHPACK_MOST) ? RoundToFloor(share) : CASHPACK_MOST;
	int least = g_cvCashPackMin[size].IntValue;
	int most = g_cvCashPackMax.IntValue;
	if (most > 0 && amount > most)
	{
		amount = most;
	}
	return amount > least ? amount : least; // the minimum of the size always counts
}

/**
 * Gives the credits as spending below 0, so they are in TF2's own count of the player's cash. TF2 sets
 * the cash from that count at an upgrade refund (the station's button, Change Class) and after a lost
 * wave, and credits written to m_nCurrency alone were lost there (#1327). titan-mvm does the same, and
 * gives the credits again when the wave they were given in is lost.
 */
static void CashPack_Give(int client, int before, int amount)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanMvm_GiveCash") == FeatureStatus_Available
		&& TitanMvm_GiveCash(client, amount, true))
	{
		return;
	}
	char code[48];
	FormatEx(code, sizeof(code), "self.RemoveCurrency(%d)", -amount);
	SetVariantString(code);
	AcceptEntityInput(client, "RunScriptCode", client, client); // runs now, in this frame
	if (GetEntProp(client, Prop_Send, "m_nCurrency") != before + amount)
	{
		SetEntProp(client, Prop_Send, "m_nCurrency", before + amount);
	}
}

/** Applied consume: the credits, the sound and the call-out. False = refund. */
bool CashPack_Apply(int client, int size)
{
	if (!Gamemode_MvMMissionOpen() || GetClientTeam(client) != Titan_HumanTeam() || CashPack_UsedThisWave(client))
	{
		return false; // the mission ended, the player left the team, or a second use slipped in
	}
	char auth[24];
	if (!CashPack_SteamId(client, auth, sizeof(auth)))
	{
		return false;
	}
	int waveCash;
	int amount = CashPack_Amount(size, waveCash);
	int before = GetEntProp(client, Prop_Send, "m_nCurrency");
	if (!CashPack_Fits(before, amount))
	{
		LogMessage("%s refunded: %L holds %d credits, %d more do not fit", s_Functions[size], client, before, amount);
		return false; // cash picked up while the consume was in flight
	}
	CashPack_Give(client, before, amount);
	int wave = Gamemode_MvMWave();
	s_UsedWave.SetValue(auth, wave);
	EmitGameSoundToClient(client, CASHPACK_SOUND);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s opened %s\x01: +$%d!", name, s_Names[size], amount);
	char what[128];
	Format(what, sizeof(what), "applied credits=%d before=%d after=%d wave=%d wave_cash=%d", amount, before, before + amount, wave, waveCash);
	Cons_Log(client, s_Functions[size], what);
	LogMessage("%s: %L got %d credits in wave %d (previous wave dropped %d), %d -> %d", s_Functions[size], client, amount, wave, waveCash, before, before + amount);
	return true;
}
