// Tests of which groups the nomination menu asks for (game/server/plugins/umc/include/umc_groups.inc, #7083) in a real TF2
// server: with one group that has a map to nominate there is no menu of groups, its maps come at once.
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>

#include "harness.sp"
#include "../../../../../server/plugins/umc/include/umc_groups.inc"

public Plugin myinfo =
{
	name = "Titan tests: the groups of the nomination menu",
	author = "Titan",
	description = "SourceMod tests of umc/include/umc_groups.inc",
	version = "1.0.0",
	url = "https://titan.tf"
};

#define PLAYER 0

Handle g_List;      // the map list
Handle g_Groups;    // its groups, as umc-core gives them
Handle g_Nominated; // "group/map" of each nomination

public void OnPluginStart()
{
	Tests_Begin("umc-groups");
	Tests_Run("one group", Test_One);
	Tests_Run("two groups", Test_Two);
	Tests_Run("two groups, one without maps", Test_Empty);
	Tests_Run("two groups, one with each map nominated", Test_Nominated);
	Tests_Run("two groups, one for staff", Test_Staff);
	Tests_Run("no group", Test_None);
	Tests_Run("a group with its nominations under another name", Test_NominateGroup);
	Tests_End();
}

void Begin()
{
	delete g_List;
	delete g_Groups;
	delete g_Nominated;
	g_List = CreateKeyValues("umc_rotation");
	g_Groups = CreateArray(ByteCountToCells(PLATFORM_MAX_PATH));
	g_Nominated = CreateArray(ByteCountToCells(PLATFORM_MAX_PATH));
}

/** A group with the maps <prefix>_1, <prefix>_2 and so on. */
void Group(const char[] group, const char[] prefix, int maps)
{
	char map[PLATFORM_MAX_PATH];
	PushArrayString(g_Groups, group);
	KvJumpToKey(g_List, group, true);
	KvSetString(g_List, "maps_invote", "1"); // a setting of the group, not a map
	for (int i = 1; i <= maps; i++)
	{
		FormatEx(map, sizeof(map), "%s_%d", prefix, i);
		KvJumpToKey(g_List, map, true);
		KvSetString(g_List, "display", map);
		KvGoBack(g_List);
	}
	KvRewind(g_List);
}

/** A setting of a group, or of one of its maps. */
void Set(const char[] group, const char[] map, const char[] key, const char[] value)
{
	KvJumpToKey(g_List, group);
	if (map[0] != '\0')
	{
		KvJumpToKey(g_List, map);
	}
	KvSetString(g_List, key, value);
	KvRewind(g_List);
}

void Nominate(const char[] group, const char[] map)
{
	char row[PLATFORM_MAX_PATH];
	FormatEx(row, sizeof(row), "%s/%s", group, map);
	PushArrayString(g_Nominated, row);
}

bool IsNominated(const char[] map, const char[] group)
{
	char row[PLATFORM_MAX_PATH];
	FormatEx(row, sizeof(row), "%s/%s", group, map);
	return FindStringInArray(g_Nominated, row) != -1;
}

/** `expected`: the groups to choose from, with a comma between them. `only`: the one whose maps come at once, or "". */
void Check(const char[] what, int flags, const char[] expected, const char[] only, const char[] needed = "")
{
	char names[256], group[PLATFORM_MAX_PATH];
	Handle groups = UMC_FreeGroups(g_List, g_Groups, flags, needed, IsNominated);
	int size = GetArraySize(groups);
	for (int i = 0; i < size; i++)
	{
		GetArrayString(groups, i, group, sizeof(group));
		Format(names, sizeof(names), "%s%s%s", names, i == 0 ? "" : ",", group);
	}
	group[0] = '\0';
	bool one = UMC_OnlyGroup(groups, group, sizeof(group));
	CloseHandle(groups);

	AssertStrEq(what, names, expected);
	AssertEq("its maps come at once", one, only[0] != '\0');
	AssertStrEq("the group that opens", group, only);
	KvGetSectionName(g_List, names, sizeof(names));
	AssertStrEq("the list is at its root again", names, "umc_rotation");
}

void Test_One()
{
	Begin();
	Group("Freak Fortress", "vsh_test", 3);
	Check("one group", PLAYER, "Freak Fortress", "Freak Fortress");
	Nominate("Freak Fortress", "vsh_test_1");
	Check("its first map is nominated", PLAYER, "Freak Fortress", "Freak Fortress");

	Group("Payload", "pl_test", 1);
	Check("a group is added later", PLAYER, "Freak Fortress,Payload", "");
}

void Test_Two()
{
	Begin();
	Group("Payload", "pl_test", 2);
	Group("King of the Hill", "koth_test", 1);
	Check("two groups, in the order of the list", PLAYER, "Payload,King of the Hill", "");
}

void Test_Empty()
{
	Begin();
	Group("Christmas", "xmas_test", 0);
	Group("Payload", "pl_test", 2);
	Check("the first one has no maps", PLAYER, "Payload", "Payload");

	Begin();
	Group("Payload", "pl_test", 2);
	Group("Christmas", "xmas_test", 0);
	Check("the last one has no maps", PLAYER, "Payload", "Payload");
}

void Test_Nominated()
{
	Begin();
	Group("Payload", "pl_test", 2);
	Group("King of the Hill", "koth_test", 2);
	Nominate("King of the Hill", "koth_test_1");
	Check("one of two maps is nominated", PLAYER, "Payload,King of the Hill", "");
	Nominate("King of the Hill", "koth_test_2");
	Check("both are nominated", PLAYER, "Payload", "Payload");
	RemoveFromArray(g_Nominated, 0);
	Check("one nomination is gone again", PLAYER, "Payload,King of the Hill", "");
}

void Test_Staff()
{
	Begin();
	Group("Payload", "pl_test", 2);
	Group("Trial", "trial_test", 2);
	Set("Trial", "", NOMINATE_ADMINFLAG_KEY, "b");
	Check("a player", PLAYER, "Payload", "Payload");
	Check("staff", ADMFLAG_GENERIC, "Payload,Trial", "");
	Set("Payload", "pl_test_1", NOMINATE_ADMINFLAG_KEY, "b");
	Check("one map of the other group is for staff too", PLAYER, "Payload", "Payload");
	Check("each map needs a flag", PLAYER, "", "", "b");
	Check("staff has that flag", ADMFLAG_GENERIC, "Payload,Trial", "", "b");
}

void Test_None()
{
	Begin();
	Check("an empty list", PLAYER, "", "");
	Group("Payload", "pl_test", 1);
	Nominate("Payload", "pl_test_1");
	Check("its only map is nominated", PLAYER, "", "");
}

void Test_NominateGroup()
{
	Begin();
	Group("Recently Added", "pl_test", 1);
	Group("King of the Hill", "koth_test", 1);
	Set("Recently Added", "", "nominate_group", "Payload");
	Nominate("Recently Added", "pl_test_1");
	Check("nominated under the group's own name", PLAYER, "Recently Added,King of the Hill", "");
	Nominate("Payload", "pl_test_1");
	Check("nominated under the other name", PLAYER, "King of the Hill", "King of the Hill");
}
