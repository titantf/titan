// titan-minigames: trivia (legacy titan/champion/minigame/{variable,trivia}.sp,
// admin commands from titan/admin/command.sp:56-57).
//
// `sm_trivia [mode]` (root) starts a battle: a category vote (Random + the 24
// OpenTDB categories, shuffled), a 10 s countdown, then a question menu for
// everyone (30 s; 10 s "FLASH" rounds pick a hard question). Correct answers
// are ranked by speed; placements and gold are announced like the legacy
// module, which never granted them (no currency moves). `sm_triviac <id>`
// (root) refetches questions of one category. Questions: OpenTDB, base64.
// The legacy periodic auto-start (core.sp:1169) was commented out: not ported.

#define TRIVIA_MIN_PLAYERS   5
#define TRIVIA_QUESTIONS     10
#define TRIVIA_URL           "https://opentdb.com/api.php"

static JSONArray s_Questions;
static int s_Current = -1;
static int s_NextPlacement;
static int s_Placement[MAXPLAYERS + 1];
static int s_FastestGold;
static int s_SpeedGold;
static int s_CorrectGold;
static float s_TimeLimit;
static char s_Question[256];
static char s_Answer[256];

static const char s_CategoryNames[][] =
{
	"General Knowledge",
	"Entertainment: Books",
	"Entertainment: Film",
	"Entertainment: Music",
	"Entertainment: Musicals and Theatres",
	"Entertainment: Television",
	"Entertainment: Video Games",
	"Entertainment: Board Games",
	"Science & Nature",
	"Science: Computers",
	"Science: Mathematics",
	"Mythology",
	"Sports",
	"Geography",
	"History",
	"Politics",
	"Art",
	"Celebrities",
	"Animals",
	"Vehicles",
	"Entertainment: Comics",
	"Science: Gadgets",
	"Entertainment: Japanese Anime and Manga",
	"Entertainment: Cartoon and Animations"
};

// OpenTDB category ids, same order as s_CategoryNames.
static const int s_CategoryIds[] = { 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32 };

void Trivia_Init()
{
	RegAdminCmd("sm_trivia", Command_Trivia, ADMFLAG_ROOT, "Start a trivia battle: sm_trivia [mode: 1 normal, 2 flash]");
	RegAdminCmd("sm_triviac", Command_TriviaCategory, ADMFLAG_ROOT, "Load trivia questions of an OpenTDB category: sm_triviac <id>");
	Trivia_Fetch(-1);
}

void Trivia_Cleanup()
{
	delete s_Questions;
}

void Trivia_OnMapStart()
{
	PrecacheSound(CASINO_SND_CHEER, true);
}

void Trivia_ResetClient(int client)
{
	s_Placement[client] = 0;
}

/* -------------------------------- questions -------------------------------- */

static void Trivia_Fetch(int category)
{
	s_Current = -1;
	HTTPRequest request = new HTTPRequest(TRIVIA_URL);
	request.AppendQueryParam("amount", "%d", TRIVIA_QUESTIONS);
	request.AppendQueryParam("encode", "base64");
	if (category > 0)
	{
		request.AppendQueryParam("category", "%d", category);
	}
	request.Timeout = 10;
	request.Get(Trivia_OnQuestions);
}

public void Trivia_OnQuestions(HTTPResponse response, any value, const char[] error)
{
	// Status first: Data raises a native error on a non-JSON body.
	if (error[0] != '\0' || response.Status != HTTPStatus_OK)
	{
		LogError("trivia: OpenTDB request failed (%d) %s", response.Status, error);
		return;
	}
	JSONObject root = view_as<JSONObject>(response.Data);
	if (root == null || !root.HasKey("results"))
	{
		LogError("trivia: OpenTDB returned no results");
		return;
	}
	delete s_Questions;
	s_Questions = view_as<JSONArray>(root.Get("results"));
}

/** A field of a question, base64-decoded and stripped of control bytes. */
static void Trivia_Field(JSONObject question, const char[] key, char[] out, int maxlen)
{
	char encoded[512];
	question.GetString(key, encoded, sizeof(encoded));
	Minigames_DecodeBase64(encoded, out, maxlen);
	TitanAPI_SanitizeRemoteText(out, maxlen);
}

/* --------------------------------- commands -------------------------------- */

