// Mission progress from the law engine (legacy mission branch of
// Client_ProgressLaw). Single mode adds the event's points to the player's
// team; scoring mode adds the objective's score. Contributions are reported
// as `mission:<missionKey>:<team>` counters (audit, summed per player).

public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (!Mission_IsActive() || amount <= 0 || strncmp(code, "internal_", 9) == 0)
	{
		return;
	}
	// Never feed the mission's own contribution codes back into it.
	if (StrEqual(code, LAW_CONTRIBUTE_TEAMMISION) || StrEqual(code, LAW_SCORE_TEAMMISION) || StrEqual(code, LAW_WIN_TEAMMISSION))
	{
		return;
	}
	int team = GetClientTeam(client);
	char teamName[8];
	if (!Mission_TeamName(team, teamName, sizeof(teamName)))
	{
		return;
	}
	bool red = team == view_as<int>(TFTeam_Red);
	char hint[256];
	char line[256];
	char a[16];
	char b[16];
	char c[16];
	bool progressed = false;
	for (int i = 0; i < g_iObjectiveCount; i++)
	{
		if (!StrEqual(code, g_Objective[i].code)
			|| !Law_TaskMatches(g_ObjectiveFilter[i], "mission", g_Objective[i].name, code, client, amount, client2, extra, g_sServerType))
		{
			continue;
		}
		int contribution;
		if (!g_bScoring)
		{
			if (red)
			{
				g_Objective[i].redPoints += amount;
			}
			else
			{
				g_Objective[i].bluePoints += amount;
			}
			contribution = amount;
			Law_Progress(client, 0, LAW_CONTRIBUTE_TEAMMISION);
			QL_Number(amount, a, sizeof(a));
			QL_Number(red ? g_Objective[i].redPoints : g_Objective[i].bluePoints, b, sizeof(b));
			QL_Number(g_Objective[i].points, c, sizeof(c));
		}
		else
		{
			if (red)
			{
				g_iRedScore += g_Objective[i].score;
			}
			else
			{
				g_iBlueScore += g_Objective[i].score;
			}
			contribution = g_Objective[i].score;
			Law_Progress(client, 0, LAW_SCORE_TEAMMISION);
			QL_Number(g_Objective[i].score, a, sizeof(a));
			QL_Number(red ? g_iRedScore : g_iBlueScore, b, sizeof(b));
			QL_Number(g_iPlayingTo, c, sizeof(c));
		}
		if (contribution > 0)
		{
			char key[96];
			Format(key, sizeof(key), "%s:%s:%s", TITAN_COUNTER_MISSION, g_sMissionKey, teamName);
			TitanAPI_AddCounter(client, key, contribution);
		}
		if (g_bProgress[client])
		{
			Titan_ContractLine(line, sizeof(line), "Team Contract", g_Objective[i].name, "", a, b, c);
			Titan_HintAdd(hint, sizeof(hint), line);
			Titan_HintProof("Team Contract", line);
		}
		progressed = true;
	}
	if (!progressed)
	{
		return;
	}
	if (hint[0] != '\0')
	{
		PrintHintText(client, "%s", hint);
	}
	Run_Check();
}
