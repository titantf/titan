// titan-consumables: the Trivia Blitz (titantf/titan#1246). Asks the whole
// server one question, in chat and on the HUD, for TRIVIA_SECONDS. The first
// player who types a right answer in normal or team chat wins base XP
// (`xp:partyItem`, the shared capped reason of the party items). If nobody
// does, the answer is shown and nobody gets XP.
// The questions are in trivia_questions.sp, so they reach a server with the
// plugin. The match forgives case, spaces, punctuation and "the"/"a"/"an"
// (Trivia_Normalize).
// A question does not come back within TRIVIA_REPEAT on the same server: what
// was asked and when is kept in data/titan-trivia-<port>.txt, so map changes
// and restarts do not reset it. Gagged players and bots cannot win.
// One question per server at a time, server cooldown
// titan_consumables_triviablitz_cooldown. Refused (not spent) when
// every question was asked today. It ends with the round and
// with the map, and goes on when its user leaves. No damage or match changes.
// Off in MvM, Attack on Teufort and Dodgeball (Slots_ModeAllows).

#define TRIVIA_SECONDS 30
#define TRIVIA_REPEAT 86400 // seconds before a question may come back
#define TRIVIA_XP_MILLI 50000 // base 50 XP (contract `partyItem`)
#define TRIVIA_ID_LEN 32
#define TRIVIA_QUESTION_LEN 160
#define TRIVIA_ANSWER_LEN 64
#define TRIVIA_MAX_ANSWERS 10
#define TRIVIA_HUD_WIDTH 56 // letters on one HUD line: with the clock three lines (docs/game/HUD.md)

static KeyValues s_hTriviaAsked;     // id -> GetTime() it was last asked
static Handle s_hTriviaHud;
static bool s_bTriviaOn;             // a question is waiting for its answer
static int s_iTriviaLeft;            // seconds until it runs out
static int s_iTriviaAt;              // GetTime() of the last one (0 = never)
static int s_iTriviaSerial;          // ticks only the question its timer was made for
static int s_iTriviaKeys;            // spellings in s_sTriviaKeys
static char s_sTriviaKeys[TRIVIA_MAX_ANSWERS][TRIVIA_ANSWER_LEN]; // normalized
static char s_sTriviaAnswer[TRIVIA_ANSWER_LEN];                   // the one shown
static char s_sTriviaQuestion[TRIVIA_QUESTION_LEN];               // with HUD line breaks

void Trivia_Init()
{
	s_hTriviaHud = CreateHudSynchronizer();
}

/** Runs on every map start (Globals_OnMapStart): the question ends with the map. */
void Trivia_Precache()
{
	Trivia_End();
	Trivia_LoadAsked();
}

/** The question ends with the map. */
void Trivia_OnMapEnd()
{
	if (s_bTriviaOn)
	{
		LogMessage("Trivia Blitz: the map ended with %d s left", s_iTriviaLeft);
		Trivia_End();
	}
}

/** One file per port: servers of one install share the data folder. */
static void Trivia_AskedPath(char[] path, int maxlen)
{
	ConVar port = FindConVar("hostport");
	BuildPath(Path_SM, path, maxlen, "data/titan-trivia-%d.txt", port != null ? port.IntValue : 0);
}

/** Read once per plugin load; from then on memory is ahead of the file. */
static void Trivia_LoadAsked()
{
	if (s_hTriviaAsked != null)
	{
		return;
	}
	s_hTriviaAsked = new KeyValues("Asked");
	char path[PLATFORM_MAX_PATH];
	Trivia_AskedPath(path, sizeof(path));
	if (FileExists(path) && !s_hTriviaAsked.ImportFromFile(path))
	{
		LogMessage("Trivia Blitz: cannot read %s, questions of today may come back", path);
	}
}

static void Trivia_SaveAsked(const char[] id)
{
	s_hTriviaAsked.SetNum(id, GetTime());
	char path[PLATFORM_MAX_PATH];
	Trivia_AskedPath(path, sizeof(path));
	if (!s_hTriviaAsked.ExportToFile(path))
	{
		LogMessage("Trivia Blitz: cannot write %s, questions may come back after a restart", path);
	}
}

