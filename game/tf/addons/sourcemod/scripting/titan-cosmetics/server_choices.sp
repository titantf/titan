// titan-cosmetics: more choices that follow the player's account (titantf/titan#1828, #668).
//
// Four were saved per server by the plugin that uses them. It keeps its command, and this file
// keeps its saved value (clientprefs cookie) the same as the account's, as choices.sp does:
//
//   account setting   plugin      its own saved value
//   tradeChat         tradechat   tradechat "on" hides the trade chat, "off" or empty shows it
//   engineerPads      engipads    engipads_toggle "1" / "0", empty is off
//   maHints           titan-mvm   titan_mvm_guide_off "1" is off, "0" or empty is on
//   trailGun          titan-plus  titan_trailgun "off" is off, "on" or empty is on
//
// Each of them also sends a pick to the account itself (titan/common/setting), so that it is not lost
// when the player leaves before the next look here.
//
// Carry-over, once per player, server and choice (cookie titan_choices_server, a bit per row above):
// a value saved here goes to the account with the time it was made, so the newest choice of all
// servers wins. Until that is done the account never overwrites the value saved here: the API may be
// older than the setting, or the plugin may come later.
//
// Three others were forgotten when the player left:
//   voicePitch   here: the voicepitch plugin, which has no source, still changes the voice. Its own
//                command does it, and !pitch now opens the list or picks the closest step.
//   zombieSkin   zombie.sp
//   amplifier    the Amplifier plugin reads and saves it (game/server/plugins/Amplifier/account.sp)

#define SERVER_COOKIES 4
#define PITCH_KEY "voicePitch"
#define PITCH_NORMAL 100

static const OldChoice s_iServerOld[SERVER_COOKIES] = { Old_TradeChat, Old_EngineerPads, Old_MaHints, Old_TrailGun };
static const char s_sServerKeys[SERVER_COOKIES][] = { "tradeChat", "engineerPads", "maHints", "trailGun" };
static const char s_sServerOn[SERVER_COOKIES][] = { "off", "1", "0", "on" };
static const char s_sServerOff[SERVER_COOKIES][] = { "on", "0", "1", "off" };
static const int s_iServerDefault[SERVER_COOKIES] = { 1, 0, 1, 1 };
// These keep the value in memory; engipads reads its cookie at each building.
static const char s_sServerPlugins[SERVER_COOKIES][] = { "tradechat.smx", "", "titan-mvm.smx", "titan-plus.smx" };

static Cookie s_hServerCarried;
/** The choices that were carried over from this server, a bit per row. */
static int s_iServerCarried[MAXPLAYERS + 1];
/** The plugin's value at the last look, -1 before the first one. */
static int s_iServerKnown[MAXPLAYERS + 1][SERVER_COOKIES];
/** The pitch the voicepitch plugin was given for this player. */
static int s_iPitchGiven[MAXPLAYERS + 1];
/** Our own sm_pitch is running, for the plugin to answer. */
static bool s_bPitchGiving;

void ServerChoices_Init(bool cookies)
{
	if (cookies)
	{
		s_hServerCarried = new Cookie("titan_choices_server", "Which more choices of this server were sent to the titan.tf account", CookieAccess_Private);
	}
	AddCommandListener(Listener_Pitch, "sm_pitch");
}

void ServerChoices_Reset(int client)
{
	for (int row = 0; row < SERVER_COOKIES; row++)
	{
		s_iServerKnown[client][row] = -1;
	}
	s_iServerCarried[client] = 0;
	// The voicepitch plugin forgets it too when a player leaves.
	s_iPitchGiven[client] = PITCH_NORMAL;
}

/* ----------------------------- saved per server ---------------------------- */

/** The plugin's value as 0 or 1, -1 when there is none to read. `saved`: the player made this choice here. */
static int ServerChoices_Old(int client, int row, bool &saved)
{
	char value[16];
	saved = false;
	if (!Choices_GetOld(client, s_iServerOld[row], value, sizeof(value)))
	{
		return -1;
	}
	if (StrEqual(value, s_sServerOn[row]) || StrEqual(value, s_sServerOff[row]))
	{
		bool on = StrEqual(value, s_sServerOn[row]);
		// The first launch of the trail gun writes "on" too: that must not undo an "off" of another server.
		saved = !on || s_iServerOld[row] != Old_TrailGun;
		return on ? 1 : 0;
	}
	return s_iServerDefault[row];
}

/** Sends what the player had chosen on this server to the account, once. From Choices_Carry. */
void ServerChoices_Carry(int client, char[] sent, int maxlen)
{
	char value[16];
	s_hServerCarried.Get(client, value, sizeof(value));
	int before = StringToInt(value);
	int carried = before;
	for (int row = 0; row < SERVER_COOKIES; row++)
	{
		int account;
		bool saved;
		if ((carried & (1 << row)) != 0 || !Choices_Get(client, s_sServerKeys[row], account))
		{
			continue;
		}
		int old = ServerChoices_Old(client, row, saved);
		if (old == -1)
		{
			continue;
		}
		if (saved && !Choices_Send(client, s_sServerKeys[row], old, Choices_OldTime(client, s_iServerOld[row]), sent, maxlen))
		{
			continue;
		}
		carried |= 1 << row;
	}
	if (carried != before)
	{
		IntToString(carried, value, sizeof(value));
		s_hServerCarried.Set(client, value);
	}
	s_iServerCarried[client] = carried;
}

