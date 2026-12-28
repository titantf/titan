// titan-plus: the Titan+ menu (sm_plus / sm_tplus, titantf/titan#104). A member
// sees how long their Titan+ lasts and one row per perk, with its value; a row
// starts the same flow as the chat command of that perk. Everyone else sees
// what Titan+ gives. Both have a row that opens titan.tf/plus.
//
// !tcolor, !pcolor, !hudcolor and !ctc need a colour after the command
// (color.sp) and have no menu, so their rows ask for it in chat (TitanChat_CaptureInput, as
// !tag does). Perks of other plugins are rows only when their command exists.
//
// scripts/game/plus-menu.test.ts checks the rows.

#define PLUS_MENU_PAGE "/plus"

/**
 * What Titan+ gives, for players without it: the perks in game and the monthly rewards of titan.tf/plus.
 * The lost trails are free in part (#1817), so it is "every" effect.
 */
static const char g_sPlusOffer[] =
	"- Your own chat tag and colours\n"
	... "- Your own target HUD colour\n"
	... "- Custom trail and trail gun\n"
	... "- Every lost trail effect\n"
	... "- More skins and effects\n"
	... "- Monthly chest and Pet Egg\n"
	... "- +1 gem on every gem drop\n"
	... "- Up to 8 Daily contracts\n"
	... "- Farm perks on the Idle server\n"
	... "- Reserved slots on full servers";

/** First row of the page of !plus the player left: a setting changed from it returns there. */
static int s_iPlusFirst[MAXPLAYERS + 1];

void PlusMenu_Init()
{
	RegConsoleCmd("sm_plus", Command_PlusMenu, "Your Titan+ and its perks, or what Titan+ gives.");
	RegConsoleCmd("sm_tplus", Command_PlusMenu, "Your Titan+ and its perks, or what Titan+ gives.");
	RegConsoleCmd("sm_donate", Command_PlusMenu, "Your Titan+ and its perks, or what Titan+ gives.");
	RegConsoleCmd("sm_don", Command_PlusMenu, "Your Titan+ and its perks, or what Titan+ gives.");
	RegConsoleCmd("sm_dono", Command_PlusMenu, "Your Titan+ and its perks, or what Titan+ gives.");
}

public Action Command_PlusMenu(int client, int args)
{
	if (Plus_IsHuman(client))
	{
		char arg[8];
		GetCmdArgString(arg, sizeof(arg));
		PlusMenu_Show(client, StrEqual(arg, "back") ? s_iPlusFirst[client] : 0); // "back": from a menu of another plugin
	}
	return Plugin_Handled;
}

/** !plus on the page where it was left. */
void PlusMenu_Back(int client)
{
	PlusMenu_Show(client, s_iPlusFirst[client]);
}

/** After an answer typed in chat: back to !plus, unless another menu is open. */
void PlusMenu_Return(int client)
{
	if (GetClientMenu(client) == MenuSource_None)
	{
		PlusMenu_Back(client);
	}
}

