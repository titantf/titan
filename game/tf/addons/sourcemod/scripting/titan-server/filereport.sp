// titan-server: the list of the server's other files for the admin panel
// (`POST /plugins/files`, titantf/titan#1076): gamedata, phrases, configs, extensions,
// data and server settings. Names, sizes and times only, never contents; the plugins
// themselves are in pluginreport.sp. A few files per step, so no frame reads them all.

#define FILES_AFTER_MAP_START 40.0
#define FILES_STEP 0.1
/** Files and folders looked at in one step: players are in the game by then. */
#define FILES_STEP_LOOKS 40
#define FILES_AGAIN 300.0
/** Files in all, sent in parts: the website takes 600 files and 64 KB in one, a frame half of that. */
#define FILES_MAX 2400
#define FILES_PART_MAX 300
#define FILES_PART_BYTES 56000
/** The website takes parts 0 to 9. */
#define FILES_PARTS_MAX 10
/** Files and folders looked at below one of the roots: data/ can hold thousands. */
#define FILES_MAX_SCAN 3000
#define FILES_PATH_LEN 129
#define FILES_MAX_LANGUAGES 60
/** A run of this many digits is a SteamID or a date: a file made while playing. */
#define FILES_LONG_NUMBER 8

enum struct FileRow
{
	char path[FILES_PATH_LEN];
	int size;
	int changed;
	char languages[256]; // "de,fr", phrases only
	int bytes; // About its size in the message.
}

/** A folder that is being read: its files first, then its folders. */
enum struct FilesFolder
{
	char path[PLATFORM_MAX_PATH];
	int depth;
	bool folders; // Its files are done.
	DirectoryListing dir;
}

/** In the order of the list: what is asked for most is never cut. */
static char s_FilesRoots[][] = {"gamedata", "translations", "configs", "extensions", "data", "cfg"};
static char s_FilesTypes[][] = {
	" txt ", " txt ", " cfg ini txt json kv ", " so dll autoload ", " cfg ini txt json kv ", " cfg "
};
/** Folder levels read below each. */
static int s_FilesDepth[] = {2, 1, 3, 1, 2, 1};

static ArrayList s_FilesRows; // FileRow
static ArrayList s_FilesFolders; // FilesFolder: the one being read last, after those it is in
static StringMap s_FilesMain; // phrases file name -> its row
static int s_iFilesRoot;
static int s_iFilesSeen;
static int s_iFilesMore;
/** Files whose name the website cannot take, such as one with a space, and the first of them. */
static int s_iFilesOdd;
static char s_FilesOddPath[PLATFORM_MAX_PATH];
static int s_iFilesSent; // Rows in the parts sent so far.
static int s_iFilesPart; // The part on its way.
static int s_iFilesList; // Counts the lists: an answer to an older one is ignored.

void Files_OnMapStart()
{
	Files_Clear();
	CreateTimer(FILES_AFTER_MAP_START, Timer_FilesStart, _, TIMER_FLAG_NO_MAPCHANGE);
}

static void Files_Clear()
{
	while (s_FilesFolders != null && s_FilesFolders.Length > 0)
	{
		Files_CloseFolder();
	}
	delete s_FilesFolders;
	delete s_FilesRows;
	delete s_FilesMain;
	s_iFilesList++;
}

