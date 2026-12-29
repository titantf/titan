// titan-api: constants and global state.

#define PLUGIN_TAG "[TitanAPI]"

#define STEAMID_LEN 24
#define UUID_LEN 40
#define EVENT_ID_LEN 64
/** Ordering chain key: a steamid or '#<type>' (server-scoped). */
#define CHAIN_LEN 72
#define PATH_LEN 160
#define VALUE_LEN 512
#define URL_LEN 512
#define CODE_LEN 64

#define MAX_PAYLOAD_BYTES 8192
#define PAYLOAD_BUF 8448

// §4.1 caps
#define OUTBOX_MAX_ROWS 50000
#define OUTBOX_COMPACT_ABOVE 10000
/** Compaction, once started, goes on down to this many rows. */
#define OUTBOX_COMPACT_TO 5000
/** Rows one tick merges or drops: all at once stopped the server for seconds. */
#define COMPACT_ROWS 25
#define DEFAULT_MAX_AGE 604800
#define DEAD_LETTER_DAYS 7

// §4.3 sync worker
#define FLUSH_READY_ROWS 25
#define FLUSH_OLDEST_SECONDS 5
#define MAX_BATCH_EVENTS 100
#define MAX_BATCH_BYTES 61440
#define ROW_OVERHEAD_BYTES 256
#define IMMEDIATE_DEADLINE_SECONDS 60
#define RESULT_RETRY_VISIBLE_AFTER 3

// §4.4 breaker
#define BREAKER_FAILURES 5
/** A timed-out lane request weighs this many failures: 2 consecutive hangs open the breaker. */
#define BREAKER_TIMEOUT_WEIGHT 3
#define BREAKER_COOLDOWN_MIN 15
/** Cool-downs double up to this (with jitter), so recovery is noticed within a minute. */
#define BREAKER_COOLDOWN_MAX 60
/** FailIfOffline emits fail fast while a lane request has been in flight this long. */
#define LANE_STALL_SECONDS 5
/** HTTP timeout of a batch a player waits on: a hung request is sent again (the server dedupes) while they still look. */
#define URGENT_TIMEOUT_SECONDS 6
/** After recovery every connected player is refetched spread over this many seconds. */
#define RECOVERY_REFRESH_SPREAD 30
/** Successful batches in a row before a halved g_iMaxBatch doubles again (413 recovery). */
#define MAX_BATCH_RECOVER_AFTER 10
#define MISCONFIGURED_PROBE_SECONDS 60

// §4.5 / §7
#define MAP_CHANGE_TIMEOUT_S 120.0
#define REV_POLL_SECONDS 20
#define REVALIDATE_SECONDS 600
/** That refresh asks for one player after another, over this many seconds (#3454). */
#define REVALIDATE_SPREAD 120
#define BOOTSTRAP_SECONDS 300
#define COUNTER_FLUSH_SECONDS 15
#define SNAPSHOT_RETRY_SECONDS 5.0
#define SNAPSHOT_RETRIES 6
#define MAX_REVS_STEAMIDS 101

#define REV_LEN 20

// ---- state ------------------------------------------------------------------
bool g_bLateLoad;
Database g_DB;
int g_iTxDepth;

char g_sInstallId[UUID_LEN];
char g_sBootId[UUID_LEN];
char g_sMap[128];

// config (configs/titan/api.cfg)
char g_sBaseUrl[URL_LEN];
char g_sToken[256];
bool g_bAllowInsecure;
int g_iTimeout = 10;
bool g_bHibernation;
ConVar g_cvUrl;
char g_sMisconfigured[128];

// breaker / lane
TitanApiState g_State = TitanApi_Starting;
int g_iFailures;
int g_iCooldown = BREAKER_COOLDOWN_MIN;
int g_iCooldownUntil;
int g_iNextMisconfiguredProbe;
bool g_bProbing;
// Per lane (lanes_pure.sp), one batch in flight in each:
bool g_bInFlight[LANES];
int g_iInFlightSince[LANES];
int g_iInFlightTimeout[LANES]; // of the request in flight: shorter when a player waits on it
int g_iRequestSerial[LANES];
ArrayList g_InFlightSeqs[LANES];   // seqs of the batch in flight
StringMap g_InFlightChains[LANES]; // and their chains: the other lane leaves these alone
StringMap g_FreshElsewhere[LANES]; // players the other lane brought news about while this one's batch flew
/** The API takes a player's own actions in a second request (`config.pressLane`). */
bool g_bPressLane;
bool g_bFlushRequested;
bool g_bUrgent;
int g_iMaxBatch = MAX_BATCH_EVENTS;
/** Upper bound of g_iMaxBatch: the server's tuned `maxBatch` (default MAX_BATCH_EVENTS). */
int g_iMaxBatchCap = MAX_BATCH_EVENTS;
/** Successful batch responses since the last 413. */
int g_iBatchOkStreak;
/** A 413 halved g_iMaxBatch and it has not recovered to the cap yet. */
bool g_bMaxBatchHalved;
/** The last MAIN batch was cut by g_iMaxBatch / MAX_BATCH_BYTES: more rows are known to wait. */
bool g_bLastBatchFull;
char g_sLastError[256];
int g_iOutboxCount;

// tuning (live from responses, `config`)
int g_iFlushIntervalSec = FLUSH_OLDEST_SECONDS;
int g_iCounterFlushSec = COUNTER_FLUSH_SECONDS;
int g_iRevPollSec = REV_POLL_SECONDS;

// clock (§4.5)
int g_iClockOffset;
int g_iClockLast;

// schedule
int g_iNextRevPoll;
int g_iNextRevalidate;
int g_iNextBootstrap;
int g_iNextHousekeeping;
bool g_bMapEnding;
bool g_bBootstrapInFlight;
bool g_bRevsInFlight;

