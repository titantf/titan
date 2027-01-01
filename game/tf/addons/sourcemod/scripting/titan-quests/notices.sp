// Server notices (legacy T_CompleteQuest, T_DropQuests, T_RemoveQuests,
// T_ConfirmReplace): the server completed, dropped or replaced quests; this
// plugin only announces it. Rewards were granted server-side.

void Notices_Handle(int client, const char[] kind, JSONObject data)
{
	if (client <= 0 || !QL_IsHuman(client) || data == null)
	{
		return;
	}
	if (StrEqual(kind, "quests.completed"))
	{
		Notices_Completed(client, data);
	}
	else if (StrEqual(kind, "quests.dropped"))
	{
		Notices_Dropped(client, data);
	}
	else if (StrEqual(kind, "quests.replaced"))
	{
		PrintHintText(client, "> NEW DAILY CONTRACT! Type !quest to view.");
		EmitSoundToClient(client, QUEST_SOUND_ALERT);
		CreateTimer(1.0, Timer_ReopenQuests, GetClientUserId(client), TIMER_FLAG_NO_MAPCHANGE);
	}
	else if (StrEqual(kind, "groupquests.completed"))
	{
		Group_OnCompleted(client, data);
	}
}

static void Notices_Completed(int client, JSONObject data)
{
	char description[QUEST_DESC_LEN];
	data.GetString("description", description, sizeof(description));
	TitanAPI_SanitizeRemoteText(description, sizeof(description));
	char rarity[QUEST_RARITY_LEN], tag[24];
	if (data.GetBool("hard"))
	{
		strcopy(tag, sizeof(tag), " (HARD)");
	}
	else if (data.HasKey("rarity") && data.GetString("rarity", rarity, sizeof(rarity)))
	{
		TitanAPI_SanitizeRemoteText(rarity, sizeof(rarity));
		FormatEx(tag, sizeof(tag), " (%s)", rarity);
	}
	char title[QUEST_DESC_LEN + 24];
	Format(title, sizeof(title), "%s%s", description, tag);

	char name[TITAN_CHAT_NAME_BYTES];
	QL_FormatName(client, name, sizeof(name));
	char xp[16], gemText[16];
	QL_Number(data.GetInt("xp"), xp, sizeof(xp));
	int battlepassXp = data.GetInt("battlepassXp");
	int gems = data.GetInt("gems");
	QL_Number(gems, gemText, sizeof(gemText));

	if (battlepassXp > 0)
	{
		QL_PrintItemMessageAll("%s completed the daily contract " ... TITAN_CONTRACT_NAME, name, title);
		QL_PrintItemMessageAll("%s earned: " ... TITAN_COLOR_GOOD ... "%s XP", name, xp);
		QL_PrintItemMessageAll("%s earned: " ... TITAN_COLOR_GOOD ... "%d Battle Pass XP", name, battlepassXp);
		if (gems > 0)
		{
			QL_PrintItemMessageAll("%s earned: " ... TITAN_COLOR_GOOD ... "%s Gems", name, gemText);
		}
	}
	else
	{
		QL_PrintItemMessageAll("%s completed the daily contract " ... TITAN_CONTRACT_NAME ... " and earned " ... TITAN_COLOR_GOOD ... "%s XP", name, title, xp);
		if (gems > 0)
		{
			QL_PrintItemMessageAll("%s completed the daily contract " ... TITAN_CONTRACT_NAME ... " and earned " ... TITAN_COLOR_GOOD ... "%s Gems", name, title, gemText);
		}
	}
	g_iMilestone[client] = data.GetInt("milestone");
	g_iCompleted[client]++;
	Law_Progress(client, 0, LAW_COMPLETE_QUEST);
}

static void Notices_Dropped(int client, JSONObject data)
{
	if (data.GetInt("replaced") > 0)
	{
		PrintHintText(client, "> NEW DAILY CONTRACT! An outdated one was replaced for you.\nType !quest to view.");
	}
	else
	{
		PrintHintText(client, "> NEW DAILY CONTRACT! Type !quest to view.");
	}
	EmitSoundToClient(client, QUEST_SOUND_ALERT);
}