public Action Command_Trivia(int client, int args)
{
	char arg[16];
	GetCmdArgString(arg, sizeof(arg));
	StripQuotes(arg);
	CreateTimer(0.1, Timer_TriviaStart, StringToInt(arg), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Command_TriviaCategory(int client, int args)
{
	char arg[16];
	GetCmdArgString(arg, sizeof(arg));
	StripQuotes(arg);
	Trivia_Fetch(StringToInt(arg));
	ReplyToCommand(client, "[Titan] Trivia category has been updated.");
	return Plugin_Handled;
}

/* ---------------------------------- battle --------------------------------- */

public Action Timer_TriviaStart(Handle timer, int force)
{
	if (force <= 0 && Minigames_HumanCount() < TRIVIA_MIN_PLAYERS)
	{
		return Plugin_Stop;
	}
	if (!IsVoteInProgress())
	{
		Menu vote = new Menu(Trivia_VoteHandler, MENU_ACTIONS_ALL);
		vote.SetTitle("Vote for a trivia category!\n \n");
		vote.AddItem("-1", "Random");
		int order[sizeof(s_CategoryIds)];
		for (int i = 0; i < sizeof(order); i++)
		{
			order[i] = i;
		}
		for (int i = sizeof(order) - 1; i > 0; i--)
		{
			int j = GetRandomInt(0, i);
			int tmp = order[i];
			order[i] = order[j];
			order[j] = tmp;
		}
		char info[8];
		for (int i = 0; i < sizeof(order); i++)
		{
			IntToString(order[i], info, sizeof(info));
			vote.AddItem(info, s_CategoryNames[order[i]]);
		}
		PrintCenterTextAll("Vote for a trivia category!");
		vote.DisplayVoteToAll(10);
	}
	CreateTimer(0.1, Timer_TriviaEndQuestion, _, TIMER_FLAG_NO_MAPCHANGE);
	Casino_ChatAll("A new trivia battle will begin in 10 seconds.");
	CreateTimer(13.0, Timer_TriviaQuestion, force, TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(8.0, Timer_TriviaWarning, 5, TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Stop;
}

public int Trivia_VoteHandler(Menu menu, MenuAction action, int param1, int param2)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_VoteEnd)
	{
		char info[8];
		menu.GetItem(param1, info, sizeof(info));
		int index = StringToInt(info);
		if (index < 0 || index >= sizeof(s_CategoryIds))
		{
			Trivia_Fetch(-1);
			Casino_ChatAll("%sThe trivia question will be randomly selected.", CASINO_TAG);
			PrintCenterTextAll("The trivia question will be randomly selected");
		}
		else
		{
			Trivia_Fetch(s_CategoryIds[index]);
			Casino_ChatAll("%sThe trivia question will be selected from %s.", CASINO_TAG, s_CategoryNames[index]);
			PrintCenterTextAll("The trivia question will be selected from %s", s_CategoryNames[index]);
		}
	}
	return 0;
}

public Action Timer_TriviaWarning(Handle timer, int secondsLeft)
{
	Casino_ChatAll("Trivia starts in %s%d %sseconds.", CASINO_GREY, secondsLeft, CASINO_WHITE);
	if (secondsLeft > 1)
	{
		CreateTimer(1.0, Timer_TriviaWarning, secondsLeft - 1, TIMER_FLAG_NO_MAPCHANGE);
	}
	return Plugin_Stop;
}

/** Index of a hard question for a flash round (random start, first hard one). */
static int Trivia_PickHard()
{
	int count = s_Questions.Length;
	int start = GetRandomInt(0, count - 1);
	char difficulty[16];
	for (int n = 0; n < count; n++)
	{
		int index = (start + n) % count;
		JSONObject question = view_as<JSONObject>(s_Questions.Get(index));
		Trivia_Field(question, "difficulty", difficulty, sizeof(difficulty));
		delete question;
		if (StrEqual(difficulty, "hard", false))
		{
			return index;
		}
	}
	return start;
}

public Action Timer_TriviaQuestion(Handle timer, int force)
{
	if (s_Questions == null || s_Questions.Length == 0)
	{
		Casino_ChatAll("%sTrivia is unavailable right now.", CASINO_GREY);
		return Plugin_Stop;
	}
	int mode = force > 0 ? force : 1;
	if (force <= 0 && s_Current > 5 && GetRandomInt(1, 10) == 5)
	{
		mode = 2;
	}
	int index;
	if (mode == 2)
	{
		index = Trivia_PickHard();
		s_TimeLimit = 10.0;
	}
	else
	{
		if (s_Current > 8)
		{
			Trivia_Fetch(-1);
		}
		s_Current++;
		index = s_Current % s_Questions.Length;
		s_TimeLimit = 30.0;
	}
	JSONObject question = view_as<JSONObject>(s_Questions.Get(index));
	char category[256], difficulty[16];
	Trivia_Field(question, "category", category, sizeof(category));
	Trivia_Field(question, "difficulty", difficulty, sizeof(difficulty));
	difficulty[0] = CharToUpper(difficulty[0]);
	if (StrEqual(difficulty, "Hard"))
	{
		s_FastestGold = 100;
		s_SpeedGold = 3;
		s_CorrectGold = 30;
	}
	else if (StrEqual(difficulty, "Medium"))
	{
		s_FastestGold = 75;
		s_SpeedGold = 2;
		s_CorrectGold = 20;
	}
	else
	{
		s_FastestGold = 50;
		s_SpeedGold = 1;
		s_CorrectGold = 10;
	}
	Trivia_Field(question, "question", s_Question, sizeof(s_Question));
	Trivia_Field(question, "correct_answer", s_Answer, sizeof(s_Answer));

	char answers[4][256];
	JSONArray incorrect = view_as<JSONArray>(question.Get("incorrect_answers"));
	int wrong = incorrect.Length > 3 ? 3 : incorrect.Length;
	char encoded[512];
	for (int i = 0; i < wrong; i++)
	{
		incorrect.GetString(i, encoded, sizeof(encoded));
		Minigames_DecodeBase64(encoded, answers[i], sizeof(answers[]));
		TitanAPI_SanitizeRemoteText(answers[i], sizeof(answers[]));
	}
	delete incorrect;
	delete question;
	// Put the correct answer at a random position.
	int correct = GetRandomInt(0, wrong);
	strcopy(answers[wrong], sizeof(answers[]), answers[correct]);
	strcopy(answers[correct], sizeof(answers[]), s_Answer);

	s_NextPlacement = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		s_Placement[i] = 0;
		if (!Casino_IsHuman(i))
		{
			continue;
		}
		Menu menu = new Menu(Trivia_AnswerHandler);
		menu.SetTitle("Trivia!\n \nMode: %s (Difficulty: %s)\nTime Limit: %.0fs\n \nCategory:\n - %s\n \nRewards:\n - First to Answer\n   + %d Gold\n \n - Correct Answer\n   + %d Gold\n \n%s",
			mode == 1 ? "Normal" : "FLASH", difficulty, s_TimeLimit, category, s_FastestGold, s_CorrectGold, s_Question);
		for (int a = 0; a <= wrong; a++)
		{
			if (answers[a][0] != '\0')
			{
				menu.AddItem(answers[a], answers[a]);
			}
		}
		menu.ExitBackButton = false;
		menu.Display(i, RoundFloat(s_TimeLimit));
	}
	CreateTimer(s_TimeLimit, Timer_TriviaEndQuestion, _, TIMER_FLAG_NO_MAPCHANGE);
	Casino_ChatAll("%sQ: %s%s", CASINO_GREY, CASINO_WHITE, s_Question);
	return Plugin_Stop;
}

public int Trivia_AnswerHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select && s_Answer[0] != '\0' && s_Placement[client] == 0)
	{
		char choice[256];
		menu.GetItem(param, choice, sizeof(choice));
		if (StrEqual(choice, s_Answer))
		{
			s_NextPlacement++;
			s_Placement[client] = s_NextPlacement;
			if (s_NextPlacement == 1)
			{
				Casino_ChatAll("%s%N was the first to get the correct answer.", CASINO_GREEN2, client);
			}
			else
			{
				char ordinal[16];
				Titan_Ordinal(s_NextPlacement, ordinal, sizeof(ordinal));
				Casino_ChatAll("%s%N was %s to get the correct answer.", CASINO_GREEN2, client, ordinal);
			}
			EmitSoundToAll(CASINO_SND_CHEER, client);
		}
		else
		{
			Casino_ChatAll("%s%N did not get the answer.", CASINO_RED, client);
		}
	}
	return 0;
}

