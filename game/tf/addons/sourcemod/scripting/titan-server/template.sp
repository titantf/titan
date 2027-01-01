// titan-server: the server template staff gave this server in the admin panel
// (titantf/titan#690). A template is a map pool, a plugin pack, settings and the
// missions that are off. The pool comes in through mappool.sp (`GET /maps/pool`),
// the plugins that are off for the whole server through plugins.sp
// (`GET /plugins/wanted`); both answers name the template (`template`: id, name,
// revision, or null). This file keeps that name for the log, the report and a chat
// line, and applies what is per map: `GET /configs/current?map=<map>` after the map
// configs ran gives the settings (cvars) and the plugins of the template's packs and
// map lines for this map. The plugins go first: a setting may belong to one of them,
// and its own config file runs when it loads. They are undone at the map end, so the
// next map starts from the server's own configs again. A website that is down when the
// map starts is asked again during the first minute; after that the map stays as it is.
//
// Changes to a template apply at the next map change, never during a round. A
// website without templates (no `template` key) changes nothing here.

#define TEMPLATE_ID_LEN 32
#define TEMPLATE_NAME_LEN 64
#define TEMPLATE_VALUE_LEN 256
#define TEMPLATE_CACHE_SECONDS 86400
#define TEMPLATE_SETTINGS_AFTER 1.0  // the loaded plugins and their config files have run by then
#define TEMPLATE_RETRY_AFTER 10.0
#define TEMPLATE_RETRIES 6

static char s_TemplateId[TEMPLATE_ID_LEN];       // the template the website names now ("" = none)
static char s_TemplateName[TEMPLATE_NAME_LEN];
static int s_TemplateRevision = -1;
static bool s_bTemplateKnown;                    // an answer said which template (or none)
static char s_AppliedId[TEMPLATE_ID_LEN];        // the template in effect on this map
static int s_AppliedRevision = -1;
static bool s_bAppliedKnown;
static int s_WarnedRevision = -1;                // the revision the chat line was for
static char s_WarnedId[TEMPLATE_ID_LEN];
static ArrayList s_TemplateSettings;             // this map's settings: a name, then its value
static StringMap s_TemplateOld;                  // cvar -> its value before this map's settings
static ArrayList s_TemplateLoaded;               // plugin files loaded for this map only
static ArrayList s_TemplateUnloaded;             // plugin files unloaded for this map only
static int s_iTemplateMap;                       // counts the maps: an answer for the map before is not for this one
static int s_iTemplateRetries;                   // times this map asked again

void Template_Init()
{
	s_TemplateSettings = new ArrayList(ByteCountToCells(TEMPLATE_VALUE_LEN));
	s_TemplateOld = new StringMap();
	s_TemplateLoaded = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
	s_TemplateUnloaded = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
}

/** The template of a website answer; returns false when the answer has no `template` (an older website). */
bool Template_Seen(JSONObject root)
{
	if (root == null || !root.HasKey("template"))
	{
		return false;
	}
	char id[TEMPLATE_ID_LEN], name[TEMPLATE_NAME_LEN];
	int revision = -1;
	if (!root.IsNull("template"))
	{
		JSONObject tpl = view_as<JSONObject>(root.Get("template"));
		if (tpl == null)
		{
			return false;
		}
		tpl.GetString("id", id, sizeof(id));
		tpl.GetString("name", name, sizeof(name));
		revision = tpl.GetInt("revision");
		delete tpl;
		TitanAPI_SanitizeRemoteText(name, sizeof(name));
	}
	bool changed = !s_bTemplateKnown || !StrEqual(id, s_TemplateId) || revision != s_TemplateRevision;
	strcopy(s_TemplateId, sizeof(s_TemplateId), id);
	strcopy(s_TemplateName, sizeof(s_TemplateName), name);
	s_TemplateRevision = revision;
	s_bTemplateKnown = true;
	if (!s_bAppliedKnown)
	{
		// The first answer since the plugin loaded: what the server runs now.
		Template_SetApplied();
	}
	if (changed)
	{
		Template_Log(id[0] != '\0' ? "named by the website" : "none named by the website");
	}
	Template_Warn();
	return true;
}

