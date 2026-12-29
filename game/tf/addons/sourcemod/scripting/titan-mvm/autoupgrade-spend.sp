// titan-mvm auto-upgrade: spending the cash on a class plan, and the log of each decision
// (titantf/titan#817, #1327). Used by autoupgrade.sp.
//
// Log lines (grep "autoupgrade:"):
//   autoupgrade: <steamid> <class> plan: <n> of <m> steps are on this <stock|MA|custom> list[, in the player's own order]
//   autoupgrade: <steamid> <class> buy <slot> "<upgrade>" cost=<n> cash=<n> reason=step<k> level<l> <stock|MA|custom>-list
//   autoupgrade: <steamid> <class> skip <slot> "<upgrade>" cost=<n> cash=<n> reason=<why>
//   autoupgrade: <steamid> <class> skip <n> gold copies of the Golden skin (item 169), upgrades bought on them: <n>
//                        after a batch that bought something, once per life and number (#1594). The second
//                        number is read from the copies; "not read" without tf2attributes
//                        where each player has their own list (upgrade-lists.sp, #1675) a buy names the list it
//                        is from instead: PREMIUM-list, Scout-list. With the extended upgrades: NORMAL-list for
//                        TF2's own ones, else Scout-list or EXTENDED-list
// <why>:
//   cash                 costs more than the cash: first in line at the next cash. Later steps that fit are
//                        bought meanwhile
//   saving-for-step<k>   the steps from here on wait until step <k> is paid: extra steps, the player put it
//                        first, or it is the Medic's projectile shield (#1693)
//   levels-enough        the plan buys no more levels of it here (autoupgrade-plans.sp, <n>x)
//   does-nothing-on-it   TF2 would sell it, but it does nothing on this weapon (AutoLists_Useless)
//   maxed                auto-upgrade bought it up to TF2's cap, or the player has all disposable sentries they can
//                        have, bought by hand or not (disposable.sp, #5133): done
//   not-for-item         TF2 sold none: not for the item in that slot, or the player maxed it by hand
//   no-item              nothing in that slot
//   no-shield            a charge upgrade, and the Demoman wears no shield
//   no-canteen           the player has no canteen in the action slot
//   canteen-has-charges  a canteen is filled only when it is empty, so a canteen the player filled stays
//   batch-limit          goes on AUTO_TICK seconds later (autoupgrade-tries.sp)
//   extended level<l>    a buy after the plan, on a map with the extended upgrades (autoupgrade-extended.sp, #1640)
//   rest level<l>        a buy after those (autoupgrade-rest.sp)
//   list-of-<class>      a Machine Attacks map has the station on another class's list (autoupgrade-lists.sp):
//                        nothing is bought and the cash stays until the player's own or a shared list is back
//   no-plan, no-list, no-upgrades-quest (that side quest runs): nothing is bought
// A skip is logged when its reason for that step changed, so a player standing in a station does
// not fill the log; every buy is logged. Steps the station's list lacks (Machine Attacks upgrades on
// TF2's list) are only counted in the plan line.

#define AUTO_SLOT_NONE -2
#define AUTO_STEP_NONE -1
#define AUTO_STEP_SAVING -2
#define AUTO_STEP_COVER -3
#define AUTO_STEP_COPIES -4
#define AUTO_STEP_MORE 5000    // from here on: the extended upgrades after the plan (autoupgrade-extended.sp)
#define AUTO_STEP_REST 10000   // from here on: not of the plan (autoupgrade-rest.sp)
#define AUTO_SOUND "MVM.PlayerUpgraded"

static StringMap s_hAutoSaid[MAXPLAYERS + 1];
static bool s_bAutoZone;
static int s_iAutoCopyAttrs;   // attributes on the player's gold copies when the batch began
static bool s_bAutoShort;   // this batch met an upgrade that costs more than the cash
static bool s_bAutoSound[MAXPLAYERS + 1];   // something was bought since the upgrade sound was played
static bool s_bAutoHeld[MAXPLAYERS + 1];   // cash waits because of another class's list

