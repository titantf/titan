// titan-api — the only plugin that talks to the backend (docs/game/ARCHITECTURE.md §4).
// FROZEN INTERFACE: domains implement against it; changes go through the foundation.
//
// Rules for dependent plugins:
// - Guard every native with a cached flag kept in OnLibraryAdded/OnLibraryRemoved("titan-api").
// - Never call getters in OnGameFrame / OnPlayerRunCmd / damage hooks / HUD ticks: cache typed
//   values in TitanAPI_OnPlayerLoaded / TitanAPI_OnPlayerSectionUpdated.
// - Effects a player waits for are applied from TitanAPI_OnEventResult (persistent), not from
//   per-call callbacks (lost on reload).
// - Text that came from the website is printed only as a "%s" argument after
//   TitanAPI_SanitizeRemoteText.
#if defined _titan_api_included
 #endinput
#endif
#define _titan_api_included

#include <ripext>
#include <titan/menu> // Titan_MenuTitle / Titan_PanelTitle for every titan menu (#1325)

#define TITAN_API_LIBRARY "titan-api"

enum TitanApiState { TitanApi_Starting = 0, TitanApi_Online, TitanApi_Degraded, TitanApi_Misconfigured };

// A player's account load (TitanAPI_GetPlayerLoadState, #333).
enum TitanLoadState {
	TitanLoad_None = 0,  // no account session (bot, Steam not verified yet)
	TitanLoad_Loading,   // first fetch on its way (the saved copy may show: TitanAPI_IsPlayerFromCache)
	TitanLoad_Loaded,    // live data
	TitanLoad_Failed     // the fetch failed; titan-api keeps refetching by itself
};

// What TitanAPI_RetryPlayerLoad did.
enum TitanLoadRetry {
	TitanRetry_Started = 0, // a snapshot GET is on its way
	TitanRetry_Wait,        // rate limited: waitSeconds until the next retry
	TitanRetry_InFlight,    // already loading
	TitanRetry_Loaded,      // already live
	TitanRetry_Offline,     // the API breaker is open (waitSeconds to its next probe); recovery refetches
	TitanRetry_Unavailable  // no session, or titan-api is not configured
};

enum TitanEventStatus {
	TitanEvent_Applied = 0,   // server applied it now
	TitanEvent_Duplicate,     // server had already APPLIED it (result is the original one); a repeat of an
	                          // event first rejected/expired arrives as TitanEvent_Rejected/Expired instead
	TitanEvent_Rejected,      // permanent business/validation failure (code says why)
	TitanEvent_Retry,         // transient; still queued (only seen by OnEventResult when attempts>3)
	TitanEvent_Expired,       // too old / past its deadline; not applied, nothing charged
	TitanEvent_Offline,       // local: not queued because API is degraded/misconfigured and FailIfOffline was set
	TitanEvent_Dropped        // local: outbox overflow
};

// Bit flags (explicit values: spcomp 1.12 deprecates enum multipliers such as `(<<= 1)`).
enum TitanEmitFlags {
	TitanEmit_Default = 0,
	TitanEmit_Immediate = 1,      // flush now, a player is waiting for the result (gets a deadline: 15 s for a player's action)
	TitanEmit_FailIfOffline = 2,  // do not queue while degraded/misconfigured; fail fast
	TitanEmit_ServerScoped = 4,   // no steamId (client must be 0)
	TitanEmit_NoDeadline = 8      // the effect already ran: no deadline, also for an immediate type
};

typeset TitanResultCallback {
	// result is owned by titan-api and only valid during the call (may be null)
	function void (TitanEventStatus status, const char[] eventId, const char[] code, JSONObject result, any data);
};
typeset TitanHttpCallback {
	// body is owned by titan-api and only valid during the call (may be null)
	function void (int httpStatus, JSON body, const char[] error, any data);
};
typeset TitanSavedItemCallback {
	// path as in TitanAPI_GetString ("loadout.slots.trail.function"); savedAt: unix time of the newest loadout with it
	function void (const char[] path, const char[] itemFunction, int savedAt);
};

