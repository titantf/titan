// titan-server: the map pool staff gave this server in the admin panel
// (`GET /maps/pool`, titantf/titan#690). The maps of the pool become the
// server's map cycle file (`mapcyclefile`), which TF2, SourceMod's nextmap and
// titan-mapfetch read again at the next map. Which missions of a map play is
// titan-mvm's (titan-mvm/mission-pool.sp, titantf/titan#1488).
//
// Without a pool nothing changes. The server's own map cycle is kept next to it
// (`<file>.own`) and comes back when the pool is taken away. An answer that
// does not arrive, or one with a name no server accepts, changes nothing. The
// vote groups for Ultimate Mapchooser are written in mapvotes.sp: for a
// Multi-Mod pool (titantf/titan#1511) the whole file as the answer has it.

#define MAP_POOL_AFTER_MAP_START 20.0
#define MAP_POOL_INTERVAL 300.0
/** First line of a map cycle written here: the marker, the pool and its revision. */
#define MAP_POOL_MARKER "// titan map pool "
#define MAP_POOL_NAME_LEN 64

void MapPool_OnMapStart()
{
	CreateTimer(MAP_POOL_AFTER_MAP_START, Timer_MapPool, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(MAP_POOL_INTERVAL, Timer_MapPool, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_MapPool(Handle timer)
{
	if (g_bApi)
	{
		TitanAPI_Get("/maps/pool", null, MapPool_OnLoaded);
	}
	return Plugin_Continue;
}

public void MapPool_OnLoaded(int httpStatus, JSON body, const char[] error, any data)
{
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null)
	{
		MapPool_KeepLast();
		return;
	}
	// The pool of the server's template when it has one (template.sp).
	Template_Seen(root);
	if (!root.HasKey("pool"))
	{
		return;
	}
	if (root.IsNull("pool"))
	{
		MapPool_Leave();
		return;
	}
	JSONObject pool = view_as<JSONObject>(root.Get("pool"));
	MapPool_Apply(pool);
	delete pool;
}

static void MapPool_Apply(JSONObject pool)
{
	char id[32], marker[96];
	pool.GetString("id", id, sizeof(id));
	FormatEx(marker, sizeof(marker), "%s%s version %d", MAP_POOL_MARKER, id, pool.GetInt("revision"));
	ArrayList maps = MapPool_Names(pool, "maps");
	if (maps == null)
	{
		LogError("titan-server: the map pool has a name this server cannot use; nothing changed");
	}
	else if (maps.Length == 0)
	{
		MapPool_Leave();
	}
	else
	{
		MapPool_WriteCycle(marker, maps);
		MapPool_WriteUmc(pool, marker);
	}
	delete maps;
}

/** The names of a JSON list, or null when one of them is not safe as a file name. */
static ArrayList MapPool_Names(JSONObject pool, const char[] key)
{
	JSONArray list = pool.HasKey(key) ? view_as<JSONArray>(pool.Get(key)) : null;
	if (list == null)
	{
		return null;
	}
	ArrayList names = new ArrayList(ByteCountToCells(MAP_POOL_NAME_LEN));
	char name[PLATFORM_MAX_PATH];
	for (int i = 0; i < list.Length && names != null; i++)
	{
		if (list.GetString(i, name, sizeof(name)) && MapPool_ValidName(name, false))
		{
			names.PushString(name);
		}
		else
		{
			delete names;
		}
	}
	delete list;
	return names;
}

bool MapPool_ValidName(const char[] name, bool spaces)
{
	int len = strlen(name);
	if (len == 0 || len >= MAP_POOL_NAME_LEN || name[0] == '.' || name[0] == '-' || StrContains(name, "..") != -1)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = name[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '.' || (spaces && c == ' ')))
		{
			return false;
		}
	}
	return true;
}

/** The map cycle file, from tf/; false when the cvar names a file outside cfg/. */
static bool MapPool_CyclePath(char[] path, int maxlen)
{
	char file[PLATFORM_MAX_PATH];
	ConVar cvar = FindConVar("mapcyclefile");
	if (cvar != null)
	{
		cvar.GetString(file, sizeof(file));
	}
	if (file[0] == '\0')
	{
		strcopy(file, sizeof(file), "mapcycle.txt");
	}
	if (!MapPool_ValidName(file, false))
	{
		return false;
	}
	FormatEx(path, maxlen, "cfg/%s", file);
	return true;
}

/** First line of a text file, without spaces around it; empty when there is no file. */
void MapPool_FirstLine(const char[] path, char[] line, int maxlen)
{
	line[0] = '\0';
	File file = OpenFile(path, "r");
	if (file != null)
	{
		file.ReadLine(line, maxlen);
		TrimString(line);
		delete file;
	}
}

static void MapPool_WriteCycle(const char[] marker, ArrayList maps)
{
	char path[PLATFORM_MAX_PATH], own[PLATFORM_MAX_PATH], line[128];
	if (!MapPool_CyclePath(path, sizeof(path)))
	{
		return;
	}
	MapPool_FirstLine(path, line, sizeof(line));
	if (StrEqual(line, marker))
	{
		return;
	}
	// The server's own file (also one setup.sh wrote again): keep it first.
	if (FileExists(path) && StrContains(line, MAP_POOL_MARKER) != 0)
	{
		FormatEx(own, sizeof(own), "%s.own", path);
		if (!MapPool_Copy(path, own))
		{
			LogError("titan-server: cannot keep a copy of %s; the map pool is not used", path);
			return;
		}
	}
	if (MapPool_WriteLines(path, marker, maps))
	{
		LogMessage("Map pool: %d maps written to %s (%s)", maps.Length, path, marker);
	}
}

/** No pool (any more): the server's own map cycle. */
static void MapPool_Leave()
{
	char path[PLATFORM_MAX_PATH];
	ArrayList files = MapPool_UmcFiles();
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, path, sizeof(path));
		MapPool_Restore(path);
		MapPool_ForgetLast(path);
	}
	delete files;
	if (MapPool_CyclePath(path, sizeof(path)))
	{
		MapPool_Restore(path);
	}
}

/** Puts the server's own copy (`<file>.own`) back when `path` is one written here. */
void MapPool_Restore(const char[] path)
{
	char own[PLATFORM_MAX_PATH], line[128];
	MapPool_FirstLine(path, line, sizeof(line));
	if (StrContains(line, MAP_POOL_MARKER) != 0)
	{
		return;
	}
	FormatEx(own, sizeof(own), "%s.own", path);
	if (FileExists(own) && MapPool_Copy(own, path))
	{
		LogMessage("Map pool: %s is the server's own map list again", path);
	}
	else
	{
		LogError("titan-server: no own map list to go back to (%s)", own);
	}
}

/** Writes a list next to the file and puts it in its place, so nobody reads half a file. */
static bool MapPool_WriteLines(const char[] path, const char[] first, ArrayList lines)
{
	char next[PLATFORM_MAX_PATH], line[MAP_POOL_NAME_LEN];
	FormatEx(next, sizeof(next), "%s.new", path);
	File file = OpenFile(next, "w");
	bool done = file != null;
	if (done && first[0] != '\0')
	{
		done = file.WriteLine("%s", first);
	}
	for (int i = 0; i < lines.Length && done; i++)
	{
		lines.GetString(i, line, sizeof(line));
		done = file.WriteLine("%s", line);
	}
	delete file;
	done = done && RenameFile(path, next);
	if (!done)
	{
		LogError("titan-server: cannot write %s", path);
	}
	return done;
}

/** Copies a file byte for byte (indents and line ends kept), through <to>.new and a rename. */
bool MapPool_Copy(const char[] from, const char[] to)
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
