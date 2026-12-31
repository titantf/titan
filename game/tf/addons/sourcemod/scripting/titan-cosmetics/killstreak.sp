// titan-cosmetics: the killstreak a player spawns with, and the sheen and killstreaker on
// their weapons (titantf/titan#416): the settings `killstreakAmount`, `killstreakSheen` and
// `killstreakEffect` of the account. Replaces two old plugins without a source:
//
//   killstreak 1.8  !ks turns it on (10) or off, !ks <n> sets it, !ks 0 is off
//   sheens 1.1      !sheen: that plugin forgot the choice at each map change
//
// The old killstreak plugin still sets its own saved amount at each spawn, so ours goes on one
// frame later. The sheen and killstreaker are attributes of each weapon, put on whenever TF2
// hands out the items; a weapon that has a higher killstreak tier of its own keeps the tier.
// A weapon of a TF2 loadout with a killstreak keeps all three as chosen on titan.tf (#1726).

#define KILLSTREAK_MAX 100
#define KILLSTREAK_ON 10
/** Plain `!ks`: off when it is on, on when it is off. */
#define KILLSTREAK_SWITCH -1
#define KILLSTREAK_SLOTS 6

#define ATTR_KILLSTREAK_EFFECT 2013
#define ATTR_KILLSTREAK_SHEEN 2014
#define ATTR_KILLSTREAK_TIER 2025
/** The game's number of a killstreaker is this much more than the setting's. */
#define KILLSTREAK_EFFECT_BASE 2001

/** What is in use on this player: the amount (-1 before the first spawn with their account data), and sheen * 8 + effect. */
static int s_iKillstreak[MAXPLAYERS + 1] = { -1, ... };
static int s_iSheen[MAXPLAYERS + 1];
/** The weapon (entity reference) in each slot whose tier we raised. */
static int s_iTierRef[MAXPLAYERS + 1][KILLSTREAK_SLOTS];

void Killstreak_Init()
{
	RegConsoleCmd("sm_ks", Command_Killstreak, "Set the killstreak you spawn with: <number 0-100>");
	RegConsoleCmd("sm_sheen", Command_Sheen, "Pick your killstreak sheen and killstreaker");
	RegConsoleCmd("sm_sheens", Command_Sheen, "Pick your killstreak sheen and killstreaker");
	AddCommandListener(Listener_Killstreak, "sm_ks");
	AddCommandListener(Listener_Sheen, "sm_sheen");
	AddCommandListener(Listener_Sheen, "sm_sheens");
}

void Killstreak_Reset(int client)
{
	s_iKillstreak[client] = -1;
	s_iSheen[client] = 0;
}

static int Killstreak_Clamp(int amount)
{
	if (amount < 0)
	{
		return 0;
	}
	return amount > KILLSTREAK_MAX ? KILLSTREAK_MAX : amount;
}

/** The old plugin's saved amount, 0 when it was off. */
int Killstreak_Old(int client)
{
	char value[16];
	if (!Choices_GetOld(client, Old_Killstreak, value, sizeof(value)) || !StrEqual(value, "true"))
	{
		return 0;
	}
	Choices_GetOld(client, Old_KillstreakAmount, value, sizeof(value));
	return Killstreak_Clamp(StringToInt(value));
}

/** One frame after a spawn: the account's amount over the one the old plugin set. */
void Killstreak_OnSpawn(int client)
{
	int amount;
	if (!Choices_Get(client, KILLSTREAK_KEY, amount))
	{
		return;
	}
	s_iKillstreak[client] = amount;
	if (amount > 0 || Killstreak_Old(client) > 0)
	{
		SetEntProp(client, Prop_Send, "m_nStreaks", Killstreak_Clamp(amount));
	}
}

/** Choices changed since the last spawn (a command, !settings or the website) show at once. */
void Killstreak_Update(int client)
{
	int amount;
	// Settings can arrive while the player still loads the next map: not in the game yet.
	if (!IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Choices_Get(client, KILLSTREAK_KEY, amount) && amount != s_iKillstreak[client])
	{
		// The first amount came after the spawn (#4741): kills made since then are not taken away.
		bool late = s_iKillstreak[client] == -1;
		s_iKillstreak[client] = amount;
		if (!late || Killstreak_Clamp(amount) > GetEntProp(client, Prop_Send, "m_nStreaks"))
		{
			SetEntProp(client, Prop_Send, "m_nStreaks", Killstreak_Clamp(amount));
		}
	}
	if (Killstreak_SheenOf(client) != s_iSheen[client])
	{
		Killstreak_ApplySheen(client);
	}
}

