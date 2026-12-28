// titan-chat: private messages (titantf/titan#1967): the commands and the typed line.
//   !dm <player> <message>   write to a player on any titan server, or offline
//                            (also !pm, !msg, !w, !whisper, !tell)
//   !dm <player>             read the conversation; the next chat line goes to them
//   !dm                      conversations, the players here, a search (dm_menu.sp, dm_talk.sp)
//   !r <message>             answer the last player who wrote (also !reply); with nobody
//                            to answer, !r is the bug report it always was (report.sp)
//   !pc <message>            write to the player's party (dm_party.sp)
//
// They are the conversations of titan.tf/messages. The API keeps every message and
// every rule (who may write, blocks, limits, bans); nothing is stored here.
//
// Nobody else may see the line. Listener_Say asks Dm_TakeLine before anything else
// (say.sp), so it never reaches the chat, the log, the other servers, the website's
// server chat, Discord or the console. A line with a slip in it is hidden too, and
// only its writer is told. No text of a message is ever printed to the server.

#define C_DM "\x07C9A0FF"
#define DM_STEAMID_LEN 24
/** Dm_Send: to the player's party, not to one player. */
#define DM_TO_PARTY ""
/** Seconds the next chat line stays private after a conversation was opened. */
#define DM_WRITE_SECONDS 120.0
/** Seconds after that in which one more line is held back: it was most likely meant for them. */
#define DM_GRACE_SECONDS 30.0
/** Most words of a name typed without quotes. */
#define DM_NAME_WORDS 6

/** What the next chat line of the player is for. */
enum DmMode
{
	DmMode_None = 0,
	DmMode_Write,
	DmMode_Search
}

enum struct DmState
{
	int user;                      // userid all of this belongs to: it outlives a map change
	bool told;                     // the unread line of this visit was shown
	char writer[DM_STEAMID_LEN];   // who wrote last: `!r` answers them
	char writerName[DM_NAME_LEN];
	char partner[DM_STEAMID_LEN];  // the conversation on screen
	char partnerName[DM_NAME_LEN];
	bool open;                     // the player did not leave it yet
	DmMode mode;
	float stopped;                 // when a conversation stopped taking lines by itself; -1: the map change stopped it
	char pending[DM_TEXT_LEN];     // the message of a menu that asks who is meant
	char query[DM_NAME_LEN];       // the name looked for without a message
	char held[DM_TEXT_LEN];        // the "dm Bob hi" line held back last
}

DmState g_Dm[MAXPLAYERS + 1];
static StringMap s_DmSeen[MAXPLAYERS + 1]; // SteamID64 → highest message number shown here
static int s_iDmHidden[MAXPLAYERS + 1];    // tick of the last line nobody else may see

void Dm_Init()
{
	RegConsoleCmd("sm_dm", Command_Dm, "Write to a player in private: sm_dm <player> <message>");
	RegConsoleCmd("sm_pm", Command_Dm, "Write to a player in private: sm_dm <player> <message>");
	RegConsoleCmd("sm_msg", Command_Dm, "Write to a player in private: sm_dm <player> <message>");
	RegConsoleCmd("sm_w", Command_Dm, "Write to a player in private: sm_dm <player> <message>");
	RegConsoleCmd("sm_whisper", Command_Dm, "Write to a player in private: sm_dm <player> <message>");
	RegConsoleCmd("sm_tell", Command_Dm, "Write to a player in private: sm_dm <player> <message>");
	RegConsoleCmd("sm_r", Command_DmAnswer, "Answer the last player who wrote to you in private: sm_r <message>");
	RegConsoleCmd("sm_reply", Command_DmAnswer, "Answer the last player who wrote to you in private: sm_r <message>");
	RegConsoleCmd("sm_pc", Command_DmParty, "Write to your party, or read its chat: sm_pc [message]");
}

/** Forgets what the player before in this slot did. First in everything that reads g_Dm. */
void Dm_Own(int client)
{
	int user = GetClientUserId(client);
	if (g_Dm[client].user != user)
	{
		DmState fresh;
		fresh.user = user;
		g_Dm[client] = fresh;
		delete s_DmSeen[client];
	}
}