#include "autoupgrade-tries.sp"
#include "autoupgrade-known.sp"
#include "autoupgrade-extended.sp"
#include "autoupgrade-rest.sp"

/** Another player, or another map: nothing is known. */
void AutoUpgrade_ForgetAll(int client)
{
	AutoUpgrade_Forget(client);
	AutoKnown_Forget(client);
	AutoRest_Forget(client);
	s_bAutoSound[client] = false;
}

/** True once when cash waited for the player's own or a shared list, and the station has one now. */
bool AutoUpgrade_Released(int client, int class)
{
	if (!s_bAutoHeld[client] || AutoLists_Holds(g_iAutoListFor, class))
	{
		return false;
	}
	s_bAutoHeld[client] = false;
	return true;
}

/** Forgets what TF2 turned down and which skips were logged: everything is tried and logged again. */
void AutoUpgrade_Forget(int client)
{
	AutoUpgrade_ForgetRefused(client);
	delete s_hAutoSaid[client];
}

/**
 * One batch: the plan in order, the extended upgrades of the class where the map has them, then every other upgrade the
 * player's items take, inside one MvM_UpgradesBegin/Done session like the station panel.
 * True when it stopped at the batch limit, so the caller runs it again at the next tick.
 */
bool AutoUpgrade_Spend(int client, int class)
{
	int start = AutoUpgrade_Cash(client);
	if (class < 1 || class >= sizeof(g_hAutoPlans) || g_hAutoPlans[class].Length == 0)
	{
		AutoUpgrade_Decide(client, class, AUTO_STEP_NONE, false, AUTO_SLOT_NONE, "-", 0, start, "no-plan");
		return false;
	}
	if (!AutoUpgrade_Refresh())
	{
		AutoUpgrade_Decide(client, class, AUTO_STEP_NONE, false, AUTO_SLOT_NONE, "-", 0, start, "no-list");
		return false;
	}
	int planView = UpLists_AutoView(client);
	g_iAutoView = planView;
	AutoMore_Begin(client);
	char kind[8], reason[32];
	s_bAutoHeld[client] = AutoLists_Holds(g_iAutoListFor, class);
	if (s_bAutoHeld[client])
	{
		// Upgrades are bought by their place in the station's list, so the player's own list cannot be used now.
		FormatEx(reason, sizeof(reason), "list-of-%s", g_AutoClassNames[g_iAutoListFor]);
		AutoUpgrade_Decide(client, class, AUTO_STEP_NONE, false, AUTO_SLOT_NONE, "-", 0, start, reason);
		if (start > 0)
		{
			AutoSay_Held(client, g_iAutoListFor, g_AutoClassNames[g_iAutoListFor]);
		}
		return false;
	}
	// Titan's plan, or the same steps in the player's own order.
	ArrayList plan = AutoOrder_Plan(client, class);
	AutoUpgrade_ListKind(kind, sizeof(kind));
	AutoUpgrade_LogCover(client, class, plan, kind);
	// Machine Attacks upgrades go on for up to 40 levels, so there the extra steps do not wait for them.
	bool saves = !StrEqual(kind, "MA");
	int count = 0, waiting = -1;
	bool begun = false, limited = false;
	s_bAutoShort = false;
	AutoStep step, held;
	for (int s = 0; s < plan.Length && !limited; s++)
	{
		plan.GetArray(s, step);
		g_iAutoView = step.own && UpExt_On() ? UpLists_MenuView(client) : planView;
		if (!AutoUpgrade_ListHas(step))
		{
			continue;
		}
		if (waiting != -1 && ((step.extra && saves) || AutoLists_PaidFirst(held.attr) || AutoOrder_Holds(client, held, step)))
		{
			FormatEx(reason, sizeof(reason), "saving-for-step%d", waiting + 1);
			AutoUpgrade_Decide(client, class, AUTO_STEP_SAVING, false, step.slot, step.attr, 0, AutoUpgrade_Cash(client), reason);
			break;
		}
		if (!AutoUpgrade_CanTake(client, step, reason, sizeof(reason)) || !AutoRest_Fits(client, step, reason, sizeof(reason)))
		{
			AutoUpgrade_Decide(client, class, s, false, step.slot, step.attr, 0, AutoUpgrade_Cash(client), reason);
			continue;
		}
		int price = 0;
		step.most = saves ? step.most : 0;
		int levels = AutoUpgrade_BuyStep(client, class, s, step, kind, count, begun, limited, price, reason, sizeof(reason));
		if (StrEqual(reason, "cash") && waiting == -1)
		{
			waiting = s;
			held = step;
		}
		AutoUpgrade_Decide(client, class, s, false, step.slot, step.attr, price, AutoUpgrade_Cash(client), reason);
		if (levels > 0)
		{
			AutoHint_Bought(client, step.slot, step.attr, levels);
			AutoRest_Bought(client, step.slot);
		}
	}
	// Nothing in the plan is saved for: the rest of the cash goes to every other upgrade.
	// An unknown list may be for another class, so nothing beyond the plan is bought from it.
	bool done = !limited && waiting == -1 && g_iAutoListFor != AUTO_LIST_UNKNOWN;
	if (done && UpExt_On())
	{
		g_iAutoView = UpLists_MenuView(client);
		done = AutoMore_Spend(client, class, plan, kind, count, begun, limited) && !limited;
	}
	if (done)
	{
		AutoRest_Spend(client, class, plan, kind, count, begun, limited);
	}
	if (begun)
	{
		AutoUpgrade_Session(client, false);
	}
	if (s_bAutoSound[client] && !limited)
	{
		s_bAutoSound[client] = false;
		EmitGameSoundToAll(AUTO_SOUND, client);
	}
	AutoHint_Batch(client, start - AutoUpgrade_Cash(client), limited);
	if (done && !limited && !s_bAutoShort)
	{
		AutoRest_Maxed(client, class, kind);
	}
	return limited;
}

