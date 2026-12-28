// titan-mvm: what a player spent on a weapon slot works on every weapon they have in it (titantf/titan#1647):
// their own, a robot's or a giant's, a Legend's, one from their Titan loadout. With auto-upgrade on or off,
// bought at the station, in !upgrades or by auto-upgrade. The rules: autoupgrade-carry-pure.sp.
//
//   native bool TitanMvm_CarryUpgrades(int client, int weapon);   // include/titan/mvm-upgrades.inc
//     titan-robotweapons and titan-legends call it for each custom weapon they put in a player's hands, also
//     again after a spawn or a resupply, once the weapon has its own stats
//   forward void TitanMvm_OnUpgradesRefunded(int client);
//     every upgrade was refunded: they give their weapon again, a new one without the upgrades
//
// TF2's own list of bought upgrades is the only record. TF2 sets an upgrade again on the item number it was
// bought for, so the entries of the slot get the number of the new weapon, and TF2's own code puts each on it,
// on top of the weapon's own stats and with TF2's own limits. What came from another weapon and does not fit, or
// is over the limit, leaves the list and its price is cash. After a lost wave TF2 puts the list and the spending back together, and the next
// weapon change does the same again, so no money is lost or paid twice. AUTOCARRY_SETTLE seconds after a player got
// their weapons, the upgrades of a custom weapon they do not have any more go back to their own.
//
// The list names an upgrade by its place in the station's list, and Machine Attacks maps change that list
// between classes. So right after a buy the entry is marked with what the upgrade was (the two bytes of the
// entry TF2 does not use), and that is what goes on the weapon, whatever list the station has then.
//
// Log lines (grep "autoupgrade:"):
//   autoupgrade: a slot's upgrades follow onto custom weapons (#1647)
//   autoupgrade: <steamid> <class> has item <n> in slot <s> with <n> upgrades worth <n>, <n> moved from item <n>, <n> did not fit and gave <n> back, cash=<before> after=<after>
// Without the gamedata (tf2.titan.txt) it logs an error and moves nothing. Without tf_econ_data it waits for it:
// the servers with game modes load that plugin after this one (#3615).

#include "autoupgrade-carry-pure.sp"
#include "autoupgrade-carry-defs.sp"

#define CARRY_FITS "CTFGameRules::CanUpgradeWithAttrib"
#define CARRY_APPLY "CUpgrades::ApplyUpgradeToItem"
#define CARRY_BEGIN "CTFPlayer::BeginPurchasableUpgrades"
#define CARRY_END "CTFPlayer::EndPurchasableUpgrades"
/** After titan-robotweapons (0.15) and titan-legends (0.2) gave theirs, before the check for swapped weapons (1.0). */
#define AUTOCARRY_SETTLE 0.3

/** One entry of TF2's list of bought upgrades, and its unused bytes. */
#define CARRY_ENTRY 16
#define CARRY_AT_MARK 6
#define CARRY_AT_UPGRADE 8
/** What TF2 answers when an upgrade does not go on the item. */
#define CARRY_REFUSED 0xFFFF

// tf_econ_data (vendored; no include in the repo), optional.
native int TF2Econ_GetItemLoadoutSlot(int defindex, TFClassType playerClass);
native int TF2Econ_TranslateAttributeNameToDefinitionIndex(const char[] name);

static Handle s_hCarryFits;
static Handle s_hCarryApply;
static Handle s_hCarryBegin;
static Handle s_hCarryEnd;
static bool s_bCarryFound;         // the gamedata works
static bool s_bCarryOn;            // and tf_econ_data runs
static GlobalForward s_hCarryRefunded;
static ArrayList s_hCarryUsed;     // CarryUsed
static int s_iCarryBefore = -1;    // entries, or cash, before the command that runs now
static int s_iCarryCash;               // cash before the purchase or sale that runs now
static int s_iCarryHad;            // entries before the station's refund that runs now

