// titan-chat: in-game @mentions (legacy CP_OnChatMessage; #747). "@name" in a
// chat line becomes the mentioned player's chat name, and they are told
// "X has mentioned you." A player is found by the in-game name (without the
// "AFK | " tag), the titan.tf display name or the titan.tf handle, the way the
// website's mention picker (#770) finds people. Players on other servers are
// found by the API with the same rules (titantf/titan#1568): their own server
// tells them when the relayed line arrives (global.sp).
//
// The API also draws the names: it knows the loadout of every player, wherever
// they play. A line with an @name waits for its answer (POST /chat/mentions),
// at most MENTIONS_WAIT_SECONDS; without one it is printed with the names of
// the players on this server, drawn here (Mentions_Apply).

// Seconds before the same player is told about a mention again.
#define MENTIONS_TELL_SECONDS 2.0
#define MENTIONS_ROUTE "/chat/mentions"
// Seconds a line waits for the API to draw its names.
#define MENTIONS_WAIT_SECONDS 1.0
// Mentions the API takes from this server for one line (CHAT_MENTION_MAX).
#define MENTIONS_MAX 5
// Bytes Global_Deliver puts in front of a line besides the server's name.
#define MENTIONS_GLOBAL_TAG_BYTES 12

/** A line that waits for the API to draw its names. */
enum struct MentionsWait
{
	int id;       // 0 = no line waits
	bool global;  // a !gc line
	int team;     // only this team reads it, -1 = everyone
	char original[CHAT_MAX_MESSAGE];
	char line[CHAT_MAX_FORMATTED];
}

static float g_fMentionTold[MAXPLAYERS + 1];
static MentionsWait g_MentionsWait[MAXPLAYERS + 1];
static int g_iMentionsWaitId;

/**
 * "<author> has mentioned you." in the centre of the player's screen, with the
 * server the line came from when it is another one. At most once every
 * MENTIONS_TELL_SECONDS, so a wall of mentions does not hold the screen; false
 * when it is too soon.
 */
bool Mentions_Tell(int client, const char[] author, const char[] server = "")
{
	float now = GetEngineTime();
	if (g_fMentionTold[client] > 0.0 && now - g_fMentionTold[client] < MENTIONS_TELL_SECONDS)
	{
		return false;
	}
	g_fMentionTold[client] = now;
	if (server[0] != '\0')
	{
		PrintCenterText(client, "%s has mentioned you. (%s)", author, server);
		return true;
	}
	PrintCenterText(client, "%s has mentioned you.", author);
	return true;
}

/** A new player in the slot has not been told anything yet; the last line of the old one still goes out. */
void Mentions_OnDisconnect(int client)
{
	Mentions_Finish(client);
	g_fMentionTold[client] = 0.0;
	Mentions_ForgetPlayer(client);
}

/** The player's own name: no colour tags, and not the idle handler's "AFK | ". */
static void Mentions_PlainName(int client, char[] out, int maxlen)
{
	char name[MAX_NAME_LENGTH];
	Format_CleanName(client, name, sizeof(name));
	strcopy(out, maxlen, name[StrContains(name, CHAT_AFK_TAG) == 0 ? strlen(CHAT_AFK_TAG) : 0]);
}

/**
 * The names an @mention finds `client` by: the in-game name without the idle
 * handler's "AFK | " tag, the titan.tf display name and the titan.tf handle
 * (the website's mention picker, #770, searches the same two). "" when unset.
 */
