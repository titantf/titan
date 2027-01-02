// titan-hud: "titan.tf" at the bottom left for 5 seconds after each spawn, in every
// game mode (#7081; legacy titan/hud.sp). Setting `logo`, on by default. It has a HUD
// synchronizer of its own (g_hLogoHud). When and where: logo-pure.sp.

#define LOGO_RED   61   // the website's blue, #3db4f2
#define LOGO_GREEN 180
#define LOGO_BLUE  242

/** Every LEVEL_TICK, for a living player. */
void Logo_Draw(int client)
{
	if (!g_bJustSpawned[client] || !g_Cache[client].loaded || !Hud_NotInScore(client))
	{
		return;
	}
	float hold = Logo_Hold(g_Cache[client].logo, GetGameTime() - g_flSpawnedAt[client]);
	if (hold <= 0.0)
	{
		return;
	}
	float y = Logo_Y(Level_Hidden(client) ? 0 : g_Cache[client].levelHud, g_Cache[client].levelHudX, g_Cache[client].levelHudY);
	SetHudTextParams(TITAN_HUD_LOGO_X, y, hold, LOGO_RED, LOGO_GREEN, LOGO_BLUE, 255, 0, 0.0, 0.0, 0.2);
	ShowSyncHudText(client, g_hLogoHud[client], "titan.tf");
}

/** The setting as it is now. Switched off, the text leaves at once. */
void Logo_Set(int client, bool on)
{
	if (g_Cache[client].logo && !on && g_hLogoHud[client] != null)
	{
		ClearSyncHud(client, g_hLogoHud[client]);
	}
	g_Cache[client].logo = on;
}

/** New map: one log line that the logo is on, and where. */
void Logo_OnMapStart()
{
	LogMessage("titan.tf logo: %.0f seconds after each spawn, %.2f from the left and %.2f from the top, lower under a level HUD there; setting \"logo\"",
		LOGO_SECONDS, TITAN_HUD_LOGO_X, TITAN_HUD_LOGO_Y);
}