/** From AutoRefund_CreateNative (AskPluginLoad2). */
void AutoCarry_CreateNative()
{
	CreateNative("TitanMvm_CarryUpgrades", Native_CarryUpgrades);
	s_hCarryRefunded = new GlobalForward("TitanMvm_OnUpgradesRefunded", ET_Ignore, Param_Cell);
	MarkNativeAsOptional("TF2Econ_GetItemLoadoutSlot");
	MarkNativeAsOptional("TF2Econ_TranslateAttributeNameToDefinitionIndex");
}

/** From AutoLost_Init, once and only when TF2's list can be read. */
void AutoCarry_Init()
{
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		StartPrepSDKCall(SDKCall_GameRules);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, CARRY_FITS);
		PrepSDKCall_AddParameter(SDKType_CBasePlayer, SDKPass_Pointer);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
		s_hCarryFits = EndPrepSDKCall();

		// CUpgrades itself is not used: TF2 calls it without a station too.
		StartPrepSDKCall(SDKCall_Entity);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, CARRY_APPLY);
		PrepSDKCall_AddParameter(SDKType_CBasePlayer, SDKPass_Pointer);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
		PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
		s_hCarryApply = EndPrepSDKCall();

		StartPrepSDKCall(SDKCall_Player);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, CARRY_BEGIN);
		s_hCarryBegin = EndPrepSDKCall();

		StartPrepSDKCall(SDKCall_Player);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, CARRY_END);
		s_hCarryEnd = EndPrepSDKCall();

		CarryDefs_Init(conf);
		delete conf;
	}
	s_hCarryUsed = new ArrayList(sizeof(CarryUsed));
	s_bCarryFound = s_hCarryFits != null && s_hCarryApply != null && s_hCarryBegin != null && s_hCarryEnd != null
		&& CarryDefs_Ready();
	if (!s_bCarryFound)
	{
		LogError("autoupgrade: a slot's upgrades do not follow onto custom weapons (fits %d, apply %d, begin %d, end %d, list %d; gamedata tf2.titan.txt) (#1647)",
			s_hCarryFits != null, s_hCarryApply != null, s_hCarryBegin != null, s_hCarryEnd != null, CarryDefs_Ready());
		return;
	}
	AutoCarry_OnEcon();
	if (!s_bCarryOn)
	{
		LogMessage("autoupgrade: a slot's upgrades follow onto custom weapons once tf_econ_data runs (#3615)");
	}
}

/** From AutoCarry_Init, and from OnLibraryAdded when tf_econ_data loads later. */
void AutoCarry_OnEcon()
{
	if (s_bCarryOn || !s_bCarryFound
		|| GetFeatureStatus(FeatureType_Native, "TF2Econ_GetItemLoadoutSlot") != FeatureStatus_Available
		|| GetFeatureStatus(FeatureType_Native, "TF2Econ_TranslateAttributeNameToDefinitionIndex") != FeatureStatus_Available)
	{
		return;
	}
	s_bCarryOn = true;
	HookEvent("post_inventory_application", AutoCarry_OnInventory);
	LogMessage("autoupgrade: a slot's upgrades follow onto custom weapons (#1647)");
}

/** The bought upgrades end with the map. */
void AutoCarry_OnMapStart()
{
	if (s_bCarryOn)
	{
		CarryDefs_Clear();
		s_hCarryUsed.Clear();
	}
}

/** Every upgrade of the player was refunded. */
void AutoCarry_Refunded(int client)
{
	Call_StartForward(s_hCarryRefunded);
	Call_PushCell(client);
	Call_Finish();
}

/* ------------------------------ the buy command --------------------------- */

/** How many upgrades TF2 has noted for the player, -1 when the list cannot be read. */
static int AutoCarry_Count(int client)
{
	int populator;
	Address list = s_bCarryOn ? AutoLost_List(client, populator) : Address_Null;
	return list == Address_Null ? -1 : LoadFromAddress(list + view_as<Address>(LOST_AT_SIZE), NumberType_Int32);
}

