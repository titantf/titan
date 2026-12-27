// titan-server: does a player who joins have the Titan launcher (#45)? Log only:
// nobody is ever refused or kicked for the answer.
//
// One line per join, once the API answered (map changes write none, also with an update of this plugin):
//   [Join] [U:1:123] joined: launcher=yes cl_allowdownload=1 cl_downloadfilter=all map=<map>
// one when that player is in the game, with the time from connecting to entering
// (download and loading together, #1690):
//   [Join] [U:1:123] entered: launcher=yes ... map=<map> after=48s
// or this one when the player leaves before entering the game:
//   [Join] [U:1:123] dropped before entering: launcher=no cl_allowdownload=0
//     cl_downloadfilter=all map=<map> after=12s why=download_off reason="Map is missing"
//
// from=mirror after the map: this try got the second download address (joinhelp.sp, #1690).
//
// why (#1584) sorts the drops: download_off, map_missing, map_differs, timed_out,
// long_wait (left after a minute or more of loading), left (sooner) or other.
// joinhelp.sp tells the player what to do when the next try would fail too.
//
// launcher: yes = the account has a live launcher sign-in, no = it has none
// (also a launcher that is signed out), unknown = no answer from titan.tf.
// A setting is "?" while the player's game has not told us its value.
//
// The same answer names the outdated content packs that this map uses: packwarn.sp.
//
// The API only answers once titan-api's session.start is applied, so the
// question is repeated for some seconds. A player who is gone by then has both
// lines waiting in s_Waiting.
//
// An update of this plugin is applied at a map change and empties its memory, so the joins
// go through LAUNCHERLOG_CARRY: without it everyone who stayed was a new join (#1690).

#define LAUNCHERLOG_TRIES 6
#define LAUNCHERLOG_FIRST_WAIT 1.0
#define LAUNCHERLOG_WAIT 3.0
#define LAUNCHERLOG_LINE 512
#define LAUNCHERLOG_ANSWER "{launcher}"
/** The time, then "<userid> <joined> <load time> <launcher> <allow> <filter>" per player: no names, no Steam ids. */
#define LAUNCHERLOG_CARRY "data/titan-joins.txt"
/** Seconds from unloading to loading again; an older file is of an earlier run of the server. */
#define LAUNCHERLOG_CARRY_AGE 120.0

/** Lines of players who left before the answer: "j<userid>", "e<userid>" and "d<userid>". */
static StringMap s_Waiting;
/** Joins from before this plugin was reloaded: userid to its line of LAUNCHERLOG_CARRY. */
static StringMap s_Carried;

static int s_iUserId[MAXPLAYERS + 1];
static bool s_bEntered[MAXPLAYERS + 1];
static bool s_bAsked[MAXPLAYERS + 1];
static float s_fConnected[MAXPLAYERS + 1];
/** When this join began; unlike s_fConnected a map change keeps it. */
static float s_fJoined[MAXPLAYERS + 1];
/** Seconds this join took to enter the game, -1 until then. */
static int s_iLoadTime[MAXPLAYERS + 1];
static char s_sId[MAXPLAYERS + 1][32];
static char s_sLauncher[MAXPLAYERS + 1][8];
static char s_sAllow[MAXPLAYERS + 1][16];
static char s_sFilter[MAXPLAYERS + 1][16];

void LauncherLog_Init()
{
	s_Waiting = new StringMap();
	s_Carried = new StringMap();
	LauncherLog_ReadCarried();
	HookEvent("player_disconnect", Event_LauncherLogDisconnect, EventHookMode_Pre);
}

void LauncherLog_OnPluginEnd()
{
	char path[PLATFORM_MAX_PATH], launcher[8];
	BuildPath(Path_SM, path, sizeof(path), LAUNCHERLOG_CARRY);
	File file = OpenFile(path, "w");
	if (file == null)
	{
		return;
	}
	file.WriteLine("%f", GetEngineTime());
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_iUserId[client] != 0)
		{
			strcopy(launcher, sizeof(launcher), s_sLauncher[client]);
			if (launcher[0] == '\0')
			{
				launcher = "-";
			}
			file.WriteLine("%d %f %d %s %s %s", s_iUserId[client], s_fJoined[client], s_iLoadTime[client],
				launcher, s_sAllow[client], s_sFilter[client]);
		}
	}
	delete file;
}

