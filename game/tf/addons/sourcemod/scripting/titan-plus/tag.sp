// titan-plus: the Titan+ chat tag (legacy titan/plus/tag.sp, §16 rows
// 165–167). `!tag <text>` sets it; `!tag` alone captures the next chat line
// through titan-chat (TitanChat_CaptureInput) so the tag can contain
// characters the chat command parser would split. `!tcolor <hex>` sets its
// colour. titan-chat reads `plus.customTitle` / `plus.customTitleColor`.

void Tag_Init()
{
	RegConsoleCmd("sm_t", Command_CustomTag, "Set your Titan+ chat tag");
	RegConsoleCmd("sm_tag", Command_CustomTag, "Set your Titan+ chat tag");
	RegConsoleCmd("sm_tcolor", Command_TagColor, "Set your Titan+ chat tag colour (hex)");
}

public Action Command_CustomTag(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	if (args == 0)
	{
		if (g_bChat && TitanChat_CaptureInput(client, Tag_OnCaptured, 0, 30.0))
		{
			Plus_Reply(client, "Type your new tag in chat (30 seconds). Type \"cancel\" to keep the current one.");
		}
		else
		{
			Plus_Reply(client, "Usage: !tag <text>");
		}
		return Plugin_Handled;
	}
	char tag[PLUS_TAG_MAX];
	GetCmdArgString(tag, sizeof(tag));
	StripQuotes(tag);
	TrimString(tag);
	Tag_Set(client, tag);
	return Plugin_Handled;
}

public void Tag_OnCaptured(int client, const char[] text, any data)
{
	if (!Plus_IsHuman(client) || text[0] == '\0')
	{
		return;
	}
	if (StrEqual(text, "cancel", false))
	{
		Plus_Reply(client, "Your custom tag was not changed.");
		return;
	}
	char tag[PLUS_TAG_MAX];
	strcopy(tag, sizeof(tag), text);
	TrimString(tag);
	Tag_Set(client, tag);
}

void Tag_Set(int client, const char[] tag)
{
	if (!Plus_SetString(client, "tag", tag, "customTitle"))
	{
		Plus_Reply(client, "Your custom tag could not be saved right now.");
		return;
	}
	strcopy(g_Plus[client].tag, sizeof(PlusState::tag), tag);
	Plus_Reply(client, "Your custom tag has been updated.");
}

void Tag_CancelCapture(int client)
{
	if (g_bChat && client > 0 && client <= MaxClients && IsClientInGame(client))
	{
		TitanChat_CancelCapture(client);
	}
}

public Action Command_TagColor(int client, int args)
{
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	char hex[PLUS_HEX_MAX];
	GetCmdArgString(hex, sizeof(hex));
	TrimString(hex);
	if (!Plus_IsHex(hex))
	{
		Plus_Reply(client, "The hex value you have provided is invalid.");
		return Plugin_Handled;
	}
	if (!Plus_SetString(client, "tagColor", hex, "customTitleColor"))
	{
		Plus_Reply(client, "Your custom tag color could not be saved right now.");
		return Plugin_Handled;
	}
	strcopy(g_Plus[client].tagColor, sizeof(PlusState::tagColor), hex);
	Plus_Reply(client, "Your custom tag color has been updated.");
	return Plugin_Handled;
}
