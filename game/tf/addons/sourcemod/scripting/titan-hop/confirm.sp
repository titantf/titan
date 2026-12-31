// titan-hop: the panel before a hop: what the server is and who plays there (roster.sp), then Join. Back
// goes to the page before, and from the first page to the list the player came from (menu.sp Menu_Return).

/** Bytes the rest of the panel needs: blank lines, Join, Back, Next and Exit with their numbers. */
#define CONFIRM_KEYS_BYTES 64

static char s_sConfirmId[MAXPLAYERS + 1][32];
static int s_iConfirmPage[MAXPLAYERS + 1];
/** The panel is in front of the player. */
static bool s_bConfirmOpen[MAXPLAYERS + 1];
/** We are drawing it again: the old panel's end is not the player closing it. */
static bool s_bConfirmSending[MAXPLAYERS + 1];

void Confirm_ResetClient(int client)
{
	s_sConfirmId[client][0] = '\0';
	s_iConfirmPage[client] = 0;
	s_bConfirmOpen[client] = false;
	s_bConfirmSending[client] = false;
	Roster_ResetClient(client);
}

/** Confirm panel: map, players, region and the names, then 1 Join, 8 Back, 9 Next and 0 Exit. */
void Menu_Confirm(int client, const char[] id)
{
	HopServer server;
	if (!Cache_FindServer(id, server))
	{
		Titan_PrintToChat(client, "That server is no longer listed.");
		Menu_Return(client);
		return;
	}
	strcopy(s_sConfirmId[client], sizeof(s_sConfirmId[]), id);
	Roster_Open(client, server);
	Confirm_Draw(client, 0);
}

/** True while this server's panel is still the menu in front of the player. */
bool Confirm_IsShowing(int client, const char[] id)
{
	return Roster_MayDraw(s_bConfirmOpen[client], GetClientMenu(client) == MenuSource_RawPanel, s_sConfirmId[client], id);
}

/** What the first page says above the names. */
static void Confirm_Info(int client, const HopServer server, char[] out, int maxlen)
{
	int players = server.players, bots = server.bots;
	Roster_Counts(client, players, bots);
	FormatEx(out, maxlen, "Map: %s\nPlayers: %d/%d", server.map, players, server.slots);
	if (bots > 0)
	{
		Format(out, maxlen, "%s (+%d %s)", out, bots, bots == 1 ? "bot" : "bots");
	}
	Format(out, maxlen, "%s\nRegion: %s", out, server.regionName);
	if (server.locked)
	{
		StrCat(out, maxlen, "\nThe game asks for its password.");
	}
	if (Slots_OnlyPlus(server.free, server.reserved))
	{
		StrCat(out, maxlen, "\nOnly slots for Titan+ are left.");
		if (!Hop_HasPlusSlot(client))
		{
			StrCat(out, maxlen, "\nWithout Titan+ you cannot get in now.");
		}
	}
}

/** Draw page `page` of the panel of the picked server (0 = the first). */
void Confirm_Draw(int client, int page)
{
	HopServer server;
	if (!Cache_FindServer(s_sConfirmId[client], server))
	{
		Titan_PrintToChat(client, "That server is no longer listed.");
		Menu_Return(client);
		return;
	}
	char tag[24], title[160], info[384], names[TITAN_PANEL_BYTES + 1];
	Hop_RegionTag(server, tag, sizeof(tag));
	FormatEx(title, sizeof(title), "Join this server?\n%s%s", tag, server.name);
	Confirm_Info(client, server, info, sizeof(info));
	int pages;
	// A later page has "Players, page 2 of 3" in place of the map, players and region.
	int left = TITAN_PANEL_BYTES - CONFIRM_KEYS_BYTES - strlen(title);
	Roster_PageText(client, page, left - strlen(info), left - 24, names, sizeof(names), pages);
	if (page > 0)
	{
		FormatEx(info, sizeof(info), "Players, page %d of %d", page + 1, pages);
	}
	Panel panel = new Panel();
	Titan_PanelTitle(panel, title);
	panel.DrawText(info);
	if (names[0] != '\0')
	{
		panel.DrawText(" ");
		panel.DrawText(names);
	}
	panel.DrawText(" ");
	panel.DrawItem("Join");
	TitanMenu_PageEnd(panel, true, page + 1 < pages);
	s_iConfirmPage[client] = page;
	s_bConfirmSending[client] = true;
	s_bConfirmOpen[client] = panel.Send(client, Menu_ConfirmHandler, 30);
	s_bConfirmSending[client] = false;
	delete panel;
}

public int Menu_ConfirmHandler(Menu menu, MenuAction action, int client, int item)
{
	if ((action == MenuAction_Cancel || action == MenuAction_Select) && !s_bConfirmSending[client])
	{
		s_bConfirmOpen[client] = false;
	}
	if (action != MenuAction_Select || !Hop_IsHuman(client))
	{
		return 0;
	}
	if (item == TITAN_MENU_KEY_BACK)
	{
		if (s_iConfirmPage[client] > 0)
		{
			Confirm_Draw(client, s_iConfirmPage[client] - 1);
			return 0;
		}
		Menu_Return(client);
		return 0;
	}
	if (item == TITAN_MENU_KEY_NEXT)
	{
		Confirm_Draw(client, s_iConfirmPage[client] + 1);
		return 0;
	}
	if (item != 1)
	{
		return 0;
	}
	HopServer server;
	if (!Cache_FindServer(s_sConfirmId[client], server))
	{
		Titan_PrintToChat(client, "That server is no longer listed.");
	}
	else if (!server.online)
	{
		Titan_PrintToChat(client, "That server just went offline.");
	}
	else if (server.full)
	{
		Titan_PrintToChat(client, "That server just filled up.");
	}
	else if (server.here)
	{
		Titan_PrintToChat(client, "You are already on this server.");
	}
	else
	{
		Join_ConnectTo(client, server.name, server.address);
		return 0;
	}
	Menu_Return(client);
	return 0;
}
