// Trade Chat: /tc <text> sends a trade offer to everybody who has not hidden the trade chat (/togglechat).
// Luki's plugin (1.5.1) from the old Hub in new syntax, with its chat lines through titan-chattag (#1729): the
// tag, the colours and the trader's name loadout. Same commands, cvars, cookies and phrases. /togglechat is the
// setting `tradeChat` of the player's account (#1828).
#pragma semicolon 1
#pragma newdecls required

#include <sourcemod>
#include <clientprefs>
#include <titan/common/tag>
#undef REQUIRE_PLUGIN
#undef REQUIRE_EXTENSIONS
#include <titan/chat>
#include <titan/common/setting>
#include <basecomm>
#define REQUIRE_PLUGIN
#define REQUIRE_EXTENSIONS

#define ADVERTS 4
#define MESSAGE 256

Cookie g_hHidden;
Cookie g_hLastMessage;
ConVar g_cvInterval;
ConVar g_cvDelay;
ConVar g_cvMax;
ConVar g_cvPunish;
ConVar g_cvShowInterval;
ConVar g_cvCheck;
ConVar g_cvTag;
ConVar g_cvTriggers[3];
Handle g_hTimer;
bool g_bHidden[MAXPLAYERS + 1];
bool g_bGagged[MAXPLAYERS + 1];
int g_iUser[MAXPLAYERS + 1]; // whose the values here are: a map change connects the same player again
int g_iLastTime[MAXPLAYERS + 1];
int g_iSpam[MAXPLAYERS + 1];
char g_sLast[MAXPLAYERS + 1][MESSAGE];
char g_sLog[PLATFORM_MAX_PATH];
int g_iAdvert;

public Plugin myinfo =
{
	name = "Trade Chat",
	author = "Luki",
	description = "A chat for trade offers that players can hide",
	version = "1.6.2",
	url = "http://luki.net.pl"
};

public void OnPluginStart()
{
	LoadTranslations("common.phrases");
	LoadTranslations("tradechat.phrases");
	RegConsoleCmd("sm_tc", Command_Offer, "Send a trade offer");
	RegConsoleCmd("sm_ltc", Command_Again, "Send your last trade offer again");
	RegConsoleCmd("sm_mlt", Command_Last, "Show your last trade offer");
	RegConsoleCmd("sm_togglechat", Command_Toggle, "Hide or show the trade chat");
	RegAdminCmd("sm_trade_gag", Command_Gag, ADMFLAG_CHAT, "sm_trade_gag <#userid|name>");
	RegAdminCmd("sm_trade_ungag", Command_Gag, ADMFLAG_CHAT, "sm_trade_ungag <#userid|name>");

	g_cvInterval = CreateConVar("sm_trade_adinterval", "180", "Seconds between two adverts (0 = none)", _, true, 0.0);
	g_cvDelay = CreateConVar("sm_trade_antispam_delay", "5", "Seconds between two offers of one player (0 = none)", _, true, 0.0, true, 60.0);
	g_cvMax = CreateConVar("sm_trade_antispam_max", "5", "Offers sent too early before the player is banned from the trade chat (0 = never)", _, true, 0.0, true, 25.0);
	g_cvPunish = CreateConVar("sm_trade_antispam_punish", "1", "An offer sent too early starts the wait again", _, true, 0.0, true, 1.0);
	g_cvShowInterval = CreateConVar("sm_trade_antispam_showinterval", "0", "Show the seconds left to wait", _, true, 0.0, true, 1.0);
	g_cvCheck = CreateConVar("sm_trade_chatcheck", "0", "How many of the trigger words turn a normal chat line into an offer", _, true, 0.0, true, 3.0);
	g_cvTag = CreateConVar("sm_trade_chattag", "Trade Chat", "Name of the trade chat");
	g_cvTriggers[0] = CreateConVar("sm_trade_chattrigger1", "trade", "First trigger word");
	g_cvTriggers[1] = CreateConVar("sm_trade_chattrigger2", "sell", "Second trigger word");
	g_cvTriggers[2] = CreateConVar("sm_trade_chattrigger3", "buy", "Third trigger word");
	g_cvInterval.AddChangeHook(OnIntervalChanged);
	AutoExecConfig(true);

	g_hHidden = new Cookie("tradechat", "Hides trade chat", CookieAccess_Protected);
	g_hLastMessage = new Cookie("tradechat_lastmsg", "Your last message", CookieAccess_Protected);
	BuildPath(Path_SM, g_sLog, sizeof(g_sLog), "logs/tradechat.log");
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && AreClientCookiesCached(i))
		{
			OnClientCookiesCached(i);
		}
	}
}

