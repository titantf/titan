// titan-mvm auto-upgrade: the player's own upgrade order (titantf/titan#1327). Used by autoupgrade.sp.
//
// Titan's plan of a class (autoupgrade-plans.sp) says what is bought first. A player can change that per
// class, with !upgradeorder (autoupgrade-order-menu.sp) or on the website: which of weapons, body and
// canteen comes first, and up to 10 upgrades that are bought before the others. The choice is the account
// setting mvmUpgradeOrder (autoupgrade-order-pure.sp has its form). While titan-api's settings lack the
// key, the order is kept until the player leaves.
//
// The player's order is the same plan in another order, so nothing drops out of it. What the player put
// first is also paid first: a picked upgrade that costs more than the cash holds back the steps after it,
// and with a group order so does any upgrade of an earlier group (reason=saving-for-step<k>). Within a
// group the rules of the plan stay. Any canteen charge can be picked; a canteen is still filled only when
// it is empty.
//
// Log line (grep "autoupgrade:"):
//   autoupgrade: <steamid> <class> order is now "<entry>" (kept in setting|session), "" is Titan's order

#include "autoupgrade-order-pure.sp"

#define AUTO_ORDER_SETTING "mvmUpgradeOrder"

// The canteen charges TF2 sells. The last one is for the Engineer only.
static const char s_OrderCharges[][] = { "critboost", "ubercharge", "refill_ammo", "recall", "building instant upgrade" };

static char s_sOrderSession[MAXPLAYERS + 1][AUTO_ORDER_LEN];
static char s_sOrderEntry[MAXPLAYERS + 1][AUTO_ORDER_ENTRY];   // what s_hOrderPlan is made of
static int s_iOrderClass[MAXPLAYERS + 1];
static ArrayList s_hOrderPlan[MAXPLAYERS + 1];                  // AutoStep, null until it is needed

/** Another player. */
void AutoOrder_Forget(int client)
{
	s_sOrderSession[client][0] = '\0';
	s_sOrderEntry[client][0] = '\0';
	s_iOrderClass[client] = 0;
	delete s_hOrderPlan[client];
}

/** The order of all classes as stored. True when it is the account setting, false when it is this session's. */
bool AutoOrder_Text(int client, char[] text, int size)
{
	if (g_bApi && TitanAPI_IsPlayerLoaded(client) && TitanAPI_GetSettingString(client, AUTO_ORDER_SETTING, text, size))
	{
		return true;
	}
	strcopy(text, size, s_sOrderSession[client]);
	return false;
}

/** The player's order of a class. False when it is Titan's. */
bool AutoOrder_Of(int client, int class, AutoOrder order)
{
	char text[AUTO_ORDER_LEN], entry[AUTO_ORDER_ENTRY];
	AutoOrder_Text(client, text, sizeof(text));
	AutoOrder_Entry(text, class, entry, sizeof(entry));
	return AutoOrder_Read(entry, order);
}

/** Stores the order of one class; the next tick buys by it. */
void AutoOrder_Save(int client, int class, AutoOrder order)
{
	char text[AUTO_ORDER_LEN], entry[AUTO_ORDER_ENTRY], steamid[32];
	bool setting = AutoOrder_Text(client, text, sizeof(text));
	AutoOrder_Write(order, entry, sizeof(entry));
	AutoOrder_Put(text, sizeof(text), class, entry);
	if (setting)
	{
		TitanAPI_SetSettingString(client, AUTO_ORDER_SETTING, text);
	}
	else
	{
		// Not sent to titan-api: an API without the key would drop it with the rest of the patch.
		strcopy(s_sOrderSession[client], sizeof(s_sOrderSession[]), text);
	}
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s %s order is now \"%s\" (kept in %s)", steamid, g_AutoClassNames[class], entry, setting ? "setting" : "session");
}

/** True once when the class, or the player's order of it, is another one than the last time. */
bool AutoOrder_Changed(int client, int class)
{
	char text[AUTO_ORDER_LEN], entry[AUTO_ORDER_ENTRY];
	AutoOrder_Text(client, text, sizeof(text));
	AutoOrder_Entry(text, class, entry, sizeof(entry));
	if (class == s_iOrderClass[client] && StrEqual(entry, s_sOrderEntry[client]))
	{
		return false;
	}
	s_iOrderClass[client] = class;
	strcopy(s_sOrderEntry[client], sizeof(s_sOrderEntry[]), entry);
	delete s_hOrderPlan[client];
	return true;
}

/** The plan to buy by: Titan's plan of the class, or the same steps in the player's order. Do not close it. */
ArrayList AutoOrder_Plan(int client, int class)
{
	AutoOrder_Changed(client, class);
	AutoOrder order;
	if (!AutoOrder_Read(s_sOrderEntry[client], order))
	{
		return g_hAutoPlans[class];
	}
	if (s_hOrderPlan[client] != null)
	{
		return s_hOrderPlan[client];
	}
	ArrayList steps = AutoOrder_Steps(class);
	ArrayList plan = new ArrayList(sizeof(AutoStep));
	AutoStep step;
	for (int rank = 0; rank < AUTO_ORDER_RANKS; rank++)
	{
		for (int s = 0; s < steps.Length; s++)
		{
			steps.GetArray(s, step);
			int id = AutoOrder_StepId(step);
			step.own = AutoOrder_PickAt(order, id) != -1;
			// A charge that Titan's plan does not name is only bought when the player picked it.
			if (AutoOrder_Rank(order, AutoUpgrade_GroupOf(step.slot), id) != rank || (s >= g_hAutoPlans[class].Length && !step.own))
			{
				continue;
			}
			step.extra = step.extra && !step.own;
			plan.PushArray(step);
		}
	}
	delete steps;
	s_hOrderPlan[client] = plan;
	return plan;
}

/** All that can be picked for a class: the steps of its plan, then the other canteen charges. Close it. */
ArrayList AutoOrder_Steps(int class)
{
	ArrayList steps = g_hAutoPlans[class].Clone();
	int planned = steps.Length, charges = sizeof(s_OrderCharges);
	if (view_as<TFClassType>(class) != TFClass_Engineer)
	{
		charges--;
	}
	AutoStep step, other;
	step.slot = AUTO_SLOT_CANTEEN;
	for (int i = 0; i < charges; i++)
	{
		bool has = false;
		for (int s = 0; s < planned && !has; s++)
		{
			steps.GetArray(s, other);
			has = other.slot == AUTO_SLOT_CANTEEN && StrEqual(other.attr, s_OrderCharges[i], false);
		}
		if (!has)
		{
			strcopy(step.attr, sizeof(step.attr), s_OrderCharges[i]);
			steps.PushArray(step);
		}
	}
	return steps;
}

int AutoOrder_StepId(AutoStep step)
{
	char slot[12];
	AutoUpgrade_SlotName(step.slot, slot, sizeof(slot));
	return AutoOrder_Id(slot, step.attr);
}

/** True when `step` waits because the player put `held`, which costs more than the cash, before it. */
bool AutoOrder_Holds(int client, AutoStep held, AutoStep step)
{
	return held.own || (AutoOrder_GroupIndex(s_sOrderEntry[client][0]) != -1
		&& AutoUpgrade_GroupOf(held.slot) != AutoUpgrade_GroupOf(step.slot));
}

/** True when the player wants upgrades for the body before those for weapons. */
bool AutoOrder_BodyFirst(int client)
{
	AutoOrder order;
	return AutoOrder_Read(s_sOrderEntry[client], order) && order.groups[0] != '\0'
		&& FindCharInString(order.groups, 'B') < FindCharInString(order.groups, 'W');
}
