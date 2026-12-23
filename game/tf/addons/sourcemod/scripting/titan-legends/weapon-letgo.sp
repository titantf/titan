// titan-legends: letting go of a legend's signature weapon (#1468). With the
// weapon in their hands a player presses TF2's own drop key (`dropitem`, L by
// default) or types !dropweapon: it lies at their feet as it is (weapon-drop.sp)
// and they have their own weapon again. While they carry the intelligence the
// key drops that first. titan-robotweapons answers the same key and command for
// robot weapons (letgo.sp), and says so when there was nothing to drop.

static int s_iLetGoTick[MAXPLAYERS + 1];

void WeaponLetGo_RegisterNatives()
{
	CreateNative("TitanLegends_LetGoNow", WeaponLetGo_NativeNow);
}

void WeaponLetGo_Start()
{
	TitanLetGo_Start();
	AddCommandListener(WeaponLetGo_OnDropItem, "dropitem");
	RegConsoleCmd("sm_dropweapon", WeaponLetGo_Command, "Drop the robot or Legend weapon in your hands and get your own weapon back");
}

public Action WeaponLetGo_OnDropItem(int client, const char[] command, int argc)
{
	if (!Legends_IsHuman(client) || !WeaponHold_IsOut(client) || TitanLetGo_HasFlag(client))
	{
		return Plugin_Continue;
	}
	WeaponLetGo_Ask(client);
	return Plugin_Handled;
}

public Action WeaponLetGo_Command(int client, int args)
{
	if (Legends_IsHuman(client) && WeaponHold_IsOut(client))
	{
		WeaponLetGo_Ask(client);
	}
	return Plugin_Handled;
}

static void WeaponLetGo_Ask(int client)
{
	s_iLetGoTick[client] = GetGameTickCount();
	RequestFrame(WeaponLetGo_DropFrame, GetClientUserId(client));
}

/**
 * The frame after the key press or command: TF2 is not in the middle of a shot
 * then. Taking a weapon away mid-shot leaves it with no owner and crashes the
 * server in CTFWeaponBase::GetSpreadAngles (as titan-robotweapons).
 */
public void WeaponLetGo_DropFrame(any userId)
{
	int client = GetClientOfUserId(userId);
	if (!WeaponHold_IsOut(client))
	{
		return;
	}
	if (!WeaponHold_LetGo(client))
	{
		Titan_PrintPlain(client, "There is no room for a weapon on the ground right now. Try again in a moment.");
		return;
	}
	Titan_PrintPlain(client, "You dropped the Legend weapon and have your own weapon back.");
}

/** TitanLegends_LetGoNow(client): this plugin answered the player's drop in the last moment. */
public any WeaponLetGo_NativeNow(Handle plugin, int params)
{
	int client = GetNativeCell(1);
	return client > 0 && client <= MaxClients && s_iLetGoTick[client] != 0
		&& GetGameTickCount() - s_iLetGoTick[client] <= 2;
}