/** The template in effect on this map: its id ("" = none) and revision; false before any answer. */
bool Template_Applied(char[] id, int maxlen, int &revision)
{
	strcopy(id, maxlen, s_AppliedId);
	revision = s_AppliedRevision;
	return s_bAppliedKnown;
}

static void Template_SetApplied()
{
	strcopy(s_AppliedId, sizeof(s_AppliedId), s_TemplateId);
	s_AppliedRevision = s_TemplateRevision;
	s_bAppliedKnown = true;
}

static void Template_Log(const char[] what)
{
	if (s_TemplateId[0] == '\0')
	{
		LogMessage("Template: %s (the server's own rotation and plugins)", what);
	}
	else
	{
		LogMessage("Template: %s r%d (%s), %s", s_TemplateName, s_TemplateRevision, s_TemplateId, what);
	}
}

/** One chat line when staff changed the template during this map. */
static void Template_Warn()
{
	if (!s_bAppliedKnown || (StrEqual(s_TemplateId, s_AppliedId) && s_TemplateRevision == s_AppliedRevision))
	{
		return;
	}
	if (StrEqual(s_TemplateId, s_WarnedId) && s_TemplateRevision == s_WarnedRevision)
	{
		return;
	}
	strcopy(s_WarnedId, sizeof(s_WarnedId), s_TemplateId);
	s_WarnedRevision = s_TemplateRevision;
	if (s_TemplateId[0] == '\0')
	{
		PrintToChatAll("\x07FFB000[Server]\x01 The server template was taken off: the change applies at the next map change.");
	}
	else
	{
		PrintToChatAll("\x07FFB000[Server]\x01 Server template updated (%s r%d): it applies at the next map change.",
			s_TemplateName, s_TemplateRevision);
	}
}

/** After the map configs ran: this map's settings and plugins of the template. */
void Template_OnConfigsExecuted()
{
	s_iTemplateRetries = 0;
	Template_Ask();
}

static void Template_Ask()
{
	if (!g_bApi)
	{
		return;
	}
	char current[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH];
	GetCurrentMap(current, sizeof(current));
	GetMapDisplayName(current, map, sizeof(map));
	StringMap query = new StringMap();
	query.SetString("map", map);
	TitanAPI_Get("/configs/current", query, Template_OnConfigs, s_iTemplateMap, TEMPLATE_CACHE_SECONDS);
	delete query;
}

public Action Timer_TemplateAsk(Handle timer)
{
	Template_Ask();
	return Plugin_Stop;
}

/** No answer: once more in a moment, unless the website refused (4xx) or the first minute is over. */
static void Template_Retry(int httpStatus, const char[] error)
{
	if (httpStatus != 0 && httpStatus != 429 && httpStatus < 500)
	{
		return;
	}
	if (s_iTemplateRetries >= TEMPLATE_RETRIES)
	{
		LogMessage("Template: this map's plugins and settings did not arrive (%d %s); it runs without them", httpStatus, error);
		return;
	}
	s_iTemplateRetries++;
	CreateTimer(TEMPLATE_RETRY_AFTER, Timer_TemplateAsk, _, TIMER_FLAG_NO_MAPCHANGE);
}

