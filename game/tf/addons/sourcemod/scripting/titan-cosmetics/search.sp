// titan-cosmetics: what a player searched for with text after a command
// ("!speak thanks", "!re flame", titantf/titan#1915). The hits are kept, so a
// list with only those opens again after a pick without a second search. One
// search per player: a new one takes the place of the last.

/** Which list the kept search is of. */
enum
{
	SearchKind_None = 0,
	SearchKind_Speak,
	SearchKind_Respawn,
	SearchKind_Taunt,
	SearchKind_Skin,
	SearchKind_Radio
}

/** Room for what a player types after a command. */
#define SEARCH_TYPED_LEN 128
/** Characters of it that a title or an answer repeats. */
#define SEARCH_SHOWN 20

static int s_iSearchKind[MAXPLAYERS + 1];
static char s_sSearchText[MAXPLAYERS + 1][SEARCH_SHOWN * 4 + 4];
static int s_iSearchHits[MAXPLAYERS + 1][COS_SEARCH_MAX];
static int s_iSearchCount[MAXPLAYERS + 1];
static bool s_bSearchMore[MAXPLAYERS + 1];
static bool s_bFromPlus[MAXPLAYERS + 1];

void Search_Reset(int client)
{
	s_iSearchKind[client] = SearchKind_None;
	s_sSearchText[client][0] = '\0';
	s_iSearchCount[client] = 0;
	s_bSearchMore[client] = false;
	s_bFromPlus[client] = false;
}

/** The text after the running command; false when there is none. */
bool Search_Argument(char[] typed, int maxlen)
{
	GetCmdArgString(typed, maxlen);
	StripQuotes(typed);
	TrimString(typed);
	for (int i = 0; typed[i] != '\0'; i++)
	{
		if (typed[i] < ' ') // no colour codes in the answer
		{
			typed[i] = ' ';
		}
	}
	return typed[0] != '\0';
}

/** As Search_Argument, for a menu that is also a row of !plus: that row sends "from:sm_plus", which is no name. */
bool Search_MenuArgument(int client, char[] typed, int maxlen)
{
	bool found = Search_Argument(typed, maxlen);
	s_bFromPlus[client] = StrEqual(typed, "from:sm_plus");
	return found && !s_bFromPlus[client];
}

/** The menu was opened in !plus: its Back goes there (#4253). */
bool Search_FromPlus(int client)
{
	return s_bFromPlus[client];
}

/** Keep the hits of the search that just ran; returns how many. */
int Search_Keep(int client, int kind, const char[] typed)
{
	s_iSearchKind[client] = kind;
	TitanMenu_Fit(s_sSearchText[client], sizeof(s_sSearchText[]), typed, SEARCH_SHOWN);
	s_iSearchCount[client] = CosSearch_Hits(s_iSearchHits[client]);
	s_bSearchMore[client] = CosSearch_More();
	return s_iSearchCount[client];
}

/** Hits of the last search in this list, 0 when it was in another one. */
int Search_Count(int client, int kind)
{
	return s_iSearchKind[client] == kind ? s_iSearchCount[client] : 0;
}

int Search_Hit(int client, int index)
{
	return s_iSearchHits[client][index];
}

/** The title of a list with only the hits. */
void Search_Title(Menu menu, int client, const char[] path)
{
	char text[SEARCH_SHOWN * 4 + 4];
	TitanMenu_Fit(text, sizeof(text), s_sSearchText[client], TITAN_MENU_WIDTH - strlen(path) - 4);
	if (s_bSearchMore[client])
	{
		Titan_MenuTitle(menu, "%s -> %s\nFirst %d only. Type more words.", path, text, s_iSearchCount[client]);
	}
	else
	{
		Titan_MenuTitle(menu, "%s -> %s", path, text);
	}
}

/** Nothing fits: say so. The caller opens the full list. */
void Search_NotFound(int client, const char[] thing)
{
	Cosmetics_Reply(client, "No %s has \"%s\" in its name. Here is the full list.", thing, s_sSearchText[client]);
}
