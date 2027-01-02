// Tests of nominating by a part of a map's name (game/server/plugins/umc/include/umc_search.inc, #7047) in a real TF2 server.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/umc/include/umc_search.inc"

public Plugin myinfo =
{
	name = "Titan tests: a part of a map's name in the nominations",
	author = "Titan",
	description = "SourceMod tests of umc/include/umc_search.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define TF2WARE "workshop_3413262999"

Handle g_hList;
ArrayList g_hMaps;
ArrayList g_hNames;

public void OnPluginStart()
{
	g_hMaps = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	g_hNames = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	g_hList = CreateKeyValues("umc_mapcycle");
	Add("Empty", "", "");
	Add("WarioWare", TF2WARE, "tf2ware_ultimate_fix");
	Add("WarioWare", "warioware_redux_v6rc", "");
	Add("Gun Game", "workshop_3238279456", "gg_hydro_v18 (Gun Game VScript)");
	Add("Casual", "pl_upward", "");
	Add("Casual", "pl_upward_night", "");
	Add("x1000", "pl_upward_night", "");

	Tests_Begin("umc-search");
	Tests_Run("a part of one name", Test_One);
	Tests_Run("a full name", Test_Whole);
	Tests_Run("a part of more names", Test_More);
	Tests_Run("no map", Test_None);
	Tests_Run("the line of names", Test_Line);
	Tests_End();
}

void Add(const char[] group, const char[] map, const char[] display)
{
	KvRewind(g_hList);
	KvJumpToKey(g_hList, group, true);
	KvSetString(g_hList, "maps_invote", "1");
	if (map[0] != '\0')
	{
		KvJumpToKey(g_hList, map, true);
		KvSetString(g_hList, "weight", "1");
		if (display[0] != '\0')
		{
			KvSetString(g_hList, "display", display);
		}
	}
	KvRewind(g_hList);
}

void Finds(const char[] typed, int count, const char[] first, bool full)
{
	bool whole;
	char map[PLATFORM_MAX_PATH];
	AssertEq(typed, UMC_SearchMaps(g_hList, typed, g_hMaps, g_hNames, whole), count);
	AssertTrue(typed, whole == full);
	if (g_hMaps.Length > 0)
	{
		g_hMaps.GetString(0, map, sizeof(map));
	}
	AssertStrEq(typed, map, first);
}

void Test_One()
{
	Finds("tf2ware", 1, TF2WARE, false);
	Finds("TF2Ware_Ultimate", 1, TF2WARE, false);
	Finds("3413262999", 1, TF2WARE, false);
	Finds("warioware", 1, "warioware_redux_v6rc", false);
	Finds("hydro", 1, "workshop_3238279456", false);
	Finds("night", 1, "pl_upward_night", false); // in two groups, one map
}

void Test_Whole()
{
	Finds("pl_upward", 1, "pl_upward", true); // also the start of another name
	Finds("PL_UPWARD_NIGHT", 1, "pl_upward_night", true);
	Finds("tf2ware_ultimate_fix", 1, TF2WARE, true);
	Finds("gg_hydro_v18", 1, "workshop_3238279456", true);
	Finds(TF2WARE, 1, TF2WARE, true);
}

void Test_More()
{
	char name[PLATFORM_MAX_PATH];
	Finds("upward_", 1, "pl_upward_night", false);
	Finds("pl_", 2, "pl_upward", false);
	Finds("ware", 2, TF2WARE, false);
	g_hNames.GetString(0, name, sizeof(name));
	AssertStrEq("players read the real name", name, "tf2ware_ultimate_fix");
}

void Test_None()
{
	Finds("cp_no_such_map", 0, "", false);
	Finds("", 0, "", false);
	Finds("maps_invote", 0, "", false); // a setting, not a map
	Finds("Casual", 0, "", false);
}

void Test_Line()
{
	char line[256];
	g_hNames.Clear();
	UMC_SearchLine(g_hNames, line, sizeof(line));
	AssertStrEq("no names", line, "");
	g_hNames.PushString("cp_one");
	g_hNames.PushString("cp_two");
	UMC_SearchLine(g_hNames, line, sizeof(line));
	AssertStrEq("two names", line, "cp_one, cp_two");
	for (int i = 0; i < 98; i++)
	{
		g_hNames.PushString("cp_a_map_with_a_long_name");
	}
	UMC_SearchLine(g_hNames, line, sizeof(line));
	AssertTrue("a long list fits in a chat line", strlen(line) < 150);
	AssertTrue("and says how many are left out", StrContains(line, " more") == strlen(line) - 5);
}
