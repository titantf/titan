// titan-mapfetch: a map that is not on this server is fetched from FastDL first, then the
// change goes ahead (game/server/README.md "Maps on demand").
//
// The server keeps only its rotation and recently played maps (the FastDL has thousands).
// When changelevel (server console / rcon), sm_map, sm_setnextmap, sm_votemap or sm_nominate
// names a map that is not on disk, this plugin holds the command, asks the local helper
// (game/server/mapfetch.py, 127.0.0.1 only) to download and check it, and runs the command
// again once the map is there. A map that is not on FastDL, too big or does not fit under the
// disk cap is refused with a message; nothing changes.
//
// Map votes (Ultimate Mapchooser): UMC's SetNextMap is refused for a map that is not on disk, so
// sm_nextmap stays empty and the game would fall back to its own mapcycle. UMC_OnNextmapSet, UMC's
// own forward for the winner, starts the download at once; the map change waits for it (the
// game's end-of-map changelevel is held), and the winner becomes the next map once it is there.
// When the download fails, the server stays on the current map and says why.
//
// Downloads run one at a time; a request that comes while one runs waits in the queue
// (titan-mapfetch/queue.sp). A map vote's winner goes first.
//
// Also: when the next map is set to a missing map, it is fetched and becomes the next map once it
// is there, and every map start tells the helper which maps are in use, so they are never evicted.
//
// titan-mapfetch/state.sp keeps the server on the chosen map: TF2 asks for mvm_decoy again after
// a won mission, and every server start used to go to the boot map.
//
// Players (no change-map admin flag) can only trigger a fetch through sm_nominate, only for a
// map of the server's mapcycle, and at most once per titan_mapfetch_player_cooldown seconds.
// Any other name goes straight to nominations.smx, which refuses it. A player's fetch is
// announced only to that player; admin, console and vote fetches are announced to everyone.
//
// Maps on hold (titan-mapfetch/held.sp, titantf/titan#1453) are refused with the reason, whoever asks.
//
// Christmas maps are in the rotation and the votes only in their season (titan-mapfetch/cycle.sp, titantf/titan#6997).
//
// Workshop maps (titan-mapfetch/workshop.sp, titantf/titan#719) are never fetched from FastDL: a
// command that names one by its map name runs again with its Workshop id, and the game downloads it. A change
// to one waits until it is here.
//
// Other plugins hear how every download ended: public void TitanMapfetch_OnFetched(const char[] maps,
// bool ok, const char[] reason), called before the next map is decided, so a plugin may set another
// one. titan-episodes (titantf/titan#1273) sets a missing episode as sm_nextmap and moves on to the
// episode after it only when the download failed. native bool TitanMapfetch_IsHeld(const char[] map) tells
// whether a map is on hold here now, so titan-episodes passes over one.
//
// Standalone: needs only SourceMod 1.12 and REST in Pawn (game/vendor/lock.json).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <ripext>
#include <titan/common/christmas>
#include <titan/common/map-trial>
#include <titan/common/tag>
#undef REQUIRE_PLUGIN
#include <mapchooser>

