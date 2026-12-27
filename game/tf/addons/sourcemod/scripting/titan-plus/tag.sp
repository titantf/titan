// titan-plus: the Titan+ chat tag (legacy titan/plus/tag.sp, §16 rows
// 165–167). `!tag <text>` sets it; `!tag` alone captures the next chat line
// through titan-chat (TitanChat_CaptureInput) so the tag can contain
// characters the chat command parser would split. `!tcolor <hex>` sets its
// colour. titan-chat reads `plus.customTitle` / `plus.customTitleColor`.
// `!pcolor <hex>` sets the colour of the chat prefix ("Lvl 12 |", #373):
// titan-chat reads `plus.chatPrefixColor`. Both read the colour in color.sp.
// One tag per player (#1166): `plus.set` writes the same stored value as the
// website's Custom Title (Titan+ settings on /loadout and the /plus page), and
// a website change reaches the game through the `plus` section refresh.

/** The website keeps this much of a tag (`customTitle` in settings.inc). */
#define TAG_MAX_CHARS 32
/** A whole chat line, so a tag that is too long is seen as one. */
#define TAG_LINE_MAX 128

void Tag_Init()
{
	RegConsoleCmd("sm_t", Command_CustomTag, "Set your Titan+ chat tag");
	RegConsoleCmd("sm_tag", Command_CustomTag, "Set your Titan+ chat tag");
	RegConsoleCmd("sm_tcolor", Command_TagColor, "Set your Titan+ chat tag colour: sm_tcolor <hex or reset>");
	RegConsoleCmd("sm_pcolor", Command_PrefixColor, "Set the colour of your chat prefix: sm_pcolor <hex or reset>");
}

/** Say what the tag is and take the next chat line as the new one; `menu`: asked from !plus, which opens again. */
void Tag_Ask(int client, bool menu)
{
	if (!Plus_Require(client))
	{
		return;
	}
	// The tag is the website's Custom Title too (#1166): read it again so a
	// change made there shows, and say what it is now.
	TitanAPI_RefreshPlayer(client, "plus");
	if (g_Plus[client].tag[0] != '\0')
	{
		Plus_Reply(client, "Your tag is \"%s\". It is also your Custom Title on titan.tf/loadout.", g_Plus[client].tag);
	}
	if (g_bChat && TitanChat_CaptureInput(client, Tag_OnCaptured, menu, 30.0))
	{
		Plus_Reply(client, "Type your new tag in chat (30 seconds). Type \"cancel\" to keep the current one.");
	}
	else
	{
		Plus_Reply(client, "Usage: !tag <text>");
	}
}

public Action Command_CustomTag(int client, int args)
{
	if (args == 0)
	{
		Tag_Ask(client, false);
		return Plugin_Handled;
	}
	if (!Plus_Require(client))
	{
		return Plugin_Handled;
	}
	char tag[TAG_LINE_MAX];
	GetCmdArgString(tag, sizeof(tag));
	StripQuotes(tag);
	TrimString(tag);
	Tag_Set(client, tag);
	return Plugin_Handled;
}

/** `data`: true when !plus asked. */
public void Tag_OnCaptured(int client, const char[] text, any data)
{
	if (!Plus_IsHuman(client) || text[0] == '\0')
	{
		return;
	}
	if (StrEqual(text, "cancel", false))
	{
		Plus_Reply(client, "Your custom tag was not changed.");
	}
	else
	{
		char tag[TAG_LINE_MAX];
		strcopy(tag, sizeof(tag), text);
		TrimString(tag);
		Tag_Set(client, tag);
	}
	if (data)
	{
		PlusMenu_Return(client);
	}
}

/** Characters as the website counts them: an emoji (4 bytes) is two. */
static int Tag_Length(const char[] tag)
{
	int count = 0;
	for (int i = 0; tag[i] != '\0'; i++)
	{
		if ((tag[i] & 0xC0) != 0x80)
		{
			count += (tag[i] & 0xF8) == 0xF0 ? 2 : 1;
		}
	}
	return count;
}

void Tag_Set(int client, const char[] tag)
{
	if (Tag_Length(tag) > TAG_MAX_CHARS || strlen(tag) >= PLUS_TAG_MAX)
	{
		Plus_Reply(client, "That tag is too long. It can have %d characters, fewer with emoji or special letters.", TAG_MAX_CHARS);
		return;
	}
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
	Color_Command(client, PlusColor_Tag);
	return Plugin_Handled;
}

/** `hex` is checked by the caller; "" is the default colour. */
void Tag_SetColor(int client, const char[] hex)
{
	if (!Plus_SetString(client, "tagColor", hex, "customTitleColor"))
	{
		Plus_Reply(client, "Your custom tag color could not be saved right now.");
		return;
	}
	strcopy(g_Plus[client].tagColor, sizeof(PlusState::tagColor), hex);
	Plus_Reply(client, "Your custom tag color has been updated.");
}

public Action Command_PrefixColor(int client, int args)
{
	Color_Command(client, PlusColor_Prefix);
	return Plugin_Handled;
}

/** `hex` is checked by the caller; "" gives the prefix its own colours. */
void Tag_SetPrefixColor(int client, const char[] hex)
{
	if (!Plus_SetString(client, "prefixColor", hex, "chatPrefixColor"))
	{
		Plus_Reply(client, "Your chat prefix color could not be saved right now.");
		return;
	}
	strcopy(g_Plus[client].prefixColor, sizeof(PlusState::prefixColor), hex);
	Plus_Reply(client, hex[0] == '\0' ? "Your chat prefix has its own colors again." : "Your chat prefix color has been updated.");
}