// ---- state / time ----------------------------------------------------------
native TitanApiState TitanAPI_GetState();
native int  TitanAPI_Now();                                   // unix seconds, server-synced, monotonic
// ---- players ---------------------------------------------------------------
native bool TitanAPI_IsPlayerLoaded(int client);
native bool TitanAPI_IsPlayerFromCache(int client);
native bool TitanAPI_GetSteamId64(int client, char[] buffer, int maxlen);
native bool TitanAPI_GetSessionId(int client, char[] buffer, int maxlen);
native int  TitanAPI_FindClientBySteamId64(const char[] steamId64);   // 0 if not in game
native void TitanAPI_RefreshPlayer(int client, const char[] sections = "");  // "" = all, "a,b" = some
native TitanLoadState TitanAPI_GetPlayerLoadState(int client);
// One more full snapshot GET for a player whose load failed (a player's Retry button). Rate
// limited by titan-api: one per player every 30 s, one per server every 2 s, none while offline.
native TitanLoadRetry TitanAPI_RetryPlayerLoad(int client, int &waitSeconds = 0);
// ---- snapshot reads -----------------------------------------------------------
// Snapshots are flattened into a per-client StringMap of dot paths on load and on every patch
// (e.g. "wallet.credits", "loadout.slots.trail.function", "quests.items.3.progress"), so each
// getter is one hash lookup with no handle allocation. Arrays also expose "<path>.length".
native bool TitanAPI_GetInt(int client, const char[] path, int &value);
native bool TitanAPI_GetBool(int client, const char[] path, bool &value);
native bool TitanAPI_GetFloat(int client, const char[] path, float &value);
native bool TitanAPI_GetString(int client, const char[] path, char[] buffer, int maxlen);
native int  TitanAPI_GetArrayLength(int client, const char[] path);      // -1 if not an array
native JSON TitanAPI_GetJSON(int client, const char[] path);             // new handle OWNED BY THE CALLER; caller deletes; null if missing (or loaded from cache)
native void TitanAPI_PatchLocal(int client, const char[] path, JSON value); // optimistic local write (copied); next refresh wins
// ---- server-scoped data from GET /bootstrap ----------------------------------
native bool TitanAPI_GetServerInt(const char[] path, int &value);
native bool TitanAPI_GetServerString(const char[] path, char[] buffer, int maxlen);
native JSON TitanAPI_GetServerJSON(const char[] path);                   // new handle owned by the caller; caller deletes
// ---- settings (Profile.gameSettings; coalesced into player.settings.set) ------
native bool TitanAPI_GetSetting(int client, const char[] key, int &value);   // bool/int settings
native bool TitanAPI_GetSettingString(int client, const char[] key, char[] buffer, int maxlen);
native void TitanAPI_SetSetting(int client, const char[] key, int value);
native void TitanAPI_SetSettingString(int client, const char[] key, const char[] value);
// Custom content off for one player, until the map ends or it is turned on again (#1442). Never saved.
// TitanAPI_GetSetting then answers `contentOff` 1, `hideEffects` 1 and `snow` 0 (titan/lowperf.inc), and
// TitanAPI_OnPlayerSectionUpdated(client, "settings") fires on a change. titan-server owns it. False for
// a client titan-api does not know. Newer than some titan-api builds: check GetFeatureStatus(FeatureType_Native,
// "TitanAPI_SetContentOff") before the call.
native bool TitanAPI_SetContentOff(int client, bool off);
// The player's Titan Launcher has the current Titan Core pack on: our model files are in their game (#2074).
// TitanAPI_GetSetting then answers `contentCore` 1. Never saved, forgotten on a map change, no forward.
// titan-server owns it. Check GetFeatureStatus before the call, as above.
native bool TitanAPI_SetContentCore(int client, bool core);
// ---- saved loadouts ----------------------------------------------------------
// The items equipped in the loadouts this server saved after the unix time `since`, newest first, each slot
// and item once and without its player (#1690). Runs inside the call and reads every saved loadout: call it
// once, never per map or per player. Returns the unix time of the oldest saved loadout (now when none is
// saved), or 0 when it could not be read; ask again later then. Newer than some titan-api builds: check
// GetFeatureStatus(FeatureType_Native, "TitanAPI_ReadSavedItems") before the call.
native int  TitanAPI_ReadSavedItems(TitanSavedItemCallback callback, int since);
// The same for the skins players saved: path "cosmetics.skins.<class key>" and the skin's menu value (#1690).
// Returns the unix time of the oldest saved cosmetics. Check GetFeatureStatus before the call, as above.
native int  TitanAPI_ReadSavedSkins(TitanSavedItemCallback callback, int since);
// ---- events ----------------------------------------------------------------
// payload is serialized immediately; the caller still owns and must delete it.
native bool TitanAPI_Emit(int client, const char[] type, JSONObject payload, TitanEmitFlags flags = TitanEmit_Default);
native bool TitanAPI_EmitEx(int client, const char[] type, JSONObject payload, TitanEmitFlags flags,
                            char[] eventIdOut, int eventIdLen);                 // returns '<installId>:<seq>'
native bool TitanAPI_EmitWithCallback(int client, const char[] type, JSONObject payload,
                          TitanEmitFlags flags, TitanResultCallback callback, any data = 0);
