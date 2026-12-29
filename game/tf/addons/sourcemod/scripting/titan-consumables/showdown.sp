// titan-consumables: the Showdown (titantf/titan#274), a 1v1 in the middle of a
// normal round. The user picks a living enemy player, who gets a menu to accept or
// decline. Accepted: both get full health, and until one of them dies only the two
// can hurt each other (showdown_fight.sp, showdown_guard.sp). Not one of the casino duels
// (titan-casino/duels*.sp): there is no stake, and the opponent cannot lose anything.
//
// One Showdown per server at a time, from the question to the end.
// The item is used up only when the fight starts. `store.consume` is sent after the
// opponent accepted; when the start fails after that, it is refunded (Showdown_Apply).
// The winner is who is left: the other one died, left, changed team or changed class.
// Time up, the end of the round or the map: a draw, no XP.
// XP: `store.showdown.win`, decided by the server (daily limits, same two players, level
// of the opponent). Not sent at all when the winner hardly fought, the opponent did not
// fight (AFK) or both play from one network address, which never leaves this server.
//
// Players who cannot be picked: bots, the own team, dead, AFK, asked a short time ago,
// or turned challenges off until the map changes.
//
// Log lines: "Showdown: ..." for every question, answer, start, end and result.

#define SHOWDOWN_PICK_SECONDS 20
#define SHOWDOWN_ANSWER_SECONDS 20
#define SHOWDOWN_PAY_SECONDS 10      // the consume must be confirmed in this time
#define SHOWDOWN_SECONDS 90
#define SHOWDOWN_KEY_WAIT 1.5        // a key press this soon after a menu opened was not meant for it
#define SHOWDOWN_CHALLENGE_WAIT 60.0 // the challenger, after a challenge that was not accepted
#define SHOWDOWN_ASK_WAIT 120.0      // the opponent, after a challenge they did not accept

enum
{
	Showdown_None = 0,
	Showdown_Asked,  // the opponent has the menu
	Showdown_Paying, // accepted, `store.consume` waits for the server
	Showdown_Fight
}

int g_iDownState;                              // Showdown_*
int g_iDownSerial;                             // goes up when a Showdown ends: its timer and its menus are stale then
int g_iDownUser[2];                            // userids: the challenger, the opponent
static int s_iDownSlot;                        // the challenger's slot
int g_iDownLeft;                               // seconds left of the current state
static bool s_bDownAccepting;                  // the challenger's last check runs right now
bool g_bDownShowAgain;                         // another menu closed the question: show it again
static float s_fDownKeyFrom[MAXPLAYERS + 1];   // GetGameTime() from which a menu takes a pick
static float s_fDownChallenge[MAXPLAYERS + 1]; // GetGameTime() of the next challenge they may send
static float s_fDownAsk[MAXPLAYERS + 1];       // GetGameTime() of the next challenge they may get
static bool s_bDownNoAsks[MAXPLAYERS + 1];     // declined all until the map changes
static int s_iDownOpening;                     // the player whose picker opens right now

