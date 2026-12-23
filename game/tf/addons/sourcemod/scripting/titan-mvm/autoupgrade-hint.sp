// titan-mvm auto-upgrade: the centre hint of what was bought (titantf/titan#1327). Used by autoupgrade.sp.
//
//   Auto-upgrade bought
//   damage x4, health regen x5, bullet resistance x2
//   $3,900 spent, $300 left
//
// Buys that land close together share one hint: it is made when a second went by without a buy, and a
// batch that goes on is waited for (AUTO_HINT_WAIT at most). A long list goes on in the next hint; none
// of it is dropped. A page stays AUTO_HINT_SHOW seconds, sent again halfway, since TF2 fades a hint. While
// a vote runs (its progress is a hint too) the pages wait, and the one that was up starts over.
//
// Log line (grep "autoupgrade:"):
//   autoupgrade: <steamid> hint "<text, lines apart by |>"

#define AUTO_HINT_WAIT 4.0
#define AUTO_HINT_SHOW 6.0

enum struct AutoBought
{
	int slot;
	char attr[AUTO_ATTR_LEN];
	int levels;
}

static ArrayList s_hHintBought[MAXPLAYERS + 1];  // AutoBought, not in a hint yet
static ArrayList s_hHintPages[MAXPLAYERS + 1];   // texts to show, the first one now
static int s_iHintSpent[MAXPLAYERS + 1];
static bool s_bHintMore[MAXPLAYERS + 1];         // the batch goes on next second
static float s_fHintFirst[MAXPLAYERS + 1];
static float s_fHintLast[MAXPLAYERS + 1];
static float s_fHintShown[MAXPLAYERS + 1];       // when the page went up, 0.0 not yet
static bool s_bHintAgain[MAXPLAYERS + 1];
static bool s_bHintLogged[MAXPLAYERS + 1];

/** Another player, or another map. */
void AutoHint_Forget(int client)
{
	delete s_hHintBought[client];
	delete s_hHintPages[client];
	s_iHintSpent[client] = 0;
	s_bHintMore[client] = false;
	s_fHintShown[client] = 0.0;
	s_bHintAgain[client] = false;
	s_bHintLogged[client] = false;
}

/** Levels of one upgrade were bought. */
void AutoHint_Bought(int client, int slot, const char[] attr, int levels)
{
	float now = GetGameTime();
	if (s_hHintBought[client] == null)
	{
		s_hHintBought[client] = new ArrayList(sizeof(AutoBought));
	}
	if (s_hHintBought[client].Length == 0)
	{
		s_fHintFirst[client] = now;
	}
	s_fHintLast[client] = now;
	AutoBought item;
	for (int i = 0; i < s_hHintBought[client].Length; i++)
	{
		s_hHintBought[client].GetArray(i, item);
		if (item.slot == slot && StrEqual(item.attr, attr, false))
		{
			item.levels += levels;
			s_hHintBought[client].SetArray(i, item);
			return;
		}
	}
	item.slot = slot;
	strcopy(item.attr, sizeof(item.attr), attr);
	item.levels = levels;
	s_hHintBought[client].PushArray(item);
}

/** A batch ended: what it cost, and whether it goes on next second. */
void AutoHint_Batch(int client, int spent, bool more)
{
	s_iHintSpent[client] += spent;
	s_bHintMore[client] = more;
}

/** Every second, for each player in game. */
void AutoHint_Tick(int client)
{
	float now = GetGameTime();
	bool showing = s_hHintPages[client] != null && s_hHintPages[client].Length > 0;
	if (!showing && s_hHintBought[client] != null && s_hHintBought[client].Length > 0
		&& ((!s_bHintMore[client] && now - s_fHintLast[client] >= 0.9) || now - s_fHintFirst[client] >= AUTO_HINT_WAIT))
	{
		AutoHint_Build(client);
		showing = true;
	}
	if (!showing)
	{
		return;
	}
	if (AutoHint_VoteRuns())
	{
		s_fHintShown[client] = 0.0;
		return;
	}
	if (s_fHintShown[client] != 0.0 && now - s_fHintShown[client] >= AUTO_HINT_SHOW)
	{
		s_hHintPages[client].Erase(0);
		s_fHintShown[client] = 0.0;
		s_bHintLogged[client] = false;
		if (s_hHintPages[client].Length == 0)
		{
			return;
		}
	}
	char text[AUTO_HINT_LEN];
	s_hHintPages[client].GetString(0, text, sizeof(text));
	if (s_fHintShown[client] == 0.0)
	{
		s_fHintShown[client] = now;
		s_bHintAgain[client] = false;
		PrintHintText(client, "%s", text);
		AutoHint_Log(client, text);
	}
	else if (!s_bHintAgain[client] && now - s_fHintShown[client] >= AUTO_HINT_SHOW / 2.0)
	{
		s_bHintAgain[client] = true;
		PrintHintText(client, "%s", text);
	}
}

