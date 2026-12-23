// titan-mvm auto-upgrade data (titantf/titan#817): the station's upgrade list and the class plans.
// Used by autoupgrade.sp.

#define AUTO_ATTR_LEN 64
#define AUTO_STOCK_LIST "scripts/items/mvm_upgrades.txt"
#define AUTO_SLOT_PLAYER -1
#define AUTO_SLOT_CANTEEN 9
#define AUTO_GROUP_ITEM 0
#define AUTO_GROUP_PLAYER 1
#define AUTO_GROUP_CANTEEN 2
#define AUTO_MAX_BUYS 40
#define AUTO_LIST_RETRY 10.0

enum struct AutoEntry
{
	char attr[AUTO_ATTR_LEN];
	int cost;
	int group;
}

enum struct AutoStep
{
	int slot;
	char attr[AUTO_ATTR_LEN];
	bool extra;   // waits for the steps before it on TF2's own list
	bool own;     // the player picked it in !upgradeorder (autoupgrade-order.sp)
}

#include "autoupgrade-lists.sp"
#include "autoupgrade-plans.sp"

ArrayList g_hAutoList;          // the station's list: AutoEntry, in TF2's order (the upgrade index)
ArrayList g_hAutoPlans[10];     // per TFClassType: AutoStep
int g_iAutoListGen;             // goes up whenever g_hAutoList is read again
int g_iAutoListFor;             // whose list it is: a TFClassType, AUTO_LIST_SHARED or AUTO_LIST_UNKNOWN
static StringMap s_hAutoUnknown;   // the unknown lists named in the log on this map
static char s_sAutoListPath[PLATFORM_MAX_PATH];
static char s_sAutoListEvent[PLATFORM_MAX_PATH];
static float s_fAutoListRetry;

/** Forgets the last map's list and reads the plans again. */
void AutoUpgrade_DataOnMapStart()
{
	if (g_hAutoList == null)
	{
		g_hAutoList = new ArrayList(sizeof(AutoEntry));
		for (int i = 0; i < sizeof(g_hAutoPlans); i++)
		{
			g_hAutoPlans[i] = new ArrayList(sizeof(AutoStep));
		}
		HookEventEx("upgrades_file_changed", AutoUpgrade_OnFileChanged);
	}
	s_sAutoListPath[0] = '\0';
	s_sAutoListEvent[0] = '\0';
	s_fAutoListRetry = 0.0;
	g_iAutoListFor = AUTO_LIST_SHARED;
	delete s_hAutoUnknown;
	s_hAutoUnknown = new StringMap();
	g_hAutoList.Clear();
	g_iAutoListGen++;
	AutoUpgrade_LoadPlans();
}

void AutoUpgrade_OnFileChanged(Event event, const char[] name, bool dontBroadcast)
{
	event.GetString("path", s_sAutoListEvent, sizeof(s_sAutoListEvent));
}

/**
 * The list the station uses now, read when it changed. KeyValues reads it through the game's file
 * system, as upgrade-menu.sp does: most Machine Attacks maps carry their lists inside the map file, and
 * reading those line by line gave nothing (#1327). TF2's own list is used only where the map names no
 * other: with another map list the upgrade indexes differ, so a list that cannot be read buys nothing.
 * It is tried again every AUTO_LIST_RETRY seconds.
 */