void Dm_OnDisconnect(int client)
{
	bool writing = g_Dm[client].mode == DmMode_Write || Dm_JustStopped(client);
	g_Dm[client].mode = DmMode_None;
	g_Dm[client].open = false;
	g_Dm[client].stopped = writing ? -1.0 : 0.0;
	DmMenu_OnDisconnect(client);
}

/** Back after a map change that closed a conversation: the next line was most likely meant for it. */
void Dm_OnPutInServer(int client)
{
	if (IsFakeClient(client))
	{
		return;
	}
	Dm_Own(client);
	if (g_Dm[client].stopped < 0.0)
	{
		// Loading and choosing a team take a while: as long as an open conversation waits.
		g_Dm[client].stopped = GetEngineTime() + DM_WRITE_SECONDS - DM_GRACE_SECONDS;
	}
}

/** The highest message of `partner` the player saw in this game: answering counts it as read. */
int Dm_Seen(int client, const char[] partner)
{
	int seq = 0;
	if (s_DmSeen[client] != null)
	{
		s_DmSeen[client].GetValue(partner, seq);
	}
	return seq;
}

void Dm_SetSeen(int client, const char[] partner, int seq)
{
	if (s_DmSeen[client] == null)
	{
		s_DmSeen[client] = new StringMap();
	}
	if (seq > Dm_Seen(client, partner))
	{
		s_DmSeen[client].SetValue(partner, seq);
	}
}

/* ------------------------------ typed lines -------------------------------- */

/** Nobody else sees the line `client` typed in this tick: it is private, or blocked. */
void Dm_SetHidden(int client)
{
	s_iDmHidden[client] = GetGameTickCount();
}

/** TitanChat_IsPrivate: other plugins ask it before (or after) titan-chat saw the line. */
public any Native_IsPrivate(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (!Chat_IsHuman(client))
	{
		return false;
	}
	char text[CHAT_MAX_MESSAGE];
	GetNativeString(2, text, sizeof(text));
	StripQuotes(text);
	TrimString(text);
	Dm_Own(client);
	return s_iDmHidden[client] == GetGameTickCount() || Titan_IsPrivateLine(text) || Capture_IsActive(client)
		|| Dm_JustStopped(client) || Dm_IsBareLine(client, text);
}

/** A conversation stopped taking lines by itself a moment ago. */
static bool Dm_JustStopped(int client)
{
	return g_Dm[client].stopped > 0.0 && GetEngineTime() - g_Dm[client].stopped < DM_GRACE_SECONDS;
}

/**
 * True when nobody may see `message`, the line `client` typed. A right "!dm" is
 * run by SourceMod after this; everything else that looks like one is answered here.
 */
bool Dm_TakeLine(int client, const char[] message)
{
	char word[PRIVATE_WORD_LEN];
	int rest;
	TitanPrivateLine kind = Titan_ParsePrivateLine(message, word, rest);
	if (kind == PrivateLine_No)
	{
		return false;
	}
	int which = Titan_PrivateWord(word);
	if (IsChatTrigger())
	{
		// Not one of ours: another plugin has a command of that name.
		return which > 0;
	}
	if (kind == PrivateLine_Command)
	{
		// "!DM Bob hi": SourceMod knows the command in small letters only.
		if (which == 3)
		{
			DmParty_Run(client, message[Dm_SkipSpaces(message, rest)]);
			return true;
		}
		Dm_Run(client, which == 2, message[Dm_SkipSpaces(message, rest)]);
		return true;
	}
	Dm_Hint(client, Titan_IsPartySlip(word));
	return true;
}

static void Dm_Hint(int client, bool party)
{
	if (party)
	{
		Chat_Reply(client, "Nobody saw that line and nothing was sent. Write to your party with %s!pc <message>%s.", C_BLUE, C_WHITE);
		return;
	}
	Chat_Reply(client, "Nobody saw that line and nothing was sent. Write in private with %s!dm <player> <message>%s, answer with %s!r <message>%s.",
		C_BLUE, C_WHITE, C_BLUE, C_WHITE);
}

/**
 * True when an ordinary line is held back once: "dm Bob hi" without the "!", or
 * a line typed just after a conversation stopped taking them.
 */
