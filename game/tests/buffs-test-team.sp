// The third part of buffs-test.sp (titantf/titan#2006): a full team, one of each class, buys in the same wave.
//
//   bufftest team  every class buys, all of them die, menus that stayed open are used late, the team pays together, and
//                  the wave is lost while a team buff collects
//
// A bot has no screen. "sm_buffs pick <line>", only in a build with TITAN_BOTS_BUY, picks a line the way a menu does that
// was drawn earlier: kind:item:price, and for a part of a team buff the amount.

#define TEAM 9 // one of each class, in the order of TFClassType

int g_iTeam[TEAM];
int g_iHad[TEAM];

/** Picks a line of an old menu. `cost` 0: it must cost nothing. */
void Pick(int bot, const char[] line, int cost, const char[] what)
{
	int before = Cash(bot);
	FakeClientCommand(bot, "sm_buffs pick \"%s\"", line);
	int paid = before - Cash(bot);
	Check(paid == cost, "%s (%s): %N paid %d, should be %d", what, line, bot, paid, cost);
}

void Team_Count()
{
	for (int i = 0; i < TEAM; i++)
	{
		g_iHad[i] = g_iTeam[i] > 0 ? Cash(g_iTeam[i]) : 0;
	}
}

/** Everybody but `but` paid `cost` since Team_Count. */
void Team_Paid(int cost, int but, const char[] what)
{
	int wrong = 0;
	for (int i = 0; i < TEAM; i++)
	{
		if (g_iTeam[i] > 0 && i != but && g_iHad[i] - Cash(g_iTeam[i]) != cost)
		{
			wrong++;
			LogMessage("UPTEST %N paid %d", g_iTeam[i], g_iHad[i] - Cash(g_iTeam[i]));
		}
	}
	Check(wrong == 0, "%s: each paid %d (%d did not)", what, cost, wrong);
}

int Team_Up()
{
	int up = 0;
	for (int i = 0; i < TEAM; i++)
	{
		up += Here(g_iTeam[i]) ? 1 : 0;
	}
	return up;
}

Action TeamSteps(int step)
{
	switch (step)
	{
		case 60:
		{
			CreateEvent("mvm_wave_complete").Fire(); // the prices start over
			ConVar size = FindConVar("tf_mvm_defenders_team_size");
			if (size != null)
			{
				size.IntValue = TEAM + 1;
			}
			g_iTeam[0] = g_iScout;
			g_iTeam[TEAM - 1] = g_iEngineer;
			char name[32];
			for (int i = 1; i < TEAM - 1; i++)
			{
				FormatEx(name, sizeof(name), "Test Mate %d", i + 1);
				g_iTeam[i] = CreateFakeClient(name);
			}
			g_iTries = 0;
			g_iWait = 2;
		}
		case 61:
		{
			for (int i = 1; i < TEAM - 1; i++)
			{
				Join(g_iTeam[i], view_as<TFClassType>(i + 1));
			}
			g_iWait = 4;
		}
		case 62:
		{
			Check(Team_Up() == TEAM, "%d of %d are in the game", Team_Up(), TEAM);
			Check(Fighting(), "the wave still runs");
			if (Team_Up() != TEAM)
			{
				return End();
			}
			for (int i = 0; i < TEAM; i++)
			{
				FakeClientCommand(g_iTeam[i], "sm_autoupgrade off");
				Gift(g_iTeam[i], GIFT);
			}
			g_iWait = 1;
		}
		case 63:
			Team_BuyAll();
		case 64:
			Team_Die();
		case 65:
		{
			Buy(g_iScout, "respawn", 4000); // the buyer is dead too
			Check(Team_Up() == TEAM, "%d of %d are back at once", Team_Up(), TEAM);
			g_iWait = 1;
		}
		case 66:
		{
			Team_Back();
			g_iWait = 46;
		}
		case 67:
		{
			Team_ChipIn();
			g_iWait = 46;
		}
		case 68:
			Team_LoseWithPot();
		case 69:
		{
			Check(GameRules_GetRoundState() == RoundState_TeamWin, "the lost wave is on screen");
			Pick(g_iTeam[2], "buy:1:5000", 0, "a buff for one from an old menu after the wave was lost");
			Pick(g_iTeam[2], "put:9:10000:6000", 0, "the rest of a team buff after the wave was lost");
			Team_Paid(0, -1, "a wave lost while a team buff collects");
			g_iWait = 8;
		}
		case 70:
		{
			if ((GameRules_GetRoundState() == RoundState_TeamWin || Team_Up() < TEAM - 1) && ++g_iTries < 40)
			{
				g_iStep = 70;
				return Plugin_Continue;
			}
			g_iTries = 0;
			g_iWait = 3;
		}
		case 71:
		{
			Check(!Fighting() && Team_Up() == TEAM - 1, "%d are back after the lost wave", Team_Up());
			Check(Cash(g_iScout) == g_iStart, "the lost wave gives the Scout back what everything cost: %d, should be %d", Cash(g_iScout), g_iStart);
			for (int i = 0; i < TEAM; i++)
			{
				if (g_iTeam[i] > 0)
				{
					Check(Cash(g_iTeam[i]) >= 0 && Attribute(g_iTeam[i], SPEED) == NO_ATTR, "%N has %d cash and no buff left", g_iTeam[i], Cash(g_iTeam[i]));
					Gift(g_iTeam[i], GIFT);
					Buy(g_iTeam[i], "speed", 1500); // the first price again
				}
			}
			Pick(g_iTeam[2], "put:9:10000:6000", 0, "a team buff from an old menu between waves");
			Pick(g_iTeam[2], "buy:3:1500", 0, "the old price from an old menu");
			return End();
		}
	}
	return Plugin_Continue;
}