public Plugin myinfo =
{
	name = "Titan Map Fetch",
	author = "Titan",
	description = "Fetches a missing map from FastDL before a map change",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

#define MAP_LEN 64
#define CMD_LEN 512

ConVar g_cvPort;
ConVar g_cvCooldown;
ConVar g_cvNextmap;
GlobalForward g_hFetched;    // TitanMapfetch_OnFetched(maps, ok, reason)

ArrayList g_hCycle;          // maps of the mapcycle: the only names a player may make us fetch
float g_fNextPlayerFetch[MAXPLAYERS + 1];
char g_sCurrent[MAP_LEN];

#include "titan-mapfetch/state.sp"
#include "titan-mapfetch/cycle.sp"
#include "titan-mapfetch/queue.sp"
#include "titan-mapfetch/held.sp"
#include "titan-mapfetch/nextmap.sp"
#include "titan-mapfetch/change.sp"
#include "titan-mapfetch/workshop.sp"
#include "titan-mapfetch/workshop-change.sp"
#include "umc/include/umc_search.inc"

public void OnPluginStart()
{
	g_cvPort = CreateConVar("titan_mapfetch_port", "27080", "Port of the local map fetch helper (127.0.0.1)", FCVAR_PROTECTED, true, 1.0, true, 65535.0);
	g_cvCooldown = CreateConVar("titan_mapfetch_player_cooldown", "60", "Seconds between map fetches one player (no change-map flag) can trigger", FCVAR_PROTECTED, true, 0.0);
	g_hFetched = new GlobalForward("TitanMapfetch_OnFetched", ET_Ignore, Param_String, Param_Cell, Param_String);
	g_hJobs = new ArrayList(sizeof(Job));
	g_hCycle = new ArrayList(ByteCountToCells(MAP_LEN));
	g_cvNextmap = FindConVar("sm_nextmap");
	g_cvNextmap.GetString(g_sNext, sizeof(g_sNext));
	g_cvNextmap.AddChangeHook(Timed_NextmapChanged);
	GetCurrentMap(g_sCurrent, sizeof(g_sCurrent));
	RestoreLeave();
	AddCommandListener(Listen_Changelevel, "changelevel");
	AddCommandListener(Listen_Map, "map");
	AddCommandListener(Listen_Map, "changelevel2");
	AddCommandListener(Listen_Admin, "sm_map");
	AddCommandListener(Listen_Admin, "sm_setnextmap");
	AddCommandListener(Listen_Admin, "sm_votemap");
	AddCommandListener(Listen_Nominate, "sm_nominate");
	RegAdminCmd("sm_fetchmap", Command_FetchMap, ADMFLAG_CHANGEMAP, "sm_fetchmap <map>: download a map (FastDL, or the Steam Workshop for a Workshop map) without changing to it");
	Workshop_Start();
	Season_Start();
}

public void OnMapStart()
{
	GetCurrentMap(g_sCurrent, sizeof(g_sCurrent));
	// a new map: an older vote's download no longer decides anything
	g_sVoted[0] = '\0';
	Workshop_MapStart();
	NextmapMapStart();
	Season_MapStart();
}

public void OnConfigsExecuted()
{
	LoadCycle();
	FetchCycle();
	ReportPlayed();
	RequestFrame(Frame_NextmapReady);
}

public void OnClientDisconnect(int client)
{
	g_fNextPlayerFetch[client] = 0.0;
}

// True when map is in the mapcycle (any letter case); canon gets the mapcycle's own spelling, so
// a player's other spelling never reaches the helper as a second copy.
static bool InCycle(const char[] map, char[] canon, int maxlen)
{
	char name[MAP_LEN];
	for (int i = 0; i < g_hCycle.Length; i++)
	{
		g_hCycle.GetString(i, name, sizeof(name));
		if (StrEqual(name, map, false))
		{
			strcopy(canon, maxlen, name);
			return true;
		}
	}
	return false;
}

static bool IsMapAdmin(int client)
{
	return client <= 0 || CheckCommandAccess(client, "sm_fetchmap", ADMFLAG_CHANGEMAP);
}

// ------------------------------------------------------------------ helpers

bool ValidName(const char[] map)
{
	int len = strlen(map);
	if (len == 0 || len >= MAP_LEN || StrContains(map, "..") != -1)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = map[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '.'))
		{
			return false;
		}
	}
	return true;
}

// True when the engine knows the map (exact, or the fuzzy name the engine resolves itself).
static bool MapOnDisk(const char[] map)
{
	char found[PLATFORM_MAX_PATH];
	return FindMap(map, found, sizeof(found)) != FindMap_NotFound;
}

// True when the map is on disk under exactly this name.
bool MapHasFile(const char[] map)
{
	char found[PLATFORM_MAX_PATH];
	return FindMap(map, found, sizeof(found)) == FindMap_Found;
}

// The file first: it answers for nearly every map, and Workshop_Known reads UMC's whole map list.
bool NeedsFetch(const char[] map)
{
	return ValidName(map) && !MapHasFile(map) && !Workshop_Known(map) && !MapOnDisk(map);
}

// The same without the engine's fuzzy name: another version of the map (cp_foo_rc3 for cp_foo) is not
// the map that sm_fetchmap asks for (#4047).
static bool NeedsFile(const char[] map)
{
	char found[PLATFORM_MAX_PATH];
	if (!ValidName(map) || Workshop_Known(map))
	{
		return false;
	}
	FindMapResult result = FindMap(map, found, sizeof(found));
	return result == FindMap_NotFound || (result == FindMap_FuzzyMatch && !StrEqual(found, map, false));
}

// What a job still has to download: a command that takes a short name is happy with the engine's match.
bool Missing(const Job job, const char[] map)
{
	return job.kind == Job_Prefetch ? NeedsFile(map) : NeedsFetch(map);
}

void ReportPlayed()
{
	char url[256];
	if (!ValidName(g_sCurrent))
	{
		return;
	}
	FormatEx(url, sizeof(url), "http://127.0.0.1:%d/played?map=%s&next=%s", g_cvPort.IntValue, g_sCurrent, ValidName(g_sNext) ? g_sNext : "");
	HTTPRequest req = new HTTPRequest(url);
	req.Timeout = 10;
	req.Get(OnPlayedResponse);
}

