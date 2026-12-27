// Test plugin of game/tests/revives.sh (titantf/titan#901): bots fall and get each other up, next to the real titan-revives
// built with TITAN_BOTS_REVIVE. Never on a live server.
//
//   revtest map     all nine classes, everything that can go wrong during a revive, a full team, a low ceiling, a round
//                   that ends, the respawn that waits. Its last revive is cut by the change to mvm_decoy.
//   revtest again   nine classes and the ceiling once more, for the plugin's own heal (without its gamedata)
//   revtest mvm     a revive in a wave, one while the wave is lost and one while it is won
//
// A bot stands still, so it is put where it should be. What a player sees comes from the user messages sent to the bot:
// the box (HudNotifyCustom) and the line (HudMsg). TF2's prompt comes from its events.
// Lines: "REVTEST ok: ...", "REVTEST FAIL: ...", at the end "REVTEST DONE <mode>".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

#define REDS 12
#define BOTS 14 // and two enemies
#define SPOTS BOTS
#define SPOT_GAP 230.0
#define STEP_AGAIN 60
#define STEP_MVM 80

char g_sClass[][] = { "nobody", "Scout", "Sniper", "Soldier", "Demoman", "Medic", "Heavy", "Pyro", "Spy", "Engineer" };

char g_sMode[16];
int g_iStep;
int g_iRound;
int g_iTries;
int g_iFails;
int g_iWanted;                  // how many bots this mode has
int g_iBot[BOTS];
int g_iClass[BOTS];             // as they died
int g_iProp = INVALID_ENT_REFERENCE;
float g_fNext;
float g_fSpot[SPOTS][3];
float g_fDeath[BOTS][3];
int g_iSpawns[MAXPLAYERS + 1];  // since their last death, like the next one
int g_iDone[MAXPLAYERS + 1];
bool g_bPrompt[MAXPLAYERS + 1]; // TF2's prompt is on their screen
char g_sBox[MAXPLAYERS + 1][192];
float g_fLine[MAXPLAYERS + 1];  // when they last got a line that is not empty
Handle g_hTimer;

#include "revives-test-help.sp"
#include "revives-test-mvm.sp"
#include "revives-test-trouble.sp"

public Plugin myinfo =
{
	name = "Titan test: revives",
	author = "Titan",
	description = "Bots revive each other",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("revtest", Command_Test);
	HookEvent("player_spawn", Event_Spawn);
	HookEvent("revive_player_complete", Event_Complete);
	HookEvent("revive_player_notify", Event_Notify);
	HookEvent("revive_player_stopped", Event_Stopped);
	HookUserMessage(GetUserMessageId("HudNotifyCustom"), OnBox);
	HookUserMessage(GetUserMessageId("HudMsg"), OnLine);
}

public void OnMapStart()
{
	g_hTimer = null;
	g_iProp = INVALID_ENT_REFERENCE;
	PrecacheModel("models/props_gameplay/resupply_locker.mdl");
	for (int client = 1; client <= MaxClients; client++)
	{
		g_fLine[client] = 0.0;
	}
}

public void Event_Spawn(Event event, const char[] name, bool dontBroadcast)
{
	int client = GetClientOfUserId(event.GetInt("userid"));
	g_iSpawns[client]++;
	g_bPrompt[client] = false;
}

public void Event_Complete(Event event, const char[] name, bool dontBroadcast)
{
	g_iDone[event.GetInt("entindex")]++;
}

public void Event_Notify(Event event, const char[] name, bool dontBroadcast)
{
	g_bPrompt[event.GetInt("entindex")] = true;
}

/** TF2's client closes its prompt whoever the event names. */
public void Event_Stopped(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_bPrompt[client] = false;
	}
}

public Action OnBox(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	char text[192];
	msg.ReadString(text, sizeof(text));
	for (int i = 0; i < count; i++)
	{
		strcopy(g_sBox[players[i]], sizeof(g_sBox[]), text);
	}
	return Plugin_Continue;
}

public Action OnLine(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	char text[256];
	msg.ReadByte(); // channel
	msg.ReadFloat();
	msg.ReadFloat();
	for (int i = 0; i < 9; i++) // two colours and the effect
	{
		msg.ReadByte();
	}
	for (int i = 0; i < 4; i++) // fades, hold, effect time
	{
		msg.ReadFloat();
	}
	msg.ReadString(text, sizeof(text));
	for (int i = 0; i < count; i++)
	{
		g_fLine[players[i]] = text[0] != '\0' ? GetGameTime() : 0.0;
	}
	return Plugin_Continue;
}

void Check(bool ok, const char[] format, any ...)
{
	char text[400];
	VFormat(text, sizeof(text), format, 3);
	g_iFails += ok ? 0 : 1;
	LogMessage("REVTEST %s: %s", ok ? "ok" : "FAIL", text);
}

