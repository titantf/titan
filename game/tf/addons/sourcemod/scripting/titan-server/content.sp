// titan-server: content downloads and precache (legacy titan/precache.sp and
// titan/download.sp). At every map start:
//   1. the baked list configs/titan/precache.default.txt (generated from the
//      legacy PrecacheServer(): "<sound|model|download>\t<path>" per line);
//   2. configs/downloads_simple.ini (files or folders added to the downloads
//      table, "//" comments; legacy ReadDownloadsSimple);
//   3. the website list `GET /server/content` (legacy `file` table; paged,
//      cached 24 h by titan-api), re-fetched when bootstrap `content.rev`
//      changes and kept in memory so later maps apply it without the API.

#define CONTENT_CACHE_SECONDS 86400
#define CONTENT_MAX_PAGES 100

enum struct ContentFile
{
	char path[PLATFORM_MAX_PATH];
	char type[16];
	bool download;
	bool precache;
}

ArrayList g_ContentFiles;       // ContentFile from the API (last complete fetch)
ArrayList g_ContentIncoming;    // pages being fetched
char g_sContentRev[64];
char g_sContentFetchingRev[64];
bool g_bContentFetching;

void Content_Init()
{
	g_ContentFiles = new ArrayList(sizeof(ContentFile));
}

void Content_OnMapStart()
{
	Content_LoadDefaultList();
	Content_LoadDownloadsSimple();
	Content_ApplyList(g_ContentFiles);
	if (g_ContentFiles.Length == 0)
	{
		Content_Fetch("");
	}
}

/** Bootstrap (re)loaded: fetch the list again when its rev changed. */
void Content_OnBootstrap()
{
	if (!g_bApi)
	{
		return;
	}
	char rev[64];
	if (!TitanAPI_GetServerString("content.rev", rev, sizeof(rev)) || rev[0] == '\0')
	{
		return;
	}
	if (!StrEqual(rev, g_sContentRev))
	{
		Content_Fetch(rev);
	}
}

static void Content_Precache(const char[] type, const char[] path)
{
	if (StrEqual(type, "sound"))
	{
		char sound[PLATFORM_MAX_PATH];
		strcopy(sound, sizeof(sound), path);
		ReplaceString(sound, sizeof(sound), "sound/", "", false);
		PrecacheSound(sound, true);
	}
	else
	{
		PrecacheModel(path, true);
	}
}

static void Content_LoadDefaultList()
{
	char file[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, file, sizeof(file), "configs/titan/precache.default.txt");
	File handle = OpenFile(file, "r");
	if (handle == null)
	{
		LogError("Missing %s (baked precache list).", file);
		return;
	}
	char line[PLATFORM_MAX_PATH + 16], parts[2][PLATFORM_MAX_PATH];
	while (handle.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] == '\0' || (line[0] == '/' && line[1] == '/'))
		{
			continue;
		}
		if (ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[])) != 2)
		{
			continue;
		}
		if (StrEqual(parts[0], "download"))
		{
			if (FileExists(parts[1], true))
			{
				AddFileToDownloadsTable(parts[1]);
			}
		}
		else
		{
			Content_Precache(parts[0], parts[1]);
		}
	}
	delete handle;
}

/* ------------------------------ downloads_simple ----------------------------- */

static void Content_AddSimpleItem(const char[] path)
{
	if (path[0] == '\0' || (path[0] == '/' && path[1] == '/'))
	{
		return;
	}
	if (FileExists(path))
	{
		AddFileToDownloadsTable(path);
	}
}

static void Content_AddFolder(const char[] path, int depth)
{
	if (!DirExists(path))
	{
		Content_AddSimpleItem(path);
		return;
	}
	if (depth > 16)
	{
		return;
	}
	DirectoryListing dir = OpenDirectory(path);
	if (dir == null)
	{
		return;
	}
	char entry[PLATFORM_MAX_PATH], full[PLATFORM_MAX_PATH];
	FileType type;
	while (dir.GetNext(entry, sizeof(entry), type))
	{
		TrimString(entry);
		if (entry[0] == '\0' || StrEqual(entry, ".") || StrEqual(entry, ".."))
		{
			continue;
		}
		FormatEx(full, sizeof(full), "%s/%s", path, entry);
		if (type == FileType_File)
		{
			Content_AddSimpleItem(full);
		}
		else if (type == FileType_Directory)
		{
			Content_AddFolder(full, depth + 1);
		}
	}
	delete dir;
}