void Mentions_Names(int client, char names[3][MAX_NAME_LENGTH])
{
	Mentions_PlainName(client, names[0], sizeof(names[]));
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

/** Whether `message` has an @ that can start a mention: not one inside a word ("a@b.c") or before a space. */
bool Mentions_Has(const char[] message)
{
	for (int i = 0; message[i] != '\0'; i++)
	{
		if (message[i] == '@' && (i == 0 || !Mentions_IsWordChar(message[i - 1]))
			&& message[i + 1] != '\0' && !IsCharSpace(message[i + 1]))
		{
			return true;
		}
	}
	return false;
}

/**
 * Numbers the bytes of every @name in `message` that means a player here (the @
 * too) in `kept`, which is 0 for all other text and has a place for each byte of
 * the message. Returns how many there are. For the chat replacements (replace.sp, #177).
 */
int Mentions_Mark(const char[] message, char[] kept)
{
	int count = 0;
	int len = strlen(message);
	for (int i = 0; i <= len; i++)
	{
		kept[i] = 0;
	}
	if (!Mentions_Has(message))
	{
		return 0;
	}
	for (int i = 0; i < len; i++)
	{
		int used;
		if (message[i] != '@' || (i > 0 && Mentions_IsWordChar(message[i - 1])) || Mentions_Match(message[i + 1], used) <= 0)
		{
			continue;
		}
		count++;
		int end = i + used;
		while (i <= end)
		{
			kept[i++] = count;
		}
		i--;
	}
	return count;
}

/**
 * The mentions of `message` this server matches itself, as { typed, steamId }.
 * The API is not asked (false) about a bot or a player Steam has not confirmed.
 */
static bool Mentions_Collect(const char[] message, JSONArray players)
{
	int from = 0;
	while (players.Length < MENTIONS_MAX)
	{
		int at = StrContains(message[from], "@");
		if (at == -1)
		{
			break;
		}
		at += from;
		from = at + 1;
		if (at > 0 && Mentions_IsWordChar(message[at - 1]))
		{
			continue;
		}
		int used;
		int target = Mentions_Match(message[at + 1], used);
		if (target <= 0)
		{
			continue;
		}
		char steamId[32], typed[MAX_NAME_LENGTH];
		if (IsFakeClient(target) || used >= sizeof(typed) || !TitanAPI_GetSteamId64(target, steamId, sizeof(steamId)))
		{
			return false;
		}
		strcopy(typed, used + 1, message[at + 1]);
		JSONObject player = new JSONObject();
		player.SetString("steamId", steamId);
		player.SetString("typed", typed);
		players.Push(player);
		delete player;
		from = at + 1 + used;
	}
	return true;
}

/**
 * Asks the API to draw the names of the players a line mentions, on every
 * server and in their own loadout. True: the line is printed when the answer is
 * here, or as `fallback` after MENTIONS_WAIT_SECONDS. False: print it now.
 * `styled` is the line with the mentions as typed; `team` the only team that
 * reads it, -1 for everyone; `globalServer` the server name before a !gc line.
 */
bool Mentions_Ask(int client, const char[] original, const char[] styled, const char[] fallback, int team, const char[] globalServer = "")
{
	if (!g_bApi || GetFeatureStatus(FeatureType_Native, "TitanAPI_Post") != FeatureStatus_Available)
	{
		return false;
	}
	char message[CHAT_MAX_MESSAGE];
	strcopy(message, sizeof(message), original);
	Chat_StripColorBytes(message);
	JSONArray players = new JSONArray();
	if (!Mentions_Collect(message, players))
	{
		delete players;
		return false;
	}
	JSONObject body = new JSONObject();
	body.SetString("message", message);
	body.SetString("styled", styled);
	body.SetBool("teamOnly", team != -1);
	char author[32];
	if (TitanAPI_GetSteamId64(client, author, sizeof(author)))
	{
		body.SetString("author", author);
	}
	body.SetInt("before", globalServer[0] != '\0' ? strlen(globalServer) + MENTIONS_GLOBAL_TAG_BYTES : 0);
	body.Set("players", players);
	delete players;

	int id = ++g_iMentionsWaitId;
	g_MentionsWait[client].id = id;
	g_MentionsWait[client].global = globalServer[0] != '\0';
	g_MentionsWait[client].team = team;
	strcopy(g_MentionsWait[client].original, CHAT_MAX_MESSAGE, original);
	strcopy(g_MentionsWait[client].line, CHAT_MAX_FORMATTED, fallback);
	TitanAPI_Post(MENTIONS_ROUTE, body, Mentions_OnDrawn, id);
	delete body;
	CreateTimer(MENTIONS_WAIT_SECONDS, Timer_MentionsLate, id, TIMER_FLAG_NO_MAPCHANGE);
	return true;
}

/** Whose line waits under `id`; 0 when it was printed already. */
static int Mentions_WaitingClient(int id)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_MentionsWait[i].id == id)
		{
			return i;
		}
	}
	return 0;
}

