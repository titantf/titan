// titan-hop: Auto seed (#1691). An AFK player who switched it on (`!autoseed`, setting
// `autoSeed`, website) goes to a server that needs players and earns extra XP there.
//
// The website decides everything that counts: which server, the kept place, the limits
// and the boost (`POST /players/:steamId64/auto-seed`, services/servers/auto-seed). This
// file only asks while the player is AFK, warns HOP_SEED_SECONDS before a move with a
// panel (0 stay, 8 turn it off), moves them (join.sp) and shows the boost. Nobody is
// moved in a running wave or round: the question is asked again when it ends. Once the
// player is back it stops at once and the website is told, so the place is free again.
//
// A player who joined from the Internet tab cannot be moved (join.sp), and gets the boost
// where they are. A player who arrives is put in a team: without one they help nobody and
// earn no XP. Never on an idle server (`titan_idle`), where being AFK is the point.

#define HOP_SEED_SETTING "autoSeed"
/** Seconds of the warning before a move. */
#define HOP_SEED_SECONDS 10
/** Seconds after going AFK until the first question (the website hears of it by heartbeat). */
#define HOP_SEED_FIRST_SECONDS 30.0
/** Seconds after a move until the next question, for a player who is still here. */
#define HOP_SEED_AFTER_MOVE_SECONDS 240.0
#define HOP_SEED_KEY_OFF 8
#define HOP_SEED_KEY_STAY 10
#define HOP_SEED_PANEL "autoseed"
#define HOP_SEED_PANEL_ORDER 130

static bool s_bAsking[MAXPLAYERS + 1];       // a question is on its way
static bool s_bUsed[MAXPLAYERS + 1];         // the website counts them as an Auto seed player
static bool s_bDeclined[MAXPLAYERS + 1];     // chose to stay, for this time AFK
static bool s_bRound[MAXPLAYERS + 1];        // only the round keeps them here
static bool s_bToldBoost[MAXPLAYERS + 1];    // had the chat line of this time AFK
static bool s_bPanel[MAXPLAYERS + 1];        // has the line on the side panel
static int s_iLeft[MAXPLAYERS + 1];          // seconds until the move, 0 = none planned
static float s_flAskAt[MAXPLAYERS + 1];      // engine time of the next question
static char s_sSeedName[MAXPLAYERS + 1][96];
static char s_sSeedAddress[MAXPLAYERS + 1][64];

