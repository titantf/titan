#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <sdktools>
#include <tf2_stocks>

// For the people scenes of game/tests/plugin-cost.sh (plugin-cost/people.sh): the bots do what players do.
//
//   pcp_chat <seconds>    one of them says something every so many seconds, 0 for nobody
//   pcp_sounds <seconds>  one of them types the word of a sound every so many seconds, 0 for nobody
//   pcp_menus <seconds>   each of them opens another menu every so many seconds, 0 for nobody
//   pcp_look <0 | 1>      all stand where they spawn, and each looks at the closest player of the team
//   pcp_count <seconds>   counts the messages that go out to players for so long, and says how many

static const char s_sLines[][] = {
	"nice shot",
	"anybody for a duel on the bridge?",
	"@Person %02d behind you!",
	"!sounds",
	"I think their sentry gun is on the left side of the bridge, we need a spy and a demoman for that one",
	"good game",
	"how do I get more contracts?",
	"thanks @Person %02d, that was close"
};
static const char s_sSounds[][] = { "nope", "yes", "wow", "oops", "lol", "burp" };
static const char s_sMenus[][] = {
	"sm_sounds", "sm_casino", "sm_chatprefix", "sm_couples", "sm_dm", "sm_challenges", "sm_quests", "sm_contracts"
};
static const char s_sMessages[][] = { "SayText2", "TextMsg", "SayText", "HintText", "KeyHintText", "HudMsg" };

float g_flChat, g_flSounds, g_flMenus;             // seconds between two, 0: off
float g_flNextChat, g_flNextSound;
float g_flNextMenu[MAXPLAYERS + 1];
int g_iMenu[MAXPLAYERS + 1];
int g_iSaid, g_iPlayed, g_iTalker;
bool g_bLook;
int g_iMate[MAXPLAYERS + 1];
bool g_bCount;
int g_iSent[256], g_iBytes[256], g_iTick[256], g_iInTick[256], g_iMost[256];

public Plugin myinfo = { name = "Titan test: people", author = "Titan", description = "Bots do what players do", version = "1.0.0", url = "https://titan.tf" };

public void OnPluginStart()
{
	RegServerCmd("pcp_chat", Command_Chat);
	RegServerCmd("pcp_sounds", Command_Sounds);
	RegServerCmd("pcp_menus", Command_Menus);
	RegServerCmd("pcp_look", Command_Look);
	RegServerCmd("pcp_count", Command_Count);
	CreateTimer(0.1, Timer_Act, _, TIMER_REPEAT);
	CreateTimer(1.0, Timer_Look, _, TIMER_REPEAT);
}

float Seconds()
{
	char text[16];
	GetCmdArg(1, text, sizeof(text));
	return StringToFloat(text);
}

public Action Command_Chat(int args)
{
	g_flChat = Seconds();
	g_flNextChat = GetEngineTime();
	return Plugin_Handled;
}

public Action Command_Sounds(int args)
{
	g_flSounds = Seconds();
	g_flNextSound = GetEngineTime();
	return Plugin_Handled;
}

public Action Command_Menus(int args)
{
	g_flMenus = Seconds();
	for (int client = 1; client <= MaxClients; client++) // not all in the same frame
	{
		g_flNextMenu[client] = GetEngineTime() + g_flMenus * float(client) / float(MaxClients);
	}
	return Plugin_Handled;
}

/** The next player who says something, 0 when nobody is here. */
int NextTalker()
{
	for (int i = 0; i < MaxClients; i++)
	{
		g_iTalker = g_iTalker % MaxClients + 1;
		if (IsClientInGame(g_iTalker) && GetClientTeam(g_iTalker) > 1)
		{
			return g_iTalker;
		}
	}
	return 0;
}

void SayLine()
{
	int client = NextTalker();
	if (!client)
	{
		return;
	}
	// Each time round everybody has another line: the same one again soon is spam for titan-chat.
	int line = (g_iSaid + g_iSaid / MaxClients) % sizeof(s_sLines);
	char text[192];
	FormatEx(text, sizeof(text), s_sLines[line], client % MaxClients + 1);
	FakeClientCommand(client, "%s %s", g_iSaid % 5 == 4 ? "say_team" : "say", text);
	g_iSaid++;
}

public Action Timer_Act(Handle timer)
{
	float now = GetEngineTime();
	if (g_flChat > 0.0 && now >= g_flNextChat)
	{
		g_flNextChat += g_flChat;
		SayLine();
	}
	if (g_flSounds > 0.0 && now >= g_flNextSound)
	{
		g_flNextSound = now + g_flSounds;
		int client = NextTalker();
		if (client)
		{
			FakeClientCommand(client, "say %s", s_sSounds[(g_iPlayed + g_iPlayed / MaxClients) % sizeof(s_sSounds)]);
			g_iPlayed++;
		}
	}
	for (int client = 1; g_flMenus > 0.0 && client <= MaxClients; client++)
	{
		if (now >= g_flNextMenu[client] && IsClientInGame(client))
		{
			g_flNextMenu[client] += g_flMenus;
			FakeClientCommand(client, "%s", s_sMenus[(client + g_iMenu[client]++) % sizeof(s_sMenus)]);
		}
	}
	return Plugin_Continue;
}

