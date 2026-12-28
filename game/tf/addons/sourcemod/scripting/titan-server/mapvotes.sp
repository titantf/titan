// titan-server: the vote groups of the map pool for Ultimate Mapchooser
// (Multi-Mod, titantf/titan#690). Part of the map pool (mappool.sp).
/* UMC reads its own map list (KeyValues: "umc_mapcycle" { "<group>" { options,
 * "<map>" { "display" ... } } }) from the file its *_cyclefile cvars name, below
 * tf/. With a pool, that file holds the pool's entries in their order, each map in
 * the group the entry names. A group that is in the server's own file keeps its
 * options (maps_invote, default_min_players) and each map its own keys (display);
 * a new group is voted on (maps_invote 1). Entries without a group are left out of
 * the vote lists (they still are in the map cycle).
 *
 * A Multi-Mod pool (titantf/titan#1511) comes with "umc": the finished file, line
 * by line, from the writer the website shares. It is written as it is, with the
 * categories, options and notes of the pool and nothing of the server's own file.
 * The last one stays next to it as <file>.last: when setup.sh has put the server's
 * own list back and titan.tf does not answer, that one is used again. */

/** Longest line of a finished file, with a note of 1000 characters in it. */
#define MAP_POOL_LINE_LEN 4096

static char s_UmcCvars[][] = {
	"sm_umc_am_cyclefile", "sm_umc_endvote_cyclefile", "sm_umc_nominate_cyclefile",
	"sm_umc_rtv_cyclefile", "sm_umc_vc_cyclefile"
};

/** The distinct UMC map list files (from tf/); empty without UMC. */
ArrayList MapPool_UmcFiles()
{
	ArrayList files = new ArrayList(ByteCountToCells(PLATFORM_MAX_PATH));
	char file[PLATFORM_MAX_PATH];
	for (int i = 0; i < sizeof(s_UmcCvars); i++)
	{
		ConVar cvar = FindConVar(s_UmcCvars[i]);
		if (cvar == null)
		{
			continue;
		}
		cvar.GetString(file, sizeof(file));
		TrimString(file);
		if (file[0] == '\0' || files.FindString(file) != -1)
		{
			continue;
		}
		if (MapPool_UmcValidFile(file))
		{
			files.PushString(file);
		}
		else
		{
			LogError("titan-server: %s names a file the map pool does not write (%s)", s_UmcCvars[i], file);
		}
	}
	return files;
}

/** A plain relative path: letters, digits, _ - . /, no "..", not hidden, ends in .txt. */
static bool MapPool_UmcValidFile(const char[] file)
{
	int len = strlen(file);
	if (len < 5 || len >= PLATFORM_MAX_PATH - 9 || file[0] == '.' || file[0] == '/' || file[0] == '-'
		|| StrContains(file, "..") != -1 || StrContains(file, "/.") != -1 || !StrEqual(file[len - 4], ".txt", false))
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = file[i];
		if (!(IsCharAlpha(c) || IsCharNumeric(c) || c == '_' || c == '-' || c == '.' || c == '/'))
		{
			return false;
		}
	}
	return true;
}

/** A UMC group name the website allows and KeyValues keeps as it is. */
static bool MapPool_ValidGroup(const char[] group)
{
	int len = strlen(group);
	if (len == 0 || len > MAP_POOL_NAME_LEN || group[0] == ' ' || group[len - 1] == ' ')
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = group[i];
		// '/' too: KeyValues reads it as a path (group/map) and would nest the group.
		if (c < 0x20 || c == '"' || c == '{' || c == '}' || c == '\\' || c == '/')
		{
			return false;
		}
	}
	return true;
}

void MapPool_WriteUmc(JSONObject pool, const char[] marker)
{
	ArrayList files = MapPool_UmcFiles();
	if (files.Length == 0)
	{
		delete files;
		return;
	}
	if (pool.HasKey("umc") && !pool.IsNull("umc"))
	{
		JSONObject umc = view_as<JSONObject>(pool.Get("umc"));
		MapPool_WriteUmcLists(files, umc, marker);
		delete umc;
		delete files;
		return;
	}
	JSONArray entries = pool.HasKey("entries") ? view_as<JSONArray>(pool.Get("entries")) : null;
	if (entries == null)
	{
		LogError("titan-server: the map pool has no entries; the vote lists are not changed");
		delete files;
		return;
	}
	char path[PLATFORM_MAX_PATH], line[128];
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, path, sizeof(path));
		MapPool_ForgetLast(path);
		MapPool_FirstLine(path, line, sizeof(line));
		if (!StrEqual(line, marker) && MapPool_KeepOwn(path, line))
		{
			MapPool_WriteUmcFile(path, marker, entries);
		}
	}
	delete entries;
	delete files;
}

