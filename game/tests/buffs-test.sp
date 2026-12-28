// Test plugin of game/tests/buffs.sh (titantf/titan#2006): two bots buy buffs with !buffs in a wave on TF2's own Decoy,
// next to the real titan-mvm built with TITAN_BOTS_BUY. Never on a live server.
//
//   bufftest       the cash first: buy, refund, class change, rejoin, lost wave. Then what each buff does.
//   bufftest team  a full team, one of each class: buffs-test-team.sp
//   bufftest sentries   at most two disposable sentries (titantf/titan#3467): buffs-test-sentries.sp
//   bufftest hud   a too long on-screen text (titantf/titan#3504): buffs-test-hud.sp
//   bufftest off   titan_mvm_buffs 0: nothing can be bought
//
// TF2 keeps what a player spent by Steam id and gives a bot that comes back a new one, so its cash starts over. A
// player keeps theirs. So the Engineer leaves and comes back, for the buffs only, and the Scout stays for the cash.
// The extra cash comes from TF2's own RemoveCurrency with a number below zero, so TF2's count knows about it.
// Lines: "UPTEST ok: ...", "UPTEST FAIL: ...", at the end "UPTEST DONE".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

#define GIFT 90000
#define NO_ATTR -777.0
#define SPEED "SET BONUS: move speed set bonus"
#define RELOAD "faster reload rate"

char g_sMode[16];
int g_iStep;
int g_iWait;
int g_iFails;
int g_iTries;
int g_iScout;
int g_iEngineer;
int g_iOut = -1;      // takes a number from a script: its "speed"
int g_iStart;         // the Scout's cash at the checkpoint
int g_iCash;          // ... when it was last looked at
float g_fDamage;      // of the last hit
float g_fPlain;       // of a hit without a buff
bool g_bMortal;       // the Engineer can die
Handle g_hTimer;

#include "buffs-test-help.sp"
#include "buffs-test-team.sp"
#include "buffs-test-sentries.sp"
#include "buffs-test-hud.sp"

public Plugin myinfo =
{
	name = "Titan test: buffs",
	author = "Titan",
	description = "Buys buffs with two bots",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("bufftest", Command_Test);
	// SourceMod tells of a condition that ended when the game makes a snapshot, and there is one for a bot only with this.
	ConVar stress = FindConVar("sv_stressbots");
	if (stress != null)
	{
		stress.Flags &= ~FCVAR_CHEAT;
		stress.IntValue = 1;
	}
}

public void OnMapStart()
{
	g_hTimer = null;
	g_iOut = -1;
}

void Check(bool ok, const char[] format, any ...)
{
	char text[400];
	VFormat(text, sizeof(text), format, 3);
	g_iFails += ok ? 0 : 1;
	LogMessage("UPTEST %s: %s", ok ? "ok" : "FAIL", text);
}

