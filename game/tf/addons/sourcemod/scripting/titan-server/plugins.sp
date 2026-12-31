// titan-server: the SourceMod plugins staff switch on and off in the admin panel
// (titantf/titan#690).
//
// At every map start the server tells the website what SourceMod loaded
// (`POST /plugins/report`, needs a titan-api with TitanAPI_Post) and reads which
// files staff want off (`GET /plugins/wanted`, again every 5 minutes). The change
// happens at the map change, never during a round: a file that is to be off is
// moved to plugins/disabled/ (where SourceMod does not load it, also after a
// restart); a file this server moved itself comes back when it is no longer off.
// SourceMod itself unloads a plugin whose file is gone and loads a new file at the
// map change; the next map start checks it did and does it otherwise. Files moved
// by hand or by map configs (disabled/...) and the core plugins are never touched, and
// a plugin another one needs stays on with it (plugin-rules.sp). The off list also has
// the plugin of each feature flag that is off (titantf/titan#329). No answer from the
// website, or one without a list: no change. The report is built in pluginreport.sp; one
// the website could not take is sent again with the next 5 minute read.
// With a server template the off list is the template's plugin pack (template.sp).

#define PLUGINS_AFTER_MAP_START 15.0
#define PLUGINS_INTERVAL 300.0
/** The files moved here: "<file>\t<name>\t<version>" per line, below addons/sourcemod/. */
#define PLUGINS_MOVED "data/titan_plugins_moved.txt"
#define PLUGINS_MAX_REPORT 250

static ArrayList s_PluginsOff;    // files staff want off (from the last answer)
static ArrayList s_PluginsMoved;  // lines of PLUGINS_MOVED
static ArrayList s_PluginsBack;   // files put back at the last map end
static int s_PluginsRevision = -1;
static bool s_bPluginsWanted;     // an answer arrived during this map
static bool s_bPluginsReportDue;  // the report did not arrive: send it again

void Plugins_Init()
{
	s_PluginsOff = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	s_PluginsMoved = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN + 128));
	s_PluginsBack = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	char path[PLATFORM_MAX_PATH], line[PLUGINS_FILE_LEN + 128];
	BuildPath(Path_SM, path, sizeof(path), PLUGINS_MOVED);
	File file = OpenFile(path, "r");
	if (file != null)
	{
		while (file.ReadLine(line, sizeof(line)))
		{
			TrimString(line);
			if (line[0] != '\0')
			{
				s_PluginsMoved.PushString(line);
			}
		}
		delete file;
	}
}

void Plugins_OnMapStart()
{
	s_bPluginsWanted = false;
	s_bPluginsReportDue = false;
	CreateTimer(PLUGINS_AFTER_MAP_START, Timer_PluginsFirst, _, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(PLUGINS_INTERVAL, Timer_PluginsWanted, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_PluginsFirst(Handle timer)
{
	Plugins_CheckLoaded();
	if (g_bApi)
	{
		TitanAPI_Get("/plugins/wanted", null, Plugins_OnWanted, true);
	}
	return Plugin_Stop;
}

public Action Timer_PluginsWanted(Handle timer)
{
	if (g_bApi)
	{
		bool report = s_bPluginsReportDue;
		s_bPluginsReportDue = false;
		TitanAPI_Get("/plugins/wanted", null, Plugins_OnWanted, report);
	}
	return Plugin_Continue;
}

/** The last report did not arrive (pluginreport.sp): the next read sends a new one. */
void Plugins_ReportAgain()
{
	s_bPluginsReportDue = true;
}

/** What the last map end changed is in effect: a moved file unloaded, a file put back loaded. */
static void Plugins_CheckLoaded()
{
	char line[PLUGINS_FILE_LEN + 128], parts[1][PLUGINS_FILE_LEN];
	for (int i = 0; i < s_PluginsMoved.Length; i++)
	{
		s_PluginsMoved.GetString(i, line, sizeof(line));
		ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[]));
		if (!Plugins_IsCore(parts[0]) && FindPluginByFile(parts[0]) != null)
		{
			ServerCommand("sm plugins unload %s", parts[0]);
			LogMessage("Plugins: %s was still loaded; unloaded", parts[0]);
		}
	}
	// First the ones others need, then the rest: those do not load without them.
	for (int pass = 0; pass < 2; pass++)
	{
		for (int i = 0; i < s_PluginsBack.Length; i++)
		{
			s_PluginsBack.GetString(i, line, sizeof(line));
			if (Rules_IsNeeded(line) == (pass == 0) && FindPluginByFile(line) == null)
			{
				ServerCommand("sm plugins load %s", line);
				LogMessage("Plugins: %s was not loaded again; loading it", line);
			}
		}
	}
	s_PluginsBack.Clear();
}

/** data: report afterwards (the first read of a map, or the last report did not arrive). */
public void Plugins_OnWanted(int httpStatus, JSON body, const char[] error, any data)
{
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus == 200 && root != null)
	{
		Template_Seen(root);
		if (!Plugins_ReadOff(root))
		{
			LogMessage("Plugins: the website's answer has no off list that can be read; no change");
		}
	}
	if (data)
	{
		Plugins_Report(s_PluginsMoved, s_PluginsRevision);
	}
}

