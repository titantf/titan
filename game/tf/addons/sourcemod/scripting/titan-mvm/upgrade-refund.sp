// titan-mvm: a full refund no longer stops the server for a moment (#1675).
//
// The station's Refund button and the Change Class item run CUpgrades::GrantOrRemoveAllUpgrades. That goes over
// every upgrade of the station's list, for 7 slots, step by step, bought or not. Each step that takes something
// away gives the player their whole kit again (CTFPlayer::Regenerate). Measured on a server: 0.15 s with a short
// Machine Attacks list, 5 to 10 s with the list that holds the upgrades of all classes.
//
// While TF2 does this for one player:
// - the kit is held back, and given once in the next frame, when TF2 has emptied its record of what they bought;
// - upgrades with an attribute that is on nothing the player has are marked as canteen upgrades, which TF2 skips.
//   Of the same upgrade in several classes' lists one is left. The marks are gone when TF2 is done.
// - what the player spent is added up once. After every step TF2 goes over all they bought and looks for each in their
//   loadout: 1.4 s for a player with 550 steps. The sum stays the same, because its record is emptied after the refund.
// So a refund takes away the same, and what it pays back is counted elsewhere (CPopulationManager).
//
// On load it logs
//   titan-mvm: a full refund gives the kit once (#1675)
// and for each refund
//   titan-mvm: full refund account=... looked at 12 of 234 upgrades, kits held back 31, steps 31, 6.2 ms (#1675)
// Without the gamedata (tf2.titan.txt) it logs an error and TF2 does it all. Without tf_econ_data it looks at all upgrades.

#include <profiler>

#define UPREFUND_ALL "CUpgrades::GrantOrRemoveAllUpgrades"
#define UPREFUND_KIT "CTFPlayer::Regenerate"
#define UPREFUND_REPORT "CUpgrades::ReportUpgrade"
#define UPREFUND_MOST 1024
/** CMannVsMachineUpgrades::nUIGroup of canteen upgrades. */
#define UPREFUND_CANTEEN 2
/* In CarryDef.data: increment, cap, cost, group, after the name. */
#define UPREFUND_INC (CARRY_NAME_INTS)
#define UPREFUND_CAP (CARRY_NAME_INTS + 1)
#define UPREFUND_GROUP (CARRY_NAME_INTS + 3)
/* 32-bit places in a CAttributeList and in an attribute of it (CEconItemAttribute). */
#define UPREFUND_AT_DATA 0x04
#define UPREFUND_AT_COUNT 0x10
#define UPREFUND_ATTR_SIZE 0x10
#define UPREFUND_ATTR_INDEX 0x04

/** One kind of upgrade that has to stay in the list. */
enum struct UpRefundKind
{
	int attribute;
	int group;
	int increment;
	int cap;
}

static DynamicDetour s_hUpRefundAll;
static DynamicDetour s_hUpRefundKit;
static DynamicDetour s_hUpRefundReport;
static Handle s_hUpRefundCall;
static bool s_bUpRefundHolds;                    // the kit can be held back and given later
static int s_iUpRefund;                          // whose refund runs now, 0 nobody's
static int s_iUpRefundKits;
static int s_iUpRefundReports;                   // steps for which TF2 wanted to add it all up
static bool s_bUpRefundFill;                     // what TF2 asked for: health and ammo too?
static int s_iUpRefundGroup[UPREFUND_MOST];      // the group of a marked upgrade, -1 not marked
static int s_iUpRefundCount;
static int s_iUpRefundLeft;
static Profiler s_hUpRefundClock;

