// The weapon lists of titan.tf's Balance Workshop (titantf/titan#1706), over the config files of tf2x1000 and
// tf2x10. Both plugins include this file.
//
// Staff accept a change on the website, which makes a new version of the list. The server asks for the newest
// version once a map, a few seconds in, so a change is in use from the next map change on. The answer is kept in
// data/balance_<list>.json: that copy is put over the config file whenever the file is read, also while the
// website cannot be reached. Version 0 is "nobody changed the list": the config file alone.
//
// titan-api and the JSON extension are optional: without them the config files are the lists, as before.
//
// A plugin plays up to two lists: its default one, and one on top of it for a mode (normal x1000 maps, Mann vs.
// Machine, Freak Fortress). A weapon in the top list does not use the default one. Before the include the plugin defines
//   BALANCE_DEFAULT       the website's name of its default list
//   BALANCE_TOP           the website's name of the list on top
//   BALANCE_TOP_FILE      the config file of that list, as LoadFileIntoTrie and the item names know it
//   BALANCE_OTHER         optional, with BALANCE_OTHER_FILE: a second list for on top, for another mode (titantf/titan#1924)
// and it has two functions:
//   bool Balance_Plays(int slot)     whether this map uses the list
//   void Balance_ReadFile(int slot)  reads its config file again
// and it creates balanceShown, the setting that tells other plugins what is in use: "x1000:3 x1000-mvm:5"
// (titan-mvm sends it with every run, #1845).

#if defined BALANCE_OTHER
#define BALANCE_SLOTS      3     // 0 the default list, 1 and 2 the ones for on top of it
#else
#define BALANCE_SLOTS      2     // 0 the default list, 1 the one on top of it
#endif
#define BALANCE_ASK_AFTER  5.0   // seconds after the config file is read: the map's settings are in by then
#define BALANCE_ASK_UNTIL  120.0 // later in a map no new list comes in: players would have two lists at once
#define BALANCE_CHAT_AFTER 45.0  // most players are back from the map change
#define BALANCE_ATTRIBUTES 16    // of one weapon, as the website allows
#define BALANCE_CHAT_NAMES 3

#if defined BALANCE_OTHER
char balanceLists[BALANCE_SLOTS][] = {BALANCE_DEFAULT, BALANCE_TOP, BALANCE_OTHER};
char balanceFiles[BALANCE_SLOTS][] = {"default", BALANCE_TOP_FILE, BALANCE_OTHER_FILE};
#else
char balanceLists[BALANCE_SLOTS][] = {BALANCE_DEFAULT, BALANCE_TOP};
char balanceFiles[BALANCE_SLOTS][] = {"default", BALANCE_TOP_FILE};
#endif

bool balanceApplying[BALANCE_SLOTS]; // the saved copy goes in on the next frame
bool balanceAsking[BALANCE_SLOTS];   // a question is planned or on its way
bool balanceAnswered[BALANCE_SLOTS]; // this map's answer is in
int balanceVersion[BALANCE_SLOTS];   // the version in use, 0 the config file
ConVar balanceShown;

/** Without these the plugin still loads on a server that has no JSON extension. */
void Balance_MarkOptional()
{
	MarkNativeAsOptional("JSON.ToFile");
	MarkNativeAsOptional("JSONObject.JSONObject");
	MarkNativeAsOptional("JSONObject.FromFile");
	MarkNativeAsOptional("JSONObject.Get");
	MarkNativeAsOptional("JSONObject.GetInt");
	MarkNativeAsOptional("JSONObject.GetString");
	MarkNativeAsOptional("JSONObject.HasKey");
	MarkNativeAsOptional("JSONObject.SetInt");
	MarkNativeAsOptional("JSONArray.Get");
	MarkNativeAsOptional("JSONArray.GetString");
	MarkNativeAsOptional("JSONArray.Length.get");
}

bool Balance_HasJson()
{
	return GetFeatureStatus(FeatureType_Native, "JSONObject.FromFile") == FeatureStatus_Available;
}

/** A config file was read (again): the saved copy goes over it, and titan.tf is asked once a map. */
void Balance_FileRead(const char[] file)
{
	for(int slot = 0; slot < BALANCE_SLOTS; slot++)
	{
		if(StrEqual(file, balanceFiles[slot]) && Balance_HasJson())
		{
			balanceVersion[slot] = 0;
			if(!balanceApplying[slot])
			{
				balanceApplying[slot] = true;
				RequestFrame(Balance_ApplySaved, slot); // in a call of its own: a broken copy stops only that
			}
			Balance_Plan(slot, BALANCE_ASK_AFTER);
		}
	}
}