/** Each class buys one of everything for itself, and it works. */
void Team_BuyAll()
{
	int robot = Robot();
	Check(robot > 0, "there is a robot to shoot at");
	if (robot > 0)
	{
		SetEntityHealth(robot, 20000);
	}
	for (int i = 0; i < TEAM; i++)
	{
		int bot = g_iTeam[i];
		float plain = Hit(robot, bot);
		Buy(bot, "damage", 3000);
		Buy(bot, "resist", 2500);
		Buy(bot, "reload", 2000);
		Buy(bot, "speed", 1500);
		Buy(bot, "regen", 1500);
		Near(Hit(robot, bot), plain * 1.15, "the damage of this class");
		Near(Attribute(bot, SPEED), 1.1, "the move speed of this class");
		Near(Attribute(bot, RELOAD), 0.85, "the reload time of this class");
	}
	g_iWait = 1;
}

/** The whole team is dead, and some of them still shop. */
void Team_Die()
{
	for (int i = 0; i < TEAM; i++)
	{
		SetEntProp(g_iTeam[i], Prop_Data, "m_takedamage", 2);
		ForcePlayerSuicide(g_iTeam[i]);
	}
	Check(Team_Up() == 0, "the whole team is dead (%d are not)", Team_Up());
	// nobody would get these
	Buy(g_iScout, "heal", 0);
	Buy(g_iScout, "crits", 0);
	Buy(g_iScout, "uber", 0);
	Buy(g_iScout, "teamspeed", 0);
	// the same class again: it waits for them
	Pick(g_iTeam[2], "buy:0:6000", 6000, "the menu of a player who died");
	// another class next: the buff would be over before they are back
	FakeClientCommand(g_iTeam[3], "joinclass medic");
	int next = GetEntProp(g_iTeam[3], Prop_Send, "m_iDesiredPlayerClass");
	LogMessage("UPTEST joinclass of a dead player in a wave: the next class is %d, wanted %d", next, TFClass_Medic);
	if (next != view_as<int>(TFClass_Medic))
	{
		SetEntProp(g_iTeam[3], Prop_Send, "m_iDesiredPlayerClass", TFClass_Medic);
	}
	Buy(g_iTeam[3], "regen", 0);
	Pick(g_iTeam[3], "buy:0:6000", 0, "the menu of a player who comes back as another class");
	g_iWait = 1;
}

