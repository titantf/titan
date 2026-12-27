// The Mann vs. Machine part of revives-test.sp (titantf/titan#901): a revive in a wave, while it is lost and while it is won.

bool Fighting()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return GameRules_GetRoundState() == RoundState_RoundRunning && resource != -1 && !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}

void StartWave()
{
	for (int i = 0; i < g_iWanted; i++)
	{
		if (In(g_iBot[i]))
		{
			FakeClientCommand(g_iBot[i], "tournament_player_readystate 1");
		}
	}
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
}

void Mvm_Ready()
{
	for (int i = 0; i < g_iWanted; i++)
	{
		if (!Up(g_iBot[i]))
		{
			Ready(i, 2, view_as<TFClassType>(i + 1));
		}
		Home(i);
	}
	ForgetAll();
}

Action MvmSteps(int step)
{
	switch (step)
	{
		case 80:
		{
			for (int i = 0; i < BOTS; i++)
			{
				g_iBot[i] = 0; // the map change took them
			}
			Check_Clean("after the map change");
			Refill();
			Wait(2.0);
		}
		case 81:
		{
			for (int i = 0; i < g_iWanted; i++)
			{
				SetEntityFlags(g_iBot[i], GetEntityFlags(g_iBot[i]) & ~FL_FAKECLIENT);
				FakeClientCommand(g_iBot[i], "jointeam auto");
				if (GetClientTeam(g_iBot[i]) != 2)
				{
					ChangeClientTeam(g_iBot[i], 2);
				}
				TF2_SetPlayerClass(g_iBot[i], view_as<TFClassType>(i + 1));
				TF2_RespawnPlayer(g_iBot[i]);
			}
			Wait(3.0);
		}
		case 82:
		{
			float centre[3];
			Middle("func_capturezone", centre);
			int places = Spots_Find(centre, 400.0);
			Check(places >= g_iWanted, "%d free places on this map", places);
			if (places < g_iWanted)
			{
				return End();
			}
			g_iTries = 0;
			StartWave();
			Wait(6.0);
		}
		case 83, 88:
		{
			if (!Fighting() && ++g_iTries < 6)
			{
				StartWave();
				g_iStep = step;
				Wait(8.0);
				return Plugin_Continue;
			}
			Check(Fighting(), "a wave runs");
			ServerCommand("nb_stop 1");
			Wait(12.0); // the first robots
		}
		case 84, 89:
		{
			Mvm_Ready();
			Kill(0);
			Kill(2);
			Kill(4);
			Wait(1.0);
		}
		case 85, 90:
		{
			for (int i = 0; i < 6; i += 2)
			{
				Check_Marker(i);
				Go(i + 1, i);
			}
			char name[32];
			int marker = Marker(g_iBot[0]);
			if (marker != -1)
			{
				GetEntPropString(marker, Prop_Data, "m_iName", name, sizeof(name));
			}
			LogMessage("REVTEST the marker in the wave is %s", name[0] == '\0' ? "TF2's own" : "the plugin's");
			Wait(1.5);
		}
		case 86: // lost during the revives
		{
			Check_Running(0, 1);
			EndRound(3);
			g_iTries = 0;
			Wait(8.0);
		}
		case 87:
		{
			if ((Fighting() || GameRules_GetRoundState() == RoundState_TeamWin || !Up(g_iBot[0])) && ++g_iTries < 40)
			{
				g_iStep = 87;
				Wait(1.0);
				return Plugin_Continue;
			}
			Check_Clean("after the lost wave");
			Check(Up(g_iBot[0]) && Up(g_iBot[2]) && Up(g_iBot[4]), "all are up after the lost wave");
			g_iTries = 0;
			StartWave();
			Wait(6.0);
		}
		case 91: // won during the revives
		{
			Check_Running(0, 1);
			CreateEvent("mvm_wave_complete").Fire();
			Wait(4.0);
		}
		case 92:
		{
			for (int i = 0; i < 6; i += 2)
			{
				Check(Up(g_iBot[i]) && g_iSpawns[g_iBot[i]] == 1, "Merc %d is up once after the won wave: %d", i + 1, In(g_iBot[i]) ? g_iSpawns[g_iBot[i]] : 0);
				Check(Up(g_iBot[i]) && !Stuck(g_iBot[i]), "Merc %d is not stuck", i + 1);
			}
			Check_Clean("after the won wave");
			return End();
		}
	}
	return Plugin_Continue;
}
