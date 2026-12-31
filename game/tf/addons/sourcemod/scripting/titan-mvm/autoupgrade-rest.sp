// titan-mvm auto-upgrade: what is left after the plan (titantf/titan#1327). Used by autoupgrade-spend.sp.
//
// When every plan step the station sells is maxed or not for the player's items, and so are the extended upgrades of
// the class where the map has them (autoupgrade-extended.sp, #1640), the cash goes on: each
// other upgrade on the station's list is bought for each item the player has, weapons first, then the
// player's own upgrades (the other way round when the player put body first), until TF2 turns all of them down or the cash is gone. TF2's own list and the
// Machine Attacks lists for everyone or the player's class go the same way. TF2 decides what an item takes;
// what it takes but does nothing there is left out (AutoLists_Useless). Canteen charges are not in here:
// the plan fills an empty canteen, and one the player filled stays.
//
// Jump height is left out, here and in the plans: it changes how a player moves, and TF2 takes no upgrade
// back once the station's panel is closed, so players could not get rid of it (titantf/titan#1586). So is
// every other upgrade of autoupgrade-never.sp (#1693). A player who wants one picks it in !upgradeorder, or
// buys it at the station or in !upgrades. The same goes for the extended ones in s_AutoMoreNever (#1640).
//
// Then the player reads "everything is maxed" once in chat. It is said again only after more was bought,
// such as after a lost wave took upgrades back. Canteen charges do not count for that.
//
// Log lines (grep "autoupgrade:"): the buys and skips of autoupgrade-spend.sp, with reason=rest level<l>, and
//   autoupgrade: <steamid> <class> everything is maxed on this <stock|MA|custom|extended> list, cash=<n>

#define AUTO_LEFT_OUT "increased jump height"

static bool s_bRestBought[MAXPLAYERS + 1];   // something was bought since "everything is maxed" was said

/** Another player, or another map. */
void AutoRest_Forget(int client)
{
	s_bRestBought[client] = false;
}

/** Levels were bought, by the plan or by the rest. */
void AutoRest_Bought(int client, int slot)
{
	if (slot != AUTO_SLOT_CANTEEN)
	{
		s_bRestBought[client] = true;
	}
}

/** Buys what the plan does not name, inside the batch of AutoUpgrade_Spend. */
void AutoRest_Spend(int client, int class, ArrayList plan, const char[] kind, int &count, bool &begun, bool &limited)
{
	int slots[6];
	int slotCount = AutoRest_Slots(client, class, slots);
	char reason[32];
	AutoEntry entry;
	AutoStep step;
	char weapon[64];
	for (int k = 0; k < slotCount && !limited; k++)
	{
		step.slot = slots[k];
		bool clip = AutoRest_Weapon(client, step.slot, weapon, sizeof(weapon));
		for (int i = 0; i < g_hAutoList.Length && !limited; i++)
		{
			g_hAutoList.GetArray(i, entry);
			strcopy(step.attr, sizeof(step.attr), entry.attr);
			if (entry.group != AutoUpgrade_GroupOf(step.slot) || !AutoUpgrade_Sees(entry) || AutoRest_Earlier(i, entry)
				|| (step.slot == AUTO_SLOT_PLAYER && StrEqual(entry.attr, AUTO_LEFT_OUT, false))
				|| AutoNever_Is(class, entry.attr, !StrEqual(kind, "MA"))
				|| (UpExt_Is(i) && AutoMore_Never(class, entry.attr)) || !AutoMore_Fits(client, i, step.slot)
				|| (UpExt_On() && AutoRest_InPlan(g_hAutoMore[class], step))
				|| AutoRest_InPlan(plan, step, UpExt_Is(i)) || AutoLists_Useless(step.attr, step.slot, weapon, clip)
				|| !AutoUpgrade_CanTake(client, step, reason, sizeof(reason)))
			{
				continue;
			}
			int price = 0, id = AUTO_STEP_REST + k * 1000 + i;
			int levels = AutoUpgrade_BuyStep(client, class, id, step, kind, count, begun, limited, price, reason, sizeof(reason));
			// Most of the list is for other items: that is not worth a line each. Low cash is one line for all.
			if (!StrEqual(reason, "not-for-item"))
			{
				id = StrEqual(reason, "cash") ? AUTO_STEP_REST - 1 : id;
				AutoUpgrade_Decide(client, class, id, false, step.slot, step.attr, price, AutoUpgrade_Cash(client), reason);
			}
			if (levels > 0)
			{
				AutoHint_Bought(client, step.slot, step.attr, levels);
				AutoRest_Bought(client, step.slot);
			}
		}
	}
}

