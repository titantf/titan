// pets_tf2: a battle for this map's pet stadium, for everybody on the server (titantf/titan#6994). The website fought it
// at once (items.stadium.challenge); here its rounds are shown one after another until somebody wins, then the chat
// says who. Drawn as HUD text: a menu would take the number keys from players who are fighting.
// - Not drawn for players who turned "petMessages" off; the challenger always sees it.
// - One battle at a time: a second one ends the first with its result.

#define BATTLE_STEP  3.0  // seconds for a round
#define BATTLE_END   6.0  // and for who won
#define BATTLE_LINES 3    // rounds on the screen
#define BATTLE_WHO   20   // characters of a player or guild, and of a pet
#define BATTLE_PET   14
#define BATTLE_TEXT  220  // bytes of a HUD message, which holds 255
#define BATTLE_X     0.03 // on the left, under the level HUD and above the chat
#define BATTLE_Y     0.3

enum struct BattleRound
{
	char mine[NAME_LEN];
	char theirs[NAME_LEN];
	int left; // health of the winner
	bool won; // the challenger's pet won it
}

static Handle s_BattleHud;
static Handle s_BattleTimer;  // not null while one is shown
static ArrayList s_Rounds;    // BattleRound
static int s_BattleAt;           // the last one on the screen, from 0; -1 = none yet
static int s_Challenger;      // userid
static bool s_ChallengerWon;
static char s_ChallengerName[MAX_NAME_LENGTH];
static char s_DefenderName[STADIUM_NAME];
static char s_StadiumName[STADIUM_NAME];

/** OnPluginStart. */
void StadiumBattle_Init()
{
	s_BattleHud = CreateHudSynchronizer();
	s_Rounds = new ArrayList(sizeof(BattleRound));
}

/** OnMapStart: the timer went with the last map. */
void StadiumBattle_MapStart()
{
	s_BattleTimer = null;
}

/** The player takes no messages about pets (setting petMessages). */
bool StadiumBattle_IsQuiet(int client)
{
	int on;
	return g_Api && TitanAPI_GetSetting(client, "petMessages", on) && on == 0;
}

/** Shows a battle that `client` fought for the stadium `name`, held by `holder`. */
void StadiumBattle_Start(int client, const char[] name, const char[] holder, JSONArray rounds, bool won)
{
	if (s_BattleTimer != null)
	{
		delete s_BattleTimer;
		StadiumBattle_Result();
	}
	s_Rounds.Clear();
	BattleRound round;
	for (int i = 0; i < rounds.Length; i++)
	{
		JSONObject row = view_as<JSONObject>(rounds.Get(i));
		StadiumMenu_Text(row, "challenger", round.mine, sizeof round.mine);
		StadiumMenu_Text(row, "defender", round.theirs, sizeof round.theirs);
		round.left = row.GetInt("healthLeft");
		round.won = row.GetBool("won");
		s_Rounds.PushArray(round);
		delete row;
	}
	s_BattleAt = -1;
	s_Challenger = GetClientUserId(client);
	s_ChallengerWon = won;
	GetClientName(client, s_ChallengerName, sizeof s_ChallengerName);
	strcopy(s_DefenderName, sizeof s_DefenderName, holder[0] == '\0' ? "the holder" : holder);
	strcopy(s_StadiumName, sizeof s_StadiumName, name);
	PrintToChatAll(TITAN_TAG_NAMES ... "%s challenges %s for the pet stadium of %s!", s_ChallengerName, s_DefenderName, s_StadiumName);
	StadiumBattle_Draw(BATTLE_STEP);
	s_BattleTimer = CreateTimer(BATTLE_STEP, Timer_StadiumBattle, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_StadiumBattle(Handle timer)
{
	if (++s_BattleAt < s_Rounds.Length)
	{
		StadiumBattle_Draw(BATTLE_STEP);
		return Plugin_Continue;
	}
	s_BattleTimer = null;
	StadiumBattle_Draw(BATTLE_END);
	StadiumBattle_Result();
	return Plugin_Stop;
}

static void StadiumBattle_Result()
{
	if (s_ChallengerWon)
		PrintToChatAll(TITAN_TAG_NAMES ... "%s won the pet stadium of %s!", s_ChallengerName, s_StadiumName);
	else
		PrintToChatAll(TITAN_TAG_NAMES ... "%s fought for the pet stadium of %s and lost.", s_ChallengerName, s_StadiumName);
	Stadium_Again(); // the pet in the spawn rooms (stadium-pet.sp)
}

static void StadiumBattle_Draw(float hold)
{
	char text[BATTLE_TEXT], line[96], mine[BATTLE_WHO * 4], theirs[BATTLE_WHO * 4];
	TitanMenu_Fit(mine, sizeof mine, s_ChallengerName, BATTLE_WHO);
	TitanMenu_Fit(theirs, sizeof theirs, s_DefenderName, BATTLE_WHO);
	FormatEx(text, sizeof text, "PET STADIUM BATTLE\n%s vs %s", mine, theirs);
	BattleRound round;
	int last = s_BattleAt < s_Rounds.Length ? s_BattleAt : s_Rounds.Length - 1;
	for (int i = last < BATTLE_LINES ? 0 : last - BATTLE_LINES + 1; i <= last; i++)
	{
		s_Rounds.GetArray(i, round);
		TitanMenu_Fit(mine, sizeof mine, round.mine, BATTLE_PET);
		TitanMenu_Fit(theirs, sizeof theirs, round.theirs, BATTLE_PET);
		FormatEx(line, sizeof line, "\n%d. %s beats %s (%d left)", i + 1, round.won ? mine : theirs, round.won ? theirs : mine, round.left);
		StadiumBattle_Add(text, sizeof text, line);
	}
	if (s_BattleAt >= s_Rounds.Length)
	{
		TitanMenu_Fit(mine, sizeof mine, s_ChallengerWon ? s_ChallengerName : s_DefenderName, BATTLE_WHO);
		FormatEx(line, sizeof line, "\n%s WINS!", mine);
		StadiumBattle_Add(text, sizeof text, line);
	}
	SetHudTextParams(BATTLE_X, BATTLE_Y, hold + 0.5, 255, 214, 120, 255, 0, 0.0, 0.0, 0.2);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (IsClientInGame(i) && !IsFakeClient(i) && (GetClientUserId(i) == s_Challenger || !StadiumBattle_IsQuiet(i)))
			ShowSyncHudText(i, s_BattleHud, "%s", text);
	}
}

/** Adds a whole line, or none when it does not fit: names can have letters of 4 bytes. */
static void StadiumBattle_Add(char[] text, int maxlength, const char[] line)
{
	if (strlen(text) + strlen(line) < maxlength)
		StrCat(text, maxlength, line);
}
