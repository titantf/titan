// Test plugin of game/tests/mvm-midwave.sh: up to four bots, "Mate 1" to "Mate 4", who join, leave, come back, go to the
// spectators and go down as players do, next to the real titan-mvm. Never on a live server.
//
//   mw_join <n> <class>     the mate comes to the server, joins RED and picks the class
//   mw_leave <n>            ... leaves the server
//   mw_spec <n>, mw_red <n> ... types jointeam spectate, jointeam red
//   mw_kill <n>             ... goes down (TF2 takes one suicide in 5 s, so it is tried until it works)
//   mw_revive <n>           ... spawns, as with a revive
//   mw_buyback <n>          ... types td_buyback
//   mw_spend <n> <cash>     ... has this much less cash
//   mw_wave                 the next wave starts
//   mw_robots <0 | 1>       0 the robots stand still, 1 they die as they come, so the wave is won
//   mw_look                 how everyone is
//
// Lines: "MW loaded", "MW wave runs", "MW wave over",
// "MW mate <n>: team <t> alive <0 | 1> cash <c> gravity <g> state <TF2's state of a player, 0 plays, 3 dies> observer <mode> thinks <commands since the last second>
// dying <seconds> behind <ticks their clock is behind the server's> ragdoll <0 | 1>
// life <TF2's m_lifeState, 0 lives, 1 dies, 2 dead, 3 may respawn> dead for <seconds since TF2's time of death>
// states <times TF2 ran the code of their state since the last second>",
// "MW respawns: every <RED's respawn time> next in <seconds>",
// "MW mate <n>: gone", "MW look done: <setup | wave | other>".
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <sdkhooks>
#include <tf2>
#include <tf2_stocks>

#define MATES 4
#define STILL 3 // seconds
#define HANGS 15 // seconds; TF2 lets a player out of the dying state after 6.4 s

int g_iMate[MATES + 1];         // client, 0 for not here
char g_sClass[MATES + 1][16];   // the class to pick
bool g_bJoins[MATES + 1];       // is not on RED with a class yet
bool g_bDies[MATES + 1];        // has to go down
int g_iThinks[MATES + 1];       // commands they ran since the last tick of a second
int g_iStates[MATES + 1];       // times TF2 ran their PreThink since the last tick of a second
int g_iStill[MATES + 1];        // seconds they are in TF2's dying state without a command
int g_iDying[MATES + 1];        // seconds they are in TF2's dying state
bool g_bRobotsDie;
bool g_bRuns;

public Plugin myinfo =
{
	name = "Titan test: the middle of a wave",
	author = "Titan",
	description = "Bots who come and go in a wave",
	version = "1.0.0",
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	RegServerCmd("mw_join", Command_Join);
	RegServerCmd("mw_leave", Command_Leave);
	RegServerCmd("mw_spec", Command_Spec);
	RegServerCmd("mw_red", Command_Red);
	RegServerCmd("mw_kill", Command_Kill);
	RegServerCmd("mw_revive", Command_Revive);
	RegServerCmd("mw_buyback", Command_Buyback);
	RegServerCmd("mw_spend", Command_Spend);
	RegServerCmd("mw_wave", Command_Wave);
	RegServerCmd("mw_robots", Command_Robots);
	RegServerCmd("mw_look", Command_Look);
}

public void OnMapStart()
{
	for (int n = 0; n <= MATES; n++)
	{
		g_iMate[n] = 0;
		g_iStill[n] = 0;
		g_iDying[n] = 0;
		g_bJoins[n] = false;
		g_bDies[n] = false;
	}
	g_bRuns = false;
	CreateTimer(1.0, Tick, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	LogMessage("MW loaded");
}

public void OnClientDisconnect(int client)
{
	for (int n = 1; n <= MATES; n++)
	{
		if (g_iMate[n] == client)
		{
			g_iMate[n] = 0;
			g_bJoins[n] = false;
			g_bDies[n] = false;
		}
	}
}

/** The mate of the command's first argument, 0 when there is none or, with `here`, they are not on the server. */
int Mate(bool here)
{
	char value[8];
	GetCmdArg(1, value, sizeof(value));
	int n = StringToInt(value);
	if (n < 1 || n > MATES || (here && !Here(n)))
	{
		LogMessage("MW no mate %s", value);
		return 0;
	}
	return n;
}

bool Here(int n)
{
	return g_iMate[n] > 0 && IsClientInGame(g_iMate[n]);
}

/** TF2 gives a bot no team, cash or ready state of a player, so for TF2 these are players. The robots do not hurt them. */
void AsPlayer(int n)
{
	int client = g_iMate[n];
	if (g_iStill[n] < STILL)
	{
		SetEntityFlags(client, GetEntityFlags(client) & ~FL_FAKECLIENT);
	}
	SetEntProp(client, Prop_Data, "m_takedamage", 0);
}

void Type(int n, const char[] command)
{
	AsPlayer(n);
	FakeClientCommand(g_iMate[n], "%s", command);
}

Action Command_Join(int args)
{
	int n = Mate(false);
	if (n == 0 || g_iMate[n] != 0)
	{
		return Plugin_Handled;
	}
	GetCmdArg(2, g_sClass[n], sizeof(g_sClass[]));
	char name[16];
	FormatEx(name, sizeof(name), "Mate %d", n);
	g_iMate[n] = CreateFakeClient(name);
	g_bJoins[n] = g_iMate[n] > 0;
	if (g_bJoins[n])
	{
		SDKHook(g_iMate[n], SDKHook_PreThink, Hook_PreThink);
	}
	return Plugin_Handled;
}

Action Command_Leave(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		SetEntityFlags(g_iMate[n], GetEntityFlags(g_iMate[n]) | FL_FAKECLIENT);
		KickClient(g_iMate[n], "Left");
	}
	return Plugin_Handled;
}

