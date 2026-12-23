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

#define KILLSTREAK_MAX 100
#define KILLSTREAK_ON 10
#define KILLSTREAK_SLOTS 6

#define ATTR_KILLSTREAK_EFFECT 2013
#define ATTR_KILLSTREAK_SHEEN 2014
#define ATTR_KILLSTREAK_TIER 2025
/** The game's number of a killstreaker is this much more than the setting's. */
#define KILLSTREAK_EFFECT_BASE 2001

/** What is in use on this player: the amount (-1 before the first spawn), and sheen * 8 + effect. */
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
	if (s_iKillstreak[client] == -1 || !IsClientInGame(client) || !IsPlayerAlive(client))
	{
		return;
	}
	if (Choices_Get(client, KILLSTREAK_KEY, amount) && amount != s_iKillstreak[client])
	{
		s_iKillstreak[client] = amount;
		SetEntProp(client, Prop_Send, "m_nStreaks", Killstreak_Clamp(amount));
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
		if (weapon == -1)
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

public Action Listener_Killstreak(int client, const char[] command, int args)
{
	if (!Choices_TakesOver(client, KILLSTREAK_KEY))
	{
		return Plugin_Continue;
	}
	int amount;
	if (args > 0)
	{
		amount = Killstreak_Clamp(GetCmdArgInt(1));
	}
	else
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
	return Plugin_Stop;
}

public Action Command_Killstreak(int client, int args)
{
	Choices_ReplyLoading(client, "killstreak.smx");
	return Plugin_Handled;
}

/** `sm_sheen sheen` and `sm_sheen effect` (from !settings) open that list at once. */
public Action Listener_Sheen(int client, const char[] command, int args)
{
	if (!Choices_TakesOver(client, "killstreakSheen"))
	{
		return Plugin_Continue;
	}
	char which[8];
	GetCmdArg(1, which, sizeof(which));
	if (StrEqual(which, "sheen"))
	{
		Choices_Menu(client, "killstreakSheen", Menu_Sheen);
	}
	else if (StrEqual(which, "effect"))
	{
		Choices_Menu(client, "killstreakEffect", Menu_Effect);
	}
	else
	{
		Killstreak_Menu(client);
	}
	return Plugin_Stop;
}

public Action Command_Sheen(int client, int args)
{
	Choices_ReplyLoading(client, "sheens.smx");
	return Plugin_Handled;
}

static void Killstreak_AddRow(Menu menu, int client, const char[] key)
{
	int value;
	int def = TitanSettings_Find(key);
	Choices_Get(client, key, value);
	int row = TitanSettings_OptionRow(def, value);
	char text[112];
	Format(text, sizeof(text), "[%s] %s", g_TitanSettingOptions[row == -1 ? g_TitanSettings[def].firstOption : row].label, g_TitanSettings[def].label);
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