/** The file is used once. A restarted server counts its time and its userids from the start again. */
static void LauncherLog_ReadCarried()
{
	char path[PLATFORM_MAX_PATH], line[128], userid[16];
	BuildPath(Path_SM, path, sizeof(path), LAUNCHERLOG_CARRY);
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return;
	}
	if (file.ReadLine(line, sizeof(line)))
	{
		float age = GetEngineTime() - StringToFloat(line);
		while (age >= 0.0 && age <= LAUNCHERLOG_CARRY_AGE && file.ReadLine(line, sizeof(line)))
		{
			TrimString(line);
			if (SplitString(line, " ", userid, sizeof(userid)) > 0)
			{
				s_Carried.SetString(userid, line);
			}
		}
	}
	delete file;
	DeleteFile(path);
}

/**
 * A join from before the reload goes on. The API is asked again, because packwarn.sp lost its
 * answer too; LauncherLog_Finish writes nothing for a player who has one here.
 */
static void LauncherLog_TakeCarried(int client, int userid)
{
	char key[16], line[128], part[6][24];
	IntToString(userid, key, sizeof(key));
	if (!s_Carried.GetString(key, line, sizeof(line)))
	{
		return;
	}
	s_Carried.Remove(key);
	if (ExplodeString(line, " ", part, sizeof(part), sizeof(part[])) != sizeof(part))
	{
		return;
	}
	s_fJoined[client] = StringToFloat(part[1]);
	s_iLoadTime[client] = StringToInt(part[2]);
	if (!StrEqual(part[3], "-"))
	{
		strcopy(s_sLauncher[client], sizeof(s_sLauncher[]), part[3]);
	}
	strcopy(s_sAllow[client], sizeof(s_sAllow[]), part[4]);
	strcopy(s_sFilter[client], sizeof(s_sFilter[]), part[5]);
}

/** Also runs on a map change: the userid stays, so that is not a new join. */
void LauncherLog_OnClientConnected(int client)
{
	s_bEntered[client] = false;
	if (IsFakeClient(client))
	{
		s_iUserId[client] = 0;
		return;
	}
	s_fConnected[client] = GetEngineTime();
	int userid = GetClientUserId(client);
	if (s_iUserId[client] != userid)
	{
		s_iUserId[client] = userid;
		s_fJoined[client] = s_fConnected[client];
		s_iLoadTime[client] = -1;
		s_bAsked[client] = false;
		s_sId[client][0] = '\0';
		s_sLauncher[client][0] = '\0';
		strcopy(s_sAllow[client], sizeof(s_sAllow[]), "?");
		strcopy(s_sFilter[client], sizeof(s_sFilter[]), "?");
		LauncherLog_TakeCarried(client, userid);
	}
	LauncherLog_AskSettings(client);
}

void LauncherLog_OnClientAuthorized(int client)
{
	if (IsFakeClient(client) || s_bAsked[client] || s_iUserId[client] != GetClientUserId(client))
	{
		return;
	}
	char steam64[32];
	if (!GetClientAuthId(client, AuthId_SteamID64, steam64, sizeof(steam64))
		|| !GetClientAuthId(client, AuthId_Steam3, s_sId[client], sizeof(s_sId[])))
	{
		return;
	}
	s_bAsked[client] = true;
	LauncherLog_Schedule(LAUNCHERLOG_FIRST_WAIT, s_iUserId[client], 1, steam64, s_sId[client]);
}

void LauncherLog_OnClientPutInServer(int client)
{
	s_bEntered[client] = true;
	// Bots have no join to follow, and a map change is not a new join.
	if (s_iUserId[client] == 0 || s_iUserId[client] != GetClientUserId(client) || s_iLoadTime[client] >= 0)
	{
		return;
	}
	s_iLoadTime[client] = RoundToFloor(GetEngineTime() - s_fJoined[client]);
	// Not answered yet: LauncherLog_Finish writes it after the "joined" line.
	if (s_sLauncher[client][0] != '\0')
	{
		char line[LAUNCHERLOG_LINE];
		LauncherLog_EnteredLine(client, s_sId[client], line, sizeof(line));
		LauncherLog_Write(line, s_sLauncher[client]);
	}
}

/** Asks for the settings we do not have yet (a game that is still loading may miss a question). */
static void LauncherLog_AskSettings(int client)
{
	if (s_sAllow[client][0] == '?')
	{
		QueryClientConVar(client, "cl_allowdownload", OnQuery_LauncherLog);
	}
	if (s_sFilter[client][0] == '?')
	{
		QueryClientConVar(client, "cl_downloadfilter", OnQuery_LauncherLog);
	}
}