public void OnPlayedResponse(HTTPResponse response, any value, const char[] error)
{
	// best effort: the helper keeps its old order when this is missed
}

// Queue a command whose maps are missing. Returns true when it was held (queued or refused).
static bool Hold(int client, const char[] command, const char[][] maps, int count)
{
	Job job;
	for (int i = 0; i < count; i++)
	{
		if (NeedsFetch(maps[i]))
		{
			if (job.maps[0] != '\0')
			{
				StrCat(job.maps, sizeof(job.maps), " ");
			}
			StrCat(job.maps, sizeof(job.maps), maps[i]);
		}
	}
	if (job.maps[0] == '\0')
	{
		return false;
	}
	strcopy(job.command, sizeof(job.command), command);
	job.userid = client > 0 ? GetClientUserId(client) : 0;
	job.announceAll = IsMapAdmin(client);
	job.kind = Job_Command;
	Submit(job, client);
	return true;
}

// Queue a job and tell the requester when it waits behind others.
static void Submit(Job job, int client)
{
	int ahead = g_hJobs.Length;
	if (!Enqueue(job, false))
	{
		if (client > 0)
		{
			PrintToChat(client, "%sToo many map downloads are waiting, try again in a minute.", TITAN_TAG);
		}
		PrintToServer("[titan-mapfetch] queue full, refused: %s", job.command[0] != '\0' ? job.command : job.maps);
		return;
	}
	if (ahead > 0)
	{
		char text[192];
		FormatEx(text, sizeof(text), "%s is queued: it downloads after %d other map request%s.", job.maps, ahead, ahead == 1 ? "" : "s");
		Tell(job.userid, text);
	}
}

// ------------------------------------------------------------------ map votes (Ultimate Mapchooser)

// UMC's forward, called right after its vote (or its random pick) set the next map. kv is UMC's and
// closed after this call.
public void UMC_OnNextmapSet(Handle kv, const char[] map, const char[] group, const char[] display)
{
	if (HeldAt(map) != -1)
	{
		return; // OnNextmapChanged put the old next map back
	}
	if (!NeedsFetch(map))
	{
		g_sVoted[0] = '\0'; // on disk: SetNextMap took it; an older winner's download no longer matters
		if (g_NextWhy != Why_Set || !SameMap(map, g_sNext)) // UMC's sm_setnextmap comes here too
		{
			Claim(map, Why_Vote, "UMC");
		}
		return;
	}
	PrintToChatAll("%s%s won the vote. It is downloading now; the map change waits for it.", TITAN_PLAIN, map);
	PrintToServer("[titan-mapfetch] vote winner %s is not on disk: fetching", map);
	FetchNext(map, Why_Vote, "UMC");
}

bool GameOver()
{
	return GameRules_GetRoundState() == RoundState_GameOver;
}

// ------------------------------------------------------------------ listeners

public Action Listen_Changelevel(int client, const char[] command, int argc)
{
	if (client != 0)
	{
		return Plugin_Continue;
	}
	if (HeldChange(argc) || Workshop_Redirect(client, command, argc))
	{
		return Plugin_Stop;
	}
	if (argc < 1)
	{
		return Plugin_Continue;
	}
	char maps[1][MAP_LEN], line[CMD_LEN];
	GetCmdArg(1, maps[0], sizeof(maps[]));
	if (StopChange(maps[0]))
	{
		return Plugin_Stop;
	}
	FormatEx(line, sizeof(line), "changelevel %s", maps[0]);
	if (!GameOver()) // not the game's own ask at the end of a map
	{
		NewerChange(maps[0]);
	}
	if (Workshop_HoldChange(maps[0]) || Hold(0, line, maps, 1))
	{
		return Plugin_Stop;
	}
	Leave(maps[0]);
	return Plugin_Continue;
}

// map, changelevel2: only a map on hold is stopped.
public Action Listen_Map(int client, const char[] command, int argc)
{
	return client == 0 && RefuseHeld(client, argc) ? Plugin_Stop : Plugin_Continue;
}