public void Mentions_OnDrawn(int status, JSON body, const char[] error, any id)
{
	int client = Mentions_WaitingClient(id);
	if (client == 0)
	{
		return;
	}
	bool global = g_MentionsWait[client].global;
	char styled[CHAT_MAX_FORMATTED];
	if (status == 200 && body != null && view_as<JSONObject>(body).GetString("styled", styled, sizeof(styled)))
	{
		Chat_CleanStyled(styled);
		if (styled[0] != '\0')
		{
			strcopy(g_MentionsWait[client].line, CHAT_MAX_FORMATTED, styled);
		}
	}
	else
	{
		LogMessage("The API did not draw the names of a mention (HTTP %d %s).", status, error);
	}
	Mentions_Finish(client);
	if (status == 200 && body != null)
	{
		Mentions_PlaySounds(client, global, view_as<JSONObject>(body));
	}
}

public Action Timer_MentionsLate(Handle timer, any id)
{
	int client = Mentions_WaitingClient(id);
	if (client != 0)
	{
		Mentions_Finish(client);
	}
	return Plugin_Stop;
}

/** Prints the waiting line of `client`, if any. Called before their next line, so their lines keep their order. */
void Mentions_Finish(int client)
{
	if (g_MentionsWait[client].id == 0)
	{
		return;
	}
	g_MentionsWait[client].id = 0;
	Mentions_Log("this server", g_MentionsWait[client].line);
	if (g_MentionsWait[client].global)
	{
		Global_DeliverOwn(client, g_MentionsWait[client].line);
	}
	else
	{
		Say_Deliver(client, g_MentionsWait[client].original, g_MentionsWait[client].team, g_MentionsWait[client].line);
	}
}

/** Server log of a line with mentions as players read it; a colour is written as #RRGGBB. */
void Mentions_Log(const char[] origin, const char[] styled)
{
	char text[CHAT_MAX_FORMATTED];
	strcopy(text, sizeof(text), styled);
	ReplaceString(text, sizeof(text), "\x01", "");
	ReplaceString(text, sizeof(text), "\x07", "#");
	ReplaceString(text, sizeof(text), "\x08", "#");
	LogMessage("Mention from %s: %s", origin, text);
}

/**
 * The mentioned player as this server draws them without the API (#1263,
 * #1259): their name in its team or dye colour (the "@" goes, as in the legacy
 * chat), colour tags taken out. No icons or name tags: only the API knows how
 * much room the line has for them. Its spaces are no-break spaces, so the line
 * never splits inside the name.
 */
static void Mentions_Name(int target, char[] out, int maxlen)
{
	char name[CHAT_MAX_NAME];
	Format_NameDye(target, name, sizeof(name));
	char clean[MAX_NAME_LENGTH];
	Format_CleanName(target, clean, sizeof(clean));
	if (StrContains(clean, CHAT_AFK_TAG) == 0)
	{
		ReplaceStringEx(name, sizeof(name), CHAT_AFK_TAG, "");
	}
	ReplaceString(name, sizeof(name), " ", "\xC2\xA0");
	strcopy(out, maxlen, name);
}

/** @mentions: the mentioned player's chat name in the line, and "X has mentioned you." for them (legacy CP_OnChatMessage). */
void Mentions_Apply(int client, char[] message, int maxlen, bool teamOnly)
{
	bool told[MAXPLAYERS + 1];
	Mentions_ForgetSounds(client);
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
		// An @ inside a word is an address, not a mention.
		int target = at > 0 && Mentions_IsWordChar(message[at - 1]) ? 0 : Mentions_Match(message[at + 1], used);
		if (target <= 0)
		{
			from = at + 1;
			continue;
		}
		// Only told to players who get the line: the team of a team line, nobody who hides the chat or muted the author.
		if (target != client && !told[target] && !g_Cache[target].hideChat && !IsClientMuted(target, client)
			&& (!teamOnly || GetClientTeam(target) == GetClientTeam(client)))
		{
			told[target] = true;
			char author[MAX_NAME_LENGTH];
			Mentions_PlainName(client, author, sizeof(author));
			g_bMentionSound[client][target] = Mentions_Tell(target, author);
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
