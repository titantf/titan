// Mission display (legacy g_hMissionHUD centre texts, the start panel of
// T_GetMissions and the "Team Contract" block of titan/panel.sp, now a
// titan-hud side-panel line). The block shows only while the player tracks
// the Team Contract, at its place in their tracked list (#748). An Auto side
// panel puts it first, since it runs on a timer, but never adds it (#1419).

#define MISSION_HUD_OWNER "missions"

Handle g_hMissionHud;

void Hud_Init()
{
	g_hMissionHud = CreateHudSynchronizer();
}

void Hud_OnMapStart()
{
	for (int i = 0; i < sizeof(g_sMissionStartSounds); i++)
	{
		PrecacheSound(g_sMissionStartSounds[i], true);
	}
	PrecacheSound(MISSION_SOUND_WIN, true);
}

/** Big centre text ("T E A M   C O N T R A C T", …) for players with mission announcements on. */
void Hud_Center(int client, const char[] text)
{
	if (!g_bMissions[client])
	{
		return;
	}
	SetHudTextParamsEx(-1.0, 0.2, 5.0, { 255, 255, 255, 255 }, { 0, 0, 0, 0 }, 2, 0.1, 0.1, 0.1);
	ShowSyncHudText(client, g_hMissionHud, "%s", text);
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
	panel.DrawItem("Continue", ITEMDRAW_CONTROL);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (QL_IsHuman(client) && g_bMissions[client])
		{
			panel.Send(client, Hud_PanelHandler, 15);
		}
	}
	delete panel;
}

/** Side-panel block for one client (legacy titan/panel.sp, missionStats). */
static void Hud_PanelText(int client, char[] text, int maxlen)
{
	int left = MISSION_TIME - RoundToFloor(GetEngineTime() - g_flStartEngine);
	char clock[16];
	char reward[48];
	SideQuest_FormatClock(left, clock, sizeof(clock));
	Contract_RewardText(CONTRACT_GOAL, reward, sizeof(reward));
	Format(text, maxlen, TEAM_CONTRACTS_HEADER ... "%s left\nReward: %s\n \n", clock, reward);
	int team = GetClientTeam(client);
	int singleTeam = QL_SingleTeam();
	char a[16];
	char b[16];
	char goal[16];
	char players[24];
	Scale_PlayersLabel(g_iGoalHumans, players, sizeof(players));
	if (g_bScoring)
	{
		QL_Number(g_iPlayingTo, goal, sizeof(goal));
		if (singleTeam == -1)
		{
			bool red = team == view_as<int>(TFTeam_Red);
			QL_Number(red ? g_iRedScore : g_iBlueScore, a, sizeof(a));
			QL_Number(red ? g_iBlueScore : g_iRedScore, b, sizeof(b));
			Format(text, maxlen, "%sPlaying to %s (%s)\n%s / %s\n \n", text, goal, players, a, b);
		}
		else
		{
			QL_Number(singleTeam == view_as<int>(TFTeam_Blue) ? g_iBlueScore : g_iRedScore, a, sizeof(a));
			Format(text, maxlen, "%sTeam Score\n%s/%s (%s)\n \n", text, a, goal, players);
		}
		for (int i = 0; i < g_iObjectiveCount; i++)
		{
			Format(text, maxlen, "%s%s +%d\n", text, g_Objective[i].name, g_Objective[i].score);
		}
	}
	else
	{
		QL_Number(g_Objective[0].points, goal, sizeof(goal));
		if (singleTeam == -1)
		{
			bool red = team == view_as<int>(TFTeam_Red);
			QL_Number(red ? g_Objective[0].redPoints : g_Objective[0].bluePoints, a, sizeof(a));
			QL_Number(red ? g_Objective[0].bluePoints : g_Objective[0].redPoints, b, sizeof(b));
			Format(text, maxlen, "%s%s\nGoal %s (%s)\n%s / %s\n", text, g_Objective[0].name, goal, players, a, b);
		}
		else
		{
			QL_Number(singleTeam == view_as<int>(TFTeam_Blue) ? g_Objective[0].bluePoints : g_Objective[0].redPoints, a, sizeof(a));
			Format(text, maxlen, "%s%s\nGoal %s (%s)\n%s/%s\n", text, g_Objective[0].name, goal, players, a, goal);
		}
	}
	// Blank spacer line like every other side-panel block, so the contract
	// and quest blocks drawn after it don't run into the progress line (#889).
	StrCat(text, maxlen, " \n");
}

/** Refresh every side panel (1 s tick while a mission runs). */
void Hud_Tick()
{
	if (!g_bHud)
	{
		return;
	}
	char text[512];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!QL_IsHuman(client))
		{
			continue;
		}
		int rank = Mission_IsActive() && g_bStats[client] ? TitanTracking_Rank(client, "team", "team", -1) : -1;
		if (rank >= 0)
		{
			Hud_PanelText(client, text, sizeof(text));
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