/** Tells the other plugins which lists are in use, and in which version. */
void Balance_Show()
{
	char text[96];
	for(int slot = 0; slot < BALANCE_SLOTS; slot++)
	{
		if(Balance_Plays(slot))
		{
			Format(text, sizeof(text), "%s%s%s:%d", text, text[0] ? " " : "", balanceLists[slot], balanceVersion[slot]);
		}
	}
	balanceShown.SetString(text);
}

void Balance_Plan(int slot, float seconds)
{
	if(!balanceAsking[slot] && !balanceAnswered[slot])
	{
		balanceAsking[slot] = true;
		CreateTimer(seconds, Balance_Ask, slot, TIMER_FLAG_NO_MAPCHANGE);
	}
}

void Balance_MapEnd()
{
	for(int slot = 0; slot < BALANCE_SLOTS; slot++)
	{
		balanceAsking[slot] = false;
		balanceAnswered[slot] = false;
	}
}

/** titan-api starts later than this plugin, or the website was away for a moment. */
public void TitanAPI_OnReady()
{
	Balance_Retry();
}

public void TitanAPI_OnStateChanged(TitanApiState oldState, TitanApiState newState)
{
	if(newState == TitanApi_Online)
	{
		Balance_Retry();
	}
}

void Balance_Retry()
{
	for(int slot = 0; slot < BALANCE_SLOTS; slot++)
	{
		if(itemInfoTrie != null && Balance_HasJson() && Balance_Plays(slot))
		{
			Balance_Plan(slot, 1.0);
		}
	}
}

public Action Balance_Ask(Handle timer, int slot)
{
	balanceAsking[slot] = false;
	if(GetGameTime() > BALANCE_ASK_UNTIL || !Balance_Plays(slot) || !LibraryExists(TITAN_API_LIBRARY)
		|| GetFeatureStatus(FeatureType_Native, "TitanAPI_Get") != FeatureStatus_Available)
	{
		return Plugin_Stop;
	}

	balanceAsking[slot] = true;
	char path[48];
	Format(path, sizeof(path), "/balance/%s", balanceLists[slot]);
	StringMap query = null;
	for(int top = 1; slot == 0 && query == null && top < BALANCE_SLOTS; top++)
	{
		if(Balance_Plays(top))
		{
			// Its chat line leaves out the weapons that play by the list on top.
			query = new StringMap();
			query.SetString("over", balanceLists[top]);
		}
	}
	TitanAPI_Get(path, query, Balance_OnList, slot);
	delete query;
	return Plugin_Stop;
}

public void Balance_OnList(int httpStatus, JSON body, const char[] error, int slot)
{
	balanceAsking[slot] = false;
	if(httpStatus != 200 || body == null)
	{
		LogMessage("%s list: no answer from titan.tf (%d %s), the last one stays", balanceLists[slot], httpStatus, error);
		return;
	}
	if(GetGameTime() > BALANCE_ASK_UNTIL || !Balance_Plays(slot))
	{
		return;
	}

	balanceAnswered[slot] = true;
	JSONObject list = view_as<JSONObject>(body);
	int version = list.GetInt("version");
	if(version == 0)
	{
		Balance_Forget(slot);
		LogMessage("%s list: version 0, the config file", balanceLists[slot]);
	}
	else
	{
		Balance_Save(slot, list);
		LogMessage("%s list: version %d from titan.tf, %d weapon keys", balanceLists[slot], version, Balance_Apply(slot, list));
	}

	balanceVersion[slot] = version;
	Balance_Show();
	Balance_Report(slot, version);
	Balance_PlanChat(list);
}

/** Tells the website which version is in use here. */
void Balance_Report(int slot, int version)
{
	if(GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		return;
	}

	char path[48];
	Format(path, sizeof(path), "/balance/%s/loaded", balanceLists[slot]);
	JSONObject report = new JSONObject();
	report.SetInt("version", version);
	TitanAPI_Post(path, report, Balance_OnReported, slot);
	delete report;
}

public void Balance_OnReported(int httpStatus, JSON body, const char[] error, int slot)
{
	if(httpStatus != 200)
	{
		LogMessage("%s list: titan.tf did not take the report (%d %s)", balanceLists[slot], httpStatus, error);
	}
}

/******************************************************************

The saved copy

******************************************************************/

void Balance_Path(int slot, char[] path, int length)
{
	BuildPath(Path_SM, path, length, "data/balance_%s.json", balanceLists[slot]);
}

/** Written beside the old copy first, so a server that stops halfway keeps a whole file. */
void Balance_Save(int slot, JSONObject list)
{
	char path[PLATFORM_MAX_PATH], fresh[PLATFORM_MAX_PATH];
	Balance_Path(slot, path, sizeof(path));
	Format(fresh, sizeof(fresh), "%s.new", path);
	if(!list.ToFile(fresh) || !RenameFile(path, fresh))
	{
		LogError("%s list: could not write %s", balanceLists[slot], path);
	}
}

