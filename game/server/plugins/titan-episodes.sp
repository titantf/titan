// titan-episodes: the next Machine Attacks episode starts when one ends (titantf/titan#643).
//
// At its end a Machine Attacks map sends the server "changelevel mvm_ma_ep8_3" through a
// point_servercommand. titan-lock keeps that entity off, as a map must not run console commands, and
// the map of that name is an old version or not here. This plugin reads the ask and never runs it:
// from an mvm_ma_ map, a changelevel to an episode of the rotation, it changes to the rotation's
// version of that episode. Of the other texts, it only sets the settings in g_sSettings to 0 or 1
// itself. It blocks nothing: the rest stays refused because titan-lock (TITAN_LOCK=1) keeps the
// server commands of maps off.
//
// Each such ask is also told to other plugins, whatever map comes next (titantf/titan#1789):
//   forward void TitanEpisodes_OnEnded();   // the map ended its episode, on its own
// titan-mvm counts a won episode with it. An admin's map change, a vote and an episode that asks for
// itself after a lost round never call it.
//
// A map vote or sm_setnextmap wins over the episode. titan-mapfetch knows who picked the next map
// and keeps it in data/titan-map.txt (titantf/titan#714). Until somebody picks one, sm_nextmap is the
// next episode too, so "nextmap" tells players the right map. Built by setup.sh with TITAN_GAMEMODES=mvm.
//
// An episode that is not on disk is not passed over (titantf/titan#1273): it becomes sm_nextmap, which
// titan-mapfetch takes as a missing next map, downloads from FastDL and holds the map change for. Only
// when that download fails (TitanMapfetch_OnFetched) does the episode after it come next; the error log
// gets "Machine Attacks episode ... skipped" and staff in game are told, once an hour per map. Without
// titan-mapfetch a missing episode is passed over as before. An episode on hold (titantf/titan#1453) is passed over too.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <dhooks>
#include <titan/common/tag>

#include "titan-episodes/held.sp"

#define MAP_LEN 64
// Until the change: an RTV (2 s) or an admin's sm_map (3 s) that is under way goes first.
#define CHANGE_SECONDS 5
// variant_t on the 32-bit server: 20 bytes, fieldType behind the value (12) and the entity handle (4).
// A 64-bit server has other sizes, so OnPluginStart stops there.
#define VARIANT_SIZE 20
#define VARIANT_TYPE 16
#define FIELD_STRING 2
// An ended episode waits this long for a download (titan-mapfetch's helper gives up on one after 600 s).
#define FETCH_SECONDS 900
#define STAFF_QUIET 3600

// The spells of episode 10b and the grappling hook of episode 13. unload_gamemodes.cfg turns them
// off on every map. The other settings the maps send are TF2's own values or cheats.
static const char g_sSettings[][] = { "tf_spells_enabled", "tf_grapplinghook_enable" };

DynamicHook g_hAcceptInput;
char g_sEpisode[MAP_LEN]; // the rotation's map of the episode that was asked for
int g_iSeconds;           // since the ask, or since the last vote
Handle g_hChange;
char g_sUnknown[128];     // the last ask for an episode the rotation does not have (logged once)
char g_sBadName[256];     // the last picked name that is not a map name (logged once)
char g_sFetching[MAP_LEN]; // the episode titan-mapfetch downloads for the rotation ("" = none)
StringMap g_hFailed;      // episodes whose download failed on this map: the rotation passes over them
GlobalForward g_hEnded;   // TitanEpisodes_OnEnded
StringMap g_hTold;        // map -> when staff were last told its download failed

