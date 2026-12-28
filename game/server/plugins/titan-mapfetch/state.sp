// titan-mapfetch: the chosen map is the map that loads (titantf/titan#714; included by
// ../titan-mapfetch.sp).
//
// When a mission is won, TF2 asks for a map change on EVERY tick until the map is gone, always to
// its own pick from the map cycle (mvm_decoy). SourceMod swaps in sm_nextmap on the first ask, then empties it, so the
// second ask went to mvm_decoy: at once, or as a leftover command on the freshly loaded map. Here:
//  - sm_nextmap goes back as soon as SourceMod empties it, so every ask names the same map;
//  - once a change is under way the game's other asks are dropped, also the ones left over on the
//    next map. A map change also loads plugin updates: a new titan-mapfetch reads from
//    data/titan-map.txt that the old one left at the end of a game (titantf/titan#1862);
//  - when somebody changes the map just after a vote, mapchooser's own ask for the winner is dropped;
//  - the game's ask waits for a vote that still runs, a download or an admin's change, and then
//    goes to the next map, never to the game's own pick.
// A changelevel to any other name (sm_map, rcon, RTV, a plugin) is somebody's choice and passes.
//
// Order: admin change, then the newest of map vote and sm_setnextmap, then the first nomination,
// then the rotation. Every pick and every change is logged with the reason, and kept in
// data/titan-map.txt, where boot-map.sh finds the map to start on.

#define DIRECT_SECONDS 10.0  // sm_map changes 3 s after its log line, a won votemap 5 s
#define LEAVE_SECONDS 10.0   // a change that did not happen by then has failed
#define LEFTOVER_SECONDS 5.0 // game time on a new map in which the old map's asks still come
#define VOTE_SECONDS 120.0

enum NextWhy
{
	Why_Rotation,
	Why_Stay,       // a vote's winner could not be downloaded
	Why_Nomination,
	Why_Set,
	Why_Vote
}

char g_sNext[MAP_LEN];     // the next map; sm_nextmap itself is empty while a change is held
NextWhy g_NextWhy;
char g_sNextBy[96];
bool g_bNextKept;          // picked on an earlier map and not played yet
char g_sClaim[MAP_LEN];    // who picked a map, known just before sm_nextmap changes
NextWhy g_ClaimWhy;
char g_sClaimBy[96];
NextWhy g_VotedWhy;        // the same for g_sVoted, the pick that still downloads
char g_sVotedBy[96];
char g_sDirect[MAP_LEN];   // an announced change (sm_map, votemap, RTV) that comes in a few seconds
char g_sDirectBy[96];
float g_fDirectUntil;
float g_fMapVote;          // when the running map vote started (0 = none)
int g_iVoteQuiet;          // seconds without a vote on the screen while the change is held
bool g_bReleased;          // a held change goes on: the game's own asks from before may still come
bool g_bLeaving;           // a map change is under way
bool g_bLeftEnd;           // ... and it came at the end of a game
bool g_bLeftovers;         // this map came after one: its asks may still come
char g_sGone[MAP_LEN];     // where the change went
char g_sAsked[MAP_LEN];    // what the game asked for instead (the next map of that moment)
char g_sRaw[MAP_LEN];      // the game's own pick, seen while a change is held (sm_nextmap is empty)
int g_iNextAsks;           // asks for the next map since then
Handle g_hLeave;
char g_sWon[MAP_LEN];      // the last map vote's winner: mapchooser asks for it 2 s after an RTV vote
float g_fWon;              // ... also when somebody changed the map in between (titantf/titan#4577)

bool SameMap(const char[] a, const char[] b)
{
	if (a[0] == '\0' || b[0] == '\0')
	{
		return false;
	}
	if (StrEqual(a, b, false))
	{
		return true;
	}
	char fa[PLATFORM_MAX_PATH], fb[PLATFORM_MAX_PATH];
	return FindMap(a, fa, sizeof(fa)) != FindMap_NotFound && FindMap(b, fb, sizeof(fb)) != FindMap_NotFound && StrEqual(fa, fb, false);
}

void WhyText(NextWhy why, const char[] by, char[] text, int maxlen)
{
	static const char names[][] = { "rotation", "download failed, staying", "nomination", "set next map", "map vote" };
	FormatEx(text, maxlen, by[0] != '\0' ? "%s, %s" : "%s", names[why], by);
}

// next: only a map somebody chose on this map; "" = the rotation. boot-map.sh and titan-episodes
// start what is here, so a name that is not a map name (ValidName) is left out, and why stays one line.
// leftEnd: a change at the end of a game is under way; RestoreLeave reads the lines it adds.
void WriteState(const char[] map, const char[] next, const char[] why, bool leftEnd = false)
{
	char path[PLATFORM_MAX_PATH], part[PLATFORM_MAX_PATH], here[MAP_LEN], after[MAP_LEN], line[256];
	if (ValidName(map))
	{
		strcopy(here, sizeof(here), map);
	}
	if (ValidName(next))
	{
		strcopy(after, sizeof(after), next);
	}
	if (!StrEqual(here, map) || !StrEqual(after, next))
	{
		LogMessage("data/titan-map.txt: \"%s\" or \"%s\" is not a map name, left out", map, next);
	}
	strcopy(line, sizeof(line), why);
	ReplaceString(line, sizeof(line), "\n", " ");
	ReplaceString(line, sizeof(line), "\r", " ");
	BuildPath(Path_SM, path, sizeof(path), "data/titan-map.txt");
	FormatEx(part, sizeof(part), "%s.new", path);
	File f = OpenFile(part, "w");
	if (f == null)
	{
		LogError("cannot write %s", part);
		return;
	}
	f.WriteLine("map=%s", here);
	f.WriteLine("next=%s", after);
	f.WriteLine("why=%s", line);
	if (leftEnd)
	{
		WriteName(f, "left", g_sGone);
		WriteName(f, "asked", g_sAsked);
		WriteName(f, "raw", g_sRaw);
	}
	delete f;
	if (!RenameFile(path, part))
	{
		LogError("cannot write %s", path);
	}
}

// Only compared with later asks, never started, so a Workshop name may stand here too.
static void WriteName(File f, const char[] key, const char[] name)
{
	char line[MAP_LEN];
	strcopy(line, sizeof(line), name);
	ReplaceString(line, sizeof(line), "\n", "");
	ReplaceString(line, sizeof(line), "\r", "");
	f.WriteLine("%s=%s", key, line);
}

// The plugin starts. When the map change under way loaded it as an update, this puts back what Leave()
// knew, for NextmapMapStart. SaveState() leaves these lines out, so on a running map there are none.
void RestoreLeave()
{
	char path[PLATFORM_MAX_PATH], line[256];
	BuildPath(Path_SM, path, sizeof(path), "data/titan-map.txt");
	File f = OpenFile(path, "r");
	if (f == null)
	{
		return;
	}
	while (f.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (strncmp(line, "left=", 5) == 0)
		{
			strcopy(g_sGone, sizeof(g_sGone), line[5]);
		}
		else if (strncmp(line, "asked=", 6) == 0)
		{
			strcopy(g_sAsked, sizeof(g_sAsked), line[6]);
		}
		else if (strncmp(line, "raw=", 4) == 0)
		{
			strcopy(g_sRaw, sizeof(g_sRaw), line[4]);
		}
	}
	delete f;
	g_bLeaving = g_sGone[0] != '\0';
	g_bLeftEnd = g_bLeaving;
}
