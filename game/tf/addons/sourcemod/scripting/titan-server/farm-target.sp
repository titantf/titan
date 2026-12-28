// titan-server: a Steam account of ours as a real player on the Idle server (titantf/titan#1950).
// It is a target to farm strange weapons on; achievement_strange puts it on its spot (farm_target.sp there).
//   - `titan_idle_target` says which account; empty, as it is by default, means that there is none. When it is
//     set while the account is here, it is sent off once and is recognised when it comes back;
//   - when it is the trade bot's account (idle-name.sp), its trades come first: the website says whether it may stand
//     here, asked every 5 seconds while it is here. On a no, or without an answer, it leaves;
//   - it leaves before the last free slots are needed (#1864), and while it is alone here there are no bots;
//   - it is not a player: heartbeats, joins, reserved slots, votes and rewards leave it out (include/titan/farmtarget.inc).
// idle-bots.sp calls FarmTarget_Tick every 5 seconds, on an idle server only.

#define FARM_TARGET_URL "https://titan.tf/api/tradebot/farm-target"

static ConVar s_cvTarget;
static int s_iTargetAccount;    // Steam account number of the target, 0 = none
static int s_iTargetUser;       // user id of the target, 0 = not here
static int s_iTargetJoined;
static int s_iTargetAnswered;   // when the website last answered, 0 = not since it joined
static bool s_bTargetWanted;    // the last answer
static bool s_bTargetStays;     // it may stand here: said in the log once
static int s_iTargetQuota = -1; // tf_bot_quota before it was alone here, -1 = not changed

void FarmTarget_RegisterNatives()
{
	CreateNative("Titan_IsFarmTarget", Native_IsFarmTarget);
}

void FarmTarget_Init()
{
	// Not in cfg/sourcemod/titan-server.cfg: that runs after server.cfg and would empty it.
	s_cvTarget = CreateConVar("titan_idle_target", "", "SteamID64 of our own account that stands on an idle server as a target strange weapons count. Empty = none.", FCVAR_DONTRECORD | FCVAR_PROTECTED);
	s_cvTarget.AddChangeHook(FarmTarget_OnChanged);
	FarmTarget_Read();
}

public void FarmTarget_OnChanged(ConVar convar, const char[] oldValue, const char[] newValue)
{
	FarmTarget_Read();
	FarmTarget_OnAccount();
}

static void FarmTarget_Read()
{
	char id[32];
	s_cvTarget.GetString(id, sizeof(id));
	s_iTargetAccount = SteamId64_Account(id);
	if (id[0] != '\0' && s_iTargetAccount == 0)
	{
		LogError("Farm target: titan_idle_target is not a SteamID64, so there is no target (#1950)");
	}
}

/** Is it the trade bot's account? Also while the website has not said which one that is, as its trades come first. */
bool FarmTarget_Trades()
{
	int trader = IdleName_Account();
#if defined TITAN_LIVETEST
	trader = 0; // the stand-in is on the trade bot's account
#endif
	return trader == 0 || trader == s_iTargetAccount;
}

public any Native_IsFarmTarget(Handle plugin, int params)
{
	return FarmTarget_Is(GetNativeCell(1));
}

bool FarmTarget_Is(int client)
{
	if (client < 1 || client > MaxClients || !IsClientConnected(client) || g_cvIdle == null || !g_cvIdle.BoolValue)
	{
		return false;
	}
#if defined TITAN_LIVETEST
	// The workflow has no Steam accounts: this bot stands in for ours.
	char name[MAX_NAME_LENGTH];
	return GetClientName(client, name, sizeof(name)) && StrContains(name, "Farm Stand-in") != -1;
#else
	return s_iTargetAccount != 0 && !IsFakeClient(client) && GetSteamAccountID(client, false) == s_iTargetAccount;
#endif
}

/** The target, also while it loads the map; 0 when it is not here. */
int FarmTarget_Find()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (FarmTarget_Is(client) && !IsClientInKickQueue(client))
		{
			return client;
		}
	}
	return 0;
}

/** `titan_idle_target` changed: the account it names now joined as a player, so it joins again. */
void FarmTarget_OnAccount()
{
	int client = FarmTarget_Find();
	if (client != 0)
	{
		LogMessage("Farm target: %N was here before the server knew it, it joins again", client);
		KickClient(client, "%s", "Back soon");
	}
}

