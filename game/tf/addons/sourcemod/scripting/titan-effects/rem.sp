// titan-effects: round-end music (legacy titan/item/type/rem.sp). On a round
// win (or MvM mission complete) a random player of the winning team who has a
// REM equipped is picked and one of their REMs plays for everyone; the stock
// win/lose announcer music is blocked.

#define REM_DIR_FORMAT "Titan2.1/Content/Items/24/%s.mp3"

Handle g_hRemHud;

void Rem_Init()
{
	g_hRemHud = CreateHudSynchronizer();
	HookEvent("teamplay_round_win", Event_Rem);
	HookEvent("mvm_mission_complete", Event_Rem);
	HookEvent("teamplay_broadcast_audio", Event_RemBlockAnnouncer, EventHookMode_Pre);
}

static bool Rem_Has(int client)
{
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sRem[client][i][0] != '\0')
		{
			return true;
		}
	}
	return false;
}

/** Legacy REM_GetRandomPlayer: a human of `team` with a REM (0 when none). */
static int Rem_RandomPlayer(int team, bool aliveOnly)
{
	int candidates[MAXPLAYERS + 1];
	int count = 0;
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Effects_IsHuman(i) && GetClientTeam(i) == team && (!aliveOnly || IsPlayerAlive(i)) && Rem_Has(i))
		{
			candidates[count++] = i;
		}
	}
	return count == 0 ? 0 : candidates[GetRandomInt(0, count - 1)];
}

public void Event_Rem(Event event, const char[] name, bool dontBroadcast)
{
	int winner = GameRules_GetProp("m_bPlayingMannVsMachine") ? 2 : event.GetInt("team");
	int loser = winner == 2 ? 3 : 2;
	int client = Rem_RandomPlayer(winner, true);
	if (client == 0)
	{
		client = Rem_RandomPlayer(winner, false);
	}
	if (client == 0)
	{
		client = Rem_RandomPlayer(loser, true);
	}
	if (client == 0)
	{
		client = Rem_RandomPlayer(loser, false);
	}
	if (client == 0)
	{
		client = Rem_RandomPlayer(1, false);
	}
	if (client != 0)
	{
		Rem_Play(client);
	}
}

static void Rem_Play(int client)
{
	int slots[EFFECT_SLOTS];
	int count = 0;
	for (int i = 0; i < EFFECT_SLOTS; i++)
	{
		if (g_sRem[client][i][0] != '\0' && Voice_IsSafeName(g_sRem[client][i]))
		{
			slots[count++] = i;
		}
	}
	if (count == 0)
	{
		return;
	}
	int slot = slots[GetRandomInt(0, count - 1)];
	char remName[EFFECT_NAME_LEN];
	strcopy(remName, sizeof(remName), g_sRemName[client][slot]);
	ReplaceString(remName, sizeof(remName), "REM: ", "");
	Titan_RemoveHexColors(remName, sizeof(remName));
	char color[16];
	TitanItems_RarityColor(g_sRemQuality[client][slot], color, sizeof(color));
	char sound[PLATFORM_MAX_PATH];
	Format(sound, sizeof(sound), REM_DIR_FORMAT, g_sRem[client][slot]);
	char message[256];
	Format(message, sizeof(message), "%sPlaying %N%s's REM: \x07%s%s", C_WHITE, client, C_WHITE, color, remName);

	SetHudTextParams(-1.0, 0.16, 10.0, 255, 255, 255, 255, 1, 1.0, 0.5, 1.0);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (!Effects_IsHuman(i))
		{
			continue;
		}
		if (!(GetClientButtons(i) & IN_SCORE))
		{
			ShowSyncHudText(i, g_hRemHud, "Playing %N's REM\n%s", client, remName);
		}
		Effects_PrintItemMessage(i, message);
		Sound_ToClient(sound, i);
	}
}

public Action Event_RemBlockAnnouncer(Event event, const char[] name, bool dontBroadcast)
{
	char audio[40];
	event.GetString("sound", audio, sizeof(audio));
	if (StrEqual(audio, "Game.YourTeamWon") || StrEqual(audio, "Game.YourTeamLost"))
	{
		return Plugin_Handled;
	}
	return Plugin_Continue;
}
