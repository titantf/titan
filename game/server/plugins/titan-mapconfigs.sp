// titan-mapconfigs: the old Hub multi-gamemode loader, self-contained.
// Based on myst's "Map Configs" 1.0 (Plugins/_inactive/mapconfigs.sp).
// On every map: exec sourcemod/map-cfg/unload_gamemodes.cfg, then every
// cfg/sourcemod/map-cfg/**/<prefix>.cfg whose file name is a prefix of the map,
// in path order. The cfgs load gamemode plugins from plugins/disabled/<mode>/.
// A match is left out when a longer match from another folder starts by unloading
// every mode (exec unload_gamemodes.cfg): what it loads would go again in the same
// tick, and that load and unload crashed the server on vsh_dr_ maps (titantf/titan#708).
// A plugin that adds files to the download list when a map starts must go before that: unload_gamemodes.cfg
// runs after it, so its files were also sent on the next map. unload_downloads.cfg names those plugins and
// runs when the level is about to change (titantf/titan#4882).
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>

#define CONFIG_DIR "cfg/sourcemod/map-cfg"
#define EARLY_CONFIG "unload_downloads.cfg"

public Plugin myinfo = {
	name = "titan-mapconfigs",
	author = "myst, Titan",
	description = "Per-map gamemode configs (old Hub loader)",
	version = TITAN_VERSION,
	url = "https://titan.tf"
};

public void OnPluginStart()
{
	// Votes, the end of a map and admins all change the map with this server command.
	AddCommandListener(Listen_Changelevel, "changelevel");
}

// The command only asks for the change, the map ends after the command buffer: the config still runs on this map.
public Action Listen_Changelevel(int client, const char[] command, int argc)
{
	char map[PLATFORM_MAX_PATH];
	if (client != 0 || argc < 1)
		return Plugin_Continue;
	GetCmdArg(1, map, sizeof(map));
	// Not a map on this server: the change fails or waits for a download, and this map goes on.
	// The MvM servers have no such config.
	if (IsMapValid(map) && FileExists(CONFIG_DIR ... "/" ... EARLY_CONFIG))
		ServerCommand("exec sourcemod/map-cfg/%s", EARLY_CONFIG);
	return Plugin_Continue;
}

public void OnAutoConfigsBuffered()
{
	char map[PLATFORM_MAX_PATH], display[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (GetMapDisplayName(map, display, sizeof(display)))
		strcopy(map, sizeof(map), display);
	int sep = FindCharInString(map, '/', true);
	if (sep != -1)
		strcopy(map, sizeof(map), map[sep + 1]);

	ArrayList found = new ArrayList(PLATFORM_MAX_PATH);
	Collect(CONFIG_DIR, map, found);
	found.Sort(Sort_Ascending, Sort_String);

	ServerCommand("exec sourcemod/map-cfg/unload_gamemodes.cfg");
	char path[PLATFORM_MAX_PATH];
	for (int i = 0; i < found.Length; i++) {
		found.GetString(i, path, sizeof(path));
		ReplaceStringEx(path, sizeof(path), "cfg/", "");
		if (Overridden(found, i)) {
			LogMessage("[Map Configs] Skipping %s: a longer config resets the modes", path);
			continue;
		}
		LogMessage("[Map Configs] Executing map specific config: %s", path);
		ServerCommand("exec %s", path);
	}
	if (!found.Length)
		LogMessage("[Map Configs] No map specific config for %s", map);
	delete found;
}

void Collect(const char[] dir, const char[] map, ArrayList out)
{
	DirectoryListing list = OpenDirectory(dir);
	if (list == null)
		return;
	char name[PLATFORM_MAX_PATH], full[PLATFORM_MAX_PATH];
	FileType type;
	while (list.GetNext(name, sizeof(name), type)) {
		if (name[0] == '.')
			continue;
		FormatEx(full, sizeof(full), "%s/%s", dir, name);
		if (type == FileType_Directory) {
			Collect(full, map, out);
			continue;
		}
		int len = strlen(name);
		if (type != FileType_File || len <= 4 || !StrEqual(name[len - 4], ".cfg", false))
			continue;
		name[len - 4] = '\0';
		// load_base / unload_* are helpers, never map prefixes
		if (StrContains(name, "load_") != -1)
			continue;
		if (strncmp(map, name, len - 4, false) == 0)
			out.PushString(full);
	}
	delete list;
}

// True when another match, longer and from another folder, starts with unload_gamemodes.cfg.
bool Overridden(ArrayList found, int i)
{
	char a[PLATFORM_MAX_PATH], b[PLATFORM_MAX_PATH];
	found.GetString(i, a, sizeof(a));
	int dirA = FindCharInString(a, '/', true);
	int nameA = strlen(a) - dirA;
	for (int j = 0; j < found.Length; j++) {
		if (j == i)
			continue;
		found.GetString(j, b, sizeof(b));
		int dirB = FindCharInString(b, '/', true);
		if (strlen(b) - dirB <= nameA)
			continue;
		if (dirA == dirB && strncmp(a, b, dirA, false) == 0)
			continue;
		if (ResetsModes(b))
			return true;
	}
	return false;
}

// The first command of a config, comments and blank lines skipped.
bool ResetsModes(const char[] path)
{
	File file = OpenFile(path, "r");
	if (file == null)
		return false;
	char line[PLATFORM_MAX_PATH];
	bool resets = false;
	while (file.ReadLine(line, sizeof(line))) {
		TrimString(line);
		if (!line[0] || (line[0] == '/' && line[1] == '/'))
			continue;
		resets = StrEqual(line, "exec sourcemod/map-cfg/unload_gamemodes.cfg", false);
		break;
	}
	delete file;
	return resets;
}