// An event that still gets its last numbers: it is saved at once and sent `holdSeconds` later, so a crash
// or restart before that does not lose it (it then goes with what it has). TitanAPI_ReleaseHeld gives it its
// final payload and sends it now; false when it was sent already. Never for immediate events. Other events of
// the same player (or, without a player, of the same type) wait behind it. Newer than some titan-api builds:
// check GetFeatureStatus(FeatureType_Native, "TitanAPI_EmitHeld") before the call.
native bool TitanAPI_EmitHeld(int client, const char[] type, JSONObject payload, TitanEmitFlags flags, int holdSeconds,
                              char[] eventIdOut, int eventIdLen, TitanResultCallback callback, any data = 0);
native bool TitanAPI_ReleaseHeld(const char[] eventId, JSONObject payload);
native void TitanAPI_FlushNow();
// Send the events that are ready at the next worker tick (within about 1 s) instead of
// waiting for the 5 s debounce. Unlike FlushNow it does not flush the hot counters, and
// unlike TitanEmit_Immediate the events keep their normal lifetime. For lines that are
// read live elsewhere (chat); callers debounce it themselves.
native void TitanAPI_RequestFlush();
// titan-api shows a line at the top of the screen while a player's action waits for its result
// (titan-api/wait.sp, #1467): no plugin needs a loader of its own. This names the action the
// client started last ("Opening Chest", dots are added) and shows the line `showAfter` seconds
// after the press. Call it right after the emit. Newer than some titan-api builds: check
// GetFeatureStatus(FeatureType_Native, "TitanAPI_SetWaitText") before the call.
native void TitanAPI_SetWaitText(int client, const char[] text, float showAfter = 0.0);
// ---- hot counters ----------------------------------------------------------
native void TitanAPI_AddCounter(int client, const char[] key, int delta);    // key grammar: see §6; delta > 0 unless the prefix allows negatives
native int  TitanAPI_GetPendingCounter(int client, const char[] key);        // unflushed + in-flight (not yet reflected in the snapshot)
native void TitanAPI_FlushCounters(int client = 0, bool urgent = false);     // 0 = everyone
// ---- generic reads (GET relative to base_url, auth added; optional SQLite cache) ----
// query values are percent-encoded by titan-api (HTTPRequest.AppendQueryParam); never build "?a=b" yourself.
// The callback never runs inside the call: offline/cached answers arrive on the next frame.
// freshSeconds > 0: a cached 200 younger than that is served locally (next frame, no
// round trip); use it for server-wide reads (help, news, leaderboards), not per-player state.
native void TitanAPI_Get(const char[] path, StringMap query, TitanHttpCallback callback, any data = 0,
                         int cacheSeconds = 0, int waitSeconds = 0,            // waitSeconds > 0: long-poll, timeout = wait + 10 s
                         int freshSeconds = 0);
// ---- generic writes (POST relative to base_url, auth added) ----------------------
// For server reports the website keeps (plugins). Not queued and never retried: offline
// it answers httpStatus 0, error "offline", on the next frame. Gameplay writes are events
// (TitanAPI_Emit), not posts. The caller keeps `body`. Newer than some titan-api builds:
// check GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") before the call.
native void TitanAPI_Post(const char[] path, JSON body, TitanHttpCallback callback, any data = 0);
// ---- remote text ----------------------------------------------------------------
// Strips {color} tags and control bytes from text that came from the website (chat, news,
// welcome, sponsor). Print it only as an argument ("%s"), never as a format string.
native void TitanAPI_SanitizeRemoteText(char[] text, int maxlen);
// ---- convenience aliases (work-package brief names) ------------------------------
// TitanAPI_QueueEvent(type, steamId64, payload): TitanAPI_Emit for the in-game player with that
// SteamID64 (or a server-scoped event when steamId64 is ""). False when the player is not in game.
native bool TitanAPI_QueueEvent(const char[] type, const char[] steamId64, JSONObject payload);
// TitanAPI_GetSnapshot(client): refetch the player's snapshot; TitanAPI_OnSnapshotReady fires with
// the sections object when it arrived (also after every full load).
native bool TitanAPI_GetSnapshot(int client);
native bool TitanAPI_IsOnline();                              // state == TitanApi_Online
// True while the API sends the published plugin build with every players:revs answer: a new
// build then refetches the bootstrap at once (TitanAPI_OnBootstrap, server section `version`).
// False on an older API: read GET /version yourself.
native bool TitanAPI_HasLiveVersion();
// Outbox health (server heartbeat): rows waiting, age of the oldest (s), rows dropped locally
// in the last 24 h (never reached the server). Returns the breaker state.
native TitanApiState TitanAPI_GetOutboxStats(int &depth, int &oldestAgeS, int &dropped24h);
// ---- forwards --------------------------------------------------------------
forward void TitanAPI_OnReady();                                   // config + SQLite ready
forward void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState);
forward void TitanAPI_OnBootstrap();                               // server sections (re)loaded
// Fires only for a client that is IN GAME: a load completed during signon (OnClientAuthorized,
// before OnClientPutInServer) is delivered one frame after OnClientPutInServer, i.e. after every
// plugin reset its per-player state there. The live load follows a cache load once (fromCache=false).
forward void TitanAPI_OnPlayerLoaded(int client, bool fromCache);
// The player's account load failed before live data arrived (once per failure, in game only;
// again after a TitanAPI_RetryPlayerLoad that fails). fromCache: the saved copy shows meanwhile.
forward void TitanAPI_OnPlayerLoadFailed(int client, bool fromCache);
forward void TitanAPI_OnPlayerSectionUpdated(int client, const char[] section);   // also after hot patches
forward void TitanAPI_OnPlayerUnloading(int client, bool mapChange);
forward void TitanAPI_OnEventResult(const char[] eventId, const char[] type, const char[] steamId64,
                                    TitanEventStatus status, const char[] code, JSONObject result);
