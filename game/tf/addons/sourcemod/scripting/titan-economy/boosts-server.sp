// titan-economy: the boost level of this server (#6311), from the bootstrap
// (`boosts.server`). `!boosts` shows the level, what it gives and what the next
// one adds; a level that goes up while the map runs gets one chat line. The API
// sends every number and perk text. An older API sends nothing: nothing shows.

#define BOOSTS_SERVER_TITLE "Server boosts"
/** Bytes under the text of the panel: the blank line and "0. Exit", with room to spare. */
#define BOOSTS_SERVER_TAIL 24

static int s_iServerLevel = -1; // -1 = not known yet
static bool s_bMapLoaded;       // a bootstrap came in on this map
static float s_fMapStart;

void Boosts_ServerOnMapStart()
{
	s_bMapLoaded = false;
	s_fMapStart = GetEngineTime();
}

/** On every bootstrap: tells everyone when the level went up, and logs each change. */
void Boosts_ServerOnBootstrap()
{
	int level = Boosts_ServerInt("level");
	int before = s_iServerLevel;
	bool firstLoad = !s_bMapLoaded;
	s_iServerLevel = level;
	s_bMapLoaded = true;
	if (before < 0 || level == before)
	{
		return;
	}
	LogMessage("Server boost level: %d -> %d (%d boosts)", before, level, Boosts_ServerInt("boosts"));
	if (Boosts_RiseShown(before, level, firstLoad, GetEngineTime() - s_fMapStart))
	{
		Titan_PrintToChatAll("This server is now Level %d. Type !boosts to see what it gives.", level);
	}
}

/** A number of `boosts.server`, 0 when there is none. */
static int Boosts_ServerInt(const char[] key)
{
	char path[64];
	FormatEx(path, sizeof(path), "boosts.server.%s", key);
	int value;
	return TitanAPI_GetServerInt(path, value) ? value : 0;
}

/** Adds the perks of the list `key` of `boosts.server`, one per line. */
static void Boosts_AddServerPerks(const char[] key, char[] text, int maxlen)
{
	char path[64], perk[128];
	FormatEx(path, sizeof(path), "%s.length", key);
	int count = Boosts_ServerInt(path);
	for (int i = 0; i < count; i++)
	{
		FormatEx(path, sizeof(path), "boosts.server.%s.%d", key, i);
		if (TitanAPI_GetServerString(path, perk, sizeof(perk)))
		{
			TitanAPI_SanitizeRemoteText(perk, sizeof(perk));
			Boosts_AddPerk(perk, text, maxlen);
		}
	}
}

/** The level of this server, what it gives now, and what the next one takes and adds. */
void Boosts_ServerPanel(int client)
{
	int level;
	if (!g_bApi || !Economy_IsHuman(client) || !TitanAPI_GetServerInt("boosts.server.level", level))
	{
		return;
	}
	int nextLevel = Boosts_ServerInt("nextLevel");
	if (level <= 0 && nextLevel <= 0)
	{
		return;
	}
	char text[1024];
	Boosts_LevelLine(level, Boosts_ServerInt("boosts"), text, sizeof(text));
	if (level > 0)
	{
		char left[32];
		int seconds = Boosts_ServerInt("xpEndsAt") - TitanAPI_Now();
		if (seconds > 0)
		{
			Titan_DurationToString(Boosts_RoundLeft(seconds), left, sizeof(left));
		}
		Boosts_AddXpLine(left, text, sizeof(text));
		Boosts_AddServerPerks("perks", text, sizeof(text));
	}
	if (nextLevel > 0)
	{
		Boosts_AddNextLine(Boosts_ServerInt("missing"), nextLevel, text, sizeof(text));
		Boosts_AddServerPerks("nextPerks", text, sizeof(text));
	}
	Titan_WrapText(text, text, TITAN_PANEL_BYTES - strlen(BOOSTS_SERVER_TITLE) - BOOSTS_SERVER_TAIL);

	Panel panel = TitanMenu_Page(BOOSTS_SERVER_TITLE);
	panel.DrawText(text);
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Titan_MenuHandler_Close, MENU_TIME_FOREVER);
	delete panel;
}