/** Copies the server's own list to <file>.own; `line` is the first one of `path`. */
static bool MapPool_KeepOwn(const char[] path, const char[] line)
{
	if (!FileExists(path) || StrContains(line, MAP_POOL_MARKER) == 0)
	{
		return true;
	}
	char own[PLATFORM_MAX_PATH];
	FormatEx(own, sizeof(own), "%s.own", path);
	if (MapPool_Copy(path, own))
	{
		return true;
	}
	LogError("titan-server: cannot keep a copy of %s; the vote lists are not changed", path);
	return false;
}

/** Writes the finished file of a Multi-Mod pool to every UMC map list. */
static void MapPool_WriteUmcLists(ArrayList files, JSONObject umc, const char[] marker)
{
	JSONArray lines = umc.HasKey("lines") ? view_as<JSONArray>(umc.Get("lines")) : null;
	if (lines == null)
	{
		LogError("titan-server: the map pool has no vote categories; the vote lists are not changed");
		return;
	}
	// The lines can change without a new version: a map that was put on hold.
	char hash[32], first[128], path[PLATFORM_MAX_PATH], line[128], last[PLATFORM_MAX_PATH];
	umc.GetString("hash", hash, sizeof(hash));
	FormatEx(first, sizeof(first), "%s list %s", marker, hash);
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, path, sizeof(path));
		MapPool_FirstLine(path, line, sizeof(line));
		if (StrEqual(line, first) || !MapPool_KeepOwn(path, line))
		{
			continue;
		}
		int maps = MapPool_WriteUmcLines(path, first, lines);
		if (maps == 0)
		{
			LogError("titan-server: the vote categories of the map pool cannot be used; %s is not changed", path);
			continue;
		}
		LogMessage("Map pool: %d maps in vote categories written to %s (%s)", maps, path, first);
		FormatEx(last, sizeof(last), "%s.last", path);
		if (!MapPool_Copy(path, last))
		{
			LogError("titan-server: cannot keep a copy of the vote categories in %s", last);
		}
	}
	delete lines;
}

/**
 * Writes the lines through <file>.new. Only a whole file with a map in it takes the
 * place of the one before. Returns how many maps can be voted on; 0: not written.
 */
static int MapPool_WriteUmcLines(const char[] path, const char[] first, JSONArray lines)
{
	char next[PLATFORM_MAX_PATH];
	static char line[MAP_POOL_LINE_LEN];
	FormatEx(next, sizeof(next), "%s.new", path);
	File file = OpenFile(next, "w");
	bool done = file != null && file.WriteLine("%s", first);
	for (int i = 0; i < lines.Length && done; i++)
	{
		// WriteString: WriteLine cuts a line at 2048 bytes.
		done = lines.GetString(i, line, sizeof(line)) && strlen(line) < sizeof(line) - 1
			&& file.WriteString(line, false) && file.WriteString("\n", false);
	}
	delete file;
	int maps = done ? MapPool_UmcMaps(next) : 0;
	return maps > 0 && RenameFile(path, next) ? maps : 0;
}

/** The maps of a UMC map list, as UMC finds them; 0 when it cannot be read. */
static int MapPool_UmcMaps(const char[] path)
{
	KeyValues kv = new KeyValues("umc_mapcycle");
	int maps = 0;
	if (kv.ImportFromFile(path) && kv.GotoFirstSubKey())
	{
		do
		{
			if (kv.GotoFirstSubKey())
			{
				do
				{
					maps++;
				}
				while (kv.GotoNextKey());
				kv.GoBack();
			}
		}
		while (kv.GotoNextKey());
	}
	delete kv;
	return maps;
}

/** titan.tf does not answer: a list that is the server's own again becomes the last one. */
void MapPool_KeepLast()
{
	ArrayList files = MapPool_UmcFiles();
	char path[PLATFORM_MAX_PATH], last[PLATFORM_MAX_PATH], line[128];
	for (int i = 0; i < files.Length; i++)
	{
		files.GetString(i, path, sizeof(path));
		FormatEx(last, sizeof(last), "%s.last", path);
		MapPool_FirstLine(path, line, sizeof(line));
		if (FileExists(last) && StrContains(line, MAP_POOL_MARKER) != 0 && MapPool_KeepOwn(path, line)
			&& MapPool_Copy(last, path))
		{
			LogMessage("Map pool: no answer from titan.tf, %s has the last vote categories again", path);
		}
	}
	delete files;
}

/** The server no longer plays a Multi-Mod pool. */
void MapPool_ForgetLast(const char[] path)
{
	char last[PLATFORM_MAX_PATH];
	FormatEx(last, sizeof(last), "%s.last", path);
	if (FileExists(last))
	{
		DeleteFile(last);
	}
}