/** Takes over the off list of an answer; false, and the last list stays, when it is not whole. */
static bool Plugins_ReadOff(JSONObject root)
{
	if (!root.HasKey("off") || root.IsNull("off") || !root.HasKey("revision") || root.IsNull("revision"))
	{
		return false;
	}
	JSONArray off = view_as<JSONArray>(root.Get("off"));
	if (off == null)
	{
		return false;
	}
	ArrayList files = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	char file[PLUGINS_FILE_LEN];
	bool whole = true;
	for (int i = 0; i < off.Length && whole; i++)
	{
		whole = off.GetString(i, file, sizeof(file));
		if (whole && Plugins_Switchable(file))
		{
			files.PushString(file);
		}
	}
	delete off;
	if (!whole)
	{
		delete files;
		return false;
	}
	delete s_PluginsOff;
	s_PluginsOff = files;
	s_PluginsRevision = root.GetInt("revision");
	s_bPluginsWanted = true;
	return true;
}

/** A file under plugins/ that this server may switch: safe path, not core, not disabled/. */
static bool Plugins_Switchable(const char[] file)
{
	return Plugins_ValidFile(file) && StrContains(file, "disabled/", false) != 0 && !Plugins_IsCore(file);
}

/** One of the plugins that are never off (also not for a map of a server template, template.sp). */
bool Plugins_IsCore(const char[] file)
{
	return Rules_IsCore(file);
}

/** Adds the file of every plugin SourceMod has loaded now. */
void Plugins_AddLoaded(ArrayList files)
{
	char file[PLUGINS_FILE_LEN];
	Handle plugins = GetPluginIterator();
	while (MorePlugins(plugins))
	{
		GetPluginFilename(ReadPlugin(plugins), file, sizeof(file));
		files.PushString(file);
	}
	delete plugins;
}

/** What runs on the next map if nothing is off: loaded now, in plugins/, or moved away earlier. */
static ArrayList Plugins_Next()
{
	ArrayList files = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	Plugins_AddLoaded(files);
	char path[PLATFORM_MAX_PATH], line[PLUGINS_FILE_LEN + 128], parts[1][PLUGINS_FILE_LEN];
	BuildPath(Path_SM, path, sizeof(path), "plugins");
	DirectoryListing dir = OpenDirectory(path);
	FileType type;
	while (dir != null && dir.GetNext(line, sizeof(line), type))
	{
		if (type == FileType_File && Plugins_ValidFile(line))
		{
			files.PushString(line);
		}
	}
	delete dir;
	for (int i = 0; i < s_PluginsMoved.Length; i++)
	{
		s_PluginsMoved.GetString(i, line, sizeof(line));
		ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[]));
		files.PushString(parts[0]);
	}
	return files;
}