// bootstrap (§7.3)
StringMap g_ServerFlat;            // "welcome.text" -> "..."
StringMap g_Types;                 // "items.equip" -> "class|immediate|serverScoped|v"
JSONObject g_ServerSections;       // live sections (null when loaded from cache)

// callbacks of EmitWithCallback: eventId -> DataPack(PrivateForward, data)
StringMap g_Callbacks;

// ---- per client ---------------------------------------------------------------
char g_sSteamId[MAXPLAYERS + 1][STEAMID_LEN];
char g_sSessionId[MAXPLAYERS + 1][EVENT_ID_LEN];
int g_iSessionStart[MAXPLAYERS + 1];
bool g_bLoaded[MAXPLAYERS + 1];
bool g_bFromCache[MAXPLAYERS + 1];
bool g_bSnapshotInFlight[MAXPLAYERS + 1];
int g_iSnapshotRetries[MAXPLAYERS + 1];
/** Next full refresh (recovery, every REVALIDATE_SECONDS, after a failed request): GetTime() when due (0 = none). */
int g_iRefreshAt[MAXPLAYERS + 1];
/**
 * TitanAPI_OnPlayerLoaded waits until the client is in game (dependents reset
 * their per-player state in OnClientPutInServer): 0 none, 1 fromCache, 2 live.
 */
int g_iLoadedPending[MAXPLAYERS + 1];
StringMap g_Flat[MAXPLAYERS + 1];      // "wallet.credits" -> "125050"
StringMap g_Revs[MAXPLAYERS + 1];      // section -> rev
JSONObject g_Sections[MAXPLAYERS + 1]; // live sections (null when from cache)
StringMap g_Counters[MAXPLAYERS + 1];  // unflushed deltas (authoritative)
StringMap g_CountersDirty[MAXPLAYERS + 1]; // not yet mirrored to SQLite
StringMap g_CountersInFlight[MAXPLAYERS + 1];
/** Sections patched by hot values while a snapshot GET was in flight (refetched after it). */
char g_sHotWhileFetching[MAXPLAYERS + 1][256];
/** In-flight deltas per counters.delta (Held_FlightKey → StringMap key → delta). */
StringMap g_CountersInFlightBySeq[MAXPLAYERS + 1];
int g_iCounterFirstAt[MAXPLAYERS + 1];
int g_iNextCounterFlush[MAXPLAYERS + 1];
JSONObject g_SettingsPatch[MAXPLAYERS + 1];
char g_sDisconnectReason[MAXPLAYERS + 1][128];
bool g_bDirtyCounters;

// ---- forwards -----------------------------------------------------------------
GlobalForward g_fwdReady;
GlobalForward g_fwdStateChanged;
GlobalForward g_fwdBootstrap;
GlobalForward g_fwdPlayerLoaded;
GlobalForward g_fwdSectionUpdated;
GlobalForward g_fwdPlayerUnloading;
GlobalForward g_fwdEventResult;
GlobalForward g_fwdNotice;
GlobalForward g_fwdSnapshotReady;


void Globals_Init()
{
	g_fwdReady = new GlobalForward("TitanAPI_OnReady", ET_Ignore);
	g_fwdStateChanged = new GlobalForward("TitanAPI_OnStateChanged", ET_Ignore, Param_Cell, Param_Cell);
	g_fwdBootstrap = new GlobalForward("TitanAPI_OnBootstrap", ET_Ignore);
	g_fwdPlayerLoaded = new GlobalForward("TitanAPI_OnPlayerLoaded", ET_Ignore, Param_Cell, Param_Cell);
	g_fwdSectionUpdated = new GlobalForward("TitanAPI_OnPlayerSectionUpdated", ET_Ignore, Param_Cell, Param_String);
	g_fwdPlayerUnloading = new GlobalForward("TitanAPI_OnPlayerUnloading", ET_Ignore, Param_Cell, Param_Cell);
	g_fwdEventResult = new GlobalForward("TitanAPI_OnEventResult", ET_Ignore, Param_String, Param_String, Param_String, Param_Cell, Param_String, Param_Cell);
	g_fwdNotice = new GlobalForward("TitanAPI_OnNotice", ET_Ignore, Param_Cell, Param_String, Param_Cell);
	g_fwdSnapshotReady = new GlobalForward("TitanAPI_OnSnapshotReady", ET_Ignore, Param_Cell, Param_Cell);

	g_ServerFlat = new StringMap();
	g_Types = new StringMap();
	g_Callbacks = new StringMap();
	for (int lane = 0; lane < LANES; lane++)
	{
		g_InFlightSeqs[lane] = new ArrayList();
		g_InFlightChains[lane] = new StringMap();
		g_FreshElsewhere[lane] = new StringMap();
	}
	GetCurrentMap(g_sMap, sizeof(g_sMap));
}

void SetApiState(TitanApiState state, const char[] reason = "")
{
	if (state == TitanApi_Misconfigured)
	{
		strcopy(g_sMisconfigured, sizeof(g_sMisconfigured), reason);
	}
	if (g_State == state)
	{
		return;
	}
	TitanApiState old = g_State;
	g_State = state;
	if (state == TitanApi_Misconfigured)
	{
		LogError("%s misconfigured: %s", PLUGIN_TAG, reason);
	}
	else
	{
		LogMessage("%s state %d -> %d%s%s", PLUGIN_TAG, old, state, reason[0] != '\0' ? ": " : "", reason);
	}
	Call_StartForward(g_fwdStateChanged);
	Call_PushCell(old);
	Call_PushCell(state);
	Call_Finish();
}
