// titan-mvm: what the mission menu shows for each mission of the current map:
// a readable name, the difficulty and the number of waves (#683). TF2's own
// missions have the name TF2 shows; a community mission's name and difficulty
// come from its file name (mvm_alps_int_siege_of_the_week → "Siege Of The
// Week", Intermediate). The waves are counted in the popfile itself, the way
// TF2's scoreboard counts them (one per "Wave" block): a 41-wave challenge
// really is "Wave n/41" in game. A survival or endless mission is one long
// wave, so the menu says "Survival" or "Endless" there instead of "1 wave"
// (#1310). A popfile with no wave at all (a templates file) is no mission.
// A mission made on titan.tf shows the name staff gave it and its maker (#1488).

#define MISSION_WAVES    0 // a mission of `waves` waves
#define MISSION_SURVIVAL 1 // one long wave of robots until it's beaten ("survival" in the name)
#define MISSION_ENDLESS  2 // TF2's endless mode (IsEndless 1), or "endless" in the name

/** Bytes of a mission's name in menus, votes and chat, with or without its maker. */
#define MISSION_LABEL_LEN 96

enum struct MissionEntry
{
	char name[PLATFORM_MAX_PATH]; // popfile without ".pop", in its own spelling
	char label[MISSION_LABEL_LEN];
	char maker[POOL_MAKER_LEN];   // player who made it, empty: not known
	int tier;                     // index in g_sTierNames
	int waves;                    // 0: not known
	int kind;                     // MISSION_*
}

// Same order and names as Attack on Teufort's mission menu and TitanTier_* (titan/difficulty).
static const char g_sTiers[][] = { "norm", "int", "adv", "exp", "666" };
char g_sTierNames[][] = { "Normal", "Intermediate", "Advanced", "Expert", "666", "Other" };

#define TIER_OTHER (sizeof(g_sTiers))
#define TIER_COUNT (sizeof(g_sTierNames))

static ArrayList g_hCatalog;              // MissionEntry, of one map
static char g_sCatalogMap[PLATFORM_MAX_PATH];
static int g_iCatalogPopfiles;            // popfiles the catalog was made from (templates files left out)

void Catalog_Clear()
{
	delete g_hCatalog;
}

void Catalog_TierName(int tier, char[] out, int maxlen)
{
	strcopy(out, maxlen, g_sTierNames[tier]);
}

/** The current map's missions by difficulty, then name; null off mvm_ maps. Not yours to delete. */
ArrayList Catalog_Get()
{
	ArrayList popfiles = Mission_CurrentPopfiles();
	if (popfiles == null)
	{
		return null;
	}
	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	if (g_hCatalog != null && StrEqual(map, g_sCatalogMap) && g_iCatalogPopfiles == popfiles.Length)
	{
		return g_hCatalog;
	}
	delete g_hCatalog;
	g_hCatalog = new ArrayList(sizeof(MissionEntry));
	strcopy(g_sCatalogMap, sizeof(g_sCatalogMap), map);
	g_iCatalogPopfiles = popfiles.Length;
	MissionEntry entry;
	for (int i = 0; i < popfiles.Length; i++)
	{
		popfiles.GetString(i, entry.name, sizeof(entry.name));
		bool read, endless;
		entry.waves = Catalog_CountWaves(entry.name, read, endless);
		if (read && entry.waves == 0)
		{
			continue; // no "Wave" block: templates for other popfiles, not a mission
		}
		char tier[8];
		if (Mission_Stock(entry.name, entry.label, sizeof(entry.label), tier, sizeof(tier)))
		{
			entry.tier = Catalog_TierOf(tier);
		}
		else
		{
			Catalog_Describe(map, entry);
		}
		Pool_Names(entry.name, entry.label, sizeof(entry.label), entry.maker, sizeof(entry.maker));
		entry.kind = Catalog_KindOf(entry.name, entry.waves, endless);
		g_hCatalog.PushArray(entry);
	}
	g_hCatalog.SortCustom(Catalog_Compare);
	return g_hCatalog;
}