public void OnQuery_LauncherLog(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result != ConVarQuery_Okay || client < 1 || client > MaxClients)
	{
		return;
	}
	// The player's game sends this text: letters and digits only.
	char value[16];
	int len = 0;
	for (int i = 0; cvarValue[i] != '\0' && len < sizeof(value) - 1; i++)
	{
		if (IsCharAlpha(cvarValue[i]) || IsCharNumeric(cvarValue[i]))
		{
			value[len++] = cvarValue[i];
		}
	}
	value[len] = '\0';
	if (len == 0)
	{
		return;
	}
	if (StrEqual(cvarName, "cl_allowdownload"))
	{
		strcopy(s_sAllow[client], sizeof(s_sAllow[]), value);
	}
	else
	{
		strcopy(s_sFilter[client], sizeof(s_sFilter[]), value);
	}
}

/** Not tied to the map: the question outlives a map change and the player. */
static void LauncherLog_Schedule(float wait, int userid, int attempt, const char[] steam64, const char[] id)
{
	DataPack pack = new DataPack();
	pack.WriteCell(userid);
	pack.WriteCell(attempt);
	pack.WriteString(steam64);
	pack.WriteString(id);
	CreateTimer(wait, Timer_LauncherLogAsk, pack);
}

public Action Timer_LauncherLogAsk(Handle timer, DataPack pack)
{
	char steam64[32], path[64];
	pack.Reset();
	int userid = pack.ReadCell();
	pack.ReadCell();
	pack.ReadString(steam64, sizeof(steam64));

	int client = LauncherLog_Client(userid);
	if (client != 0)
	{
		LauncherLog_AskSettings(client);
	}
	if (g_bApi)
	{
		Format(path, sizeof(path), "/players/%s/launcher", steam64);
		char map[PLATFORM_MAX_PATH];
		Server_GetMapName(map, sizeof(map));
		StringMap query = new StringMap();
		query.SetString("map", map);
		TitanAPI_Get(path, query, OnLauncherLogAnswer, pack);
		delete query;
	}
	else
	{
		LauncherLog_Answer(pack, "");
	}
	return Plugin_Stop;
}

public void OnLauncherLogAnswer(int httpStatus, JSON body, const char[] error, any data)
{
	char launcher[8];
	if (httpStatus == 200 && body != null)
	{
		JSONObject answer = view_as<JSONObject>(body);
		if (answer.HasKey("launcher"))
		{
			strcopy(launcher, sizeof(launcher), answer.GetBool("launcher") ? "yes" : "no");
			char steam64[32];
			DataPack pack = view_as<DataPack>(data);
			pack.Reset();
			int userid = pack.ReadCell();
			pack.ReadCell();
			pack.ReadString(steam64, sizeof(steam64));
			PackWarn_OnAnswer(userid, steam64, answer);
		}
	}
	LauncherLog_Answer(view_as<DataPack>(data), launcher);
}

/** "" = no answer: ask again, and after the last try it is "unknown". Closes the pack. */
static void LauncherLog_Answer(DataPack pack, const char[] launcher)
{
	char steam64[32], id[32];
	pack.Reset();
	int userid = pack.ReadCell();
	int attempt = pack.ReadCell();
	pack.ReadString(steam64, sizeof(steam64));
	pack.ReadString(id, sizeof(id));
	delete pack;

	if (launcher[0] != '\0')
	{
		LauncherLog_Finish(userid, id, launcher);
	}
	else if (attempt < LAUNCHERLOG_TRIES)
	{
		LauncherLog_Schedule(LAUNCHERLOG_WAIT, userid, attempt + 1, steam64, id);
	}
	else
	{
		LauncherLog_Finish(userid, id, "unknown");
	}
}

static void LauncherLog_Finish(int userid, const char[] id, const char[] launcher)
{
	char line[LAUNCHERLOG_LINE];
	int client = LauncherLog_Client(userid);
	if (client != 0)
	{
		if (s_sLauncher[client][0] != '\0')
		{
			return; // answered before this plugin was reloaded: the lines are in the log
		}
		strcopy(s_sLauncher[client], sizeof(s_sLauncher[]), launcher);
		LauncherLog_Line(client, id, "joined:", line, sizeof(line));
		LauncherLog_Write(line, launcher);
		if (s_iLoadTime[client] >= 0)
		{
			LauncherLog_EnteredLine(client, id, line, sizeof(line));
			LauncherLog_Write(line, launcher);
		}
		return;
	}
	LauncherLog_WriteWaiting("j", userid, launcher);
	LauncherLog_WriteWaiting("e", userid, launcher);
	LauncherLog_WriteWaiting("d", userid, launcher);
}

static void LauncherLog_WriteWaiting(const char[] prefix, int userid, const char[] launcher)
{
	char key[16], line[LAUNCHERLOG_LINE];
	Format(key, sizeof(key), "%s%d", prefix, userid);
	if (s_Waiting.GetString(key, line, sizeof(line)))
	{
		s_Waiting.Remove(key);
		LauncherLog_Write(line, launcher);
	}
}

