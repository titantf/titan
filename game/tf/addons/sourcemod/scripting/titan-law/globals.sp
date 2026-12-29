// Shared state of titan-law (legacy titan/law/variable.sp): library flags,
// the server-type cache and per-client damage tallies for top_damage.

native bool FriendlySimple_IsFriendly(int client);

bool g_bFriendly;

/** Cached `sm_servertype` checks (refreshed on config / map start, never per event). */
bool g_bDevServer;
bool g_bFarmServer;
bool g_bMachineAttacks;

ConVar g_cvDevProgress;
ConVar g_cvIdleLaw;

/** Damage dealt this round (legacy g_iLaw_Damage; never filled in legacy, so top_damage never fired). */
int g_iRoundDamage[MAXPLAYERS + 1];

/** Seconds played toward the next `play_time` point (playtime.sp), and the userid they belong to. */
int g_iPlayedSeconds[MAXPLAYERS + 1];
int g_iPlayedUserId[MAXPLAYERS + 1];

void Globals_Init()
{
	g_cvDevProgress = CreateConVar("titan_law_dev_progress", "0", "Fire law progress on development servers (legacy: never).", _, true, 0.0, true, 1.0);
	g_cvIdleLaw = CreateConVar("titan_idle_law", "1", "Idle servers: kills and other play move contracts, quests and challenges, AFK players included (never XP). 0 = only time played and bowling pins.", _, true, 0.0, true, 1.0);
	CreateConVar("titan_law_trace", "0", "Log why each task counted an event or not (very chatty, for checks only).", FCVAR_DONTRECORD, true, 0.0, true, 1.0);
	AutoExecConfig(true, "titan-law");
	Globals_RefreshServerType();
}

/** Follow sm_servertype changes after the configs (per-map configs can set it later). */
void Globals_HookServerType()
{
	static bool hooked = false;
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null && !hooked)
	{
		cv.AddChangeHook(Globals_OnServerTypeChanged);
		hooked = true;
	}
}

public void Globals_OnServerTypeChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	Globals_RefreshServerType();
}

/** An idle server where play moves nothing (`titan_idle_law 0`): skip the combat hooks there. */
bool Law_FarmSilent()
{
	return g_bFarmServer && !g_cvIdleLaw.BoolValue;
}

void Globals_RefreshServerType()
{
	g_bDevServer = QL_IsDev();
	g_bFarmServer = QL_IsFarm();
	g_bMachineAttacks = QL_IsMachineAttacks();
}

void Globals_OnMapStart()
{
	Globals_RefreshServerType();
	for (int client = 0; client <= MaxClients; client++)
	{
		g_iRoundDamage[client] = 0;
	}
}

void Globals_ResetClient(int client)
{
	g_iRoundDamage[client] = 0;
	// Not the play time seconds: a map change disconnects everybody (playtime.sp).
	Weapon_ResetClient(client);
}

bool Law_IsFriendly(int client)
{
	return g_bFriendly && FriendlySimple_IsFriendly(client);
}