/**
 * Buys the levels of one step that the cash allows. TF2's list has some upgrades twice (Damage has an
 * entry for the Demoman, Firing Speed one for the minigun): each is tried, and TF2 sells the right one.
 * Returns the levels bought; `reason` is why it stopped, `price` what the next level costs. `count` is how often TF2
 * was asked in this batch, turned down or not.
 */
int AutoUpgrade_BuyStep(int client, int class, int s, AutoStep step, const char[] kind, int &count, bool &begun, bool &limited, int &price, char[] reason, int size)
{
	int group = AutoUpgrade_GroupOf(step.slot), levels = 0, known = 0;
	bool wants = false, enough = false;
	char why[40], from[16];
	AutoEntry entry;
	for (int i = 0; i < g_hAutoList.Length && !limited; i++)
	{
		g_hAutoList.GetArray(i, entry);
		if (entry.group != group || !AutoUpgrade_Sees(entry) || !StrEqual(entry.attr, step.attr, false) || !AutoMore_Fits(client, i, step.slot))
		{
			continue;
		}
		if (!UpLists_NameIn(entry.lists & g_iAutoView, from, sizeof(from)))
		{
			strcopy(from, sizeof(from), kind);
		}
		int cost = AutoUpgrade_Price(entry, step.slot, class);
		while (!AutoUpgrade_IsRefused(client, step.slot, i))
		{
			if (Disposable_Full(client, entry.attr))
			{
				// Looked at each time and not kept as refused: after a refund the levels are bought again (#5133).
				known |= AUTO_KNOWN_BOUGHT;
				wants = false;
				break;
			}
			int cash = AutoUpgrade_Cash(client);
			enough = step.most > 0 && AutoUpgrade_Levels(client, class, step, i, levels) >= step.most;
			if (enough)
			{
				break;
			}
			if (cash < cost)
			{
				s_bAutoShort = true;
				// A capped upgrade is not worth saving for, even when the cash is too low to ask TF2 again.
				if (!(AutoUpgrade_Known(client, step.slot, i) & AUTO_KNOWN_CAPPED))
				{
					wants = true;
					price = price == 0 || cost < price ? cost : price;
				}
				break;
			}
			if (AutoTries_Full(count, step.slot == AUTO_SLOT_CANTEEN, levels))
			{
				limited = true;
				price = cost;
				break;
			}
			if (!begun)
			{
				AutoUpgrade_Session(client, true);
				begun = true;
			}
			count++;
			if (!AutoUpgrade_BuyOne(client, step.slot, i, cash))
			{
				AutoUpgrade_SetRefused(client, step.slot, i, AutoTries_CashMayHelp(cash, cost));
				break;
			}
			AutoUpgrade_SetKnown(client, step.slot, i, AUTO_KNOWN_BOUGHT);
			s_bAutoSound[client] = true;
			levels++;
			if (s >= AUTO_STEP_REST)
			{
				FormatEx(why, sizeof(why), "rest level%d %s-list", levels, from);
			}
			else if (s >= AUTO_STEP_MORE)
			{
				FormatEx(why, sizeof(why), "extended level%d %s-list", levels, from);
			}
			else
			{
				FormatEx(why, sizeof(why), "step%d level%d %s-list", s + 1, levels, from);
			}
			AutoUpgrade_Decide(client, class, s, true, step.slot, entry.attr, cash - AutoUpgrade_Cash(client), cash, why);
		}
		known |= AutoUpgrade_Known(client, step.slot, i);
	}
	if (limited)
	{
		strcopy(reason, size, "batch-limit");
	}
	else if (wants)
	{
		strcopy(reason, size, "cash");
	}
	else if (enough)
	{
		strcopy(reason, size, "levels-enough");
	}
	else
	{
		strcopy(reason, size, known & AUTO_KNOWN_BOUGHT ? "maxed" : "not-for-item");
	}
	return levels;
}

