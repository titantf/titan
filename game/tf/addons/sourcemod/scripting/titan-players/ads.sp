// titan-players: MOTD advertisement panels (legacy base.titan, "Titan 2 - Base
// Operations"). Every `titan_motd_ad_interval` seconds the primary ad page is
// loaded in a hidden MOTD, the secondary one 80 s later; a player in an MvM
// upgrade zone is retried 5 s later. The ad network URLs are cvars (empty =
// off) instead of hard-coded account ids, and the player's IP is no longer
// sent to the ad network. Timers are per player userid and never stack (the
// legacy 5 s retries inside a repeating timer piled up). The unused GSA
// panel is dropped.

static ConVar g_cvAdPrimary;
static ConVar g_cvAdSecondary;
static ConVar g_cvAdInterval;
static Handle g_hAdTimer[MAXPLAYERS + 1];

void Ads_Init()
{
	g_cvAdPrimary = CreateConVar("titan_motd_ad_url", "", "Primary MOTD ad page (hidden panel; \"\" = off)");
	g_cvAdSecondary = CreateConVar("titan_motd_ad_url2", "", "Secondary MOTD ad page, 80 s after the primary (\"\" = off)");
	g_cvAdInterval = CreateConVar("titan_motd_ad_interval", "100", "Seconds between MOTD ads", _, true, 30.0);
}

void Ads_OnClientPutInServer(int client)
{
	if (IsFakeClient(client))
	{
		return;
	}
	Ads_Schedule(client, g_cvAdInterval.FloatValue, 0);
}

void Ads_OnDisconnect(int client)
{
	if (g_hAdTimer[client] != null)
	{
		KillTimer(g_hAdTimer[client]);
		g_hAdTimer[client] = null;
	}
}

/** `which`: 0 primary, 1 secondary. */
static void Ads_Schedule(int client, float delay, int which)
{
	if (g_hAdTimer[client] != null)
	{
		KillTimer(g_hAdTimer[client]);
	}
	DataPack pack;
	g_hAdTimer[client] = CreateDataTimer(delay, Timer_Ad, pack);
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(which);
}

public Action Timer_Ad(Handle timer, DataPack pack)
{
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int which = pack.ReadCell();
	if (client == 0 || g_hAdTimer[client] != timer)
	{
		return Plugin_Stop;
	}
	g_hAdTimer[client] = null;
	if (GetEntProp(client, Prop_Send, "m_bInUpgradeZone") == 1)
	{
		Ads_Schedule(client, 5.0, which);
		return Plugin_Stop;
	}
	char url[256];
	(which == 0 ? g_cvAdPrimary : g_cvAdSecondary).GetString(url, sizeof(url));
	if (url[0] != '\0')
	{
		Players_HiddenUrl(client, url);
	}
	if (which == 0)
	{
		Ads_Schedule(client, 80.0, 1);
	}
	else
	{
		Ads_Schedule(client, g_cvAdInterval.FloatValue, 0);
	}
	return Plugin_Stop;
}
