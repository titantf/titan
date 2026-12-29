// The people of game/tests/newyear-show.sh (titantf/titan#1684): bots that the copies of the plugins built for that test
// take for players. Never on a live server.
//
//   nys_join <1-9> <red | spec>   "Person <n>" comes in and joins that team
//   nys_flares                    how many flares of the firework shells are in the air
//   nys_news                      "Person 1" gets a text where the countdown stands, as a new wave or a level-up is
//
// Lines: "NYS flares: <n>", "NYS loaded <map>", "NYS Person <n> is in", "NYS law <name> <code> +<n>" (what titan-law told every plugin),
// "NYS news: <n> lines of the countdown for who had the news, <n> for Person 2, <n> after it for who had it" (#3254).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <sdktools>
#include <tf2>
#include <tf2_stocks>
#include <titan/common/hudplace>

public Plugin myinfo =
{
	name = "Titan test: the New Year show contract",
	author = "Titan",
	description = "Brings in bots as players",
	version = "1.0.0",
	url = "https://titan.tf"
};

int g_iLines[MAXPLAYERS + 1]; // of the countdown, that a client was sent

public void OnPluginStart()
{
	RegServerCmd("nys_join", Command_Join);
	RegServerCmd("nys_news", Command_News);
	RegServerCmd("nys_flares", Command_Flares);
	HookUserMessage(GetUserMessageId("HudMsg"), Message_Hud);
}

/** Counts the lines of the countdown on every client's HUD. */
Action Message_Hud(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	msg.ReadByte(); // channel
	msg.ReadFloat();
	msg.ReadFloat();
	for (int i = 0; i < 9; i++) // two colours and the effect
	{
		msg.ReadByte();
	}
	for (int i = 0; i < 4; i++) // fades, stay, effect time
	{
		msg.ReadFloat();
	}
	char text[256];
	msg.ReadString(text, sizeof(text));
	for (int i = 0; i < count && StrContains(text, "Midnight in") == 0; i++)
	{
		g_iLines[players[i]]++;
	}
	return Plugin_Continue;
}

Action Command_Flares(int args)
{
	int count = 0;
	for (int flare = -1; (flare = FindEntityByClassname(flare, "tf_projectile_flare")) != -1;)
	{
		count++;
	}
	LogMessage("NYS flares: %d", count);
	return Plugin_Handled;
}

int Person(int number)
{
	char name[MAX_NAME_LENGTH], wanted[16];
	FormatEx(wanted, sizeof(wanted), "Person %d", number);
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientName(client, name, sizeof(name)) && StrEqual(name, wanted))
		{
			return client;
		}
	}
	return 0;
}

Action Command_News(int args)
{
	int one = Person(1);
	if (one != 0)
	{
		SetHudTextParams(-1.0, TITAN_HUD_NEWS_Y, 5.0, 255, 255, 255, 255, 0, 0.0, 0.0, 0.0);
		ShowHudText(one, -1, "Wave 3 of 7");
	}
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		g_iLines[client] = 0;
	}
	CreateTimer(3.5, Timer_News);
	return Plugin_Handled;
}

Action Timer_News(Handle timer)
{
	DataPack pack = new DataPack();
	pack.WriteCell(g_iLines[Person(1)]);
	pack.WriteCell(g_iLines[Person(2)]);
	g_iLines[Person(1)] = 0;
	CreateTimer(6.0, Timer_NewsOver, pack, TIMER_DATA_HNDL_CLOSE);
	return Plugin_Stop;
}

Action Timer_NewsOver(Handle timer, DataPack pack)
{
	pack.Reset();
	int during = pack.ReadCell();
	int other = pack.ReadCell();
	LogMessage("NYS news: %d lines of the countdown for who had the news, %d for Person 2, %d after it for who had it", during, other, g_iLines[Person(1)]);
	return Plugin_Stop;
}

public void OnMapStart()
{
	char map[64];
	GetCurrentMap(map, sizeof(map));
	LogMessage("NYS loaded %s", map);
}

Action Command_Join(int args)
{
	char team[8], name[MAX_NAME_LENGTH];
	GetCmdArg(2, team, sizeof(team));
	FormatEx(name, sizeof(name), "Person %d", GetCmdArgInt(1));
	int bot = CreateFakeClient(name);
	if (bot < 1)
	{
		LogMessage("NYS %s did not come in", name);
		return Plugin_Handled;
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(bot));
	pack.WriteCell(StrEqual(team, "spec"));
	CreateTimer(1.0, Timer_Join, pack, TIMER_DATA_HNDL_CLOSE);
	return Plugin_Handled;
}

Action Timer_Join(Handle timer, DataPack pack)
{
	pack.Reset();
	int bot = GetClientOfUserId(pack.ReadCell());
	bool spectates = pack.ReadCell();
	if (bot < 1 || !IsClientInGame(bot))
	{
		LogMessage("NYS a bot left before it joined a team");
		return Plugin_Stop;
	}
	if (spectates)
	{
		ChangeClientTeam(bot, view_as<int>(TFTeam_Spectator));
	}
	else
	{
		ChangeClientTeam(bot, view_as<int>(TFTeam_Red));
		TF2_SetPlayerClass(bot, TFClass_Soldier);
		TF2_RespawnPlayer(bot);
	}
	LogMessage("NYS %N is in", bot);
	return Plugin_Stop;
}

/** titan-law tells every plugin of a player's progress (include/titan/law.inc). */
public void Titan_OnLaw(int client, const char[] code, int amount, int client2, int extra)
{
	if (StrEqual(code, "newyear_show"))
	{
		LogMessage("NYS law %N %s +%d", client, code, amount);
	}
}