public Plugin myinfo =
{
	name = "Titan Episodes",
	author = "Titan",
	description = "Starts the next Machine Attacks episode",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	// gamedata/titan-episodes.txt: 4 on a 32-bit server, 8 on a 64-bit one, nothing on an unknown one.
	GameData layout = new GameData("titan-episodes");
	int pointer = layout == null ? -1 : layout.GetOffset("sizeof(void *)");
	delete layout;
	if (pointer != 4)
	{
		SetFailState("only for the 32-bit server: the AcceptInput value is read with its 32-bit layout (pointer size %d)", pointer);
	}
	GameData gamedata = new GameData("sdktools.games");
	int offset = gamedata == null ? -1 : gamedata.GetOffset("AcceptInput");
	delete gamedata;
	if (offset == -1)
	{
		SetFailState("SourceMod's sdktools.games has no AcceptInput offset");
	}
	// bool CBaseEntity::AcceptInput(const char *input, CBaseEntity *activator, CBaseEntity *caller, variant_t value, int output)
	g_hAcceptInput = new DynamicHook(offset, HookType_Entity, ReturnType_Bool, ThisPointer_CBaseEntity);
	g_hAcceptInput.AddParam(HookParamType_CharPtr);
	g_hAcceptInput.AddParam(HookParamType_CBaseEntity);
	g_hAcceptInput.AddParam(HookParamType_CBaseEntity);
	g_hAcceptInput.AddParam(HookParamType_Object, VARIANT_SIZE, DHookPass_ByVal | DHookPass_ODTOR | DHookPass_OCTOR | DHookPass_OASSIGNOP);
	g_hAcceptInput.AddParam(HookParamType_Int);
	g_hEnded = new GlobalForward("TitanEpisodes_OnEnded", ET_Ignore);
	g_hFailed = new StringMap();
	g_hTold = new StringMap();

	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "point_servercommand")) != -1)
	{
		g_hAcceptInput.HookEntity(Hook_Pre, entity, OnAcceptInput);
	}
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "point_servercommand"))
	{
		g_hAcceptInput.HookEntity(Hook_Pre, entity, OnAcceptInput);
	}
}

public void OnConfigsExecuted()
{
	// titan-mapfetch writes who picked the next map one frame after the configs.
	CreateTimer(1.0, Timer_NextEpisode, _, TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_NextEpisode(Handle timer)
{
	char here[16], map[MAP_LEN];
	if (OnEpisode(here, sizeof(here)) && !PickedMap(map, sizeof(map)) && RotationMap(here, true, map, sizeof(map)))
	{
		NextEpisode(map);
	}
	return Plugin_Stop;
}

public void OnMapEnd()
{
	delete g_hChange;
	g_sUnknown[0] = '\0';
	g_sBadName[0] = '\0';
	g_sFetching[0] = '\0';
	g_hFailed.Clear(); // the next map tries again: there may be room by then
}

// map becomes the next map; one that is not on disk is downloaded first by titan-mapfetch.
void NextEpisode(const char[] map)
{
	if (IsMapValid(map))
	{
		SetNextMap(map);
		return;
	}
	if (StrEqual(map, g_sFetching, false))
	{
		return;
	}
	strcopy(g_sFetching, sizeof(g_sFetching), map);
	LogMessage("episode %s is not on disk: titan-mapfetch downloads it", map);
	// SourceMod's SetNextMap refuses a map that is not on disk. titan-mapfetch's sm_nextmap hook fetches it,
	// keeps the old next map meanwhile, makes it the next map once it is there and holds the change for it.
	FindConVar("sm_nextmap").SetString(map);
}

// titan-mapfetch: a download ended (see titan-mapfetch.sp). Runs before titan-mapfetch decides the next map.
public void TitanMapfetch_OnFetched(const char[] maps, bool ok, const char[] reason)
{
	if (g_sFetching[0] == '\0' || !StrEqual(maps, g_sFetching, false))
	{
		return;
	}
	char map[MAP_LEN];
	strcopy(map, sizeof(map), g_sFetching);
	g_sFetching[0] = '\0';
	if (ok)
	{
		LogMessage("episode %s is on disk now", map);
		return;
	}
	SkipEpisode(map, reason);
}

// The download of map failed: the rotation passes over it on this map and goes on to the episode after it.
void SkipEpisode(const char[] map, const char[] reason)
{
	char id[16], next[MAP_LEN];
	g_hFailed.SetValue(map, true);
	bool found = EpisodeOf(map, id, sizeof(id)) && RotationMap(id, true, next, sizeof(next));
	LogError("Machine Attacks episode %s skipped: its download failed (%s). Next episode: %s", map, reason, found ? next : "none");
	TellStaff(map, reason);
	if (!found)
	{
		return;
	}
	if (g_hChange != null)
	{
		strcopy(g_sEpisode, sizeof(g_sEpisode), next); // an ended episode waits in Timer_Change
	}
	NextEpisode(next);
}

// Staff in game (whoever may change the map: sm_fetchmap gets it once there is room), at most once an
// hour per map. The error log line of SkipEpisode is the record.
void TellStaff(const char[] map, const char[] reason)
{
	int now = GetTime(), last;
	if (g_hTold.GetValue(map, last) && now - last < STAFF_QUIET)
	{
		return;
	}
	g_hTold.SetValue(map, now);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && !IsFakeClient(client) && CheckCommandAccess(client, "sm_fetchmap", ADMFLAG_CHANGEMAP))
		{
			PrintToChat(client, "%s(staff) Machine Attacks episode %s was skipped: %s. Free disk space, then sm_fetchmap %s.", TITAN_PLAIN, map, reason, map);
		}
	}
}