/** False when TF2 would sell a plan step for the weapon in its slot, but it does nothing there. */
bool AutoRest_Fits(int client, AutoStep step, char[] reason, int size)
{
	char weapon[64];
	bool clip = AutoRest_Weapon(client, step.slot, weapon, sizeof(weapon));
	if (step.own || !AutoLists_Useless(step.attr, step.slot, weapon, clip))
	{
		return true;
	}
	strcopy(reason, size, "does-nothing-on-it");
	return false;
}

/** The class name of the weapon in a slot, "" without one. True when it has a clip to reload. */
static bool AutoRest_Weapon(int client, int slot, char[] weapon, int size)
{
	weapon[0] = '\0';
	int entity = AutoUpgrade_WeaponIn(client, slot);
	if (entity == -1)
	{
		return false;
	}
	GetEntityClassname(entity, weapon, size);
	return GetEntProp(entity, Prop_Data, "m_iClip1") != -1;
}

/** TF2 turned down every upgrade there is: told once, until more is bought. */
void AutoRest_Maxed(int client, int class, const char[] kind)
{
	if (!s_bRestBought[client])
	{
		return;
	}
	s_bRestBought[client] = false;
	char steamid[32], left[16];
	int cash = AutoUpgrade_Cash(client);
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	LogMessage("autoupgrade: %s %s everything is maxed on this %s list, cash=%d", steamid, g_AutoClassNames[class], UpExt_On() ? "extended" : kind, cash);
	Titan_FormatNumber(cash, left, sizeof(left));
	Titan_PrintToChat(client, "Auto-upgrade: everything is maxed. You have $%s left.%s", left, Buffs_On() ? " Spend it with !buffs." : "");
}

/** The item slots a class can upgrade, as in !upgrades (upgrade-menu.sp), without the canteen. */
static int AutoRest_Slots(int client, int class, int slots[6])
{
	TFClassType type = view_as<TFClassType>(class);
	int count = 0;
	bool body = AutoOrder_BodyFirst(client);
	if (body)
	{
		slots[count++] = AUTO_SLOT_PLAYER;
	}
	if (type != TFClass_Spy)
	{
		slots[count++] = 0;
	}
	slots[count++] = 1;
	slots[count++] = 2;
	if (type == TFClass_Engineer)
	{
		slots[count++] = 5;
	}
	else if (type == TFClass_Spy)
	{
		slots[count++] = 4;
		slots[count++] = 6;
	}
	if (!body)
	{
		slots[count++] = AUTO_SLOT_PLAYER;
	}
	return count;
}

/** True when the player's lists named this upgrade before: AutoUpgrade_BuyStep tries all entries of a name at once. */
static bool AutoRest_Earlier(int index, AutoEntry entry)
{
	AutoEntry other;
	for (int i = 0; i < index; i++)
	{
		g_hAutoList.GetArray(i, other);
		if (other.group == entry.group && AutoUpgrade_Sees(other) && StrEqual(other.attr, entry.attr, false))
		{
			return true;
		}
	}
	return false;
}

/** `own`: only among the steps the player picked. The others of a plan see TF2's own list, not the extended upgrades. */
bool AutoRest_InPlan(ArrayList plan, AutoStep step, bool own = false)
{
	AutoStep other;
	for (int s = 0; s < plan.Length; s++)
	{
		plan.GetArray(s, other);
		if ((other.own || !own) && other.slot == step.slot && StrEqual(other.attr, step.attr, false))
		{
			return true;
		}
	}
	return false;
}