public Action Timer_TriviaEndQuestion(Handle timer)
{
	if (s_Answer[0] == '\0')
	{
		return Plugin_Stop;
	}
	Casino_ChatAll("%sThe trivia has ended!", CASINO_GREY);
	int players = Minigames_HumanCount();
	int lowest = 1, lowestClient = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Casino_IsHuman(i) && s_Placement[i] > lowest)
		{
			lowest = s_Placement[i];
			lowestClient = i;
		}
	}
	if (lowestClient > 0 && players > 1)
	{
		Casino_Chat(lowestClient, "%sYou placed last in the trivia! You earned 0 gold.", CASINO_RED);
	}
	char name[96];
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Casino_IsHuman(i) || (players > 1 && i == lowestClient))
		{
			continue;
		}
		if (s_Placement[i] > 0)
		{
			int placement = s_Placement[i] - players;
			if (placement < 0)
			{
				placement = -placement;
			}
			if (placement < 1)
			{
				placement = 1;
			}
			Casino_Name(i, name, sizeof(name));
			Casino_Chat(i, "%sYou earned %d Gold for placing %d/%d in the trivia and %d Gold for getting the correct answer.", CASINO_GREEN2, placement * s_SpeedGold, s_Placement[i], lowest, s_CorrectGold);
			Casino_ItemMessageAll("%s has earned for trivia placement: %s%d Gold", name, CASINO_MYTHIC, placement * s_SpeedGold);
			Casino_ItemMessageAll("%s has earned for correct answer: %s%d Gold", name, CASINO_MYTHIC, s_CorrectGold);
			if (s_Placement[i] == 1)
			{
				Casino_Chat(i, "%sYou earned %d Gold for being the fastest to give the correct answer in the trivia.", CASINO_LIGHTYELLOW, s_FastestGold);
				Casino_ItemMessageAll("%s has earned for the first answer: %s%d Gold", name, CASINO_MYTHIC, s_FastestGold);
			}
		}
		s_Placement[i] = 0;
	}
	Casino_ChatAll("%sThe correct answer to \"%s\" was: %s%s", CASINO_GREY, s_Question, CASINO_WHITE, s_Answer);
	PrintCenterTextAll("The correct answer was: %s", s_Answer);
	s_Answer[0] = '\0';
	s_NextPlacement = 0;
	return Plugin_Stop;
}