/** From OnPluginStart. */
void UpRefund_Init()
{
	GameData conf = new GameData("tf2.titan");
	if (conf != null)
	{
		StartPrepSDKCall(SDKCall_Player);
		PrepSDKCall_SetFromConf(conf, SDKConf_Signature, UPREFUND_KIT);
		PrepSDKCall_AddParameter(SDKType_Bool, SDKPass_Plain);
		s_hUpRefundCall = EndPrepSDKCall();
		s_hUpRefundAll = DynamicDetour.FromConf(conf, UPREFUND_ALL);
		s_hUpRefundKit = DynamicDetour.FromConf(conf, UPREFUND_KIT);
		s_hUpRefundReport = DynamicDetour.FromConf(conf, UPREFUND_REPORT);
	}
	s_hUpRefundClock = new Profiler();
	// The kit is held back only when it can be given later.
	bool on = s_hUpRefundCall != null && s_hUpRefundAll != null && s_hUpRefundKit != null
		&& s_hUpRefundKit.Enable(Hook_Pre, UpRefund_OnKit)
		&& s_hUpRefundAll.Enable(Hook_Post, UpRefund_OnDone)
		&& s_hUpRefundAll.Enable(Hook_Pre, UpRefund_OnStart);
	if (!on)
	{
		delete conf;
		LogError("titan-mvm: a full refund can stop the server for a moment (call %d, refund %d, kit %d; gamedata tf2.titan.txt) (#1675)",
			s_hUpRefundCall != null, s_hUpRefundAll != null, s_hUpRefundKit != null);
		return;
	}
	s_bUpRefundHolds = true;
	if (s_hUpRefundReport == null || !s_hUpRefundReport.Enable(Hook_Pre, UpRefund_OnReport))
	{
		LogError("titan-mvm: a full refund adds up all upgrades after each step, which is slow (gamedata tf2.titan.txt) (#1675)");
	}
	else
	{
		UpSum_Init(conf);
	}
	delete conf;
	LogMessage("titan-mvm: a full refund gives the kit once (#1675)");
}

public MRESReturn UpRefund_OnStart(int station, DHookParam params)
{
	s_iUpRefund = 0;
	if (params.IsNull(1) || !params.Get(2) || !params.Get(3))
	{
		return MRES_Ignored;
	}
	int client = params.Get(1);
	if (client < 1 || client > MaxClients || !IsClientInGame(client))
	{
		return MRES_Ignored;
	}
	s_hUpRefundClock.Start();
	s_iUpRefund = client;
	s_iUpRefundKits = 0;
	s_iUpRefundReports = 0;
	UpRefund_Mark(client);
	return MRES_Ignored;
}

/** Auto-upgrade holds the kit back too (autoupgrade-kit.sp, #6866). */
bool UpRefund_CanHold()
{
	return s_bUpRefundHolds;
}

/** TF2's own call, for a kit that was held back. */
void UpRefund_GiveKit(int client, bool fill)
{
	SDKCall(s_hUpRefundCall, client, fill);
}

public MRESReturn UpRefund_OnKit(int client, DHookParam params)
{
	if (AutoKit_Holds(client, params.Get(1)))
	{
		return MRES_Supercede;
	}
	if (s_iUpRefund == 0 || client != s_iUpRefund)
	{
		return MRES_Ignored;
	}
	s_iUpRefundKits++;
	s_bUpRefundFill = params.Get(1);
	return MRES_Supercede;
}

/** The first one goes through, so TF2 has the sum; every other step would give the same. Outside a refund: upgrade-sum.sp. */
public MRESReturn UpRefund_OnReport(int station, DHookParam params)
{
	if (s_iUpRefund == 0)
	{
		return UpSum_OnReport(station, params);
	}
	s_iUpRefundReports++;
	return s_iUpRefundReports == 1 ? MRES_Ignored : MRES_Supercede;
}

public MRESReturn UpRefund_OnDone(int station, DHookParam params)
{
	int client = s_iUpRefund;
	if (client == 0)
	{
		return MRES_Ignored;
	}
	s_iUpRefund = 0;
	g_bCarryStripped = true;
	UpRefund_Unmark();
	s_hUpRefundClock.Stop();
	if (s_iUpRefundKits > 0)
	{
		DataPack pack = new DataPack();
		pack.WriteCell(GetClientUserId(client));
		pack.WriteCell(s_bUpRefundFill);
		RequestFrame(UpRefund_Kit, pack);
	}
	LogMessage("titan-mvm: full refund account=%d looked at %d of %d upgrades, kits held back %d, steps %d, %.1f ms (#1675)", GetSteamAccountID(client, false),
		s_iUpRefundLeft, s_iUpRefundCount, s_iUpRefundKits, s_iUpRefundReports, s_hUpRefundClock.Time * 1000.0);
	return MRES_Ignored;
}

/** The frame after: TF2's record is empty now, so the kit comes without the upgrades. */
public void UpRefund_Kit(DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	bool fill = pack.ReadCell();
	delete pack;
	if (client > 0 && IsClientInGame(client) && IsPlayerAlive(client))
	{
		UpRefund_GiveKit(client, fill);
	}
}

/* ------------------------------ the marks --------------------------------- */

