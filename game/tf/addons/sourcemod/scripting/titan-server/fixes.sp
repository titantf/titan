// titan-server: gameplay fixes (legacy titan/fix/*).
// - ghost fix: a living player without a class is moved to spectator (5 s);
// - unassigned fix: players stuck in team "unassigned" are auto-assigned (5 s);
// - `!fix` / `!stats`: before a round starts, switch class and back after 1 s
//   to drop stale x10 attribute multipliers from weapons.
// titan/fix/fox.sp was already dead (empty timer, commented hook): dropped.

TFClassType g_FixClass[MAXPLAYERS + 1];

void Fixes_Init()
{
	RegConsoleCmd("sm_fix", Command_FixStats, "Restore your weapon stats (before the round starts).");
	RegConsoleCmd("sm_stats", Command_FixStats, "Restore your weapon stats (before the round starts).");
}

void Fixes_OnMapStart()
{
	CreateTimer(5.0, Timer_GhostFix, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	CreateTimer(5.0, Timer_UnassignedFix, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
}

public Action Timer_GhostFix(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && IsPlayerAlive(client) && TF2_GetPlayerClass(client) == TFClass_Unknown)
		{
			ChangeClientTeam(client, 1);
			PrintCenterText(client, "You were moved to spectator as you were stuck in an unknown class.");
		}
	}
	return Plugin_Continue;
}

public Action Timer_UnassignedFix(Handle timer)
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (IsClientInGame(client) && TF2_GetClientTeam(client) == TFTeam_Unassigned)
		{
			FakeClientCommandEx(client, "autoteam");
			FakeClientCommandEx(client, "sm_red");
		}
	}
	return Plugin_Continue;
}

public Action Command_FixStats(int client, int args)
{
	if (!Server_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (GameRules_GetRoundState() != RoundState_Preround)
	{
		ReplyToCommand(client, "%sYou cannot use this command while the round is running.", TITAN_CHAT_TAG);
		return Plugin_Handled;
	}
	g_FixClass[client] = TF2_GetPlayerClass(client);
	int next = view_as<int>(g_FixClass[client]) + 1;
	TF2_SetPlayerClass(client, view_as<TFClassType>(next > 9 ? 1 : next));
	CreateTimer(1.0, Timer_FixStats, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	return Plugin_Handled;
}

public Action Timer_FixStats(Handle timer, any userId)
{
	int client = GetClientOfUserId(userId);
	if (client > 0 && IsClientInGame(client))
	{
		TF2_SetPlayerClass(client, g_FixClass[client]);
		PrintToChat(client, "%sYour weapon stats have been restored.", TITAN_CHAT_TAG);
	}
	return Plugin_Stop;
}
