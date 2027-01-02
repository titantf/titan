// titan-ma-balance: what players voted for on the Machine Attacks maps (titantf/titan#1706).
//
// Two lists of titan.tf's Balance Workshop: the weapon bans and the subtitles. ma-weapon-bans (titantf/Machine-Attacks) takes the
// weapons away and is built without titan-api, so this plugin brings it the list: a few seconds into a map it asks
// titan.tf, writes data/ma_weapon_bans.txt and runs ma_weapon_bans_reload. A change is in use from the next map
// change on. The file stays, so the last list also counts while the website cannot be reached; without it
// ma-weapon-bans uses the list it is built with.
//
// Only the Machine Attacks map configs load ma-weapon-bans: while its command is missing, its list is not asked for.
//
// The subtitles that differ from the maps' own files go to data/ma_subtitles.txt, and translationhook's command
// ma_subtitles_reload shows them on this map. Asked for only on a map that has a subtitle file.
//
// titan-api and the JSON extension are optional. Built by setup.sh with TITAN_GAMEMODES=mvm.
//
// Server log: "ma-bans list: version 3 from titan.tf, 5 weapons banned"; ma-weapon-bans then logs their names.
// "ma-subtitles list: version 2 from titan.tf, 4 lines changed"; translationhook then logs how many are on this map.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <titan/common/tag>
#undef REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <titan/api>
#define REQUIRE_EXTENSIONS
#define REQUIRE_PLUGIN

#define LIST_PATH    "/balance/ma-bans"
#define LOADED_PATH  "/balance/ma-bans/loaded"
#define BANS_FILE    "data/ma_weapon_bans.txt" // as BANS_FILE in Machine-Attacks' ma_ban_list.inc
#define BANS_RELOAD  "ma_weapon_bans_reload"
#define SUBS_PATH    "/balance/ma-subtitles"
#define SUBS_LOADED  "/balance/ma-subtitles/loaded"
#define SUBS_FILE    "data/ma_subtitles.txt" // as CHANGED_FILE in translationhook.sp
#define SUBS_RELOAD  "ma_subtitles_reload"
#define ASK_AFTER    5.0   // seconds after the configs: the map's own config has loaded ma-weapon-bans by then
#define ASK_UNTIL    120.0 // later in a map no weapon is taken away that was allowed at its start
#define CHAT_AFTER   45.0  // most players are back from the map change
#define CHAT_NAMES   3
#define NAME_LEN     64    // these three as ma-weapon-bans reads them
#define REASON_LEN   192
#define IDS_LEN      256
#define LINE_LEN     256   // as TEXT_LENGTH in translationhook.sp
#define KEY_LEN      64

enum
{
	List_Bans,
	List_Subtitles,
	List_Count
};

char g_sName[List_Count][] = { "ma-bans", "ma-subtitles" };

bool g_bMap;                  // this map's configs are in
bool g_bPlanned;              // the timer that asks runs
bool g_bAsking[List_Count];   // a question is on its way
bool g_bAnswered[List_Count]; // this map's answer is in

public Plugin myinfo =
{
	name = "Titan Machine Attacks Balance",
	author = "Titan",
	description = "Brings the weapon bans and subtitles players voted for to the Machine Attacks maps",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public APLRes AskPluginLoad2(Handle myself, bool late, char[] error, int err_max)
{
	// Without the JSON extension the plugin still loads and does nothing.
	MarkNativeAsOptional("JSONObject.JSONObject");
	MarkNativeAsOptional("JSONObject.Get");
	MarkNativeAsOptional("JSONObject.GetInt");
	MarkNativeAsOptional("JSONObject.GetString");
	MarkNativeAsOptional("JSONObject.HasKey");
	MarkNativeAsOptional("JSONObject.SetInt");
	MarkNativeAsOptional("JSONArray.Get");
	MarkNativeAsOptional("JSONArray.GetString");
	MarkNativeAsOptional("JSONArray.Length.get");
	return APLRes_Success;
}

public void OnConfigsExecuted()
{
	g_bMap = true;
	Plan();
}

public void OnMapEnd()
{
	g_bMap = false;
	g_bPlanned = false;
	for (int list = 0; list < List_Count; list++)
	{
		g_bAsking[list] = false;
		g_bAnswered[list] = false;
	}
}

/** titan-api starts later than this plugin, or the website was away for a moment. */
public void TitanAPI_OnReady()
{
	Plan();
}

public void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState)
{
	if (newState == TitanApi_Online)
	{
		Plan();
	}
}