public void Template_OnConfigs(int httpStatus, JSON body, const char[] error, any data)
{
	if (data != s_iTemplateMap)
	{
		return;
	}
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus != 200 || root == null)
	{
		Template_Retry(httpStatus, error);
		return;
	}
	Template_Seen(root);
	s_TemplateSettings.Clear();
	if (root.HasKey("settings") && !root.IsNull("settings"))
	{
		JSONArray list = view_as<JSONArray>(root.Get("settings"));
		for (int i = 0; list != null && i < list.Length; i++)
		{
			JSONObject entry = view_as<JSONObject>(list.Get(i));
			if (entry != null)
			{
				Template_KeepSetting(entry);
			}
			delete entry;
		}
		delete list;
	}
	if (root.HasKey("plugins") && !root.IsNull("plugins"))
	{
		JSONArray list = view_as<JSONArray>(root.Get("plugins"));
		// Twice: a plugin others need is loaded before them and unloaded after them.
		for (int i = 0; list != null && i < 2 * list.Length; i++)
		{
			JSONObject entry = view_as<JSONObject>(list.Get(i % list.Length));
			if (entry != null)
			{
				Template_ApplyPlugin(entry, i < list.Length);
			}
			delete entry;
		}
		delete list;
	}
	if (s_TemplateLoaded.Length > 0 && s_TemplateSettings.Length > 0)
	{
		CreateTimer(TEMPLATE_SETTINGS_AFTER, Timer_TemplateSettings, _, TIMER_FLAG_NO_MAPCHANGE);
		return;
	}
	Template_ApplySettings();
}

public Action Timer_TemplateSettings(Handle timer)
{
	Template_ApplySettings();
	return Plugin_Stop;
}

static void Template_ApplySettings()
{
	char name[96], value[TEMPLATE_VALUE_LEN];
	int settings = 0;
	for (int i = 0; i + 1 < s_TemplateSettings.Length; i += 2)
	{
		s_TemplateSettings.GetString(i, name, sizeof(name));
		s_TemplateSettings.GetString(i + 1, value, sizeof(value));
		if (Template_ApplySetting(name, value))
		{
			settings++;
		}
	}
	s_TemplateSettings.Clear();
	int plugins = s_TemplateLoaded.Length + s_TemplateUnloaded.Length;
	if (settings > 0 || plugins > 0)
	{
		LogMessage("Template: %d settings and %d plugin changes for this map", settings, plugins);
	}
}

/** Never from a template: cheats (they unload StAC) and anything of RCON. */
static bool Template_SettingAllowed(const char[] name)
{
	return !StrEqual(name, "sv_cheats", false) && StrContains(name, "rcon", false) != 0
		&& StrContains(name, "sv_rcon", false) != 0;
}

/** One setting of the answer, for Template_ApplySettings. */
static void Template_KeepSetting(JSONObject entry)
{
	char name[96], value[TEMPLATE_VALUE_LEN];
	if (entry.GetString("name", name, sizeof(name)) && entry.GetString("value", value, sizeof(value)) && name[0] != '\0')
	{
		s_TemplateSettings.PushString(name);
		s_TemplateSettings.PushString(value);
	}
}

static bool Template_ApplySetting(const char[] name, const char[] value)
{
	char old[TEMPLATE_VALUE_LEN];
	if (!Template_SettingAllowed(name))
	{
		LogError("titan-server: the template setting %s is never applied", name);
		return false;
	}
	ConVar cvar = FindConVar(name);
	if (cvar == null)
	{
		LogMessage("Template: %s is not a cvar on this server; left out", name);
		return false;
	}
	cvar.GetString(old, sizeof(old));
	if (StrEqual(old, value))
	{
		return false;
	}
	if (!s_TemplateOld.ContainsKey(name))
	{
		s_TemplateOld.SetString(name, old);
	}
	cvar.SetString(value, true);
	return true;
}

