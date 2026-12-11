// titan-players: MOTD pages (legacy titan/motd.sp, titan/session.sp,
// titan/notification.sp !inbox).
//
// Website pages open signed in through a ONE-TIME link: GET
// /players/:id/motd-link?redirect=<path> (the foundation's motd-token rules:
// official servers only, fresh presence, never for staff, one per 30 s, 60 s
// TTL, scoped read-only session). When no link can be minted the page opens
// signed out. The tokenised URL is never printed; chat shows the public URL.
// Legacy appended a long-lived session key to every URL (and leaked it to
// third-party sites) and wrote/deleted website `session` rows: both dropped.

static float g_fLastRefresh[MAXPLAYERS + 1];

void Motd_Init()
{
	g_cvSiteUrl = CreateConVar("titan_site_url", "https://titan.tf", "Public website origin opened in MOTD pages (no trailing slash)");
	RegConsoleCmd("sm_inbox", Command_Inbox, "Open your website notifications");
	RegConsoleCmd("sm_mail", Command_Inbox, "Open your website notifications");
	RegConsoleCmd("sm_noti", Command_Inbox, "Open your website notifications");
	RegConsoleCmd("sm_notification", Command_Inbox, "Open your website notifications");
	RegConsoleCmd("sm_notifications", Command_Inbox, "Open your website notifications");
	RegConsoleCmd("sm_clearmotd", Command_ClearMotd, "Close the MOTD panel");
	AddCommandListener(Listener_MotdClosed, "closed_htmlpage");
}

/** Public URL of a website path ("/events" → "https://titan.tf/events"). */
void Motd_SiteUrl(const char[] path, char[] out, int maxlen)
{
	g_cvSiteUrl.GetString(out, maxlen);
	StrCat(out, maxlen, path);
}

/** Open any URL (third-party pages never get a sign-in link). */
void Motd_OpenUrl(int client, const char[] url)
{
	Titan_ShowMOTD(client, "", url, true);
	PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, url);
}

/** Open a website page, signed in when the server may mint a one-time link. */
void Motd_OpenSite(int client, const char[] path)
{
	char publicUrl[256];
	Motd_SiteUrl(path, publicUrl, sizeof(publicUrl));
	PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, publicUrl);
	char steamId[24];
	if (!g_bApi || !TitanAPI_IsOnline() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		Titan_ShowMOTD(client, "", publicUrl, true);
		return;
	}
	char route[96];
	Format(route, sizeof(route), "/players/%s/motd-link", steamId);
	StringMap query = new StringMap();
	query.SetString("redirect", path);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(publicUrl);
	TitanAPI_Get(route, query, OnMotdLink, pack);
	delete query;
}

public void OnMotdLink(int status, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	char publicUrl[256];
	pack.ReadString(publicUrl, sizeof(publicUrl));
	delete pack;
	if (client == 0)
	{
		return;
	}
	char url[512];
	if (status == 200 && body != null && view_as<JSONObject>(body).GetString("url", url, sizeof(url))
		&& (StrContains(url, "https://") == 0 || StrContains(url, "http://") == 0))
	{
		Titan_ShowMOTD(client, "", url, true);
		return;
	}
	Titan_ShowMOTD(client, "", publicUrl, true);
}

public Action Command_Inbox(int client, int args)
{
	if (Players_IsHuman(client))
	{
		Motd_OpenSite(client, "/notifications");
	}
	return Plugin_Handled;
}

public Action Command_ClearMotd(int client, int args)
{
	if (Players_IsHuman(client))
	{
		Titan_CloseMOTD(client);
	}
	return Plugin_Handled;
}

/**
 * MOTD closed: the player may have changed something on the website (loadout,
 * challenges): refresh the snapshot (at most every 10 s; legacy flushed and
 * reloaded challenges on every close).
 */
public Action Listener_MotdClosed(int client, const char[] command, int argc)
{
	if (Players_IsHuman(client) && g_bApi && GetEngineTime() - g_fLastRefresh[client] > 10.0)
	{
		g_fLastRefresh[client] = GetEngineTime();
		TitanAPI_RefreshPlayer(client);
	}
	return Plugin_Continue;
}
