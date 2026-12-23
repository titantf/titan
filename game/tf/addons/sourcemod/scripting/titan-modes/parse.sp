// Reads configs/titan/modes/<mode>.ini. Format: _sets.ini in that folder.
// scripts/game/modes-ini.ts reads the same files for the website.

enum IniSection
{
	Ini_Top,
	Ini_Detect,
	Ini_Track,
	Ini_Objective
}

static char s_sFile[PLATFORM_MAX_PATH];
static int s_iLine;
static int s_iErrors;

#define PARSE_ERRORS_MAX 5   // logged for one file: a file that is no ini at all stays short

static void Parse_Error(const char[] format, any ...)
{
	if (++s_iErrors > PARSE_ERRORS_MAX)
	{
		return;
	}
	char text[256];
	VFormat(text, sizeof(text), format, 2);
	LogError("%s line %d: %s", s_sFile, s_iLine, text);
}

/** Read how every mode is detected. A file whose name starts with "_" is not a mode. */
void Parse_LoadModes()
{
	g_hModes.Clear();
	char path[PLATFORM_MAX_PATH], file[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), MODES_DIR);
	DirectoryListing dir = OpenDirectory(path);
	if (dir == null)
	{
		LogError("No %s folder: no game mode is detected.", MODES_DIR);
		return;
	}
	FileType type;
	while (dir.GetNext(file, sizeof(file), type))
	{
		int length = strlen(file) - 4;
		if (type != FileType_File || file[0] == '_' || length < 1 || !StrEqual(file[length], ".ini"))
		{
			continue;
		}
		file[length] = '\0';
		ModeDef mode;
		strcopy(mode.id, sizeof(mode.id), file);
		if (!Parse_File(mode, false))
		{
			continue;
		}
		if (mode.name[0] == '\0')
		{
			LogError("%s/%s.ini has no \"name = \" line: not a game mode.", MODES_DIR, mode.id);
			continue;
		}
		g_hModes.PushArray(mode);
	}
	delete dir;
}

/** Read the objectives and sources of `mode`. */
void Parse_LoadObjectives(ModeDef mode)
{
	g_hObjectives.Clear();
	g_hSources.Clear();
	g_hConditions.Clear();
	if (mode.id[0] != '\0')
	{
		Parse_File(mode, true);
	}
}

/** Reads the top, [detect] and [track] of a file, or (`objectives`) its [objective] sections. */
static bool Parse_File(ModeDef mode, bool objectives)
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "%s/%s.ini", MODES_DIR, mode.id);
	File file = OpenFile(path, "r");
	if (file == null)
	{
		LogError("Cannot read %s", path);
		return false;
	}
	FormatEx(s_sFile, sizeof(s_sFile), "%s/%s.ini", MODES_DIR, mode.id);
	s_iLine = 0;
	s_iErrors = 0;
	IniSection section = Ini_Top;
	int objective = -1;
	char line[512], key[32], value[480];
	while (file.ReadLine(line, sizeof(line)))
	{
		s_iLine++;
		TrimString(line);
		if (line[0] == '\0' || line[0] == ';')
		{
			continue;
		}
		if (line[0] == '[')
		{
			section = Parse_Section(line, objectives, objective);
			continue;
		}
		int at = SplitString(line, "=", key, sizeof(key));
		if (at == -1)
		{
			Parse_Error("expected \"key = value\"");
			continue;
		}
		TrimString(key);
		strcopy(value, sizeof(value), line[at]);
		TrimString(value);
		if (section != Ini_Objective)
		{
			if (!objectives)
			{
				Parse_ModeKey(mode, section, key, value);
			}
		}
		else if (objective != -1)
		{
			Parse_ObjectiveKey(objective, key, value);
		}
	}
	delete file;
	return true;
}

static IniSection Parse_Section(char[] line, bool objectives, int &objective)
{
	objective = -1;
	int end = FindCharInString(line, ']');
	if (end != -1)
	{
		line[end] = '\0';
	}
	if (StrEqual(line[1], "detect"))
	{
		return Ini_Detect;
	}
	if (strncmp(line[1], "objective ", 10) == 0)
	{
		if (objectives)
		{
			ModeObjective entry;
			strcopy(entry.code, sizeof(entry.code), line[11]);
			TrimString(entry.code);
			objective = g_hObjectives.PushArray(entry);
		}
		return Ini_Objective;
	}
	if (!StrEqual(line[1], "track"))
	{
		Parse_Error("unknown section [%s]", line[1]);
	}
	return Ini_Track;
}