void PlusMenu_Show(int client, int first = 0)
{
	char status[96];
	PlusMenu_Status(client, status, sizeof(status));
	Menu menu = new Menu(Menu_Plus);
	if (g_bApi && g_Plus[client].plus)
	{
		TitanMenu_SetTitle(menu, "Titan+", status);
		PlusMenu_AddPerks(client, menu);
	}
	else
	{
		Titan_MenuTitle(menu, "Titan+\n%s\n \n%s", status, g_sPlusOffer);
		menu.AddItem("web", "Get Titan+ at titan.tf/plus");
		first = 0; // Titan+ ended on the second page
	}
	menu.ExitBackButton = false;
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

/** "Until 1 December 2026 14:05 UTC", in the zone of the player. An active Titan+ without an end is for life. */
static void PlusMenu_Status(int client, char[] out, int maxlen)
{
	if (!g_bApi || !g_Plus[client].loaded)
	{
		strcopy(out, maxlen, "Your status is still loading");
		return;
	}
	bool active = g_Plus[client].plus;
	int until;
	if (!TitanAPI_GetInt(client, "profile.plus.expiresAt", until) || until <= 0)
	{
		strcopy(out, maxlen, active ? "Yours for life" : "You do not have Titan+ yet");
		return;
	}
	char date[48], zone[16];
	int offset = Titan_PlayerZone(client, zone, sizeof(zone));
	Titan_FormatZoneDateTime(until, offset, zone, date, sizeof(date));
	Format(out, maxlen, active ? "Until %s" : "Ended %s", date);
}

/** The first page holds the perks of this plugin and the website, the second one the rest. */
static void PlusMenu_AddPerks(int client, Menu menu)
{
	char value[PLUS_TAG_MAX];
	PlusMenu_AddRow(menu, "tag", "Chat tag", g_Plus[client].tag[0] != '\0' ? g_Plus[client].tag : "none");
	PlusMenu_AddColor(menu, "tagcolor", "Tag colour", g_Plus[client].tagColor);
	PlusMenu_AddColor(menu, "hudcolor", "Target HUD colour", g_Plus[client].hudColor);
	Trail_TypeName(g_Plus[client].trailType, value, sizeof(value));
	PlusMenu_AddRow(menu, "trail", "Custom trail", value);
	PlusMenu_AddColor(menu, "trailcolor", "Trail colour", g_Plus[client].trailColor);
	int worn = 0;
	for (int i = 0; i < LOST_POINTS; i++)
	{
		if (g_sLost[client][i][0] != '\0')
		{
			worn++;
		}
	}
	FormatEx(value, sizeof(value), "%d of %d", worn, LOST_POINTS);
	PlusMenu_AddRow(menu, "lost", "Lost trails", value);
	menu.AddItem("web", "Open titan.tf/plus");

	PlusMenu_AddColor(menu, "prefixcolor", "Chat prefix colour", g_Plus[client].prefixColor);
	Rainbow_Summary(client, value, sizeof(value));
	PlusMenu_AddRow(menu, "rainbow", "Rainbow chat", value);
	PlusMenu_AddCommand(menu, "sm_skins", "Player skins");
	PlusMenu_AddCommand(menu, "sm_re", "Respawn effects");
	PlusMenu_AddRow(menu, "gun", "Trail gun", TrailGun_IsOn(client) ? "on" : "off");
}

static void PlusMenu_AddRow(Menu menu, const char[] info, const char[] name, const char[] value)
{
	char text[PLUS_TAG_MAX + 32], label[PLUS_TAG_MAX + 32];
	FormatEx(text, sizeof(text), "%s: %s", name, value);
	TitanMenu_Fit(label, sizeof(label), text);
	menu.AddItem(info, label);
}

static void PlusMenu_AddColor(Menu menu, const char[] info, const char[] name, const char[] hex)
{
	PlusMenu_AddRow(menu, info, name, hex[0] != '\0' ? hex : "default");
}

static void PlusMenu_AddCommand(Menu menu, const char[] command, const char[] name)
{
	if (CommandExists(command))
	{
		menu.AddItem(command, name);
	}
}

public int Menu_Plus(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[16];
		menu.GetItem(item, info, sizeof(info));
		s_iPlusFirst[client] = menu.Selection;
		if (StrEqual(info, "web"))
		{
			PlusMenu_OpenPage(client);
		}
		else if (StrEqual(info, "tag"))
		{
			Tag_Ask(client, true);
		}
		else if (StrEqual(info, "rainbow"))
		{
			Rainbow_Menu(client);
		}
		else if (StrEqual(info, "gun"))
		{
			Command_PropGun(client, 0);
			PlusMenu_Show(client, menu.Selection);
		}
		else if (StrEqual(info, "trail"))
		{
			Command_CustomTrail(client, 0);
		}
		else if (StrEqual(info, "lost"))
		{
			Command_LostTrails(client, 0);
		}
		else if (StrEqual(info, "tagcolor"))
		{
			PlusMenu_AskColor(client, PlusColor_Tag);
		}
		else if (StrEqual(info, "prefixcolor"))
		{
			PlusMenu_AskColor(client, PlusColor_Prefix);
		}
		else if (StrEqual(info, "hudcolor"))
		{
			PlusMenu_AskColor(client, PlusColor_Hud);
		}
		else if (StrEqual(info, "trailcolor"))
		{
			PlusMenu_AskColor(client, PlusColor_Trail);
		}
		else
		{
			FakeClientCommand(client, "%s from:sm_plus", info); // returns with "sm_plus back" (#4253)
		}
	}
	return 0;
}

/** titan.tf/plus, signed in (include/titan/site.inc). */
static void PlusMenu_OpenPage(int client)
{
	char url[160];
	ConVar site = FindConVar("titan_site_url");
	if (site != null)
	{
		site.GetString(url, sizeof(url));
	}
	if (url[0] == '\0')
	{
		strcopy(url, sizeof(url), "https://titan.tf");
	}
	StrCat(url, sizeof(url), PLUS_MENU_PAGE);
	Titan_ShowSite(client, "Titan+", url);
}

/* --------------------------------- colours --------------------------------- */

static void PlusMenu_AskColor(int client, int color)
{
	if (!Plus_Require(client))
	{
		return;
	}
	if (!g_bChat)
	{
		Plus_Reply(client, "Type %s and the colour, for example %s FF69B4.", g_sPlusColorCommands[color], g_sPlusColorCommands[color]);
		return;
	}
	if (!TitanChat_CaptureInput(client, PlusMenu_OnColor, color, 30.0))
	{
		Plus_Reply(client, "Answer the last question in chat first, or type \"cancel\". Then pick the colour again.");
		return;
	}
	Plus_Reply(client, "Type the colour in chat (30 seconds), for example FF69B4. Type \"reset\" for the default or \"cancel\" to keep yours.");
}

public void PlusMenu_OnColor(int client, const char[] text, any color)
{
	if (!Plus_IsHuman(client) || text[0] == '\0')
	{
		return;
	}
	char typed[16];
	strcopy(typed, sizeof(typed), text);
	TrimString(typed);
	if (StrEqual(typed, "cancel", false) || typed[0] == '!' || typed[0] == '/')
	{
		Plus_Reply(client, "Your colour was not changed.");
		PlusMenu_Return(client);
		return;
	}
	char hex[PLUS_HUD_MAX];
	if (!Color_Read(typed, hex, sizeof(hex), color == PlusColor_Hud))
	{
		Plus_Reply(client, "That is not a hex colour: it has 6 digits, for example FF69B4.");
		PlusMenu_AskColor(client, color); // the same question again
		return;
	}
	Color_Set(client, color, hex);
	PlusMenu_Return(client);
}