public void OnConfigsExecuted()
{
	Adverts_Start();
}

public void OnIntervalChanged(ConVar cvar, const char[] oldValue, const char[] newValue)
{
	Adverts_Start();
}

public void OnClientConnected(int client)
{
	g_bHidden[client] = false;
	if (g_iUser[client] == GetClientUserId(client))
	{
		return;
	}
	g_iUser[client] = GetClientUserId(client);
	g_bGagged[client] = false;
	g_iLastTime[client] = 0;
	g_iSpam[client] = 0;
	g_sLast[client][0] = '\0';
}

public void OnClientCookiesCached(int client)
{
	char hidden[8];
	g_hHidden.Get(client, hidden, sizeof(hidden));
	g_bHidden[client] = StrEqual(hidden, "on");
	if (g_sLast[client][0] == '\0') // the saved copy of a long offer is cut
	{
		g_hLastMessage.Get(client, g_sLast[client], sizeof(g_sLast[]));
	}
}

public Action OnClientSayCommand(int client, const char[] command, const char[] sArgs)
{
	int words = g_cvCheck.IntValue;
	// A private message (`!dm`, titantf/titan#1967) is never an offer.
	if (client < 1 || words < 1 || sArgs[0] == '/' || sArgs[0] == '!' || TitanChat_KeepsPrivate(client, sArgs))
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < words && i < sizeof(g_cvTriggers); i++)
	{
		char word[32];
		g_cvTriggers[i].GetString(word, sizeof(word));
		if (word[0] != '\0' && StrContains(sArgs, word, false) != -1)
		{
			SendOffer(client, sArgs);
			return Plugin_Handled;
		}
	}
	return Plugin_Continue;
}

public Action Command_Offer(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "%sThis command is for players in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	char text[MESSAGE];
	GetCmdArgString(text, sizeof(text));
	SendOffer(client, text);
	return Plugin_Handled;
}

public Action Command_Again(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "%sThis command is for players in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (g_sLast[client][0] == '\0')
	{
		SayPhrase(client, "LastMessageIsEmpty");
		return Plugin_Handled;
	}
	char text[MESSAGE];
	strcopy(text, sizeof(text), g_sLast[client]);
	SendOffer(client, text);
	return Plugin_Handled;
}

public Action Command_Last(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "%sThis command is for players in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	if (g_sLast[client][0] == '\0')
	{
		SayPhrase(client, "LastMessageIsEmpty");
		return Plugin_Handled;
	}
	SayPhrase(client, "YourLastMessage", g_sLast[client]);
	return Plugin_Handled;
}

public Action Command_Toggle(int client, int args)
{
	if (client < 1)
	{
		ReplyToCommand(client, "%sThis command is for players in the game.", TITAN_TAG_PLAIN);
		return Plugin_Handled;
	}
	g_bHidden[client] = !g_bHidden[client];
	g_hHidden.Set(client, g_bHidden[client] ? "on" : "off");
	Titan_SaveSetting(client, "tradeChat", !g_bHidden[client]);
	SayPhrase(client, g_bHidden[client] ? "HideChatOn" : "HideChatOff");
	LogToFile(g_sLog, "%L turned the trade chat %s.", client, g_bHidden[client] ? "off" : "on");
	return Plugin_Handled;
}

/** sm_trade_gag and sm_trade_ungag. */
public Action Command_Gag(int client, int args)
{
	if (args < 1)
	{
		ReplyToCommand(client, "%s%t", TITAN_TAG_PLAIN, "TradeGagUsage");
		return Plugin_Handled;
	}
	char command[32];
	char pattern[MAX_NAME_LENGTH];
	GetCmdArg(0, command, sizeof(command));
	GetCmdArg(1, pattern, sizeof(pattern));
	bool gag = StrEqual(command, "sm_trade_gag", false);

	int targets[MAXPLAYERS];
	char targetName[MAX_TARGET_LENGTH];
	bool isPhrase;
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_NO_BOTS, targetName, sizeof(targetName), isPhrase);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return Plugin_Handled;
	}
	char admin[MAX_NAME_LENGTH];
	GetClientName(client, admin, sizeof(admin));
	for (int i = 0; i < count; i++)
	{
		int target = targets[i];
		g_bGagged[target] = gag;
		if (!gag)
		{
			g_iLastTime[target] = 0;
			g_iSpam[target] = 0;
		}
		char name[MAX_NAME_LENGTH];
		GetClientName(target, name, sizeof(name));
		SayPhraseToAll(gag ? "TradeBan" : "TradeUnBan", admin, name);
		LogToFile(g_sLog, "%L turned the trade chat %s for %L", client, gag ? "off" : "on", target);
		LogAction(client, target, "\"%L\" turned the trade chat %s for \"%L\"", client, gag ? "off" : "on", target);
	}
	return Plugin_Handled;
}