/** From OnClientCommandKeyValues, before TF2 runs the command. */
void AutoCarry_BeforeCommand(int client, const char[] command)
{
	AutoKnown_BeforeCommand(client);
	s_iCarryBefore = -1;
	s_iCarryCash = -1;
	if (StrEqual(command, "MVM_Upgrade", false) && AutoCarry_CanPlay(client))
	{
		s_iCarryBefore = AutoCarry_Count(client);
		s_iCarryCash = AutoUpgrade_Cash(client);
	}
	else if (StrEqual(command, "MVM_Respec", false) && AutoCarry_CanRefund(client))
	{
		s_iCarryBefore = AutoUpgrade_Cash(client);
		s_iCarryHad = AutoCarry_Count(client);
	}
}

/** After it: marks what was bought. After the station's refund: Fast mode's cash is back, and tells about it when it gave money back. */
void AutoCarry_AfterCommand(int client, const char[] command)
{
	AutoKnown_AfterCommand(client);
	int before = s_iCarryBefore;
	s_iCarryBefore = -1;
	if (s_iCarryCash != -1)
	{
		ScaleSpend_OnRefund(client, s_iCarryCash, AutoUpgrade_Cash(client)); // sold more than bought
	}
	if (before < 0 || !AutoCarry_CanRefund(client))
	{
		return;
	}
	if (StrEqual(command, "MVM_Respec", false))
	{
		int given = AutoUpgrade_Cash(client);
		int after = AutoCarry_RespecCash(before, given, Cash_Sum(given, Fast_BonusIn(client)),
			s_iCarryHad > 0 && AutoCarry_Count(client) == 0);
		if (after != given)
		{
			SetEntProp(client, Prop_Send, "m_nCurrency", after);
			LogMessage("autoupgrade: station refund of %L, Fast mode's cash is back: cash=%d given=%d after=%d (#2602)",
				client, before, given, after);
		}
		if (after > before)
		{
			AutoUpgrade_ForgetAll(client); // every level is open again: the plan saves for them (#3605)
			ScaleSpend_OnRefund(client, before, after, true);
			AutoCarry_Refunded(client);
		}
		return;
	}
	int populator;
	Address list = StrEqual(command, "MVM_Upgrade", false) ? AutoLost_List(client, populator) : Address_Null;
	if (list == Address_Null)
	{
		return;
	}
	Address first = LoadFromAddress(list, NumberType_Int32);
	int count = LoadFromAddress(list + view_as<Address>(LOST_AT_SIZE), NumberType_Int32);
	CarryDef def;
	for (int i = count <= LOST_MOST ? count - 1 : -1; i >= 0; i--)
	{
		Address entry = first + view_as<Address>(i * CARRY_ENTRY);
		int index = LoadFromAddress(entry + view_as<Address>(CARRY_AT_UPGRADE), NumberType_Int32);
		if (i < before && CarryDefs_Of(LoadFromAddress(entry + view_as<Address>(CARRY_AT_MARK), NumberType_Int16), index, def))
		{
			break; // new entries are at the end
		}
		int id = CarryDefs_Note(index);
		StoreToAddress(entry + view_as<Address>(CARRY_AT_MARK), id == -1 ? 0 : AutoCarry_Mark(id), NumberType_Int16, false);
	}
}

/* ------------------------------ the weapon changed ------------------------- */

public any Native_CarryUpgrades(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	int weapon = GetNativeCell(2);
	if (!s_bCarryOn || !AutoCarry_CanPlay(client) || weapon <= MaxClients || !IsValidEntity(weapon))
	{
		return false;
	}
	TFClassType type = TF2_GetPlayerClass(client);
	int item = GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") & 0xFFFF;
	int slot = TF2Econ_GetItemLoadoutSlot(item, type);
	if (slot < 0 || slot >= LOST_SLOTS)
	{
		LogMessage("autoupgrade: item %d has no slot for class %d, its upgrades stay where they are (#1647)", item, type);
		return false;
	}
	int account = GetSteamAccountID(client);
	AutoCarry_Use(s_hCarryUsed, account, view_as<int>(type), slot, item);
	ArrayList from = AutoCarry_UsedIn(s_hCarryUsed, account, view_as<int>(type), slot);
	int own = AutoLost_OwnItem(client, slot);
	if (own != -1)
	{
		from.Push(own);
	}
	bool done = AutoCarry_Put(client, weapon, slot, item, from, true);
	delete from;
	return done;
}

