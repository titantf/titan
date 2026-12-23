// titan-contracts: shared state, constants and helpers (legacy titan/contract/variable.sp, stock.sp).

#define CONTRACT_TASKS_MAX 10
#define CONTRACT_STATUS_ACTIVE 0
#define CONTRACT_STATUS_COMPLETE 1
#define CONTRACT_STATUS_TURNING_IN 2

// Fees shown before confirming (contract CONTRACT_FEES; the server charges).
#define CONTRACT_ABANDON_RATE 0.001
#define CONTRACT_ABANDON_OVERDUE 150.0
#define CONTRACT_OVERDUE_CHARGE 15.0
#define CONTRACT_CHARGE_SCALE 0.1

#define CONTRACT_OFFERS_CACHE 30
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define CONTRACT_OFFERS_FRESH 15
/** A request older than this is taken as lost: ask again (#41). */
#define CONTRACT_REQUEST_TIMEOUT 40.0
/** accept / cancel / turn in: a second press inside this window waits for the first result. */
#define CONTRACT_ACTION_TIMEOUT 65.0

// Offer views drawn from the offers memory (offers_list.sp, #41); perf log names in s_ViewNames there.
#define CONTRACT_VIEW_NONE 0
#define CONTRACT_VIEW_MAIN 1
#define CONTRACT_VIEW_AUTHORS 2
#define CONTRACT_VIEW_LIST 3
#define CONTRACT_VIEW_DETAIL 4

/**
 * Bytes the text of a contract's page may use (#1269): TF2 shows 511 bytes of a
 * menu, and its action lines and the Back / Next / Exit keys need the rest.
 */
#define CONTRACT_PAGE_BYTES 380

#define SND_CYOA_OPEN "ui/cyoa_map_open.wav"
#define SND_CYOA_CLOSE "ui/cyoa_map_close.wav"
#define SND_CYOA_ACTIVATE "ui/cyoa_node_activate.wav"
#define SND_QUEST_ALERT "ui/quest_alert.wav"
#define SND_TICK "ui/quest_status_tick_novice.wav"
#define SND_DECODE "ui/quest_turn_in_decode.wav"
#define SND_ACCEPTED "ui/quest_turn_in_accepted.wav"
#define SND_ACCEPTED_HALLOWEEN "ui/quest_turn_in_accepted_halloween.wav"
#define SND_CANCEL "ui/quest_decode_accepted.wav"
#define SND_CANCEL_HALLOWEEN "ui/quest_decode_halloween.wav"
#define SND_COMPLETE_NOVICE "ui/quest_status_tick_novice_complete.wav"
#define SND_COMPLETE_ADVANCED "ui/quest_status_tick_advanced_complete.wav"
#define SND_COMPLETE_EXPERT "ui/quest_status_tick_expert_complete.wav"
#define SND_COMPLETE_HALLOWEEN "ui/quest_status_tick_complete_halloween.wav"
/** Longest contract accept sound path (game-contract ContractAcceptSoundSchema: 120). */
#define CONTRACT_SOUND_MAX 128
/** Titan content folder (titan-server content.sp): loose files the clients download. */
#define CONTRACT_CONTENT_DIR "custom/titan-defaults/"

/** The active contract of a player (snapshot `contracts.active`). */
enum struct ContractState
{
	bool active;
	char runId[32];
	char contractId[32];
	char name[96];
	char description[192];
	char author[64];
	char category[16];    // "job", "class" or "side" (side: solo daily extra, no author shown)
	int level;
	bool scoreMode;
	int goal;
	int score;
	int status;
	int acceptedAt;
	int deadline;
	int timeLimit;
	int taskCount;
	bool completing;
}

/** One task of the active contract. */
enum struct ContractTask
{
	char id[32];
	char key[80];          // "contract:<runId>:<taskId>"
	char name[128];       // objective in the site's words (label or rule sentence, #981)
	char module[48];
	int goal;              // tasks: points to reach; score: CP per hit
	int progress;
	bool local;
	int filter;            // index into g_hFilters[client], -1 = none
	int classMask;         // classes it counts for (bit 1 << TFClassType), 0 = any
	TitanObjectiveState st;
}

bool g_bApi;
bool g_bHud;

ContractState g_Contract[MAXPLAYERS + 1];
ContractTask g_Tasks[MAXPLAYERS + 1][CONTRACT_TASKS_MAX];
ArrayList g_hFilters[MAXPLAYERS + 1];

/** Scratch compiled filter (too big for the stack). */
LawCompiledFilter g_Scratch;