public MRESReturn OnAcceptInput(int entity, DHookReturn hReturn, DHookParam hParams)
{
	char text[128], here[16], asked[16];
	if (hParams.IsNull(1))
	{
		return MRES_Ignored;
	}
	hParams.GetString(1, text, sizeof(text));
	if (!StrEqual(text, "Command", false) || hParams.GetObjectVar(4, VARIANT_TYPE, ObjectValueType_Int) != FIELD_STRING
		|| !OnEpisode(here, sizeof(here)))
	{
		return MRES_Ignored;
	}
	hParams.GetObjectVarString(4, 0, ObjectValueType_String, text, sizeof(text));
	TrimString(text);
	if (strncmp(text, "changelevel ", 12, false) != 0 || !EpisodeOf(text[12], asked, sizeof(asked)))
	{
		if (!Setting(text))
		{
			return MRES_Ignored; // the game refuses it
		}
		hReturn.Value = true;
		return MRES_Supercede;
	}
	// The same episode: episode 14 asks for itself after a lost round. TF2 starts that round again.
	if (g_hChange == null && !StrEqual(asked, here))
	{
		EpisodeEnded(text[12], asked, here);
	}
	hReturn.Value = true;
	return MRES_Supercede;
}

// "tf_spells_enabled 1": a setting of g_sSettings to 0 or 1 is set, nothing else. Logged only when it
// changes, as a map may send it again and again.
bool Setting(const char[] text)
{
	char parts[3][48];
	if (ExplodeString(text, " ", parts, sizeof(parts), sizeof(parts[])) != 2
		|| !(StrEqual(parts[1], "0") || StrEqual(parts[1], "1")))
	{
		return false;
	}
	for (int i = 0; i < sizeof(g_sSettings); i++)
	{
		ConVar setting = StrEqual(parts[0], g_sSettings[i]) ? FindConVar(parts[0]) : null;
		if (setting != null)
		{
			if (setting.IntValue != StringToInt(parts[1]))
			{
				setting.SetString(parts[1]);
				LogMessage("the map sets %s", text);
			}
			return true;
		}
	}
	return false;
}

// The episode that is played. False on any map that is not mvm_ma_.
bool OnEpisode(char[] id, int maxlen)
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return strncmp(map, "mvm_ma_", 7) == 0 && EpisodeOf(map, id, maxlen);
}

// "7" for mvm_ma_ep7_3_v3, "12b1" for mvm_ma_ep12b1_4. False for any other name.
bool EpisodeOf(const char[] map, char[] id, int maxlen)
{
	static const char prefixes[][] = { "mvm_ma_ep", "mvm_machine_attacks_ep" };
	for (int i = 0; map[i] != '\0'; i++)
	{
		if (!IsCharAlpha(map[i]) && !IsCharNumeric(map[i]) && map[i] != '_')
		{
			return false;
		}
	}
	for (int i = 0; i < sizeof(prefixes); i++)
	{
		int len = strlen(prefixes[i]);
		if (strncmp(map, prefixes[i], len) == 0 && IsCharNumeric(map[len]))
		{
			if (SplitString(map[len], "_", id, maxlen) == -1)
			{
				strcopy(id, maxlen, map[len]);
			}
			return true;
		}
	}
	return false;
}

// An episode out of the rotation (missions-pulled.txt, titantf/titan#936: episode 12) gives the one
// after this map, so episode 11 goes on to 12b1 instead of staying.
void EpisodeEnded(const char[] ask, const char[] asked, const char[] here)
{
	Call_StartForward(g_hEnded);
	Call_Finish();
	bool skipped = !RotationMap(asked, false, g_sEpisode, sizeof(g_sEpisode));
	if (skipped && !RotationMap(here, true, g_sEpisode, sizeof(g_sEpisode)))
	{
		if (!StrEqual(ask, g_sUnknown))
		{
			strcopy(g_sUnknown, sizeof(g_sUnknown), ask);
			LogMessage("the map asks for %s: the rotation has no such episode that can be played", ask);
		}
		return;
	}
	if (skipped)
	{
		LogMessage("the episode ended: the map asks for %s, not in the rotation, so the next one: %s", ask, g_sEpisode);
	}
	else
	{
		LogMessage("the episode ended: the map asks for %s, the rotation has %s", ask, g_sEpisode);
	}
	g_iSeconds = 0;
	g_hChange = CreateTimer(1.0, Timer_Change, _, TIMER_REPEAT);
	if (!IsMapValid(g_sEpisode))
	{
		NextEpisode(g_sEpisode); // Timer_Change waits for the download
	}
}

