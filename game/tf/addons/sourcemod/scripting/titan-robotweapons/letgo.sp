// titan-robotweapons: letting go of a robot weapon (#1468). With the weapon in
// their hands a player presses TF2's own drop key (`dropitem`, L by default) or
// types !dropweapon: it lies at their feet as it is (stats, size, durability
// left; drop.sp) and they have their own weapon again. While they carry the
// intelligence the key drops that first. To swap, they press the pickup key at
// another weapon (pickup.sp).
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
	RegConsoleCmd("sm_dropweapon", LetGo_Command, "Drop the robot or Legend weapon in your hands and get your own weapon back");
}

public Action LetGo_OnDropItem(int client, const char[] command, int argc)
{
	if (!RobotWeapons_IsHuman(client) || !Hold_IsOut(client) || TitanLetGo_HasFlag(client))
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
	if (Hold_IsOut(client))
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
	if (!Hold_IsOut(client))
	{
		return;
	}
	char painted[TITAN_PAINTED_BYTES];
	if (!Hold_LetGo(client, painted, sizeof(painted)))
	{
		Titan_PrintPlain(client, "There is no room for a weapon on the ground right now. Try again in a moment.");
		return;
	}
	Titan_PrintPlain(client, "You dropped %s and have your own weapon back.", painted);
	Own_TellDropped(client);
}

/** Neither this plugin nor titan-legends had a weapon to drop. */
public void LetGo_NothingFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (client == 0 || !IsClientInGame(client)
		|| (GetFeatureStatus(FeatureType_Native, "TitanLegends_LetGoNow") == FeatureStatus_Available && TitanLegends_LetGoNow(client)))
	{
		return;
	}
	if (Own_TellNotDropped(client))
	{
		return;
	}
	Titan_PrintPlain(client, "Take out the robot or Legend weapon you want to drop, then type \x05!dropweapon\x01 again.");
}
