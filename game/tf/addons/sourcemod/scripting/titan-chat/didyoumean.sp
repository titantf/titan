// titan-chat: "Did you mean !ready?" (#1959). A player types "!word" or "/word" and no plugin
// answers it: a small menu offers the closest command that is on this server, works in this mode and
// that this player may use. "Yes" runs it as if typed, with the words after it; "Show another" goes
// to the next one; "Never mind" closes, and the same word opens no menu again until the map changes.
// The rules are in didyoumean-pure.sp. Names and descriptions come from the server's own command list.
//
// Counted per server in data/titan-didyoumean.txt, words only, never who typed them: the commands
// used (for ties) and the wrong words, which staff read with sm_wrongwords to add other names.

#define DYM_SECONDS 15        // the menu closes by itself
#define DYM_WAIT 5.0          // seconds between two answers to one player
#define DYM_MATCHES 5         // commands "Show another" can reach
#define DYM_FILE "data/titan-didyoumean.txt"
#define DYM_MAX_WORDS 500     // of each kind in the file
#define DYM_TOP_WORDS 20      // sm_wrongwords

native bool NativeVotes_IsVoteInProgress();

static GlobalForward s_hUnknown;
static StringMap s_hUsed;      // up to the last map: the same word gets the same answer all map
static StringMap s_hUsedNow;   // this map
static StringMap s_hWrong;
static StringMap s_hDismissed; // "<userid> <word>"
static ArrayList s_hMatches[MAXPLAYERS + 1];
static int s_iShown[MAXPLAYERS + 1];
static char s_sWord[MAXPLAYERS + 1][DYM_WORD];
static char s_sRest[MAXPLAYERS + 1][CHAT_MAX_MESSAGE];
static float s_fAnswered[MAXPLAYERS + 1];

void Dym_AskPluginLoad()
{
	MarkNativeAsOptional("NativeVotes_IsVoteInProgress");
}

void Dym_Init()
{
	s_hUnknown = new GlobalForward("TitanChat_OnUnknownCommand", ET_Hook, Param_Cell, Param_String, Param_String);
	s_hUsed = new StringMap();
	s_hUsedNow = new StringMap();
	s_hWrong = new StringMap();
	s_hDismissed = new StringMap();
	Dym_Read();
	RegAdminCmd("sm_wrongwords", Command_WrongWords, ADMFLAG_GENERIC, "Words players typed as a command that does not exist, or what one of them offers: sm_wrongwords [word]");
}

void Dym_OnMapStart()
{
	s_hDismissed.Clear();
}

void Dym_OnMapEnd()
{
	Dym_Write();
}

void Dym_OnDisconnect(int client)
{
	delete s_hMatches[client];
	s_fAnswered[client] = 0.0;
}

/** Every plugin of the map is loaded: one line for the server log. */
void Dym_OnConfigsExecuted()
{
	int commands = 0;
	DymCommand command;
	CommandIterator it = new CommandIterator();
	while (it.Next())
	{
		if (Dym_ReadCommand(it, command) && Dym_IsAllowed(0, command, it.Flags))
		{
			commands++;
		}
	}
	delete it;
	ArrayList matches = Dym_FindMatches(0, "autoready");
	char offer[DYM_NAME + 8] = "nothing";
	if (matches.Length > 0)
	{
		matches.GetArray(0, command);
		FormatEx(offer, sizeof(offer), "!%s", command.name);
	}
	delete matches;
	LogMessage("Did you mean: %d player commands, %d other names, %d wrong words counted; !autoready offers %s",
		commands, DymPure_OtherNames(), s_hWrong.Size, offer);
}

/** say.sp: a line that runs a command. */
void Dym_OnCommand(const char[] line)
{
	char word[DYM_WORD], rest[CHAT_MAX_MESSAGE];
	if (DymPure_Split(line, word, sizeof(word), rest, sizeof(rest)))
	{
		Dym_Count(s_hUsedNow, word);
	}
}

