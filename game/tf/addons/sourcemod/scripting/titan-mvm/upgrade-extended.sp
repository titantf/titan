// titan-mvm: the extended upgrade station on every MvM map (titantf/titan#1640), titan_mvm_extended_upgrades.
//
// TF2's own upgrades keep their place, price and limit, and more upgrades of the Machine Attacks lists come after
// them, for all nine classes. scripts/titan_upgrades/extended.txt has them all. It works like the own lists of
// upgrade-lists.sp (#1675): the server has every upgrade, and each player's game reads extended_<class>.txt.
//
// The station's panel has room for 10 upgrades on a tab, so a class file has TF2's own upgrades and a few extra ones.
// !upgrades shows a player everything that works for the class and for what they carry (`classes` and `needs`).
// Auto-upgrade buys TF2's own upgrades first, by the plan of the class, and then these (autoupgrade-extended.sp).
//
// A map or mission with upgrades of its own keeps them: every mvm_ma_ map, a map or mission that sets a list
// (SetCustomUpgradesFile), and a mission with rafmod's CustomUpgradesFile or ExtendedUpgrades. That is checked for
// each mission, so the extended ones go away with such a mission and come back after it.
//
// A map that is not made for MvM starts for some seconds with a mission that is named after the map and has no file.
// The map keeps TF2's list until a mission with a file runs, and the log says so.
//
// The game rules' m_pszCustomUpgradesFile stays as it is. A player whose game has no class file keeps TF2's list,
// and every place in it is the same upgrade here.
//
// Log lines (grep "upgrade lists:"), one for each map and each mission that changes it:
//   upgrade lists: extended upgrades on <map>: <n> of TF2's and <n> more, mission <mission> (#1640)
//   upgrade lists: TF2's own list on <map>: <why> (#1640)
//   upgrade lists: <map> keeps its own list: <why> (#1640)


#define UPEXT_FOLDER "scripts/titan_upgrades"
#define UPEXT_FILE "scripts/titan_upgrades/extended.txt"
#define UPEXT_CLASSES 9
#define UPEXT_NEEDS_LEN 128

ArrayList g_hUpExtNeeds;                   // `needs` of each upgrade, by place
int g_iUpExtStock;                         // how many are TF2's own: the first ones
static ConVar s_cvUpExt;
static ConVar s_cvUpExtRafmod;
static bool s_bUpExtMap;                   // this map gets them, unless the mission has its own
static bool s_bUpExtMission;               // the mission read last has its own
static bool s_bUpExtLoaded;                // the files are in the download list
static char s_sUpExtMission[PLATFORM_MAX_PATH];
static char s_sUpExtMissionWhy[PLATFORM_MAX_PATH + 96];
static char s_sUpExtRan[PLATFORM_MAX_PATH];
static char s_sUpExtWhy[PLATFORM_MAX_PATH + 96];

#include "upgrade-extended-pure.sp"
#include "upgrade-extended-read.sp"

/** From UpLists_Init. */
void UpExt_Init()
{
	s_cvUpExt = CreateConVar("titan_mvm_extended_upgrades", "0", "Every MvM map without an upgrade list of its own: more upgrades at the station, after TF2's own (0 TF2's own only); from the next map on", _, true, 0.0, true, 1.0);
	g_hUpExtNeeds = new ArrayList(ByteCountToCells(UPEXT_NEEDS_LEN));
	HookEventEx("upgrades_file_changed", UpExt_OnChanged, EventHookMode_PostNoCopy);
}

/** From UpgradeFiles_OnMapStart. */
void UpExt_OnMapStart()
{
	s_bUpExtMap = false;
	s_bUpExtLoaded = false;
	s_bUpExtMission = false;
	s_sUpExtMission[0] = '\0';
	s_sUpExtRan[0] = '\0';
	s_sUpExtWhy[0] = '\0';
	char why[PLATFORM_MAX_PATH + 96];
	if (UpExt_MapTakes() && s_cvUpExt.BoolValue && !UpExt_MapOwn(why, sizeof(why)))
	{
		UpExt_Downloads();
	}
}

/** An MvM map, and not one of Machine Attacks: those have their own line in the log. */
static bool UpExt_MapTakes()
{
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	return Mvm_Playing() && strncmp(map, "mvm_ma_", 7, false) != 0;
}

/** Players fetch the class files once from the FastDL, before they join. */
static void UpExt_Downloads()
{
	char path[PLATFORM_MAX_PATH];
	int added = 0;
	for (int class = 1; class <= UPEXT_CLASSES; class++)
	{
		UpExt_ClassFile(class, path, sizeof(path));
		if (FileExists(path, true))
		{
			AddFileToDownloadsTable(path);
			added++;
		}
	}
	s_bUpExtLoaded = true;
	LogMessage("upgrade lists: %d files of %s in the download list (#1640)", added, UPEXT_FOLDER);
}