void FarmTarget_OnClientPutInServer(int client)
{
	if (!FarmTarget_Is(client))
	{
		return;
	}
	int user = GetClientUserId(client);
	if (user != s_iTargetUser) // not after a map change
	{
		s_iTargetUser = user;
		s_iTargetJoined = GetTime();
		s_iTargetAnswered = 0;
		s_bTargetWanted = false;
		s_bTargetStays = false;
		CreateTimer(1.0, Timer_FarmTargetHeartbeat, _, TIMER_FLAG_NO_MAPCHANGE);
	}
	FarmTarget_Ask();
}

void FarmTarget_OnClientDisconnect(int client)
{
	if (s_iTargetUser != 0 && GetClientUserId(client) == s_iTargetUser)
	{
		CreateTimer(1.0, Timer_FarmTargetHeartbeat, _, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The website's number of players is right at once. */
public Action Timer_FarmTargetHeartbeat(Handle timer)
{
	Heartbeat_Send();
	return Plugin_Stop;
}

/** `players`: people on the server, without the target. */
void FarmTarget_Tick(int players)
{
	int client = FarmTarget_Find();
	FarmTarget_Alone(client != 0 && players == 0);
	if (client == 0 || !IsClientInGame(client))
	{
		return;
	}
	FarmTarget_Ask();
	int now = GetTime(), left = MaxClients - GetClientCount(false);
	bool room = FarmTarget_HasRoom(s_bTargetStays, left, Reserved_Kept());
	bool stays = FarmTarget_MayStay(s_bTargetWanted, s_iTargetAnswered == 0 ? -1 : now - s_iTargetAnswered, now - s_iTargetJoined);
	if (!room || !stays)
	{
		LogMessage("Farm target: %N leaves (%s, free slots: %d)", client,
			stays ? "players need the slot" : s_iTargetAnswered == 0 ? "no answer from the website" : "the account is needed for trading", left);
		KickClient(client, "%s", "Back soon");
		return;
	}
	if (!s_bTargetWanted)
	{
		return; // the first answer is on its way
	}
	if (!s_bTargetStays)
	{
		s_bTargetStays = true;
		LogMessage("Farm target: %N is here as a target", client);
	}
	if (GetClientTeam(client) <= view_as<int>(TFTeam_Spectator) || TF2_GetPlayerClass(client) == TFClass_Unknown)
	{
		// It never picks a team or class. achievement_strange moves it to the team that needs a target.
		ChangeClientTeam(client, view_as<int>(TFTeam_Red));
		TF2_SetPlayerClass(client, TFClass_Heavy);
		TF2_RespawnPlayer(client);
	}
}

/** Nobody plays: the bots would fight each other all day, as a person on the server keeps them there. */
static void FarmTarget_Alone(bool alone)
{
	ConVar quota = FindConVar("tf_bot_quota");
	if (quota == null)
	{
		return;
	}
	if (alone && quota.IntValue > 0)
	{
		s_iTargetQuota = quota.IntValue;
		quota.IntValue = 0;
	}
	else if (!alone && s_iTargetQuota >= 0)
	{
		if (quota.IntValue == 0)
		{
			quota.IntValue = s_iTargetQuota;
		}
		s_iTargetQuota = -1;
	}
}

static void FarmTarget_Ask()
{
#if defined TITAN_LIVETEST
	s_bTargetWanted = IdleName_Find("AFK dummy trades") == 0; // this bot stands in for a trade
	s_iTargetAnswered = GetTime();
#else
	if (!FarmTarget_Trades())
	{
		s_bTargetWanted = true; // it has nothing else to do
		s_iTargetAnswered = GetTime();
		return;
	}
	HTTPRequest request = new HTTPRequest(FARM_TARGET_URL);
	request.Timeout = 10;
	request.Get(FarmTarget_OnAnswer, s_iTargetUser);
#endif
}

/** {"wanted": true} while the account has nothing else to do. Anything else is no answer, and it leaves soon. */
public void FarmTarget_OnAnswer(HTTPResponse response, any user, const char[] error)
{
	// Status first: Data raises a native error on a body that is not JSON.
	if (user != s_iTargetUser || error[0] != '\0' || response.Status != HTTPStatus_OK)
	{
		return;
	}
	JSONObject answer = view_as<JSONObject>(response.Data);
	if (answer == null || !answer.HasKey("wanted") || answer.IsNull("wanted"))
	{
		return;
	}
	s_bTargetWanted = answer.GetBool("wanted");
	s_iTargetAnswered = GetTime();
}
