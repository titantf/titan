// titan-mvm auto-upgrade: the player's own upgrade order (titantf/titan#1327). Used by autoupgrade.sp.
//
// Titan's plan of a class (autoupgrade-plans.sp) says what is bought first. A player can change that per
// class, with !upgradeorder (autoupgrade-order-menu.sp) or on the website: which of weapons, body and
// canteen comes first, and up to 10 upgrades that are bought before the others. The choice is the account
// setting mvmUpgradeOrder (autoupgrade-order-pure.sp has its form). While titan-api does not have the
// player's settings, or they lack the key, the order is kept until the player leaves; once they are there,
// the classes changed until then go to the setting.
//
// The player's order is the same plan in another order, so nothing drops out of it. What the player put
// first is also paid first: a picked upgrade that costs more than the cash holds back the steps after it,
// and with a group order so does any upgrade of an earlier group (reason=saving-for-step<k>). Within a
// group the rules of the plan stay. Any canteen charge can be picked; a canteen is still filled only when
// it is empty. What auto-upgrade never buys on its own (autoupgrade-never.sp) can be picked too: only then
// it is bought. So can every extended upgrade (autoupgrade-extended-data.sp, #1640).
//
// Log line (grep "autoupgrade:"):
//   autoupgrade: <steamid> <class> order is now "<entry>" (kept in setting|session), "" is Titan's order
//   autoupgrade: <steamid> order chosen before the settings were there is saved now: "<setting>"

#include "autoupgrade-order-pure.sp"
#include "autoupgrade-order-steps.sp"

#define AUTO_ORDER_SETTING "mvmUpgradeOrder"

static char s_sOrderSession[MAXPLAYERS + 1][AUTO_ORDER_LEN];
static int s_iOrderPending[MAXPLAYERS + 1];                    // bits (1 << class): changed in the session's order only
static char s_sOrderEntry[MAXPLAYERS + 1][AUTO_ORDER_ENTRY];   // what s_hOrderPlan is made of
static int s_iOrderClass[MAXPLAYERS + 1];
static ArrayList s_hOrderPlan[MAXPLAYERS + 1];                  // AutoStep, null until it is needed

/** Another player. */
void AutoOrder_Forget(int client)
{
	s_sOrderSession[client][0] = '\0';
	s_iOrderPending[client] = 0;
	s_sOrderEntry[client][0] = '\0';
	s_iOrderClass[client] = 0;
	delete s_hOrderPlan[client];
}

/** What was chosen before titan-api had the player's settings goes there once it does. From autoupgrade.sp every second. */
void AutoOrder_Move(int client)
{
	char text[AUTO_ORDER_LEN], steamid[32];
	if (s_iOrderPending[client] == 0 || !AutoOrder_Setting(client, text, sizeof(text)))
	{
		return;
	}
	AutoOrder_Merge(text, sizeof(text), s_sOrderSession[client], s_iOrderPending[client]);
	s_iOrderPending[client] = 0;
	s_sOrderSession[client][0] = '\0';
	TitanAPI_SetSettingString(client, AUTO_ORDER_SETTING, text);
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s order chosen before the settings were there is saved now: \"%s\"", steamid, text);
}

/** The account setting. False while titan-api does not have it. */
static bool AutoOrder_Setting(int client, char[] text, int size)
{
	return g_bApi && TitanAPI_IsPlayerLoaded(client) && TitanAPI_GetSettingString(client, AUTO_ORDER_SETTING, text, size);
}

/** The order of all classes as stored. True when it is the account setting, false when it is this session's. */
bool AutoOrder_Text(int client, char[] text, int size)
{
	AutoOrder_Move(client);
	if (AutoOrder_Setting(client, text, size))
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
		s_iOrderPending[client] |= 1 << class;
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
	s_hOrderPlan[client] = AutoOrder_Make(class, order);
	return s_hOrderPlan[client];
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

/** Which part of the player's order a group is in, 0 to 2; 0 for all without a group order. */
int AutoOrder_Place(int client, int group)
{
	AutoOrder order;
	AutoOrder_Read(s_sOrderEntry[client], order);
	return AutoOrder_Rank(order, group, -1) / (AUTO_ORDER_PICKS + 1);
}
