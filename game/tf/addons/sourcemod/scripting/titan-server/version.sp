// titan-server: plugin build checks (legacy titan/update.sp). The published
// build comes from the bootstrap server section `version` (titan-api refetches
// the bootstrap the moment a players:revs answer reports a new build, see
// TitanAPI_HasLiveVersion). Against an older API that does not report it, the
// old check stays: `GET /version` (v1 alias of /api/servers/game/version)
// every 60 s. Decisions wait until 60 s after the map start, as the old timer
// did, so a build that is not installed yet cannot reload the map in a loop.
// A newer *required* build reloads the map after 5 s, but never during an MvM run: there it waits for
// the next map change or for an empty server; a newer optional build
// reloads an empty server after 30 s (also when the last player leaves),
// otherwise it is applied at the next map change. Either reload waits until a
// new titan-server.smx is on disk (a pinned server keeps its older release, so
// a reload would only change the map). `!version` prints one
// tagged line: the running build, its commit (TITAN_COMMIT), and the published build with its
// commit and release day when they differ (titantf/titan#1705, #1729), and how many builds the
// server is behind (#1842). The published build follows the plugins-stable release
// by itself (API job published-build-sync, #952), numbered like TITAN_VERSION (#1414).

#include <titan/common/tag>

#define VERSION_CHECK_SECONDS 60.0
// A server installs a release before the API has read it. The API reads it at a server's report, else
// within 5 minutes (published-build-sync), so only a build that is still ahead after that is told (#1072).
#define VERSION_AHEAD_SECONDS 330.0

int g_iVersionGlobal[4];
char g_sVersionGlobal[32];
// Commit (8 signs) and release day ("23 Dec") of the published build, "" when the API does not say.
static char s_sVersionCommit[9];
static char s_sVersionDay[8];
bool g_bVersionKnown;
static bool s_bVersionRequired;
// VERSION_CHECK_SECONDS passed since the map start: decisions may run.
static bool s_bVersionSettled;
static Handle s_hVersionCheck;
static Handle s_hVersionRestart;
// Runs while this build is newer than the published one and the API may still have to read the release.
static Handle s_hVersionAhead;
// The published build this server is ahead of, also after that wait.
static char s_sVersionAheadOf[32];
// The published build this plugin already reloaded the map for. Plugin globals survive a map change
// (a reload that installed new plugin files starts fresh), so a reload that changed nothing is not
// repeated: without this an empty server reloads its map every minute or two forever.
static char s_sVersionReloadedFor[32];
// The required build that waits for an MvM run: said once.
static char s_sVersionHeldFor[32];
// Change time of this plugin's own .smx when it loaded. A server pinned to an older release
// (plugin-pull) keeps the same file, so a reload for a newer published build would install
// nothing and only change the map; reloads wait until a new file is on disk.
static int s_iVersionFileTime = -1;

void Version_Init()
{
	s_iVersionFileTime = Version_FileTime();
	RegConsoleCmd("sm_v", Command_Version, "Show the running Titan build.");
	RegConsoleCmd("sm_version", Command_Version, "Show the running Titan build.");
}