/** One plugin of the answer, in its turn: `first` for the ones that go before others. */
static void Template_ApplyPlugin(JSONObject entry, bool first)
{
	char name[PLUGINS_FILE_LEN], file[PLUGINS_FILE_LEN];
	if (!entry.GetString("name", name, sizeof(name)) || name[0] == '\0')
	{
		return;
	}
	bool on = entry.GetBool("on");
	FormatEx(file, sizeof(file), "%s.smx", name);
	if ((on == Rules_IsNeeded(file)) != first)
	{
		return;
	}
	if (!Plugins_ValidFile(file) || (!on && Plugins_IsCore(file)))
	{
		LogError("titan-server: the template plugin %s is not switched here", name);
		return;
	}
	bool loaded = FindPluginByFile(file) != null;
	if (on && !loaded)
	{
		if (!Template_FindFile(file, sizeof(file)))
		{
			LogMessage("Template: %s is not on this server; not loaded", file);
			return;
		}
		if (FindPluginByFile(file) != null)
		{
			return; // a map config loaded it from disabled/
		}
		ServerCommand("sm plugins load %s", file);
		s_TemplateLoaded.PushString(file);
		LogMessage("Template: %s loaded for this map", file);
		return;
	}
	if (!on && loaded)
	{
		ArrayList have = new ArrayList(ByteCountToCells(PLUGINS_FILE_LEN));
		Plugins_AddLoaded(have);
		bool needed = Rules_NeededBy(file, have, s_TemplateUnloaded, name, sizeof(name));
		delete have;
		if (needed)
		{
			LogMessage("Template: %s stays loaded, %s needs it", file, name);
			return;
		}
		ServerCommand("sm plugins unload %s", file);
		s_TemplateUnloaded.PushString(file);
		LogMessage("Template: %s unloaded for this map", file);
	}
}

/**
 * Where a plugin's file is: in plugins/, or in plugins/disabled/ when it is off for the
 * whole server (plugins.sp keeps it there). `file` gets that place; false when in neither.
 */
static bool Template_FindFile(char[] file, int maxlen)
{
	char path[PLATFORM_MAX_PATH], away[PLUGINS_FILE_LEN];
	BuildPath(Path_SM, path, sizeof(path), "plugins/%s", file);
	if (FileExists(path))
	{
		return true;
	}
	FormatEx(away, sizeof(away), "disabled/%s", file);
	BuildPath(Path_SM, path, sizeof(path), "plugins/%s", away);
	if (!Plugins_ValidFile(away) || !FileExists(path))
	{
		return false;
	}
	strcopy(file, maxlen, away);
	return true;
}

/** This map's settings and plugins are undone: at the map end, and when titan-server itself is unloaded (#6518). */
void Template_Undo()
{
	char name[96], value[TEMPLATE_VALUE_LEN], file[PLUGINS_FILE_LEN], path[PLATFORM_MAX_PATH];
	StringMapSnapshot names = s_TemplateOld.Snapshot();
	for (int i = 0; i < names.Length; i++)
	{
		names.GetKey(i, name, sizeof(name));
		ConVar cvar = FindConVar(name);
		if (cvar != null && s_TemplateOld.GetString(name, value, sizeof(value)))
		{
			cvar.SetString(value, true);
		}
	}
	delete names;
	s_TemplateOld.Clear();
	s_TemplateSettings.Clear();
	// Backwards: a plugin others need goes after them and comes back before them.
	for (int i = s_TemplateLoaded.Length - 1; i >= 0; i--)
	{
		s_TemplateLoaded.GetString(i, file, sizeof(file));
		if (FindPluginByFile(file) != null)
		{
			ServerCommand("sm plugins unload %s", file);
		}
	}
	s_TemplateLoaded.Clear();
	for (int i = s_TemplateUnloaded.Length - 1; i >= 0; i--)
	{
		s_TemplateUnloaded.GetString(i, file, sizeof(file));
		// Not when the plugin switch moved it to disabled/ at this map end.
		BuildPath(Path_SM, path, sizeof(path), "plugins/%s", file);
		if (FindPluginByFile(file) == null && FileExists(path))
		{
			ServerCommand("sm plugins load %s", file);
		}
	}
	s_TemplateUnloaded.Clear();
}

/** The map ends: a newer template is in effect next map. */
void Template_OnMapEnd()
{
	s_iTemplateMap++;
	Template_Undo();
	if (s_bTemplateKnown)
	{
		bool changed = !StrEqual(s_AppliedId, s_TemplateId) || s_AppliedRevision != s_TemplateRevision;
		Template_SetApplied();
		if (changed)
		{
			Template_Log("in effect from the next map");
		}
	}
}