static void Parse_ModeKey(ModeDef mode, IniSection section, const char[] key, const char[] value)
{
	if (section == Ini_Top && StrEqual(key, "name"))
	{
		strcopy(mode.name, sizeof(mode.name), value);
	}
	else if (section == Ini_Detect && StrEqual(key, "servertype"))
	{
		strcopy(mode.servertypes, sizeof(mode.servertypes), value);
	}
	else if (section == Ini_Detect && StrEqual(key, "plugin"))
	{
		strcopy(mode.plugins, sizeof(mode.plugins), value);
	}
	else if (section == Ini_Detect && StrEqual(key, "map"))
	{
		strcopy(mode.maps, sizeof(mode.maps), value);
	}
	else if (section == Ini_Track && StrEqual(key, "sets"))
	{
		strcopy(mode.sets, sizeof(mode.sets), value);
	}
	else if (section != Ini_Track)   // the rest of [track] is for the website
	{
		Parse_Error("unknown key \"%s\"", key);
	}
}

static void Parse_ObjectiveKey(int objective, const char[] key, const char[] value)
{
	if (StrEqual(key, "class"))
	{
		g_hObjectives.Set(objective, StrEqual(value, "amount"), ModeObjective::amount);
	}
	else if (StrEqual(key, "event"))
	{
		Parse_Source(Source_Event, objective, value);
	}
	else if (StrEqual(key, "forward"))
	{
		Parse_Source(Source_Forward, objective, value);
	}
	else if (StrEqual(key, "command"))
	{
		Parse_Source(Source_Command, objective, value);
	}
	else if (!StrEqual(key, "label") && !StrEqual(key, "description") && !StrEqual(key, "player"))   // website only
	{
		Parse_Error("unknown key \"%s\"", key);
	}
}

/** "<name> who=... [target=...] [amount=...] [if=...]..." */
static void Parse_Source(SourceType type, int objective, const char[] value)
{
	ModeSource source;
	source.type = type;
	source.objective = objective;
	source.condFirst = g_hConditions.Length;
	int pos = 0;
	char token[128];
	List_Next(value, " ", pos, source.name, sizeof(source.name));
	bool ok = true;
	while (ok && List_Next(value, " ", pos, token, sizeof(token)))
	{
		if (strncmp(token, "who=", 4) == 0)
		{
			ok = Parse_Who(token[4], source.who);
		}
		else if (strncmp(token, "target=", 7) == 0)
		{
			ok = Parse_Who(token[7], source.target);
		}
		else if (strncmp(token, "amount=", 7) == 0)
		{
			strcopy(source.amount, sizeof(source.amount), token[7]);
		}
		else if (strncmp(token, "if=", 3) == 0)
		{
			ok = Parse_Condition(token[3]);
			source.condCount++;
		}
		else
		{
			ok = false;
		}
	}
	if (!ok || source.who.kind == Who_None)
	{
		Parse_Error("bad source: %s", ok ? "no who=" : token);
		return;
	}
	g_hSources.PushArray(source);
}

static bool Parse_Who(const char[] text, WhoSpec who)
{
	static const char kinds[][] = { "userid:", "client:", "bytes:", "team:" };   // order of WhoKind
	if (StrEqual(text, "all"))
	{
		who.kind = Who_All;
		return true;
	}
	for (int i = 0; i < sizeof(kinds); i++)
	{
		int length = strlen(kinds[i]);
		if (strncmp(text, kinds[i], length) == 0 && text[length] != '\0')
		{
			who.kind = view_as<WhoKind>(view_as<int>(Who_UserId) + i);
			strcopy(who.field, sizeof(who.field), text[length]);
			return true;
		}
	}
	return false;
}

/** "<field>=<value>", "!=", ">=" or "<=". */
static bool Parse_Condition(const char[] text)
{
	ModeCondition cond;
	int at = SplitString(text, "=", cond.field, sizeof(cond.field));
	if (at < 2)
	{
		return false;
	}
	strcopy(cond.value, sizeof(cond.value), text[at]);
	int last = at - 2;   // the character before "="
	switch (text[last])
	{
		case '!': cond.op = Cond_NotEqual;
		case '>': cond.op = Cond_AtLeast;
		case '<': cond.op = Cond_AtMost;
		default: last++;
	}
	if (last < sizeof(cond.field))
	{
		cond.field[last] = '\0';
	}
	g_hConditions.PushArray(cond);
	return cond.field[0] != '\0';
}
