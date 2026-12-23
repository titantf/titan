// titan-robotweapons: MvM upgrades a player buys for a custom weapon stay on it
// (#1349). TF2 puts an upgrade on the weapon in the slot, but gives it back
// after a respawn only to the player's own weapon. A custom weapon is a new
// entity after every spawn and resupply, so what the station, the !upgrades menu
// or auto-upgrade put on it is noted here and set again (RobotWeapons_Equip).
//
// Every way to buy runs through TF2's own command (`MVM_Upgrade`), so the stats
// before and after it say what was bought. As in TF2, a lost wave brings back
// the upgrades of its start, and a refund (the station's button, the Change
// Class item) or a new mission takes them all. Everything ends with the map.

/** One upgrade on one player's weapon: `value` is what the attribute is now, its own stats included. */
enum struct RobotUpgrade
{
	int account;
	/** The weapon's record (copies.sp). */
	int copy;
	int attr;
	float value;
}

static ArrayList s_hUpgrades;
/* As they were when the wave began. */
static ArrayList s_hWaveUpgrades;

/* The player's custom weapons just before the command. */
static int s_iBeforeEntity[ROBOTWEAPON_WHICH];
static int s_iBeforeCount[ROBOTWEAPON_WHICH];
static int s_iBeforeAttrs[ROBOTWEAPON_WHICH][TITAN_FOUND_LISTED];
static float s_fBeforeValues[ROBOTWEAPON_WHICH][TITAN_FOUND_LISTED];
static int s_iBeforeCash;

void Upgrades_Start()
{
	s_hUpgrades = new ArrayList(sizeof(RobotUpgrade));
	s_hWaveUpgrades = new ArrayList(sizeof(RobotUpgrade));
	HookEventEx("mvm_begin_wave", Upgrades_OnWaveBegin, EventHookMode_PostNoCopy);
	HookEventEx("mvm_wave_failed", Upgrades_OnWaveFailed, EventHookMode_PostNoCopy);
	HookEventEx("mvm_mission_complete", Upgrades_OnMissionEnd, EventHookMode_PostNoCopy);
	HookEventEx("mvm_reset_stats", Upgrades_OnMissionReset, EventHookMode_PostNoCopy);
}

void Upgrades_Reset()
{
	s_hUpgrades.Clear();
	s_hWaveUpgrades.Clear();
}

/** Set what the player bought for this copy on its new entity. */
void Upgrades_Apply(int client, int weapon, int copy)
{
	int account = GetSteamAccountID(client);
	RobotUpgrade upgrade;
	for (int i = 0; copy != 0 && i < s_hUpgrades.Length; i++)
	{
		s_hUpgrades.GetArray(i, upgrade, sizeof(upgrade));
		if (upgrade.copy == copy && upgrade.account == account)
		{
			TF2Attrib_SetByDefIndex(weapon, upgrade.attr, upgrade.value);
		}
	}
}

/** The player's upgrades were refunded: none is left on a custom weapon, also not after a lost wave. */
void Upgrades_Forget(int client)
{
	int account = GetSteamAccountID(client);
	Upgrades_Remove(s_hUpgrades, account);
	Upgrades_Remove(s_hWaveUpgrades, account);
	Regive_Again(client);
}

static void Upgrades_Remove(ArrayList list, int account)
{
	for (int i = list.Length - 1; i >= 0; i--)
	{
		if (list.Get(i, RobotUpgrade::account) == account)
		{
			list.Erase(i);
		}
	}
}

/* --------------------------------- buying --------------------------------- */

/**
 * From OnClientCommandKeyValues (pickup.sp), before TF2 runs the command. False
 * to stop it: the weapon in the slot is about to be replaced, so the money
 * would be gone with it. Auto-upgrade tries again after the change.
 */
bool Upgrades_Before(int client, KeyValues kv)
{
	bool buys = Upgrades_IsCommand(kv, "MVM_Upgrade");
	if ((!buys && !Upgrades_IsCommand(kv, "MVM_Respec")) || !RobotWeapons_IsHuman(client))
	{
		return true;
	}
	if (buys && Regive_IsPending(client))
	{
		return false;
	}
	s_iBeforeCash = GetEntProp(client, Prop_Send, "m_nCurrency");
	RobotWeaponItem item;
	for (int which = 0; which < ROBOTWEAPON_WHICH; which++)
	{
		s_iBeforeEntity[which] = RobotWeapons_Get(client, which, item);
		s_iBeforeCount[which] = s_iBeforeEntity[which] == -1 ? 0
			: Upgrades_Read(s_iBeforeEntity[which], s_iBeforeAttrs[which], s_fBeforeValues[which]);
	}
	return true;
}

