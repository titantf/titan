// titan-mvm: reads a popfile for the custom files its mission names (mission-files.sp, titantf/titan#890): the
// popfiles it #bases, the wave bar icons (ClassIcon) and every file name in a line.

#define MISSION_FILES_LINE 2048

/** Queues the custom files a popfile names: models, materials, icons, sounds, particles, #base. */
void MissionFiles_ReadPopfile(const char[] path)
{
	if (!PopLines_Open(path))
	{
		MissionFiles_Missing(path);
		return;
	}
	char line[MISSION_FILES_LINE], key[64], value[PLATFORM_MAX_PATH], other[PLATFORM_MAX_PATH];
	while (PopLines_Next(line, sizeof(line)))
	{
		MissionFiles_Uncomment(line);
		TrimString(line);
		int next = BreakString(line, key, sizeof(key));
		value[0] = '\0';
		if (next != -1)
		{
			BreakString(line[next], value, sizeof(value));
		}
		if (StrEqual(key, "#base", false) && value[0] != '\0')
		{
			FormatEx(other, sizeof(other), "%s%s", POPULATION_PATH, value);
			MissionFiles_Queue(other, false);
		}
		else
		{
			if (StrContains(line, "ClassIcon", false) != -1)
			{
				MissionFiles_ScanIcons(line);
			}
			MissionFiles_ScanLine(line);
		}
	}
	PopLines_Close();
}

/** Every ClassIcon of a line: some missions write a whole robot on one line (titantf/titan#2257). */
void MissionFiles_ScanIcons(const char[] line)
{
	char word[PLATFORM_MAX_PATH], path[PLATFORM_MAX_PATH];
	bool icon;
	int at;
	while (MissionFiles_NextWord(line, at, word, sizeof(word)))
	{
		if (icon && word[0] != '\0')
		{
			FormatEx(path, sizeof(path), "materials/hud/leaderboard_class_%s.vmt", word);
			MissionFiles_Queue(path, false);
		}
		icon = !icon && StrEqual(word, "ClassIcon", false);
	}
}

/** The next word of a line as a popfile has them: in quotes, a brace or bare; false at the end. */
bool MissionFiles_NextWord(const char[] line, int &at, char[] word, int size)
{
	while (line[at] != '\0' && IsCharSpace(line[at]))
	{
		at++;
	}
	if (line[at] == '\0')
	{
		return false;
	}
	bool quoted = line[at] == '"';
	if (quoted)
	{
		at++;
	}
	int len;
	while (line[at] != '\0' && line[at] != '"')
	{
		bool brace = line[at] == '{' || line[at] == '}';
		if (!quoted && (IsCharSpace(line[at]) || (brace && len > 0)))
		{
			break;
		}
		if (len < size - 1)
		{
			word[len++] = line[at];
		}
		at++;
		if (!quoted && brace)
		{
			break;
		}
	}
	if (quoted && line[at] == '"')
	{
		at++;
	}
	word[len] = '\0';
	return true;
}