/** The player got their own weapons: a spawn, a resupply, a custom weapon that broke or was let go of. */
public void AutoCarry_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int user = event.GetInt("userid");
	int client = GetClientOfUserId(user);
	if (client > 0 && !IsFakeClient(client) && s_hCarryUsed.Length > 0)
	{
		CreateTimer(AUTOCARRY_SETTLE, AutoCarry_Settle, user, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The upgrades of each custom weapon the player does not have any more go back to their own weapon of the slot. */
public Action AutoCarry_Settle(Handle timer, any user)
{
	int client = GetClientOfUserId(user);
	if (!AutoCarry_CanPlay(client))
	{
		return Plugin_Stop;
	}
	int account = GetSteamAccountID(client);
	int class = view_as<int>(TF2_GetPlayerClass(client));
	CarryUsed used;
	for (int i = 0; i < s_hCarryUsed.Length; i++)
	{
		s_hCarryUsed.GetArray(i, used, sizeof(used));
		if (used.account != account || used.class != class || AutoCarry_Entity(client, used.item) != -1)
		{
			continue;
		}
		int own = AutoLost_OwnItem(client, used.slot);
		int weapon = own == -1 || own == used.item ? -1 : AutoCarry_Entity(client, own);
		if (weapon != -1)
		{
			// TF2 has set the upgrades that were on it already, so only the ones that come back.
			ArrayList from = new ArrayList();
			from.Push(used.item);
			AutoCarry_Put(client, weapon, used.slot, own, from, false);
			delete from;
		}
	}
	return Plugin_Stop;
}

/** The upgrades on the items of `from` go onto this weapon. `all`: it is new, so it also needs the ones that were on it. */
static bool AutoCarry_Put(int client, int weapon, int slot, int item, ArrayList from, bool all)
{
	int populator;
	Address list = AutoLost_List(client, populator);
	ArrayList bought = AutoLost_Read(list);
	if (bought == null)
	{
		return false;
	}
	int class = view_as<int>(TF2_GetPlayerClass(client));
	ArrayList which = new ArrayList();
	CarrySum sum;
	AutoCarry_Retag(bought, class, from, item, which, sum);
	ArrayList came = which.Clone();
	if (all)
	{
		AutoCarry_On(bought, class, item, which);
	}
	bool any = which.Length > 0;
	if (any)
	{
		AutoLost_Write(list, bought); // TF2 adds up what was spent from it while it sets them
		ArrayList refused = AutoCarry_Apply(client, weapon, slot, bought, which, came);
		AutoCarry_PayBack(bought, which, refused, sum);
		delete refused;
		int before = AutoUpgrade_Cash(client);
		if (sum.refused > 0)
		{
			AutoLost_Write(list, bought);
			AutoLost_Cash(client, sum.cash);
		}
		if (sum.moved > 0 || sum.refused > 0)
		{
			AutoUpgrade_ForgetAll(client);
		}
		UpgradeNet_List(client, populator);
		AutoCarry_Say(client, sum);
		char steamid[32];
		AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
		LogMessage("autoupgrade: %s %s has item %d in slot %d with %d upgrades worth %d, %d moved from item %d, %d did not fit and gave %d back, cash=%d after=%d",
			steamid, g_AutoClassNames[class], item, slot, sum.kept, sum.worth, sum.moved, sum.from, sum.refused, sum.cash, before, AutoUpgrade_Cash(client));
	}
	delete came;
	delete which;
	delete bought;
	return any;
}

static void AutoCarry_Say(int client, CarrySum sum)
{
	char amount[16];
	Titan_FormatNumber(sum.cash, amount, sizeof(amount));
	if (sum.moved > 0 && sum.kept > 0)
	{
		if (sum.cash > 0)
		{
			Titan_PrintToChat(client, AUTO_TEXT_CARRIED_SOME, sum.kept, amount);
		}
		else
		{
			Titan_PrintToChat(client, AUTO_TEXT_CARRIED, sum.kept);
		}
	}
	else if (sum.cash > 0)
	{
		Titan_PrintToChat(client, AUTO_TEXT_CARRIED_NONE, amount);
	}
}

/** TF2 puts each upgrade in `which` on the weapon; `came` are the ones from another. Returns those it turned down. */
static ArrayList AutoCarry_Apply(int client, int weapon, int slot, ArrayList bought, ArrayList which, ArrayList came)
{
	ArrayList refused = new ArrayList();
	char netClass[64];
	GetEntityNetClass(weapon, netClass, sizeof(netClass));
	Address view = GetEntityAddress(weapon) + view_as<Address>(FindSendPropInfo(netClass, "m_iItemDefinitionIndex") - LOST_AT_ITEM);
	int count = CarryDefs_Count();
	LostEntry entry;
	CarryDef def;
	int now[CARRY_INTS];
	SDKCall(s_hCarryBegin, client);
	for (int i = 0; count > 0 && i < which.Length; i++)
	{
		bought.GetArray(which.Get(i), entry, sizeof(entry));
		int index = entry.upgrade;
		if (index < count)
		{
			CarryDefs_Read(index, now);
		}
		bool marked = CarryDefs_Of(entry.mark, index, def);
		if (!marked && index >= count)
		{
			continue; // nobody knows what it was: it stays bought
		}
		bool other = marked && (index >= count || !CarryDefs_Same(def.data, now));
		if (other)
		{
			// Another list is up: the first place has the bought upgrade while TF2 sets it.
			index = 0;
			CarryDefs_Read(0, now);
			CarryDefs_Write(0, def.data);
		}
		if ((AutoCarry_Asks(came, which.Get(i)) && !AutoCarry_Fits(client, slot, index))
			|| (SDKCall(s_hCarryApply, client, client, view, index, entry.cost, 0, 0) & 0xFFFF) == CARRY_REFUSED)
		{
			refused.Push(which.Get(i));
		}
		if (other)
		{
			CarryDefs_Write(0, now);
		}
	}
	SDKCall(s_hCarryEnd, client);
	return refused;
}

/** What the station asks before it shows an upgrade for the weapon in the slot. */
static bool AutoCarry_Fits(int client, int slot, int index)
{
	int data[CARRY_INTS];
	CarryDefs_Read(index, data);
	char attr[CARRY_NAME_INTS * 4 + 1];
	for (int i = 0; i < CARRY_NAME_INTS * 4; i++)
	{
		attr[i] = (data[i / 4] >> ((i % 4) * 8)) & 0xFF;
	}
	int id = TF2Econ_TranslateAttributeNameToDefinitionIndex(attr);
	return id > 0 && (SDKCall(s_hCarryFits, client, slot, id, CarryDefs_At(index)) & 0xFF) != 0;
}

/* --------------------------------- players -------------------------------- */

/** The station's refund: on the players' team, which is BLU on Attack on Teufort (#4066). */
static bool AutoCarry_CanRefund(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client) && Mvm_Playing()
		&& IsPlayerAlive(client) && GetClientTeam(client) == Mvm_HumanTeam();
}

/** Upgrades that follow the weapons: on RED only, as auto-upgrade. */
static bool AutoCarry_CanPlay(int client)
{
	return AutoCarry_CanRefund(client) && TF2_GetClientTeam(client) == TFTeam_Red;
}

/** The weapon or worn item with this number that the player has now, -1 for none. */
static int AutoCarry_Entity(int client, int item)
{
	int entity;
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		entity = GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i);
		if (entity != -1 && (GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") & 0xFFFF) == item)
		{
			return entity;
		}
	}
	entity = -1;
	while ((entity = FindEntityByClassname(entity, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(entity, Prop_Send, "m_hOwnerEntity") == client && !TitanSkinCopy_Is(entity)
			&& (GetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex") & 0xFFFF) == item)
		{
			return entity;
		}
	}
	return -1;
}