static void Plan()
{
	if (g_bMap && !g_bPlanned)
	{
		g_bPlanned = true;
		CreateTimer(ASK_AFTER, Timer_Ask, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** Whether a plugin on this map uses the list. */
static bool IsUsed(int list)
{
	if (list == List_Bans)
	{
		return CommandExists(BANS_RELOAD);
	}
	char map[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	BuildPath(Path_SM, path, sizeof(path), "configs/maps_translation/%s.cfg", map);
	return CommandExists(SUBS_RELOAD) && FileExists(path);
}

static bool CanAsk(int list)
{
	return IsUsed(list) && GetGameTime() <= ASK_UNTIL && LibraryExists(TITAN_API_LIBRARY)
		&& GetFeatureStatus(FeatureType_Native, "TitanAPI_Get") == FeatureStatus_Available
		&& GetFeatureStatus(FeatureType_Native, "JSONObject.Get") == FeatureStatus_Available;
}

public Action Timer_Ask(Handle timer)
{
	g_bPlanned = false;
	for (int list = 0; list < List_Count; list++)
	{
		if (!g_bAsking[list] && !g_bAnswered[list] && CanAsk(list))
		{
			g_bAsking[list] = true;
			TitanAPI_Get(list == List_Bans ? LIST_PATH : SUBS_PATH, null, OnList, list);
		}
	}
	return Plugin_Stop;
}

public void OnList(int httpStatus, JSON body, const char[] error, any which)
{
	g_bAsking[which] = false;
	if (httpStatus != 200 || body == null)
	{
		LogMessage("%s list: no answer from titan.tf (%d %s), the last one stays", g_sName[which], httpStatus, error);
		return;
	}
	if (!CanAsk(which))
	{
		return; // the map changed meanwhile
	}

	JSONObject list = view_as<JSONObject>(body);
	if (!list.HasKey("version") || !list.HasKey("weapons"))
	{
		LogError("%s list: titan.tf's answer has no list in it, the last one stays", g_sName[which]);
		return;
	}
	g_bAnswered[which] = true;
	int version = list.GetInt("version");
	int count = Save(which, list, version);
	if (count == -1)
	{
		return;
	}
	LogMessage("%s list: version %d from titan.tf, %d %s", g_sName[which], version, count,
		which == List_Bans ? "weapons banned" : "lines changed");
	if (which == List_Bans)
	{
		ServerCommand(BANS_RELOAD);
		PlanChat(list);
	}
	else
	{
		ServerCommand(SUBS_RELOAD);
	}
	Report(which, version);
}

/** Writes the file of the plugin that uses the list. Returns its number of entries, -1: not written, the old file stays. */
static int Save(int which, JSONObject list, int version)
{
	KeyValues kv = new KeyValues(which == List_Bans ? "weapon_bans" : "subtitles");
	kv.SetNum("version", version);
	JSONArray weapons = view_as<JSONArray>(list.Get("weapons"));
	int count = weapons.Length;
	for (int i = 0; i < count; i++)
	{
		JSONObject weapon = view_as<JSONObject>(weapons.Get(i));
		if (which == List_Bans)
		{
			AddWeapon(kv, i + 1, weapon);
		}
		else
		{
			AddLine(kv, weapon);
		}
		delete weapon;
	}
	delete weapons;

	// Beside the old file first, so a server that stops halfway keeps a whole one.
	char path[PLATFORM_MAX_PATH], fresh[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), which == List_Bans ? BANS_FILE : SUBS_FILE);
	FormatEx(fresh, sizeof(fresh), "%s.new", path);
	bool saved = kv.ExportToFile(fresh) && RenameFile(path, fresh);
	delete kv;
	if (!saved)
	{
		LogError("%s list: could not write %s", g_sName[which], path);
		return -1;
	}
	return count;
}

static void AddWeapon(KeyValues kv, int number, JSONObject weapon)
{
	char section[12], name[NAME_LEN], reason[REASON_LEN], ids[IDS_LEN], id[16];
	weapon.GetString("name", name, sizeof(name));
	weapon.GetString("reason", reason, sizeof(reason));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	TitanAPI_SanitizeRemoteText(reason, sizeof(reason));
	JSONArray keys = view_as<JSONArray>(weapon.Get("keys"));
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetString(i, id, sizeof(id));
		Format(ids, sizeof(ids), "%s%s%s", ids, i ? " " : "", id);
	}
	delete keys;

	IntToString(number, section, sizeof(section));
	kv.JumpToKey(section, true);
	kv.SetString("name", name);
	kv.SetString("ids", ids);
	kv.SetString("reason", reason);
	kv.GoBack();
}

/** A key is the map and the line's name in it: "mvm_ma_ep10b_3_v3/t_1_1_97941". In the file each map is a section. */
static void AddLine(KeyValues kv, JSONObject line)
{
	char key[KEY_LEN], text[LINE_LEN];
	JSONArray keys = view_as<JSONArray>(line.Get("keys"));
	keys.GetString(0, key, sizeof(key));
	delete keys;
	int slash = FindCharInString(key, '/');
	if (slash == -1 || !line.GetString("text", text, sizeof(text)))
	{
		return;
	}
	TitanAPI_SanitizeRemoteText(text, sizeof(text));
	key[slash] = '\0';
	kv.JumpToKey(key, true);
	kv.SetString(key[slash + 1], text);
	kv.GoBack();
}

/** Tells the website which version is in use here. */
static void Report(int which, int version)
{
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		return;
	}
	JSONObject report = new JSONObject();
	report.SetInt("version", version);
	TitanAPI_Post(which == List_Bans ? LOADED_PATH : SUBS_LOADED, report, OnReported, which);
	delete report;
}

public void OnReported(int httpStatus, JSON body, const char[] error, any which)
{
	if (httpStatus != 200)
	{
		LogMessage("%s list: titan.tf did not take the report (%d %s)", g_sName[which], httpStatus, error);
	}
}

/** One line for everyone when this map has other bans than the last one. */
static void PlanChat(JSONObject list)
{
	if (!list.HasKey("changed"))
	{
		return;
	}
	JSONArray changed = view_as<JSONArray>(list.Get("changed"));
	int count = changed.Length;
	char names[160], name[NAME_LEN];
	for (int i = 0; i < count && i < CHAT_NAMES; i++)
	{
		changed.GetString(i, name, sizeof(name));
		Format(names, sizeof(names), "%s%s%s", names, i ? ", " : "", name);
	}
	delete changed;
	if (count == 0)
	{
		return;
	}
	if (count > CHAT_NAMES)
	{
		Format(names, sizeof(names), "%s and %d more", names, count - CHAT_NAMES);
	}
	TitanAPI_SanitizeRemoteText(names, sizeof(names));
	DataPack pack;
	CreateDataTimer(CHAT_AFTER, Timer_Chat, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteString(names);
}

public Action Timer_Chat(Handle timer, DataPack pack)
{
	char names[160];
	pack.Reset();
	pack.ReadString(names, sizeof(names));
	PrintToChatAll(TITAN_PLAIN ... "Weapon bans changed: %s. Type !weaponbans for the list.", names);
	return Plugin_Stop;
}
