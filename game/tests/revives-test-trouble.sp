// What can go wrong during a revive: part of revives-test.sp.

// ---- what can go wrong ----

Action TroubleSteps(int step)
{
	switch (step)
	{
		case 20: // the reviver: dies, leaves, changes team, changes class
		{
			ReadyAll();
			ForgetAll();
			for (int i = 0; i < 8; i += 2)
			{
				Kill(i);
			}
			Wait(0.7);
		}
		case 21:
		{
			for (int i = 0; i < 8; i += 2)
			{
				Go(i + 1, i);
			}
			Wait(1.5);
		}
		case 22:
		{
			Kill(1);
			KickClientEx(g_iBot[3], "test");
			g_iBot[3] = 0;
			Hurt(g_iBot[5], 10.0);
			ChangeClientTeam(g_iBot[5], 3);
			ForcePlayerSuicide(g_iBot[7]);
			Ready(7, 2, TFClass_Heavy);
			Wait(1.3);
		}
		case 23:
			Trouble_RevivedByOther();
		case 24:
		{
			for (int i = 0; i < 4; i++)
			{
				Check_Up(i * 2);
				Check_Paid(8 + i, i == 0 ? 2 : 1); // the first one also gets the reviver up who died there
			}
			Check_Up(1);
			Refill();
			Wait(1.5);
		}
		case 25: // the fallen: leaves, respawns, changes class, changes team, and one who stays
		{
			ReadyAll();
			ForgetAll();
			for (int i = 0; i < 10; i += 2)
			{
				Kill(i);
			}
			Wait(0.7);
		}
		case 26:
		{
			for (int i = 0; i < 10; i += 2)
			{
				Go(i + 1, i);
			}
			Wait(1.5);
		}
		case 27:
			Trouble_Fallen();
		case 28:
		{
			int count;
			Marker(g_iBot[6], count);
			Check(count == 0 && !g_bPrompt[g_iBot[6]] && !Up(g_iBot[6]), "the fallen changes team: no marker (%d) and no prompt (%d)", count, g_bPrompt[g_iBot[6]]);
			Check_Paid(1, 0);
			Check_Paid(3, 0);
			Check_Paid(7, 0);
			Check(g_bPrompt[g_iBot[8]], "the one who is still being revived has the prompt after the others stopped");
			Wait(2.8);
		}
		case 29:
		{
			Check(g_iSpawns[g_iBot[2]] == 1, "who respawned another way is not revived too: %d", g_iSpawns[g_iBot[2]]);
			Check_Paid(3, 0);
			Check_Up(4, TFClass_Pyro);
			Check_Paid(5, 1);
			Check_Up(8);
			Check_Paid(9, 1);
			Refill();
			g_iStep = 39;
			Wait(1.5);
		}
		case 39: // who just joined a team leaves no marker, so they join before the next deaths
		{
			ReadyAll();
			g_iStep = 30;
			Wait(1.5);
		}
		case 30: // two revive one, and one revives two
		{
			Check_Clean("after the trouble");
			ReadyAll();
			ForgetAll();
			TeleportEntity(g_iBot[5], g_fSpot[4], NULL_VECTOR, NULL_VECTOR);
			Kill(0);
			Kill(4);
			Kill(5);
			Wait(0.7);
		}
		case 31:
		{
			Go(1, 0);
			Go(2, 0);
			Go(3, 4);
			Wait(1.2);
		}
		case 32:
		{
			Check_Running(0, 1);
			Check_Running(0, 2);
			Check(StrContains(g_sBox[g_iBot[1]], "with 1 other merc") > 0, "the box names the other one: \"%s\"", g_sBox[g_iBot[1]]);
			Wait(1.8);
		}
		case 33:
		{
			Check_Up(0); // in half the time
			Check_Paid(1, 1);
			Check_Paid(2, 1);
			Check(!Up(g_iBot[4]) && !Up(g_iBot[5]), "one alone needs longer");
			Wait(2.5);
		}
		case 34:
		{
			Check_Up(4);
			Check_Up(5);
			Check_Paid(3, 2);
			Check_Clean("after two and two");
			ReadyAll();
			ForgetAll();
			for (int i = 1; i < REDS - 1; i++) // a full team at one place
			{
				TeleportEntity(g_iBot[i], g_fSpot[0], NULL_VECTOR, NULL_VECTOR);
			}
			for (int i = 0; i < REDS - 1; i++)
			{
				Kill(i);
			}
			Wait(0.7);
		}
		case 35:
		{
			int count;
			Marker(0, count);
			Check(count == REDS - 1, "%d markers, should be %d", count, REDS - 1);
			Go(REDS - 1, 0);
			Wait(5.5);
		}
		case 36:
		{
			for (int i = 0; i < REDS - 1; i++)
			{
				Check_Up(i);
			}
			Check_Paid(REDS - 1, REDS - 1);
			Check_Clean("after the full team");
			ForgetAll();
			Kill(REDS - 1);
			Wait(0.7);
		}
		case 37:
		{
			for (int i = 0; i < REDS - 1; i++)
			{
				Go(i, REDS - 1);
			}
			Wait(1.5);
		}
		case 38:
		{
			Check_Up(REDS - 1);
			for (int i = 0; i < REDS - 1; i++)
			{
				Check_Paid(i, 1);
			}
			Check_Clean("after eleven revived one");
			g_iStep = 40;
		}
		case 40, 41, 42:
			Ceiling(step - 40);
		case 43: // the respawn that waits, and its limit
		{
			ReadyAll();
			ForgetAll();
			FindConVar("titan_revive_seconds").FloatValue = 30.0;
			FindConVar("titan_revive_hold_limit").FloatValue = 6.0;
			Kill(0);
			Wait(0.7);
		}
		case 44:
		{
			Go(1, 0);
			Wait(0.6);
		}
		case 45:
		{
			SetEntProp(g_iBot[0], Prop_Send, "m_nPlayerState", 2); // the freeze cam is over; a bot stays in it
			Waves(1);
			Wait(3.4);
		}
		case 46:
		{
			Check(!Up(g_iBot[0]) && Reviving(g_iBot[1]), "the respawn waits for the revive");
			Wait(12.0);
		}
		case 47:
		{
			Check(Up(g_iBot[0]) && g_iSpawns[g_iBot[0]] == 1, "the respawn does not wait longer than the limit (%d)", g_iSpawns[g_iBot[0]]);
			Check_Paid(1, 0);
			Check_Clean("after the limit");
			FindConVar("titan_revive_seconds").FloatValue = 4.0;
			FindConVar("titan_revive_hold_limit").FloatValue = 20.0;
			Waves(60);
			ReadyAll(); // the round ends during a revive
			ForgetAll();
			Kill(0);
			Kill(2);
			Wait(0.7);
		}
		case 48:
		{
			Go(1, 0);
			Go(3, 2);
			Wait(1.5);
		}
		case 49:
		{
			Check_Running(0, 1);
			EndRound(3);
			g_iTries = 0;
			Wait(6.0);
		}
		case 50:
		{
			if (GameRules_GetRoundState() != RoundState_RoundRunning && ++g_iTries < 40)
			{
				g_iStep = 50;
				Wait(1.0);
				return Plugin_Continue;
			}
			Wait(1.5);
		}
		case 51:
		{
			Check_Clean("in the next round");
			Check(Up(g_iBot[0]) && Up(g_iBot[2]), "both are up in the next round");
			Waves(60);
			ReadyAll(); // a Medic's beam from far away finishes it while a teammate stands at the marker
			ForgetAll();
			FindConVar("titan_revive_seconds").FloatValue = 30.0;
			Kill(0);
			Wait(0.7);
		}
		case 52:
		{
			Marker_Room(0);
			GoBeside(1, 0);
			Wait(1.2);
		}
		case 53:
		{
			Check_Running(0, 1);
			Beam_Finish(4, 0);
			Wait(0.7);
		}
		case 54:
		{
			Check_Up(0);
			Check_Paid(4, 1); // once: from TF2 only
			Check_Paid(1, 1);
			Check_Clean("after the Medic's beam");
			FindConVar("titan_revive_seconds").FloatValue = 4.0;
			ReadyAll();
			ForgetAll();
			return End();
		}
	}
	return Plugin_Continue;
}

