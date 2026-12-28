// titan-consumables: Change Class (titantf/titan#271). Mainly for MvM: switch
// class in the middle of a wave without dying and waiting for the respawn.
// The player picks the new class from a menu, the class is set directly
// (#1700: `joinclass` was refused in a running wave and by class limits) and the
// player respawns on the spot at once, facing the same way, with the share of
// health they had (no free heal). The consume is sent only after the player is
// the new class, so a change that does not work never spends the item. TF2 gives no cash back on a class change, so in MvM
// titan-mvm refunds the upgrades in full first (autoupgrade-refund.sp, #1327);
// auto-upgrade then buys the new class's plan at the respawn.
// Refused (not spent) while dead, off RED/BLU, while a Space Warp is under way,
// and outside normal servers and MvM (boss modes, Dodgeball, Jailbreak, Prop
// Hunt, Deathrun and Super Zombie Fortress (#3734) keep their own class rules: Slots_ModeAllows), and in
// modes that pick the class themselves (#3740): the respawn would give the old class back. The same for the
// Hidden in The Hidden, where nobody else can pick Spy (#3847).
//
// One menu (#1700): a vote or another menu that opens over the class menu closes
// it, so the class menu comes back when that one is gone. A key press right after
// the class menu opened was meant for the other menu and picks nothing.
//
// Log lines: "Change Class: <player> changed from ... in place (round state <n>)", n is
// 4 in a running wave and 10 between waves (RoundState), and in logs/titan-consumables.log
// "menu kept reason=closed|timeout|no_display|interrupted|early_key|not_back|failed": not spent.

// Of titan-mvm (autoupgrade-refund.sp), optional: the cash given back, -1 when nothing was done.
native int TitanMvm_RefundUpgrades(int client);

