// MOTD helper (ported from titan/function/url.sp). FROZEN for domains (§10.1.1):
// a change here is a foundation change, as the HUD repair below was (#630).
// Signed-in pages use the one-time token of POST /players/:id/motd-token (§9.5).
//
// HUD repair (#630): while TF2's MOTD window is open, the client sets
// HIDEHUD_HEALTH on its own copy of m_iHideHUD every frame and never clears it
// on close. The server copy stays 0, so nothing resends it and health and ammo
// can stay hidden until the next death. After a window this plugin opened
// closes, the server sets the bit for a moment and clears it again, so the
// client gets a fresh value. A bit the server already has set (Hide Health in
// !settings, or a repair still running) is left alone.
//
// Empty page after a close (#1989): TF2 keeps the last page of a closed window
// and loads it again at team changes and deaths. When a window this plugin
// opened closes, the panel gets an empty page, still hidden.
#if defined _titan_common_motd_included
 #endinput
#endif
#define _titan_common_motd_included

#define TITAN_HIDEHUD_HEALTH (1 << 3)           // HIDEHUD_HEALTH (Valve shareddefs.h)
#define TITAN_MOTD_CMD_CLOSED_HTMLPAGE 5        // TEXTWINDOW_CMD_CLOSED_HTMLPAGE: "closed_htmlpage" on Close
#define TITAN_MOTD_PULSE_SECONDS 0.5            // long enough for one acknowledged snapshot
#define TITAN_MOTD_WATCH_STEP 0.5
#define TITAN_MOTD_WATCH_SECONDS 900.0
#define TITAN_MOTD_SHOWN_SECONDS 3.0            // input this soon after opening can be from before the window came up
#define TITAN_MOTD_INPUT (IN_ATTACK | IN_ATTACK2 | IN_JUMP | IN_DUCK | IN_FORWARD | IN_BACK | IN_MOVELEFT | IN_MOVERIGHT)

stock int g_iTitanMotdWatchUser[MAXPLAYERS + 1];      // userid while a window this plugin opened may be up
stock float g_fTitanMotdWatchUntil[MAXPLAYERS + 1];
stock bool g_bTitanMotdWatchIdle[MAXPLAYERS + 1];     // no input seen yet: the window has focus
stock bool g_bTitanMotdWatchTicking[MAXPLAYERS + 1];
stock int g_iTitanMotdPulseUser[MAXPLAYERS + 1];      // userid whose health bit this plugin set
stock bool g_bTitanMotdListening;

/** Open `url` in the client's MOTD panel (big when `fullscreen`). */
stock void Titan_ShowMOTD(int client, const char[] title, const char[] url, bool fullscreen = true)
{
	KeyValues kv = new KeyValues("data");
	kv.SetString("title", title);
	kv.SetString("type", "2"); // MOTDPANEL_TYPE_URL
	kv.SetString("msg", url);
	kv.SetNum("cmd", TITAN_MOTD_CMD_CLOSED_HTMLPAGE);
	if (fullscreen)
	{
		kv.SetNum("customsvr", 1);
	}
	ShowVGUIPanel(client, "info", kv, true);
	delete kv;
	Titan_WatchMOTD(client);
}

/** Put an empty page in the MOTD panel and hide it. */
stock void Titan_BlankMOTD(int client)
{
	KeyValues kv = new KeyValues("data");
	kv.SetString("title", "");
	kv.SetString("type", "2");
	kv.SetString("msg", "about:blank");
	ShowVGUIPanel(client, "info", kv, false);
	delete kv;
}

/** Close the client's MOTD panel. */
stock void Titan_CloseMOTD(int client)
{
	Titan_BlankMOTD(client);
	Titan_EndMOTDWatch(client);
}

/** Load `url` in the MOTD panel without showing it (legacy hidden URL). This also hides an open window. */
stock void Titan_HiddenMOTD(int client, const char[] url)
{
	KeyValues kv = new KeyValues("data");
	kv.SetString("title", "");
	kv.SetString("type", "2");
	kv.SetString("msg", url);
	ShowVGUIPanel(client, "info", kv, false);
	delete kv;
	Titan_EndMOTDWatch(client);
}

/** Pure: the m_iHideHUD to set at the start of a repair, or -1 when the health bit is already set. */
stock int Titan_HideHudPulseStart(int hide)
{
	return (hide & TITAN_HIDEHUD_HEALTH) ? -1 : (hide | TITAN_HIDEHUD_HEALTH);
}

/** Pure: the m_iHideHUD to set at the end of a repair (only the health bit is cleared). */
stock int Titan_HideHudPulseEnd(int hide)
{
	return hide & ~TITAN_HIDEHUD_HEALTH;
}

