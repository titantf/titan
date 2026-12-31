// titan-mvm: a class change or a weapon swap gives back what the old upgrades cost (titantf/titan#1595).
// Used by autoupgrade.sp. The rules: autoupgrade-lost-pure.sp.
//
//   class change   for every player, auto-upgrade on or off, in the frame after they spawn as the new class
//   weapon swap    only with auto-upgrade on, LOST_WAIT seconds after the player got their weapons, so that
//                  titan-robotweapons has given theirs too. The cash goes to the new weapon at once.
//                  A robot, giant, Legend or Titan loadout weapon is no swap: the upgrades of the slot
//                  follow onto it (autoupgrade-carry.sp, #1647)
//
// It reads TF2's own list of what the player bought, takes the useless entries out and gives back the
// price in each, so nobody gets more than they paid. The cash goes in as TF2's own currency change, which
// lowers what TF2 counts as spent. After a lost wave TF2 puts the list and the count back together, and
// the next check gives the same cash back again. A full refund (autoupgrade-refund.sp) empties the list,
// so nothing is given twice.
//
// Log lines (grep "autoupgrade:"):
//   autoupgrade: gives back lost upgrades after a class change or weapon swap (#1595)
//   autoupgrade: <steamid> <class> got <n> back for <n> upgrades of <class>|item <old>, has items <new ...>, cash=<before> after=<after>
// Without the gamedata (tf2.titan.txt), or when the list does not look as expected, it logs an error and
// gives nothing back.

#include "autoupgrade-lost-pure.sp"

#define LOST_HISTORY "CPopulationManager::GetPlayerUpgradeHistory"
#define LOST_LOADOUT "CTFPlayer::GetLoadoutItem"
#define LOST_WAIT 1.0
/** Loadout slots, action slot and the second misc slot included. */
#define LOST_SLOTS 11
/** Where a CUtlVector has its size, and where a CEconItemView has its item number (32-bit). */
#define LOST_AT_SIZE 12
#define LOST_AT_ITEM 4
#define LOST_MOST 8192

#include "autoupgrade-carry.sp"   // after the values above, it uses them

static Handle s_hLostHistory;
static Handle s_hLostLoadout;
static bool s_bLostOn;
static float s_fLostAt[MAXPLAYERS + 1];   // when to look for swapped weapons, 0.0 not

/** From AutoUpgrade_OnMapStart, once. */
void AutoLost_Init()
{
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		StartPrepSDKCall(SDKCall_Entity);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, LOST_HISTORY);
		PrepSDKCall_AddParameter(SDKType_CBasePlayer, SDKPass_Pointer);
		PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
		s_hLostHistory = EndPrepSDKCall();

		StartPrepSDKCall(SDKCall_Player);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, LOST_LOADOUT);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_Bool, SDKPass_Plain);
		PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
		s_hLostLoadout = EndPrepSDKCall();
		delete conf;
	}
	s_bLostOn = s_hLostHistory != null && s_hLostLoadout != null;
	if (!s_bLostOn)
	{
		LogError("autoupgrade: gives nothing back after a class change or weapon swap (list %d, loadout %d; gamedata tf2.titan.txt) (#1595)",
			s_hLostHistory != null, s_hLostLoadout != null);
		return;
	}
	HookEvent("post_inventory_application", AutoLost_OnInventory);
	LogMessage("autoupgrade: gives back lost upgrades after a class change or weapon swap (#1595)");
	AutoCarry_Init();
}

/** The game time starts again with the map. */
void AutoLost_Forget(int client)
{
	s_fLostAt[client] = 0.0;
}

/** The player got their weapons: a spawn, a resupply, a loadout change in the spawn room. */
public void AutoLost_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (client > 0 && !IsFakeClient(client))
	{
		s_fLostAt[client] = GetGameTime() + LOST_WAIT;
	}
}

/** From AutoUpgrade_OnSpawn: the frame after, when the class and the cash are set. */
public void AutoLost_SpawnFrame(any user)
{
	int client = GetClientOfUserId(user);
	if (client > 0 && Mvm_Playing())
	{
		AutoLost_Sweep(client, false);
	}
}