bool Dm_HoldLine(int client, const char[] message)
{
	Dm_Own(client);
	if (IsChatTrigger())
	{
		return false;
	}
	bool stopped = Dm_JustStopped(client);
	g_Dm[client].stopped = 0.0;
	if (stopped)
	{
		Chat_Reply(client, "Your conversation with %s was closed, so nobody saw that line. Write %s!dm%s to go on, or type it again to show it in chat.",
			g_Dm[client].partnerName, C_BLUE, C_WHITE);
		return true;
	}
	if (!Dm_IsBareLine(client, message))
	{
		return false;
	}
	if (StrEqual(g_Dm[client].held, message))
	{
		g_Dm[client].held[0] = '\0';
		return false;
	}
	strcopy(g_Dm[client].held, sizeof(DmState::held), message);
	Chat_Reply(client, "Nobody saw that line. Put a %s!%s in front to send it in private, or type it again to show it in chat.", C_BLUE, C_WHITE);
	return true;
}

/** "dm Bob hi" with the name of a player on this server. */
static bool Dm_IsBareLine(int client, const char[] message)
{
	static const char words[][] = { "dm", "pm", "msg", "whisper" };
	for (int i = 0; i < sizeof(words); i++)
	{
		int at = Dm_AfterName(message, words[i]);
		if (at < 0)
		{
			continue;
		}
		char name[DM_NAME_LEN];
		int found[MAXPLAYERS + 1];
		DmFit fit;
		int text;
		if (Dm_WholeNames(client, message[at], text, found) > 0)
		{
			return true;
		}
		text = Dm_FirstWords(message[at], 1, name, sizeof(name));
		return text > 0 && message[at + text] != '\0' && strlen(name) >= 3
			&& Dm_PartNames(client, name, false, found, fit) > 0 && fit >= DmFit_Word;
	}
	return false;
}

/* -------------------------------- commands --------------------------------- */

public Action Command_Dm(int client, int args)
{
	if (Chat_IsHuman(client))
	{
		char text[DM_TEXT_LEN];
		GetCmdArgString(text, sizeof(text));
		Dm_Run(client, false, text);
	}
	return Plugin_Handled;
}

public Action Command_DmAnswer(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	Dm_Own(client);
	char name[16];
	GetCmdArg(0, name, sizeof(name));
	if (g_Dm[client].writer[0] == '\0' && StrEqual(name, "sm_r", false))
	{
		if (args > 0)
		{
			Chat_Reply(client, "Nobody wrote to you here yet, so this is a bug report. Write to a player with %s!dm <player> <message>%s.", C_BLUE, C_WHITE);
		}
		return Command_Report(client, args);
	}
	char text[DM_TEXT_LEN];
	GetCmdArgString(text, sizeof(text));
	Dm_Run(client, true, text);
	return Plugin_Handled;
}

/** `typed` is what follows the command. */
void Dm_Run(int client, bool answer, const char[] typed)
{
	Dm_Own(client);
	char line[DM_TEXT_LEN];
	strcopy(line, sizeof(line), typed);
	Chat_StripColorBytes(line);
	Titan_Utf8Clean(line);
	TrimString(line);
	if (!g_bApi)
	{
		Chat_Reply(client, "Private messages do not work right now. Nothing was sent.");
		return;
	}
	if (!answer)
	{
		if (line[0] == '\0')
		{
			DmMenu_List(client);
		}
		else
		{
			Dm_Pick(client, line);
		}
		return;
	}
	StripQuotes(line);
	TrimString(line);
	if (g_Dm[client].writer[0] == '\0')
	{
		if (line[0] != '\0')
		{
			Chat_Reply(client, "Nobody wrote to you here yet, so nothing was sent. Write to a player with %s!dm <player> <message>%s.", C_BLUE, C_WHITE);
		}
		DmMenu_List(client);
		return;
	}
	Dm_To(client, g_Dm[client].writer, g_Dm[client].writerName, line);
}

/** Sends `text`, or opens the conversation when there is none. */
void Dm_To(int client, const char[] partner, const char[] name, const char[] text)
{
	if (text[0] == '\0')
	{
		DmMenu_Open(client, partner, name);
		return;
	}
	Dm_Send(client, partner, name, text);
}
