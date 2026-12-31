// titan-server: the server name and sv_tags as pure string work (titantf/titan#982),
// tested in tests/test-titan-server-names.sp. No game calls here.
//
// Every name is "titan.tf <region> | <mode>". Map configs, server.cfg and older
// setups write "titan.tf HK - Turbine x1000", "titan.tf US | x1000" or
// "titan.tf | Test Server"; the region of the server itself always wins. A
// boosted server has its level behind the region (#6311): "titan.tf HK Level 3 | x1000".
//
// sv_tags is one comma list with each tag once. Plugins that cut their tag out
// with ReplaceString(",stomp,") glue their neighbours together
// ("increased_maxplayerstitan"): known tags are split apart again.

#define NAMES_BRAND "titan.tf"
#define NAMES_REGION_MAX 8   // longest region before the separator ("HK 2", "SEA")
#define NAMES_LEVEL "Level "   // before the boost level of the server
#define NAMES_SANDBOX_TAG "SandBox_Addons"

static const char g_sNamesKnownTags[][] =
{
	"titan", "24/7", "fast", "increased_maxplayers", "stomp", "dmgspread", "nocrits",
	"norespawntime", "respawntimes", "alltalk", "x1000", "mvm", NAMES_SANDBOX_TAG
};

/**
 * The "Game" column of the server browser: the mode, with the wave in MvM
 * ("MvM (Wave 3/7)"; wave 0 = none) or "(Multi-Mod)" on a Multi-Mod server.
 */
void Names_GameDescription(const char[] type, int wave, int waves, bool multiMod, char[] out, int maxlen)
{
	if (wave > 0)
	{
		FormatEx(out, maxlen, "%s (Wave %d/%d)", type, wave, waves);
	}
	else if (multiMod)
	{
		FormatEx(out, maxlen, "%s (Multi-Mod)", type);
	}
	else
	{
		strcopy(out, maxlen, type);
	}
}

/** Takes the boost level off the end of a region part: "HK Level 3" to "HK", "Level 3" to "". */
static void Names_DropLevel(char[] place)
{
	int end = strlen(place);
	int at = end;
	while (at > 0 && IsCharNumeric(place[at - 1]))
	{
		at--;
	}
	int from = at - strlen(NAMES_LEVEL);
	if (at == end || from < 0 || strncmp(place[from], NAMES_LEVEL, strlen(NAMES_LEVEL), false) != 0
		|| (from > 0 && place[from - 1] != ' '))
	{
		return;
	}
	place[from] = '\0';
	TrimString(place);
}

/** Splits a name into its region and mode, without its boost level. False when it does not start with titan.tf. */
bool Names_Split(const char[] hostname, char[] region, int regionMax, char[] mode, int modeMax)
{
	region[0] = '\0';
	strcopy(mode, modeMax, hostname);
	TrimString(mode);
	int brand = strlen(NAMES_BRAND);
	if (strncmp(mode, NAMES_BRAND, brand, false) != 0)
	{
		return false;
	}
	char rest[256];
	strcopy(rest, sizeof(rest), mode[brand]);
	TrimString(rest);
	if (rest[0] == '|' || rest[0] == '-')
	{
		strcopy(mode, modeMax, rest[1]);
		TrimString(mode);
		return true;
	}
	int bar = StrContains(rest, " | ");
	int dash = StrContains(rest, " - ");
	int at = (bar == -1 || (dash != -1 && dash < bar)) ? dash : bar;
	if (at <= 0)
	{
		strcopy(mode, modeMax, rest);
		return true;
	}
	char place[256];
	strcopy(place, at + 1, rest);
	TrimString(place);
	Names_DropLevel(place);
	if (strlen(place) > NAMES_REGION_MAX)
	{
		strcopy(mode, modeMax, rest);
		return true;
	}
	strcopy(mode, modeMax, rest[at + 3]);
	TrimString(mode);
	strcopy(region, regionMax, place);
	return true;
}

/**
 * The name in the one format. `region` "" keeps the name's own region. `level`
 * is the boost level of the server (0 = none), in place of the one in the name.
 * A name without the titan.tf brand stays as it is.
 */
void Names_Format(const char[] hostname, const char[] region, int level, char[] out, int maxlen)
{
	char own[40], mode[192];
	if (!Names_Split(hostname, own, sizeof(own), mode, sizeof(mode)))
	{
		strcopy(out, maxlen, mode);
		return;
	}
	if (region[0] != '\0')
	{
		strcopy(own, sizeof(own), region);
	}
	if (level > 0)
	{
		Format(own, sizeof(own), "%s%s%s%d", own, own[0] != '\0' ? " " : "", NAMES_LEVEL, level);
	}
	if (own[0] != '\0')
	{
		FormatEx(out, maxlen, "%s %s | %s", NAMES_BRAND, own, mode);
	}
	else
	{
		FormatEx(out, maxlen, "%s | %s", NAMES_BRAND, mode);
	}
}

static bool Names_IsKnownTag(const char[] tag)
{
	for (int i = 0; i < sizeof(g_sNamesKnownTags); i++)
	{
		if (StrEqual(tag, g_sNamesKnownTags[i], false))
		{
			return true;
		}
	}
	return false;
}

static bool Names_HasTag(const char[] list, const char[] tag)
{
	char parts[32][64];
	int count = ExplodeString(list, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		if (StrEqual(parts[i], tag, false))
		{
			return true;
		}
	}
	return false;
}

/** Appends one tag unless it is there already (or SandBox_Addons off a sandbox map). */
static void Names_AppendTag(char[] out, int maxlen, const char[] part, bool sandbox)
{
	if ((!sandbox && StrEqual(part, NAMES_SANDBOX_TAG, false)) || Names_HasTag(out, part))
	{
		return;
	}
	if (out[0] != '\0')
	{
		StrCat(out, maxlen, ",");
	}
	StrCat(out, maxlen, part);
}

/** sv_tags as a clean comma list: glued tags split, each once, SandBox_Addons only on sandbox maps. */
void Names_CleanTags(const char[] tags, bool sandbox, char[] out, int maxlen)
{
	out[0] = '\0';
	char parts[32][64], part[64], head[64];
	int count = ExplodeString(tags, ",", parts, sizeof(parts), sizeof(parts[]));
	for (int i = 0; i < count; i++)
	{
		strcopy(part, sizeof(part), parts[i]);
		TrimString(part);
		if (part[0] == '\0')
		{
			continue;
		}
		// Two known tags glued together ("increased_maxplayerstitan") go back in as two.
		bool split = false;
		int len = strlen(part);
		for (int k = 0; k < sizeof(g_sNamesKnownTags) && !split && !Names_IsKnownTag(part); k++)
		{
			int known = strlen(g_sNamesKnownTags[k]);
			if (len > known && StrEqual(part[len - known], g_sNamesKnownTags[k], false))
			{
				strcopy(head, len - known + 1, part);
				if (Names_IsKnownTag(head))
				{
					Names_AppendTag(out, maxlen, head, sandbox);
					Names_AppendTag(out, maxlen, g_sNamesKnownTags[k], sandbox);
					split = true;
				}
			}
		}
		if (!split)
		{
			Names_AppendTag(out, maxlen, part, sandbox);
		}
	}
}