// A rotation map that can come next: not on hold, and on disk, or titan-mapfetch can download it and its
// download did not fail on this map.
bool Playable(const char[] map)
{
	return !OnHold(map) && (IsMapValid(map) || (FindConVar("titan_mapfetch_port") != null && !g_hFailed.ContainsKey(map)));
}

// The map of an episode in the mapcycle file, or of the one after it (the first one after the last).
// Not ReadMapList(): it keeps its first look at which maps are on disk for as long as the file stays
// the same, and it leaves out the maps that are not on disk.
bool RotationMap(const char[] episode, bool after, char[] map, int maxlen)
{
	char path[PLATFORM_MAX_PATH], line[256], id[16];
	FindConVar("mapcyclefile").GetString(line, sizeof(line));
	FormatEx(path, sizeof(path), "cfg/%s", line);
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return false;
	}
	bool passed;
	map[0] = '\0';
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (!EpisodeOf(line, id, sizeof(id)))
		{
			continue;
		}
		bool same = StrEqual(id, episode);
		if (Playable(line) && (after ? passed || map[0] == '\0' : same))
		{
			strcopy(map, maxlen, line);
			if (passed || !after)
			{
				break;
			}
		}
		passed = passed || same;
	}
	delete file;
	return map[0] != '\0';
}

public Action Timer_Change(Handle timer)
{
	char map[MAP_LEN];
	if (IsVoteInProgress())
	{
		g_iSeconds = 0; // the vote may pick the map
		return Plugin_Continue;
	}
	// The episode's own download shows up as a pick ("set next map") until it ends.
	bool picked = PickedMap(map, sizeof(map)) && !g_hFailed.ContainsKey(map) && !StrEqual(map, g_sEpisode, false);
	if (!picked)
	{
		strcopy(map, sizeof(map), g_sEpisode);
	}
	if (++g_iSeconds == 1)
	{
		PrintToChatAll("%sEpisode finished. Next map: %s", TITAN_PLAIN, map);
	}
	if (!picked && !IsMapValid(map) && g_iSeconds >= FETCH_SECONDS)
	{
		g_sFetching[0] = '\0';
		SkipEpisode(map, "the download did not end in time"); // the next episode, or a new download
		if (StrEqual(map, g_sEpisode, false))
		{
			g_hChange = null;
			LogMessage("no episode to change to: the game's own map change goes ahead");
			return Plugin_Stop;
		}
		g_iSeconds = CHANGE_SECONDS;
		return Plugin_Continue;
	}
	// A picked map or the episode may still download. When a pick fails, titan-mapfetch drops it; when
	// the episode fails, SkipEpisode puts the one after it in g_sEpisode.
	if (g_iSeconds < CHANGE_SECONDS || !IsMapValid(map))
	{
		return Plugin_Continue;
	}
	g_hChange = null;
	if (!ValidName(map)) // PickedMap and RotationMap give only map names; this is the last check
	{
		LogMessage("no change to \"%s\": not a map name", map);
		return Plugin_Stop;
	}
	LogMessage("next map: %s (%s)", map, picked ? "picked by a vote or an admin" : "next episode");
	SetNextMap(map);
	ServerCommand("changelevel %s", map);
	return Plugin_Stop;
}

// The next map when somebody picked it: next= is a pick of this map; a pick of an earlier map that
// was not played yet has only its reason in why=. A name that is not a map name is logged and skipped.
bool PickedMap(char[] map, int maxlen)
{
	char path[PLATFORM_MAX_PATH], line[256], name[256];
	BuildPath(Path_SM, path, sizeof(path), "data/titan-map.txt");
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return false;
	}
	bool earlier;
	while (file.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (strncmp(line, "next=", 5) == 0)
		{
			strcopy(name, sizeof(name), line[5]);
		}
		else if (strncmp(line, "why=map vote", 12) == 0 || strncmp(line, "why=set next map", 16) == 0)
		{
			earlier = true;
		}
	}
	delete file;
	map[0] = '\0';
	if (name[0] == '\0' && earlier)
	{
		GetNextMap(name, sizeof(name));
	}
	if (name[0] == '\0')
	{
		return false;
	}
	if (!ValidName(name))
	{
		if (!StrEqual(name, g_sBadName))
		{
			strcopy(g_sBadName, sizeof(g_sBadName), name);
			LogMessage("skipped the picked map \"%s\": not a map name", name);
		}
		return false;
	}
	strcopy(map, maxlen, name);
	return true;
}

// The same rule as titan-mapfetch's ValidName: letters, digits, "_", "-" and ".", no "..".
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
