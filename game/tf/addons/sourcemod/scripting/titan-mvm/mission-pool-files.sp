// titan-mvm: the files of missions that do not ship with the servers (#1488).
// titan.tf keeps them; a server fetches the ones on its list
// (`GET /mvm/missions/file`, in parts, one after another) into POOL_FOLDER as
// <name>.<first 12 of the sha256>.pop. Every answer of the list looks for
// missing ones again, so a download that failed is tried again 5 minutes later.
//
// The missions folder is written only at a map start (PoolFiles_Install), never
// while a map runs: TF2 reads the popfile again when a wave is lost.

/** Below addons/sourcemod/. */
#define POOL_FOLDER "data/titan_missions"
/** Characters of a part (MISSION_FILE_PART_CHARS of the game API), and some room. */
#define POOL_PART_LEN 24064
/** What a fetched file has after its name: ".<12 characters>.pop". */
#define POOL_SUFFIX_LEN 17

static ArrayList g_hPoolWanted;     // PoolMission: the missions of the newest list that titan.tf keeps
static bool g_bPoolFilesNew;        // a file came in since the last map start
static int g_iPoolDownload;         // counts map starts, so a part asked for on the last map is not used

static bool g_bPoolFetching;
static PoolMission g_PoolFetch;     // the mission being fetched
static int g_iPoolPart;
static int g_iPoolNext;             // next one of g_hPoolWanted to look at

/** The next map start puts the fetched files in the missions folder. */
void PoolFiles_Changed()
{
	g_bPoolFilesNew = true;
}

bool PoolFiles_HasNew()
{
	return g_bPoolFilesNew;
}

/** A download of the last map stops; its file is fetched again from the start. */
void PoolFiles_OnMapStart()
{
	g_iPoolDownload++;
	g_bPoolFetching = false;
}

/** Another list is read: the wanted files are named again with PoolFiles_Want. */
void PoolFiles_Forget()
{
	delete g_hPoolWanted;
	g_hPoolWanted = new ArrayList(sizeof(PoolMission));
}

void PoolFiles_Want(PoolMission mission)
{
	if (mission.sha[0] != '\0')
	{
		g_hPoolWanted.PushArray(mission);
	}
}

static void PoolFiles_Path(PoolMission mission, char[] path, int maxlen)
{
	char folder[PLATFORM_MAX_PATH], version[13];
	BuildPath(Path_SM, folder, sizeof(folder), POOL_FOLDER);
	strcopy(version, sizeof(version), mission.sha);
	FormatEx(path, maxlen, "%s/%s.%s.pop", folder, mission.name, version);
}

// ---- download -----------------------------------------------------------------------

/** Fetches the wanted files that are not here, unless that is going on already. */
void PoolFiles_Fetch()
{
	if (!g_bPoolFetching)
	{
		g_iPoolNext = 0;
		PoolFiles_Next();
	}
}

static void PoolFiles_Next()
{
	char path[PLATFORM_MAX_PATH];
	g_bPoolFetching = false;
	while (!g_bPoolFetching && g_iPoolNext < g_hPoolWanted.Length)
	{
		g_hPoolWanted.GetArray(g_iPoolNext, g_PoolFetch);
		g_iPoolNext++;
		PoolFiles_Path(g_PoolFetch, path, sizeof(path));
		g_bPoolFetching = !FileExists(path);
	}
	if (g_bPoolFetching)
	{
		g_iPoolPart = 1;
		PoolFiles_Ask();
	}
}

static void PoolFiles_Ask()
{
	char part[8];
	IntToString(g_iPoolPart, part, sizeof(part));
	StringMap query = new StringMap();
	query.SetString("name", g_PoolFetch.name);
	query.SetString("part", part);
	TitanAPI_Get("/mvm/missions/file", query, PoolFiles_OnPart, g_iPoolDownload);
	delete query;
}

public void PoolFiles_OnPart(int httpStatus, JSON body, const char[] error, any data)
{
	if (data != g_iPoolDownload || !g_bPoolFetching)
	{
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null)
	{
		LogMessage("Mission pool: could not fetch %s, part %d (HTTP %d %s)", g_PoolFetch.name, g_iPoolPart, httpStatus, error);
		if (httpStatus == 404)
		{
			PoolFiles_Next();
			return;
		}
		// Offline or too many requests: the next answer of the list starts again.
		g_bPoolFetching = false;
		return;
	}
	char sha[POOL_SHA_LEN], path[PLATFORM_MAX_PATH], half[PLATFORM_MAX_PATH];
	root.GetString("sha256", sha, sizeof(sha));
	PoolFiles_Path(g_PoolFetch, path, sizeof(path));
	FormatEx(half, sizeof(half), "%s.part", path);
	if (!StrEqual(sha, g_PoolFetch.sha) || root.GetInt("part") != g_iPoolPart)
	{
		// Staff saved another version meanwhile: the next list names it.
		LogMessage("Mission pool: %s changed while it was fetched; again with the next list", g_PoolFetch.name);
		PoolFiles_Next();
		return;
	}
	if (!PoolFiles_AddPart(root, half))
	{
		LogError("titan-mvm: cannot write %s", half);
		g_bPoolFetching = false;
		return;
	}
	if (g_iPoolPart < root.GetInt("parts"))
	{
		g_iPoolPart++;
		PoolFiles_Ask();
		return;
	}
	int bytes = root.GetInt("bytes");
	if (FileSize(half) != bytes)
	{
		LogError("titan-mvm: %s has %d bytes, expected %d; fetched again later", half, FileSize(half), bytes);
		DeleteFile(half);
	}
	else if (RenameFile(path, half))
	{
		g_bPoolFilesNew = true;
		LogMessage("Mission pool: fetched %s (%d bytes), in play from the next map on", g_PoolFetch.name, bytes);
	}
	else
	{
		LogError("titan-mvm: cannot write %s", path);
	}
	PoolFiles_Next();
}

