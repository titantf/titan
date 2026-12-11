// `battlepass.levelUp` notice (legacy BattlePass_LevelUp + T_BattlePass_LevelUp
// broadcasts). The level and its reward items were granted server-side.

void Notices_LevelUp(int client, JSONObject data)
{
	if (client <= 0 || !QL_IsHuman(client) || data == null)
	{
		return;
	}
	char campaign[64];
	data.GetString("campaign", campaign, sizeof(campaign));
	TitanAPI_SanitizeRemoteText(campaign, sizeof(campaign));
	int level = data.GetInt("level");

	char name[MAX_NAME_LENGTH + 16];
	QL_FormatName(client, name, sizeof(name));
	QL_PrintItemMessageAll("%s leveled up their %s Battle Pass to %sLevel %d", name, campaign, QL_COLOR_MYTHIC, level);

	JSONArray items = view_as<JSONArray>(data.Get("items"));
	char itemName[96];
	char quality[32];
	char color[16];
	for (int i = 0; items != null && i < items.Length; i++)
	{
		JSONObject item = view_as<JSONObject>(items.Get(i));
		if (item == null)
		{
			continue;
		}
		item.GetString("name", itemName, sizeof(itemName));
		item.GetString("quality", quality, sizeof(quality));
		TitanAPI_SanitizeRemoteText(itemName, sizeof(itemName));
		Battlepass_QualityColor(quality, color, sizeof(color));
		QL_PrintItemMessageAll("%s earned %s%s%s from the %s battle pass", name, color, itemName, QL_COLOR_WHITE, campaign);
		delete item;
	}
	delete items;
	g_iLevel[client] = level;
	EmitSoundToClient(client, BATTLEPASS_SOUND_LEVELUP);
}