/** say.sp: "!word" or "/word" that is no command. Answered a frame later, when every plugin has seen the line. */
void Dym_OnUnknown(int client, const char[] line)
{
	char word[DYM_WORD], rest[CHAT_MAX_MESSAGE];
	if (!DymPure_Split(line, word, sizeof(word), rest, sizeof(rest)))
	{
		return;
	}
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteString(word);
	pack.WriteString(rest);
	pack.WriteString(line);
	RequestFrame(Frame_DidYouMean, pack);
}

public void Frame_DidYouMean(DataPack pack)
{
	char word[DYM_WORD], rest[CHAT_MAX_MESSAGE], line[CHAT_MAX_MESSAGE];
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	pack.ReadString(word, sizeof(word));
	pack.ReadString(rest, sizeof(rest));
	pack.ReadString(line, sizeof(line));
	delete pack;
	if (client == 0 || !IsClientInGame(client) || Dym_IsHandled(client, word, line))
	{
		return;
	}
	Dym_Count(s_hWrong, word);
	float now = GetEngineTime();
	bool dismissed = Dym_IsDismissed(client, word);
	if (DymPure_Answer(false, dismissed, now - s_fAnswered[client], DYM_WAIT, 1, false) == DymAnswer_Nothing)
	{
		return; // no need to look for a command
	}
	ArrayList matches = Dym_FindMatches(client, word);
	switch (DymPure_Answer(false, dismissed, now - s_fAnswered[client], DYM_WAIT, matches.Length, Dym_IsBusy(client)))
	{
		case DymAnswer_Menu:
		{
			s_fAnswered[client] = now;
			delete s_hMatches[client];
			s_hMatches[client] = matches;
			strcopy(s_sWord[client], sizeof(s_sWord[]), word);
			strcopy(s_sRest[client], sizeof(s_sRest[]), rest);
			Dym_Show(client, 0);
			return;
		}
		case DymAnswer_Line:
		{
			s_fAnswered[client] = now;
			DymCommand command;
			matches.GetArray(0, command);
			Chat_Reply(client, "Did you mean %s!%s%s?", C_BLUE, command.name, C_WHITE);
		}
	}
	delete matches;
}

/** Does a plugin answer this word without a command (a say sound, a vote's word)? */
static bool Dym_IsHandled(int client, const char[] word, const char[] line)
{
	if (StrEqual(word, "spoiler")) // say.sp
	{
		return true;
	}
	Action answer = Plugin_Continue;
	Call_StartForward(s_hUnknown);
	Call_PushCell(client);
	Call_PushString(word);
	Call_PushString(line);
	Call_Finish(answer);
	return answer >= Plugin_Handled;
}

/** A vote runs or the player has a menu open: nothing may open over it. */
static bool Dym_IsBusy(int client)
{
	return IsVoteInProgress() || GetClientMenu(client) != MenuSource_None || Capture_IsActive(client)
		|| (GetFeatureStatus(FeatureType_Native, "NativeVotes_IsVoteInProgress") == FeatureStatus_Available && NativeVotes_IsVoteInProgress());
}

/** Name and description of the command the iterator is at; false when it is no chat command. */
static bool Dym_ReadCommand(CommandIterator it, DymCommand command)
{
	char name[64];
	it.GetName(name, sizeof(name));
	if (strncmp(name, "sm_", 3) != 0 || strlen(name[3]) >= DYM_NAME)
	{
		return false;
	}
	strcopy(command.name, sizeof(command.name), name[3]);
	it.GetDescription(command.desc, sizeof(command.desc));
	return true;
}

/** Works here and `client` may use it. Client 0: every player may. */
static bool Dym_IsAllowed(int client, DymCommand command, int flags)
{
	char name[DYM_NAME + 4];
	FormatEx(name, sizeof(name), "sm_%s", command.name);
	bool access;
	if (client > 0)
	{
		access = CheckCommandAccess(client, name, flags);
	}
	else
	{
		GetCommandOverride(name, Override_Command, flags);
		access = flags == 0;
	}
	return DymPure_Allowed(command.name, command.desc, access, access && Dym_FitsMode(name, command.desc));
}