static void MapPool_WriteUmcFile(const char[] path, const char[] marker, JSONArray entries)
{
	char own[PLATFORM_MAX_PATH];
	FormatEx(own, sizeof(own), "%s.own", path);
	KeyValues mine = new KeyValues("umc_mapcycle");
	if (FileExists(own) && !mine.ImportFromFile(own))
	{
		LogError("titan-server: cannot read %s; the vote list %s is not changed", own, path);
		delete mine;
		return;
	}
	KeyValues out = new KeyValues("umc_mapcycle");
	char group[MAP_POOL_NAME_LEN + 1], map[PLATFORM_MAX_PATH];
	int written = 0, ungrouped = 0;
	bool bad = false;
	for (int i = 0; i < entries.Length && !bad; i++)
	{
		JSONObject entry = view_as<JSONObject>(entries.Get(i));
		bool hasGroup = entry.HasKey("group") && !entry.IsNull("group");
		group[0] = '\0';
		if (hasGroup)
		{
			entry.GetString("group", group, sizeof(group));
		}
		bool mapOk = entry.GetString("map", map, sizeof(map)) && MapPool_ValidName(map, false);
		delete entry;
		if (!mapOk || (hasGroup && !MapPool_ValidGroup(group)))
		{
			bad = true;
			break;
		}
		if (!hasGroup)
		{
			ungrouped++;
			continue;
		}
		MapPool_UmcAdd(out, mine, group, map);
		written++;
	}
	if (bad)
	{
		LogError("titan-server: the map pool has a group or map this server cannot use; %s is not changed", path);
	}
	else if (written == 0)
	{
		// Not the groups of the pool before this one: the server's own list (#3922).
		LogError("titan-server: no entry of the map pool names a vote group; %s is the server's own", path);
		MapPool_Restore(path);
	}
	else
	{
		out.Rewind();
		if (MapPool_WriteKv(path, marker, out))
		{
			LogMessage("Map pool: %d maps in vote groups written to %s (%s)", written, path, marker);
			if (ungrouped > 0)
			{
				LogMessage("Map pool: %d entries have no vote group", ungrouped);
			}
		}
	}
	delete out;
	delete mine;
}

/**
 * Writes `kv` (at its root) below the marker line, through `<path>.new`. Written
 * here and not with ExportToFile, which leaves out a map with nothing in it
 * ("<map>" {}): in UMC that is a map without options, and most maps are one.
 */
static bool MapPool_WriteKv(const char[] path, const char[] marker, KeyValues kv)
{
	char next[PLATFORM_MAX_PATH], name[MAP_POOL_NAME_LEN + 1];
	FormatEx(next, sizeof(next), "%s.new", path);
	File file = OpenFile(next, "w");
	bool done = file != null;
	if (done)
	{
		kv.GetSectionName(name, sizeof(name));
		done = file.WriteLine("%s", marker) && file.WriteLine("\"%s\"", name) && file.WriteLine("{")
			&& MapPool_WriteKvSection(kv, file, 1) && file.WriteLine("}");
	}
	delete file;
	done = done && RenameFile(path, next);
	if (!done)
	{
		LogError("titan-server: cannot write %s", path);
	}
	return done;
}

static bool MapPool_WriteKvSection(KeyValues kv, File file, int depth)
{
	if (!kv.GotoFirstSubKey(false))
	{
		return true;
	}
	char indent[8], key[PLATFORM_MAX_PATH], value[256];
	for (int i = 0; i < depth && i < sizeof(indent) - 1; i++)
	{
		indent[i] = '\t';
		indent[i + 1] = '\0';
	}
	bool done = true;
	do
	{
		kv.GetSectionName(key, sizeof(key));
		if (kv.GetDataType(NULL_STRING) != KvData_None)
		{
			kv.GetString(NULL_STRING, value, sizeof(value));
			done = file.WriteLine("%s\"%s\"\t\"%s\"", indent, key, value);
		}
		else if (kv.GotoFirstSubKey(false))
		{
			kv.GoBack();
			done = file.WriteLine("%s\"%s\"", indent, key) && file.WriteLine("%s{", indent)
				&& MapPool_WriteKvSection(kv, file, depth + 1) && file.WriteLine("%s}", indent);
		}
		else
		{
			done = file.WriteLine("%s\"%s\" {}", indent, key);
		}
	}
	while (done && kv.GotoNextKey(false));
	kv.GoBack();
	return done;
}

/** Adds `map` to `group` of `out`, with the options of the server's own group and map. */
static void MapPool_UmcAdd(KeyValues out, KeyValues mine, const char[] group, const char[] map)
{
	out.Rewind();
	mine.Rewind();
	bool known = mine.JumpToKey(group);
	if (!out.JumpToKey(group))
	{
		out.JumpToKey(group, true);
		if (known)
		{
			// The group's own options; its maps come from the pool.
			char key[64], value[256];
			if (mine.GotoFirstSubKey(false))
			{
				do
				{
					if (mine.GetDataType(NULL_STRING) != KvData_None)
					{
						mine.GetSectionName(key, sizeof(key));
						mine.GetString(NULL_STRING, value, sizeof(value));
						out.SetString(key, value);
					}
				}
				while (mine.GotoNextKey(false));
				mine.GoBack();
			}
		}
		else
		{
			out.SetString("maps_invote", "1");
		}
	}
	if (out.JumpToKey(map))
	{
		return;
	}
	out.JumpToKey(map, true);
	if (known && mine.JumpToKey(map))
	{
		out.Import(mine);
	}
}