/** The account's choice in the plugin, or a change made with the plugin's command on the account. */
void ServerChoices_Sync(int client)
{
	for (int row = 0; row < SERVER_COOKIES; row++)
	{
		int account;
		bool saved;
		int old = ServerChoices_Old(client, row, saved);
		if (old == -1 || (s_iServerCarried[client] & (1 << row)) == 0 || !Choices_Get(client, s_sServerKeys[row], account))
		{
			continue;
		}
		account = account != 0 ? 1 : 0;
		bool changedHere = s_iServerKnown[client][row] != -1 && old != s_iServerKnown[client][row];
		s_iServerKnown[client][row] = old;
		if (old == account)
		{
			continue;
		}
		if (changedHere)
		{
			TitanAPI_SetSetting(client, s_sServerKeys[row], old);
			LogMessage("choices: %N changed %s to %d in game, saved on the account", client, s_sServerKeys[row], old);
			continue;
		}
		s_iServerKnown[client][row] = account;
		Choices_SetOld(client, s_iServerOld[row], account == 1 ? s_sServerOn[row] : s_sServerOff[row]);
		if (s_sServerPlugins[row][0] != '\0')
		{
			Choices_ReloadOld(client, s_sServerPlugins[row]);
		}
	}
}

/** For the "loaded from the account" log line. False when all are as nobody chose them. */
bool ServerChoices_Describe(int client, char[] text, int maxlen)
{
	int chat = 1, pads, hints = 1, amplifier, zombie, pitch = PITCH_NORMAL;
	Choices_Get(client, "tradeChat", chat);
	Choices_Get(client, "engineerPads", pads);
	Choices_Get(client, "maHints", hints);
	Choices_Get(client, "amplifier", amplifier);
	Choices_Get(client, ZOMBIE_KEY, zombie);
	Choices_Get(client, PITCH_KEY, pitch);
	FormatEx(text, maxlen, "tradechat=%d pads=%d hints=%d amplifier=%d zombie=%d pitch=%d", chat, pads, hints, amplifier, zombie, pitch);
	return !chat || pads || !hints || amplifier || zombie || pitch != PITCH_NORMAL;
}

/* -------------------------------- voice pitch ------------------------------ */

/** The voicepitch plugin runs here and is on for everyone. */
static bool Pitch_IsHere()
{
	Handle plugin = FindPluginByFile("voicepitch.smx");
	if (plugin == null || GetPluginStatus(plugin) != Plugin_Running)
	{
		return false;
	}
	ConVar enabled = FindConVar("sm_voicepitch_enabled");
	return enabled != null && enabled.IntValue == 1;
}

/** Gives the plugin a pitch with its own command. Its answer goes to the console. */
static void Pitch_Give(int client, int pitch)
{
	s_iPitchGiven[client] = pitch;
	ReplySource before = SetCmdReplySource(SM_REPLY_TO_CONSOLE);
	s_bPitchGiving = true;
	FakeClientCommand(client, "sm_pitch %d", pitch);
	s_bPitchGiving = false;
	SetCmdReplySource(before);
}

/** The account's pitch on the player, after a load or a change. */
void Pitch_Sync(int client)
{
	int pitch;
	if (Choices_Get(client, PITCH_KEY, pitch) && pitch != s_iPitchGiven[client] && Pitch_IsHere())
	{
		Pitch_Give(client, pitch);
	}
}

static void Pitch_Pick(int client, int pitch)
{
	// First, so that the change of the setting does not give it a second time.
	Pitch_Give(client, pitch);
	TitanAPI_SetSetting(client, PITCH_KEY, pitch);
	int row = TitanSettings_OptionRow(TitanSettings_Find(PITCH_KEY), pitch);
	Cosmetics_Reply(client, "Your voice pitch is %s, on every titan.tf server that has it.", row != -1 ? g_TitanSettingOptions[row].label : "saved");
}

/** The step of the setting closest to a number a player typed. */
static int Pitch_Closest(int asked)
{
	int def = TitanSettings_Find(PITCH_KEY);
	int best = PITCH_NORMAL;
	int distance = Pitch_Distance(asked, best);
	if (def == -1)
	{
		return best;
	}
	int first = g_TitanSettings[def].firstOption;
	for (int row = first; row < first + g_TitanSettings[def].optionCount; row++)
	{
		int value = g_TitanSettingOptions[row].value;
		if (Pitch_Distance(asked, value) < distance)
		{
			best = value;
			distance = Pitch_Distance(asked, value);
		}
	}
	return best;
}

static int Pitch_Distance(int a, int b)
{
	return a > b ? a - b : b - a;
}

/** !pitch opens the list, !pitch 130 picks the closest step. */
public Action Listener_Pitch(int client, const char[] command, int args)
{
	if (s_bPitchGiving || !Choices_TakesOver(client, PITCH_KEY) || !Pitch_IsHere())
	{
		return Plugin_Continue;
	}
	char text[16];
	if (args > 0)
	{
		GetCmdArg(1, text, sizeof(text));
	}
	int asked = StringToInt(text);
	if (asked > 0)
	{
		Pitch_Pick(client, Pitch_Closest(asked));
	}
	else
	{
		Choices_Menu(client, PITCH_KEY, Menu_Pitch);
	}
	return Plugin_Stop;
}

/** The player leaves, or the map does: a choice made since the last look goes to the account now. */
public void TitanAPI_OnPlayerUnloading(int client, bool mapChange)
{
	Choices_Update(client);
}

public int Menu_Pitch(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Cancel && item == MenuCancel_ExitBack)
	{
		FakeClientCommand(client, "sm_settings");
	}
	else if (action == MenuAction_Select && g_bApi && Pitch_IsHere())
	{
		Pitch_Pick(client, Choices_Picked(menu, item));
		Choices_Menu(client, PITCH_KEY, Menu_Pitch, menu.Selection);
	}
	return 0;
}