Action Command_Spec(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		Type(n, "jointeam spectate");
	}
	return Plugin_Handled;
}

Action Command_Red(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		Type(n, "jointeam red");
	}
	return Plugin_Handled;
}

Action Command_Kill(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		g_bDies[n] = true;
	}
	return Plugin_Handled;
}

Action Command_Revive(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		TF2_RespawnPlayer(g_iMate[n]);
	}
	return Plugin_Handled;
}

Action Command_Buyback(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		Type(n, "td_buyback");
	}
	return Plugin_Handled;
}

Action Command_Spend(int args)
{
	int n = Mate(true);
	if (n != 0)
	{
		char value[16];
		GetCmdArg(2, value, sizeof(value));
		int cash = GetEntProp(g_iMate[n], Prop_Send, "m_nCurrency");
		SetEntProp(g_iMate[n], Prop_Send, "m_nCurrency", cash - StringToInt(value));
	}
	return Plugin_Handled;
}

Action Command_Wave(int args)
{
	int ready;
	for (int n = 1; n <= MATES; n++)
	{
		if (Here(n) && GetClientTeam(g_iMate[n]) == 2)
		{
			Type(n, "tournament_player_readystate 1");
			ready++;
		}
	}
	if (ready == 0)
	{
		LogMessage("MW nobody is on RED");
		return Plugin_Handled;
	}
	FindConVar("tf_mvm_min_players_to_start").IntValue = 0;
	GameRules_SetProp("m_bAwaitingReadyRestart", 0);
	GameRules_SetPropFloat("m_flRestartRoundTime", GetGameTime() + 1.0);
	return Plugin_Handled;
}

Action Command_Robots(int args)
{
	char value[8];
	GetCmdArg(1, value, sizeof(value));
	g_bRobotsDie = StringToInt(value) != 0;
	ConVar stop = FindConVar("nb_stop"); // set here: from the console it asks for sv_cheats
	if (stop != null)
	{
		stop.IntValue = g_bRobotsDie ? 0 : 1;
	}
	return Plugin_Handled;
}

Action Command_Look(int args)
{
	for (int n = 1; n <= MATES; n++)
	{
		if (!Here(n))
		{
			LogMessage("MW mate %d: gone", n);
			continue;
		}
		int client = g_iMate[n];
		LogMessage("MW mate %d: team %d alive %d cash %d gravity %.2f state %d observer %d thinks %d dying %d behind %d ragdoll %d life %d dead for %.1f states %d", n, GetClientTeam(client), IsPlayerAlive(client) ? 1 : 0,
			GetEntProp(client, Prop_Send, "m_nCurrency"), GetEntityGravity(client), GetEntProp(client, Prop_Send, "m_nPlayerState"),
			GetEntProp(client, Prop_Send, "m_iObserverMode"), g_iThinks[n], g_iDying[n],
			GetGameTickCount() - GetEntProp(client, Prop_Send, "m_nTickBase"), GetEntPropEnt(client, Prop_Send, "m_hRagdoll") != -1 ? 1 : 0,
			GetEntProp(client, Prop_Send, "m_lifeState"), GetGameTime() - GetEntPropFloat(client, Prop_Send, "m_flDeathTime"), g_iStates[n]);
	}
	LogMessage("MW respawns: every %.1f next in %.1f", GameRules_GetPropFloat("m_TeamRespawnWaveTimes", 2),
		GameRules_GetPropFloat("m_flNextRespawnWave", 2) - GetGameTime());
	if (Fighting())
	{
		LogMessage("MW look done: wave");
	}
	else if (GameRules_GetRoundState() == RoundState_BetweenRounds)
	{
		LogMessage("MW look done: setup");
	}
	else
	{
		LogMessage("MW look done: other");
	}
	return Plugin_Handled;
}