public Action Timer_FilesStart(Handle timer)
{
	Files_Clear();
	if (GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		return Plugin_Stop;
	}
	s_FilesRows = new ArrayList(sizeof(FileRow));
	s_FilesMain = new StringMap();
	s_FilesFolders = new ArrayList(sizeof(FilesFolder));
	s_iFilesRoot = -1;
	s_iFilesMore = 0;
	s_iFilesOdd = 0;
	s_FilesOddPath[0] = '\0';
	s_iFilesSent = 0;
	s_iFilesPart = 0;
	CreateTimer(FILES_STEP, Timer_FilesStep, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public Action Timer_FilesStep(Handle timer)
{
	if (s_FilesRows == null)
	{
		return Plugin_Stop;
	}
	if (s_FilesFolders.Length > 0)
	{
		Files_Walk();
		return Plugin_Continue;
	}
	if (++s_iFilesRoot < sizeof(s_FilesRoots))
	{
		s_iFilesSeen = 0;
		Files_OpenFolder(s_FilesRoots[s_iFilesRoot], s_FilesDepth[s_iFilesRoot], false);
		return Plugin_Continue;
	}
	Files_SendPart();
	return Plugin_Stop;
}

/** The place on disk of a listed path. */
static void Files_OnDisk(const char[] path, char[] real, int maxlen)
{
	if (StrContains(path, "cfg") == 0)
	{
		strcopy(real, maxlen, path);
		return;
	}
	BuildPath(Path_SM, real, maxlen, "%s", path);
}

/** Reads on where the last step stopped. A folder's files come before its folders: a language needs the main phrases. */
static void Files_Walk()
{
	char name[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	FilesFolder folder;
	FileType type;
	for (int i = 0; i < FILES_STEP_LOOKS && s_FilesFolders.Length > 0; i++)
	{
		s_FilesFolders.GetArray(s_FilesFolders.Length - 1, folder, sizeof(folder));
		bool more = folder.dir.GetNext(name, sizeof(name), type);
		if (more && name[0] == '.')
		{
			continue;
		}
		if (more && ++s_iFilesSeen > FILES_MAX_SCAN)
		{
			s_iFilesMore++;
			more = false;
		}
		if (!more)
		{
			Files_CloseFolder();
			if (!folder.folders && folder.depth > 0)
			{
				Files_OpenFolder(folder.path, folder.depth, true);
			}
			continue;
		}
		FormatEx(path, sizeof(path), "%s/%s", folder.path, name);
		if (!folder.folders && type == FileType_File)
		{
			Files_Add(folder.path, name, path);
		}
		else if (folder.folders && type == FileType_Directory)
		{
			Files_OpenFolder(path, folder.depth - 1, false);
		}
	}
}

/** The next one to read: for its files, or for its `folders`. */
static void Files_OpenFolder(const char[] path, int depth, bool folders)
{
	char real[PLATFORM_MAX_PATH];
	Files_OnDisk(path, real, sizeof(real));
	FilesFolder folder;
	folder.dir = DirExists(real) ? OpenDirectory(real) : null;
	if (folder.dir == null)
	{
		return;
	}
	strcopy(folder.path, sizeof(folder.path), path);
	folder.depth = depth;
	folder.folders = folders;
	s_FilesFolders.PushArray(folder, sizeof(folder));
}

static void Files_CloseFolder()
{
	FilesFolder folder;
	int last = s_FilesFolders.Length - 1;
	s_FilesFolders.GetArray(last, folder, sizeof(folder));
	delete folder.dir;
	s_FilesFolders.Erase(last);
}

static void Files_Add(const char[] folder, const char[] name, const char[] path)
{
	if (!Files_TypeListed(name) || Files_HasLongNumber(name))
	{
		return;
	}
	// translations/de/x.phrases.txt: a language of translations/x.phrases.txt.
	bool translated = StrContains(folder, "translations/") == 0;
	int first;
	if (translated && s_FilesMain.GetValue(name, first) && Files_AddLanguage(first, folder[13]))
	{
		return;
	}
	// No upload can have such a name, so the list is still whole without it.
	if (!Files_ValidPath(path))
	{
		if (s_iFilesOdd++ == 0)
		{
			strcopy(s_FilesOddPath, sizeof(s_FilesOddPath), path);
		}
		return;
	}
	FileRow row;
	if (strlen(path) >= FILES_PATH_LEN || s_FilesRows.Length >= FILES_MAX)
	{
		s_iFilesMore++;
		return;
	}
	char real[PLATFORM_MAX_PATH];
	Files_OnDisk(path, real, sizeof(real));
	strcopy(row.path, sizeof(row.path), path);
	row.size = FileSize(real);
	row.changed = GetFileTime(real, FileTime_LastChange);
	if (row.size < 0)
	{
		return; // Gone since the folder was read.
	}
	if (row.changed < 0)
	{
		row.changed = 0;
	}
	row.bytes = strlen(path) + 64;
	int at = s_FilesRows.PushArray(row, sizeof(row));
	if (!translated && StrEqual(folder, "translations"))
	{
		s_FilesMain.SetValue(name, at);
	}
}

/** Puts a language on the main phrases file; false when it is no language or does not fit. */
static bool Files_AddLanguage(int at, const char[] language)
{
	int len = strlen(language);
	if (len < 2 || len > 8 || !IsCharLower(language[0]))
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = language[i];
		if (!(IsCharLower(c) || IsCharNumeric(c) || c == '_' || c == '-'))
		{
			return false;
		}
	}
	FileRow row;
	s_FilesRows.GetArray(at, row, sizeof(row));
	if (strlen(row.languages) + len + 2 > sizeof(row.languages))
	{
		return false;
	}
	Format(row.languages, sizeof(row.languages), "%s%s%s", row.languages, row.languages[0] == '\0' ? "" : ",", language);
	row.bytes += len + 3;
	s_FilesRows.SetArray(at, row, sizeof(row));
	return true;
}

/** Is the file's ending one this folder lists? */
static bool Files_TypeListed(const char[] name)
{
	int dot = FindCharInString(name, '.', true);
	if (dot < 1 || name[dot + 1] == '\0')
	{
		return false;
	}
	char ending[16];
	FormatEx(ending, sizeof(ending), " %s ", name[dot + 1]);
	return StrContains(s_FilesTypes[s_iFilesRoot], ending, false) != -1;
}

static bool Files_HasLongNumber(const char[] name)
{
	int run = 0;
	for (int i = 0; name[i] != '\0'; i++)
	{
		run = IsCharNumeric(name[i]) ? run + 1 : 0;
		if (run >= FILES_LONG_NUMBER)
		{
			return true;
		}
	}
	return false;
}

/** The website's path pattern: [A-Za-z0-9_.+-] and folders, no part starting with '.'. */
static bool Files_ValidPath(const char[] path)
{
	int len = strlen(path);
	for (int i = 0; i < len; i++)
	{
		int c = path[i];
		if (c == '.' && i > 0 && path[i - 1] == '/')
		{
			return false;
		}
		if (!(c == '/' || IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '.' || c == '+' || c == '-'))
		{
			return false;
		}
	}
	return true;
}

/** Sends the next rows that fit in one message; the answer sends the part after it. */
static void Files_SendPart()
{
	JSONArray files = new JSONArray();
	FileRow row;
	char languages[FILES_MAX_LANGUAGES][10];
	int bytes = 0;
	int first = s_iFilesSent;
	for (int i = first; i < s_FilesRows.Length && i - first < FILES_PART_MAX; i++)
	{
		s_FilesRows.GetArray(i, row, sizeof(row));
		bytes += row.bytes;
		if (bytes > FILES_PART_BYTES)
		{
			break;
		}
		s_iFilesSent++;
		JSONObject entry = new JSONObject();
		entry.SetString("path", row.path);
		entry.SetInt("size", row.size);
		entry.SetInt("changed", row.changed);
		if (row.languages[0] != '\0')
		{
			JSONArray list = new JSONArray();
			int count = ExplodeString(row.languages, ",", languages, sizeof(languages), sizeof(languages[]));
			for (int l = 0; l < count; l++)
			{
				list.PushString(languages[l]);
			}
			entry.Set("languages", list);
			delete list;
		}
		files.Push(entry);
		delete entry;
	}
	JSONObject body = new JSONObject();
	body.Set("files", files);
	// Rows of later parts count as left out until those parts are in.
	body.SetInt("more", s_iFilesMore + s_FilesRows.Length - s_iFilesSent);
	body.SetInt("part", s_iFilesPart);
	TitanAPI_Post("/plugins/files", body, Files_OnReported, s_iFilesList);
	delete files;
	delete body;
}

public void Files_OnReported(int httpStatus, JSON body, const char[] error, any data)
{
	if (data != s_iFilesList)
	{
		return; // The map changed: a new list is on its way.
	}
	if (httpStatus == 200)
	{
		int left = s_FilesRows.Length - s_iFilesSent;
		if (left > 0 && ++s_iFilesPart < FILES_PARTS_MAX)
		{
			Files_SendPart();
			return;
		}
		LogMessage("Files: reported %d files (%d left out)", s_iFilesSent, s_iFilesMore + left);
		if (s_iFilesOdd > 0)
		{
			LogMessage("Files: %d files have a name the list cannot take, the first is %s", s_iFilesOdd, s_FilesOddPath);
		}
	}
	else if (httpStatus == 0 || httpStatus == 429 || httpStatus >= 500)
	{
		// Offline or restarting. A refused list (4xx) would be refused again.
		CreateTimer(FILES_AGAIN, Timer_FilesStart, _, TIMER_FLAG_NO_MAPCHANGE);
		LogMessage("Files: the list did not arrive (%d %s); trying again in 5 minutes", httpStatus, error);
	}
	else
	{
		LogError("titan-server: the file list was not taken (%d %s)", httpStatus, error);
	}
	Files_Clear();
}