void Version_OnMapStart()
{
	// Timers with TIMER_FLAG_NO_MAPCHANGE died with the last map.
	s_bVersionSettled = false;
	s_hVersionRestart = null;
	s_hVersionAhead = null;
	s_hVersionCheck = CreateTimer(VERSION_CHECK_SECONDS, Timer_CheckVersion, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	Version_ReadSection();
}

/** Bootstrap (re)loaded: its `version` section is the published build. */
void Version_OnBootstrap()
{
	if (!Version_ReadSection() || !s_bVersionSettled)
	{
		return;
	}
	Version_Evaluate();
	// The API stopped reporting the build (older API again): poll it once more.
	if (!Version_IsLive() && s_hVersionCheck == null)
	{
		s_hVersionCheck = CreateTimer(VERSION_CHECK_SECONDS, Timer_CheckVersion, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** The last player leaving lets a pending build install. */
void Version_OnClientDisconnect(int client)
{
	if (IsFakeClient(client) || !s_bVersionSettled || s_hVersionRestart != null || !g_bVersionKnown
		|| Version_Compare() <= 0 || !Version_MayReload())
	{
		return;
	}
	// The leaving player still counts as connected here.
	if (Server_CountConnectedHumans() <= 1)
	{
		// Every map change disconnects all players too, and ends this timer: the log line waits
		// until the server is really empty (titantf/titan#4578).
		s_hVersionRestart = CreateTimer(30.0, Timer_VersionRestartMap, false, TIMER_FLAG_NO_MAPCHANGE);
	}
}

/** titan-api reports the published build with every revs answer. */
static bool Version_IsLive()
{
	return g_bApi && GetFeatureStatus(FeatureType_Native, "TitanAPI_HasLiveVersion") == FeatureStatus_Available
		&& TitanAPI_HasLiveVersion();
}

/** Parse "X.Y.Z[.N]" (a non-numeric suffix such as "-dev" makes it a dev build). */
static bool Version_Parse(const char[] text, int parts[4])
{
	char split[4][16];
	int count = ExplodeString(text, ".", split, sizeof(split), sizeof(split[]));
	bool numeric = true;
	for (int i = 0; i < 4; i++)
	{
		parts[i] = 0;
		if (i < count)
		{
			int value;
			if (StringToIntEx(split[i], value) != strlen(split[i]))
			{
				numeric = false;
			}
			parts[i] = value;
		}
	}
	return numeric;
}

static bool Version_IsDev()
{
	int parts[4];
	return !Version_Parse(TITAN_VERSION, parts);
}

/** A map reload can still install the published build: not a dev build (game/server/setup.sh names
 *  its builds after the git commit and installs them itself, so a reload never changes one), and not
 *  already reloaded for this published build. */
static bool Version_MayReload()
{
	return !Version_IsDev() && !StrEqual(s_sVersionReloadedFor, g_sVersionGlobal) && Version_IsStaged();
}

/** Change time of plugins/<this plugin>.smx, -1 when unknown. */
int Version_FileTime()
{
	char file[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	GetPluginFilename(null, file, sizeof(file));
	BuildPath(Path_SM, path, sizeof(path), "plugins/%s", file);
	return GetFileTime(path, FileTime_LastChange);
}

/** A new build of this plugin is on disk since it loaded (installed at the next map change). Unknown
 *  times count as staged, so the old behaviour stays when the file cannot be read. */
static bool Version_IsStaged()
{
	int now = Version_FileTime();
	return s_iVersionFileTime == -1 || now == -1 || now != s_iVersionFileTime;
}

/** >0 when the published build is newer than the running one. */
static int Version_Compare()
{
	int local[4];
	Version_Parse(TITAN_VERSION, local);
	for (int i = 0; i < 4; i++)
	{
		if (g_iVersionGlobal[i] != local[i])
		{
			return g_iVersionGlobal[i] > local[i] ? 1 : -1;
		}
	}
	return 0;
}

/** Keep the commit and the release day ("2026-12-23T16:04:36.000Z" -> "23 Dec") of the published build. */
static void Version_KeepRelease(const char[] commit, const char[] releasedAt)
{
	static const char months[][] = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };
	strcopy(s_sVersionCommit, sizeof(s_sVersionCommit), commit);
	s_sVersionDay[0] = '\0';
	if (strlen(releasedAt) < 10 || releasedAt[4] != '-' || releasedAt[7] != '-')
	{
		return;
	}
	int month = StringToInt(releasedAt[5]), day = StringToInt(releasedAt[8]);
	if (month >= 1 && month <= 12 && day >= 1 && day <= 31)
	{
		Format(s_sVersionDay, sizeof(s_sVersionDay), "%d %s", day, months[month - 1]);
	}
}

/** "3.2.1.681 (1a2b3c4d, 23 Dec)", without the parts that are not known. A commit that the build
 *  already names (setup.sh names its builds after it) is not repeated. */
static void Version_Name(const char[] build, const char[] commit, const char[] day, char[] text, int maxlen)
{
	bool named = commit[0] != '\0' && StrContains(build, commit) == -1;
	if (!named && day[0] == '\0')
	{
		strcopy(text, maxlen, build);
		return;
	}
	Format(text, maxlen, "%s (%s%s%s)", build, named ? commit : "", named && day[0] != '\0' ? ", " : "", day);
}

/** ", 4 builds behind": the published release number less the running one, "" when either is not
 *  known. That number only counts up, also when major, minor or patch change (release_version.py). */
static void Version_Behind(char[] text, int maxlen)
{
	int local[4];
	Version_Parse(TITAN_VERSION, local);
	int behind = g_iVersionGlobal[3] - local[3];
	text[0] = '\0';
	if (local[3] > 0 && behind > 0)
	{
		Format(text, maxlen, ", %d build%s behind", behind, behind == 1 ? "" : "s");
	}
}

/** The whole answer of !version, without the tag. */
static void Version_Text(char[] text, int maxlen)
{
	char commit[9], own[64], newest[64];
	strcopy(commit, sizeof(commit), TITAN_COMMIT);
	bool dev = Version_IsDev();
	int compare = g_bVersionKnown ? Version_Compare() : 0;
	bool current = g_bVersionKnown && !dev && compare == 0;
	Version_Name(TITAN_VERSION, commit, current ? s_sVersionDay : "", own, sizeof(own));
	Version_Name(g_sVersionGlobal, s_sVersionCommit, s_sVersionDay, newest, sizeof(newest));
	if (current)
	{
		Format(text, maxlen, "Server version %s, up to date.", own);
	}
	else if (!g_bVersionKnown)
	{
		Format(text, maxlen, "Server version %s, %s.", own, dev ? "development build" : "checking for updates");
	}
	else if (dev)
	{
		Format(text, maxlen, "Server version %s, development build. Newest is %s.", own, newest);
	}
	else if (compare < 0 && !StrEqual(s_sVersionAheadOf, g_sVersionGlobal))
	{
		Format(text, maxlen, "Server version %s, checking for updates.", own);
	}
	else if (compare < 0)
	{
		Format(text, maxlen, "Server version %s, newer than the released %s.", own, newest);
	}
	else
	{
		// Only a build that is on this server's disk loads at the map change.
		bool staged = s_iVersionFileTime != -1 && Version_FileTime() != -1 && Version_IsStaged();
		char behind[32];
		Version_Behind(behind, sizeof(behind));
		Format(text, maxlen, "Server version %s%s. Newest is %s. %s", own, behind, newest,
			staged ? "It loads by itself at the next map change." : "It is not installed on this server yet.");
	}
}

/** "titan.tf | Server version 3.2.1.681 (1a2b3c4d, 23 Dec), up to date." (#1705, #1729). */
public Action Command_Version(int client, int args)
{
	char text[224];
	Version_Text(text, sizeof(text));
	ReplyToCommand(client, "%s%s", TITAN_TAG_PLAIN, text);
	LogMessage("!version: \"%s\"", text);
	return Plugin_Handled;
}

/** First check after the map start; afterwards GET /version only while the API does not report the build. */
public Action Timer_CheckVersion(Handle timer)
{
	s_bVersionSettled = true;
	if (Version_IsLive())
	{
		s_hVersionCheck = null;
		Version_ReadSection();
		Version_Evaluate();
		return Plugin_Stop;
	}
	if (g_bApi)
	{
		TitanAPI_Get("/version", null, Version_OnResponse, 0, 3600);
	}
	return Plugin_Continue;
}

public void Version_OnResponse(int httpStatus, JSON body, const char[] error, any data)
{
	if (httpStatus != 200 || body == null)
	{
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	g_iVersionGlobal[0] = obj.GetInt("major");
	g_iVersionGlobal[1] = obj.GetInt("minor");
	g_iVersionGlobal[2] = obj.GetInt("revision");
	g_iVersionGlobal[3] = obj.GetInt("build");
	obj.GetString("version", g_sVersionGlobal, sizeof(g_sVersionGlobal));
	s_bVersionRequired = obj.GetBool("required");
	char commit[48], releasedAt[32];
	obj.GetString("commit", commit, sizeof(commit));
	if (obj.HasKey("releasedAt") && !obj.IsNull("releasedAt"))
	{
		obj.GetString("releasedAt", releasedAt, sizeof(releasedAt));
	}
	Version_KeepRelease(commit, releasedAt);
	g_bVersionKnown = true;
	Version_Evaluate();
}

/** The cached bootstrap `version` section (flat: "version.major" … "version.required" = "1"/"0"). */
static bool Version_ReadSection()
{
	char published[32];
	if (!g_bApi || !TitanAPI_GetServerString("version.version", published, sizeof(published)) || published[0] == '\0')
	{
		return false;
	}
	int major, minor, revision, build, required;
	TitanAPI_GetServerInt("version.major", major);
	TitanAPI_GetServerInt("version.minor", minor);
	TitanAPI_GetServerInt("version.revision", revision);
	TitanAPI_GetServerInt("version.build", build);
	TitanAPI_GetServerInt("version.required", required);
	g_iVersionGlobal[0] = major;
	g_iVersionGlobal[1] = minor;
	g_iVersionGlobal[2] = revision;
	g_iVersionGlobal[3] = build;
	strcopy(g_sVersionGlobal, sizeof(g_sVersionGlobal), published);
	s_bVersionRequired = required != 0;
	char commit[48], releasedAt[32];
	TitanAPI_GetServerString("version.commit", commit, sizeof(commit));
	TitanAPI_GetServerString("version.releasedAt", releasedAt, sizeof(releasedAt));
	Version_KeepRelease(commit, releasedAt);
	g_bVersionKnown = true;
	return true;
}

/** Players are in an MvM run, which a reload of the map would end. */
static bool Version_RunHolds()
{
	bool wave;
	return Server_CountConnectedHumans() > 0 && Tf2Update_InRun(wave);
}

/** Act on the published build (once per map while a reload is pending). */
static void Version_Evaluate()
{
	if (!g_bVersionKnown || s_hVersionRestart != null)
	{
		return;
	}
	int compare = Version_Compare();
	if (compare >= 0)
	{
		delete s_hVersionAhead;
	}
	else if (!StrEqual(s_sVersionAheadOf, g_sVersionGlobal))
	{
		if (s_hVersionAhead == null)
		{
			s_hVersionAhead = CreateTimer(VERSION_AHEAD_SECONDS, Timer_VersionAhead, _, TIMER_FLAG_NO_MAPCHANGE);
		}
		return;
	}
	if (compare < 0)
	{
		LogMessage("Server build %s is newer than the published build %s.", TITAN_VERSION, g_sVersionGlobal);
		return;
	}
	if (compare == 0)
	{
		LogMessage("Server is up to date (%s).", TITAN_VERSION);
		return;
	}
	if (!Version_MayReload())
	{
		if (Version_IsDev())
		{
			LogMessage("A newer server build is published (%s -> %s). Not reloading the map: this build is installed by setup, not by a reload.", TITAN_VERSION, g_sVersionGlobal);
		}
		else if (!Version_IsStaged())
		{
			LogMessage("A newer server build is published (%s -> %s). Not reloading the map: it is not on this server yet (pinned release).", TITAN_VERSION, g_sVersionGlobal);
		}
		else
		{
			LogMessage("A newer server build is published (%s -> %s). Not reloading the map: a reload for it already ran and changed nothing.", TITAN_VERSION, g_sVersionGlobal);
		}
	}
	else if (s_bVersionRequired && Version_RunHolds())
	{
		if (StrEqual(s_sVersionHeldFor, g_sVersionGlobal))
		{
			return;
		}
		strcopy(s_sVersionHeldFor, sizeof(s_sVersionHeldFor), g_sVersionGlobal);
		PrintToChatAll("\x07FF4040A mandatory server patch has been released (%s -> %s). It loads after your mission, at the next map change.", TITAN_VERSION, g_sVersionGlobal);
		LogMessage("A mandatory server patch has been released (%s -> %s). An MvM run is on: it loads at the next map change.", TITAN_VERSION, g_sVersionGlobal);
	}
	else if (s_bVersionRequired)
	{
		PrintToChatAll("\x07FF4040A mandatory server patch has been released (%s -> %s). Reloading the map to apply the update..", TITAN_VERSION, g_sVersionGlobal);
		PrintCenterTextAll("A mandatory server patch has been released (%s -> %s). Reloading the map to apply the update..", TITAN_VERSION, g_sVersionGlobal);
		LogMessage("A mandatory server patch has been released (%s -> %s). Reloading the map.", TITAN_VERSION, g_sVersionGlobal);
		s_hVersionRestart = CreateTimer(5.0, Timer_VersionRestartMap, true, TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (Server_CountConnectedHumans() == 0)
	{
		LogMessage("An optional server patch has been released (%s -> %s). Installing in 30 seconds..", TITAN_VERSION, g_sVersionGlobal);
		s_hVersionRestart = CreateTimer(30.0, Timer_VersionRestartMap, false, TIMER_FLAG_NO_MAPCHANGE);
	}
	else
	{
		LogMessage("An optional server patch has been released (%s -> %s). It is applied at the next map change.", TITAN_VERSION, g_sVersionGlobal);
	}
}

/** The API had its time to read the release: a build that is still ahead is told now. */
public Action Timer_VersionAhead(Handle timer)
{
	s_hVersionAhead = null;
	if (Version_IsLive())
	{
		Version_ReadSection();
	}
	if (Version_Compare() < 0)
	{
		strcopy(s_sVersionAheadOf, sizeof(s_sVersionAheadOf), g_sVersionGlobal);
	}
	Version_Evaluate();
	return Plugin_Stop;
}

public Action Timer_VersionRestartMap(Handle timer, any ignorePlayers)
{
	s_hVersionRestart = null;
	if (view_as<bool>(ignorePlayers) || Server_CountConnectedHumans() == 0)
	{
		if (!view_as<bool>(ignorePlayers))
		{
			LogMessage("The server is empty: installing the server patch (%s -> %s).", TITAN_VERSION, g_sVersionGlobal);
		}
		strcopy(s_sVersionReloadedFor, sizeof(s_sVersionReloadedFor), g_sVersionGlobal);
		char map[PLATFORM_MAX_PATH];
		Idle_ReloadMap(map, sizeof(map));
		ForceChangeLevel(map, "Titan update");
	}
	return Plugin_Stop;
}