/** Writes the text of a part: the first one starts the file, the others go behind it. */
static bool PoolFiles_AddPart(JSONObject root, const char[] half)
{
	static char text[POOL_PART_LEN];
	char folder[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, folder, sizeof(folder), POOL_FOLDER);
	if (!DirExists(folder) && !CreateDirectory(folder, FPERM_U_READ | FPERM_U_WRITE | FPERM_U_EXEC | FPERM_G_READ | FPERM_G_EXEC | FPERM_O_READ | FPERM_O_EXEC))
	{
		return false;
	}
	text[0] = '\0';
	root.GetString("text", text, sizeof(text));
	File file = OpenFile(half, g_iPoolPart == 1 ? "wb" : "ab");
	bool done = file != null && file.WriteString(text, false);
	delete file;
	return done;
}

// ---- missions folder ---------------------------------------------------------------

/** At a map start: the fetched files of the list in use go into the missions folder. */
void PoolFiles_Install(ArrayList missions)
{
	g_bPoolFilesNew = false;
	PoolFiles_Clean();
	char path[PLATFORM_MAX_PATH], target[PLATFORM_MAX_PATH];
	PoolMission mission;
	for (int i = 0; i < missions.Length; i++)
	{
		missions.GetArray(i, mission);
		if (mission.sha[0] == '\0')
		{
			continue;
		}
		PoolFiles_Path(mission, path, sizeof(path));
		FormatEx(target, sizeof(target), "%s%s.pop", POPULATION_PATH, mission.name);
		if (FileExists(path) && !PoolFiles_Copy(path, target))
		{
			LogError("titan-mvm: cannot copy %s to %s", path, target);
		}
	}
}

/** Deletes half downloads and the fetched files that the list in use has no place for. */
static void PoolFiles_Clean()
{
	char folder[PLATFORM_MAX_PATH], file[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, folder, sizeof(folder), POOL_FOLDER);
	DirectoryListing dir = DirExists(folder) ? OpenDirectory(folder) : null;
	if (dir == null)
	{
		return;
	}
	ArrayList files = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	FileType type;
	while (dir.GetNext(file, sizeof(file), type))
	{
		if (type == FileType_File)
		{
			files.PushString(file);
		}
	}
	delete dir;
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, file, sizeof(file));
		PoolFiles_CleanFile(folder, file);
	}
	delete files;
}

static void PoolFiles_CleanFile(const char[] folder, char[] file)
{
	char path[PLATFORM_MAX_PATH], other[PLATFORM_MAX_PATH], version[13];
	FormatEx(path, sizeof(path), "%s/%s", folder, file);
	int nameLen = strlen(file) - POOL_SUFFIX_LEN;
	if (nameLen < 1 || file[nameLen] != '.' || !StrEqual(file[nameLen + POOL_SUFFIX_LEN - 4], ".pop"))
	{
		DeleteFile(path);
		return;
	}
	strcopy(version, sizeof(version), file[nameLen + 1]);
	file[nameLen] = '\0';
	PoolMission mission;
	if (!Pool_Find(file, mission))
	{
		// Off, or no longer kept: the copy in the missions folder goes too, if it is ours.
		FormatEx(other, sizeof(other), "%s%s.pop", POPULATION_PATH, file);
		if (FileExists(other) && FileSize(other) == FileSize(path))
		{
			DeleteFile(other);
		}
		DeleteFile(path);
		return;
	}
	PoolFiles_Path(mission, other, sizeof(other));
	// An older version stays until the new one is here. Without a sha256 the file ships with the servers now.
	if (strncmp(mission.sha, version, sizeof(version) - 1) != 0 && (mission.sha[0] == '\0' || FileExists(other)))
	{
		DeleteFile(path);
	}
}

/** Copies a file byte for byte through <to>.new and a rename. */
static bool PoolFiles_Copy(const char[] from, const char[] to)
{
	File source = OpenFile(from, "rb");
	if (source == null)
	{
		return false;
	}
	char next[PLATFORM_MAX_PATH];
	FormatEx(next, sizeof(next), "%s.new", to);
	File target = OpenFile(next, "wb");
	bool done = target != null;
	int block[512], read;
	while (done && (read = source.Read(block, sizeof(block), 1)) > 0)
	{
		done = target.Write(block, read, 1);
	}
	delete source;
	delete target;
	return done && RenameFile(to, next);
}
