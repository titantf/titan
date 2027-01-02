// titan-robotweapons: letting go of a robot weapon (#1468). With the weapon in
// their hands a player presses TF2's own drop key (`dropitem`, L by default) or
// types !dropweapon: it lies at their feet as it is (stats, size, durability
// left; drop.sp) and they have their own weapon again. While they carry the
// intelligence the key drops that first. To swap, they press the pickup key at
// another weapon (pickup.sp). A weapon of their Titan loadout goes the same way and
// stays theirs (#7016, lend.sp); !dropweapon with nothing to drop takes it back.
// titan-legends answers the same key and command for the Legends' weapons
// (weapon-letgo.sp).

void LetGo_MarkOptional()
{
	MarkNativeAsOptional("TitanLegends_LetGoNow");
}

void LetGo_Start()
{
	TitanLetGo_Start();
	AddCommandListener(LetGo_OnDropItem, "dropitem");
	RegConsoleCmd("sm_dropweapon", LetGo_Command, "Drop the robot, Legend or loadout weapon in your hands and get your own weapon back; once more to take a loadout weapon back");
}

/** There is a weapon in the player's hands that they can let go of. */
static bool LetGo_Can(int client)
{
	return Hold_IsOut(client) || LetGo_LoadoutSlot(client) != -1;
}

/** The slot of the weapon of their Titan loadout in the player's hands, -1 for none. Not one that breaks this very moment. */
static int LetGo_LoadoutSlot(int client)
{
	int active = IsClientInGame(client) && IsPlayerAlive(client) ? GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon") : -1;
	int slot = active == -1 || !Hold_IsOn() ? -1 : Loadout_SlotOf(client, active);
	if (slot == -1)
	{
		return -1;
	}
	int i = client * ROBOTLOADOUT_SLOTS + slot;
	bool breaking = g_Given[i].maxDurability > 0 && g_Given[i].durability <= 0;
	return breaking || !Copies_IsSaved(client, g_Given[i].copy) ? -1 : slot;
}

/** The loadout weapon in `slot` lies at the player's feet with its stats, wear and rounds. False when there is no entity room: they keep it. */
static bool LetGo_Loadout(int client, int slot, char[] painted, int maxlen)
{
	int weapon = Loadout_Weapon(client, slot);
	RobotWeaponItem item;
	item = g_Given[client * ROBOTLOADOUT_SLOTS + slot];
	TitanRarity_Paint(item.rarity, item.title, painted, maxlen);
	float origin[3];
	TitanLetGo_Floor(client, origin);
	item.here = true;
	item.used = true;
	item.clip = TitanAmmo_Clip(weapon);
	if (!Drop_WorldModel(weapon, item.model, sizeof(RobotWeaponItem::model)) || !Drop_LetGo(client, origin, item))
	{
		return false;
	}
	Loadout_OnLetGo(client, slot);
	Hold_Restore(client, weapon, false);
	Copies_Report(client);
	return true;
}

public Action LetGo_OnDropItem(int client, const char[] command, int argc)
{
	if (!RobotWeapons_IsHuman(client) || !LetGo_Can(client) || TitanLetGo_HasFlag(client))
	{
		return Plugin_Continue;
	}
	RequestFrame(LetGo_DropFrame, GetClientUserId(client));
	return Plugin_Handled;
}

public Action LetGo_Command(int client, int args)
{
	if (!RobotWeapons_IsHuman(client))
	{
		ReplyToCommand(client, TITAN_TAG_PLAIN ... "Players drop their weapon in the game.");
		return Plugin_Handled;
	}
	if (LetGo_Can(client))
	{
		RequestFrame(LetGo_DropFrame, GetClientUserId(client));
	}
	else
	{
		RequestFrame(LetGo_NothingFrame, GetClientUserId(client));
	}
	return Plugin_Handled;
}

/**
 * The frame after the key press or command: TF2 is not in the middle of a shot
 * then. Taking a weapon away mid-shot leaves it with no owner and crashes the
 * server in CTFWeaponBase::GetSpreadAngles (as Hold_BreakFrame).
 */
public void LetGo_DropFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !LetGo_Can(client))
	{
		return;
	}
	char painted[TITAN_PAINTED_BYTES];
	int slot = Hold_IsOut(client) ? -1 : LetGo_LoadoutSlot(client);
	bool borrowed = slot == -1 && Hold_OutIsBorrowed(client);
	if (!(slot == -1 ? Hold_LetGo(client, painted, sizeof(painted)) : LetGo_Loadout(client, slot, painted, sizeof(painted))))
	{
		Titan_PrintPlain(client, "There is no room for a weapon on the ground right now. Try again in a moment.");
		return;
	}
	Titan_PrintPlain(client, "You dropped %s and have your own weapon back.", painted);
	if (!borrowed)
	{
		Own_TellDropped(client);
	}
}

/** No weapon to drop in this plugin. One in titan-legends, else one of theirs that is out comes back. */
public void LetGo_NothingFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client)
		|| (GetFeatureStatus(FeatureType_Native, "TitanLegends_LetGoNow") == FeatureStatus_Available && TitanLegends_LetGoNow(client)))
	{
		return;
	}
	char title[96];
	int serial = Lend_FirstOut(client, title, sizeof(title));
	if (serial != 0 && Lend_Recall(client, serial))
	{
		return;
	}
	if (Own_TellNotDropped(client))
	{
		return;
	}
	Titan_PrintPlain(client, "Take out the robot, Legend or loadout weapon you want to drop, then type \x05!dropweapon\x01 again.");
}
