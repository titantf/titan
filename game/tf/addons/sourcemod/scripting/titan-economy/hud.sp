// Side panel line for titan-hud (optional): "Level N [cur/span] +last XP"
// (legacy titan/hud.sp read g_flLastXP, reset every 3.5 s by Timer_ResetLastXP).

#define HUD_LAST_XP_RESET 3.5

void Hud_Init()
{
	// Nothing to register: titan-hud pulls the line through TitanHud_OnPanelRefresh.
}

void Hud_OnMapStart()
{
	CreateTimer(HUD_LAST_XP_RESET, Timer_ResetLastXp, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_ResetLastXp(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iLastXpMilli[client] = 0;
	}
	return Plugin_Continue;
}

public void TitanHud_OnPanelRefresh(int client)
{
	if (!g_bHud || !Economy_IsHuman(client) || !g_bLoaded[client])
	{
		return;
	}
	char level[16], progress[48], line[96];
	Titan_FormatNumber(g_iLevel[client], level, sizeof(level));
	Display_Progression(g_iScore[client], progress, sizeof(progress));
	if (g_iLastXpMilli[client] > 0)
	{
		char last[24];
		Display_Xp(g_iLastXpMilli[client], last, sizeof(last));
		Format(line, sizeof(line), "Level %s %s +%s", level, progress, last);
	}
	else
	{
		Format(line, sizeof(line), "Level %s %s", level, progress);
	}
	TitanHud_SetPanelLine(client, ECON_OWNER, 10, line);
}
