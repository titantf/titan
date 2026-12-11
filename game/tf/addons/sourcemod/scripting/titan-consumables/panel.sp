// titan-consumables: right side panel block (legacy titan/panel.sp:205-229),
// drawn by titan-hud (optional) through TitanHud_SetPanelLine, refreshed from
// TitanHud_OnPanelRefresh right before every redraw. In a running FF2 / VSH
// round: "x/5 Reanimators", and with `reanimators` = 2 (List) also every dead
// player's reanimation countdown — not shown to the boss team (BLU).
// Setting `reanimators`: 0 off, 1 count (default), 2 count + list.

#define CONS_PANEL_OWNER "consumables"
#define CONS_PANEL_ORDER 120   // legacy order: after supply faucets (110)

public void TitanHud_OnPanelRefresh(int client)
{
	if (!g_bHud || !Cons_IsHuman(client))
	{
		return;
	}
	int mode = 1;
	if (g_bApi && !TitanAPI_GetSetting(client, "reanimators", mode))
	{
		mode = 1;
	}
	if (mode <= 0 || !(Gamemode_IsFF2() || Gamemode_IsVSH()) || !Gamemode_IsRoundActive())
	{
		TitanHud_ClearPanel(client, CONS_PANEL_OWNER);
		return;
	}
	char text[512];
	Format(text, sizeof(text), "%d/%d Reanimators\n", g_iReanimators, CONS_REANIMATOR_LIMIT);
	if (mode == 2 && GetClientTeam(client) != view_as<int>(TFTeam_Blue))
	{
		for (int i = 1; i <= MaxClients; i++)
		{
			if (!Cons_IsHuman(i) || IsPlayerAlive(i) || g_flReanimateTime[i] <= 0.0)
			{
				continue;
			}
			if (g_flReanimateTime[i] > 60.0)
			{
				int left = RoundFloat(g_flReanimateTime[i]);
				Format(text, sizeof(text), "%s%N (%02d:%02d)\n", text, i, left / 60, left % 60);
			}
			else
			{
				Format(text, sizeof(text), "%s%N (%.1fs)\n", text, i, g_flReanimateTime[i]);
			}
		}
	}
	Format(text, sizeof(text), "%s \n", text);
	TitanHud_SetPanelLine(client, CONS_PANEL_OWNER, CONS_PANEL_ORDER, text);
}
