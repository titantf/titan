// titan-server: a robot gets its weapons and hats without a search through all of TF2's items (titantf/titan#3473).
//
// A mission names the items of a robot ("Item" in the .pop file). For each one, CTFBot::AddItem asks
// CEconItemSystem::GenerateRandomItem for a random item among all that have this name. That compares the name with each of
// TF2's many thousand items, though only one item has it: a wave that brings many robots at once stopped the server for a
// third of a second. TF2 also has a function that gives the item of a name at once
// (CEconItemSchema::GetItemDefinitionByName), so the answer comes from there, with the same item, quality and level.
//
// The first item after the plugin loads is still searched by TF2, and has to be the one found here. If it is not, a TF2
// update moved something: that goes to the error log, and TF2 searches itself from then on.

#define ROBOTITEMS_ADD "CTFBot::AddItem"
#define ROBOTITEMS_SEARCH "CEconItemSystem::GenerateRandomItem"
// CItemSelectionCriteria: what the caller asks for, and reads the level and the quality of the item from.
#define ROBOTITEMS_ASK_LEVELSET 0
#define ROBOTITEMS_ASK_LEVEL 4
#define ROBOTITEMS_ASK_QUALITYSET 8
#define ROBOTITEMS_ASK_QUALITY 12
// CEconItemDefinition, as in gamedata/tf2.econ_data.txt.
#define ROBOTITEMS_DEF_INDEX 8
#define ROBOTITEMS_DEF_MINLEVEL 17
#define ROBOTITEMS_DEF_MAXLEVEL 18
#define ROBOTITEMS_DEF_QUALITY 19
/** AE_USE_SCRIPT_VALUE: the quality that the item itself has. */
#define ROBOTITEMS_OWN_QUALITY 9999
/** Qualities above this one do not exist: 255 stands for a random one, which TF2 rolls itself. */
#define ROBOTITEMS_QUALITY_MOST 15

enum RobotItemsState
{
	RobotItems_Off,
	RobotItems_Unchecked,   // the next item is searched by TF2 and compared
	RobotItems_On
};

RobotItemsState g_eRobotItems = RobotItems_Off;
Handle g_hRobotItemsSchema;
Handle g_hRobotItemsByName;
char g_sRobotItem[128];             // the item TF2 is about to search, "" outside of CTFBot::AddItem
Address g_pRobotItemChecked;        // its definition, while the search of TF2 runs for the comparison

void RobotItems_Init()
{
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		StartPrepSDKCall(SDKCall_Static);
		if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "GEconItemSchema"))
		{
			PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
			g_hRobotItemsSchema = EndPrepSDKCall();
		}
		StartPrepSDKCall(SDKCall_Raw);
		if (PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CEconItemSchema::GetItemDefinitionByName"))
		{
			PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
			PrepSDKCall_AddParameter(SDKType_String, SDKPass_Pointer);
			g_hRobotItemsByName = EndPrepSDKCall();
		}
		if (g_hRobotItemsSchema != null && g_hRobotItemsByName != null
			&& GetFeatureStatus(FeatureType_Native, "DynamicDetour.FromConf") == FeatureStatus_Available)
		{
			DynamicDetour add = DynamicDetour.FromConf(conf, ROBOTITEMS_ADD);
			DynamicDetour search = DynamicDetour.FromConf(conf, ROBOTITEMS_SEARCH);
			if (add != null && search != null && add.Enable(Hook_Pre, Detour_RobotItemsAdd)
				&& search.Enable(Hook_Pre, Detour_RobotItemsSearch) && search.Enable(Hook_Post, Detour_RobotItemsSearched))
			{
				g_eRobotItems = RobotItems_Unchecked;
			}
		}
		delete conf;
	}
	if (g_eRobotItems == RobotItems_Off)
	{
		LogError("Robot items: %s or %s not hooked, a wave with many robots stops the server for a moment (#3473)", ROBOTITEMS_ADD, ROBOTITEMS_SEARCH);
	}
}

public MRESReturn Detour_RobotItemsAdd(int bot, DHookParam params)
{
	g_sRobotItem[0] = '\0';
	if (g_eRobotItems != RobotItems_Off && !params.IsNull(1))
	{
		params.GetString(1, g_sRobotItem, sizeof(g_sRobotItem));
	}
	return MRES_Ignored;
}

