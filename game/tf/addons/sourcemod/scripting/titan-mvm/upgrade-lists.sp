// titan-mvm: each player their own upgrade list on Machine Attacks (titantf/titan#1675).
//
// Those maps have a dozen upgrade lists. A sign at the station switches the list, and TF2 has one list for the
// whole server, so one player's sign changed the station for everybody. Now a sign changes it for that player only.
//
// How: TF2's server and each player's game both keep "the" list, and an upgrade is only a place in it. When the map
// starts, the server gets one combined list with every upgrade of all the map's lists (the pool). It never changes,
// so what a player bought keeps its place, also at the checkpoint of a lost wave. Each player's game keeps the list
// that player picked: it gets TF2's own message for a new list (upgrades_file_changed), sent to that player alone.
// When they buy or sell at the station, the place in their list is changed into the place in the pool before TF2
// sees the command. TF2 still does the price, the limit, what fits which weapon and the refunds.
//
// The list of a player: their class's own when they join and after a class change (the map's first list when it has
// none for the class), else the one of the sign they used last. It stays until they use another sign, change class or
// the map changes, and comes back after a reconnect. While their station screen is open a new list waits until they
// close it.
// Auto-upgrade buys from PREMIUM and the class's own list (UpPure_AutoView), !upgrades shows the player's lists
// together (UpPure_MenuView).
//
// titan_mvm_extended_upgrades (upgrade-extended.sp, #1640) uses all this on the other MvM maps, with lists of our own.
//
// titan_mvm_own_lists 0 turns it off from the next map on. When a list, a sign or a TF2 function is missing, or TF2
// reads a list differently than this file does, the map works as TF2 has it: one list for everybody.
//
// Log lines (grep "upgrade lists:"):
//   upgrade lists: own list for each player on <map>: <n> lists, <n> upgrades together, <n> signs, first list <path> (#1675)
//   upgrade lists: off on <map>, one list for everybody: <why> (#1675)
//   upgrade lists: <steamid> <class> has the <name> list now (<n> upgrades): <join|sign|class change|reconnect|screen closed>
//   upgrade lists: <steamid> <class> bought|sold "<upgrade>" slot=<n> from the <name> list, place <n> is <n> of all, cash=<before> after=<after>
//   upgrade lists: <steamid> <class> asked for place <n>, which the <name> list does not have

#include "upgrade-lists-pure.sp"

#define UPLISTS_LOAD "CMannVsMachineUpgradeManager::LoadUpgradesFileFromPath"
#define UPLISTS_SET "CTFGameRulesProxy::InputSetCustomUpgradesFile"
#define UPLISTS_FOLDER "addons/sourcemod/data"
/** TF2 tells players about bought upgrades with one byte for the place. */
#define UPLISTS_POOL_MOST 255
#define UPLISTS_WATCH 5.0

/** A player who left, by account. */
enum struct UpKept
{
	int account;
	int list;
	int class;
}

ConVar g_cvUpLists;
Handle g_hUpLoad;
DynamicDetour g_hUpSet;
Address g_pUpGame;         // TF2's list (autoupgrade-carry-defs.sp has the places in it)
bool g_bUpAble;
bool g_bUpOn;
bool g_bUpExt;             // they are the extended upgrades of another MvM map (upgrade-extended.sp)
bool g_bUpOwn;             // this plugin's own command, with places in the pool already
ArrayList g_hUpPool;       // UpEntry
ArrayList g_hUpAll;        // UpList
ArrayList g_hUpKept;       // UpKept
int g_iUpStart;
int g_iUpGen;
char g_sUpFile[PLATFORM_MAX_PATH];
UpPlayer g_UpPlayer[MAXPLAYERS + 1];

#include "upgrade-lists-read.sp"
#include "upgrade-lists-players.sp"
#include "upgrade-extended.sp"

/** From OnPluginStart. */
void UpLists_Init()
{
	g_cvUpLists = CreateConVar("titan_mvm_own_lists", "1", "Machine Attacks: each player has their own upgrade list, and a sign changes it for that player only (0 one list for everybody, as the maps have it); from the next map on", _, true, 0.0, true, 1.0);
	g_hUpPool = new ArrayList(sizeof(UpEntry));
	g_hUpAll = new ArrayList(sizeof(UpList));
	g_hUpKept = new ArrayList(sizeof(UpKept));
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		StartPrepSDKCall(SDKCall_Raw);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, UPLISTS_LOAD);
		PrepSDKCall_AddParameter(SDKType_String, SDKPass_Pointer);
		g_hUpLoad = EndPrepSDKCall();
		g_hUpSet = DynamicDetour.FromConf(conf, UPLISTS_SET);
		g_pUpGame = conf.GetMemSig(CARRY_LIST);
		delete conf;
	}
	bool set = g_hUpSet != null && g_hUpSet.Enable(Hook_Pre, UpLists_OnMapSets);
	g_bUpAble = g_hUpLoad != null && set && g_pUpGame != Address_Null;
	if (!g_bUpAble)
	{
		LogError("upgrade lists: every player has the same list (load %d, set %d, list %d; gamedata tf2.titan.txt) (#1675)", g_hUpLoad != null, set, g_pUpGame != Address_Null);
	}
	HookEvent("player_spawn", UpLists_OnSpawn);
	UpExt_Init();
	UpLists_Reset();
}

/** From UpgradeFiles_OnMapStart: TF2 has read its own list again. */
void UpLists_Reset()
{
	g_bUpOn = false;
	g_bUpExt = false;
	g_bUpOwn = false;
	g_iUpStart = -1;
	UpPure_Clear(g_hUpPool, g_hUpAll);
	g_hUpKept.Clear();
	for (int client = 1; client <= MaxClients; client++)
	{
		UpLists_Forget(client);
	}
}

