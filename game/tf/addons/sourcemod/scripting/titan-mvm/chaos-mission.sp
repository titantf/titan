// titan-mvm: where Chaos mode (chaos.sp, #693) may run: every MvM game (#1645).
//
// The game mode decides, never the map's name: community missions also run on maps such as
// koth_fjord and pl_upward, which have no mvm_ in their name. titan_mvm_chaos 0 turns it off.
//
// Every new mission (map start, menu, vote or Warden switch, #1291), a refused !chaos and a
// passed vote log the decision. The mission's name and difficulty come from the mission list
// (catalog.sp), else TF2's own missions (mission.sp), else the popfile's name:
//   Chaos mode allowed: Kaizo (Advanced) [mvm_ghost_town_adv_kaizo on mvm_ghost_town, new mission]

static bool g_bChaosRead;
static char g_sChaosReadPopfile[PLATFORM_MAX_PATH];
static char g_sChaosMissionLabel[64];
static char g_sChaosMissionTier[16];      // "" when not known
static bool g_bChaosRestarted;            // the mission started over while Chaos is on (ChaosMission_NewRun)

void ChaosMission_Init()
{
	HookEventEx("mvm_reset_stats", Event_ChaosReset, EventHookMode_PostNoCopy);
}

/** The same mission from the start keeps its name, so only this tells it (#3256). A jump to another wave is the same run. */
public void Event_ChaosReset(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bChaosOn && !CashCarry_Jumping())
	{
		g_bChaosRestarted = true;
	}
}

/** The run is another one than at the last call: a mission other than `last`, or the same one from the start. `last` gets the mission of now. */
bool ChaosMission_NewRun(char[] last, int maxlen)
{
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	bool another = g_bChaosRestarted || !StrEqual(popfile, last, false);
	g_bChaosRestarted = false;
	strcopy(last, maxlen, popfile);
	return another;
}

void ChaosMission_OnMapStart()
{
	g_bChaosRead = false;
}

/** Chaos may run here: the convar, and an MvM game. */
bool Chaos_Here()
{
	return g_cvChaos.BoolValue && Mvm_Playing();
}

/** A mission (popfile) runs that was not looked at yet; it is now. Only MvM games have a popfile. */
bool Chaos_NewMission()
{
	return Chaos_ReadMission() && g_sChaosReadPopfile[0] != '\0';
}

/** Logs whether Chaos may run on the current mission; `when` names the occasion. */
void Chaos_LogCheck(const char[] when)
{
	Chaos_ReadMission();
	char map[PLATFORM_MAX_PATH], about[32];
	GetCurrentMap(map, sizeof(map));
	bool ok = Chaos_Here();
	strcopy(about, sizeof(about), g_sChaosMissionTier);
	if (!ok)
	{
		strcopy(about, sizeof(about), g_cvChaos.BoolValue ? "no MvM game" : "titan_mvm_chaos 0");
	}
	else if (about[0] == '\0')
	{
		strcopy(about, sizeof(about), "difficulty not known");
	}
	LogMessage("Chaos mode %s: %s (%s) [%s on %s, %s]", ok ? "allowed" : "refused", g_sChaosMissionLabel, about, g_sChaosReadPopfile, map, when);
}

/** Looks at the mission running now, once per popfile. True when it is new since the last call. */
static bool Chaos_ReadMission()
{
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	if (g_bChaosRead && StrEqual(popfile, g_sChaosReadPopfile, false))
	{
		return false;
	}
	g_bChaosRead = true;
	strcopy(g_sChaosReadPopfile, sizeof(g_sChaosReadPopfile), popfile);
	g_sChaosMissionTier[0] = '\0';

	char stockTier[8];
	MissionEntry entry;
	if (popfile[0] == '\0')
	{
		GetCurrentMap(g_sChaosMissionLabel, sizeof(g_sChaosMissionLabel));
	}
	else if (Catalog_Find(popfile, entry))
	{
		strcopy(g_sChaosMissionLabel, sizeof(g_sChaosMissionLabel), entry.label);
		Catalog_TierName(entry.tier, g_sChaosMissionTier, sizeof(g_sChaosMissionTier));
	}
	else if (Mission_Stock(popfile, g_sChaosMissionLabel, sizeof(g_sChaosMissionLabel), stockTier, sizeof(stockTier)))
	{
		Catalog_TierName(Catalog_TierOf(stockTier), g_sChaosMissionTier, sizeof(g_sChaosMissionTier));
	}
	else
	{
		strcopy(g_sChaosMissionLabel, sizeof(g_sChaosMissionLabel), popfile);
	}
	return true;
}
