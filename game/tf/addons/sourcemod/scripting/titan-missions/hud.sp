// Mission display (legacy g_hMissionHUD centre texts, the start panel of
// T_GetMissions and the "Team Contract" block of titan/panel.sp, now a
// titan-hud side-panel line). The block shows only while the player tracks
// the Team Contract, at its place in their tracked list (#748). An Auto side
// panel puts it first, since it runs on a timer, but never adds it (#1419).

#define MISSION_HUD_OWNER "missions"

void Hud_Init()
{
	TitanNews_Init();
}

void Hud_OnMapStart()
{
	for (int i = 0; i < sizeof(g_sMissionStartSounds); i++)
	{
		PrecacheSound(g_sMissionStartSounds[i], true);
	}
	PrecacheSound(MISSION_SOUND_WIN, true);
	LogMessage("Team contract panel: an empty line between objective, goal and progress, at most %d bytes (#1588)", TEAM_PANEL_ROOM);
}

/** Big centre text ("T E A M   C O N T R A C T", …) for players with mission announcements on. */
void Hud_Center(int client, const char[] text)
{
	if (!g_bMissions[client])
	{
		return;
	}
	TitanNews_Show(client, { 255, 255, 255, 255 }, text);
}

void Hud_CenterAll(const char[] text)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client))
		{
			Hud_Center(client, text);
		}
	}
}

public int Hud_PanelHandler(Menu menu, MenuAction action, int client, int item)
{
	return 0;
}

/** The rules panel shown when a mission starts (15 s). */
void Hud_ShowStartPanel()
{
	char text[768];
	char number[16];
	char players[24];
	int singleTeam = QL_SingleTeam();
	Scale_PlayersLabel(g_iGoalHumans, players, sizeof(players));
	if (!g_bScoring)
	{
		Format(text, sizeof(text), singleTeam > -1
			? "Mode: Single Objective\nComplete the following objective before\nthe time runs out to win!\n \n"
			: "Mode: Single Objective\nComplete the following objective before\nthe other team does to win!\n \n");
		QL_Number(g_Objective[0].points, number, sizeof(number));
		Format(text, sizeof(text), "%sObjective:\n%s\nGoal %s (%s)\nThe goal rises if more players join.\n \n", text, g_Objective[0].name, number, players);
	}
	else
	{
		QL_Number(g_iPlayingTo, number, sizeof(number));
		Format(text, sizeof(text), singleTeam > -1
			? "Mode: Scoring\nEach objective will grant points to the team's score.\nReach the score goal before the time runs out\nto win!\n \nPlaying To %s (%s)\nThe goal rises if more players join.\n \nObjectives:\n"
			: "Mode: Scoring\nEach objective will grant points to the team's score.\nReach the score goal before the other team does\nto win!\n \nPlaying To %s (%s)\nThe goal rises if more players join.\n \nObjectives:\n", number, players);
		for (int i = 0; i < g_iObjectiveCount; i++)
		{
			QL_Number(g_Objective[i].score, number, sizeof(number));
			Format(text, sizeof(text), "%s%s +%s\n", text, g_Objective[i].name, number);
		}
		StrCat(text, sizeof(text), " \n");
	}

	Panel panel = new Panel();
	Titan_PanelTitle(panel, "Team Contract\n \n");
	panel.DrawText(text);
	char reward[48];
	Contract_RewardText(CONTRACT_GOAL, reward, sizeof(reward));
	Format(reward, sizeof(reward), "Reward: %s\n \n", reward);
	panel.DrawText(reward);
	panel.CurrentKey = TITAN_MENU_KEY_EXIT; // it opens by itself: 1 to 6 are weapon keys
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	for (int client = 1; client <= MaxClients; client++)
	{
		// Who has a menu open keeps it (#4290): the objectives are on the side too.
		if (QL_IsHuman(client) && g_bMissions[client] && GetClientMenu(client) == MenuSource_None)
		{
			panel.Send(client, Hud_PanelHandler, 15);
		}
	}
	delete panel;
}

/** Progress of both teams ("RED 120 / BLU 95"), or of the only team against its goal ("RED 120/500"). */
static void Hud_Progress(int red, int blue, const char[] goal, char[] out, int maxlen)
{
	char a[16];
	char b[16];
	int singleTeam = QL_SingleTeam();
	QL_Number(red, a, sizeof(a));
	QL_Number(blue, b, sizeof(b));
	if (singleTeam == -1)
	{
		FormatEx(out, maxlen, "RED %s / BLU %s", a, b);
	}
	else if (singleTeam == view_as<int>(TFTeam_Blue))
	{
		FormatEx(out, maxlen, "BLU %s/%s", b, goal);
	}
	else
	{
		FormatEx(out, maxlen, "RED %s/%s", a, goal);
	}
}

/** The goal contract's side-panel block, the same for every player (panel.sp). */
static void Hud_PanelText(char[] text, int maxlen)
{
	char clock[16];
	char when[24];
	char number[16];
	char players[24];
	char objective[256];
	char goal[64];
	char progress[48];
	SideQuest_FormatClock(MISSION_TIME - RoundToFloor(GetEngineTime() - g_flStartEngine), clock, sizeof(clock));
	FormatEx(when, sizeof(when), "%s left", clock);
	Scale_PlayersLabel(g_iGoalHumans, players, sizeof(players));
	if (g_bScoring)
	{
		objective[0] = '\0';
		for (int i = 0; i < g_iObjectiveCount; i++)
		{
			Format(objective, sizeof(objective), "%s%s%s +%d", objective, i > 0 ? "\n" : "", g_Objective[i].name, g_Objective[i].score);
		}
		QL_Number(g_iPlayingTo, number, sizeof(number));
		FormatEx(goal, sizeof(goal), "Playing to %s (%s)", number, players);
		Hud_Progress(g_iRedScore, g_iBlueScore, number, progress, sizeof(progress));
	}
	else
	{
		Titan_Wrap(g_Objective[0].name, objective, sizeof(objective), TEAM_PANEL_WRAP, 4);
		QL_Number(g_Objective[0].points, number, sizeof(number));
		FormatEx(goal, sizeof(goal), "Goal %s (%s)", number, players);
		Hud_Progress(g_Objective[0].redPoints, g_Objective[0].bluePoints, number, progress, sizeof(progress));
	}
	TeamPanel_Build(text, maxlen, when, CONTRACT_GOAL, false, objective, goal, progress);
}

/** Refresh every side panel (1 s tick while a mission runs). */
void Hud_Tick()
{
	if (!g_bHud)
	{
		return;
	}
	char text[512];
	if (Mission_IsActive())
	{
		Hud_PanelText(text, sizeof(text));
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		int rank = Mission_IsActive() && g_bStats[client] ? TitanTracking_Rank(client, "team", "team", -1) : -1;
		if (rank >= 0)
		{
			// A changed place leaves the old line behind: clear first.
			TitanHud_ClearPanel(client, MISSION_HUD_OWNER);
			TitanHud_SetPanelLine(client, MISSION_HUD_OWNER, TITAN_TRACK_ORDER(rank), text);
		}
		else
		{
			TitanHud_ClearPanel(client, MISSION_HUD_OWNER);
		}
	}
}

void Hud_ClearAll()
{
	if (!g_bHud)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client))
		{
			TitanHud_ClearPanel(client, MISSION_HUD_OWNER);
		}
	}
}