/** The map ends: what staff switched takes effect now, before the next map loads. */
void Plugins_OnMapEnd()
{
	if (!s_bPluginsWanted)
	{
		return;
	}
	ArrayList next = Plugins_Next();
	Rules_KeepNeeded(s_PluginsOff, next);
	delete next;
	bool changed = false;
	char file[PLUGINS_FILE_LEN], line[PLUGINS_FILE_LEN + 128], parts[1][PLUGINS_FILE_LEN];
	// Back on: a file this server moved that is no longer off.
	for (int i = s_PluginsMoved.Length - 1; i >= 0; i--)
	{
		s_PluginsMoved.GetString(i, line, sizeof(line));
		ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[]));
		strcopy(file, sizeof(file), parts[0]);
		if (Plugins_IsOff(file))
		{
			continue;
		}
		if (Plugins_Move(file, false))
		{
			s_PluginsBack.PushString(file);
			LogMessage("Plugins: %s is on again (switch revision %d)", file, s_PluginsRevision);
		}
		s_PluginsMoved.Erase(i);
		changed = true;
	}
	// Off: a file in plugins/ that staff switched off.
	for (int i = 0; i < s_PluginsOff.Length; i++)
	{
		s_PluginsOff.GetString(i, file, sizeof(file));
		if (Plugins_MovedIndex(file) != -1)
		{
			continue;
		}
		char name[128], version[64];
		Handle plugin = FindPluginByFile(file);
		if (plugin == null || !GetPluginInfo(plugin, PlInfo_Name, name, sizeof(name)))
		{
			name[0] = '\0';
		}
		if (plugin == null || !GetPluginInfo(plugin, PlInfo_Version, version, sizeof(version)))
		{
			version[0] = '\0';
		}
		ReplaceString(name, sizeof(name), "\t", " ");
		ReplaceString(version, sizeof(version), "\t", " ");
		if (Plugins_Move(file, true))
		{
			FormatEx(line, sizeof(line), "%s\t%s\t%s", file, name, version);
			s_PluginsMoved.PushString(line);
			LogMessage("Plugins: %s is off (switch revision %d)", file, s_PluginsRevision);
			changed = true;
		}
	}
	if (changed)
	{
		Plugins_SaveMoved();
	}
}

static bool Plugins_IsOff(const char[] file)
{
	return s_PluginsOff.FindString(file) != -1;
}

static int Plugins_MovedIndex(const char[] file)
{
	char line[PLUGINS_FILE_LEN + 128], parts[1][PLUGINS_FILE_LEN];
	for (int i = 0; i < s_PluginsMoved.Length; i++)
	{
		s_PluginsMoved.GetString(i, line, sizeof(line));
		ExplodeString(line, "\t", parts, sizeof(parts), sizeof(parts[]));
		if (StrEqual(parts[0], file))
		{
			return i;
		}
	}
	return -1;
}

/**
 * plugins/<file> to plugins/disabled/<file> (off) or back (on). False when there is
 * nothing to move or the other place already has a file of that name (never overwritten).
 */
static bool Plugins_Move(const char[] file, bool off)
{
	char on[PLATFORM_MAX_PATH], away[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, on, sizeof(on), "plugins/%s", file);
	BuildPath(Path_SM, away, sizeof(away), "plugins/disabled/%s", file);
	char from[PLATFORM_MAX_PATH], to[PLATFORM_MAX_PATH];
	strcopy(from, sizeof(from), off ? on : away);
	strcopy(to, sizeof(to), off ? away : on);
	if (!FileExists(from))
	{
		if (!off)
		{
			LogError("titan-server: %s is not in plugins/disabled/ any more; not loaded again", file);
		}
		return false;
	}
	if (FileExists(to))
	{
		LogError("titan-server: %s is already there; %s is not moved", to, file);
		return false;
	}
	if (!Plugins_MakeFolders(to) || !RenameFile(to, from))
	{
		LogError("titan-server: cannot move %s to %s", from, to);
		return false;
	}
	return true;
}

/** Makes the folders above `path` (a file below plugins/disabled/ may sit in a sub-folder). */
static bool Plugins_MakeFolders(const char[] path)
{
	char dir[PLATFORM_MAX_PATH];
	strcopy(dir, sizeof(dir), path);
	int slash = FindCharInString(dir, '/', true);
	if (slash <= 0)
	{
		return true;
	}
	dir[slash] = '\0';
	if (DirExists(dir))
	{
		return true;
	}
	if (!Plugins_MakeFolders(dir))
	{
		return false;
	}
	return CreateDirectory(dir, FPERM_U_READ | FPERM_U_WRITE | FPERM_U_EXEC | FPERM_G_READ | FPERM_G_EXEC
		| FPERM_O_READ | FPERM_O_EXEC);
}

static void Plugins_SaveMoved()
{
	char path[PLATFORM_MAX_PATH], next[PLATFORM_MAX_PATH], line[PLUGINS_FILE_LEN + 128];
	BuildPath(Path_SM, path, sizeof(path), PLUGINS_MOVED);
	FormatEx(next, sizeof(next), "%s.new", path);
	File file = OpenFile(next, "w");
	bool done = file != null;
	for (int i = 0; i < s_PluginsMoved.Length && done; i++)
	{
		s_PluginsMoved.GetString(i, line, sizeof(line));
		done = file.WriteLine("%s", line);
	}
	delete file;
	if (!done || !RenameFile(path, next))
	{
		LogError("titan-server: cannot write %s", path);
	}
}
