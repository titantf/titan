// Which mode runs: sm_servertype (4 points), the mode's plugin (3) and the map
// prefix (2), added up, so two signs beat one wrong one. A tie goes to the
// longer map prefix, then to the first file name.

#define SCORE_SERVERTYPE 4
#define SCORE_PLUGIN 3
#define SCORE_MAP 2

// The per-map configs (titan-mapconfigs) load plugins and set the cvar after
// OnConfigsExecuted; a mode that is loaded by hand is seen by the slow check.
#define DETECT_DELAY 1.0
#define DETECT_INTERVAL 30.0

static Handle s_hTimer;
static bool s_bReload = true;
static char s_sMap[PLATFORM_MAX_PATH];   // the map of g_Mode

void Detect_Init()
{
	RegAdminCmd("sm_titanmode", Command_TitanMode, ADMFLAG_GENERIC, "Show the detected game mode, why, and its own contract objectives.");
	CreateTimer(DETECT_INTERVAL, Timer_DetectSlow, _, TIMER_REPEAT);
}

void Detect_OnMapStart()
{
	s_bReload = true;
}

/** The next map starts without a mode. */
void Detect_OnMapEnd()
{
	ModeDef none;
	Sources_Stop();
	g_Mode = none;
	g_sGamemode[0] = '\0';
	s_sMap[0] = '\0';
	g_hObjectives.Clear();
	g_hSources.Clear();
}

void Detect_OnConfigsExecuted()
{
	static bool hooked = false;
	ConVar cv = FindConVar("sm_servertype");
	if (cv != null && !hooked)
	{
		cv.AddChangeHook(Detect_OnServerTypeChanged);
		hooked = true;
	}
	Detect_Soon();
}

public void Detect_OnServerTypeChanged(ConVar cv, const char[] oldValue, const char[] newValue)
{
	Detect_Soon();
}

/** One check for a burst of changes. */
static void Detect_Soon()
{
	delete s_hTimer;
	s_hTimer = CreateTimer(DETECT_DELAY, Timer_Detect);
}

public Action Timer_Detect(Handle timer)
{
	s_hTimer = null;
	Detect_Run();
	return Plugin_Stop;
}

public Action Timer_DetectSlow(Handle timer)
{
	if (s_hTimer == null && !s_bReload)
	{
		Detect_Run();
	}
	return Plugin_Continue;
}

static void Detect_ServerType(char[] buffer, int maxlen)
{
	static ConVar cv = null;
	if (cv == null)
	{
		cv = FindConVar("sm_servertype");
	}
	buffer[0] = '\0';
	if (cv != null)
	{
		cv.GetString(buffer, maxlen);
	}
}

static bool Detect_IsServerType(ModeDef mode, const char[] type)
{
	char item[MODE_NAME_LEN];
	int pos = 0;
	while (List_Next(mode.servertypes, "|", pos, item, sizeof(item)))
	{
		if (Law_GamemodeRuleMatches(item, type))
		{
			return true;
		}
	}
	return StrEqual(mode.name, type, false);
}

/** File names of the running plugins ("tf2_dodgeball.smx"), without their folder. */
static StringMap Detect_Plugins()
{
	StringMap running = new StringMap();
	Handle iterator = GetPluginIterator();
	char file[PLATFORM_MAX_PATH];
	while (MorePlugins(iterator))
	{
		Handle plugin = ReadPlugin(iterator);
		if (GetPluginStatus(plugin) == Plugin_Running)
		{
			GetPluginFilename(plugin, file, sizeof(file));
			ReplaceString(file, sizeof(file), "\\", "/");
			running.SetValue(file[FindCharInString(file, '/', true) + 1], true);
		}
	}
	delete iterator;
	return running;
}

/** Points of one mode and why. `prefix` is the length of the matching map prefix. */
static int Detect_Score(ModeDef mode, const char[] type, const char[] map, StringMap plugins, int &prefix, char[] reason, int maxlen)
{
	int score = 0;
	prefix = 0;
	reason[0] = '\0';
	if (type[0] != '\0' && Detect_IsServerType(mode, type))
	{
		score += SCORE_SERVERTYPE;
		FormatEx(reason, maxlen, "sm_servertype \"%s\"", type);
	}
	char item[MODE_VALUE_LEN], best[MODE_VALUE_LEN];
	int pos = 0;
	bool running = false;
	while (!running && List_Next(mode.plugins, " ", pos, item, sizeof(item)))
	{
		running = plugins.ContainsKey(item);
	}
	if (running)
	{
		score += SCORE_PLUGIN;
		Format(reason, maxlen, "%s%splugin %s", reason, reason[0] ? ", " : "", item);
	}
	pos = 0;
	while (List_Next(mode.maps, " ", pos, item, sizeof(item)))
	{
		int length = strlen(item);
		if (length > prefix && strncmp(map, item, length, false) == 0)
		{
			prefix = length;
			strcopy(best, sizeof(best), item);
		}
	}
	if (prefix > 0)
	{
		score += SCORE_MAP;
		Format(reason, maxlen, "%s%smap %s", reason, reason[0] ? ", " : "", best);
	}
	return score;
}