forward void TitanAPI_OnNotice(int client, const char[] kind, JSONObject data);   // client 0 = server-wide
// sections: { "<section>": {...} } owned by titan-api, valid during the call only.
forward void TitanAPI_OnSnapshotReady(int client, JSONObject sections);

public SharedPlugin __pl_titan_api = { name = "titan-api", file = "titan-api.smx",
#if defined REQUIRE_PLUGIN
	required = 1,
#else
	required = 0,
#endif
};

#if !defined REQUIRE_PLUGIN
public void __pl_titan_api_SetNTVOptional()
{
	MarkNativeAsOptional("TitanAPI_GetState");
	MarkNativeAsOptional("TitanAPI_Now");
	MarkNativeAsOptional("TitanAPI_IsPlayerLoaded");
	MarkNativeAsOptional("TitanAPI_IsPlayerFromCache");
	MarkNativeAsOptional("TitanAPI_GetSteamId64");
	MarkNativeAsOptional("TitanAPI_GetSessionId");
	MarkNativeAsOptional("TitanAPI_FindClientBySteamId64");
	MarkNativeAsOptional("TitanAPI_RefreshPlayer");
	MarkNativeAsOptional("TitanAPI_GetPlayerLoadState");
	MarkNativeAsOptional("TitanAPI_RetryPlayerLoad");
	MarkNativeAsOptional("TitanAPI_GetInt");
	MarkNativeAsOptional("TitanAPI_GetBool");
	MarkNativeAsOptional("TitanAPI_GetFloat");
	MarkNativeAsOptional("TitanAPI_GetString");
	MarkNativeAsOptional("TitanAPI_GetArrayLength");
	MarkNativeAsOptional("TitanAPI_GetJSON");
	MarkNativeAsOptional("TitanAPI_PatchLocal");
	MarkNativeAsOptional("TitanAPI_GetServerInt");
	MarkNativeAsOptional("TitanAPI_GetServerString");
	MarkNativeAsOptional("TitanAPI_GetServerJSON");
	MarkNativeAsOptional("TitanAPI_GetSetting");
	MarkNativeAsOptional("TitanAPI_GetSettingString");
	MarkNativeAsOptional("TitanAPI_SetSetting");
	MarkNativeAsOptional("TitanAPI_SetSettingString");
	MarkNativeAsOptional("TitanAPI_SetContentOff");
	MarkNativeAsOptional("TitanAPI_SetContentCore");
	MarkNativeAsOptional("TitanAPI_ReadSavedItems");
	MarkNativeAsOptional("TitanAPI_ReadSavedSkins");
	MarkNativeAsOptional("TitanAPI_Emit");
	MarkNativeAsOptional("TitanAPI_EmitEx");
	MarkNativeAsOptional("TitanAPI_EmitWithCallback");
	MarkNativeAsOptional("TitanAPI_EmitHeld");
	MarkNativeAsOptional("TitanAPI_ReleaseHeld");
	MarkNativeAsOptional("TitanAPI_FlushNow");
	MarkNativeAsOptional("TitanAPI_RequestFlush");
	MarkNativeAsOptional("TitanAPI_SetWaitText");
	MarkNativeAsOptional("TitanAPI_AddCounter");
	MarkNativeAsOptional("TitanAPI_GetPendingCounter");
	MarkNativeAsOptional("TitanAPI_FlushCounters");
	MarkNativeAsOptional("TitanAPI_Get");
	MarkNativeAsOptional("TitanAPI_Post");
	MarkNativeAsOptional("TitanAPI_SanitizeRemoteText");
	MarkNativeAsOptional("TitanAPI_QueueEvent");
	MarkNativeAsOptional("TitanAPI_GetSnapshot");
	MarkNativeAsOptional("TitanAPI_IsOnline");
	MarkNativeAsOptional("TitanAPI_HasLiveVersion");
	MarkNativeAsOptional("TitanAPI_GetOutboxStats");
}
#endif
