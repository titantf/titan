// titan-mvm: the file of a mission that calls itself something else (#1981). Some community missions
// write a title over the mission's file name once they run, like "Int Low Carbon Steal", and nothing
// can read the mission then: no star times, and its records go to a mission of that name. Pure part,
// used by mission-title.sp and by tests/test-titan-mvm-title.sp on its own. Needs <sourcemod>.

#include "popfile-lines.sp"

#define TITLE_PROP "m_iszMvMPopfileName"

/** True for a title, false for a file like "scripts/population/mvm_bigrock.pop" and for no name. */
bool Title_Is(const char[] name)
{
	int len = strlen(name);
	return len > 0 && FindCharInString(name, '/') == -1 && (len < 4 || !StrEqual(name[len - 4], ".pop", false));
}

/** True when this line of a mission file gives the mission that title. */
bool Title_InLine(const char[] line, const char[] title)
{
	int at = StrContains(line, TITLE_PROP, false);
	if (at == -1)
	{
		return false;
	}
	char quoted[PLATFORM_MAX_PATH];
	FormatEx(quoted, sizeof(quoted), "`%s`", title);
	return StrContains(line[at], quoted) != -1;
}

/** True when a mission file is one of `map`: "mvm_a.pop" and "mvm_a_adv_b.pop" are of mvm_a, "mvm_ab.pop" is not. */
bool Title_OfMap(const char[] file, const char[] map)
{
	int len = strlen(file), mapLen = strlen(map);
	return mapLen > 0 && len > 4 && StrContains(file, map, false) == 0 && (file[mapLen] == '_' || file[mapLen] == '.')
		&& StrEqual(file[len - 4], ".pop", false);
}

/** Finds the map's mission in `folder` (with its last slash) that gives itself `title`. "" and false without one. */
bool Title_Find(const char[] folder, const char[] map, const char[] title, char[] path, int maxlen)
{
	path[0] = '\0';
	DirectoryListing dir = DirExists(folder, true) ? OpenDirectory(folder, true) : null;
	if (dir == null)
	{
		return false;
	}
	char name[PLATFORM_MAX_PATH], line[1024];
	FileType type;
	bool found = false;
	while (!found && dir.GetNext(name, sizeof(name), type))
	{
		if (type != FileType_File || !Title_OfMap(name, map))
		{
			continue;
		}
		FormatEx(path, maxlen, "%s%s", folder, name);
		PopLines_Open(path);
		while (!found && PopLines_Next(line, sizeof(line)))
		{
			found = Title_InLine(line, title);
		}
		PopLines_Close();
	}
	delete dir;
	if (!found)
	{
		path[0] = '\0';
	}
	return found;
}
