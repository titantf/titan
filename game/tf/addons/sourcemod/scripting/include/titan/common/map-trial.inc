#if defined _titan_common_map_trial_included
	#endinput
#endif
#define _titan_common_map_trial_included

// A map on hold or a mission out of play that this one server may play again, for a watched trial
// (titantf/titan#1453). One map name per line in the file, `//` starts a comment. The file is made by
// hand on that server; no setup and no plugin update installs it, so every other server keeps the hold.
#define TITAN_MAP_TRIAL_PATH "configs/titan-map-trial.txt"

/** True for a map on trial here, and for the name of one of its missions (`<map>_...`). */
stock bool Titan_OnMapTrial(const char[] name)
{
	char path[PLATFORM_MAX_PATH], line[PLATFORM_MAX_PATH * 2];
	BuildPath(Path_SM, path, sizeof(path), TITAN_MAP_TRIAL_PATH);
	File file = OpenFile(path, "r");
	if (file == null)
	{
		return false;
	}
	bool found = false;
	while (!found && file.ReadLine(line, sizeof(line)))
	{
		int comment = StrContains(line, "//");
		if (comment != -1)
		{
			line[comment] = '\0';
		}
		TrimString(line);
		int len = strlen(line);
		found = len > 0 && strncmp(name, line, len, false) == 0 && (name[len] == '\0' || name[len] == '_');
	}
	delete file;
	return found;
}
