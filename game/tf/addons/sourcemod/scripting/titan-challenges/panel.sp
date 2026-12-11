// titan-challenges: side panel lines (legacy titan/panel.sp pinned-challenge
// block): pinned challenges that can progress on this map, with progress and
// time left. Drawn by titan-hud (optional) through TitanHud_SetPanelLine.

#define PANEL_OWNER "challenges"
#define PANEL_ORDER 200

void Panel_Refresh(int client)
{
	if (!g_bHud || !Challenges_IsHuman(client))
	{
		return;
	}
	char text[1024], progress[16], goal[16], left[32];
	text[0] = '\0';
	int now = g_bApi ? TitanAPI_Now() : GetTime();
	for (int i = 0; i < Cache_Count(client); i++)
	{
		ChallengeSlot slot;
		g_hSlots[client].GetArray(i, slot, sizeof(slot));
		if (!slot.pinned || !slot.local)
		{
			continue;
		}
		Objective_Number(Challenges_Current(client, slot), progress, sizeof(progress));
		Objective_Number(slot.goal, goal, sizeof(goal));
		if (slot.expiresAt > 0 && slot.expiresAt > now)
		{
			Objective_TimeToString(slot.expiresAt - now, left, sizeof(left));
			Format(text, sizeof(text), "%s%s\n%s/%s\n(%s)\n \n", text, slot.name, progress, goal, left);
		}
		else if (slot.expiresAt == 0)
		{
			Format(text, sizeof(text), "%s%s\n%s/%s\n \n", text, slot.name, progress, goal);
		}
	}
	if (text[0] == '\0')
	{
		TitanHud_ClearPanel(client, PANEL_OWNER);
		return;
	}
	TitanHud_SetPanelLine(client, PANEL_OWNER, PANEL_ORDER, text);
}
