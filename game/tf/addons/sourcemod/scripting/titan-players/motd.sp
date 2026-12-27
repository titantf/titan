// titan-players: MOTD pages (legacy titan/motd.sp, titan/session.sp,
// titan/notification.sp). The pages with a chat command are in pages.sp.
//
// Website pages open signed in through a ONE-TIME link: GET
// /players/:id/motd-link?redirect=<path> (the foundation's motd-token rules:
// official servers only, fresh presence, one per 30 s, 60 s TTL, scoped
// session with player rights, for staff too). When no link can be minted it opens
// signed out. The tokenised URL is never printed; chat shows the public URL.
// Legacy appended a long-lived session key to every URL (and leaked it to
// third-party sites) and wrote/deleted website `session` rows: both dropped.
//
// #41: the link is a one-time secret, so a signed-in page still waits on the
// mint (~300 ms; the public URL in chat is the instant answer). When the
// server would refuse anyway (a link minted < 30 s ago → 429, no account or
// sign-in off → 404, banned → 403), the public page opens at once instead.

#include <titan/perf>
#define MOTD_PATH_MAX 201          // longest path the server takes as a redirect
#define MOTD_LINK_EVERY 30.0       // the server mints one link per player per 30 s
#define MOTD_NO_LINK_404 120.0     // no account / sign-in off: ask again after this
#define MOTD_NO_LINK_403 600.0     // banned or a refused server: ask again after this

static float g_fLastRefresh[MAXPLAYERS + 1];
static int g_iNoLinkUser[MAXPLAYERS + 1];      // userid the hold below belongs to
static float g_fNoLinkUntil[MAXPLAYERS + 1];   // no mint until this GetEngineTime()

/** The page that waits for TF2's answer: are web pages turned on? */
enum struct WantedPage
{
	char title[64];
	char path[MOTD_PATH_MAX];
	bool said; // its address is in chat already
}

static WantedPage g_Wanted[MAXPLAYERS + 1];

void Motd_Init()
{
	g_cvSiteUrl = CreateConVar("titan_site_url", "https://titan.tf", "Public website origin opened in MOTD pages (no trailing slash)");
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

/** True while the server would refuse a link for this player (see the hold above). */
static bool Motd_LinkHeld(int client, float now)
{
	return g_iNoLinkUser[client] == GetClientUserId(client) && now < g_fNoLinkUntil[client];
}

/** No mint for `client` for `seconds`. */
static void Motd_HoldLink(int client, float seconds)
{
	g_iNoLinkUser[client] = GetClientUserId(client);
	g_fNoLinkUntil[client] = GetEngineTime() + seconds;
}

/** Titan_OpenSite for the other plugins (include/titan/site.inc). */
void Motd_CreateNatives()
{
	CreateNative("Titan_OpenSite", Native_OpenSite);
	RegPluginLibrary("titan-site");
}

/** Pure: a path the server takes as `redirect` (its rule: safeRedirect in services/game/core/motd.ts). */
static bool Motd_IsSitePath(const char[] path)
{
	int len = strlen(path);
	if (path[0] != '/' || path[1] == '/' || len > MOTD_PATH_MAX || StrContains(path, "..") != -1)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		if (!IsCharAlpha(path[i]) && !IsCharNumeric(path[i]) && FindCharInString("/_-.?=&%#+", path[i]) == -1)
		{
			return false;
		}
	}
	return true;
}

/** native bool Titan_OpenSite(int client, const char[] title, const char[] url); */
public any Native_OpenSite(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char title[64];
	char url[512];
	char origin[128];
	GetNativeString(2, title, sizeof(title));
	GetNativeString(3, url, sizeof(url));
	g_cvSiteUrl.GetString(origin, sizeof(origin));
	int len = strlen(origin);
	if (client < 1 || client > MaxClients || !Players_IsHuman(client) || len == 0 || strncmp(url, origin, len) != 0
		|| !Motd_IsSitePath(url[len]))
	{
		return false;
	}
	Motd_ShowSite(client, title, url[len], false);
	return true;
}