bool AutoUpgrade_Refresh()
{
	char path[PLATFORM_MAX_PATH];
	if (FindSendPropInfo("CTFGameRulesProxy", "m_pszCustomUpgradesFile") != -1)
	{
		GameRules_GetPropString("m_pszCustomUpgradesFile", path, sizeof(path));
	}
	if (path[0] == '\0')
	{
		strcopy(path, sizeof(path), s_sAutoListEvent);
	}
	if (path[0] == '\0')
	{
		strcopy(path, sizeof(path), AUTO_STOCK_LIST);
	}
	bool again = StrEqual(path, s_sAutoListPath);
	if (again && (g_hAutoList.Length > 0 || GetGameTime() < s_fAutoListRetry))
	{
		return g_hAutoList.Length > 0;
	}
	s_fAutoListRetry = GetGameTime() + AUTO_LIST_RETRY;
	strcopy(s_sAutoListPath, sizeof(s_sAutoListPath), path);
	g_iAutoListFor = AutoLists_Of(path);
	g_hAutoList.Clear();
	KeyValues kv = new KeyValues("upgrades");
	bool parsed = kv.ImportFromFile(path);
	if (parsed)
	{
		AutoUpgrade_ParseBlock(kv, "ItemUpgrades", AUTO_GROUP_ITEM);
		AutoUpgrade_ParseBlock(kv, "PlayerUpgrades", AUTO_GROUP_PLAYER);
	}
	delete kv;
	if (!again || g_hAutoList.Length > 0)
	{
		g_iAutoListGen++;
		AutoUpgrade_LogList(path, parsed);
	}
	return g_hAutoList.Length > 0;
}

/** Says which list is in use, or why it gave nothing. */
static void AutoUpgrade_LogList(const char[] path, bool parsed)
{
	if (g_hAutoList.Length > 0)
	{
		char buyers[16] = "every class";
		if (g_iAutoListFor != AUTO_LIST_SHARED)
		{
			strcopy(buyers, sizeof(buyers), "unknown");
		}
		if (g_iAutoListFor > AUTO_LIST_SHARED)
		{
			strcopy(buyers, sizeof(buyers), g_AutoClassNames[g_iAutoListFor]);
		}
		LogMessage("autoupgrade: read %d upgrades from %s (for: %s)", g_hAutoList.Length, path, buyers);
		if (g_iAutoListFor == AUTO_LIST_UNKNOWN && s_hAutoUnknown.SetValue(path, true, false))
		{
			LogMessage("autoupgrade: %s is an unknown list: only the class plans are bought from it (autoupgrade-lists.sp has the known ones)", path);
		}
		return;
	}
	char why[96];
	if (parsed)
	{
		strcopy(why, sizeof(why), "it has no ItemUpgrades or PlayerUpgrades entries");
	}
	else if (FileExists(path, true))
	{
		FormatEx(why, sizeof(why), "the file is there (%d bytes) but is not readable KeyValues", FileSize(path, true));
	}
	else
	{
		strcopy(why, sizeof(why), "no such file on the server, in its VPKs or in the map");
	}
	LogMessage("autoupgrade: read 0 upgrades from %s: %s (nothing is bought until it can be read; tried again every 10 s)", path, why);
}

/** For the log: "MA" for the Machine Attacks lists (mvm_pu*.txt, scripts/ma_pu), "stock" for TF2's, else "custom". */
void AutoUpgrade_ListKind(char[] out, int size)
{
	if (StrContains(s_sAutoListPath, "mvm_pu", false) != -1 || StrContains(s_sAutoListPath, "ma_pu", false) != -1)
	{
		strcopy(out, size, "MA");
	}
	else if (s_sAutoListPath[0] == '\0' || StrEqual(s_sAutoListPath, AUTO_STOCK_LIST, false))
	{
		strcopy(out, size, "stock");
	}
	else
	{
		strcopy(out, size, "custom");
	}
}

/** True when the station's list has the upgrade of a plan step. */
bool AutoUpgrade_ListHas(AutoStep step)
{
	int group = AutoUpgrade_GroupOf(step.slot);
	AutoEntry entry;
	for (int i = 0; i < g_hAutoList.Length; i++)
	{
		g_hAutoList.GetArray(i, entry);
		if (entry.group == group && StrEqual(entry.attr, step.attr, false))
		{
			return true;
		}
	}
	return false;
}

/** The part of the station's list a slot's upgrades are in ("ui_group"). */
int AutoUpgrade_GroupOf(int slot)
{
	switch (slot)
	{
		case AUTO_SLOT_PLAYER:
		{
			return AUTO_GROUP_PLAYER;
		}
		case AUTO_SLOT_CANTEEN:
		{
			return AUTO_GROUP_CANTEEN;
		}
	}
	return AUTO_GROUP_ITEM;
}