Action Command_Test(int args)
{
	GetCmdArg(1, g_sMode, sizeof(g_sMode));
	g_iStep = StrEqual(g_sMode, "again") ? STEP_AGAIN : StrEqual(g_sMode, "mvm") ? STEP_MVM : 0;
	g_iWanted = StrEqual(g_sMode, "mvm") ? 6 : BOTS;
	g_iRound = 0;
	g_iTries = 0;
	g_iFails = 0;
	g_fNext = 0.0;
	delete g_hTimer;
	g_hTimer = CreateTimer(0.1, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

Action End()
{
	LogMessage("REVTEST DONE %s fails=%d", g_sMode, g_iFails);
	g_hTimer = null;
	return Plugin_Stop;
}

Action Tick(Handle timer)
{
	if (g_iStep >= STEP_MVM)
	{
		for (int i = 0; i < g_iWanted; i++)
		{
			if (In(g_iBot[i])) // TF2 counts no bot as a defender
			{
				SetEntityFlags(g_iBot[i], GetEntityFlags(g_iBot[i]) & ~FL_FAKECLIENT);
			}
		}
	}
	if (GetGameTime() < g_fNext)
	{
		return Plugin_Continue;
	}
	int step = g_iStep++;
	if (step >= STEP_MVM)
	{
		return MvmSteps(step);
	}
	if (step >= STEP_AGAIN)
	{
		return AgainSteps(step);
	}
	return step < 20 ? StartSteps(step) : TroubleSteps(step);
}

void Wait(float seconds)
{
	g_fNext = GetGameTime() + seconds;
}

// ---- the start and the nine classes ----

Action StartSteps(int step)
{
	switch (step)
	{
		case 0:
		{
			Refill();
			Wait(2.0);
		}
		case 1:
		{
			ReadyAll();
			ServerCommand("mp_waitingforplayers_cancel 1"); // the round starts again when TF2 stops waiting
			Wait(3.0);
		}
		case 2:
		{
			if ((GameRules_GetRoundState() != RoundState_RoundRunning || GameRules_GetProp("m_bInWaitingForPlayers") || GameRules_GetPropFloat("m_flRestartRoundTime") > 0.0) && ++g_iTries < 40)
			{
				g_iStep = 2;
				Wait(2.0);
				return Plugin_Continue;
			}
			float centre[3];
			Middle("team_control_point", centre);
			int places = Spots_Find(centre, 450.0);
			Check(places == SPOTS, "%d of %d free places", places, SPOTS);
			Check(!GameRules_GetProp("m_bInWaitingForPlayers"), "the real round runs");
			if (places < SPOTS)
			{
				return End();
			}
			Waves(60);
			ReadyAll();
			g_iRound = 0;
			Wait(1.0);
		}
		case 3:
			Classes_Fall();
		case 4:
			Classes_Go();
		case 5:
			Classes_Running();
		case 6:
		{
			if (Classes_Up())
			{
				g_iStep = 3;
				return Plugin_Continue;
			}
			Check_Clean("after the nine classes");
			g_iStep = 20;
		}
	}
	return Plugin_Continue;
}

/** Three fall and the three of the next classes help, three times: each class is on both sides once. */
void Classes_Fall()
{
	ReadyAll();
	ForgetAll();
	for (int i = 0; i < 3; i++)
	{
		Kill(g_iRound * 3 + i);
	}
	Wait(0.7);
}

int Classes_Helper(int i)
{
	return (g_iRound + 1) % 3 * 3 + i;
}

void Classes_Go()
{
	for (int i = 0; i < 3; i++)
	{
		Check_Marker(g_iRound * 3 + i);
		Go(Classes_Helper(i), g_iRound * 3 + i);
	}
	Wait(2.0);
}

void Classes_Running()
{
	for (int i = 0; i < 3; i++)
	{
		Check_Running(g_iRound * 3 + i, Classes_Helper(i));
	}
	Check(Beams() == 3, "three heal beams: %d", Beams());
	Wait(3.5);
}

/** True: there is another round. */
bool Classes_Up()
{
	for (int i = 0; i < 3; i++)
	{
		Check_Up(g_iRound * 3 + i);
		Check_Paid(Classes_Helper(i), 1);
	}
	return ++g_iRound < 3;
}

// ---- once more ----

Action AgainSteps(int step)
{
	switch (step)
	{
		case 60:
			Classes_Fall();
		case 61:
			Classes_Go();
		case 62:
			Classes_Running();
		case 63:
		{
			if (Classes_Up())
			{
				g_iStep = 60;
			}
		}
		case 64, 65, 66:
			Ceiling(step - 64);
		case 67: // two at once, and somebody is on the way when the plugin or the map goes
		{
			Check_Clean("after the nine classes");
			ReadyAll();
			ForgetAll();
			Kill(0);
			Kill(3);
			Wait(0.7);
		}
		case 68:
		{
			Marker_Room(0);
			GoBeside(1, 0);
			GoBeside(2, 0);
			Go(4, 3);
			Wait(2.8);
		}
		case 69:
		{
			Check_Up(0);
			Check_AtMarker(0);
			Check_Paid(1, 1);
			Check_Paid(2, 1);
			Check_Running(3, 4);
			FindConVar("titan_revive_seconds").FloatValue = 60.0; // it still runs when the script goes on
			return End();
		}
	}
	return Plugin_Continue;
}