/** Every second for a player with auto-upgrade on. True when cash of a swapped weapon came back. */
bool AutoLost_Swapped(int client)
{
	if (s_fLostAt[client] == 0.0 || GetGameTime() < s_fLostAt[client])
	{
		return false;
	}
	s_fLostAt[client] = 0.0;
	return AutoLost_Sweep(client, true);
}

static bool AutoLost_Sweep(int client, bool weapons)
{
	if (!IsClientInGame(client) || !IsPlayerAlive(client) || GetClientTeam(client) != Mvm_HumanTeam())
	{
		return false;
	}
	int populator;
	Address list = AutoLost_List(client, populator);
	ArrayList bought = AutoLost_Read(list);
	if (bought == null)
	{
		return false;
	}
	ArrayList has = AutoLost_Has(client);
	int class = view_as<int>(TF2_GetPlayerClass(client));
	LostSum sum;
	AutoLost_Take(bought, class, GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass"), has, weapons, sum);
	if (sum.count > 0)
	{
		AutoLost_Write(list, bought);
		AutoLost_Pay(client, class, has, weapons, sum);
		UpgradeNet_List(client, populator);
		AutoUpgrade_ForgetAll(client);
	}
	delete bought;
	delete has;
	return sum.count > 0;
}

/** The cash, a chat line and the log line. */
static void AutoLost_Pay(int client, int class, ArrayList has, bool weapons, LostSum sum)
{
	int before = AutoUpgrade_Cash(client);
	char text[96], items[160], amount[16];
	AutoLost_Cash(client, sum.cash);
	Titan_FormatNumber(sum.cash, amount, sizeof(amount));
	if (weapons)
	{
		Titan_PrintToChat(client, AUTO_TEXT_BACK_WEAPON, amount);
		FormatEx(text, sizeof(text), "item %d", sum.item);
	}
	else
	{
		strcopy(text, sizeof(text), g_AutoClassNames[sum.class]);
		text[0] = CharToUpper(text[0]);
		Titan_PrintToChat(client, AUTO_TEXT_BACK_CLASS, amount, text);
	}
	for (int i = 0; i < has.Length; i++)
	{
		Format(items, sizeof(items), "%s%s%d", items, i == 0 ? "" : " ", has.Get(i));
	}
	char steamid[32];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s %s got %d back for %d upgrades of %s, has items %s, cash=%d after=%d", steamid,
		g_AutoClassNames[class], sum.cash, sum.count, text, items, before, AutoUpgrade_Cash(client));
}

/** Gives the price of upgrades back: TF2 counts it as not spent. */
void AutoLost_Cash(int client, int cash)
{
	int before = AutoUpgrade_Cash(client);
	int after = Cash_Sum(before, cash);
	char text[48];
	FormatEx(text, sizeof(text), "self.RemoveCurrency(%d)", -cash);
	SetVariantString(text);
	AcceptEntityInput(client, "RunScriptCode", client, client); // runs now, in this frame
	if (AutoUpgrade_Cash(client) != after)
	{
		SetEntProp(client, Prop_Send, "m_nCurrency", after); // past TF2's own limit
	}
	ScaleSpend_OnRefund(client, before, after);
}

/** Where TF2 has the list of what the player bought, Address_Null for nowhere. `populator` is the entity that sends it. */
Address AutoLost_List(int client, int &populator)
{
	populator = s_bLostOn ? FindEntityByClassname(-1, "info_populator") : -1;
	return populator == -1 ? Address_Null : SDKCall(s_hLostHistory, populator, client);
}

/**
 * How many levels of an upgrade the player bought as this class, on any of their items; -1 when TF2's list
 * cannot be read. `upgrade` is its place in the station's list.
 */
int AutoLost_Levels(int client, int class, int upgrade)
{
	int populator, levels = 0;
	Address list = AutoLost_List(client, populator);
	if (list == Address_Null)
	{
		return -1;
	}
	ArrayList bought = AutoLost_Read(list);
	LostEntry entry;
	for (int i = 0; bought != null && i < bought.Length; i++)
	{
		bought.GetArray(i, entry, sizeof(entry));
		levels += entry.class == class && entry.upgrade == upgrade ? 1 : 0;
	}
	delete bought;
	return levels;
}