/* ------------------------------ sheen, effect ------------------------------ */

static int Killstreak_SheenOf(int client)
{
	int sheen, effect;
	Choices_Get(client, "killstreakSheen", sheen);
	Choices_Get(client, "killstreakEffect", effect);
	return (sheen & 7) * 8 + (effect & 7);
}

/** The killstreak tier the weapon has already, from its item or from another plugin. */
static int Killstreak_TierOf(int weapon)
{
	float tier = 0.0;
	Address own = TF2Attrib_GetByDefIndex(weapon, ATTR_KILLSTREAK_TIER);
	if (own != Address_Null)
	{
		tier = TF2Attrib_GetValue(own);
	}
	int ids[16];
	float values[16];
	int count = TF2Attrib_GetSOCAttribs(weapon, ids, values);
	for (int i = 0; i < count && i < sizeof(ids); i++)
	{
		if (ids[i] == ATTR_KILLSTREAK_TIER && values[i] > tier)
		{
			tier = values[i];
		}
	}
	return RoundToNearest(tier);
}

/** After TF2 handed out the items, and after a change. Weapons are left alone while nothing is picked. */
void Killstreak_ApplySheen(int client)
{
	int chosen = Killstreak_SheenOf(client);
	int before = s_iSheen[client];
	s_iSheen[client] = chosen;
	if (!g_bAttrib || !IsPlayerAlive(client) || (chosen == 0 && before == 0))
	{
		return;
	}
	int sheen = chosen / 8;
	int effect = chosen % 8;
	int tier = effect > 0 ? 3 : 2;
	for (int slot = 0; slot < KILLSTREAK_SLOTS; slot++)
	{
		int weapon = GetPlayerWeaponSlot(client, slot);
		if (weapon == -1 || TitanTf2Loadout_KeepsKillstreak(client, weapon))
		{
			continue;
		}
		int ref = EntIndexToEntRef(weapon);
		if (s_iTierRef[client][slot] == ref && chosen == 0)
		{
			TF2Attrib_RemoveByDefIndex(weapon, ATTR_KILLSTREAK_TIER);
			s_iTierRef[client][slot] = 0;
		}
		else if (chosen != 0 && Killstreak_TierOf(weapon) < tier)
		{
			s_iTierRef[client][slot] = ref;
			TF2Attrib_SetByDefIndex(weapon, ATTR_KILLSTREAK_TIER, float(tier));
		}
		if (sheen > 0)
		{
			TF2Attrib_SetByDefIndex(weapon, ATTR_KILLSTREAK_SHEEN, float(sheen));
		}
		else if (before / 8 > 0)
		{
			TF2Attrib_RemoveByDefIndex(weapon, ATTR_KILLSTREAK_SHEEN);
		}
		if (effect > 0)
		{
			TF2Attrib_SetByDefIndex(weapon, ATTR_KILLSTREAK_EFFECT, float(KILLSTREAK_EFFECT_BASE + effect));
		}
		else if (before % 8 > 0)
		{
			TF2Attrib_RemoveByDefIndex(weapon, ATTR_KILLSTREAK_EFFECT);
		}
	}
}

/* --------------------------------- commands -------------------------------- */

/** What was typed after !ks: a number, "on", "off" or nothing. False when it is something else, after an example. */
static bool Killstreak_Arg(int client, int args, int &wanted)
{
	wanted = KILLSTREAK_SWITCH;
	if (args == 0)
	{
		return true;
	}
	char text[12];
	GetCmdArg(1, text, sizeof(text));
	if (StrEqual(text, "on", false))
	{
		wanted = KILLSTREAK_ON;
		return true;
	}
	if (StrEqual(text, "off", false))
	{
		wanted = 0;
		return true;
	}
	int amount;
	if (text[0] == '\0' || StringToIntEx(text, amount) != strlen(text))
	{
		Cosmetics_Reply(client, "Type a number from 0 to %d, for example !ks 10. !ks 0 turns it off.", KILLSTREAK_MAX);
		return false;
	}
	wanted = Killstreak_Clamp(amount);
	return true;
}

public Action Listener_Killstreak(int client, const char[] command, int args)
{
	if (!Choices_TakesOver(client, KILLSTREAK_KEY))
	{
		return Plugin_Continue;
	}
	int wanted;
	if (Killstreak_Arg(client, args, wanted))
	{
		Killstreak_Save(client, wanted);
	}
	return Plugin_Stop;
}

static bool Killstreak_Ready(int client)
{
	return Choices_TakesOver(client, KILLSTREAK_KEY);
}