static void Detect_Run()
{
	if (s_bReload)
	{
		Parse_LoadModes();
	}
	char type[MODE_NAME_LEN], path[PLATFORM_MAX_PATH], map[PLATFORM_MAX_PATH];
	Detect_ServerType(type, sizeof(type));
	GetCurrentMap(path, sizeof(path));
	GetMapDisplayName(path, map, sizeof(map));   // workshop maps: the name alone
	StringMap plugins = Detect_Plugins();
	ModeDef mode, best;
	char reason[sizeof(g_sReason)], bestReason[sizeof(g_sReason)];
	int bestScore = 0, bestPrefix = 0, prefix;
	for (int i = 0; i < g_hModes.Length; i++)
	{
		g_hModes.GetArray(i, mode);
		int score = Detect_Score(mode, type, map, plugins, prefix, reason, sizeof(reason));
		if (score == 0 || score < bestScore)
		{
			continue;
		}
		if (score > bestScore || prefix > bestPrefix || (prefix == bestPrefix && strcmp(mode.id, best.id) < 0))
		{
			best = mode;
			bestScore = score;
			bestPrefix = prefix;
			strcopy(bestReason, sizeof(bestReason), reason);
		}
	}
	delete plugins;
	Detect_Set(best, bestReason, map);
}

static void Detect_Set(ModeDef mode, const char[] reason, const char[] map)
{
	bool changed = !StrEqual(mode.id, g_Mode.id);
	bool start = changed || s_bReload;
	s_bReload = false;
	g_Mode = mode;
	strcopy(s_sMap, sizeof(s_sMap), map);
	strcopy(g_sReason, sizeof(g_sReason), reason);
	char before[sizeof(g_sGamemode)];
	strcopy(before, sizeof(before), g_sGamemode);
	Detect_Gamemode(g_sGamemode, sizeof(g_sGamemode));
	if (start)
	{
		Sources_Stop();
		Parse_LoadObjectives(g_Mode);
		int sources = Sources_Start();
		char played[64];
		Detect_MapPlayed(played, sizeof(played));
		if (g_Mode.id[0] == '\0')
		{
			LogMessage("No game mode on %s (sm_servertype \"%s\", %d mode files). %s", map, g_sGamemode, g_hModes.Length, played);
		}
		else
		{
			LogMessage("Game mode on %s: %s (%s.ini; %s). Contracts see \"%s\". Own objectives: %d from %d sources. %s", map, g_Mode.name, g_Mode.id,
				g_sReason, g_sGamemode, g_hObjectives.Length, sources, played);
		}
	}
	if (changed || !StrEqual(before, g_sGamemode))
	{
		Call_StartForward(g_fwdChanged);
		Call_PushString(g_Mode.id);
		Call_PushString(g_sGamemode);
		Call_Finish();
	}
}

/** The names law filters compare against (TitanMode_GetGamemode; titan-modes/names.sp). */
void Detect_Gamemode(char[] buffer, int maxlen)
{
	char type[MODE_NAME_LEN];
	Detect_ServerType(type, sizeof(type));
	Names_Gamemode(type, g_Mode.id, g_Mode.name, s_sMap, buffer, maxlen);
}

/** "Map read as Payload, played for payload." (law/map.inc: game rules, entities, AOT). */
static void Detect_MapPlayed(char[] out, int maxlen)
{
	char objective[LAW_OBJECTIVE_LEN];
	Law_MapObjective(objective, sizeof(objective));
	FormatEx(out, maxlen, "Map read as %s, played for %s.", g_sLawMapMode[view_as<int>(Law_MapMode())],
		objective[0] == '\0' ? "(not known yet)" : objective);
}

public Action Command_TitanMode(int client, int args)
{
	char name[sizeof(g_sGamemode)], played[64];
	Detect_Gamemode(name, sizeof(name));
	Detect_MapPlayed(played, sizeof(played));
	ReplyToCommand(client, "%s%s", TITAN_TAG_PLAIN, played);
	if (g_Mode.id[0] == '\0')
	{
		ReplyToCommand(client, "%sNo game mode detected. Contracts see \"%s\".", TITAN_TAG_PLAIN, name);
		return Plugin_Handled;
	}
	ReplyToCommand(client, "%sGame mode: %s (%s.ini; %s). Contracts see \"%s\".", TITAN_TAG_PLAIN, g_Mode.name, g_Mode.id, g_sReason, name);
	ModeObjective entry;
	for (int i = 0; i < g_hObjectives.Length; i++)
	{
		g_hObjectives.GetArray(i, entry);
		ReplyToCommand(client, "%sOwn objective: %s", TITAN_TAG_PLAIN, entry.code);
	}
	return Plugin_Handled;
}
