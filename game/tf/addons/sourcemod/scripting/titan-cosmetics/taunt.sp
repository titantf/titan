// titan-cosmetics: the taunt menu and taunt spam protection (legacy
// titan/misc/taunt.sp). `!taunt` opens the player's 8 slots (taunt_slots.sp), and
// from there the list of every taunt. It plays any of them (CTFPlayer::
// PlayTauntSceneFromItem with a temporary tf_wearable_vm, gamedata
// tf2.titan). Taunt commands are rate limited per player by the cvars
// sm_taunt_primary (normal taunts) and sm_taunt_action (action taunts):
// -1 never, 0 no limit, N seconds; sm_taunt_flags lets a team skip them
// (1 RED primary, 2 BLU primary, 4 RED action, 8 BLU action).

#define FLAG_RED_IGNORE_PRIMARY (1 << 0)
#define FLAG_BLU_IGNORE_PRIMARY (1 << 1)
#define FLAG_RED_IGNORE_ACTION  (1 << 2)
#define FLAG_BLU_IGNORE_ACTION  (1 << 3)

ConVar g_cvTauntFlags;
ConVar g_cvTauntDelay;
ConVar g_cvActionTauntDelay;

int g_iLastTauntTime[MAXPLAYERS + 1][2];

/** !pose opened the menus, so !taunt is a list inside the poser and not the other way round. */
bool g_bPoseFirst[MAXPLAYERS + 1];

/** !taunt taunts on this map: started, and refused by the game (one log line at map end). */
static int g_iTauntsPlayed;
static int g_iTauntsRefused;

void Taunt_Init()
{
	LogMessage("titan-cosmetics: menu sweep, lists open on what you wear, respawn effect shown at once, taunts say why not");
	g_cvTauntFlags = CreateConVar("sm_taunt_flags", "0", "Filter flags: 1 RED primary, 2 BLU primary, 4 RED action, 8 BLU action", _, true, 0.0);
	g_cvTauntDelay = CreateConVar("sm_taunt_primary", "2", "Delay after normal taunts (-1 never allow)", _, true, -1.0);
	g_cvActionTauntDelay = CreateConVar("sm_taunt_action", "2", "Delay after action taunts (-1 never allow)", _, true, -1.0);

	RegConsoleCmd("sm_taunt", Command_TauntMenu, "Open your 8 taunt slots, or play a taunt: sm_taunt [slot or name]");
	RegConsoleCmd("sm_taunts", Command_TauntMenu, "Open your 8 taunt slots, or play a taunt: sm_taunt [slot or name]");

	AddCommandListener(Command_InterceptTaunt, "sm_taunt");
	AddCommandListener(Command_InterceptTaunt, "sm_taunts");
	AddCommandListener(Command_InterceptTaunt, "+taunt");
	AddCommandListener(Command_InterceptTaunt, "taunt");
	AddCommandListener(Command_InterceptTaunt, "taunt_by_name");
}

void Taunt_OnMapEnd()
{
	if (g_iTauntsPlayed > 0 || g_iTauntsRefused > 0)
	{
		LogMessage("titan-cosmetics: %d menu taunts played on this map, %d refused by the game", g_iTauntsPlayed, g_iTauntsRefused);
	}
	g_iTauntsPlayed = 0;
	g_iTauntsRefused = 0;
}

/** Stops the command. A chat command says why; TF2's own taunt keys stay quiet, as in the game. */
static Action Taunt_Refuse(int client, const char[] command, const char[] why)
{
	if (StrContains(command, "sm_", false) == 0)
	{
		Cosmetics_Reply(client, why);
	}
	return Plugin_Handled;
}

public Action Command_InterceptTaunt(int client, const char[] command, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Continue;
	}
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	if (weapon > MaxClients && IsValidEntity(weapon) && g_bAttrib
		&& GetEntProp(weapon, Prop_Send, "m_iItemDefinitionIndex") == 589)
	{
		// Eureka Effect teleport taunt: undo a pose speed.
		TF2Attrib_SetByName(client, "gesture speed increase", 1.0);
	}
	if (TF2_IsPlayerInCondition(client, TFCond_Taunting))
	{
		return Taunt_Refuse(client, command, "You are already taunting.");
	}
	int now = GetTime();
	char arg[4];
	GetCmdArg(1, arg, sizeof(arg));
	bool action = StringToInt(arg) > 0;
	int flags = g_cvTauntFlags.IntValue;
	int team = GetClientTeam(client);
	if (flags != 0)
	{
		int ignore;
		if (action)
		{
			ignore = team == 2 ? FLAG_RED_IGNORE_ACTION : FLAG_BLU_IGNORE_ACTION;
		}
		else
		{
			ignore = team == 2 ? FLAG_RED_IGNORE_PRIMARY : FLAG_BLU_IGNORE_PRIMARY;
		}
		if ((team == 2 || team == 3) && (flags & ignore))
		{
			return TauntSlots_Command(client, command, StringToInt(arg));
		}
	}
	int delay = action ? g_cvActionTauntDelay.IntValue : g_cvTauntDelay.IntValue;
	int slot = action ? 1 : 0;
	if (delay == -1)
	{
		return Taunt_Refuse(client, command, "Taunts are off on this server.");
	}
	if (args == 0 && (StrEqual(command, "sm_taunt", false) || StrEqual(command, "sm_taunts", false)))
	{
		// This only opens the slots: the wait is for the taunt picked there.
		return Plugin_Continue;
	}
	if (delay > 0)
	{
		if (g_iLastTauntTime[client][slot] < now)
		{
			g_iLastTauntTime[client][slot] = now + delay;
			return TauntSlots_Command(client, command, StringToInt(arg));
		}
		return Taunt_Refuse(client, command, "Wait a moment before you taunt again.");
	}
	return TauntSlots_Command(client, command, StringToInt(arg));
}