static void Content_LoadDownloadsSimple()
{
	char file[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, file, sizeof(file), "configs/downloads_simple.ini");
	File handle = OpenFile(file, "r");
	if (handle == null)
	{
		return;
	}
	char line[PLATFORM_MAX_PATH];
	while (handle.ReadLine(line, sizeof(line)))
	{
		TrimString(line);
		if (line[0] != '\0' && !(line[0] == '/' && line[1] == '/'))
		{
			Content_AddFolder(line, 0);
		}
	}
	delete handle;
}

/* ------------------------------- website list -------------------------------- */

static void Content_ApplyList(ArrayList list)
{
	ContentFile entry;
	for (int i = 0; i < list.Length; i++)
	{
		list.GetArray(i, entry);
		Content_ApplyEntry(entry);
	}
}

static void Content_ApplyEntry(ContentFile entry)
{
	if (entry.download)
	{
		AddFileToDownloadsTable(entry.path);
	}
	if (entry.precache)
	{
		Content_Precache(entry.type, entry.path);
	}
}

static void Content_Fetch(const char[] rev)
{
	if (!g_bApi || g_bContentFetching)
	{
		return;
	}
	g_bContentFetching = true;
	strcopy(g_sContentFetchingRev, sizeof(g_sContentFetchingRev), rev);
	delete g_ContentIncoming;
	g_ContentIncoming = new ArrayList(sizeof(ContentFile));
	Content_FetchPage(1);
}

static void Content_FetchPage(int page)
{
	char text[8];
	IntToString(page, text, sizeof(text));
	StringMap query = new StringMap();
	query.SetString("page", text);
	TitanAPI_Get("/server/content", query, Content_OnPage, page, CONTENT_CACHE_SECONDS);
	delete query;
}

public void Content_OnPage(int httpStatus, JSON body, const char[] error, any page)
{
	if (g_ContentIncoming == null)
	{
		g_bContentFetching = false;
		return;
	}
	if (httpStatus != 200 || body == null)
	{
		// Keep the previous complete list; the next bootstrap retries.
		delete g_ContentIncoming;
		g_bContentFetching = false;
		return;
	}
	JSONObject obj = view_as<JSONObject>(body);
	int pages = obj.GetInt("pages");
	if (page == 1 && g_sContentFetchingRev[0] == '\0')
	{
		obj.GetString("rev", g_sContentFetchingRev, sizeof(g_sContentFetchingRev));
	}
	JSONArray items = view_as<JSONArray>(obj.Get("items"));
	if (items != null)
	{
		ContentFile entry;
		for (int i = 0; i < items.Length; i++)
		{
			JSONObject row = view_as<JSONObject>(items.Get(i));
			if (row == null)
			{
				continue;
			}
			ContentFile fresh;
			entry = fresh;
			row.GetString("path", entry.path, sizeof(ContentFile::path));
			row.GetString("type", entry.type, sizeof(ContentFile::type));
			entry.download = row.GetBool("download");
			entry.precache = row.GetBool("precache");
			delete row;
			if (entry.path[0] == '\0' || StrContains(entry.path, "..") != -1)
			{
				continue;
			}
			g_ContentIncoming.PushArray(entry);
			// Downloads/precache of this map get the new files right away (legacy: async SQL).
			Content_ApplyEntry(entry);
		}
		delete items;
	}
	if (page < pages && page < CONTENT_MAX_PAGES)
	{
		Content_FetchPage(page + 1);
		return;
	}
	delete g_ContentFiles;
	g_ContentFiles = g_ContentIncoming;
	g_ContentIncoming = null;
	strcopy(g_sContentRev, sizeof(g_sContentRev), g_sContentFetchingRev);
	g_bContentFetching = false;
}