void UpLists_Forget(int client)
{
	g_UpPlayer[client].list = -1;
	g_UpPlayer[client].next = -1;
	g_UpPlayer[client].open = false;
	g_UpPlayer[client].class = 0;
}

/** From OnConfigsExecuted, so the server's own setting counts on its first map too. */
void UpLists_OnConfigsExecuted()
{
	char map[PLATFORM_MAX_PATH], why[PLATFORM_MAX_PATH + 96];
	GetCurrentMap(map, sizeof(map));
	if (g_bUpOn || strncmp(map, "mvm_ma_", 7, false) != 0)
	{
		return;
	}
	if (!g_cvUpLists.BoolValue)
	{
		strcopy(why, sizeof(why), "titan_mvm_own_lists is 0");
	}
	else if (!g_bUpAble)
	{
		strcopy(why, sizeof(why), "a TF2 function is missing");
	}
	else if (UpLists_ReadMap(why, sizeof(why)) && UpLists_Prove(why, sizeof(why)))
	{
		g_bUpOn = true;
	}
	if (!g_bUpOn)
	{
		UpPure_Clear(g_hUpPool, g_hUpAll);
		LogMessage("upgrade lists: off on %s, one list for everybody: %s (#1675)", map, why);
		return;
	}
	g_iUpGen++;
	int signs = 0, button = -1;
	while ((button = FindEntityByClassname(button, "func_button")) != -1)
	{
		signs += UpLists_HookSign(button) ? 1 : 0;
	}
	UpList list;
	g_hUpAll.GetArray(g_iUpStart, list, sizeof(list));
	// The game of a player who joins later reads this one.
	GameRules_SetPropString("m_pszCustomUpgradesFile", list.path, true);
	LogMessage("upgrade lists: own list for each player on %s: %d lists, %d upgrades together, %d signs, first list %s (#1675)",
		map, g_hUpAll.Length, g_hUpPool.Length, signs, list.path);
	CreateTimer(UPLISTS_WATCH, UpLists_Watch, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			UpLists_Spawned(client); // the plugin was loaded in the middle of a map
		}
	}
}

/** From OnPluginEnd: nobody changes the places any more, so TF2 gets the map's list back. */
void UpLists_OnPluginEnd()
{
	if (g_bUpOn)
	{
		UpLists_TurnOff("the plugin stops");
	}
}

void UpLists_TurnOff(const char[] why)
{
	if (g_bUpExt)
	{
		UpExt_Stop(why, false);
		return;
	}
	UpList list;
	g_hUpAll.GetArray(g_iUpStart, list, sizeof(list));
	g_bUpOn = false;
	UpLists_LoadFile(list.path);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client))
		{
			UpLists_Send(client, list.path);
		}
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LogMessage("upgrade lists: off on %s, one list for everybody: %s (#1675)", map, why);
}

/* ------------------------------ for the menu and auto-upgrade ------------- */

bool UpLists_On()
{
	return g_bUpOn;
}

/** On, and TF2 still has the combined list. The menu and auto-upgrade name places in it. */
bool UpLists_Ready()
{
	return g_bUpOn && UpLists_Keep();
}

/** Goes up with each new pool. */
int UpLists_Gen()
{
	return g_iUpGen;
}

int UpLists_Count()
{
	return g_hUpPool.Length;
}

/** The upgrade at a place of the pool. `lists` has one bit for each list it is in. */
void UpLists_Entry(int place, char[] attr, int size, float &increment, int &cost, int &group, int &lists)
{
	UpEntry entry;
	g_hUpPool.GetArray(place, entry, sizeof(entry));
	strcopy(attr, size, entry.attr);
	increment = StringToFloat(entry.increment);
	cost = StringToInt(entry.cost);
	group = entry.group;
	lists = entry.lists;
}

/**
 * The lists auto-upgrade buys a class plan from for this player, one bit each. -1 is all: there are no own lists here.
 * The extended upgrades come after the plan, by UpLists_MenuView (autoupgrade-extended.sp, #1640).
 */
int UpLists_AutoView(int client)
{
	if (g_bUpExt)
	{
		return 1 << g_iUpStart; // TF2's own
	}
	return g_bUpOn ? UpPure_AutoView(g_hUpAll, view_as<int>(TF2_GetPlayerClass(client)), g_iUpStart, g_UpPlayer[client].list) : -1;
}

/** The lists !upgrades shows this player, one bit each. -1 is all. */
int UpLists_MenuView(int client)
{
	if (g_bUpExt)
	{
		return UpExt_MenuView(view_as<int>(TF2_GetPlayerClass(client)));
	}
	return g_bUpOn ? UpPure_MenuView(g_hUpAll, view_as<int>(TF2_GetPlayerClass(client)), g_iUpStart, UpLists_ListOf(client)) : -1;
}

/** For the log: the list an upgrade comes from, the class's own when only that one has it. False without own lists. */
bool UpLists_NameIn(int lists, char[] name, int size)
{
	int from = -1;
	for (int i = 0; g_bUpOn && i < g_hUpAll.Length; i++)
	{
		int kind = g_hUpAll.Get(i, UpList::kind);
		if (lists & (1 << i) && (from == -1 || kind == UPKIND_PREMIUM))
		{
			from = kind;
		}
	}
	if (from != -1)
	{
		UpPure_KindName(from, name, size);
	}
	return from != -1;
}

/** Around a buy of this plugin: its places are places in the pool already. */
void UpLists_OwnCommand(bool own)
{
	g_bUpOwn = own;
}
