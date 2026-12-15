// titan-players: Titan+ reminders (titan.tf runs on Titan+ subscriptions, not
// donations). Two places, one line each:
// - the join message: right after "<name> joined from ..." the joining player
//   gets the line (connect.sp; real joins only, never on a map change);
// - one chat tip per map, `titan_plus_tip_delay` seconds after map start, to
//   every human with the `tips` setting whose snapshot is loaded (nobody on =
//   nothing printed; the timer dies with the map, so never twice per map).
// Players with an active Titan+ (snapshot `profile.plus.active`, or the legacy
// custom6 flag like the today and profile menus) get a thank-you instead of
// the upsell. No extra API calls: the status comes from the player cache.

static ConVar g_cvPlusTipDelay;
static Handle g_hPlusTip;

void Plus_Init()
{
	g_cvPlusTipDelay = CreateConVar("titan_plus_tip_delay", "240", "Seconds after map start for the once-per-map Titan+ chat tip (0 = off)", _, true, 0.0);
}

void Plus_OnMapStart()
{
	g_hPlusTip = null;   // TIMER_FLAG_NO_MAPCHANGE timers die with the map
	float delay = g_cvPlusTipDelay.FloatValue;
	if (delay > 0.0)
	{
		g_hPlusTip = CreateTimer(delay, Timer_PlusTip, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** Active Titan+ (same rule as the today and profile menus). */
static bool Plus_IsActive(int client)
{
	return g_Player[client].plus || CheckCommandAccess(client, "custom6_admin", ADMFLAG_CUSTOM6, false);
}

/** The Titan+ line for one player: thank-you for subscribers, else the upsell. */
void Plus_PrintLine(int client)
{
	if (Plus_IsActive(client))
	{
		PrintToChat(client, "%s Thanks for keeping titan.tf running with Titan+.", CHAT_TAG);
	}
	else
	{
		PrintToChat(client, "%s titan.tf runs on Titan+ subscriptions, not donations. Get Titan+ at %stitan.tf/plus%s to keep the servers running.",
			CHAT_TAG, C_BLUE, C_WHITE);
	}
}

public Action Timer_PlusTip(Handle timer)
{
	if (timer != g_hPlusTip)
	{
		return Plugin_Stop;
	}
	g_hPlusTip = null;
	for (int client = 1; client <= MaxClients; client++)
	{
		// Unloaded players are skipped: their Titan+ status is not known yet.
		if (Players_IsHuman(client) && g_Player[client].loaded && Setting_Get(client, "tips", 1) != 0)
		{
			Plus_PrintLine(client);
		}
	}
	return Plugin_Stop;
}