static bool AutoHint_VoteRuns()
{
	return IsVoteInProgress() || (LibraryExists(NATIVEVOTES_LIBRARY) && NativeVotes_IsVoteInProgress());
}

/** Turns what was bought into pages. */
static void AutoHint_Build(int client)
{
	if (s_hHintPages[client] == null)
	{
		s_hHintPages[client] = new ArrayList(ByteCountToCells(AUTO_HINT_LEN));
	}
	ArrayList bought = s_hHintBought[client];
	char body[AUTO_HINT_LEN - 72], text[AUTO_HINT_LEN], part[AUTO_NAME_LEN + 32];
	int line = 0, lines = 0;
	for (int i = 0; i < bought.Length; i++)
	{
		AutoHint_Part(bought, i, part, sizeof(part));
		if (!AutoHint_Add(body, sizeof(body), part, line, lines))
		{
			FormatEx(text, sizeof(text), "%s\n%s", s_hHintPages[client].Length == 0 ? "Auto-upgrade bought" : "Auto-upgrade also bought", body);
			s_hHintPages[client].PushString(text);
			body[0] = '\0';
			line = 0;
			lines = 0;
			AutoHint_Add(body, sizeof(body), part, line, lines);
		}
	}
	char spent[16], left[16];
	Titan_FormatNumber(s_iHintSpent[client], spent, sizeof(spent));
	Titan_FormatNumber(AutoUpgrade_Cash(client), left, sizeof(left));
	FormatEx(text, sizeof(text), "%s\n%s\n$%s spent, $%s left", s_hHintPages[client].Length == 0 ? "Auto-upgrade bought" : "Auto-upgrade also bought", body, spent, left);
	s_hHintPages[client].PushString(text);
	s_iHintSpent[client] = 0;
	s_fHintShown[client] = 0.0;
	s_bHintLogged[client] = false;
	bought.Clear();
}

/** "damage x4", with the slot when the same upgrade was bought for two: "damage x4 (primary)". */
static void AutoHint_Part(ArrayList bought, int index, char[] out, int size)
{
	AutoBought item, other;
	bought.GetArray(index, item);
	char name[AUTO_NAME_LEN], count[16], where[24];
	AutoName_Of(item.attr, name, sizeof(name));
	if (item.levels > 1)
	{
		FormatEx(count, sizeof(count), " x%d", item.levels);
	}
	for (int i = 0; i < bought.Length && where[0] == '\0'; i++)
	{
		bought.GetArray(i, other);
		if (other.slot != item.slot && StrEqual(other.attr, item.attr, false))
		{
			char slot[12];
			AutoUpgrade_SlotName(item.slot, slot, sizeof(slot));
			FormatEx(where, sizeof(where), " (%s)", slot);
		}
	}
	FormatEx(out, size, "%s%s%s", name, count, where);
}

/** Once per page, also when a vote made it start over. */
static void AutoHint_Log(int client, const char[] text)
{
	if (s_bHintLogged[client])
	{
		return;
	}
	s_bHintLogged[client] = true;
	char steamid[32], flat[AUTO_HINT_LEN + 16];
	AutoUpgrade_SteamId(client, steamid, sizeof(steamid));
	strcopy(flat, sizeof(flat), text);
	ReplaceString(flat, sizeof(flat), "\n", " | ");
	LogMessage("autoupgrade: %s hint \"%s\"", steamid, flat);
}
