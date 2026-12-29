// titan-challenges: shared state, cvars and small helpers
// (legacy titan/challenge/variable.sp, stock.sp).

// Tasks held per player. The API sends up to MAX_GAME_CHALLENGES of them, never more than this: raise
// it here first, and there once every server runs the new plugin (titantf/titan#1626).
#define CHALLENGES_MAX 96
#define CHALLENGES_VIEW_PINNED 1
#define CHALLENGES_VIEW_LOCAL 2
#define CHALLENGES_VIEW_SET 3
#define CHALLENGES_VIEW_SEARCH 4
#define CHALLENGES_VIEW_CATEGORIES 5
#define CHALLENGES_VIEW_SETS 6
#define CHALLENGES_VIEWS 7

#define SND_CHALLENGE_TICK "ui/quest_status_tick_novice.wav"
#define SND_CHALLENGE_COMPLETE "ui/quest_status_tick_novice_complete.wav"

// Progress hint and tick of one challenge: at most one per CHALLENGE_HINT_GAP
// seconds, but always at once on a new step (a tenth of the goal) or the goal.
#define CHALLENGE_HINT_GAP 30.0
#define CHALLENGE_HINT_STEPS 10

/** One active challenge of a player (snapshot `challenges.items.<index>`). */
enum struct ChallengeSlot
{
	char id[32];
	char key[48];          // counter key "challenge:<id>" (each objective has its own, objectives.sp)
	char module[48];
	char name[64];
	char setId[32];
	char setName[64];
	char categoryId[32];
	bool mission;          // of one MvM mission, which gives the set its name (#3760)
	int index;             // position in the snapshot array (hot path index)
	int goal;              // with objectives: how many of them finish it
	int progress;          // snapshot progress (pending counters come from titan-api)
	int objectives;        // how many it lists, 0 = one module (#248)
	bool anyOne;           // one done objective is enough
	int expiresAt;         // unix seconds, 0 = never
	bool pinned;
	bool local;            // can progress on this map / gamemode (legacy bLocal)
	bool ruled;            // built with its rule (false: none in the live section yet, #1501)
	bool completing;       // goal reached locally: waiting for the server
	int filter;            // index into g_hFilters[client], -1 = none compiled
	int firstStep;         // which of the First steps of a new player it is, 0 = none (#2089)
	int firstSteps;        // how many of them there are
	int opensAt;           // unix seconds: counts from then on, 0 = now
	int classMask;         // classes it counts for (bit 1 << TFClassType), 0 = any
	TitanObjectiveState st;
}

bool g_bApi;
bool g_bHud;

ConVar g_cvWebUrl;

ArrayList g_hSlots[MAXPLAYERS + 1];
ArrayList g_hFilters[MAXPLAYERS + 1];
/** Law module -> the slots that count it on this map (codes-pure.sp). */
StringMap g_hCodes[MAXPLAYERS + 1];

/** The player has First steps left (#2089, first_steps.sp). */
bool g_bFirstSteps[MAXPLAYERS + 1];

/** Scratch compiled filter (too big for the stack). */
LawCompiledFilter g_Scratch;

char g_sGamemode[128];   // titan-modes: "servertype|mode name"
float g_fRoundStart;

// menu navigation (legacy g_iChallenges_Current*)
int g_iView[MAXPLAYERS + 1];
/** First row of the page the player was on, for each list: Back shows it again (titantf/titan#1915). */
int g_iViewFirst[MAXPLAYERS + 1][CHALLENGES_VIEWS];
char g_sViewCategory[MAXPLAYERS + 1][32];
char g_sViewSet[MAXPLAYERS + 1][32];

/** Challenge id (or the community key) -> engine time its next progress hint may show. */
StringMap g_hHintNext[MAXPLAYERS + 1];

// catalog (GET /challenges/catalog): id → name / description
StringMap g_hCatalogName;
StringMap g_hCatalogDesc;

void Globals_Init()
{
	g_cvWebUrl = CreateConVar("titan_challenges_web_url", "https://titan.tf/contracts/campaign", "Website challenges page opened by the [Web UI] menu item.");
	AutoExecConfig(true, "titan-challenges");
	g_hCatalogName = new StringMap();
	g_hCatalogDesc = new StringMap();
	Objective_ServerType(g_sGamemode, sizeof(g_sGamemode));
	g_fRoundStart = GetGameTime();
}