/** Back to the config file: the copy goes away and the file is read again. */
void Balance_Forget(int slot)
{
	char path[PLATFORM_MAX_PATH];
	Balance_Path(slot, path, sizeof(path));
	if(FileExists(path))
	{
		DeleteFile(path);
		Balance_ReadFile(slot);
	}
}

public void Balance_ApplySaved(int slot)
{
	balanceApplying[slot] = false;
	char path[PLATFORM_MAX_PATH];
	Balance_Path(slot, path, sizeof(path));
	Balance_Show(); // also when no copy is there: the config file is version 0
	if(!Balance_Plays(slot) || !FileExists(path))
	{
		return;
	}

	JSONObject list = JSONObject.FromFile(path);
	if(list == null)
	{
		return;
	}
	int version = list.GetInt("version");
	int keys = Balance_Apply(slot, list);
	delete list;
	balanceVersion[slot] = version;
	Balance_Show();
	LogMessage("%s list: version %d from the saved copy, %d weapon keys", balanceLists[slot], version, keys);
}

/******************************************************************

The list in memory

******************************************************************/

/** Puts every weapon of the list over the config file's; returns the item ids and classes it did. */
int Balance_Apply(int slot, JSONObject list)
{
	if(!list.HasKey("weapons"))
	{
		return 0;
	}

	int done;
	JSONArray weapons = view_as<JSONArray>(list.Get("weapons"));
	for(int i = 0; i < weapons.Length; i++)
	{
		JSONObject weapon = view_as<JSONObject>(weapons.Get(i));
		done += Balance_ApplyWeapon(slot, weapon);
		delete weapon;
	}
	delete weapons;
	return done;
}

int Balance_ApplyWeapon(int slot, JSONObject weapon)
{
	char names[BALANCE_ATTRIBUTES][64];
	char values[BALANCE_ATTRIBUTES][8]; // ApplyItemStats reads eight characters
	JSONArray attributes = view_as<JSONArray>(weapon.Get("attributes"));
	int count = attributes.Length;
	if(count > BALANCE_ATTRIBUTES)
	{
		count = BALANCE_ATTRIBUTES;
	}
	for(int i = 0; i < count; i++)
	{
		JSONObject attribute = view_as<JSONObject>(attributes.Get(i));
		attribute.GetString("name", names[i], sizeof(names[]));
		attribute.GetString("value", values[i], sizeof(values[]));
		delete attribute;
	}
	delete attributes;

	JSONArray keys = view_as<JSONArray>(weapon.Get("keys"));
	int done = keys.Length;
	char key[64], entry[64];
	for(int k = 0; k < done; k++)
	{
		keys.GetString(k, key, sizeof(key));
		for(int i = 0; i < count; i++)
		{
			Format(entry, sizeof(entry), "%s__%s_%i_name", balanceFiles[slot], key, i);
			itemInfoTrie.SetString(entry, names[i]);
			Format(entry, sizeof(entry), "%s__%s_%i_val", balanceFiles[slot], key, i);
			itemInfoTrie.SetString(entry, values[i]);
		}
		Format(entry, sizeof(entry), "%s__%s_size", balanceFiles[slot], key);
		itemInfoTrie.SetValue(entry, count);
	}
	delete keys;
	return done;
}

/******************************************************************

The chat line

******************************************************************/

/** One line for everyone when this map plays with other values than the last one. */
void Balance_PlanChat(JSONObject list)
{
	if(!list.HasKey("changed"))
	{
		return;
	}

	JSONArray changed = view_as<JSONArray>(list.Get("changed"));
	int count = changed.Length;
	char names[160], name[64];
	for(int i = 0; i < count && i < BALANCE_CHAT_NAMES; i++)
	{
		changed.GetString(i, name, sizeof(name));
		Format(names, sizeof(names), "%s%s%s", names, i ? ", " : "", name);
	}
	delete changed;
	if(count == 0)
	{
		return;
	}

	if(count > BALANCE_CHAT_NAMES)
	{
		Format(names, sizeof(names), "%s and %d more", names, count - BALANCE_CHAT_NAMES);
	}
	TitanAPI_SanitizeRemoteText(names, sizeof(names));
	DataPack pack;
	CreateDataTimer(BALANCE_CHAT_AFTER, Balance_Chat, pack, TIMER_FLAG_NO_MAPCHANGE);
	pack.WriteString(names);
}

public Action Balance_Chat(Handle timer, DataPack pack)
{
	char names[160];
	pack.Reset();
	pack.ReadString(names, sizeof(names));
	PrintToChatAll(TITAN_PLAIN ... "New weapon stats: %s. Type !news to see them.", names);
	return Plugin_Stop;
}