// sm_map, sm_setnextmap, sm_votemap: admins only (the command itself checks the flags again).
public Action Listen_Admin(int client, const char[] command, int argc)
{
	if (argc < 1 || (client > 0 && !CheckCommandAccess(client, command, StrEqual(command, "sm_votemap") ? ADMFLAG_VOTE : ADMFLAG_CHANGEMAP)))
	{
		return Plugin_Continue;
	}
	if (RefuseHeld(client, argc) || Workshop_Redirect(client, command, argc))
	{
		return Plugin_Stop;
	}
	int count = argc > JOB_MAPS ? JOB_MAPS : argc;
	char maps[JOB_MAPS][MAP_LEN], line[CMD_LEN];
	strcopy(line, sizeof(line), command);
	for (int i = 0; i < count; i++)
	{
		GetCmdArg(i + 1, maps[i], sizeof(maps[]));
		if (!ValidName(maps[i]))
		{
			return Plugin_Continue;
		}
		StrCat(line, sizeof(line), " ");
		StrCat(line, sizeof(line), maps[i]);
	}
	if (StrEqual(command, "sm_setnextmap"))
	{
		char by[64];
		Who(client, by, sizeof(by));
		if (NeedsFetch(maps[0]))
		{
			FetchNext(maps[0], Why_Set, by);
			ReplyToCommand(client, "%s%s is downloading; it becomes the next map once it is here.", TITAN_TAG_PLAIN, maps[0]);
			return Plugin_Stop;
		}
		g_sVoted[0] = '\0'; // newer than a pick that still downloads
		Claim(maps[0], Why_Set, by);
		return Plugin_Continue;
	}
	if (StrEqual(command, "sm_map", false))
	{
		NewerChange(maps[0]);
	}
	return Hold(client, line, maps, count) ? Plugin_Stop : Plugin_Continue;
}

// True for a part of a map's name in the vote's map list, false for a full name. Only a server with umc-nominate has one.
static bool PartOfListed(const char[] typed)
{
	if (FindPluginByFile("umc-nominate.smx") == null)
	{
		return false;
	}
	bool whole, found;
	KeyValues list = new KeyValues("umc_mapcycle");
	if (list.ImportFromFile(WORKSHOP_CYCLE))
	{
		ArrayList maps = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
		ArrayList names = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
		found = UMC_SearchMaps(list, typed, maps, names, whole) > 0 && !whole;
		delete maps;
		delete names;
	}
	delete list;
	return found;
}

// sm_nominate <map>: players. A player may only make us fetch a map of the mapcycle, once per
// cooldown; any other name goes to nominations.smx untouched, which refuses it. Admins with the
// change-map flag may nominate any FastDL map. A part of a name in the vote's map list is for umc-nominate.sp, which
// finds the map and runs the command again with its full name (#7047).
public Action Listen_Nominate(int client, const char[] command, int argc)
{
	if (client <= 0 || argc < 1)
	{
		return Plugin_Continue;
	}
	if (RefuseHeld(client, argc) || Workshop_Redirect(client, command, argc))
	{
		return Plugin_Stop;
	}
	char maps[1][MAP_LEN], line[CMD_LEN];
	GetCmdArg(1, maps[0], sizeof(maps[]));
	if (!NeedsFetch(maps[0]))
	{
		return Plugin_Continue;
	}
	if (!IsMapAdmin(client))
	{
		if (!InCycle(maps[0], maps[0], sizeof(maps[])))
		{
			return Plugin_Continue;
		}
		if (!NeedsFetch(maps[0]))
		{
			return Plugin_Continue; // the mapcycle's spelling is on disk
		}
		float now = GetEngineTime();
		if (now < g_fNextPlayerFetch[client])
		{
			int wait = RoundToCeil(g_fNextPlayerFetch[client] - now);
			PrintToChat(client, "%sPlease wait %d %s before asking for another map.", TITAN_TAG, wait, wait == 1 ? "second" : "seconds");
			return Plugin_Stop;
		}
		g_fNextPlayerFetch[client] = now + g_cvCooldown.FloatValue;
	}
	else if (PartOfListed(maps[0]))
	{
		return Plugin_Continue;
	}
	FormatEx(line, sizeof(line), "sm_nominate %s", maps[0]);
	return Hold(client, line, maps, 1) ? Plugin_Stop : Plugin_Continue;
}

public Action Command_FetchMap(int client, int args)
{
	if (args < 1)
	{
		ReplyToCommand(client, "%sUsage: sm_fetchmap <map>", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char map[MAP_LEN];
	GetCmdArg(1, map, sizeof(map));
	if (Workshop_Fetch(client, map))
	{
		return Plugin_Handled;
	}
	if (!NeedsFile(map))
	{
		ReplyToCommand(client, "%s%s is already on the server (or not a valid map name).", TITAN_TAG_PLAIN, map);
		return Plugin_Handled;
	}
	Job job;
	strcopy(job.maps, sizeof(job.maps), map);
	job.userid = client > 0 ? GetClientUserId(client) : 0;
	job.kind = Job_Prefetch;
	ReplyToCommand(client, "%sFetching %s...", TITAN_TAG_PLAIN, map);
	Submit(job, client);
	LogAction(client, -1, "\"%L\" fetched the map %s", client, map);
	return Plugin_Handled;
}