/** MISSION_ENDLESS, MISSION_SURVIVAL or MISSION_WAVES for a popfile of `waves` waves. */
int Catalog_KindOf(const char[] popfile, int waves, bool endless)
{
	if (endless || StrContains(popfile, "endless", false) != -1)
	{
		return MISSION_ENDLESS;
	}
	// "survival", "survive": one long wave. A survival pack of real waves keeps its count.
	if (waves <= 1 && StrContains(popfile, "surviv", false) != -1)
	{
		return MISSION_SURVIVAL;
	}
	return MISSION_WAVES;
}

/** How long a mission is, for menus: "Survival", "Endless", "1 wave", "41 waves"; empty when not known. */
void Catalog_Length(MissionEntry entry, char[] out, int maxlen)
{
	if (entry.kind == MISSION_SURVIVAL)
	{
		strcopy(out, maxlen, "Survival");
	}
	else if (entry.kind == MISSION_ENDLESS)
	{
		strcopy(out, maxlen, "Endless");
	}
	else if (entry.waves > 0)
	{
		FormatEx(out, maxlen, "%d wave%s", entry.waves, entry.waves == 1 ? "" : "s");
	}
	else
	{
		out[0] = '\0';
	}
}

/** The entry of a popfile of the current map, in any case. */
bool Catalog_Find(const char[] popfile, MissionEntry entry)
{
	ArrayList list = Catalog_Get();
	for (int i = 0; list != null && i < list.Length; i++)
	{
		list.GetArray(i, entry);
		if (StrEqual(entry.name, popfile, false))
		{
			return true;
		}
	}
	return false;
}

/** The name to show for a popfile: its label, else the file name. */
void Catalog_Label(const char[] popfile, char[] out, int maxlen)
{
	MissionEntry entry;
	strcopy(out, maxlen, Catalog_Find(popfile, entry) ? entry.label : popfile);
}

/** "Label by Maker", or the label alone when the maker is not known or does not fit. */
void Catalog_Title(MissionEntry entry, char[] out, int maxlen)
{
	if (entry.maker[0] != '\0' && strlen(entry.label) + strlen(entry.maker) + strlen(" by ") < maxlen)
	{
		FormatEx(out, maxlen, "%s by %s", entry.label, entry.maker);
	}
	else
	{
		strcopy(out, maxlen, entry.label);
	}
}

int Catalog_Compare(int a, int b, Handle array, Handle data)
{
	ArrayList list = view_as<ArrayList>(array);
	MissionEntry first, second;
	list.GetArray(a, first);
	list.GetArray(b, second);
	return first.tier != second.tier ? first.tier - second.tier : strcmp(first.label, second.label, false);
}

/** Index of a difficulty word ("adv", "advanced2", "2int"), TIER_OTHER for any other word. */
int Catalog_TierOf(const char[] word)
{
	int tier = Titan_TierOfWord(word, 0);
	return tier == -1 ? TIER_OTHER : tier;
}

