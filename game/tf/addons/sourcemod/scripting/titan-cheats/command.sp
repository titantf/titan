// titan-cheats: `sm_cheats` (`!cheats`) lists the caller's active personal
// codes and the server's shared code with the time left.

void Command_Init()
{
	RegConsoleCmd("sm_cheats", Command_Cheats, "List your active cheat codes and the server's shared cheat code");
}

public Action Command_Cheats(int client, int args)
{
	if (!Cheats_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char left[32];
	int shown = 0;
	for (int i = 0; i < CHEAT_COUNT; i++)
	{
		if (g_bCheatShared[i] || !Cheats_PersonalActive(client, i))
		{
			continue;
		}
		Cheats_FormatLeft(g_iPersonalUntil[client][i], left, sizeof(left));
		Titan_PrintToChat(client, "%s: %s left.", g_sCheatNames[i], left);
		shown++;
	}
	if (shown == 0)
	{
		Titan_PrintToChat(client, "You have no active cheat codes. Use one from your inventory.");
	}
	if (g_iShared != CHEAT_NONE)
	{
		Cheats_FormatLeft(g_iSharedUntil, left, sizeof(left));
		if (g_sSharedBy[0] != '\0')
		{
			Titan_PrintToChat(client, "Shared on this server: %s (used by %s), %s left.", g_sCheatNames[g_iShared], g_sSharedBy, left);
		}
		else
		{
			Titan_PrintToChat(client, "Shared on this server: %s, %s left.", g_sCheatNames[g_iShared], left);
		}
	}
	else if (g_iCooldownUntil > Cheats_Now())
	{
		Cheats_FormatLeft(g_iCooldownUntil, left, sizeof(left));
		Titan_PrintToChat(client, "No shared cheat code is running. The next one can be used in %s.", left);
	}
	else
	{
		Titan_PrintToChat(client, "No shared cheat code is running on this server.");
	}
	return Plugin_Handled;
}
