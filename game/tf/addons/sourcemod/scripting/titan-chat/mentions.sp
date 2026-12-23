// titan-chat: in-game @mentions (legacy CP_OnChatMessage; #747). "@name" in a
// chat line becomes the mentioned player's chat name, and they are told
// "X has mentioned you." A player is found by the in-game name (without the
// "AFK | " tag), the titan.tf display name or the titan.tf handle, the way the
// website's mention picker (#770) finds people. Players on other servers are
// found by the API with the same rules (titantf/titan#1568): their own server
// tells them when the relayed line arrives (global.sp).

// Seconds before the same player is told about a mention again.
#define MENTIONS_TELL_SECONDS 2.0

static float g_fMentionTold[MAXPLAYERS + 1];

/**
 * "<author> has mentioned you." in the centre of the player's screen, with the
 * server the line came from when it is another one. At most once every
 * MENTIONS_TELL_SECONDS, so a wall of mentions does not hold the screen.
 */
void Mentions_Tell(int client, const char[] author, const char[] server = "")
{
	float now = GetEngineTime();
	if (g_fMentionTold[client] > 0.0 && now - g_fMentionTold[client] < MENTIONS_TELL_SECONDS)
	{
		return;
	}
	g_fMentionTold[client] = now;
	if (server[0] != '\0')
	{
		PrintCenterText(client, "%s has mentioned you. (%s)", author, server);
		return;
	}
	PrintCenterText(client, "%s has mentioned you.", author);
}

/** A new player in the slot has not been told anything yet. */
void Mentions_OnDisconnect(int client)
{
	g_fMentionTold[client] = 0.0;
}

/**
 * The names an @mention finds `client` by: the in-game name without the idle
 * handler's "AFK | " tag, the titan.tf display name and the titan.tf handle
 * (the website's mention picker, #770, searches the same two). "" when unset.
 */
static void Mentions_Names(int client, char names[3][MAX_NAME_LENGTH])
{
	Format_CleanName(client, names[0], sizeof(names[]));
	if (StrContains(names[0], CHAT_AFK_TAG) == 0)
	{
		strcopy(names[0], sizeof(names[]), names[0][strlen(CHAT_AFK_TAG)]);
	}
	strcopy(names[1], sizeof(names[]), g_Cache[client].siteName);
	strcopy(names[2], sizeof(names[]), g_Cache[client].username);
}

static bool Mentions_IsWordChar(int c)
{
	return c > 127 || IsCharAlpha(c) || IsCharNumeric(c) || c == '_';
}

/**
 * Who `text` (what follows an @) names, and how many characters of it the name
 * used. A whole name wins, spaces and symbols included (the longest if several
 * fit); else "#userid"; else the most whole words (at least two characters)
 * that are part of the names of exactly one player, so "@big joe," finds
 * "Big Joe ™" and "@kitty!" finds "AFK | Zed.Kitty".
 */
static int Mentions_Match(const char[] text, int &used)
{
	used = 0;
	if (text[0] == '\0' || IsCharSpace(text[0]))
	{
		return 0;
	}
	char names[3][MAX_NAME_LENGTH];
	int best = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i))
		{
			continue;
		}
		Mentions_Names(i, names);
		for (int n = 0; n < sizeof(names); n++)
		{
			int len = strlen(names[n]);
			if (len > used && strncmp(text, names[n], len, false) == 0 && !Mentions_IsWordChar(text[len]))
			{
				best = i;
				used = len;
			}
		}
	}
	if (best > 0)
	{
		return best;
	}
	char part[MAX_NAME_LENGTH];
	int end = 0;
	while (end < sizeof(part) - 1 && text[end] != '\0' && !IsCharSpace(text[end]))
	{
		end++;
	}
	if (text[0] == '#')
	{
		strcopy(part, end + 1, text);
		int len = Mentions_TrimMark(part, end);
		best = Chat_FindTarget(part);
		used = best > 0 ? len : 0;
		return best;
	}
	while (end > 0)
	{
		strcopy(part, end + 1, text);
		int len = Mentions_TrimMark(part, end);
		int found;
		int count = Mentions_CountHolders(part, found);
		if (count == 0)
		{
			break;
		}
		if (count == 1 && len >= 2)
		{
			best = found;
			used = len;
		}
		// Take in the next word: "@big joe" when "big" fits two players.
		while (end < sizeof(part) - 1 && IsCharSpace(text[end]))
		{
			end++;
		}
		if (end >= sizeof(part) - 1 || text[end] == '\0')
		{
			break;
		}
		while (end < sizeof(part) - 1 && text[end] != '\0' && !IsCharSpace(text[end]))
		{
			end++;
		}
	}
	return best;
}