Action Command_Test(int args)
{
	strcopy(g_sMode, sizeof(g_sMode), "on");
	if (args > 0)
	{
		GetCmdArg(1, g_sMode, sizeof(g_sMode));
	}
	g_iStep = StrEqual(g_sMode, "off") ? 90 : StrEqual(g_sMode, "team") ? 60 : StrEqual(g_sMode, "sentries") ? 80
		: StrEqual(g_sMode, "hud") ? 76 : 0;
	g_iWait = 0;
	g_iFails = 0;
	g_iTries = 0;
	delete g_hTimer;
	g_hTimer = CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

Action End()
{
	LogMessage("UPTEST DONE %s fails=%d", g_sMode, g_iFails);
	g_hTimer = null;
	return Plugin_Stop;
}

Action Tick(Handle timer)
{
	Player(g_iScout, false);
	Player(g_iEngineer, g_bMortal);
	for (int i = 1; i < TEAM - 1; i++)
	{
		Player(g_iTeam[i], false);
	}
	if (g_iWait > 0)
	{
		g_iWait--;
		return Plugin_Continue;
	}
	int step = g_iStep++;
	if (step >= 90)
	{
		Off();
		return End();
	}
	if (step >= 80)
	{
		return SentrySteps(step);
	}
	if (step >= 76)
	{
		return HudSteps(step);
	}
	if (step >= 60)
	{
		return TeamSteps(step);
	}
	return step < 40 ? CashSteps(step) : EffectSteps(step);
}

// ---- the cash ----

Action CashSteps(int step)
{
	switch (step)
	{
		case 0:
		{
			g_iScout = CreateFakeClient("Test Scout");
			g_iEngineer = CreateFakeClient("Test Engineer");
			g_iOut = CreateEntityByName("info_target");
			DispatchSpawn(g_iOut);
			g_iWait = 2;
		}
		case 1:
		{
			Join(g_iScout, TFClass_Scout);
			Join(g_iEngineer, TFClass_Engineer);
			g_iWait = 4;
		}
		case 2:
		{
			if (!Here(g_iScout) || !Here(g_iEngineer))
			{
				Check(false, "the bots are not in the game");
				return End();
			}
			FakeClientCommand(g_iScout, "sm_autoupgrade off");
			FakeClientCommand(g_iEngineer, "sm_autoupgrade off");
			Gift(g_iScout, GIFT);
			Script(g_iScout, "self.GrantOrRemoveAllUpgrades(true, true)"); // TF2 sets the cash from its own count
			ServerCommand("tf_mvm_checkpoint");
			g_iWait = 2;
		}
		case 3:
		{
			g_iStart = Cash(g_iScout);
			Check(g_iStart >= GIFT, "the Scout starts with %d cash", g_iStart);
			Buy(g_iScout, "speed", 1500);
			Buy(g_iScout, "speed", 3000);
			Buy(g_iScout, "speed", 0); // the limit
			Buy(g_iScout, "crits", 0); // team buffs are for a wave
			Buy(g_iScout, "repair", 0); // not an Engineer
			Near(Attribute(g_iScout, SPEED), 1.2, "two move speed buffs");
			Buy(g_iScout, "reload", 2000);
			g_iCash = Cash(g_iScout);
			g_iWait = 1;
		}
		case 4:
		{
			int cost = Upgrade(g_iScout, "move speed bonus");
			Check(cost > 0, "a station upgrade is bought for %d", cost);
			Check(Attribute(g_iScout, "move speed bonus") != NO_ATTR, "the station upgrade is there");
			Script(g_iScout, "self.GrantOrRemoveAllUpgrades(true, true)");
			Check(Cash(g_iScout) == g_iCash, "a refund gives back the upgrade and not the buffs: %d, should be %d", Cash(g_iScout), g_iCash);
			g_iWait = 3;
		}
		case 5:
		{
			Check(Attribute(g_iScout, "move speed bonus") == NO_ATTR, "the refund took the station upgrade");
			Near(Attribute(g_iScout, SPEED), 1.2, "the move speed buff after a refund");
			Near(Attribute(g_iScout, RELOAD), 0.85, "the reload buff after a refund");
			StartWave();
			g_iWait = 5;
		}
		case 6:
		{
			if (!Fighting() && ++g_iTries < 6)
			{
				StartWave();
				g_iStep = 6;
				g_iWait = 8;
				return Plugin_Continue;
			}
			Check(Fighting(), "a wave is running");
			ServerCommand("nb_stop 1"); // the robots stand still, so they do not end the wave
			Near(Attribute(g_iScout, SPEED), 1.2, "a buff bought between waves lasts in the wave");
			g_iTries = 0;
			g_iWait = 12;
		}
		case 7:
		{
			int robot = Robot();
			Check(robot > 0, "there is a robot to shoot at");
			g_fPlain = Hit(robot, g_iScout);
			Buy(g_iScout, "damage", 3000);
			Near(Hit(robot, g_iScout), g_fPlain * 1.15, "the damage with one buff");
			Buy(g_iScout, "damage", 6000);
			Near(Hit(robot, g_iScout), g_fPlain * 1.3, "the damage with two buffs");
			g_fPlain = Hit(g_iScout, robot);
			Buy(g_iScout, "resist", 2500);
			Near(Hit(g_iScout, robot), g_fPlain * 0.9, "the damage taken with one buff");
			Buy(g_iScout, "regen", 1500);
			SetEntityHealth(g_iScout, 50);
			g_iWait = 4;
		}
		case 8:
		{
			int health = GetClientHealth(g_iScout);
			Check(health > 55 && health < 80, "the health goes up slowly: 50 to %d", health);
			g_iCash = Cash(g_iScout);
			TF2_SetPlayerClass(g_iScout, TFClass_Soldier);
			TF2_RespawnPlayer(g_iScout);
			g_iWait = 3;
		}
		case 9:
		{
			Check(Cash(g_iScout) == g_iCash, "a class change leaves the cash alone: %d, should be %d", Cash(g_iScout), g_iCash);
			Check(Attribute(g_iScout, SPEED) == NO_ATTR, "a class change ends the move speed buff");
			Check(Attribute(g_iScout, RELOAD) == NO_ATTR, "a class change ends the reload buff");
			Buy(g_iScout, "reload", 4000); // the first one still counts for the price
			Near(Attribute(g_iScout, RELOAD), 0.85, "the reload buff as the new class");
			Gift(g_iEngineer, GIFT);
			Buy(g_iEngineer, "reload", 2000);
			KickClient(g_iEngineer, "test");
			g_iEngineer = 0;
			g_iWait = 3;
		}
		case 10:
		{
			g_iEngineer = CreateFakeClient("Test Engineer");
			g_iWait = 2;
		}
		case 11:
		{
			Join(g_iEngineer, TFClass_Engineer);
			g_iWait = 4;
		}
		case 12:
		{
			if (!Here(g_iEngineer))
			{
				Check(false, "the Engineer did not come back");
				return End();
			}
			FakeClientCommand(g_iEngineer, "sm_autoupgrade off");
			Near(Attribute(g_iEngineer, RELOAD), 0.85, "the reload buff after a rejoin");
			Gift(g_iEngineer, GIFT);
			Buy(g_iEngineer, "reload", 4000); // the one from before still counts for the price
			Near(Attribute(g_iEngineer, RELOAD), 0.7, "two reload buffs, one from before the rejoin");
			Check(Fighting(), "still the same wave");
			LoseWave();
			g_iWait = 10;
		}
		case 13:
		{
			bool back = GameRules_GetRoundState() != RoundState_TeamWin && Here(g_iScout) && Here(g_iEngineer);
			if (!back && ++g_iTries < 40)
			{
				g_iStep = 13;
				return Plugin_Continue;
			}
			g_iTries = 0;
			g_iWait = 3;
		}
		case 14:
		{
			Check(!Fighting(), "the wave was lost");
			Check(Cash(g_iScout) == g_iStart, "a lost wave gives back what the buffs cost: %d, should be %d", Cash(g_iScout), g_iStart);
			Check(Attribute(g_iScout, RELOAD) == NO_ATTR, "a lost wave ends the buffs");
			Buy(g_iScout, "speed", 1500); // the first price again
			Gift(g_iEngineer, GIFT);
			StartWave();
			g_iWait = 5;
			g_iStep = 40;
		}
	}
	return Plugin_Continue;
}

// ---- what they do ----

Action EffectSteps(int step)
{
	switch (step)
	{
		case 40:
		{
			if (!Fighting() && ++g_iTries < 6)
			{
				StartWave();
				g_iStep = 40;
				g_iWait = 8;
				return Plugin_Continue;
			}
			Check(Fighting(), "the second try of the wave is running");
			g_iTries = 0;
			g_iWait = 5;
		}
		case 41:
		{
			SetEntityHealth(g_iScout, 40);
			int ammo = GetEntProp(g_iScout, Prop_Data, "m_iAmmo", _, 1);
			SetEntProp(g_iScout, Prop_Data, "m_iAmmo", 0, _, 1);
			Buy(g_iScout, "heal", 4000);
			int filled = GetEntProp(g_iScout, Prop_Data, "m_iAmmo", _, 1);
			Check(GetClientHealth(g_iScout) > 100, "full health for the team: %d", GetClientHealth(g_iScout));
			Check(filled > 0 && filled >= ammo, "full ammo for the team: %d, before %d", filled, ammo);
			Buy(g_iScout, "uber", 0); // the shared wait
			Repair();
			g_iWait = 46;
		}
		case 42:
		{
			int scout = Cash(g_iScout), engineer = Cash(g_iEngineer);
			FakeClientCommand(g_iScout, "sm_buffs crits 3000");
			Check(Cash(g_iScout) == scout, "chipping in takes nothing before the price is reached");
			FakeClientCommand(g_iEngineer, "sm_buffs crits 90000");
			Check(scout - Cash(g_iScout) == 3000, "the Scout pays the 3000 they put in: %d", scout - Cash(g_iScout));
			Check(engineer - Cash(g_iEngineer) == 5000, "the Engineer pays the missing 5000: %d", engineer - Cash(g_iEngineer));
			Check(TF2_IsPlayerInCondition(g_iScout, TFCond_CritCanteen) && TF2_IsPlayerInCondition(g_iEngineer, TFCond_CritCanteen), "crits for both");
			CanteenEnds(TFCond_CritCanteen);
			g_iWait = 10;
		}
		case 43:
		{
			Check(!TF2_IsPlayerInCondition(g_iScout, TFCond_CritCanteen), "the crits are over");
			g_iWait = 36;
		}
		case 44:
		{
			Buy(g_iScout, "respawn", 0); // nobody is dead
			g_bMortal = true;
			SetEntProp(g_iEngineer, Prop_Data, "m_takedamage", 2);
			ForcePlayerSuicide(g_iEngineer);
			g_iWait = 1;
		}
		case 45:
		{
			Check(!IsPlayerAlive(g_iEngineer), "the Engineer is dead");
			Buy(g_iScout, "respawn", 4000);
			Check(IsPlayerAlive(g_iEngineer), "the Engineer is back at once");
			g_bMortal = false;
			g_iWait = 46;
		}
		case 46:
		{
			Buy(g_iScout, "uber", 10000);
			Check(TF2_IsPlayerInCondition(g_iScout, TFCond_UberchargedCanteen) && TF2_IsPlayerInCondition(g_iEngineer, TFCond_UberchargedCanteen), "uber for both");
			CanteenEnds(TFCond_UberchargedCanteen);
			g_iWait = 46;
		}
		case 47:
		{
			Buy(g_iScout, "teamspeed", 3000);
			Check(TF2_IsPlayerInCondition(g_iScout, TFCond_SpeedBuffAlly) && TF2_IsPlayerInCondition(g_iEngineer, TFCond_SpeedBuffAlly), "speed for both");
			Check(Fighting(), "still the same wave at the end");
			Near(Attribute(g_iScout, SPEED), 1.1, "the move speed buff lasts the whole wave");
			CreateEvent("mvm_wave_complete").Fire(); // as at a won wave
			Check(Attribute(g_iScout, SPEED) == NO_ATTR, "a won wave ends the buffs");
			Buy(g_iScout, "speed", 1500);
			return End();
		}
	}
	return Plugin_Continue;
}

/**
 * What TF2 does when a canteen of this kind runs out: the condition ends, however long it had left. A second after
 * the buy: SourceMod compares what goes over the network, so it does not see one that comes and ends in one tick.
 */
void CanteenEnds(TFCond condition)
{
	CreateTimer(1.0, Timer_CanteenEnds, condition, TIMER_FLAG_NO_MAPCHANGE);
}

Action Timer_CanteenEnds(Handle timer, TFCond condition)
{
	Check(TF2_IsPlayerInCondition(g_iScout, condition), "condition %d: on until the canteen ends", condition);
	TF2_RemoveCondition(g_iScout, condition);
	Check(!TF2_IsPlayerInCondition(g_iScout, condition), "condition %d: the canteen ends it", condition);
	CreateTimer(2.0, Timer_Kept, condition, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(8.0, Timer_NotLonger, condition, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

/** The buff was bought for longer: the Scout has the rest of it. */
Action Timer_Kept(Handle timer, TFCond condition)
{
	Check(TF2_IsPlayerInCondition(g_iScout, condition), "condition %d: the bought buff goes on after the canteen", condition);
	return Plugin_Stop;
}

Action Timer_NotLonger(Handle timer, TFCond condition)
{
	Check(!TF2_IsPlayerInCondition(g_iScout, condition), "condition %d: and ends with its own time", condition);
	return Plugin_Stop;
}

/** A sentry of the Engineer that is hurt and empty, as nextdeath.sp makes one. */
void Repair()
{
	Buy(g_iEngineer, "repair", 0); // no buildings
	float at[3];
	GetClientAbsOrigin(g_iEngineer, at);
	at[0] += 80.0;
	int sentry = CreateEntityByName("obj_sentrygun");
	DispatchKeyValueVector(sentry, "origin", at);
	SetEntProp(sentry, Prop_Send, "m_iTeamNum", GetClientTeam(g_iEngineer));
	DispatchSpawn(sentry);
	SetEntPropEnt(sentry, Prop_Send, "m_hBuilder", g_iEngineer);
	SetEntProp(sentry, Prop_Send, "m_bBuilding", 0);
	SetEntProp(sentry, Prop_Send, "m_bPlacing", 0);
	int most = GetEntProp(sentry, Prop_Send, "m_iMaxHealth");
	SetVariantInt(most / 2);
	AcceptEntityInput(sentry, "RemoveHealth"); // SetHealth changes the most it can have too
	SetEntProp(sentry, Prop_Send, "m_iAmmoShells", 3);
	LogMessage("UPTEST sentry before: %d of %d health, %d shells", GetEntProp(sentry, Prop_Send, "m_iHealth"), most, GetEntProp(sentry, Prop_Send, "m_iAmmoShells"));
	Buy(g_iEngineer, "repair", 1500);
	int health = GetEntProp(sentry, Prop_Send, "m_iHealth"), shells = GetEntProp(sentry, Prop_Send, "m_iAmmoShells");
	Check(health == most && most > 0, "the sentry is repaired: %d of %d", health, most);
	Check(shells >= 100, "the sentry is refilled: %d shells", shells);
	Buy(g_iEngineer, "repair", 0); // nothing to repair
	RemoveEntity(sentry);
}

void Off()
{
	if (!Here(g_iScout))
	{
		Check(false, "off: the Scout is not in the game");
		return;
	}
	Buy(g_iScout, "damage", 0);
	Check(Attribute(g_iScout, SPEED) == NO_ATTR, "off: the buffs that were bought are over");
}