void UpExt_ClassFile(int class, char[] path, int size)
{
	FormatEx(path, size, "%s/extended_%s.txt", UPEXT_FOLDER, g_AutoClassNames[class]);
}

/** From OnConfigsExecuted, so the server's own setting counts on its first map too. */
void UpExt_OnConfigsExecuted()
{
	char map[PLATFORM_MAX_PATH], why[PLATFORM_MAX_PATH + 96];
	if (s_bUpExtMap || !UpExt_MapTakes())
	{
		return;
	}
	GetCurrentMap(map, sizeof(map));
	if (!s_cvUpExt.BoolValue)
	{
		LogMessage("upgrade lists: TF2's own list on %s: titan_mvm_extended_upgrades is 0 (#1640)", map);
		return;
	}
	if (!g_bUpAble)
	{
		LogMessage("upgrade lists: TF2's own list on %s: a TF2 function is missing (#1640)", map);
		return;
	}
	if (UpExt_MapOwn(why, sizeof(why)))
	{
		LogMessage("upgrade lists: %s keeps its own list: %s (#1640)", map, why);
		return;
	}
	if (!s_bUpExtLoaded)
	{
		UpExt_Downloads(); // the server's first map: its setting was not read yet when the map started
	}
	s_cvUpExtRafmod = FindConVar("sig_mvm_custom_upgrades_file");
	s_bUpExtMap = true;
	UpExt_Settle();
	CreateTimer(UPLISTS_WATCH, UpExt_Timer, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action UpExt_Timer(Handle timer)
{
	UpExt_Settle();
	return s_bUpExtMap ? Plugin_Continue : Plugin_Stop;
}

/** Turns the extended upgrades on or off for the mission that runs now. */
static void UpExt_Settle()
{
	char map[PLATFORM_MAX_PATH], popfile[PLATFORM_MAX_PATH], why[PLATFORM_MAX_PATH + 96];
	Mvm_Popfile(popfile, sizeof(popfile));
	if (!s_bUpExtMap || popfile[0] == '\0')
	{
		return; // no mission yet
	}
	if (g_bUpExt)
	{
		if (UpLists_Keep())
		{
			strcopy(s_sUpExtRan, sizeof(s_sUpExtRan), popfile);
		}
		return;
	}
	GetCurrentMap(map, sizeof(map));
	if (UpExt_Own(why, sizeof(why)))
	{
		if (!StrEqual(why, s_sUpExtWhy))
		{
			strcopy(s_sUpExtWhy, sizeof(s_sUpExtWhy), why);
			LogMessage("upgrade lists: %s keeps its own list: %s (#1640)", map, why);
		}
		return;
	}
	s_sUpExtWhy[0] = '\0';
	UpPure_Clear(g_hUpPool, g_hUpAll);
	if (!UpExt_Read(why, sizeof(why)) || !UpExt_Prove(why, sizeof(why)))
	{
		s_bUpExtMap = false;
		UpPure_Clear(g_hUpPool, g_hUpAll);
		LogMessage("upgrade lists: TF2's own list on %s: %s (#1640)", map, why);
		return;
	}
	g_bUpOn = true;
	g_bUpExt = true;
	g_iUpGen++;
	strcopy(s_sUpExtRan, sizeof(s_sUpExtRan), popfile);
	LogMessage("upgrade lists: extended upgrades on %s: %d of TF2's and %d more, mission %s (#1640)", map, g_iUpExtStock,
		g_hUpPool.Length - g_iUpExtStock, popfile);
	for (int client = 1; client <= MaxClients; client++)
	{
		UpLists_Forget(client);
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			UpLists_Spawned(client);
		}
	}
}

/* ------------------------------ who keeps their own ----------------------- */

/** True when the map itself sets a list. */
static bool UpExt_MapOwn(char[] why, int size)
{
	char start[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	ArrayList paths = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	UpLists_ReadLump(paths, start);
	bool own = false;
	for (int i = 0; i < paths.Length && !own; i++)
	{
		paths.GetString(i, path, sizeof(path));
		own = UpExtPure_OwnPath(path);
	}
	delete paths;
	if (own)
	{
		FormatEx(why, size, "the map sets %s", path);
	}
	return own;
}

/** True when the station has another list now, or the mission has upgrades of its own. */
bool UpExt_Own(char[] why, int size)
{
	char path[PLATFORM_MAX_PATH];
	UpExt_Now(path, sizeof(path));
	if (UpExtPure_OwnPath(path))
	{
		FormatEx(why, size, "the station has %s", path);
		return true;
	}
	if (s_cvUpExtRafmod != null)
	{
		s_cvUpExtRafmod.GetString(path, sizeof(path));
		if (UpExtPure_OwnPath(path))
		{
			FormatEx(why, size, "the mission sets %s", path);
			return true;
		}
	}
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	if (!StrEqual(popfile, s_sUpExtMission))
	{
		strcopy(s_sUpExtMission, sizeof(s_sUpExtMission), popfile);
		s_bUpExtMission = UpExt_MissionOwn(s_sUpExtMissionWhy, sizeof(s_sUpExtMissionWhy));
		if (s_bUpExtMission && s_sUpExtMissionWhy[0] == '\0')
		{
			FormatEx(s_sUpExtMissionWhy, sizeof(s_sUpExtMissionWhy), "mission %s has its own upgrades", popfile);
		}
		else if (s_bUpExtMission)
		{
			strcopy(why, size, s_sUpExtMissionWhy);
			s_sUpExtMission[0] = '\0'; // not read: tried again the next time
			s_bUpExtMission = false;
			return true;
		}
	}
	if (s_bUpExtMission)
	{
		strcopy(why, size, s_sUpExtMissionWhy);
	}
	return s_bUpExtMission;
}

/** The list the game rules name, "" for TF2's own. A server that stops has no game rules left (#2410). */
static void UpExt_Now(char[] path, int size)
{
	path[0] = '\0';
	if (FindEntityByClassname(-1, "tf_gamerules") != -1
		&& FindSendPropInfo("CTFGameRulesProxy", "m_pszCustomUpgradesFile") != -1)
	{
		GameRules_GetPropString("m_pszCustomUpgradesFile", path, size);
	}
}

/** Reads the mission's file and the files it is based on. True with `why` when the mission's own file cannot be read. */
static bool UpExt_MissionOwn(char[] why, int size)
{
	why[0] = '\0';
	char path[PLATFORM_MAX_PATH], line[2048], key[64], value[PLATFORM_MAX_PATH];
	Mvm_PopPath(path, sizeof(path));
	if (path[0] == '\0')
	{
		return false;
	}
	ArrayList files = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	files.PushString(path);
	bool own = false;
	for (int i = 0; i < files.Length && !own; i++)
	{
		files.GetString(i, path, sizeof(path));
		if (!PopLines_Open(path))
		{
			if (i == 0) // TF2 goes on without a base file
			{
				own = true;
				FormatEx(why, size, "the mission file %s cannot be read (tried again until it can, or another mission runs)", path);
			}
			continue;
		}
		while (!own && PopLines_Next(line, sizeof(line)))
		{
			MissionFiles_Uncomment(line);
			TrimString(line);
			own = UpExtPure_OwnLine(line);
			int next = line[0] == '#' ? BreakString(line, key, sizeof(key)) : -1;
			if (next == -1 || !StrEqual(key, "#base", false))
			{
				continue;
			}
			BreakString(line[next], value, sizeof(value));
			FormatEx(path, sizeof(path), "%s%s", POPULATION_PATH, value);
			if (files.FindString(path) == -1)
			{
				files.PushString(path);
			}
		}
		PopLines_Close();
	}
	delete files;
	return own;
}

/* ------------------------------ while it is on ---------------------------- */

/** The map, the mission or rafmod gave the station a list. TF2 has read it by now. */
public void UpExt_OnChanged(Event event, const char[] name, bool dontBroadcast)
{
	if (g_bUpExt && UpLists_Keep())
	{
		UpLists_TellAll(); // that was TF2's own list, and every player's game has read it too
	}
}

/**
 * Off. The combined list stays in TF2 when nothing replaced it: players may own upgrades past the end of TF2's own
 * list, and TF2 does not check that. Every place of TF2's list is the same upgrade in it.
 */
void UpExt_Stop(const char[] why, bool again)
{
	char map[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	g_bUpOn = false;
	g_bUpExt = false;
	g_hUpKept.Clear();
	s_bUpExtMap = again;
	strcopy(s_sUpExtWhy, sizeof(s_sUpExtWhy), why);
	UpExt_Now(path, sizeof(path));
	if (path[0] == '\0')
	{
		strcopy(path, sizeof(path), AUTO_STOCK_LIST);
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		UpLists_Forget(client);
		if (IsClientInGame(client))
		{
			UpLists_Send(client, path);
		}
	}
	LogMessage("upgrade lists: %s %s: %s (#1640)", map, again ? "keeps its own list" : "is back to TF2's own list", why);
}

/** They are on now, for the files that come before the one with g_bUpExt. */
bool UpExt_On()
{
	return g_bUpExt;
}

/** True when the upgrade at this place of the station's list is an extended one, not one of TF2's own. */
bool UpExt_Is(int place)
{
	return g_bUpExt && place >= g_iUpExtStock;
}

/** True when the mission that runs now had the extended upgrades or a buff (buffs.sp): its times are a group of their own. */
bool UpExt_Run()
{
	char popfile[PLATFORM_MAX_PATH];
	Mvm_Popfile(popfile, sizeof(popfile));
	return g_bUpExt || Buffs_InRun() || (popfile[0] != '\0' && StrEqual(popfile, s_sUpExtRan));
}