char g_sGamemode[128];   // titan-modes: "servertype|mode name"
float g_fRoundStart;

// navigation (legacy g_sJobs_CurrentAuthor, g_jJobDetails)
char g_sAuthor[MAXPLAYERS + 1][64];
char g_sDetailContract[MAXPLAYERS + 1][32];
/** The offer list shows side contracts (Daily page) instead of one market author (#1269). */
bool g_bSideList[MAXPLAYERS + 1];

// #41: the offer view on screen (redrawn when a background answer changes it),
// the view a player waits for while nothing is in memory yet, and the press
// time of an accept / cancel / turn in still waiting for its result.
Menu g_hShown[MAXPLAYERS + 1];
int g_iShown[MAXPLAYERS + 1];
int g_iWaiting[MAXPLAYERS + 1];
float g_fWaitingAt[MAXPLAYERS + 1];
float g_fActionAt[MAXPLAYERS + 1];

// #328: accept voice lines of the contracts seen (offers, accept results), kept
// across maps. Value: true = playable this map (precached; a Titan content file
// is in the download table, which only the map start can promise).
StringMap g_hAcceptSounds;

void Globals_Init()
{
	Objective_ServerType(g_sGamemode, sizeof(g_sGamemode));
	g_fRoundStart = GetGameTime();
}

void Globals_OnMapStart()
{
	static const char sounds[][] = {
		SND_CYOA_OPEN, SND_CYOA_CLOSE, SND_CYOA_ACTIVATE, SND_QUEST_ALERT, SND_TICK, SND_DECODE,
		SND_ACCEPTED, SND_ACCEPTED_HALLOWEEN, SND_CANCEL, SND_CANCEL_HALLOWEEN, SND_COMPLETE_NOVICE,
		SND_COMPLETE_ADVANCED, SND_COMPLETE_EXPERT, SND_COMPLETE_HALLOWEEN
	};
	for (int i = 0; i < sizeof(sounds); i++)
	{
		PrecacheSound(sounds[i]);
	}
	Contracts_PrepareAcceptSounds();
	g_fRoundStart = GetGameTime();
}

/** A contract accept sound from the API (#328), checked again: a path under sound/. */
static bool Contracts_SoundPathOk(const char[] path)
{
	int len = strlen(path);
	return len > 4 && len < CONTRACT_SOUND_MAX && path[0] != '/' && path[0] != '\\'
		&& StrContains(path, "..") == -1
		&& (StrEqual(path[len - 4], ".wav", false) || StrEqual(path[len - 4], ".mp3", false));
}

/**
 * Precache one accept sound. A stock sound (in the game's VPKs) plays at once;
 * a Titan content file goes in the download table, so it is playable only when
 * this runs at map start (players joined earlier would not have it).
 */
static bool Contracts_PrepareSound(const char[] path, bool mapStart)
{
	char file[PLATFORM_MAX_PATH], onDisk[PLATFORM_MAX_PATH];
	FormatEx(file, sizeof(file), "sound/%s", path);
	FormatEx(onDisk, sizeof(onDisk), "%s%s", CONTRACT_CONTENT_DIR, file);
	bool custom = FileExists(file) || FileExists(onDisk);
	if (custom ? !mapStart : !FileExists(file, true))
	{
		return false;
	}
	if (custom)
	{
		AddFileToDownloadsTable(file);
	}
	PrecacheSound(path, true);
	return true;
}

/** Map start: every accept sound seen so far is precached and, if custom, downloaded. */
static void Contracts_PrepareAcceptSounds()
{
	if (g_hAcceptSounds == null)
	{
		return;
	}
	StringMapSnapshot snap = g_hAcceptSounds.Snapshot();
	char path[CONTRACT_SOUND_MAX];
	for (int i = 0; i < snap.Length; i++)
	{
		snap.GetKey(i, path, sizeof(path));
		g_hAcceptSounds.SetValue(path, Contracts_PrepareSound(path, true));
	}
	delete snap;
}

/** The contract's own voice line (#328) when it can play, else the generic accept sound. */
void Contracts_PlayAcceptSound(int client, const char[] sound)
{
	if (sound[0] != '\0' && Contracts_LearnAcceptSound(sound))
	{
		EmitSoundToClient(client, sound);
		return;
	}
	for (int i = 0; i < 3; i++)
	{
		EmitSoundToClient(client, SND_CYOA_ACTIVATE);
	}
}