static void UpRefund_Mark(int client)
{
	s_iUpRefundCount = CarryDefs_Ready() ? CarryDefs_Count() : 0;
	s_iUpRefundLeft = s_iUpRefundCount;
	bool econ = GetFeatureStatus(FeatureType_Native, "TF2Econ_TranslateAttributeNameToDefinitionIndex") == FeatureStatus_Available;
	for (int i = 0; i < s_iUpRefundCount; i++)
	{
		s_iUpRefundGroup[i] = -1;
	}
	if (!econ)
	{
		return;
	}
	ArrayList has = UpRefund_Attributes(client);
	ArrayList kinds = new ArrayList(sizeof(UpRefundKind));
	int data[CARRY_INTS];
	char attr[CARRY_NAME_INTS * 4 + 1];
	for (int i = 0; i < s_iUpRefundCount; i++)
	{
		CarryDefs_Read(i, data);
		for (int c = 0; c < CARRY_NAME_INTS * 4; c++)
		{
			attr[c] = (data[c / 4] >> (c % 4 * 8)) & 0xFF;
		}
		UpRefundKind kind;
		kind.attribute = TF2Econ_TranslateAttributeNameToDefinitionIndex(attr);
		kind.group = data[UPREFUND_GROUP];
		kind.increment = data[UPREFUND_INC];
		kind.cap = data[UPREFUND_CAP];
		// A name that is not known stays: TF2 decides.
		if (kind.group == UPREFUND_CANTEEN || kind.attribute < 0
			|| (has.FindValue(kind.attribute) != -1 && !UpRefund_Known(kinds, kind)))
		{
			continue;
		}
		s_iUpRefundGroup[i] = kind.group;
		UpRefund_SetGroup(i, UPREFUND_CANTEEN);
		s_iUpRefundLeft--;
	}
	delete kinds;
	delete has;
}

static void UpRefund_Unmark()
{
	for (int i = 0; i < s_iUpRefundCount; i++)
	{
		if (s_iUpRefundGroup[i] != -1)
		{
			UpRefund_SetGroup(i, s_iUpRefundGroup[i]);
			s_iUpRefundGroup[i] = -1;
		}
	}
}

static void UpRefund_SetGroup(int index, int group)
{
	StoreToAddress(CarryDefs_At(index) + view_as<Address>(CARRY_AT_REST + (UPREFUND_GROUP - CARRY_NAME_INTS) * 4), group, NumberType_Int32, false);
}

/** True when the same upgrade was there already; else it is noted. */
static bool UpRefund_Known(ArrayList kinds, UpRefundKind kind)
{
	UpRefundKind other;
	for (int i = 0; i < kinds.Length; i++)
	{
		kinds.GetArray(i, other, sizeof(other));
		if (other.attribute == kind.attribute && other.group == kind.group && other.increment == kind.increment && other.cap == kind.cap)
		{
			return true;
		}
	}
	kinds.PushArray(kind, sizeof(kind));
	return false;
}

/** The numbers of all attributes on the player, their weapons and what they wear. */
static ArrayList UpRefund_Attributes(int client)
{
	ArrayList has = new ArrayList();
	UpRefund_AddOf(client, has);
	for (int i = 0; i < GetEntPropArraySize(client, Prop_Send, "m_hMyWeapons"); i++)
	{
		UpRefund_AddOf(GetEntPropEnt(client, Prop_Send, "m_hMyWeapons", i), has);
	}
	int worn = -1;
	while ((worn = FindEntityByClassname(worn, "tf_wearable*")) != -1)
	{
		if (GetEntPropEnt(worn, Prop_Send, "m_hOwnerEntity") == client)
		{
			UpRefund_AddOf(worn, has);
		}
	}
	return has;
}

static void UpRefund_AddOf(int entity, ArrayList has)
{
	int at = entity == -1 ? -1 : GetEntSendPropOffs(entity, "m_AttributeList", true);
	if (at < 1)
	{
		return;
	}
	Address list = GetEntityAddress(entity) + view_as<Address>(at);
	int count = LoadFromAddress(list + view_as<Address>(UPREFUND_AT_COUNT), NumberType_Int32);
	Address first = LoadFromAddress(list + view_as<Address>(UPREFUND_AT_DATA), NumberType_Int32);
	if (first == Address_Null || count < 0 || count > UPREFUND_MOST)
	{
		return;
	}
	for (int i = 0; i < count; i++)
	{
		int attribute = LoadFromAddress(first + view_as<Address>(i * UPREFUND_ATTR_SIZE + UPREFUND_ATTR_INDEX), NumberType_Int16);
		if (has.FindValue(attribute) == -1)
		{
			has.Push(attribute);
		}
	}
}