/** Once per class and list, or set of own lists: how much of the plan the station sells. */
static void AutoUpgrade_LogCover(int client, int class, ArrayList plan, const char[] kind)
{
	char key[16], list[24];
	FormatEx(list, sizeof(list), "%d:%d", g_iAutoListGen, g_iAutoView);
	if (!AutoUpgrade_IsNews(client, class, AUTO_STEP_COVER, list, key, sizeof(key)))
	{
		return;
	}
	AutoStep step;
	int has = 0;
	for (int s = 0; s < plan.Length; s++)
	{
		plan.GetArray(s, step);
		has += AutoUpgrade_ListHas(step) ? 1 : 0;
	}
	char steamid[32];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s %s plan: %d of %d steps are on this %s list%s", steamid, g_AutoClassNames[class], has, plan.Length, kind,
		plan == g_hAutoPlans[class] ? "" : ", in the player's own order");
}

int AutoUpgrade_Cash(int client)
{
	return GetEntProp(client, Prop_Send, "m_nCurrency");
}

void AutoUpgrade_SteamId(int client, char[] out, int size)
{
	if (!GetClientAuthId(client, AuthId_Steam3, out, size))
	{
		strcopy(out, size, "[U:1:?]");
	}
}

/** True, and remembered, when `what` differs from the last thing logged for this step. */
static bool AutoUpgrade_IsNews(int client, int class, int step, const char[] what, char[] key, int size)
{
	char said[24];
	FormatEx(key, size, "%d:%d", class, step);
	if (s_hAutoSaid[client] == null)
	{
		s_hAutoSaid[client] = new StringMap();
	}
	else if (s_hAutoSaid[client].GetString(key, said, sizeof(said)) && StrEqual(said, what))
	{
		return false;
	}
	s_hAutoSaid[client].SetString(key, what);
	return true;
}

/**
 * Logs one decision. `step` is the plan step (from 0), AUTO_STEP_NONE for none. A skip is only logged
 * when its reason for that step changed since the last one logged; buys are always logged.
 */
void AutoUpgrade_Decide(int client, int class, int step, bool buy, int slot, const char[] attr, int cost, int cash, const char[] reason)
{
	char key[16];
	if (!buy && !AutoUpgrade_IsNews(client, class, step, reason, key, sizeof(key)))
	{
		return;
	}
	char steamid[32], slotName[12], className[12] = "none";
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	if (class > 0 && class < sizeof(g_AutoClassNames))
	{
		strcopy(className, sizeof(className), g_AutoClassNames[class]);
	}
	AutoUpgrade_SlotName(slot, slotName, sizeof(slotName));
	LogMessage("autoupgrade: %s %s %s %s \"%s\" cost=%d cash=%d reason=%s", steamid, className,
		buy ? "buy" : "skip", slotName, attr, cost, cash, reason);
}