/** Open a website page, signed in when the server may mint a one-time link, and say its address in chat. */
void Motd_OpenSite(int client, const char[] path)
{
	char publicUrl[256];
	Motd_SiteUrl(path, publicUrl, sizeof(publicUrl));
	PrintToChat(client, "%s %s%s", CHAT_TAG, C_BLUE, publicUrl);
	Motd_ShowSite(client, "", path, true);
}

/** `said`: chat has the address already. With web pages off in TF2 that is all a player can use (#1441, #1852). */
static void Motd_ShowSite(int client, const char[] title, const char[] path, bool said)
{
	strcopy(g_Wanted[client].title, sizeof(g_Wanted[].title), title);
	strcopy(g_Wanted[client].path, sizeof(g_Wanted[].path), path);
	g_Wanted[client].said = said;
	if (QueryClientConVar(client, "cl_disablehtmlmotd", Motd_OnPagesQueried, GetClientUserId(client)) == QUERYCOOKIE_FAILED)
	{
		Motd_LoadSite(client, title, path);
	}
}

public void Motd_OnPagesQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, any userId)
{
	if (GetClientOfUserId(userId) != client || !Players_IsHuman(client))
	{
		return;
	}
	if (result != ConVarQuery_Okay || StringToInt(cvarValue) == 0)
	{
		Motd_LoadSite(client, g_Wanted[client].title, g_Wanted[client].path);
	}
	else if (g_Wanted[client].said)
	{
		PrintToChat(client, "%s Your game has web pages turned off. Open that address in your browser.", CHAT_TAG);
	}
	else
	{
		char url[384];
		Motd_SiteUrl(g_Wanted[client].path, url, sizeof(url));
		PrintToChat(client, "%s Your game has web pages turned off. In your browser: %s%s", CHAT_TAG, C_BLUE, url);
	}
}

static void Motd_LoadSite(int client, const char[] title, const char[] path)
{
	float startedAt = GetEngineTime();
	char publicUrl[384];
	Motd_SiteUrl(path, publicUrl, sizeof(publicUrl));
	char steamId[24];
	if (!g_bApi || !TitanAPI_IsOnline() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId))
		|| Motd_LinkHeld(client, startedAt))
	{
		Titan_ShowMOTD(client, title, publicUrl, true);
		TitanPerf_Log("motd", "cache", startedAt);
		return;
	}
	char route[96];
	Format(route, sizeof(route), "/players/%s/motd-link", steamId);
	StringMap query = new StringMap();
	query.SetString("redirect", path);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteFloat(startedAt);
	pack.WriteString(publicUrl);
	pack.WriteString(title);
	TitanAPI_Get(route, query, OnMotdLink, pack);
	delete query;
}

public void OnMotdLink(int status, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	float startedAt = pack.ReadFloat();
	char publicUrl[384];
	char title[64];
	pack.ReadString(publicUrl, sizeof(publicUrl));
	pack.ReadString(title, sizeof(title));
	delete pack;
	TitanPerf_Log("motd", "api", startedAt);
	if (client == 0)
	{
		return;
	}
	// Remember what the server will answer next time (its rules, above).
	if (status == 200 || status == 429)
	{
		Motd_HoldLink(client, MOTD_LINK_EVERY);
	}
	else if (status == 404)
	{
		Motd_HoldLink(client, MOTD_NO_LINK_404);
	}
	else if (status == 403)
	{
		Motd_HoldLink(client, MOTD_NO_LINK_403);
	}
	char url[512];
	if (status == 200 && body != null && view_as<JSONObject>(body).GetString("url", url, sizeof(url))
		&& (StrContains(url, "https://") == 0 || StrContains(url, "http://") == 0))
	{
		Titan_ShowMOTD(client, title, url, true);
		return;
	}
	Titan_ShowMOTD(client, title, publicUrl, true);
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