/** As TF2 reads a block (and upgrade-menu.sp): an entry without all five keys ends the block. */
static void AutoUpgrade_ParseBlock(KeyValues kv, const char[] block, int group)
{
	if (!kv.JumpToKey(block))
	{
		return;
	}
	if (kv.GotoFirstSubKey())
	{
		static const char required[][] = { "attribute", "icon", "increment", "cap", "cost" };
		do
		{
			for (int i = 0; i < sizeof(required); i++)
			{
				if (kv.GetDataType(required[i]) == KvData_None)
				{
					kv.GoBack();
					kv.GoBack();
					return;
				}
			}
			AutoEntry entry;
			kv.GetString("attribute", entry.attr, sizeof(entry.attr));
			TrimString(entry.attr);
			entry.cost = kv.GetNum("cost");
			entry.group = kv.GetNum("ui_group", group);
			g_hAutoList.PushArray(entry);
		}
		while (kv.GotoNextKey());
		kv.GoBack();
	}
	kv.GoBack();
}

/**
 * The plans are only in the plugin (autoupgrade-plans.sp). A server's configs/titan-mvm-autoupgrade.txt is
 * not read any more: plugin releases do not update config files, so an old one kept winning over a newer
 * plan (#1327).
 */
static void AutoUpgrade_LoadPlans()
{
	int steps = 0;
	for (int i = 0; i < sizeof(g_hAutoPlans); i++)
	{
		g_hAutoPlans[i].Clear();
	}
	for (int i = 0; i < sizeof(s_AutoDefaultPlans); i++)
	{
		steps += AutoUpgrade_AddStep(s_AutoDefaultPlans[i]) ? 1 : 0;
	}
	LogMessage("autoupgrade: has %d plan steps from the built-in plans", steps);
}

/** "<class> [extra] <slot> <attribute>". */
static bool AutoUpgrade_AddStep(const char[] text)
{
	char line[160], word[16];
	strcopy(line, sizeof(line), text);
	AutoStep step;
	int pos = BreakString(line, word, sizeof(word));
	int class = AutoUpgrade_ClassOf(word);
	int next = pos == -1 ? -1 : BreakString(line[pos], word, sizeof(word));
	if (next != -1 && StrEqual(word, "extra", false))
	{
		step.extra = true;
		pos += next;
		next = BreakString(line[pos], word, sizeof(word));
	}
	if (class == 0 || next == -1 || !AutoUpgrade_SlotOf(word, step.slot))
	{
		LogError("autoupgrade: plan line skipped (want \"<class> [extra] <slot> <attribute>\"): %s", line);
		return false;
	}
	strcopy(step.attr, sizeof(step.attr), line[pos + next]);
	TrimString(step.attr);
	StripQuotes(step.attr);
	g_hAutoPlans[class].PushArray(step);
	return true;
}

static int AutoUpgrade_ClassOf(const char[] name)
{
	for (int i = 1; i < sizeof(g_AutoClassNames); i++)
	{
		if (StrEqual(name, g_AutoClassNames[i], false))
		{
			return i;
		}
	}
	return 0;
}

static const char s_AutoSlotNames[][] = { "primary", "secondary", "melee", "slot3", "sapper", "pda", "watch", "slot7", "slot8", "canteen" };

/** The item slot of TF2's upgrade command (upgrade-menu.sp); player upgrades are -1. */
static bool AutoUpgrade_SlotOf(const char[] name, int &slot)
{
	if (StrEqual(name, "player", false))
	{
		slot = AUTO_SLOT_PLAYER;
		return true;
	}
	for (int i = 0; i < sizeof(s_AutoSlotNames); i++)
	{
		if (StrEqual(name, s_AutoSlotNames[i], false))
		{
			slot = i;
			return true;
		}
	}
	return false;
}

/** The slot's name in the plans and the log. */
void AutoUpgrade_SlotName(int slot, char[] out, int size)
{
	if (slot == AUTO_SLOT_PLAYER)
	{
		strcopy(out, size, "player");
	}
	else if (slot >= 0 && slot < sizeof(s_AutoSlotNames))
	{
		strcopy(out, size, s_AutoSlotNames[slot]);
	}
	else
	{
		strcopy(out, size, "-");
	}
}
