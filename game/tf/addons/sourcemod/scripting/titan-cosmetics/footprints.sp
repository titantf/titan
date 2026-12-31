// titan-cosmetics: footprints (titantf/titan#1494), the `footprints` setting of the account.
// Replaces the footprints plugin (1.16, no source): !footprints and !footsteps open this menu,
// and one frame after each spawn, when that plugin has set its own saved value, the account's
// choice goes over it. The numbers below are that plugin's, in the order of FOOTPRINTS in
// packages/contracts/src/player-setting-types.ts. Random picks another one at each spawn.

#define FOOTPRINTS_ATTRIBUTE "SPELL: set Halloween footstep type"

static const float s_flFootprints[] = {
	0.0,        // Off
	1.0,        // Team Based
	7777.0,     // Blue
	933333.0,   // Light Blue
	8421376.0,  // Yellow
	4552221.0,  // Corrupted Green
	3100495.0,  // Dark Green
	51234123.0, // Lime
	5322826.0,  // Brown
	8355220.0,  // Oak Tree Brown
	13595446.0, // Flames
	8208497.0,  // Cream
	41234123.0, // Pink
	300000.0,   // Satan's Blue
	2.0,        // Purple
	3.0,        // 4 8 15 16 23 42
	83552.0,    // Ghost In The Machine
	9335510.0   // Holy Flame
};

/** The option after the last number: another one at each spawn. */
#define FOOTPRINTS_RANDOM sizeof(s_flFootprints)

/** The setting in use on this player, -1 before the first spawn with their account data. */
static int s_iFootprints[MAXPLAYERS + 1] = { -1, ... };

void Footprints_Init()
{
	RegConsoleCmd("sm_footprints", Command_Footprints, "Pick the footprints you leave behind");
	RegConsoleCmd("sm_footsteps", Command_Footprints, "Pick the footprints you leave behind");
	AddCommandListener(Listener_Footprints, "sm_footprints");
	AddCommandListener(Listener_Footprints, "sm_footsteps");
}

void Footprints_Reset(int client)
{
	s_iFootprints[client] = -1;
}

/** The old plugin's saved choice as an option of the setting, 0 when there is none. */
int Footprints_Old(int client)
{
	char value[16];
	if (Choices_GetOld(client, Old_FootprintsRandom, value, sizeof(value)) && StringToInt(value) == 1)
	{
		return FOOTPRINTS_RANDOM;
	}
	if (Choices_GetOld(client, Old_Footprints, value, sizeof(value)))
	{
		float saved = StringToFloat(value);
		for (int i = 1; i < sizeof(s_flFootprints); i++)
		{
			if (s_flFootprints[i] == saved)
			{
				return i;
			}
		}
	}
	return 0;
}

/** Puts the account's choice on a living player. */
void Footprints_Apply(int client)
{
	int choice;
	if (!g_bAttrib || !IsPlayerAlive(client) || !Choices_Get(client, FOOTPRINTS_KEY, choice))
	{
		return;
	}
	s_iFootprints[client] = choice;
	if (choice == FOOTPRINTS_RANDOM)
	{
		choice = GetRandomInt(1, sizeof(s_flFootprints) - 1);
	}
	if (choice > 0 && choice < sizeof(s_flFootprints))
	{
		TF2Attrib_SetByName(client, FOOTPRINTS_ATTRIBUTE, s_flFootprints[choice]);
	}
	else
	{
		TF2Attrib_RemoveByName(client, FOOTPRINTS_ATTRIBUTE);
	}
}

/** A choice changed since the last spawn (!settings or the website), or known only after it (#4741), shows at once. */
void Footprints_Update(int client)
{
	int choice;
	// Settings can arrive while the player still loads the next map: not in the game yet.
	if (IsClientInGame(client) && Choices_Get(client, FOOTPRINTS_KEY, choice) && choice != s_iFootprints[client])
	{
		Footprints_Apply(client);
	}
}

public Action Listener_Footprints(int client, const char[] command, int args)
{
	if (!Choices_TakesOver(client, FOOTPRINTS_KEY))
	{
		return Plugin_Continue;
	}
	Choices_Menu(client, FOOTPRINTS_KEY, Menu_Footprints);
	return Plugin_Stop;
}

public Action Command_Footprints(int client, int args)
{
	Choices_Wait(client, "footprints.smx", Footprints_Ready, Footprints_Open);
	return Plugin_Handled;
}

static bool Footprints_Ready(int client)
{
	return Choices_TakesOver(client, FOOTPRINTS_KEY);
}

static void Footprints_Open(int client, any data)
{
	Choices_Menu(client, FOOTPRINTS_KEY, Menu_Footprints);
}

public int Menu_Footprints(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_settings");
	}
	else if (action == MenuAction_Select && g_bApi)
	{
		TitanAPI_SetSetting(client, FOOTPRINTS_KEY, Choices_Picked(menu, item));
		Footprints_Apply(client);
		Choices_Menu(client, FOOTPRINTS_KEY, Menu_Footprints, menu.Selection);
	}
	return 0;
}
