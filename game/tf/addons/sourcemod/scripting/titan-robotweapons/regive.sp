// titan-robotweapons: TF2 hands the player a kit at a spawn, a resupply and
// every upgrade they buy. Their custom weapons stay through it (titan/keep-weapon,
// #7007): the robot weapons they hold (hold.sp, same class only) and their Titan
// loadout (loadout.sp, #1349). One that went with the kit (a new life, another
// class, a new pick) is made in the same frame, before TF2's weapon of that slot
// is sent to anybody. A Legend's weapon keeps its slot (Loadout_Pick). A weapon of
// their loadout that they let go of comes with a spawn or a resupply when nobody took
// it, and what they borrowed for another class is given back (lend.sp, #7016).
// Getting your own weapon back for one you let go of (#1468) fills no ammo: that
// is TitanLetGo_Restore, which does it after the kit.

void Regive_Start()
{
	HookEvent("post_inventory_application", Regive_OnInventory);
	TitanKeep_Start(Regive_OnKeep);
}

/** TF2 hands the player a kit: which of our weapons they have stay. */
public void Regive_OnKeep(int client)
{
	Lend_Bring(client);
	RobotWeaponItem item;
	for (int slot = 0; slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		int weapon = Hold_Weapon(client, slot);
		if (weapon != -1)
		{
			TitanKeep_Say(client, weapon, Hold_Fits(client, slot));
		}
		weapon = Loadout_Weapon(client, slot);
		if (weapon != -1)
		{
			TitanKeep_Say(client, weapon, Loadout_Pick(client, slot, item) && item.copy == g_Given[client * ROBOTLOADOUT_SLOTS + slot].copy);
		}
	}
}

/** The slots one of our weapons has or gets with a kit (TitanRobotWeapons_KitSlots). */
int Regive_Slots(int client)
{
	int slots = 0;
	Lend_Bring(client);
	RobotWeaponItem item;
	for (int slot = 0; RobotWeapons_IsHuman(client) && slot < ROBOTLOADOUT_SLOTS; slot++)
	{
		if (Hold_Fits(client, slot) || Loadout_Pick(client, slot, item))
		{
			slots |= TitanFound_SlotBit(slot);
		}
	}
	return slots;
}

public void Regive_OnInventory(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	if (RobotWeapons_IsHuman(client))
	{
		if (IsPlayerAlive(client))
		{
			Lend_OnKit(client);
			Lend_Bring(client);
			Regive_Return(client, TitanKeep_Begin(client));
			Lend_Brought(client);
		}
		Pvp_TellRefused(client);
		Own_OnInventory(client);
	}
}

/** What the player does not have any more of their custom weapons is made again; slot `out` is in their hands. */
static void Regive_Return(int client, int out)
{
	bool gone = Hold_ForgetGone(client);
	if (Loadout_ForgetGone(client) || gone)
	{
		Carry_Forget(client);
	}
	bool given = Hold_Regive(client);
	if (Loadout_Give(client) || given)
	{
		TitanKeep_BackInHands(client, out);
	}
	Carry_Update(client, false);
}

/**
 * titan-mvm refunded the player's upgrades, and their weapons' own stats went
 * with them: new ones at once, with no free ammo.
 */
public void TitanMvm_OnUpgradesRefunded(int client)
{
	if (!RobotWeapons_IsHuman(client) || !IsPlayerAlive(client) || (!Hold_HasAny(client) && !Loadout_HasGiven(client)))
	{
		return;
	}
	TitanAmmo ammo;
	TitanAmmo_Save(client, ammo);
	int out = TitanKeep_SlotOut(client);
	Carry_Forget(client);
	Hold_ForgetEntities(client);
	Loadout_ForgetEntities(client);
	Regive_Return(client, out);
	TitanAmmo_Return(client, ammo);
}