void AutoSeed_Init()
{
	RegConsoleCmd("sm_autoseed", Command_AutoSeed,
		"Go to a server that needs players while you are AFK, for extra XP: sm_autoseed [on|off]");
	HookEvent("teamplay_round_win", Event_SeedRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_complete", Event_SeedRoundEnd, EventHookMode_PostNoCopy);
	HookEvent("mvm_wave_failed", Event_SeedRoundEnd, EventHookMode_PostNoCopy);
	CreateTimer(1.0, Timer_AutoSeed, _, TIMER_REPEAT);
	LogMessage("titan-hop: Auto seed: AFK players who switched it on go where players are needed (#1691)");
}

void AutoSeed_ResetClient(int client)
{
	s_bAsking[client] = false;
	s_bUsed[client] = false;
	s_bDeclined[client] = false;
	s_bRound[client] = false;
	s_bToldBoost[client] = false;
	s_bPanel[client] = false;
	s_iLeft[client] = 0;
	s_flAskAt[client] = 0.0;
	s_sSeedName[client][0] = '\0';
	s_sSeedAddress[client][0] = '\0';
}

/** The player switched it on. Off while the setting is not known. */
bool AutoSeed_IsOn(int client)
{
	int on;
	return g_bApi && TitanAPI_GetSetting(client, HOP_SEED_SETTING, on) && on != 0;
}

static bool AutoSeed_CanPost()
{
	return g_bApi && GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") == FeatureStatus_Available;
}

static bool AutoSeed_IsIdleServer()
{
	ConVar idle = FindConVar("titan_idle");
	return idle != null && idle.BoolValue;
}

static bool AutoSeed_IsRoundRunning()
{
	RoundState state = GameRules_GetRoundState();
	return AutoSeed_IsRunning(Titan_IsMvM(), state == RoundState_RoundRunning, state == RoundState_Stalemate,
		GameRules_GetProp("m_bInWaitingForPlayers") != 0, GameRules_GetProp("m_bInSetup") != 0);
}

/** TF2 ignores the redirect for a player who joined from the Internet tab (join.sp). */
static bool AutoSeed_CanMove(int client)
{
	char method[64];
	return !GetClientInfo(client, "cl_connectmethod", method, sizeof(method))
		|| !StrEqual(method, "serverbrowser_internet");
}

/** afk_offer.sp: the player went AFK or came back. */
void AutoSeed_OnAfkChanged(int client, bool afk)
{
	if (afk)
	{
		s_flAskAt[client] = GetEngineTime() + HOP_SEED_FIRST_SECONDS;
		return;
	}
	if (s_iLeft[client] > 0)
	{
		AutoSeed_ClosePanel(client);
		Titan_PrintToChat(client, "Welcome back! Auto seed leaves you here.");
	}
	AutoSeed_Stop(client);
	s_bDeclined[client] = false;
	s_bToldBoost[client] = false;
}

/** End it for this player: no move, no boost line, and the website frees their place. */
static void AutoSeed_Stop(int client)
{
	s_iLeft[client] = 0;
	s_bRound[client] = false;
	AutoSeed_HidePanel(client);
	if (!s_bUsed[client])
	{
		return;
	}
	s_bUsed[client] = false;
	char steamId[32];
	if (!AutoSeed_CanPost() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	char path[96];
	Format(path, sizeof(path), "/players/%s/auto-seed/stop", steamId);
	JSONObject body = new JSONObject();
	TitanAPI_Post(path, body, AutoSeed_OnStopped);
	delete body;
}

public void AutoSeed_OnStopped(int httpStatus, JSON body, const char[] error, any data)
{
	// Nothing to do: without this the website forgets the player 10 minutes later.
}

public Action Timer_AutoSeed(Handle timer)
{
	float now = GetEngineTime();
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Hop_IsHuman(client))
		{
			continue;
		}
		if (s_iLeft[client] > 0)
		{
			AutoSeed_Countdown(client);
		}
		else if (now >= s_flAskAt[client] && !s_bAsking[client] && !s_bDeclined[client] && TitanAfk_Is(client))
		{
			AutoSeed_Ask(client);
		}
	}
	return Plugin_Continue;
}

/** The round is over: ask again for the ones only the round kept here. */
public void Event_SeedRoundEnd(Event event, const char[] name, bool dontBroadcast)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bRound[client])
		{
			s_bRound[client] = false;
			s_flAskAt[client] = 0.0;
		}
	}
}

