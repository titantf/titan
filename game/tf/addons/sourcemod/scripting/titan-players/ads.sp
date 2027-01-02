// titan-players: the ad window (#953). One ad page, `titan_motd_ad_url`, in the
// MOTD window, only between rounds or waves: it opens a few seconds after a
// round or wave ends and is closed when the next one starts, so it never covers
// a fight. At most one per player per `titan_motd_ad_interval` seconds.
// Off while the address is empty.
//
// Who never gets one: Titan+ members, players under 18 and players whose
// snapshot is not loaded (`profile.showAds` is only true for the rest), anyone
// with a menu open or in an MvM upgrade zone, and anyone who turned HTML pages
// off in TF2. The window is always visible and named as an ad in chat: ad
// networks do not allow hidden pages, which is what the legacy plugin loaded.

#define ADS_OPEN_DELAY 3.0   // the round result shows first

static ConVar g_cvAdUrl;
static ConVar g_cvAdInterval;
static bool s_bAdsBreak;                     // between two rounds or waves
static int s_iAdUser[MAXPLAYERS + 1];        // userid `s_iAdAt` belongs to
static int s_iAdAt[MAXPLAYERS + 1];          // GetTime() of the player's last ad
static bool s_bAdOpen[MAXPLAYERS + 1];

void Ads_Init()
{
	g_cvAdUrl = CreateConVar("titan_motd_ad_url", "", "Ad page shown between rounds in a visible window, never to Titan+ or under 18s (\"\" = off)");
	g_cvAdInterval = CreateConVar("titan_motd_ad_interval", "900", "Least seconds between two ads for one player", _, true, 300.0);
	HookEvent("teamplay_round_win", Event_AdsBreak, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_AdsBreak, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_start", Event_AdsFight, EventHookMode_PostNoCopy);
	HookEvent("mvm_begin_wave", Event_AdsFight, EventHookMode_PostNoCopy);
	AddCommandListener(Listener_AdClosed, "closed_htmlpage");
}

void Ads_OnMapStart()
{
	s_bAdsBreak = false;
}

void Ads_OnDisconnect(int client)
{
	s_bAdOpen[client] = false;
}

public void Event_AdsBreak(Event event, const char[] name, bool dontBroadcast)
{
	s_bAdsBreak = true;
	char url[256];
	g_cvAdUrl.GetString(url, sizeof(url));
	if (url[0] != '\0')
	{
		CreateTimer(ADS_OPEN_DELAY, Timer_AdsOpen, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The next round or wave starts: every ad still open closes. */
public void Event_AdsFight(Event event, const char[] name, bool dontBroadcast)
{
	s_bAdsBreak = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bAdOpen[client] && Players_IsHuman(client))
		{
			Titan_CloseMOTD(client);
		}
		s_bAdOpen[client] = false;
	}
}

public Action Listener_AdClosed(int client, const char[] command, int argc)
{
	s_bAdOpen[client] = false;
	return Plugin_Continue;
}

public Action Timer_AdsOpen(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Ads_MayShow(client))
		{
			QueryClientConVar(client, "cl_disablehtmlmotd", Ads_OnPagesQueried, GetClientUserId(client));
		}
	}
	return Plugin_Stop;
}

/** Every rule but the player's own HTML pages setting, which only the client knows. */
static bool Ads_MayShow(int client)
{
	return s_bAdsBreak && Players_IsHuman(client) && g_Player[client].showAds && !Plus_IsActive(client)
		&& GetClientMenu(client) == MenuSource_None && GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 0
		&& (s_iAdUser[client] != GetClientUserId(client) || GetTime() - s_iAdAt[client] >= g_cvAdInterval.IntValue);
}

public void Ads_OnPagesQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, any userId)
{
	// The answer takes a moment: the round may have started meanwhile.
	if (GetClientOfUserId(userId) != client || result != ConVarQuery_Okay || StringToInt(cvarValue) != 0 || !Ads_MayShow(client))
	{
		return;
	}
	char url[256];
	g_cvAdUrl.GetString(url, sizeof(url));
	if (url[0] == '\0')
	{
		return;
	}
	s_iAdUser[client] = userId;
	s_iAdAt[client] = GetTime();
	s_bAdOpen[client] = true;
	Titan_ShowMOTD(client, "Advertisement", url, true);
	PrintToChat(client, "%sAdvertisement. Close it any time. Titan+ members see no ads: %stitan.tf/plus", TITAN_PLAIN, C_BLUE);
}