void Showdown_Init()
{
	ShowGuard_Init();
	HookEvent("player_death", Showdown_OnDeath);
	HookEvent("player_spawn", Showdown_OnSpawn);
	HookEvent("player_team", Showdown_OnTeam);
	HookEvent("teamplay_round_start", Showdown_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEvent("teamplay_round_win", Showdown_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEventEx("teamplay_round_stalemate", Showdown_OnRoundEdge, EventHookMode_PostNoCopy);
	HookEventEx("arena_win_panel", Showdown_OnRoundEdge, EventHookMode_PostNoCopy);
}

/** Plugin end: a running fight is a draw. */
void Showdown_RemoveAll()
{
	Showdown_Stop("the plugin was reloaded");
}

/** Map end: a draw, and GetGameTime() starts again. */
void Showdown_OnMapEnd()
{
	Showdown_Stop("the map ended");
	for (int client = 1; client <= MaxClients; client++)
	{
		Showdown_Forget(client);
	}
}

static void Showdown_Forget(int client)
{
	s_fDownKeyFrom[client] = 0.0;
	s_fDownChallenge[client] = 0.0;
	s_fDownAsk[client] = 0.0;
	s_bDownNoAsks[client] = false;
}

/** Disconnect: the opponent wins a running fight. */
void Showdown_ResetClient(int client)
{
	if (Cons_IsHuman(client))
	{
		Showdown_Lost(client, "left");
	}
	Showdown_Forget(client);
}

void Showdown_OnConditionAdded(int client, TFCond condition)
{
	ShowGuard_OnCondition(client, condition);
}

/** The player is in a running Showdown: no items (Slots_CheckBatch). */
bool Showdown_Fighting(int client)
{
	return ShowGuard_Side(client) != -1;
}

int Showdown_Client(int side)
{
	return GetClientOfUserId(g_iDownUser[side]);
}

/** 0 = the challenger, 1 = the opponent of the current Showdown in any state, -1 = neither. */
int Showdown_Side(int client)
{
	if (g_iDownState == Showdown_None || client <= 0)
	{
		return -1;
	}
	return client == Showdown_Client(0) ? 0 : (client == Showdown_Client(1) ? 1 : -1);
}

bool Showdown_CanFight(int client)
{
	return Cons_IsHuman(client) && IsPlayerAlive(client) && GetClientTeam(client) >= view_as<int>(TFTeam_Red) && !PlayerBoss_IsOn(client)
		&& !Colossus_Is(client) // up to 100,000 health is no fair fight
		&& !Player_IsTeleporting(client); // a Space Warp ends in a respawn, which loses the Showdown
}

/** A living, active player of the other team who may be asked now. */
static bool Showdown_CanAsk(int client, int target)
{
	return Showdown_CanFight(target) && GetClientTeam(target) != GetClientTeam(client) && !Potato_IsAfk(target)
		&& !s_bDownNoAsks[target] && GetGameTime() >= s_fDownAsk[target];
}

/* ------------------------------- challenger ------------------------------- */

/** Refusals before the picker and again when the opponent accepts: the Showdown is not spent. */
bool Showdown_CheckUsable(int client)
{
	float wait = s_fDownChallenge[client] - GetGameTime();
	if (!Gamemode_SharedCheatRules())
	{
		Titan_PrintPlain(client, "\x07FF4040A Showdown needs two teams of players, so it does not work in this game mode. The item was not consumed.");
	}
	else if (GameRules_GetProp("m_bInSetup") != 0)
	{
		Titan_PrintPlain(client, "\x07FF4040Wait until the setup time is over. The item was not consumed.");
	}
	else if (Colossus_Is(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You cannot start a Showdown as a Royal Titan or a Mega Hulk. The item was not consumed.");
	}
	else if (Player_IsTeleporting(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You cannot start a Showdown while you are phasing away. The item was not consumed.");
	}
	else if (!Showdown_CanFight(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You must be alive on RED or BLU to start a Showdown. The item was not consumed.");
	}
	else if (g_iDownState != Showdown_None && !(s_bDownAccepting && Showdown_Side(client) == 0))
	{
		Titan_PrintPlain(client, "\x07FF4040%s The item was not consumed.", g_iDownState == Showdown_Fight
			? "A Showdown is already running on this server. Wait until it is over." : "Somebody is being challenged right now. Try again in a moment.");
	}
	else if (!s_bDownAccepting && wait > 0.0)
	{
		Titan_PrintPlain(client, "\x07FF4040You can send the next challenge in %d %s. The item was not consumed.", RoundToCeil(wait), RoundToCeil(wait) == 1 ? "second" : "seconds");
	}
	else if (ShowGuard_OnObjective(client))
	{
		Titan_PrintPlain(client, "\x07FF4040Drop the intelligence and leave the objective first. The item was not consumed.");
	}
	else if (!s_bDownAccepting && !Showdown_AnyoneToAsk(client))
	{
		Titan_PrintPlain(client, "\x07FF4040Nobody on the other team can be challenged right now. The item was not consumed.");
	}
	else
	{
		return true;
	}
	return false;
}

static bool Showdown_AnyoneToAsk(int client)
{
	for (int target = 1; target <= MaxClients; target++)
	{
		if (Showdown_CanAsk(client, target))
		{
			return true;
		}
	}
	return false;
}

/** The picker: every player who may be challenged. */
void Showdown_Choose(int client, int slot)
{
	Menu menu = new Menu(Showdown_PickHandler);
	Titan_MenuTitle(menu, "Showdown\n \nPick your opponent for a 1v1.\n \nYour item is used up only when\nthe fight starts.");
	char info[24], name[MAX_NAME_LENGTH];
	for (int target = 1; target <= MaxClients; target++)
	{
		if (Showdown_CanAsk(client, target))
		{
			Format(info, sizeof(info), "%d|%d", slot, GetClientUserId(target));
			GetClientName(target, name, sizeof(name));
			menu.AddItem(info, name);
		}
	}
	s_fDownKeyFrom[client] = GetGameTime() + SHOWDOWN_KEY_WAIT;
	s_iDownOpening = client; // an older picker that this one closes stays quiet
	menu.Display(client, SHOWDOWN_PICK_SECONDS);
	s_iDownOpening = 0;
}

public int Showdown_PickHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_Select)
	{
		char info[24];
		menu.GetItem(param, info, sizeof(info));
		int sep = FindCharInString(info, '|');
		int slot = StringToInt(info);
		int target = sep == -1 ? 0 : GetClientOfUserId(StringToInt(info[sep + 1]));
		if (!Slots_StillUsable(client, slot, SHOWDOWN_FUNCTION))
		{
			return 0;
		}
		if (GetGameTime() < s_fDownKeyFrom[client])
		{
			Titan_PrintPlain(client, "That key press came right as the menu opened, so it picked nobody. Pick your opponent now.");
			Showdown_Choose(client, slot);
		}
		else if (!Showdown_CanAsk(client, target))
		{
			Titan_PrintPlain(client, "\x07FF4040That player can no longer be challenged. The item was not consumed.");
		}
		else
		{
			Showdown_Ask(client, target, slot);
		}
	}
	else if (action == MenuAction_Cancel && param != MenuCancel_Disconnected && client != s_iDownOpening && Cons_IsHuman(client))
	{
		Titan_PrintPlain(client, "No opponent was picked. The item was not consumed.");
	}
	else if (action == MenuAction_End)
	{
		delete menu;
	}
	return 0;
}

static void Showdown_Ask(int client, int target, int slot)
{
	g_iDownState = Showdown_Asked;
	g_iDownSerial++;
	g_iDownUser[0] = GetClientUserId(client);
	g_iDownUser[1] = GetClientUserId(target);
	s_iDownSlot = slot;
	g_iDownLeft = SHOWDOWN_ANSWER_SECONDS;
	CreateTimer(1.0, Timer_Showdown, g_iDownSerial, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintNamed(target, "\x01%s\x01 challenges you to a Showdown!", name);
	TitanChat_StyledName(target, name, sizeof(name));
	Titan_PrintNamed(client, "\x01You challenged %s\x01. They have %d seconds to answer.", name, SHOWDOWN_ANSWER_SECONDS);
	LogMessage("Showdown: %L challenged %L", client, target);
	Cons_Log(client, SHOWDOWN_FUNCTION, "menu challenged");
	Showdown_ShowQuestion(target);
}

/* -------------------------------- opponent -------------------------------- */

void Showdown_ShowQuestion(int target)
{
	int client = Showdown_Client(0);
	if (client == 0 || g_iDownLeft <= 0)
	{
		return;
	}
	Menu menu = new Menu(Showdown_AnswerHandler);
	Titan_MenuTitle(menu, "Showdown\n \n%N challenges you to a 1v1.\n \nBoth start with full health.\nFor up to %d seconds only you two\ncan hurt each other.\n \nYou cannot lose anything,\nand the winner can get XP.",
		client, SHOWDOWN_SECONDS);
	Titan_MenuOffWeapons(menu);
	char info[24];
	Format(info, sizeof(info), "%d|y", g_iDownSerial);
	menu.AddItem(info, "Accept");
	Format(info, sizeof(info), "%d|n", g_iDownSerial);
	menu.AddItem(info, "Decline");
	Format(info, sizeof(info), "%d|a", g_iDownSerial);
	menu.AddItem(info, "Decline all on this map");
	menu.ExitButton = false;
	g_bDownShowAgain = false;
	s_fDownKeyFrom[target] = GetGameTime() + SHOWDOWN_KEY_WAIT;
	menu.Display(target, g_iDownLeft);
}

public int Showdown_AnswerHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action == MenuAction_End)
	{
		delete menu;
		return 0;
	}
	if (action != MenuAction_Select && action != MenuAction_Cancel)
	{
		return 0;
	}
	char info[24];
	menu.GetItem(action == MenuAction_Select ? param : TITAN_MENU_OFF_KEYS, info, sizeof(info));
	int sep = FindCharInString(info, '|');
	bool open = g_iDownState == Showdown_Asked && StringToInt(info) == g_iDownSerial && Showdown_Side(client) == 1;
	if (action == MenuAction_Cancel)
	{
		g_bDownShowAgain = g_bDownShowAgain || (open && param == MenuCancel_Interrupted);
		return 0;
	}
	if (!open || sep == -1)
	{
		Titan_PrintPlain(client, "This challenge is no longer open.");
	}
	else if (GetGameTime() < s_fDownKeyFrom[client])
	{
		Titan_PrintPlain(client, "That key press came right as the menu opened, so it did not count. Answer now.");
		Showdown_ShowQuestion(client);
	}
	else if (info[sep + 1] == 'y')
	{
		Showdown_Accept(client);
	}
	else
	{
		s_bDownNoAsks[client] = info[sep + 1] == 'a';
		Showdown_Declined(s_bDownNoAsks[client] ? "declined, and all others on this map" : "declined");
	}
	return 0;
}

/** The opponent said no or nothing. */
void Showdown_Declined(const char[] how)
{
	int client = Showdown_Client(0);
	int target = Showdown_Client(1);
	Showdown_Close();
	if (target != 0)
	{
		s_fDownAsk[target] = GetGameTime() + SHOWDOWN_ASK_WAIT;
	}
	if (client == 0 || target == 0)
	{
		return;
	}
	s_fDownChallenge[client] = GetGameTime() + SHOWDOWN_CHALLENGE_WAIT;
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(target, name, sizeof(name));
	Titan_PrintNamed(client, "\x01%s\x01 did not accept your Showdown. The item was not consumed.", name);
	LogMessage("Showdown: %L to %L: %s", client, target, how);
	Cons_Log(client, SHOWDOWN_FUNCTION, "menu kept reason=not_accepted");
}

static void Showdown_Accept(int target)
{
	int client = Showdown_Client(0);
	if (ShowGuard_OnObjective(target))
	{
		Titan_PrintPlain(target, "\x07FF4040Drop the intelligence and leave the objective first, then accept.");
		g_bDownShowAgain = true; // on the next tick
		return;
	}
	if (!Showdown_CanFight(client) || !Showdown_CanFight(target) || Slots_IsWaiting(client) || Slots_IsWaiting(target))
	{
		Showdown_CallOff("a player was not ready");
		return;
	}
	s_bDownAccepting = true;
	bool usable = Slots_StillUsable(client, s_iDownSlot, SHOWDOWN_FUNCTION); // tells the challenger why not
	s_bDownAccepting = false;
	if (!usable)
	{
		Showdown_CallOff("the challenger could not use the item any more");
		return;
	}
	g_iDownState = Showdown_Paying;
	g_iDownLeft = SHOWDOWN_PAY_SECONDS;
	Slots_Emit(client, s_iDownSlot, GetClientUserId(target));
	if (!Slots_IsWaiting(client))
	{
		Showdown_CallOff("the item could not be used"); // Slots_Emit told the challenger
	}
}

/** Before the fight: something ended it. A consume that is on its way is refunded by Showdown_Apply. */
void Showdown_CallOff(const char[] why)
{
	int client = Showdown_Client(0);
	int target = Showdown_Client(1);
	bool paying = g_iDownState == Showdown_Paying;
	Showdown_Close();
	if (Cons_IsHuman(client))
	{
		Titan_PrintPlain(client, paying ? "The Showdown was called off." : "The Showdown was called off. The item was not consumed.");
		Cons_Log(client, SHOWDOWN_FUNCTION, "menu kept reason=called_off");
	}
	if (Cons_IsHuman(target))
	{
		Titan_PrintPlain(target, "The Showdown was called off.");
	}
	LogMessage("Showdown: called off, %s", why);
}