static void AutoSeed_Ask(int client)
{
	s_flAskAt[client] = GetEngineTime() + float(SEED_ASK_LEAST);
	if (!AutoSeed_IsOn(client))
	{
		AutoSeed_Stop(client);
		return;
	}
	char steamId[32];
	if (AutoSeed_IsIdleServer() || !AutoSeed_CanPost() || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	char path[96], near[64], code[8];
	Format(path, sizeof(path), "/players/%s/auto-seed", steamId);
	Nearest_List(client, near, sizeof(near));
	JSONArray regions = new JSONArray();
	int pos = 0;
	while (AutoSeed_NextRegion(near, pos, code, sizeof(code)))
	{
		regions.PushString(code);
	}
	JSONObject body = new JSONObject();
	body.Set("regions", regions);
	body.SetBool("canMove", AutoSeed_CanMove(client));
	body.SetBool("roundRunning", AutoSeed_IsRoundRunning());
	s_bAsking[client] = true;
	TitanAPI_Post(path, body, AutoSeed_OnAnswer, GetClientUserId(client));
	delete regions;
	delete body;
}

public void AutoSeed_OnAnswer(int httpStatus, JSON body, const char[] error, any userId)
{
	int client = GetClientOfUserId(userId);
	if (!Hop_IsHuman(client))
	{
		return;
	}
	s_bAsking[client] = false;
	if (httpStatus != 200 || body == null)
	{
		return; // asked again a minute later
	}
	JSONObject answer = view_as<JSONObject>(body);
	char action[16], reason[32];
	answer.GetString("action", action, sizeof(action));
	answer.GetString("reason", reason, sizeof(reason));
	s_bUsed[client] = !StrEqual(action, "none");
	s_bRound[client] = StrEqual(reason, "roundRunning");
	s_flAskAt[client] = GetEngineTime() + float(AutoSeed_AskIn(answer.GetInt("checkInSeconds")));
	if (!TitanAfk_Is(client) || s_bDeclined[client] || !AutoSeed_IsOn(client))
	{
		AutoSeed_Stop(client); // back, or said no, while the question was on its way
		return;
	}
	if (StrEqual(action, "move"))
	{
		AutoSeed_Plan(client, answer);
		return;
	}
	if (answer.GetBool("arrived"))
	{
		AutoSeed_JoinTeam(client);
	}
	AutoSeed_ShowBoost(client, answer.GetInt("boostPercent"), answer.GetInt("boostXpLeft"),
		answer.GetInt("activePlayers"), answer.GetInt("boostEndsAt"));
}

/** Warn the player and start the countdown. */
static void AutoSeed_Plan(int client, JSONObject answer)
{
	answer.GetString("name", s_sSeedName[client], sizeof(s_sSeedName[]));
	answer.GetString("address", s_sSeedAddress[client], sizeof(s_sSeedAddress[]));
	TitanAPI_SanitizeRemoteText(s_sSeedName[client], sizeof(s_sSeedName[]));
	if (!Titan_IsSafeAddress(s_sSeedAddress[client]))
	{
		LogError("Auto seed: refused an unsafe connect address for %s", s_sSeedName[client]);
		AutoSeed_Stop(client);
		return;
	}
	AutoSeed_HidePanel(client);
	s_iLeft[client] = HOP_SEED_SECONDS;
	Titan_PrintToChat(client, "Auto seed: %s%s%s needs players. You go there in %d seconds. Move or press 0 to stay.",
		TITAN_COLOR_GOLD, s_sSeedName[client], TITAN_COLOR_DEFAULT, HOP_SEED_SECONDS);
	int percent = answer.GetInt("boostPercent");
	LogMessage("titan-hop: Auto seed: move planned to %s, %d playing there, +%d%% XP (#1691)",
		s_sSeedName[client], answer.GetInt("activePlayers"), percent);
	AutoSeed_Draw(client);
}

/** One second of the countdown; at its end the move, when it is still right. */
static void AutoSeed_Countdown(int client)
{
	if (!TitanAfk_Is(client) || !AutoSeed_IsOn(client) || AutoSeed_IsRoundRunning())
	{
		AutoSeed_ClosePanel(client);
		AutoSeed_Stop(client);
		s_bRound[client] = true; // a round began: ask again when it ends
		LogMessage("titan-hop: Auto seed: move to %s called off (#1691)", s_sSeedName[client]);
		return;
	}
	s_iLeft[client]--;
	if (s_iLeft[client] > 0)
	{
		AutoSeed_Draw(client);
		return;
	}
	AutoSeed_ClosePanel(client);
	s_flAskAt[client] = GetEngineTime() + HOP_SEED_AFTER_MOVE_SECONDS;
	LogMessage("titan-hop: Auto seed: AFK player moved to %s (#1691)", s_sSeedName[client]);
	Join_ConnectTo(client, s_sSeedName[client], s_sSeedAddress[client]);
}

static void AutoSeed_Draw(int client)
{
	char line[160];
	Panel panel = new Panel();
	Titan_PanelTitle(panel, "Auto seed\nYou go to a server that needs players:");
	panel.DrawText(s_sSeedName[client]);
	Format(line, sizeof(line), "In %d %s. Move to stay here.", s_iLeft[client], s_iLeft[client] == 1 ? "second" : "seconds");
	panel.DrawText(line);
	panel.DrawText(" ");
	panel.CurrentKey = HOP_SEED_KEY_OFF;
	panel.DrawItem("Turn Auto seed off");
	panel.CurrentKey = HOP_SEED_KEY_STAY;
	panel.DrawItem("Stay here");
	panel.Send(client, Menu_AutoSeedHandler, 2);
	delete panel;
}

/** The panel is gone two seconds after its last drawing; this takes it away at once. */
static void AutoSeed_ClosePanel(int client)
{
	if (GetClientMenu(client) != MenuSource_None)
	{
		CancelClientMenu(client, true);
	}
}

public int Menu_AutoSeedHandler(Menu menu, MenuAction action, int client, int key)
{
	// Each drawing ends the one before it, so an ended panel means nothing.
	if (action != MenuAction_Select || !Hop_IsHuman(client) || s_iLeft[client] == 0)
	{
		return 0;
	}
	if (key == HOP_SEED_KEY_OFF)
	{
		AutoSeed_Set(client, false);
	}
	else if (key == HOP_SEED_KEY_STAY)
	{
		s_bDeclined[client] = true;
		AutoSeed_Stop(client);
		Titan_PrintToChat(client, "You stay here. Auto seed asks again the next time you are AFK.");
	}
	return 0;
}

/**
 * Without a team and a class a player helps nobody and earns no XP. titan-server gives everybody a team as they join
 * (join.sp), but nobody picks the class of an AFK player. Who chose to spectate, or has a class, is left alone.
 */
static void AutoSeed_JoinTeam(int client)
{
	int team = GetClientTeam(client); // 0 = none, 1 = spectator
	if (team == 1 || (team != 0 && GetEntProp(client, Prop_Send, "m_iDesiredPlayerClass") != 0))
	{
		return;
	}
	if (team == 0)
	{
		FakeClientCommandEx(client, "jointeam auto");
	}
	FakeClientCommandEx(client, "joinclass random");
	LogMessage("titan-hop: Auto seed: AFK player arrived and joined a team with a class (#1691)");
}

static void AutoSeed_ShowBoost(int client, int percent, int xpLeft, int active, int endsAt)
{
	if (percent <= 0 || xpLeft <= 0)
	{
		AutoSeed_HidePanel(client);
		return;
	}
	if (!s_bToldBoost[client])
	{
		s_bToldBoost[client] = true;
		Titan_PrintToChat(client, "Auto seed: %s+%d%%%s XP for your time here until %d people play. Up to %d XP more today.",
			TITAN_COLOR_GOLD, percent, TITAN_COLOR_DEFAULT, endsAt, xpLeft);
		LogMessage("titan-hop: Auto seed: boost of +%d%% XP on, %d playing here (#1691)", percent, active);
	}
	if (GetFeatureStatus(FeatureType_Native, "TitanHud_SetPanelLine") != FeatureStatus_Available)
	{
		return;
	}
	char text[96];
	Format(text, sizeof(text), "Auto seed: +%d%% XP\nuntil %d people play\n \n", percent, endsAt);
	TitanHud_SetPanelLine(client, HOP_SEED_PANEL, HOP_SEED_PANEL_ORDER, text);
	s_bPanel[client] = true;
}

static void AutoSeed_HidePanel(int client)
{
	if (s_bPanel[client] && GetFeatureStatus(FeatureType_Native, "TitanHud_ClearPanel") == FeatureStatus_Available)
	{
		TitanHud_ClearPanel(client, HOP_SEED_PANEL);
	}
	s_bPanel[client] = false;
}

public Action Command_AutoSeed(int client, int args)
{
	if (!Hop_IsHuman(client))
	{
		ReplyToCommand(client, "This command is for players in the game.");
		return Plugin_Handled;
	}
	bool wanted;
	if (args > 0)
	{
		char word[8];
		GetCmdArg(1, word, sizeof(word));
		if (!AutoSeed_ParseWord(word, wanted))
		{
			Titan_PrintToChat(client, "Type !autoseed on or !autoseed off.");
			return Plugin_Handled;
		}
	}
	int on;
	if (!g_bApi || !TitanAPI_GetSetting(client, HOP_SEED_SETTING, on))
	{
		Titan_PrintToChat(client, "Your settings are still loading. Try again in a moment.");
		return Plugin_Handled;
	}
	AutoSeed_Set(client, args > 0 ? wanted : on == 0); // without a word it switches
	return Plugin_Handled;
}

static void AutoSeed_Set(int client, bool on)
{
	TitanAPI_SetSetting(client, HOP_SEED_SETTING, on ? 1 : 0);
	if (!on)
	{
		AutoSeed_Stop(client);
		Titan_PrintToChat(client, "Auto seed is off. Turn it on again with !autoseed.");
		return;
	}
	s_bDeclined[client] = false;
	Titan_PrintToChat(client, "Auto seed is on: when you are AFK, you go to a server that needs players and earn extra XP.");
	Titan_PrintToChat(client, "You get a warning first and can always stay. Turn it off with !autoseed.");
	if (!AutoSeed_CanMove(client))
	{
		Titan_PrintToChat(client, "You joined from the Internet tab, so your game does not let us move you now. The extra XP still counts.");
	}
}
