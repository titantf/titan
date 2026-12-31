// titan-mapfetch: Workshop maps by name (titantf/titan#719; included by ../titan-mapfetch.sp).
//
// Workshop maps are never on the titan FastDL, so they keep updating: the game itself downloads
// them from the Steam Workshop by id ("workshop/<id>") and keeps them up to date. UMC's map list
// (tf/umc_mapcycle.txt) has them as "workshop_<id>" with the map's name as "display"; a group in
// brackets after the name, as in "gg_hydro_v18 (Gun Game VScript)", is not part of it. A Workshop
// map the server already downloaded also answers to the name of its file in
// steamapps/workshop/content/440/<id>/, which is newer when the author renamed the map.
//
// A command that names such a map (changelevel, sm_map, sm_setnextmap, sm_votemap, sm_nominate)
// runs again with the id instead, in any letter case: "workshop/<id>", which the game downloads
// first when it is missing, and "workshop_<id>" for sm_nominate, as UMC's own list spells it.
// "workshop_<id>" given to the other commands becomes "workshop/<id>" too. sm_fetchmap downloads a
// Workshop map without a map change. The rest of the plugin never sees a Workshop name, and the
// FastDL helper is never asked for one. A map on disk under exactly that name keeps going first.
//
// The first download after a server start freezes the game for about 0.6 s: Steam writes two reports of itself
// then, and only then (titantf/titan#5205). So one map that is here already is asked for again right after the
// start, or later at the first moment nobody is on. Players then never meet that freeze.
//
// A map change to a Workshop map that is not here waits for its download: workshop-change.sp.
//
// sm_workshopmaps [part of a name] lists the names this server knows, with their ids.

#define WORKSHOP_CYCLE "umc_mapcycle.txt"
#define WORKSHOP_DIR "../steamapps/workshop/content/440"
#define WORKSHOP_ID_LEN 24
#define WORKSHOP_RELOAD 10   // seconds a read of the list is reused
#define WORKSHOP_WAIT 300    // seconds sm_fetchmap waits for a Workshop download
#define WORKSHOP_FIRST 5.0   // seconds between two looks whether the first download can be done now

StringMap g_hWorkshop;       // lower-case map name -> Workshop id
int g_iWorkshopRead;         // GetTime() of the last read (0 = never)
int g_iWorkshopListed;       // names from UMC's map list
int g_iWorkshopFiles;        // names from downloaded files

void Workshop_Start()
{
	g_hWorkshop = new StringMap();
	RegAdminCmd("sm_workshopmaps", Command_WorkshopMaps, ADMFLAG_CHANGEMAP, "sm_workshopmaps [part of a name]: Workshop maps this server knows by name, with their ids");
	CreateTimer(WORKSHOP_FIRST, Timer_WorkshopFirst, _, TIMER_REPEAT);
}

// The first download, while nobody is on. The first look comes 5 s after the map is up; the server signs in to Steam
// before that. sv_registration_successful cannot tell: it stays 0 on a server that is signed in.
// A plugin that was loaded again does it once more: that is short.
public Action Timer_WorkshopFirst(Handle timer)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientConnected(i) && !IsFakeClient(i))
		{
			return Plugin_Continue;
		}
	}
	char id[WORKSHOP_ID_LEN];
	if (Workshop_AnyFile(id, sizeof(id)))
	{
		PrintToServer("[titan-mapfetch] first Workshop download, while nobody is on: workshop/%s", id);
		ServerCommand("tf_workshop_map_sync %s", id);
	}
	return Plugin_Stop;
}

// A Workshop map that is on disk: false when there is none.
static bool Workshop_AnyFile(char[] id, int maxlen)
{
	DirectoryListing ids = OpenDirectory(WORKSHOP_DIR);
	if (ids == null)
	{
		return false;
	}
	char name[MAP_LEN];
	FileType type;
	bool found = false;
	while (!found && ids.GetNext(id, maxlen, type))
	{
		found = type == FileType_Directory && Workshop_File(id, name, sizeof(name));
	}
	delete ids;
	return found;
}

static bool Workshop_Digits(const char[] text)
{
	int len = strlen(text);
	if (len == 0 || len >= WORKSHOP_ID_LEN)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		if (!IsCharNumeric(text[i]))
		{
			return false;
		}
	}
	return true;
}

// "workshop_<id>" or "workshop/<id>", any letter case: id gets the digits.
bool Workshop_IdOf(const char[] map, char[] id, int maxlen)
{
	if (strncmp(map, "workshop", 8, false) != 0 || (map[8] != '_' && map[8] != '/') || !Workshop_Digits(map[9]))
	{
		return false;
	}
	strcopy(id, maxlen, map[9]);
	return true;
}

// A map name as UMC's "display" gives it: the group in brackets cut off, trimmed, lower case.
// False when what is left is not a map name.
static bool Workshop_Name(const char[] display, char[] name, int maxlen)
{
	strcopy(name, maxlen, display);
	int cut = FindCharInString(name, '(');
	if (cut != -1)
	{
		name[cut] = '\0';
	}
	TrimString(name);
	for (int i = 0; name[i] != '\0'; i++)
	{
		name[i] = CharToLower(name[i]);
	}
	return ValidName(name);
}