/** A random question not asked within TRIVIA_REPEAT. -1 = none left. */
static int Trivia_Pick()
{
	if (s_hTriviaAsked == null)
	{
		return -1;
	}
	int now = GetTime();
	int pick = -1;
	int count = 0;
	char id[TRIVIA_ID_LEN];
	for (int i = 0; i < sizeof(g_sTriviaBank); i++)
	{
		SplitString(g_sTriviaBank[i], "|", id, sizeof(id));
		int asked = s_hTriviaAsked.GetNum(id, 0);
		if (asked > 0 && now - asked < TRIVIA_REPEAT)
		{
			continue;
		}
		count++;
		if (GetRandomInt(1, count) == 1) // every free question has the same chance
		{
			pick = i;
		}
	}
	return pick;
}

/** Refusals before the consume: the Trivia Blitz is not spent. */
bool Trivia_CheckUsable(int client)
{
	if (Cons_RefusePayless(client, "Trivia Blitz"))
	{
		return false;
	}
	int left = Cons_CooldownLeft(s_iTriviaAt, g_cvTriviaCooldown);
	if (s_bTriviaOn)
	{
		Titan_PrintPlain(client, "\x07FF4040A Trivia Blitz is already running. The item was not consumed.");
	}
	else if (left > 0)
	{
		Cons_PrintCooldown(client, "Trivia Blitz", left);
	}
	else if (Trivia_Pick() == -1)
	{
		Titan_PrintPlain(client, "\x07FF4040Every trivia question was asked here today. Try again tomorrow. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume: the question goes out to everyone. False = refund. */
bool Trivia_Apply(int client)
{
	if (s_bTriviaOn || Cons_CooldownLeft(s_iTriviaAt, g_cvTriviaCooldown) > 0)
	{
		return false;
	}
	int pick = Trivia_Pick();
	if (pick == -1)
	{
		return false;
	}
	char id[TRIVIA_ID_LEN];
	SplitString(g_sTriviaBank[pick], "|", id, sizeof(id));
	if (!Trivia_ReadQuestion(pick))
	{
		LogMessage("Trivia Blitz: question %s has no usable answer", id);
		return false;
	}
	Trivia_SaveAsked(id);
	s_bTriviaOn = true;
	s_iTriviaAt = GetTime();
	s_iTriviaLeft = TRIVIA_SECONDS;
	s_iTriviaSerial++;
	CreateTimer(1.0, Timer_TriviaTick, s_iTriviaSerial, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s started a \x07FFD24ATrivia Blitz\x01!", name);
	Titan_PrintPlainAll("\x07FFD24A%s\x01 First right answer in chat within %d seconds wins bonus XP.", s_sTriviaQuestion, TRIVIA_SECONDS);
	LogMessage("Trivia Blitz: %L asked question %s", client, id);
	Trivia_Wrap(s_sTriviaQuestion); // from here on it is only for the HUD
	EmitSoundToAll(MEGAPHONE_SOUND);
	Trivia_ShowQuestion();
	return true;
}

/** Fills the text and spellings of question `index`. False when it has none that can be typed. */
static bool Trivia_ReadQuestion(int index)
{
	char parts[TRIVIA_MAX_ANSWERS + 2][TRIVIA_QUESTION_LEN]; // id, question, answers
	int count = ExplodeString(g_sTriviaBank[index], "|", parts, sizeof(parts), sizeof(parts[]));
	if (count < 3)
	{
		return false;
	}
	strcopy(s_sTriviaQuestion, sizeof(s_sTriviaQuestion), parts[1]);
	strcopy(s_sTriviaAnswer, sizeof(s_sTriviaAnswer), parts[2]);
	s_iTriviaKeys = 0;
	for (int i = 2; i < count; i++)
	{
		Trivia_Normalize(parts[i], s_sTriviaKeys[s_iTriviaKeys], sizeof(s_sTriviaKeys[]));
		if (s_sTriviaKeys[s_iTriviaKeys][0] != '\0')
		{
			s_iTriviaKeys++;
		}
	}
	return s_iTriviaKeys > 0;
}

/** Small letters and digits only, without the words "the", "a" and "an": "The Dead-Ringer!" = "deadringer". */
static void Trivia_Normalize(const char[] text, char[] out, int maxlen)
{
	char word[TRIVIA_ANSWER_LEN];
	int length = 0;
	int letters = 0;
	out[0] = '\0';
	for (int i = 0; ; i++)
	{
		int c = text[i];
		if (c >= 'A' && c <= 'Z')
		{
			c += 'a' - 'A';
		}
		if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'))
		{
			if (letters < sizeof(word) - 1)
			{
				word[letters++] = c;
			}
			continue;
		}
		if (c == '\'' || c < 0 || c > 127)
		{
			continue; // inside a word: an apostrophe, a letter with an accent
		}
		word[letters] = '\0';
		if (letters > 0 && !StrEqual(word, "the") && !StrEqual(word, "a") && !StrEqual(word, "an"))
		{
			length += strcopy(out[length], maxlen - length, word);
		}
		letters = 0;
		if (c == '\0')
		{
			return;
		}
	}
}

/** Breaks `text` at spaces so no HUD line is longer than TRIVIA_HUD_WIDTH (the HUD does not wrap by itself). */
static void Trivia_Wrap(char[] text)
{
	int start = 0;
	int space = -1;
	for (int i = 0; text[i] != '\0'; i++)
	{
		if (text[i] == ' ')
		{
			space = i;
		}
		if (i - start >= TRIVIA_HUD_WIDTH && space > start)
		{
			text[space] = '\n';
			start = space + 1;
		}
	}
}

static void Trivia_ShowQuestion()
{
	SetHudTextParams(-1.0, TITAN_HUD_TOP_Y, 1.3, 255, 210, 74, 255, 0, 0.0, 0.0, 0.1);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i))
		{
			ShowSyncHudText(i, s_hTriviaHud, "Trivia Blitz: %d s\n%s", s_iTriviaLeft, s_sTriviaQuestion);
		}
	}
}

/** The answer on the HUD for a few seconds, in place of the question. */
static void Trivia_ShowAnswer()
{
	SetHudTextParams(-1.0, TITAN_HUD_TOP_Y, 5.0, 255, 255, 255, 255, 0, 0.0, 0.0, 0.5);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i))
		{
			ShowSyncHudText(i, s_hTriviaHud, "Trivia Blitz\nThe answer: %s", s_sTriviaAnswer);
		}
	}
}