public void OnClientCommandKeyValues_Post(int client, KeyValues kv)
{
	if (!RobotWeapons_IsHuman(client))
	{
		return;
	}
	if (Upgrades_IsCommand(kv, "MVM_Upgrade"))
	{
		for (int which = 0; which < ROBOTWEAPON_WHICH; which++)
		{
			Upgrades_Note(client, which);
		}
	}
	else if (Upgrades_IsCommand(kv, "MVM_Respec") && GetEntProp(client, Prop_Send, "m_nCurrency") > s_iBeforeCash)
	{
		Upgrades_Forget(client); // the station's refund button, when it gave money back
	}
}

static bool Upgrades_IsCommand(KeyValues kv, const char[] command)
{
	char name[64];
	return kv.GetSectionName(name, sizeof(name)) && StrEqual(name, command, false);
}

/** The attributes set on the weapon now. */
static int Upgrades_Read(int weapon, int attrs[TITAN_FOUND_LISTED], float values[TITAN_FOUND_LISTED])
{
	int ids[TITAN_FOUND_LISTED];
	int listed = TF2Attrib_ListDefIndices(weapon, ids);
	int count = 0;
	for (int i = 0; i < listed && i < sizeof(ids); i++)
	{
		Address attr = ids[i] <= 0 ? Address_Null : TF2Attrib_GetByDefIndex(weapon, ids[i]);
		if (attr != Address_Null)
		{
			attrs[count] = ids[i];
			values[count++] = TF2Attrib_GetValue(attr);
		}
	}
	return count;
}

/** What the command changed on the player's custom weapon `which`. */
static void Upgrades_Note(int client, int which)
{
	RobotWeaponItem item;
	int weapon = RobotWeapons_Get(client, which, item);
	if (weapon == -1 || weapon != s_iBeforeEntity[which] || item.copy == 0)
	{
		return;
	}
	int attrs[TITAN_FOUND_LISTED];
	float values[TITAN_FOUND_LISTED];
	int count = Upgrades_Read(weapon, attrs, values);
	int account = GetSteamAccountID(client);
	for (int i = 0; i < count; i++)
	{
		int was = Upgrades_Find(s_iBeforeAttrs[which], s_iBeforeCount[which], attrs[i]);
		if (was == -1 || s_fBeforeValues[which][was] != values[i])
		{
			Upgrades_Set(account, item.copy, attrs[i], values[i], true);
		}
	}
	for (int i = 0; i < s_iBeforeCount[which]; i++)
	{
		if (Upgrades_Find(attrs, count, s_iBeforeAttrs[which][i]) == -1)
		{
			Upgrades_Set(account, item.copy, s_iBeforeAttrs[which][i], 0.0, false); // sold again
		}
	}
}

static int Upgrades_Find(const int[] attrs, int count, int attr)
{
	for (int i = 0; i < count; i++)
	{
		if (attrs[i] == attr)
		{
			return i;
		}
	}
	return -1;
}

/** The weapon has this upgrade now, or not any more (`has`). */
static void Upgrades_Set(int account, int copy, int attr, float value, bool has)
{
	RobotUpgrade upgrade;
	for (int i = s_hUpgrades.Length - 1; i >= 0; i--)
	{
		s_hUpgrades.GetArray(i, upgrade, sizeof(upgrade));
		if (upgrade.account == account && upgrade.copy == copy && upgrade.attr == attr)
		{
			s_hUpgrades.Erase(i);
		}
	}
	if (has)
	{
		upgrade.account = account;
		upgrade.copy = copy;
		upgrade.attr = attr;
		upgrade.value = value;
		s_hUpgrades.PushArray(upgrade, sizeof(upgrade));
	}
}

/* --------------------------- the wave, the mission -------------------------- */

public void Upgrades_OnWaveBegin(Event event, const char[] name, bool dontBroadcast)
{
	delete s_hWaveUpgrades;
	s_hWaveUpgrades = s_hUpgrades.Clone();
}

public void Upgrades_OnWaveFailed(Event event, const char[] name, bool dontBroadcast)
{
	delete s_hUpgrades;
	s_hUpgrades = s_hWaveUpgrades.Clone();
}

public void Upgrades_OnMissionEnd(Event event, const char[] name, bool dontBroadcast)
{
	Upgrades_Reset();
}

/** Another mission, or this one from the start. TF2 sends it for a jump to a later wave too, and that keeps the upgrades. */
public void Upgrades_OnMissionReset(Event event, const char[] name, bool dontBroadcast)
{
	RequestFrame(Upgrades_ResetFrame);
}

public void Upgrades_ResetFrame()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	if (resource == -1 || GetEntProp(resource, Prop_Send, "m_nMannVsMachineWaveCount") <= 1)
	{
		Upgrades_Reset();
	}
}