static const char s_sClassNames[10][] = { "", "scout", "sniper", "soldier", "demoman", "medic", "heavyweapons", "pyro", "spy", "engineer" };
static const char s_sClassTitles[10][] = { "", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

#define CLASSSWAP_MENU_SECONDS 30
#define CLASSSWAP_KEY_WAIT 1.5        // seconds a new class menu takes no pick
#define CLASSSWAP_KEY_WAIT_AGAIN 0.5  // the same after a key press that came too early
#define CLASSSWAP_BACK_TICK 0.5       // how often to look if the other menu is gone
#define CLASSSWAP_BACK_SECONDS 60.0   // how long the class menu waits for that

static float s_fPickFrom[MAXPLAYERS + 1]; // GetGameTime() from which the menu takes a pick
static int s_iMenuRound[MAXPLAYERS + 1];  // goes up with every class menu: a wait for an older one stops
static int s_iOpening;                    // the player whose class menu opens right now
static int s_iChanged;                    // the player who changed class and pays for it right now

/** The class of a menu choice, TFClass_Unknown when it is none. */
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
	if (Gamemode_PicksClass())
	{
		Titan_PrintPlain(client, "\x07FF4040This game mode picks your class. The item was not consumed.");
	}
	else if (Gamemode_RefusesClass(client))
	{
		Titan_PrintPlain(client, "\x07FF4040The Hidden cannot change class. The item was not consumed.");
	}
	else if (!IsPlayerAlive(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You can change class for free while dead. The item was not consumed.");
	}
	else if (team != view_as<int>(TFTeam_Red) && team != view_as<int>(TFTeam_Blue))
	{
		Titan_PrintPlain(client, "\x07FF4040Join a team first. The item was not consumed.");
	}
	else if (Gamemode_IsMvM() && Titan_HumansOnBlu())
	{
		// TitanMvm_RefundUpgrades and auto-upgrade work on RED only: the upgrades of the old class would stay.
		Titan_PrintPlain(client, "\x07FF4040Change Class does not work yet while the players are on BLU. The item was not consumed.");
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

/** The class menu (every class but the current one); it takes a pick after `wait` seconds. */
void ClassSwap_Choose(int client, int slot, float wait = CLASSSWAP_KEY_WAIT)
{
	Menu menu = new Menu(ClassSwap_MenuHandler);
	Titan_MenuTitle(menu, "Change Class: pick your new class");
	int current = view_as<int>(TF2_GetPlayerClass(client));
	char info[32];
	for (int i = 1; i < sizeof(s_sClassNames); i++)
	{
		if (i != current && !Gamemode_RefusesClass(client, view_as<TFClassType>(i)))
		{
			Format(info, sizeof(info), "%d|%s", slot, s_sClassNames[i]);
			menu.AddItem(info, s_sClassTitles[i]);
		}
	}
	s_fPickFrom[client] = GetGameTime() + wait;
	s_iMenuRound[client]++;
	s_iOpening = client; // an older class menu that this one closes stays closed
	menu.Display(client, CLASSSWAP_MENU_SECONDS);
	s_iOpening = 0;
}

public int ClassSwap_MenuHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[32];
		menu.GetItem(param, info, sizeof(info));
		int sep = FindCharInString(info, '|');
		int slot = StringToInt(info);
		TFClassType wanted = sep == -1 ? TFClass_Unknown : ClassSwap_Parse(info[sep + 1]);
		if (wanted == TFClass_Unknown)
		{
			Titan_PrintPlain(client, "\x07FF4040That class can no longer be picked. The item was not consumed.");
		}
		else if (GetGameTime() < s_fPickFrom[client])
		{
			ClassSwap_Kept(client, "early_key", "That key press came right as the class menu opened, so it picked nothing. Pick your class now.");
			ClassSwap_Choose(client, slot, CLASSSWAP_KEY_WAIT_AGAIN);
		}
		else if (wanted == TF2_GetPlayerClass(client))
		{
			Titan_PrintPlain(client, "\x07FF4040You already are that class. The item was not consumed.");
		}
		else if (Slots_StillUsable(client, slot, CLASSSWAP_FUNCTION))
		{
			ClassSwap_Use(client, slot, wanted);
		}
	}
	else if (action == MenuAction_Cancel)
	{
		ClassSwap_OnCancel(menu, client, param);
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

/** The class menu went away without a pick: the item is kept, and the player is told. */
static void ClassSwap_OnCancel(Menu menu, int client, int reason)
{
	if (reason == MenuCancel_Disconnected || client == s_iOpening || !Cons_IsHuman(client))
	{
		return;
	}
	if (reason != MenuCancel_Interrupted)
	{
		ClassSwap_Kept(client, reason == MenuCancel_Timeout ? "timeout" : (reason == MenuCancel_NoDisplay ? "no_display" : "closed"),
			"No class was picked. The item was not consumed.");
		return;
	}
	char info[32];
	menu.GetItem(0, info, sizeof(info));
	ClassSwap_Kept(client, "interrupted", "Another menu opened over the class menu. The class menu comes back after it; the item was not consumed.");
	DataPack pack;
	CreateDataTimer(CLASSSWAP_BACK_TICK, Timer_ClassSwapBack, pack, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(StringToInt(info)); // the slot
	pack.WriteCell(s_iMenuRound[client]);
	pack.WriteFloat(GetGameTime() + CLASSSWAP_BACK_SECONDS);
}

/** Show the class menu again once the menu that closed it is gone. */
public Action Timer_ClassSwapBack(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int slot = pack.ReadCell();
	int menuRound = pack.ReadCell();
	float until = pack.ReadFloat();
	if (!Cons_IsHuman(client) || menuRound != s_iMenuRound[client])
	{
		return Plugin_Stop; // left, or used the item again
	}
	if (GetClientMenu(client) != MenuSource_None)
	{
		if (GetGameTime() < until)
		{
			return Plugin_Continue;
		}
		ClassSwap_Kept(client, "not_back", "The class menu is closed because another menu stayed open. The item was not consumed.");
		return Plugin_Stop;
	}
	if (Slots_StillUsable(client, slot, CLASSSWAP_FUNCTION))
	{
		ClassSwap_Choose(client, slot);
	}
	return Plugin_Stop;
}

/** Nothing was spent: tell the player and write it to logs/titan-consumables.log. */
static void ClassSwap_Kept(int client, const char[] reason, const char[] message)
{
	Titan_PrintPlain(client, "\x07FF4040%s", message);
	char what[64];
	Format(what, sizeof(what), "menu kept reason=%s", reason);
	Cons_Log(client, CLASSSWAP_FUNCTION, what);
}

/** The picked class: change first, then the consume. */
static void ClassSwap_Use(int client, int slot, TFClassType wanted)
{
	if (g_bApi && !ClassSwap_Change(client, wanted))
	{
		ClassSwap_Kept(client, "failed", "Your class could not be changed. The item was not consumed.");
		return;
	}
	s_iChanged = client; // without titan-api nothing changed, and Slots_Emit refuses
	Slots_Emit(client, slot, 0, s_sClassNames[view_as<int>(wanted)]);
	s_iChanged = 0;
}

/** The effect of the consume: it already ran (ClassSwap_Use). False = refund, for a consume without its change. */
bool ClassSwap_Apply(int client)
{
	return client == s_iChanged;
}

/** Set the class and respawn the player where they stood. False when they did not become it. */
static bool ClassSwap_Change(int client, TFClassType wanted)
{
	TFClassType before = TF2_GetPlayerClass(client);
	float pos[3], angles[3];
	GetClientAbsOrigin(client, pos);
	GetClientEyeAngles(client, angles);
	int maxHealth = GetEntProp(client, Prop_Data, "m_iMaxHealth");
	float share = maxHealth > 0 ? float(GetClientHealth(client)) / float(maxHealth) : 1.0;
	// While the player still is the old class, and before the respawn puts upgrades on.
	int refund = ClassSwap_Refund(client);
	// Only the wanted class, not the current one: the respawn sees the difference and does the
	// game's own class change (an Engineer's buildings and a Demoman's stickies go).
	SetEntProp(client, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(wanted));
	Event event = CreateEvent("player_changeclass"); // as `joinclass` does, other plugins listen
	if (event != null)
	{
		event.SetInt("userid", GetClientUserId(client));
		event.SetInt("class", view_as<int>(wanted));
		event.Fire();
	}
	TF2_RespawnPlayer(client);
	if (refund > 0)
	{
		Titan_PrintPlain(client, "Your upgrades were refunded in full: \x07FFD700+$%d\x01.", refund);
	}
	if (IsPlayerAlive(client))
	{
		DataPack pack = new DataPack();
		pack.WriteCell(GetClientUserId(client));
		pack.WriteFloatArray(pos, 3);
		pack.WriteFloatArray(angles, 3);
		pack.WriteFloat(share > 1.0 ? 1.0 : share);
		RequestFrame(ClassSwap_Place, pack);
	}
	if (!IsPlayerAlive(client) || TF2_GetPlayerClass(client) != wanted)
	{
		LogError("Change Class: %L did not become %s (alive %d, class %d)", client, s_sClassTitles[view_as<int>(wanted)],
			IsPlayerAlive(client), TF2_GetPlayerClass(client));
		SetEntProp(client, Prop_Send, "m_iDesiredPlayerClass", view_as<int>(before));
		return false;
	}
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used a \x0700B3B3Change Class\x01: %s \x01to \x07FFD700%s\x01 on the spot!", name,
		s_sClassTitles[view_as<int>(before)], s_sClassTitles[view_as<int>(wanted)]);
	LogMessage("Change Class: %L changed from %s to %s in place (round state %d)", client,
		s_sClassTitles[view_as<int>(before)], s_sClassTitles[view_as<int>(wanted)], GameRules_GetRoundState());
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