/** Fires for every player who leaves, also one who is still loading; not on a map change. */
public Action Event_LauncherLogDisconnect(Event event, const char[] name, bool dontBroadcast)
{
	int userid = event.GetInt("userid");
	int client = LauncherLog_Client(userid);
	if (client == 0)
	{
		return Plugin_Continue;
	}
	s_iUserId[client] = 0;

	char id[32], line[LAUNCHERLOG_LINE];
	strcopy(id, sizeof(id), s_sId[client]);
	if (id[0] == '\0')
	{
		event.GetString("networkid", id, sizeof(id));
	}
	// Asked but not answered yet: the lines wait for LauncherLog_Finish.
	bool answered = s_sLauncher[client][0] != '\0';
	bool waiting = s_bAsked[client] && !answered;
	if (!answered)
	{
		strcopy(s_sLauncher[client], sizeof(s_sLauncher[]), "unknown");
		LauncherLog_Line(client, id, "joined:", line, sizeof(line));
		LauncherLog_WriteOrWait(line, s_sLauncher[client], waiting, "j", userid);
		if (s_iLoadTime[client] >= 0)
		{
			LauncherLog_EnteredLine(client, id, line, sizeof(line));
			LauncherLog_WriteOrWait(line, s_sLauncher[client], waiting, "e", userid);
		}
	}
	if (!s_bEntered[client])
	{
		char reason[128], label[16], drop[LAUNCHERLOG_LINE];
		event.GetString("reason", reason, sizeof(reason));
		LauncherLog_CleanReason(client, reason);
		int seconds = RoundToFloor(GetEngineTime() - s_fConnected[client]);
		JoinDrop why = JoinHelp_Why(reason, s_sAllow[client], s_sFilter[client], seconds);
		JoinHelp_Label(why, label, sizeof(label));
		JoinHelp_OnDrop(client, why, seconds);
		LauncherLog_Line(client, id, "dropped before entering:", line, sizeof(line));
		Format(drop, sizeof(drop), "%s after=%ds why=%s reason=\"%s\"", line, seconds, label, reason);
		LauncherLog_WriteOrWait(drop, s_sLauncher[client], waiting, "d", userid);
	}
	return Plugin_Continue;
}

/** The player of a join we follow, or 0 once they left. */
static int LauncherLog_Client(int userid)
{
	int client = GetClientOfUserId(userid);
	return client > 0 && s_iUserId[client] == userid ? client : 0;
}

static void LauncherLog_Line(int client, const char[] id, const char[] what, char[] line, int maxlen)
{
	char map[PLATFORM_MAX_PATH];
	Server_GetMapName(map, sizeof(map));
	Format(line, maxlen, "[Join] %s %s launcher=%s cl_allowdownload=%s cl_downloadfilter=%s map=%s%s",
		id, what, LAUNCHERLOG_ANSWER, s_sAllow[client], s_sFilter[client], map, JoinHelp_FromMirror(client) ? " from=mirror" : "");
}

static void LauncherLog_EnteredLine(int client, const char[] id, char[] line, int maxlen)
{
	LauncherLog_Line(client, id, "entered:", line, maxlen);
	Format(line, maxlen, "%s after=%ds", line, s_iLoadTime[client]);
}

static void LauncherLog_WriteOrWait(char[] line, const char[] launcher, bool waiting, const char[] prefix, int userid)
{
	if (!waiting)
	{
		LauncherLog_Write(line, launcher);
		return;
	}
	char key[16];
	Format(key, sizeof(key), "%s%d", prefix, userid);
	s_Waiting.SetString(key, line);
}

/** `line` is a LAUNCHERLOG_LINE buffer. */
static void LauncherLog_Write(char[] line, const char[] launcher)
{
	ReplaceStringEx(line, LAUNCHERLOG_LINE, LAUNCHERLOG_ANSWER, launcher);
	LogMessage("%s", line);
}

/** No player name in the log ("<name> timed out"), and nothing that breaks the line. */
static void LauncherLog_CleanReason(int client, char[] reason)
{
	char name[MAX_NAME_LENGTH];
	int len = 0;
	if (GetClientName(client, name, sizeof(name)))
	{
		len = strlen(name);
	}
	if (len > 0 && strncmp(reason, name, len) == 0 && reason[len] == ' ')
	{
		int from = len + 1, to = 0;
		do
		{
			reason[to] = reason[from++];
		}
		while (reason[to++] != '\0');
	}
	for (int i = 0; reason[i] != '\0'; i++)
	{
		if (reason[i] < ' ')
		{
			reason[i] = ' ';
		}
		else if (reason[i] == '"')
		{
			reason[i] = '\'';
		}
	}
}
