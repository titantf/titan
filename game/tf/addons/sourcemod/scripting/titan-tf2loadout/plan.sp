// titan-tf2loadout: what belongs in each weapon slot of a player, decided here
// once (#7007): a Legend's weapon and a robot weapon or Titan loadout first
// (they say which slots they take), then the custom weapon the player picked
// (#886), then their TF2 loadout. In the random event (#212) its weapons.
// TF2's own weapon stands in every other slot. TF2 asks at the start of each kit
// it hands out (an upgrade, a resupply, a spawn) which things of ours stay
// (titan/keep-weapon); give.sp makes what is missing at its end, in the same frame.

native int TitanRobotWeapons_KitSlots(int client);
native int TitanLegends_KitSlots(int client);

/* What belongs in each slot of the player Plan_Make was asked about. */
static Tf2Item s_Plan[TF2L_SLOTS];
/* The tick in which the player's new life began. */
static int s_iLifeTick[MAXPLAYERS + 1] = { -1, ... };

void Plan_MarkOptional()
{
	MarkNativeAsOptional("TitanRobotWeapons_KitSlots");
	MarkNativeAsOptional("TitanLegends_KitSlots");
	TitanKeep_MarkOptional();
}

void Plan_Start()
{
	TitanKeep_Start(Plan_OnKeep);
}

/** Another life on the next map. */
void Plan_Forget(int client)
{
	s_iLifeTick[client] = -1;
}

/** A kit that is no upgrade or resupply is a new life: other random items, and a Medi Gun starts empty. True in that kit. */
bool Plan_SeeLife(int client)
{
	if (TitanKeep_IsRefill(client))
	{
		return false;
	}
	if (s_iLifeTick[client] != GetGameTickCount())
	{
		s_iLifeTick[client] = GetGameTickCount();
		Give_OnLife(client);
	}
	return true;
}

/** TF2 hands the player a kit: which of our weapons and hats they have stay. */
public void Plan_OnKeep(int client)
{
	if (!Tf2L_IsHuman(client))
	{
		return;
	}
	Plan_SeeLife(client);
	int slots = Plan_Make(client);
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		int thing = Weapons_Standing(client, slot);
		if (thing != -1)
		{
			TitanKeep_Say(client, thing, (slots & (1 << slot)) != 0 && Weapons_Has(client, slot, s_Plan[slot]));
		}
	}
	Hats_OnKeep(client);
}

/** The slots (`1 << slot`) something of ours belongs in; Plan_Get has what. */
int Plan_Make(int client)
{
	if (Random_Runs())
	{
		return Random_Plan(client, s_Plan);
	}
	PvpOff off = Tf2L_Off();
	TFClassType cls = TF2_GetPlayerClass(client);
	if (!Give_Fits(client, off))
	{
		return 0;
	}
	int open = Plan_Open(client);
	int slots = Custom_Plan(client, cls, off, open, s_Plan);
	Tf2Loadout loadout;
	if (!Tf2L_Ready() || !Fetch_Loadout(client, view_as<int>(cls), loadout))
	{
		return slots;
	}
	int count = Worn_Count(client);
	for (int i = 0; i < count; i++)
	{
		Tf2Item item;
		Worn_Get(client, i, item);
		if (item.classType != view_as<int>(cls) || !Tf2L_IsWeapon(item.slot) || !Tf2L_GivesIn(item.slot, off))
		{
			continue;
		}
		int slot = Tf2L_WeaponSlot(item.classType, TF2Econ_GetItemLoadoutSlot(item.defindex, cls));
		if (slot != -1 && (open & ~slots & (1 << slot)) != 0)
		{
			s_Plan[slot] = item;
			slots |= 1 << slot;
		}
	}
	return slots;
}

void Plan_Get(int slot, Tf2Item item)
{
	item = s_Plan[slot];
}

/** The slots that are ours to fill: no Legend's or robot weapon goes there, and the player does not want their own (#1851). */
static int Plan_Open(int client)
{
	int taken = Plan_Taken(client);
	int ownSlots = TitanOwnWeapon_Slots(client);
	int open = 0;
	for (int slot = 0; slot < TF2L_SLOTS; slot++)
	{
		if (Tf2L_FillsSlot(slot, ownSlots) && (taken & Tf2L_SlotBit(slot)) == 0)
		{
			open |= 1 << slot;
		}
	}
	return open;
}

/** The slots (Tf2L_SlotBit) with a weapon of titan-legends or titan-robotweapons: those come before ours. */
int Plan_Taken(int client)
{
	int taken = 0;
	if (GetFeatureStatus(FeatureType_Native, "TitanRobotWeapons_KitSlots") == FeatureStatus_Available)
	{
		taken |= TitanRobotWeapons_KitSlots(client);
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanLegends_KitSlots") == FeatureStatus_Available)
	{
		taken |= TitanLegends_KitSlots(client);
	}
	return taken;
}