/** Four revivers are gone. Four others go on. */
void Trouble_RevivedByOther()
{
	Check_StillDown(0, "the reviver died");
	Check_StillDown(2, "the reviver left");
	Check_StillDown(4, "the reviver changed team");
	Check_StillDown(6, "the reviver came back as another class");
	Check(!Reviving(g_iBot[1]) && !Reviving(g_iBot[5]) && !Reviving(g_iBot[7]), "their boxes are over: \"%s\", \"%s\", \"%s\"", g_sBox[g_iBot[1]], g_sBox[g_iBot[5]], g_sBox[g_iBot[7]]);
	int count;
	Marker(g_iBot[1], count);
	Check(count == 1, "the reviver who died has a marker: %d", count);
	Marker(g_iBot[5], count);
	Check(count == 0 && !Up(g_iBot[5]), "who changed team after a hit has no marker: %d", count);
	Check(Beams() == 0, "no heal beam without a reviver: %d", Beams());
	for (int i = 0; i < 4; i++)
	{
		Go(8 + i, i * 2);
	}
	Wait(5.0);
}

void Trouble_Fallen()
{
	KickClientEx(g_iBot[0], "test");
	g_iBot[0] = 0;
	TF2_RespawnPlayer(g_iBot[2]);
	Home(2);
	FakeClientCommand(g_iBot[4], "joinclass pyro");
	LogMessage("REVTEST joinclass of a fallen player: the next class is %d, alive %d", GetEntProp(g_iBot[4], Prop_Send, "m_iDesiredPlayerClass"), IsPlayerAlive(g_iBot[4]));
	if (!IsPlayerAlive(g_iBot[4]))
	{
		SetEntProp(g_iBot[4], Prop_Send, "m_iDesiredPlayerClass", TFClass_Pyro);
	}
	ChangeClientTeam(g_iBot[6], 3);
	Wait(1.0);
}