/** KILLSTREAK_SWITCH: off when it is on, on when it is off. */
static void Killstreak_Save(int client, any wanted)
{
	int amount = wanted;
	if (amount == KILLSTREAK_SWITCH)
	{
		Choices_Get(client, KILLSTREAK_KEY, amount);
		amount = amount > 0 ? 0 : KILLSTREAK_ON;
	}
	TitanAPI_SetSetting(client, KILLSTREAK_KEY, amount);
	Killstreak_Update(client);
	if (amount > 0)
	{
		Cosmetics_Reply(client, "You now spawn with a killstreak of %d on every titan.tf server.", amount);
	}
	else
	{
		Cosmetics_Reply(client, "You no longer spawn with a killstreak.");
	}
}

public Action Command_Killstreak(int client, int args)
{
	int wanted;
	if (Killstreak_Arg(client, args, wanted))
	{
		Choices_Wait(client, "killstreak.smx", Killstreak_Ready, Killstreak_Save, wanted);
	}
	return Plugin_Handled;
}

/** `sm_sheen sheen` and `sm_sheen effect` (from !settings) open that list at once. */
public Action Listener_Sheen(int client, const char[] command, int args)
{
	if (!Choices_TakesOver(client, "killstreakSheen"))
	{
		return Plugin_Continue;
	}
	Sheen_Open(client, Sheen_Arg());
	return Plugin_Stop;
}

/** The first letter of the list asked for: 's'heen, 'e'ffect, anything else is the menu with both. */
static int Sheen_Arg()
{
	char which[8];
	GetCmdArg(1, which, sizeof(which));
	if (StrEqual(which, "sheen") || StrEqual(which, "effect"))
	{
		return which[0];
	}
	return 0;
}

static bool Sheen_Ready(int client)
{
	return Choices_TakesOver(client, "killstreakSheen");
}

static void Sheen_Open(int client, any which)
{
	switch (which)
	{
		case 's': Choices_Menu(client, "killstreakSheen", Menu_Sheen);
		case 'e': Choices_Menu(client, "killstreakEffect", Menu_Effect);
		default: Killstreak_Menu(client);
	}
}

public Action Command_Sheen(int client, int args)
{
	Choices_Wait(client, "sheens.smx", Sheen_Ready, Sheen_Open, Sheen_Arg());
	return Plugin_Handled;
}

static void Killstreak_AddRow(Menu menu, int client, const char[] key)
{
	int value;
	int def = TitanSettings_Find(key);
	Choices_Get(client, key, value);
	int row = TitanSettings_OptionRow(def, value);
	char name[64], text[112];
	TitanMenu_Fit(name, sizeof(name), g_TitanSettingOptions[row == -1 ? g_TitanSettings[def].firstOption : row].label,
		TITAN_MENU_WIDTH - 3 - strlen(g_TitanSettings[def].label));
	Format(text, sizeof(text), "[%s] %s", name, g_TitanSettings[def].label);
	menu.AddItem(key, text);
}

static void Killstreak_Menu(int client)
{
	Menu menu = new Menu(Menu_Killstreak, MENU_ACTIONS_DEFAULT | MenuAction_Cancel);
	Titan_MenuTitle(menu, "Killstreaks\n \n");
	Killstreak_AddRow(menu, client, "killstreakSheen");
	Killstreak_AddRow(menu, client, "killstreakEffect");
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_Killstreak(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_settings");
	}
	else if (action == MenuAction_Select)
	{
		if (item == 0)
		{
			Choices_Menu(client, "killstreakSheen", Menu_Sheen);
		}
		else
		{
			Choices_Menu(client, "killstreakEffect", Menu_Effect);
		}
	}
	return 0;
}

static void Killstreak_OnPick(Menu menu, MenuAction action, int client, int item, const char[] key, MenuHandler handler)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		Killstreak_Menu(client);
	}
	else if (action == MenuAction_Select && g_bApi)
	{
		TitanAPI_SetSetting(client, key, Choices_Picked(menu, item));
		Killstreak_ApplySheen(client);
		Choices_Menu(client, key, handler, menu.Selection);
	}
}

public int Menu_Sheen(Menu menu, MenuAction action, int client, int item)
{
	Killstreak_OnPick(menu, action, client, item, "killstreakSheen", Menu_Sheen);
	return 0;
}

public int Menu_Effect(Menu menu, MenuAction action, int client, int item)
{
	Killstreak_OnPick(menu, action, client, item, "killstreakEffect", Menu_Effect);
	return 0;
}