/**
 * TF2 sells to players in an upgrade zone. Away from one (AutoUpgrade_MayBuy allows it between waves,
 * at a wave start and after a spawn) the zone flag is set for the batch and put back in the same frame.
 *
 * TF2 plays the upgrade sound for each level, and also for one it then turns down as maxed. Those sounds
 * are held back for the batch, and AutoUpgrade_Spend plays it once at its end when something was bought (#1327).
 */
static void AutoUpgrade_Session(int client, bool begin)
{
	KeyValues kv;
	UpLists_OwnCommand(true); // off again when the batch is over
	if (begin)
	{
		AddNormalSoundHook(AutoUpgrade_HoldSound);
		AutoUpgrade_SkinCopies(client, s_iAutoCopyAttrs);
		s_bAutoZone = GetEntProp(client, Prop_Send, "m_bInUpgradeZone") != 0;
		if (!s_bAutoZone)
		{
			SetEntProp(client, Prop_Send, "m_bInUpgradeZone", 1);
		}
		kv = new KeyValues("MvM_UpgradesBegin");
	}
	else
	{
		kv = new KeyValues("MvM_UpgradesDone");
		kv.SetNum("num_upgrades", 0);
	}
	FakeClientCommandKeyValues(client, kv);
	delete kv;
	if (!begin)
	{
		UpLists_OwnCommand(false);
		RemoveNormalSoundHook(AutoUpgrade_HoldSound);
		if (!s_bAutoZone)
		{
			SetEntProp(client, Prop_Send, "m_bInUpgradeZone", 0);
		}
		AutoUpgrade_LogCopies(client);
	}
}

/** After a batch: the gold copies the player wears, and what the batch put on them (#1594). */
static void AutoUpgrade_LogCopies(int client)
{
	int upgrades, class = view_as<int>(TF2_GetPlayerClass(client));
	int copies = AutoUpgrade_SkinCopies(client, upgrades);
	if (copies == 0 || class < 1 || class >= sizeof(g_AutoClassNames))
	{
		return;
	}
	char key[16], what[24], bought[12] = "not read";
	if (upgrades != -1)
	{
		IntToString(upgrades - s_iAutoCopyAttrs, bought, sizeof(bought));
	}
	FormatEx(what, sizeof(what), "%d %s", copies, bought);
	if (!AutoUpgrade_IsNews(client, class, AUTO_STEP_COPIES, what, key, sizeof(key)))
	{
		return;
	}
	char steamid[32];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s %s skip %d gold copies of the Golden skin (item %d), upgrades bought on them: %s",
		steamid, g_AutoClassNames[class], copies, TITAN_SKIN_COPY_ITEM, bought);
}

/** Only hooked inside a batch: the upgrade sound of each level (mvm/mvm_bought_upgrade.wav). */
public Action AutoUpgrade_HoldSound(int clients[MAXPLAYERS], int &numClients, char sample[PLATFORM_MAX_PATH],
	int &entity, int &channel, float &volume, int &level, int &pitch, int &flags,
	char soundEntry[PLATFORM_MAX_PATH], int &seed)
{
	return StrContains(sample, "bought_upgrade", false) != -1 ? Plugin_Stop : Plugin_Continue;
}

/** True when TF2 took the cash: a buy it turns down leaves the cash where it was. */
static bool AutoUpgrade_BuyOne(int client, int slot, int index, int cash)
{
	KeyValues kv = new KeyValues("MVM_Upgrade");
	kv.JumpToKey("upgrade", true);
	kv.SetNum("itemslot", slot);
	kv.SetNum("upgrade", index);
	kv.SetNum("count", 1);
	kv.Rewind();
	FakeClientCommandKeyValues(client, kv);
	delete kv;
	return AutoUpgrade_Cash(client) < cash;
}