void Team_Back()
{
	for (int i = 0; i < TEAM; i++)
	{
		if (i != 3)
		{
			Near(Attribute(g_iTeam[i], SPEED), 1.1, "the move speed buff after a death");
			Near(Attribute(g_iTeam[i], RELOAD), 0.85, "the reload buff after a death");
		}
	}
	int robot = Robot();
	if (robot > 0)
	{
		SetEntityHealth(robot, 20000);
		float bought = Hit(robot, g_iTeam[2]), plain = Hit(robot, g_iTeam[3]);
		Near(bought, plain * 1.3, "the damage buff that was bought while dead");
	}
	Check(TF2_GetPlayerClass(g_iTeam[3]) == TFClass_Medic, "the Demoman is a Medic now");
	Check(Attribute(g_iTeam[3], SPEED) == NO_ATTR, "their buffs are over");
	Pick(g_iTeam[4], "buy:0:3000", 0, "a price that went up since the menu opened");
	Pick(g_iTeam[4], "buy:0:6000", 6000, "the price as it is");
	Pick(g_iTeam[4], "buy:99:1", 0, "a line that is no buff");
	Pick(g_iTeam[4], "put:9:10000:5000", 0, "a team buff during the wait");
	Gift(g_iTeam[1], 1000 - Cash(g_iTeam[1]));
	Check(Cash(g_iTeam[1]) == 1000, "the Sniper has 1000 left: %d", Cash(g_iTeam[1]));
	Buy(g_iTeam[1], "speed", 0);
	Pick(g_iTeam[1], "buy:3:3000", 0, "not enough cash");
}

/** Crits for 8000: the Sniper promises 1000 and spends it, so the ninth player has to put in the last part. */
void Team_ChipIn()
{
	FakeClientCommand(g_iTeam[1], "sm_buffs crits 5000"); // has 1000
	Team_Count();
	Gift(g_iTeam[1], -500);
	for (int i = 0; i < TEAM; i++)
	{
		if (i != 1 && i != 4)
		{
			FakeClientCommand(g_iTeam[i], "sm_buffs crits 1000");
		}
	}
	Check(Cash(g_iTeam[1]) == 500, "who spent what they promised pays nothing: %d left", Cash(g_iTeam[1]));
	Team_Paid(0, 1, "a team buff that is not complete");
	Check(!TF2_IsPlayerInCondition(g_iScout, TFCond_CritCanteen), "no crits before it is paid");
	FakeClientCommand(g_iTeam[4], "sm_buffs crits 1000");
	Team_Paid(1000, 1, "a team buff paid together");
	Check(Cash(g_iTeam[1]) == 500, "the Sniper still has 500: %d", Cash(g_iTeam[1]));
	int covered = 0;
	for (int i = 0; i < TEAM; i++)
	{
		covered += TF2_IsPlayerInCondition(g_iTeam[i], TFCond_CritCanteen) ? 1 : 0;
	}
	Check(covered == TEAM, "crits for %d of %d", covered, TEAM);
	Buy(g_iTeam[5], "crits", 0); // not twice
}

/** One who put in leaves, and then the wave is lost before the price is reached. */
void Team_LoseWithPot()
{
	Team_Count();
	FakeClientCommand(g_iTeam[7], "sm_buffs uber 5000");
	FakeClientCommand(g_iTeam[2], "sm_buffs uber 2000");
	KickClientEx(g_iTeam[7], "test");
	g_iTeam[7] = 0;
	FakeClientCommand(g_iTeam[5], "sm_buffs uber 4000"); // 6000 of 10000 without the one who left
	Team_Paid(0, -1, "a team buff after one who put in left");
	Check(!TF2_IsPlayerInCondition(g_iScout, TFCond_UberchargedCanteen), "no uber without the one who left");
	g_iTries = 0;
	LoseWave();
	g_iWait = 2;
}