/** Name and difficulty of a community mission, from what its file name has after the map's name. */
void Catalog_Describe(const char[] map, MissionEntry entry)
{
	int skip = StrContains(entry.name, map, false) == 0 ? strlen(map) : strlen("mvm_");
	while (entry.name[skip] == '_')
	{
		skip++;
	}
	entry.tier = TIER_OTHER;
	if (entry.name[skip] == '\0')
	{
		strcopy(entry.label, sizeof(entry.label), "Default mission");
		return;
	}
	char words[16][32];
	int count = ExplodeString(entry.name[skip], "_", words, sizeof(words), sizeof(words[]));
	int tierWord = -1;
	for (int i = 0; i < count && tierWord == -1; i++)
	{
		int tier = Catalog_TierOf(words[i]);
		// "666" is a difficulty only in front: adv_666_hell_overdrive is Advanced.
		if (tier != TIER_OTHER && (tier != 4 || i == 0))
		{
			entry.tier = tier;
			tierWord = i;
		}
	}
	entry.label[0] = '\0';
	for (int i = tierWord == 0 && count > 1 ? 1 : 0; i < count; i++)
	{
		if (words[i][0] == '\0')
		{
			continue;
		}
		words[i][0] = CharToUpper(words[i][0]);
		// "advanced2" → "Advanced 2"
		int digits = strlen(words[i]);
		while (digits > 0 && IsCharNumeric(words[i][digits - 1]))
		{
			digits--;
		}
		// "v60" and "xlr-8" stay one word (titantf/titan#2259).
		if (digits > 0 && (words[i][digits - 1] == '-' || (digits == 1 && words[i][0] == 'V')))
		{
			digits = strlen(words[i]);
		}
		char number[16];
		strcopy(number, sizeof(number), words[i][digits]);
		if (i == tierWord && digits > 0)
		{
			strcopy(words[i], sizeof(words[]), g_sTierNames[entry.tier]);
			digits = strlen(words[i]);
		}
		words[i][digits] = '\0';
		Format(entry.label, sizeof(entry.label), "%s%s%s%s%s", entry.label, entry.label[0] == '\0' ? "" : " ",
			words[i], digits > 0 && number[0] != '\0' ? " " : "", number);
	}
}

/**
 * The "Wave" blocks right below the popfile's root block (TF2's own wave count);
 * 0 when it cannot be read (`read` false). `endless`: the root block says IsEndless.
 */
int Catalog_CountWaves(const char[] popfile, bool &read, bool &endless)
{
	read = false;
	endless = false;
	char path[PLATFORM_MAX_PATH];
	Format(path, sizeof(path), "%s%s.pop", POPULATION_PATH, popfile);
	if (!PopLines_Open(path))
	{
		return 0;
	}
	read = true;
	int depth, waves;
	bool endlessKey; // the last word was IsEndless, right below the root block
	char line[1024], word[16];
	while (PopLines_Next(line, sizeof(line)))
	{
		int len;
		bool quoted;
		for (int i = 0; line[i] != '\0'; i++)
		{
			int c = line[i];
			if (c == '"')
			{
				quoted = !quoted;
				if (quoted)
				{
					len = 0;
					word[0] = '\0';
				}
				else
				{
					Catalog_Word(word, depth, endlessKey, endless);
					len = 0;
				}
			}
			else if (quoted)
			{
				Catalog_Push(word, len, c);
			}
			else if (c == '/' && line[i + 1] == '/')
			{
				break;
			}
			else if (c == '{')
			{
				waves += depth == 1 && StrEqual(word, "wave", false) ? 1 : 0;
				word[0] = '\0';
				endlessKey = false;
				depth++;
			}
			else if (c == '}')
			{
				word[0] = '\0';
				endlessKey = false;
				depth--;
			}
			else if (c <= ' ')
			{
				if (len > 0)
				{
					Catalog_Word(word, depth, endlessKey, endless);
				}
				len = 0;
			}
			else
			{
				Catalog_Push(word, len, c);
			}
		}
	}
	PopLines_Close();
	return waves;
}

/** A whole word was read: "IsEndless 1" right below the root block turns on TF2's endless mode. */
static void Catalog_Word(const char[] word, int depth, bool &endlessKey, bool &endless)
{
	if (endlessKey)
	{
		if (StringToInt(word) != 0)
		{
			endless = true;
		}
		endlessKey = false;
		return;
	}
	endlessKey = depth == 1 && StrEqual(word, "IsEndless", false);
}

/** Adds a character to the word being read; too long a word is never "wave" or "IsEndless". */
static void Catalog_Push(char word[16], int &len, int c)
{
	if (len < sizeof(word) - 1)
	{
		word[len++] = c;
		word[len] = '\0';
	}
}