static void Workshop_Add(const char[] name, const char[] id)
{
	char had[WORKSHOP_ID_LEN];
	if (g_hWorkshop.GetString(name, had, sizeof(had)) && !StrEqual(had, id))
	{
		LogError("Workshop map %s has two ids, %s and %s: %s is used", name, had, id, had);
		return;
	}
	g_hWorkshop.SetString(name, id);
}

// UMC's map list, then the downloaded files. Read again at most every WORKSHOP_RELOAD seconds, so
// a changed list (setup.sh, the map guard) or a new download counts without a map change.
static void Workshop_Load()
{
	int now = GetTime();
	if (g_iWorkshopRead != 0 && now - g_iWorkshopRead < WORKSHOP_RELOAD)
	{
		return;
	}
	g_iWorkshopRead = now;
	g_hWorkshop.Clear();
	g_iWorkshopListed = 0;
	g_iWorkshopFiles = 0;
	char key[MAP_LEN], id[WORKSHOP_ID_LEN], display[128], name[MAP_LEN];
	KeyValues kv = new KeyValues("umc_mapcycle");
	if (FileExists(WORKSHOP_CYCLE) && kv.ImportFromFile(WORKSHOP_CYCLE) && kv.GotoFirstSubKey())
	{
		do // map groups
		{
			if (!kv.GotoFirstSubKey())
			{
				continue;
			}
			do // maps
			{
				kv.GetSectionName(key, sizeof(key));
				kv.GetString("display", display, sizeof(display));
				if (Workshop_IdOf(key, id, sizeof(id)) && Workshop_Name(display, name, sizeof(name)))
				{
					Workshop_Add(name, id);
					g_iWorkshopListed++;
				}
			}
			while (kv.GotoNextKey());
			kv.GoBack();
		}
		while (kv.GotoNextKey());
	}
	delete kv;
	DirectoryListing ids = OpenDirectory(WORKSHOP_DIR);
	if (ids == null)
	{
		return;
	}
	FileType type;
	while (ids.GetNext(id, sizeof(id), type))
	{
		if (type == FileType_Directory && Workshop_File(id, name, sizeof(name)))
		{
			Workshop_Add(name, id);
			g_iWorkshopFiles++;
		}
	}
	delete ids;
}

// The downloaded map of a Workshop id: true and its lower-case name when its .bsp is there.
bool Workshop_File(const char[] id, char[] name, int maxlen)
{
	char dir[PLATFORM_MAX_PATH], file[PLATFORM_MAX_PATH];
	if (!Workshop_Digits(id))
	{
		return false;
	}
	FormatEx(dir, sizeof(dir), "%s/%s", WORKSHOP_DIR, id);
	DirectoryListing files = OpenDirectory(dir);
	if (files == null)
	{
		return false;
	}
	FileType type;
	bool found = false;
	while (!found && files.GetNext(file, sizeof(file), type))
	{
		int len = strlen(file);
		if (type == FileType_File && len > 4 && StrEqual(file[len - 4], ".bsp", false))
		{
			file[len - 4] = '\0';
			found = Workshop_Name(file, name, maxlen);
		}
	}
	delete files;
	return found;
}

// The Workshop id of a map name, any letter case, with or without a group suffix such as
// "gg_hydro_v18 (Gun Game VScript)"; false for a map on disk under exactly that name.
bool Workshop_Find(const char[] map, char[] id, int maxlen)
{
	char name[MAP_LEN], found[PLATFORM_MAX_PATH];
	if (!Workshop_Name(map, name, sizeof(name)))
	{
		return false;
	}
	Workshop_Load();
	return g_hWorkshop.GetString(name, id, maxlen) && FindMap(name, found, sizeof(found)) != FindMap_Found;
}

// True for a Workshop id or a Workshop map's name: never a job for the FastDL helper.
bool Workshop_Known(const char[] map)
{
	char id[WORKSHOP_ID_LEN];
	return Workshop_IdOf(map, id, sizeof(id)) || Workshop_Find(map, id, sizeof(id));
}

static bool Workshop_Opens(int arg)
{
	char text[4];
	GetCmdArg(arg, text, sizeof(text));
	return text[0] == '(';
}

static bool Workshop_Closes(int arg)
{
	char text[MAP_LEN];
	int len = GetCmdArg(arg, text, sizeof(text));
	return len > 0 && text[len - 1] == ')';
}