/** TF2's list, null when there is none. */
ArrayList AutoLost_Read(Address list)
{
	if (list == Address_Null)
	{
		return null;
	}
	Address first = LoadFromAddress(list, NumberType_Int32);
	int count = LoadFromAddress(list + view_as<Address>(LOST_AT_SIZE), NumberType_Int32);
	if (count == 0)
	{
		return null;
	}
	ArrayList bought = new ArrayList(sizeof(LostEntry));
	bool sane = count > 0 && count <= LOST_MOST && first != Address_Null;
	int raw[LOST_INTS];
	LostEntry entry;
	for (int i = 0; sane && i < count; i++)
	{
		for (int k = 0; k < LOST_INTS; k++)
		{
			raw[k] = LoadFromAddress(first + view_as<Address>((i * LOST_INTS + k) * 4), NumberType_Int32);
		}
		entry.class = raw[0];
		entry.item = raw[1] & 0xFFFF; // 16 bits, the rest is not used by TF2
		entry.mark = (raw[1] >> 16) & 0xFFFF;
		entry.upgrade = raw[2];
		entry.cost = raw[3];
		bought.PushArray(entry, sizeof(entry));
	}
	if (!sane || !AutoLost_Sane(bought))
	{
		s_bLostOn = false;
		LogError("autoupgrade: TF2's list of bought upgrades does not look as expected (%d entries): nothing is given back until the plugin loads again (#1595)", count);
		delete bought;
	}
	return bought;
}

/** The entries that stay, from the start of TF2's list. */
void AutoLost_Write(Address list, ArrayList bought)
{
	Address first = LoadFromAddress(list, NumberType_Int32);
	int raw[LOST_INTS];
	LostEntry entry;
	for (int i = 0; i < bought.Length; i++)
	{
		bought.GetArray(i, entry, sizeof(entry));
		raw[0] = entry.class;
		raw[1] = entry.item | (entry.mark << 16);
		raw[2] = entry.upgrade;
		raw[3] = entry.cost;
		for (int k = 0; k < LOST_INTS; k++)
		{
			StoreToAddress(first + view_as<Address>((i * LOST_INTS + k) * 4), raw[k], NumberType_Int32, false);
		}
	}
	StoreToAddress(list + view_as<Address>(LOST_AT_SIZE), bought.Length, NumberType_Int32, false);
}

/** The numbers of the items in the player's loadout, and of what they carry and wear now. */
static ArrayList AutoLost_Has(int client)
{
	ArrayList has = new ArrayList();
	int entity = -1;
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		entity = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (entity != -1)
		{
			AutoLost_Add(has, GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"));
		}
	}
	entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client)
		{
			AutoLost_Add(has, GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex"));
		}
	}
	for (int slot = 0; slot < LOST_SLOTS; slot++)
	{
		int item = AutoLost_OwnItem(client, slot);
		if (item != -1)
		{
			AutoLost_Add(has, item);
		}
	}
	return has;
}

/** The number of the item in this slot of the player's own loadout, -1 for none. */
int AutoLost_OwnItem(int client, int slot)
{
	Address item = SDKCall(s_hLostLoadout, client, TF2_GetPlayerClass(client), slot, false);
	return item == Address_Null ? -1 : LoadFromAddress(item + view_as<Address>(LOST_AT_ITEM), NumberType_Int16) & 0xFFFF;
}

static void AutoLost_Add(ArrayList has, int item)
{
	item &= 0xFFFF;
	if (item != LOST_BODY && has.FindValue(item) == -1)
	{
		has.Push(item);
	}
}

/** The levels the player has of an upgrade. When TF2's list cannot be read, one buy counts as all of them. */
int AutoUpgrade_Levels(int client, int class, AutoStep step, int index, int levels)
{
	int had = AutoLost_Levels(client, class, index);
	if (had == -1 && AutoUpgrade_Known(client, step.slot, index) & AUTO_KNOWN_BOUGHT)
	{
		return step.most;
	}
	return had > levels ? had : levels;
}