void Globals_OnMapStart()
{
	PrecacheSound(SND_CHALLENGE_TICK);
	PrecacheSound(SND_CHALLENGE_COMPLETE);
	g_fRoundStart = GetGameTime();
}

/**
 * The server type is final only after the configs ran (titan-server.cfg, then
 * the per-map configs of titan-mapconfigs); OnMapStart still sees the previous
 * map's value. Read it here, follow later changes and re-check every
 * objective against the new gamemode.
 */
void Globals_OnConfigsExecuted()
{
	static bool hooked = false;
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null && !hooked)
	{
		cv.AddChangeHook(Globals_OnServerTypeChanged);
		hooked = true;
	}
	Globals_RefreshGamemode();
}

public void Globals_OnServerTypeChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	Globals_RefreshGamemode();
}

/** titan-modes found out which game mode runs (it can be later than the cvar). */
public void TitanMode_OnChanged(const char[] id, const char[] gamemode)
{
	Globals_RefreshGamemode();
}

void Globals_RefreshGamemode()
{
	char before[sizeof(g_sGamemode)];
	strcopy(before, sizeof(before), g_sGamemode);
	Objective_ServerType(g_sGamemode, sizeof(g_sGamemode));
	if (StrEqual(before, g_sGamemode) || !g_bApi)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Challenges_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
			Cards_Load(client);
		}
	}
	Community_Load();
}

void Globals_ResetClient(int client)
{
	Globals_ResetPages(client);
	Search_Reset(client);
	g_sViewCategory[client][0] = '\0';
	g_sViewSet[client][0] = '\0';
	delete g_hHintNext[client];
}

/** Every list opens at its first page again, and Back from a contract goes to the main page. */
void Globals_ResetPages(int client)
{
	g_iView[client] = 0;
	for (int view = 0; view < CHALLENGES_VIEWS; view++)
	{
		g_iViewFirst[client][view] = 0;
	}
}

bool Challenges_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

/** A boolean game setting (default when unknown). */
bool Challenges_Setting(int client, const char[] key, bool fallback = true)
{
	int value = fallback ? 1 : 0;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, key, value);
	}
	return value != 0;
}

/** Snapshot progress + unflushed/in-flight counter deltas. */
int Challenges_Current(int client, ChallengeSlot slot)
{
	if (slot.objectives > 0)
	{
		return Objectives_Done(client, slot);
	}
	int pending = g_bApi ? TitanAPI_GetPendingCounter(client, slot.key) : 0;
	int current = slot.progress + pending;
	return current > slot.goal ? slot.goal : current;
}

/**
 * "\nOpens in 9h", "\nEnds in 2d" or "\nEnded" (the list stays until the next
 * read), empty for a contract that is always open.
 */
void Challenges_TimeLine(const ChallengeSlot slot, char[] out, int maxlen)
{
	char time[32];
	int now = TitanAPI_Now();
	out[0] = '\0';
	if (slot.opensAt > now)
	{
		Objective_TimeToString(slot.opensAt - now, time, sizeof(time));
		FormatEx(out, maxlen, "\nOpens in %s", time);
	}
	else if (slot.expiresAt > now)
	{
		Objective_TimeToString(slot.expiresAt - now, time, sizeof(time));
		FormatEx(out, maxlen, "\nEnds in %s", time);
	}
	else if (slot.expiresAt > 0)
	{
		strcopy(out, maxlen, "\nEnded");
	}
}

/**
 * "★ Payload Pro 3/10": one menu line of TITAN_MENU_WIDTH (#1269). The pack
 * and the time left are on the contract's own page (Menus_Actions). With
 * `missions` a goal of one MvM mission names it, for a list with goals of
 * several: "Giant Hunter (On Titan) 0/1" (#3760).
 */
void Challenges_FormatLine(int client, ChallengeSlot slot, char[] out, int maxlen, bool missions = false)
{
	char progress[16], goal[16], count[40], mission[64];
	Objective_Number(Challenges_Current(client, slot), progress, sizeof(progress));
	Objective_Number(slot.goal, goal, sizeof(goal));
	FormatEx(count, sizeof(count), "%s/%s", progress, goal);
	if (missions && slot.mission)
	{
		Cache_CatalogName(slot.setId, slot.setName, mission, sizeof(mission));
	}
	Row_Text(out, maxlen, slot.name, mission, count, slot.pinned);
}
