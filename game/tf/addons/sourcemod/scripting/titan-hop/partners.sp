// titan-hop: partner rows (Titan's MvM runs on Renown since 30 Nov 2026).
// The website serves them in `partners` of GET /servers/hop (one server
// constant, so staff change them without a plugin update). They sit at the
// bottom of the top menu and under By mode > their mode; picking one shows the
// same confirm panel style, and Join redirects to the partner's open server.
// With no open partner server the panel names the website and has no Join.

/** Menu item info of a partner row: "p:<key>". */
#define HOP_PARTNER_PREFIX "p:"

static char s_sPartnerKey[MAXPLAYERS + 1][32];

/** True when a menu item info is a partner row; `key` gets the partner key. */
bool Partners_IsRow(const char[] info, char[] key, int maxlen)
{
	if (strncmp(info, HOP_PARTNER_PREFIX, 2) != 0)
	{
		return false;
	}
	strcopy(key, maxlen, info[2]);
	return true;
}

/** Add the partner rows ("" = every partner, else the partners listed under that mode). */
int Partners_AddRows(Menu menu, const char[] mode)
{
	HopPartner partner;
	char info[40];
	int added = 0;
	for (int i = 0; i < g_Partners.Length; i++)
	{
		g_Partners.GetArray(i, partner, sizeof(partner));
		if (mode[0] != '\0' && !StrEqual(partner.mode, mode, false))
		{
			continue;
		}
		Format(info, sizeof(info), "%s%s", HOP_PARTNER_PREFIX, partner.key);
		menu.AddItem(info, partner.title);
		added++;
	}
	return added;
}

/** Confirm panel of a partner: its text, the open server's players, Join / Back. */
void Partners_Confirm(int client, const char[] key)
{
	HopPartner partner;
	if (!Cache_FindPartner(key, partner))
	{
		Titan_PrintToChat(client, "That server is no longer listed.");
		Menu_Return(client);
		return;
	}
	strcopy(s_sPartnerKey[client], sizeof(s_sPartnerKey[]), key);
	Panel panel = new Panel();
	char line[256];
	Format(line, sizeof(line), "Join %s?\n \n%s\n ", partner.name, partner.title);
	panel.SetTitle(line);
	panel.DrawText(partner.text);
	bool open = partner.address[0] != '\0';
	if (open)
	{
		Format(line, sizeof(line), "Open server: %d/%d players", partner.players, partner.slots);
	}
	else
	{
		Format(line, sizeof(line), "No %s server is open right now. Visit %s to play.", partner.name, partner.website);
	}
	panel.DrawText(line);
	panel.DrawText(" ");
	panel.DrawItem("Join", open ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	panel.DrawItem("Back");
	panel.Send(client, Partners_ConfirmHandler, 30);
	delete panel;
}

public int Partners_ConfirmHandler(Menu menu, MenuAction action, int client, int item)
{
	if (action != MenuAction_Select || !Hop_IsHuman(client))
	{
		return 0;
	}
	if (item == 2)
	{
		Menu_Return(client);
		return 0;
	}
	HopPartner partner;
	if (item != 1)
	{
		return 0;
	}
	if (!Cache_FindPartner(s_sPartnerKey[client], partner) || partner.address[0] == '\0')
	{
		Titan_PrintToChat(client, "No partner server is open right now. Try again in a moment.");
		return 0;
	}
	Join_ConnectTo(client, partner.name, partner.address);
	return 0;
}
