// Law dispatch (legacy Client_ProgressLaw): validates the actor and fires
// Titan_OnLaw for every consumer. The per-objective matching that legacy did
// here (Client_CheckLaw for quests, challenges, community challenge, jobs and
// missions) now lives in each consumer plugin (law.inc + lawextra.inc).

GlobalForward g_fwdOnLaw;
bool g_bDebug[MAXPLAYERS + 1];

/** Events sent on this map, and their different codes (one log line at map end). */
static int g_iMapEvents;
static StringMap g_hMapCodes;

void Dispatch_Init()
{
	g_hMapCodes = new StringMap();
	g_fwdOnLaw = new GlobalForward("Titan_OnLaw", ET_Ignore, Param_Cell, Param_String, Param_Cell, Param_Cell, Param_Cell);
	RegAdminCmd("sm_lawdebug", Command_LawDebug, ADMFLAG_GENERIC, "Toggle printing of law events to your console.");
}

void Dispatch_OnMapEnd()
{
	if (g_iMapEvents > 0)
	{
		LogMessage("titan-law: %d law events of %d kinds on this map", g_iMapEvents, g_hMapCodes.Size);
	}
	g_iMapEvents = 0;
	g_hMapCodes.Clear();
}

public Action Command_LawDebug(int client, int args)
{
	if (client <= 0)
	{
		ReplyToCommand(client, "%sIn game only.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	g_bDebug[client] = !g_bDebug[client];
	ReplyToCommand(client, "%sLaw debug %s.", TITAN_TAG_PLAIN, g_bDebug[client] ? "enabled" : "disabled");
	return Plugin_Handled;
}

static bool Law_IsInternal(const char[] code)
{
	return strncmp(code, "internal_", 9) == 0;
}

/**
 * Fire one law module for `client` (a human). `client2` is the other player
 * (victim, patient, …) or 0, `extra` the custom kill / damage type, the
 * mission's seconds (complete_mission) or -1.
 * Returns true when it was dispatched. Nothing counts while the server plays
 * for the client (#1417).
 */
bool Law_Fire(int client, int client2, const char[] code, int points = 1, int extra = -1)
{
	if (!QL_IsHuman(client))
	{
		return false;
	}
	bool internal = Law_IsInternal(code);
	if (!internal && (points <= 0 || TitanAutoplay_Is(client)))
	{
		return false;
	}
	if (g_bDevServer && !g_cvDevProgress.BoolValue && !internal)
	{
		return false;
	}
	if (client2 < 0 || client2 > MaxClients || (client2 > 0 && !IsClientInGame(client2)))
	{
		client2 = 0;
	}
	Call_StartForward(g_fwdOnLaw);
	Call_PushCell(client);
	Call_PushString(code);
	Call_PushCell(internal ? 1 : points);
	Call_PushCell(client2);
	Call_PushCell(extra);
	Call_Finish();
	if (!internal)
	{
		g_iMapEvents++;
		g_hMapCodes.SetValue(code, true);
	}
	if (g_bDebug[client] && !internal)
	{
		PrintToConsole(client, "[law] %s +%d (client2 %d, extra %d)", code, points, client2, extra);
	}
	return true;
}

/** Fire `code` for every human (optionally of one team). */
void Law_FireAll(const char[] code, int team = 0, int client2 = 0, int extra = -1)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && (team == 0 || GetClientTeam(client) == team))
		{
			Law_Fire(client, client2, code, 1, extra);
		}
	}
}