/** Not a command of another mode, by its description and by the tips that name it. */
static bool Dym_FitsMode(const char[] name, const char[] desc)
{
	char tag[8];
	DymPure_DescriptionMode(desc, tag, sizeof(tag));
	return (tag[0] == '\0' || Tips_ModeTag(tag)) && Tips_FitsMode(name);
}

/** The commands `word` may stand for, best first. The caller deletes the list. */
static ArrayList Dym_FindMatches(int client, const char[] word)
{
	ArrayList matches = new ArrayList(sizeof(DymCommand));
	DymCommand command;
	CommandIterator it = new CommandIterator();
	while (it.Next())
	{
		if (!Dym_ReadCommand(it, command))
		{
			continue;
		}
		command.score = DymPure_Score(word, command.name);
		if (command.score == DYM_NO_MATCH || !Dym_IsAllowed(client, command, it.Flags))
		{
			continue;
		}
		command.used = Dym_Counted(s_hUsed, command.name);
		DymPure_Add(matches, command, DYM_MATCHES);
	}
	delete it;
	return matches;
}

static void Dym_Show(int client, int index)
{
	DymCommand command;
	s_iShown[client] = index;
	s_hMatches[client].GetArray(index, command);
	char title[DYM_NAME + 24], desc[DYM_DESC], wrapped[DYM_DESC + 16];
	FormatEx(title, sizeof(title), "Did you mean !%s?", command.name);
	DymPure_Describe(command.desc, desc, sizeof(desc));
	Titan_WrapText(desc, wrapped, sizeof(wrapped));
	Menu menu = new Menu(Menu_DidYouMean);
	TitanMenu_SetTitle(menu, title, wrapped);
	menu.AddItem("yes", "Yes");
	if (index + 1 < s_hMatches[client].Length)
	{
		menu.AddItem("next", "Show another");
	}
	menu.AddItem("no", "Never mind");
	menu.Pagination = MENU_NO_PAGINATION;
	menu.ExitButton = false;
	menu.Display(client, DYM_SECONDS);
}

public int Menu_DidYouMean(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && s_hMatches[client] != null)
	{
		char choice[8];
		menu.GetItem(item, choice, sizeof(choice));
		if (StrEqual(choice, "next"))
		{
			Dym_Show(client, s_iShown[client] + 1);
		}
		else if (StrEqual(choice, "yes"))
		{
			Dym_Run(client);
		}
		else
		{
			char key[DYM_WORD + 12];
			Dym_DismissedKey(client, s_sWord[client], key, sizeof(key));
			s_hDismissed.SetValue(key, 1);
		}
	}
	return 0;
}

/** Runs the command shown as if the player typed it, with what they typed after the word. */
static void Dym_Run(int client)
{
	DymCommand command;
	s_hMatches[client].GetArray(s_iShown[client], command);
	FakeClientCommand(client, "say /%s%s%s", command.name, s_sRest[client][0] == '\0' ? "" : " ", s_sRest[client]);
}

static void Dym_DismissedKey(int client, const char[] word, char[] key, int maxlength)
{
	FormatEx(key, maxlength, "%d %s", GetClientUserId(client), word);
}

static bool Dym_IsDismissed(int client, const char[] word)
{
	char key[DYM_WORD + 12];
	Dym_DismissedKey(client, word, key, sizeof(key));
	return Dym_Counted(s_hDismissed, key) > 0;
}

static int Dym_Counted(StringMap counts, const char[] word)
{
	int count;
	return counts.GetValue(word, count) ? count : 0;
}

static void Dym_Count(StringMap counts, const char[] word, int more = 1)
{
	counts.SetValue(word, Dym_Counted(counts, word) + more);
}

static void Dym_Read()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), DYM_FILE);
	KeyValues file = new KeyValues("DidYouMean");
	if (file.ImportFromFile(path))
	{
		Dym_ReadCounts(file, "used", s_hUsed);
		Dym_ReadCounts(file, "wrong", s_hWrong);
	}
	delete file;
}