/** Something solid stands over the marker, so there is no room: TF2 puts them where the reviver stands. */
void Ceiling(int part)
{
	if (part == 0)
	{
		ReadyAll();
		ForgetAll();
		Kill(0);
		Wait(0.7);
	}
	else if (part == 1)
	{
		float at[3];
		at = g_fDeath[0];
		at[2] += 50.0;
		int prop = CreateEntityByName("prop_dynamic_override");
		DispatchKeyValue(prop, "model", "models/props_gameplay/resupply_locker.mdl");
		DispatchKeyValue(prop, "solid", "2");
		DispatchSpawn(prop);
		TeleportEntity(prop, at, NULL_VECTOR, NULL_VECTOR);
		g_iProp = EntIndexToEntRef(prop);
		TR_TraceHullFilter(g_fDeath[0], g_fDeath[0], { -24.0, -24.0, 0.0 }, { 24.0, 24.0, 82.0 }, MASK_PLAYERSOLID, NoPlayer);
		Check(TR_DidHit(), "there is no room at the marker");
		for (int side = 0; side < 4; side++) // the first side with room
		{
			at = g_fDeath[0];
			at[side / 2] += side % 2 == 0 ? 80.0 : -80.0;
			TeleportEntity(g_iBot[1], at, NULL_VECTOR, NULL_VECTOR);
			if (!Stuck(g_iBot[1]))
			{
				break;
			}
		}
		Check(!Stuck(g_iBot[1]), "the reviver has room next to it");
		Wait(5.5);
	}
	else
	{
		Check_Up(0);
		Check_Paid(1, 1);
		int prop = EntRefToEntIndex(g_iProp);
		if (prop != INVALID_ENT_REFERENCE)
		{
			RemoveEntity(prop);
		}
		Wait(0.3);
	}
}