/** Cuts the closing marks off `part` ("@ryu," and "@ryu!" mention ryu; the mark stays in the message) and returns its new length. */
static int Mentions_TrimMark(char[] part, int len)
{
	while (len > 1 && FindCharInString(",.!?:;)", part[len - 1]) != -1)
	{
		part[--len] = '\0';
	}
	return len;
}

/** How many players have `part` in one of their mention names; `found` is the last of them. */
static int Mentions_CountHolders(const char[] part, int &found)
{
	char names[3][MAX_NAME_LENGTH];
	int count = 0;
	found = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!IsClientInGame(i))
		{
			continue;
		}
		Mentions_Names(i, names);
		for (int n = 0; n < sizeof(names); n++)
		{
			if (names[n][0] != '\0' && StrContains(names[n], part, false) != -1)
			{
				found = i;
				count++;
				break;
			}
		}
	}
	return count;
}

/**
 * The mentioned player as the line shows them (#1263, #1259): their name in
 * its team or dye colour (the "@" goes, as in the legacy chat), colour tags
 * taken out. No icons, name tags or prefix: those belong to the author's name
 * at the front, and a whole styled name in the middle of a message made the
 * line run over and split. Its spaces are no-break spaces, so the line never
 * splits inside the name.
 */
static void Mentions_Name(int target, char[] out, int maxlen)
{
	char name[CHAT_MAX_NAME];
	Format_NameDye(target, name, sizeof(name));
	ReplaceString(name, sizeof(name), " ", "\xC2\xA0");
	strcopy(out, maxlen, name);
}

/** @mentions: the mentioned player's chat name in the line, and "X has mentioned you." for them (legacy CP_OnChatMessage). */
void Mentions_Apply(int client, char[] message, int maxlen, bool teamOnly)
{
	bool told[MAXPLAYERS + 1];
	int from = 0;
	while (from < maxlen && message[from] != '\0')
	{
		int at = StrContains(message[from], "@");
		if (at == -1)
		{
			return;
		}
		at += from;
		int used;
		int target = Mentions_Match(message[at + 1], used);
		if (target <= 0)
		{
			from = at + 1;
			continue;
		}
		// A team line is only told to the teammates who can read it.
		if (target != client && !told[target] && (!teamOnly || GetClientTeam(target) == GetClientTeam(client)))
		{
			told[target] = true;
			char author[MAX_NAME_LENGTH];
			Format_CleanName(client, author, sizeof(author));
			Mentions_Tell(target, author);
		}
		char replacement[CHAT_MAX_NAME], rest[CHAT_MAX_FORMATTED];
		Mentions_Name(target, replacement, sizeof(replacement));
		if (g_Cache[client].chatDye[0] != '\0')
		{
			Format(replacement, sizeof(replacement), "%s\x07%s", replacement, g_Cache[client].chatDye);
		}
		else
		{
			Format(replacement, sizeof(replacement), "%s%s", replacement, C_WHITE);
		}
		strcopy(rest, sizeof(rest), message[at + 1 + used]);
		message[at] = '\0';
		Format(message, maxlen, "%s%s%s", message, replacement, rest);
		from = at + strlen(replacement);
	}
}