/** Resend the health hide bit so the client drops a stale copy. No-op for bots, the dead and Hide Health. */
stock void Titan_ResendHideHud(int client)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client) || !IsPlayerAlive(client))
	{
		return;
	}
	int next = Titan_HideHudPulseStart(GetEntProp(client, Prop_Send, "m_iHideHUD"));
	if (next == -1)
	{
		return;
	}
	SetEntProp(client, Prop_Send, "m_iHideHUD", next);
	int user = GetClientUserId(client);
	g_iTitanMotdPulseUser[client] = user;
	CreateTimer(TITAN_MOTD_PULSE_SECONDS, Titan_HideHudPulseTimer, user);
}

/** End of a repair: clear the bit only when this plugin set it and it is still set. */
stock Action Titan_HideHudPulseTimer(Handle timer, int user)
{
	int client = GetClientOfUserId(user);
	if (client == 0 || g_iTitanMotdPulseUser[client] != user)
	{
		return Plugin_Stop;
	}
	g_iTitanMotdPulseUser[client] = 0;
	if (!IsPlayerAlive(client))
	{
		return Plugin_Stop;   // death and spawn set m_iHideHUD themselves
	}
	int hide = GetEntProp(client, Prop_Send, "m_iHideHUD");
	if (hide & TITAN_HIDEHUD_HEALTH)
	{
		SetEntProp(client, Prop_Send, "m_iHideHUD", Titan_HideHudPulseEnd(hide));
	}
	return Plugin_Stop;
}

/** Watch a window this plugin opened: repair the HUD when it closes. */
stock void Titan_WatchMOTD(int client)
{
	if (client <= 0 || client > MaxClients || !IsClientInGame(client) || IsFakeClient(client))
	{
		return;
	}
	if (!g_bTitanMotdListening)
	{
		AddCommandListener(Titan_MotdClosedListener, "closed_htmlpage");
		g_bTitanMotdListening = true;
	}
	g_iTitanMotdWatchUser[client] = GetClientUserId(client);
	g_fTitanMotdWatchUntil[client] = GetEngineTime() + TITAN_MOTD_WATCH_SECONDS;
	g_bTitanMotdWatchIdle[client] = false;
	if (!g_bTitanMotdWatchTicking[client])
	{
		g_bTitanMotdWatchTicking[client] = true;
		CreateTimer(TITAN_MOTD_WATCH_STEP, Titan_MotdWatchTimer, client, TIMER_REPEAT);
	}
}

/** Stop watching; repair the HUD and return true when a window this plugin opened was being watched. */
stock bool Titan_EndMOTDWatch(int client)
{
	if (client <= 0 || client > MaxClients || g_iTitanMotdWatchUser[client] == 0)
	{
		return false;
	}
	bool same = IsClientInGame(client) && GetClientUserId(client) == g_iTitanMotdWatchUser[client];
	g_iTitanMotdWatchUser[client] = 0;
	if (same)
	{
		Titan_ResendHideHud(client);
	}
	return same;
}

/** The Close button sends "closed_htmlpage" (cmd 5 above). Every plugin's listener sees it. */
stock Action Titan_MotdClosedListener(int client, const char[] command, int argc)
{
	if (Titan_EndMOTDWatch(client))
	{
		Titan_BlankMOTD(client);
	}
	return Plugin_Continue;
}

/**
 * Fallback for Escape, a hidden URL from another plugin, or a window replaced by
 * another one: game input stops while the window has focus, so the first
 * movement or attack after a quiet tick means it closed.
 */
stock Action Titan_MotdWatchTimer(Handle timer, int client)
{
	int user = g_iTitanMotdWatchUser[client];
	if (user == 0 || GetClientOfUserId(user) != client || !IsClientInGame(client) || GetEngineTime() > g_fTitanMotdWatchUntil[client])
	{
		g_iTitanMotdWatchUser[client] = 0;
		g_bTitanMotdWatchTicking[client] = false;
		return Plugin_Stop;
	}
	if (!IsValidEntity(client)) // in game, but without a body for a moment after a map change (#2595)
	{
		return Plugin_Continue;
	}
	if ((GetClientButtons(client) & TITAN_MOTD_INPUT) == 0)
	{
		g_bTitanMotdWatchIdle[client] = true;
		return Plugin_Continue;
	}
	if (!g_bTitanMotdWatchIdle[client])
	{
		return Plugin_Continue;
	}
	g_bTitanMotdWatchTicking[client] = false;
	bool shown = GetEngineTime() - (g_fTitanMotdWatchUntil[client] - TITAN_MOTD_WATCH_SECONDS) >= TITAN_MOTD_SHOWN_SECONDS;
	if (Titan_EndMOTDWatch(client) && shown)
	{
		Titan_BlankMOTD(client);
	}
	return Plugin_Stop;
}