// The command being run names Workshop maps: run it again with their ids. True when it did; the
// caller stops the original then.
bool Workshop_Redirect(int client, const char[] command, int argc)
{
	if (argc < 1)
	{
		return false;
	}
	bool nominate = StrEqual(command, "sm_nominate", false);
	bool changed = false;
	char line[CMD_LEN], arg[MAP_LEN], use[MAP_LEN], file[MAP_LEN], id[WORKSHOP_ID_LEN];
	strcopy(line, sizeof(line), command);
	for (int i = 1; i <= argc; i++)
	{
		GetCmdArg(i, arg, sizeof(arg));
		strcopy(use, sizeof(use), arg);
		if (Workshop_IdOf(arg, id, sizeof(id)) || Workshop_Find(arg, id, sizeof(id)))
		{
			FormatEx(use, sizeof(use), nominate ? "workshop_%s" : "workshop/%s", id);
			if (StrEqual(command, "sm_setnextmap", false) && !Workshop_File(id, file, sizeof(file)))
			{
				ServerCommand("tf_workshop_map_sync %s", id); // now, so the map change does not wait for it
			}
			// A group suffix typed after the name, "( Gun Game VScript )", is not a map: drop it.
			if (i < argc && Workshop_Opens(i + 1))
			{
				changed = true;
				i++;
				while (i < argc && !Workshop_Closes(i))
				{
					i++;
				}
			}
		}
		changed = changed || !StrEqual(use, arg);
		StrCat(line, sizeof(line), " ");
		StrCat(line, sizeof(line), use);
	}
	if (!changed)
	{
		return false;
	}
	PrintToServer("[titan-mapfetch] Workshop map: %s", line);
	if (client > 0)
	{
		FakeClientCommand(client, "%s", line);
	}
	else
	{
		ServerCommand("%s", line);
	}
	return true;
}

// sm_fetchmap for a Workshop map: the game downloads it (tf_workshop_map_sync) and the requester
// hears when it is there. False when map is not a Workshop map.
bool Workshop_Fetch(int client, const char[] map)
{
	char id[WORKSHOP_ID_LEN], name[MAP_LEN];
	if (!Workshop_IdOf(map, id, sizeof(id)) && !Workshop_Find(map, id, sizeof(id)))
	{
		return false;
	}
	if (Workshop_File(id, name, sizeof(name)))
	{
		ReplyToCommand(client, "%s%s is already on the server (workshop/%s).", TITAN_TAG_PLAIN, name, id);
		return true;
	}
	ServerCommand("tf_workshop_map_sync %s", id);
	ReplyToCommand(client, "%sDownloading %s from the Steam Workshop (workshop/%s)...", TITAN_TAG_PLAIN, map, id);
	PrintToServer("[titan-mapfetch] Workshop download: %s = workshop/%s", map, id);
	DataPack pack;
	CreateDataTimer(5.0, Timer_WorkshopFetch, pack, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteCell(client > 0 ? GetClientUserId(client) : 0);
	pack.WriteFloat(GetEngineTime());
	pack.WriteString(id);
	return true;
}

public Action Timer_WorkshopFetch(Handle timer, DataPack pack)
{
	pack.Reset();
	int userid = pack.ReadCell();
	float since = pack.ReadFloat();
	char id[WORKSHOP_ID_LEN], name[MAP_LEN], text[192];
	pack.ReadString(id, sizeof(id));
	if (Workshop_File(id, name, sizeof(name)))
	{
		FormatEx(text, sizeof(text), "Map %s is ready (workshop/%s).", name, id);
		Tell(userid, text);
		return Plugin_Stop;
	}
	if (GetEngineTime() - since < WORKSHOP_WAIT)
	{
		return Plugin_Continue;
	}
	FormatEx(text, sizeof(text), "workshop/%s is still not here after %d s. The game keeps trying; a map change to it waits for the download.", id, WORKSHOP_WAIT);
	Tell(userid, text);
	return Plugin_Stop;
}

public Action Command_WorkshopMaps(int client, int args)
{
	char part[MAP_LEN], name[MAP_LEN], id[WORKSHOP_ID_LEN];
	if (args >= 1)
	{
		GetCmdArg(1, part, sizeof(part));
	}
	g_iWorkshopRead = 0; // read now
	Workshop_Load();
	StringMapSnapshot names = g_hWorkshop.Snapshot();
	ArrayList sorted = new ArrayList(ByteCountToCells(MAP_LEN));
	for (int i = 0; i < names.Length; i++)
	{
		names.GetKey(i, name, sizeof(name));
		if (part[0] == '\0' || StrContains(name, part, false) != -1)
		{
			sorted.PushString(name);
		}
	}
	delete names;
	sorted.Sort(Sort_Ascending, Sort_String);
	for (int i = 0; i < sorted.Length; i++)
	{
		sorted.GetString(i, name, sizeof(name));
		g_hWorkshop.GetString(name, id, sizeof(id));
		PrintToConsole(client, "%s workshop/%s", name, id);
	}
	ReplyToCommand(client, "%s%d Workshop maps by name (%d entries in the map list, %d downloaded files); the list is in the console.", TITAN_TAG_PLAIN, sorted.Length, g_iWorkshopListed, g_iWorkshopFiles);
	delete sorted;
	return Plugin_Handled;
}