public Action Command_Look(int args)
{
	g_bLook = Seconds() > 0.0;
	for (int client = 1; g_bLook && client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && GetClientTeam(client) > 1)
		{
			TF2_RespawnPlayer(client);
		}
	}
	Timer_Look(null);
	return Plugin_Handled;
}

public bool Filter_World(int entity, int mask)
{
	return entity == 0 || entity > MaxClients;
}

/** The closest living player of the team that `client` can see, 0 for none. */
int Mate(int client)
{
	float from[3], to[3], best;
	GetClientEyePosition(client, from);
	int mate = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (i == client || !IsClientInGame(i) || !IsPlayerAlive(i) || GetClientTeam(i) != GetClientTeam(client))
		{
			continue;
		}
		GetClientEyePosition(i, to);
		float away = GetVectorDistance(from, to, true);
		if (mate && away >= best)
		{
			continue;
		}
		TR_TraceRayFilter(from, to, MASK_SOLID, RayType_EndPoint, Filter_World);
		if (!TR_DidHit())
		{
			mate = i;
			best = away;
		}
	}
	return mate;
}

public Action Timer_Look(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iMate[client] = g_bLook && IsClientInGame(client) && IsPlayerAlive(client) ? Mate(client) : 0;
	}
	return Plugin_Continue;
}

public Action OnPlayerRunCmd(int client, int &buttons, int &impulse, float vel[3], float angles[3], int &weapon, int &subtype, int &cmdnum, int &tickcount, int &seed, int mouse[2])
{
	if (!g_bLook)
	{
		return Plugin_Continue;
	}
	buttons = 0;
	vel[0] = 0.0;
	vel[1] = 0.0;
	vel[2] = 0.0;
	int mate = g_iMate[client];
	if (mate && IsClientInGame(mate) && IsPlayerAlive(mate))
	{
		float from[3], to[3];
		GetClientEyePosition(client, from);
		GetClientEyePosition(mate, to);
		to[2] -= 20.0; // the chest
		MakeVectorFromPoints(from, to, to);
		GetVectorAngles(to, angles);
		if (angles[0] > 180.0)
		{
			angles[0] -= 360.0;
		}
	}
	return Plugin_Changed;
}

public Action Command_Count(int args)
{
	float seconds = Seconds();
	if (g_bCount || seconds <= 0.0)
	{
		return Plugin_Handled;
	}
	g_bCount = true;
	for (int i = 0; i < sizeof(s_sMessages); i++)
	{
		UserMsg id = GetUserMessageId(s_sMessages[i]);
		if (id == INVALID_MESSAGE_ID)
		{
			continue;
		}
		int at = view_as<int>(id);
		g_iSent[at] = 0;
		g_iBytes[at] = 0;
		g_iInTick[at] = 0;
		g_iMost[at] = 0;
		HookUserMessage(id, OnMessage);
	}
	CreateTimer(seconds, Timer_Counted, seconds);
	return Plugin_Handled;
}

/** Each player who gets a message counts, as the engine sends it to each. */
public Action OnMessage(UserMsg id, BfRead msg, const int[] players, int playersNum, bool reliable, bool init)
{
	int at = view_as<int>(id), tick = GetGameTickCount();
	if (g_iTick[at] != tick)
	{
		g_iTick[at] = tick;
		g_iInTick[at] = 0;
	}
	g_iInTick[at] += playersNum;
	g_iSent[at] += playersNum;
	g_iBytes[at] += playersNum * msg.BytesLeft;
	if (g_iInTick[at] > g_iMost[at])
	{
		g_iMost[at] = g_iInTick[at];
	}
	return Plugin_Continue;
}

public Action Timer_Counted(Handle timer, float seconds)
{
	g_bCount = false;
	int people, aim;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client))
		{
			people++;
			aim += GetClientAimTarget(client, true) > 0 ? 1 : 0;
		}
	}
	PrintToServer("PCP %d alive, %d of them aim at a player", people, aim);
	for (int i = 0; i < sizeof(s_sMessages); i++)
	{
		UserMsg id = GetUserMessageId(s_sMessages[i]);
		if (id == INVALID_MESSAGE_ID)
		{
			continue;
		}
		int at = view_as<int>(id);
		UnhookUserMessage(id, OnMessage);
		PrintToServer("PCP %s: %.1f a second to all together, %.0f bytes a second, at most %d in one frame", s_sMessages[i],
			float(g_iSent[at]) / seconds, float(g_iBytes[at]) / seconds, g_iMost[at]);
	}
	PrintToServer("PCP counted: %d chat lines and %d sound words so far", g_iSaid, g_iPlayed);
	return Plugin_Stop;
}