/** TF2 runs the code of a player's state, such as the dying one, from here. */
void Hook_PreThink(int client)
{
	for (int n = 1; n <= MATES; n++)
	{
		if (g_iMate[n] == client)
		{
			g_iStates[n]++;
		}
	}
}

/** The server runs the commands of a bot, not of a player who sends none. */
public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon)
{
	for (int n = 1; n <= MATES; n++)
	{
		if (g_iMate[n] == client)
		{
			g_iThinks[n]++;
		}
	}
	return Plugin_Continue;
}

/**
 * TF2 gets a player out of the dying state (3) when they run a command, and only then the respawn wave takes them. A real
 * player always sends some. A mate who sends none is a bot for TF2 until they are out of it.
 * One who was a spectator hangs in it all the same. After HANGS seconds they become an observer, as TF2 does with a player
 * after the death cam. When they respawn stays with TF2 and titan-mvm. mvm-midwave.sh looks at its end if they hang
 * on a server without titan-mvm too.
 */
void Think(int n)
{
	bool dying = !IsPlayerAlive(g_iMate[n]) && GetEntProp(g_iMate[n], Prop_Send, "m_nPlayerState") == 3;
	if (!dying)
	{
		g_iStill[n] = 0;
		g_iDying[n] = 0;
	}
	else if (++g_iDying[n] == HANGS)
	{
		LogMessage("MW mate %d hangs in the dying state, now an observer", n);
		SetEntProp(g_iMate[n], Prop_Send, "m_nPlayerState", 2);
	}
	else if (g_iStill[n] < STILL && g_iThinks[n] == 0 && ++g_iStill[n] == STILL)
	{
		LogMessage("MW mate %d runs no commands: a bot until they are dead", n);
		SetEntityFlags(g_iMate[n], GetEntityFlags(g_iMate[n]) | FL_FAKECLIENT);
	}
	g_iThinks[n] = 0;
	g_iStates[n] = 0;
}

Action Tick(Handle timer)
{
	int alive; // a mate who can pick up the cash
	for (int n = 1; n <= MATES; n++)
	{
		if (!Here(n))
		{
			continue;
		}
		Think(n);
		AsPlayer(n);
		if (g_bJoins[n])
		{
			Join(n);
		}
		if (g_bDies[n])
		{
			g_bDies[n] = IsPlayerAlive(g_iMate[n]);
			if (g_bDies[n])
			{
				ForcePlayerSuicide(g_iMate[n]);
			}
		}
		if (IsPlayerAlive(g_iMate[n]))
		{
			alive = g_iMate[n];
		}
	}
	bool runs = Fighting();
	if (runs != g_bRuns)
	{
		LogMessage(runs ? "MW wave runs" : "MW wave over");
	}
	g_bRuns = runs;
	if (runs)
	{
		Robots();
	}
	if (alive != 0)
	{
		Collect(alive);
	}
	return Plugin_Continue;
}

/** One step a second: the team, then the class. */
void Join(int n)
{
	int client = g_iMate[n];
	if (GetClientTeam(client) != 2)
	{
		Type(n, "jointeam red");
		return;
	}
	if (GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass") != 0)
	{
		g_bJoins[n] = false;
		return;
	}
	char command[32];
	FormatEx(command, sizeof(command), "joinclass %s", g_sClass[n]);
	Type(n, command);
}

void Robots()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!IsClientInGame(client) || GetClientTeam(client) != 3 || !IsPlayerAlive(client))
		{
			continue;
		}
		if (g_bRobotsDie)
		{
			ForcePlayerSuicide(client);
		}
		else
		{
			SetEntityMoveType(client, MOVETYPE_NONE);
		}
	}
}

/** The robots' cash goes to where a mate stands. */
void Collect(int client)
{
	float origin[3];
	GetClientAbsOrigin(client, origin);
	int pack = -1;
	while ((pack = FindEntityByClassname(pack, "item_currencypack_*")) != -1)
	{
		TeleportEntity(pack, origin, NULL_VECTOR, NULL_VECTOR);
	}
}

bool Fighting()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return GameRules_GetRoundState() == RoundState_RoundRunning && resource != -1
		&& !GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves");
}
