// titan-consumables: Change Class (titantf/titan#271). Mainly for MvM: switch
// class in the middle of a wave without dying and waiting for the respawn.
// The player picks the new class from a menu before the consume (like the Map
// Ballot), then the game's own class change runs (`joinclass`) and the player
// respawns on the spot at once, facing the same way, with the share of health
// they had (no free heal). TF2 gives no cash back on a class change, so in MvM
// titan-mvm refunds the upgrades in full first (autoupgrade-refund.sp, #1327);
// auto-upgrade then buys the new class's plan at the respawn.
// Refused (not spent) while dead, off RED/BLU, while a Space Warp is under way,
// and outside normal servers and MvM (boss modes, Dodgeball, Jailbreak, Prop
// Hunt and Deathrun keep their own class rules: Slots_ModeAllows).

// Of titan-mvm (autoupgrade-refund.sp), optional: the cash given back, -1 when nothing was done.
native int TitanMvm_RefundUpgrades(int client);

static const char s_sClassNames[10][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavyweapons", "pyro", "spy", "engineer" };
static const char s_sClassTitles[10][] = { "", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

/** The class of a menu choice (the `joinclass` name), TFClass_Unknown when it is none. */
static TFClassType ClassSwap_Parse(const char[] choice)
{
	for (int i = 1; i < sizeof(s_sClassNames); i++)
	{
		if (StrEqual(choice, s_sClassNames[i]))
		{
			return view_as<TFClassType>(i);
		}
	}
	return TFClass_Unknown;
}

/** Refusals before the menu: the Change Class is not spent. */
bool ClassSwap_CheckUsable(int client)
{
	int team = GetClientTeam(client);
	if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You can change class for free while dead. The item was not consumed.");
	}
	else if (team != view_as<int>(TFTeam_Red) && team != view_as<int>(TFTeam_Blue))
	{
		Titan_PrintPlain(client, "\x07FF4040Join a team first. The item was not consumed.");
	}
	else if (Gamemode_IsMvM() && team != view_as<int>(TFTeam_Red))
	{
		Titan_PrintPlain(client, "\x07FF4040In MvM this item works on RED only. The item was not consumed.");
	}
	else if (Player_IsTeleporting(client))
	{
		Titan_PrintPlain(client, "\x07FF4040Wait until your Space Warp is over. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** The class menu (every class but the current one); the pick is the consume's choice. */
void ClassSwap_Choose(int client, int slot)
{
	Menu menu = new Menu(ClassSwap_MenuHandler);
	Titan_MenuTitle(menu, "Change Class: pick your new class");
	int current = view_as<int>(TF2_GetPlayerClass(client));
	char info[32];
	for (int i = 1; i < sizeof(s_sClassNames); i++)
	{
		if (i != current)
		{
			Format(info, sizeof(info), "%d|%s", slot, s_sClassNames[i]);
			menu.AddItem(info, s_sClassTitles[i]);
		}
	}
	menu.Display(client, 30);
}

public int ClassSwap_MenuHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		int sep = FindCharInString(info, '|');
		int slot = StringToInt(info);
		if (sep == -1 || ClassSwap_Parse(info[sep + 1]) == TFClass_Unknown)
		{
			Titan_PrintPlain(client, "\x07FF4040That class can no longer be picked. The item was not consumed.");
		}
		else if (ClassSwap_Parse(info[sep + 1]) == TF2_GetPlayerClass(client))
		{
			Titan_PrintPlain(client, "\x07FF4040You already are that class. The item was not consumed.");
		}
		else if (Slots_StillUsable(client, slot, CLASSSWAP_FUNCTION))
		{
			Slots_Emit(client, slot, 0, info[sep + 1]);
		}
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** Applied consume: the new class, respawned where the player stood. False = refund. */
bool ClassSwap_Apply(int client, const char[] choice)
{
	TFClassType wanted = ClassSwap_Parse(choice);
	TFClassType before = TF2_GetPlayerClass(client);
	int team = GetClientTeam(client);
	if (wanted == TFClass_Unknown || wanted == before || !IsPlayerAlive(client)
		|| (team != view_as<int>(TFTeam_Red) && team != view_as<int>(TFTeam_Blue)) || Player_IsTeleporting(client))
	{
		return false;
	}
	float pos[3], angles[3];
	GetClientAbsOrigin(client, pos);
	GetClientEyeAngles(client, angles);
	int maxHealth = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	float share = maxHealth > 0 ? float(GetClientHealth(client)) / float(maxHealth) : 1.0;
	// The game's own class change: class limits apply.
	FakeClientCommand(client, "joinclass %s", s_sClassNames[view_as<int>(wanted)]);
	if (TF2_GetPlayerClass(client) != wanted && GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass") != view_as<int>(wanted))
	{
		Titan_PrintPlain(client, "\x07FF4040The server did not allow that class right now (class limit?).");
		return false;
	}
	// Only once the change is certain, and before the respawn puts upgrades on.
	int refund = ClassSwap_Refund(client);
	TF2_RespawnPlayer(client);
	if (!IsPlayerAlive(client) || TF2_GetPlayerClass(client) != wanted)
	{
		return false;
	}
	if (refund > 0)
	{
		Titan_PrintPlain(client, "Your upgrades were refunded in full: \x07FFD700+$%d\x01.", refund);
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteFloatArray(pos, 3);
	pack.WriteFloatArray(angles, 3);
	pack.WriteFloat(share > 1.0 ? 1.0 : share);
	RequestFrame(ClassSwap_Place, pack);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used a \x0700B3B3Change Class\x01: %s \x01to \x07FFD700%s\x01 on the spot!", name,
		s_sClassTitles[view_as<int>(before)], s_sClassTitles[view_as<int>(wanted)]);
	LogMessage("Change Class: %L changed from %s to %s in place", client, s_sClassTitles[view_as<int>(before)], s_sClassTitles[view_as<int>(wanted)]);
	return true;
}

/** MvM: the cash of every upgrade back, once. 0 outside MvM, without titan-mvm or with nothing bought. */
static int ClassSwap_Refund(int client)
{
	if (!Gamemode_IsMvM() || GetFeatureStatus(FeatureType_Native, "TitanMvm_RefundUpgrades") != FeatureStatus_Available)
	{
		return 0;
	}
	int refund = TitanMvm_RefundUpgrades(client);
	return refund > 0 ? refund : 0;
}

/** Next frame after the respawn: back where the player stood, with their share of health. */
public void ClassSwap_Place(DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	float pos[3], angles[3];
	pack.ReadFloatArray(pos, 3);
	pack.ReadFloatArray(angles, 3);
	float share = pack.ReadFloat();
	delete pack;
	if (client == 0 || !IsPlayerAlive(client))
	{
		return;
	}
	angles[0] = 0.0;
	angles[2] = 0.0;
	float still[3];
	TeleportEntity(client, pos, angles, still);
	// The spawn set the new class's max health: read it now.
	int maxHealth = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	int health = RoundToCeil(float(maxHealth) * share);
	SetEntityHealth(client, health < 1 ? 1 : health);
}