static void Dym_ReadCounts(KeyValues file, const char[] section, StringMap counts)
{
	char word[DYM_WORD];
	file.Rewind();
	if (!file.JumpToKey(section) || !file.GotoFirstSubKey(false))
	{
		return;
	}
	do
	{
		file.GetSectionName(word, sizeof(word));
		counts.SetValue(word, file.GetNum(NULL_STRING));
	}
	while (file.GotoNextKey(false));
}

static void Dym_Write()
{
	char word[DYM_WORD];
	StringMapSnapshot words = s_hUsedNow.Snapshot();
	for (int i = 0; i < words.Length; i++)
	{
		words.GetKey(i, word, sizeof(word));
		Dym_Count(s_hUsed, word, Dym_Counted(s_hUsedNow, word));
	}
	delete words;
	s_hUsedNow.Clear();
	KeyValues file = new KeyValues("DidYouMean");
	Dym_WriteCounts(file, "used", s_hUsed, DYM_MAX_WORDS);
	Dym_WriteCounts(file, "wrong", s_hWrong, DYM_MAX_WORDS);
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), DYM_FILE);
	if (!file.ExportToFile(path))
	{
		LogError("Did you mean: cannot write %s", path);
	}
	delete file;
}

/** Writes the `max` words with the highest counts and forgets the others. */
static void Dym_WriteCounts(KeyValues file, const char[] section, StringMap counts, int max)
{
	ArrayList words = Dym_Sorted(counts);
	char word[DYM_WORD];
	file.Rewind();
	file.JumpToKey(section, true);
	for (int i = 0; i < words.Length; i++)
	{
		words.GetString(i, word, sizeof(word));
		if (i < max)
		{
			file.SetNum(word, Dym_Counted(counts, word));
		}
		else
		{
			counts.Remove(word);
		}
	}
	file.Rewind();
	delete words;
}

/** The words of `counts`, the highest count first. The caller deletes the list. */
static ArrayList Dym_Sorted(StringMap counts)
{
	ArrayList words = new ArrayList(ByteCountToCells(DYM_WORD));
	char word[DYM_WORD];
	StringMapSnapshot keys = counts.Snapshot();
	for (int i = 0; i < keys.Length; i++)
	{
		keys.GetKey(i, word, sizeof(word));
		words.PushString(word);
	}
	delete keys;
	words.SortCustom(Sort_ByCount, counts);
	return words;
}

public int Sort_ByCount(int index1, int index2, Handle array, Handle counts)
{
	char a[DYM_WORD], b[DYM_WORD];
	view_as<ArrayList>(array).GetString(index1, a, sizeof(a));
	view_as<ArrayList>(array).GetString(index2, b, sizeof(b));
	int difference = Dym_Counted(view_as<StringMap>(counts), b) - Dym_Counted(view_as<StringMap>(counts), a);
	return difference != 0 ? difference : strcmp(a, b);
}

public Action Command_WrongWords(int client, int args)
{
	char word[DYM_WORD];
	if (args > 0)
	{
		GetCmdArg(1, word, sizeof(word));
		for (int i = 0; word[i] != '\0'; i++)
		{
			word[i] = CharToLower(word[i]);
		}
		DymCommand command;
		ArrayList matches = Dym_FindMatches(0, word);
		ReplyToCommand(client, "%s!%s: typed %d times, offers a player %d commands here.", TITAN_TAG_PLAIN, word, Dym_Counted(s_hWrong, word), matches.Length);
		for (int i = 0; i < matches.Length; i++)
		{
			matches.GetArray(i, command);
			ReplyToCommand(client, "%s%d. !%s: %s", TITAN_TAG_PLAIN, i + 1, command.name, command.desc);
		}
		delete matches;
		return Plugin_Handled;
	}
	ArrayList words = Dym_Sorted(s_hWrong);
	ReplyToCommand(client, "%s%d wrong words typed on this server, the most typed first:", TITAN_TAG_PLAIN, words.Length);
	for (int i = 0; i < words.Length && i < DYM_TOP_WORDS; i++)
	{
		words.GetString(i, word, sizeof(word));
		ReplyToCommand(client, "%s!%s: %d", TITAN_TAG_PLAIN, word, Dym_Counted(s_hWrong, word));
	}
	delete words;
	return Plugin_Handled;
}