/** The item with the name, Address_Null when TF2 has to search: no such item, or one of a random quality. */
static Address RobotItems_Find(const char[] name)
{
	Address schema = SDKCall(g_hRobotItemsSchema);
	Address def = schema == Address_Null ? Address_Null : SDKCall(g_hRobotItemsByName, schema, name);
	if (def == Address_Null || LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_QUALITY), NumberType_Int8) > ROBOTITEMS_QUALITY_MOST)
	{
		return Address_Null;
	}
	return def;
}

public MRESReturn Detour_RobotItemsSearch(DHookReturn ret, DHookParam params)
{
	g_pRobotItemChecked = Address_Null;
	if (g_sRobotItem[0] == '\0' || g_eRobotItems == RobotItems_Off)
	{
		return MRES_Ignored;
	}
	Address ask = params.Get(1);
	Address quality = params.Get(2);
	Address def = Address_Null;
	// A name that filled the buffer may be cut off.
	if (ask != Address_Null && quality != Address_Null && strlen(g_sRobotItem) < sizeof(g_sRobotItem) - 1
		&& LoadFromAddress(ask + view_as<Address>(ROBOTITEMS_ASK_QUALITY), NumberType_Int32) == ROBOTITEMS_OWN_QUALITY)
	{
		def = RobotItems_Find(g_sRobotItem);
	}
	if (def == Address_Null)
	{
		g_sRobotItem[0] = '\0';
		return MRES_Ignored;
	}
	if (g_eRobotItems == RobotItems_Unchecked)
	{
		g_pRobotItemChecked = def;
		return MRES_Ignored;
	}
	g_sRobotItem[0] = '\0';
	int own = LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_QUALITY), NumberType_Int8);
	int low = LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_MINLEVEL), NumberType_Int8);
	int high = LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_MAXLEVEL), NumberType_Int8);
	StoreToAddress(ask + view_as<Address>(ROBOTITEMS_ASK_QUALITY), own, NumberType_Int32);
	StoreToAddress(ask + view_as<Address>(ROBOTITEMS_ASK_LEVEL), high > low ? GetRandomInt(low, high) : low, NumberType_Int32);
	StoreToAddress(ask + view_as<Address>(ROBOTITEMS_ASK_LEVELSET), 1, NumberType_Int8);
	StoreToAddress(quality, own, NumberType_Int32);
	ret.Value = LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_INDEX), NumberType_Int16);
	return MRES_Supercede;
}

/** TF2 searched the first item itself: is it the one found by name, and are the values where they are expected? */
public MRESReturn Detour_RobotItemsSearched(DHookReturn ret, DHookParam params)
{
	Address def = g_pRobotItemChecked;
	if (def == Address_Null)
	{
		return MRES_Ignored;
	}
	g_pRobotItemChecked = Address_Null;
	Address ask = params.Get(1);
	int item = ret.Value & 0xFFFF;
	int found = LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_INDEX), NumberType_Int16);
	int quality = LoadFromAddress(params.Get(2), NumberType_Int32);
	int own = LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_QUALITY), NumberType_Int8);
	int level = LoadFromAddress(ask + view_as<Address>(ROBOTITEMS_ASK_LEVEL), NumberType_Int32);
	bool same = item == found && quality == own
		&& LoadFromAddress(ask + view_as<Address>(ROBOTITEMS_ASK_QUALITY), NumberType_Int32) == own
		&& LoadFromAddress(ask + view_as<Address>(ROBOTITEMS_ASK_QUALITYSET), NumberType_Int8) == 1
		&& LoadFromAddress(ask + view_as<Address>(ROBOTITEMS_ASK_LEVELSET), NumberType_Int8) == 1
		&& level >= LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_MINLEVEL), NumberType_Int8)
		&& level <= LoadFromAddress(def + view_as<Address>(ROBOTITEMS_DEF_MAXLEVEL), NumberType_Int8);
	g_eRobotItems = same ? RobotItems_On : RobotItems_Off;
	if (same)
	{
		LogMessage("Robot items: found by their name from now on, checked with \"%s\" (item %d, quality %d, level %d)", g_sRobotItem, item, quality, level);
	}
	else
	{
		LogError("Robot items: \"%s\" is item %d of quality %d and level %d for TF2, but item %d of quality %d by its name: TF2 searches itself, a wave with many robots stops the server for a moment (#3473)",
			g_sRobotItem, item, quality, level, found, own);
	}
	g_sRobotItem[0] = '\0';
	return MRES_Ignored;
}