/** Remember a contract's accept sound (#328); true when it can play now. */
bool Contracts_LearnAcceptSound(const char[] path)
{
	if (!Contracts_SoundPathOk(path))
	{
		return false;
	}
	if (g_hAcceptSounds == null)
	{
		g_hAcceptSounds = new StringMap();
	}
	bool ready;
	if (g_hAcceptSounds.GetValue(path, ready))
	{
		return ready;
	}
	ready = Contracts_PrepareSound(path, false);
	g_hAcceptSounds.SetValue(path, ready);
	return ready;
}

/**
 * The server type is final only after the configs ran: titan-server.cfg sets
 * it, then the per-map configs (titan-mapconfigs) may override it. OnMapStart
 * still sees the previous map's value, so read it here and follow every later
 * change; tasks are re-checked against the new gamemode.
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
	if (StrEqual(before, g_sGamemode))
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_bApi && Contracts_IsHuman(client) && TitanAPI_IsPlayerLoaded(client))
		{
			Cache_Load(client);
		}
	}
}

void Globals_ResetClient(int client)
{
	g_sAuthor[client][0] = '\0';
	g_sDetailContract[client][0] = '\0';
	g_bSideList[client] = false;
	g_hShown[client] = null; // the menu's own End deletes it
	g_iShown[client] = CONTRACT_VIEW_NONE;
	g_iWaiting[client] = CONTRACT_VIEW_NONE;
	g_fWaitingAt[client] = 0.0;
	g_fActionAt[client] = 0.0;
}

/** True while an accept / cancel / turn in of this player waits for its result. */
bool Contracts_ActionBusy(int client)
{
	return g_fActionAt[client] > 0.0 && GetEngineTime() - g_fActionAt[client] < CONTRACT_ACTION_TIMEOUT;
}

/** Log an action's wait (press → result) and free the player for the next one. */
void Contracts_ActionDone(int client, const char[] command)
{
	if (g_fActionAt[client] > 0.0)
	{
		TitanPerf_Log(command, "api", g_fActionAt[client]);
	}
	g_fActionAt[client] = 0.0;
}

bool Contracts_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

bool Contracts_Setting(int client, const char[] key, bool fallback = true)
{
	int value = fallback ? 1 : 0;
	if (g_bApi)
	{
		TitanAPI_GetSetting(client, key, value);
	}
	return value != 0;
}

int Contracts_Now()
{
	return g_bApi ? TitanAPI_Now() : GetTime();
}

/** The completion sound of a contract of `level`. */
void Contracts_PlayComplete(int client, int level)
{
	if (Objective_IsHalloween())
	{
		EmitSoundToClient(client, SND_COMPLETE_HALLOWEEN);
	}
	else if (level >= 1 && level <= 5)
	{
		EmitSoundToClient(client, level <= 2 ? SND_COMPLETE_NOVICE : (level <= 4 ? SND_COMPLETE_ADVANCED : SND_COMPLETE_EXPERT));
	}
}

/** Contract multiplier (1 + 0.1 × level). */
float Contracts_LevelScale(int level)
{
	return 1.0 + CONTRACT_CHARGE_SCALE * float(level);
}

/** Abandon fee estimate in cents (the server computes the real one). */
int Contracts_AbandonFee(int client)
{
	int secondsLeft = g_Contract[client].deadline - Contracts_Now();
	float dollars = secondsLeft < 0
		? CONTRACT_ABANDON_OVERDUE * Contracts_LevelScale(g_Contract[client].level)
		: float(secondsLeft) * CONTRACT_ABANDON_RATE * Contracts_LevelScale(g_Contract[client].level);
	return RoundFloat(dollars * 100.0);
}

int Contracts_Credits(int client)
{
	int cents = 0;
	if (g_bApi)
	{
		TitanAPI_GetInt(client, "wallet.credits", cents);
	}
	return cents;
}

/** Task progress including unflushed counters. */
int Contracts_TaskCurrent(int client, int i)
{
	int pending = g_bApi ? TitanAPI_GetPendingCounter(client, g_Tasks[client][i].key) : 0;
	int current = g_Tasks[client][i].progress + pending;
	return current > g_Tasks[client][i].goal ? g_Tasks[client][i].goal : current;
}

/** Score including unflushed hits (each hit is worth the task CP). */
int Contracts_ScoreCurrent(int client)
{
	int score = g_Contract[client].score;
	if (g_bApi)
	{
		for (int i = 0; i < g_Contract[client].taskCount; i++)
		{
			score += TitanAPI_GetPendingCounter(client, g_Tasks[client][i].key) * g_Tasks[client][i].goal;
		}
	}
	return score > g_Contract[client].goal ? g_Contract[client].goal : score;
}
