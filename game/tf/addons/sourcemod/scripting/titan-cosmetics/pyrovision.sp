// titan-cosmetics: Pyrovision (legacy titan/event.sp:57-58 and the settings
// menu toggle, titan/settings/function.sp:80-83,129-135). The `pyroVision`
// game setting (in-game settings menu or the website) turns on the
// "vision opt in flags" attribute: applied on every spawn (read fresh, so an
// in-game menu change takes effect on the next spawn, like legacy) and at once
// when the website changes the setting (`settings` section update).
// misc/pyrovision.sp's `!pyrovision` command stays dropped (SUPERSEDED.md).

static bool g_bPyroApplied[MAXPLAYERS + 1];

void Pyrovision_Reset(int client)
{
	g_bPyroApplied[client] = false;
}

static bool Pyrovision_Wanted(int client)
{
	int value = 0;
	return g_bApi && TitanAPI_GetSetting(client, "pyroVision", value) && value != 0;
}

/** Sets or clears the attribute to match the setting (alive players only). */
void Pyrovision_Apply(int client)
{
	if (!g_bAttrib || !Cosmetics_IsHuman(client) || !IsPlayerAlive(client))
	{
		return;
	}
	bool wanted = Pyrovision_Wanted(client);
	if (wanted)
	{
		TF2Attrib_SetByName(client, "vision opt in flags", 1.0);
	}
	else if (g_bPyroApplied[client])
	{
		TF2Attrib_SetByName(client, "vision opt in flags", 0.0);
	}
	g_bPyroApplied[client] = wanted;
}