void SendOffer(int client, const char[] offer)
{
	char text[MESSAGE];
	strcopy(text, sizeof(text), offer);
	StripQuotes(text);
	TrimString(text);
	if (!IsClientInGame(client))
	{
		return;
	}
	if (text[0] == '\0')
	{
		SayPhrase(client, "TradeUsage");
		return;
	}
	if (g_bHidden[client])
	{
		SayPhrase(client, "TradeDisabledForYou");
		return;
	}
	if (g_bGagged[client] || (LibraryExists("basecomm") && BaseComm_IsClientGagged(client)))
	{
		SayPhrase(client, "TradeBanned");
		return;
	}
	if (IsTooEarly(client))
	{
		return;
	}
	g_iSpam[client] = 0;
	g_iLastTime[client] = GetTime();
	strcopy(g_sLast[client], sizeof(g_sLast[]), text);
	g_hLastMessage.Set(client, text);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && !g_bHidden[i])
		{
			PrintToChat(i, "%s{titangrey}Trade: {titanwhite}%N: %s", TITAN_TAG_NAMES, client, text);
		}
	}
	LogToFile(g_sLog, "%L says \"%s\"", client, text);
}

bool IsTooEarly(int client)
{
	int delay = g_cvDelay.IntValue;
	if (GetTime() - g_iLastTime[client] >= delay)
	{
		return false;
	}
	g_iSpam[client]++;
	if (g_cvMax.IntValue > 0 && g_iSpam[client] > g_cvMax.IntValue)
	{
		g_bGagged[client] = true;
		char name[MAX_NAME_LENGTH];
		GetClientName(client, name, sizeof(name));
		LogToFile(g_sLog, "%L was automatically banned from the trade chat", client);
		SayPhraseToAll("AntiSpamAutoGag", name);
		return true;
	}
	if (g_cvPunish.BoolValue)
	{
		g_iLastTime[client] = GetTime();
	}
	LogToFile(g_sLog, "%L was blocked from sending an offer", client);
	if (g_cvShowInterval.BoolValue)
	{
		char tag[32];
		char line[MESSAGE];
		g_cvTag.GetString(tag, sizeof(tag));
		Format(line, sizeof(line), "%T", "AntiSpamBlockedInterval", client, tag, delay - (GetTime() - g_iLastTime[client]));
		SayLine(client, line);
		return true;
	}
	SayPhrase(client, "AntiSpamBlocked");
	return true;
}

void Adverts_Start()
{
	delete g_hTimer;
	if (g_cvInterval.FloatValue > 0.0)
	{
		g_hTimer = CreateTimer(g_cvInterval.FloatValue, Timer_Advert, _, TIMER_REPEAT);
	}
}

public Action Timer_Advert(Handle timer)
{
	char phrase[16];
	Format(phrase, sizeof(phrase), "Advert%d", g_iAdvert + 1);
	g_iAdvert = (g_iAdvert + 1) % ADVERTS;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && !g_bHidden[i])
		{
			SayPhrase(i, phrase);
		}
	}
	return Plugin_Continue;
}

void SayPhraseToAll(const char[] phrase, const char[] first, const char[] second = "")
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i))
		{
			SayPhrase(i, phrase, first, second);
		}
	}
}

/** A phrase in the player's language. Every phrase has the trade chat's name first, then up to two texts. */
void SayPhrase(int client, const char[] phrase, const char[] first = "", const char[] second = "")
{
	char tag[32];
	char line[MESSAGE * 2];
	g_cvTag.GetString(tag, sizeof(tag));
	if (second[0] != '\0')
	{
		Format(line, sizeof(line), "%T", phrase, client, tag, first, second);
	}
	else if (first[0] != '\0')
	{
		Format(line, sizeof(line), "%T", phrase, client, tag, first);
	}
	else
	{
		Format(line, sizeof(line), "%T", phrase, client, tag);
	}
	SayLine(client, line);
}

/** The phrases have the old plugin's own tag and colours: ours go in their place. */
void SayLine(int client, char[] line)
{
	char tag[40];
	int size = strlen(line) + 1;
	g_cvTag.GetString(tag, sizeof(tag));
	Format(tag, sizeof(tag), "[%s] ", tag);
	ReplaceString(line, size, tag, "");
	ReplaceString(line, size, "{dodgerblue}", "");
	ReplaceString(line, size, "{lightblue}", "");
	ReplaceString(line, size, "{white}", "");
	PrintToChat(client, "%s%s", TITAN_TAG_NAMES, line);
}