/** `!taunt` opens the slots. `!taunt 3` is slot 3, a number above 8 a TF2 item, anything else a name. */
public Action Command_TauntMenu(int client, int args)
{
	if (!Cosmetics_IsHuman(client))
	{
		return Plugin_Handled;
	}
	g_bPoseFirst[client] = false;
	char typed[16];
	GetCmdArg(1, typed, sizeof(typed));
	int slot = args == 1 ? TauntSlots_Number(typed) : 0;
	if (slot > 0)
	{
		TauntSlots_Use(client, slot);
	}
	else if (typed[0] == '\0')
	{
		TauntSlots_Show(client);
	}
	else if (!(args == 1 && Taunt_PlayById(client, StringToInt(typed))) && !Taunt_Search(client))
	{
		Taunt_Menu(client, 0);
	}
	return Plugin_Handled;
}

/** `!taunt 463`, as with the old tf_tauntem plugin. False: not a taunt of this class. */
static bool Taunt_PlayById(int client, int itemIndex)
{
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	for (int i = 0; i < sizeof(g_iTauntIds); i++)
	{
		if (g_iTauntIds[i] == itemIndex && (g_iTauntClasses[i] == 0 || g_iTauntClasses[i] == cls))
		{
			Taunt_Try(client, itemIndex);
			return true;
		}
	}
	return false;
}

/** Every taunt of the class: "More" of the slots, and "Taunts" of !pose. Back goes there again. */
void Taunt_Menu(int client, int position)
{
	int cls = view_as<int>(TF2_GetPlayerClass(client));
	Menu menu = new Menu(Menu_Taunts);
	Titan_MenuTitle(menu, "Taunts\n \n");
	menu.AddItem("Poses", "» Poses");
	CustomTaunts_AddToMenu(menu, view_as<TFClassType>(cls));
	char id[12];
	for (int i = 0; i < sizeof(g_iTauntIds); i++)
	{
		if (g_iTauntClasses[i] == 0 || g_iTauntClasses[i] == cls)
		{
			IntToString(g_iTauntIds[i], id, sizeof(id));
			menu.AddItem(id, g_sTauntNames[i]);
		}
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, position, MENU_TIME_FOREVER);
}

public int Menu_Taunts(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		if (g_bPoseFirst[client])
		{
			Pose_Menu(client, 0);
		}
		else
		{
			TauntSlots_Show(client);
		}
	}
	else if (action == MenuAction_Select)
	{
		char info[12];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "Poses"))
		{
			Pose_Menu(client, 0);
		}
		else if (!CustomTaunts_OnMenu(client, info))
		{
			Taunt_Try(client, StringToInt(info));
			Taunt_Menu(client, menu.Selection);
		}
	}
	return 0;
}

/** Start a taunt, or say why it did not start. */
void Taunt_Try(int client, int itemIndex)
{
	if (!IsPlayerAlive(client))
	{
		Cosmetics_Reply(client, "You must be alive to taunt.");
	}
	else if (!Taunt_Execute(client, itemIndex))
	{
		Cosmetics_Reply(client, "That taunt can't start right now.");
	}
}

/**
 * Legacy ExecuteTaunt: play a taunt item's scene without owning the item.
 * The item is a temporary tf_wearable_vm whose CEconItemView only carries the
 * taunt's definition index; it is never equipped. Plain SourceMod, no
 * TF2Items: that extension is not in the pinned runtime, and with it missing
 * every !taunt entry silently did nothing (found by the live tests).
 * True when the taunt started.
 */
bool Taunt_Execute(int client, int itemIndex)
{
	if (g_hSDKPlayTauntSceneFromItem == null || !IsPlayerAlive(client))
	{
		return false;
	}
	int entity = CreateEntityByName("tf_wearable_vm");
	if (entity <= MaxClients || !IsValidEntity(entity))
	{
		return false;
	}
	SetEntProp(entity, Prop_Send, "m_iItemDefinitionIndex", itemIndex);
	SetEntProp(entity, Prop_Send, "m_bInitialized", 1);
	SetEntProp(entity, Prop_Send, "m_iEntityQuality", 6);
	SetEntProp(entity, Prop_Send, "m_iEntityLevel", 1);
	DispatchSpawn(entity);
	Address econItemView = GetEntityAddress(entity) + view_as<Address>(FindSendPropInfo("CTFWearable", "m_Item"));
	bool played = SDKCall(g_hSDKPlayTauntSceneFromItem, client, econItemView);
	if (played)
	{
		g_iTauntsPlayed++;
	}
	else
	{
		g_iTauntsRefused++;
	}
	RemoveEntity(entity);
	return played;
}