public Action Timer_TriviaTick(Handle timer, int serial)
{
	if (serial != s_iTriviaSerial || !s_bTriviaOn)
	{
		return Plugin_Stop;
	}
	s_iTriviaLeft--;
	bool active = Gamemode_IsRoundActive();
	if (s_iTriviaLeft > 0 && active)
	{
		Trivia_ShowQuestion();
		return Plugin_Continue;
	}
	int left = s_iTriviaLeft;
	Trivia_End();
	Trivia_ShowAnswer();
	Titan_PrintPlainAll("Nobody got the \x07FFD24ATrivia Blitz\x01 question%s. The answer: \x07FFD24A%s\x01.",
		active ? "" : " before the round ended", s_sTriviaAnswer);
	LogMessage("Trivia Blitz: nobody answered (%s, %d s left)", active ? "out of time" : "the round ended", left);
	return Plugin_Stop;
}

/** Gagged by basecomm (SourceComms gags go through it too). */
static bool Trivia_Gagged(int client)
{
	return GetFeatureStatus(FeatureType_Native, "BaseComm_IsClientGagged") == FeatureStatus_Available
		&& BaseComm_IsClientGagged(client);
}

/** Every chat line, after the chat plugins had it (titan-chat prints it): the first right answer wins. */
public void OnClientSayCommand_Post(int client, const char[] command, const char[] sArgs)
{
	if (!s_bTriviaOn || !Cons_IsHuman(client))
	{
		return;
	}
	char text[256], key[TRIVIA_ANSWER_LEN];
	strcopy(text, sizeof(text), sArgs);
	StripQuotes(text);
	TrimString(text);
	if (text[0] == '!' || text[0] == '/')
	{
		return; // a command, not an answer
	}
	Trivia_Normalize(text, key, sizeof(key));
	for (int i = 0; i < s_iTriviaKeys; i++)
	{
		if (StrEqual(key, s_sTriviaKeys[i]))
		{
			if (!Trivia_Gagged(client))
			{
				Trivia_Win(client);
			}
			return;
		}
	}
}

/** Base XP through titan-economy (boosts and caps are the server's). */
static void Trivia_Win(int client)
{
	int left = s_iTriviaLeft;
	Trivia_End();
	Trivia_ShowAnswer();
	EmitGameSoundToAll(PARTY_HORN);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s won the \x07FFD24ATrivia Blitz\x01!", name);
	Titan_PrintPlainAll("The answer: \x07FFD24A%s\x01.", s_sTriviaAnswer);
	LogMessage("Trivia Blitz: %L answered first (%d s left)", client, left);
	if (GetFeatureStatus(FeatureType_Native, "TitanEconomy_AwardXP") == FeatureStatus_Available)
	{
		TitanEconomy_AwardXP(client, TRIVIA_XP_MILLI, "partyItem");
	}
}

static void Trivia_End()
{
	s_bTriviaOn = false;
	s_iTriviaLeft = 0;
	s_iTriviaSerial++;
}
