// titan-plus: `sm_fakeitem <target> "<method>" "<quality>" "<name>"` (legacy
// titan/plus/fakemessage.sp, flag custom6): a fun "X has found: Item" chat
// line. Nothing is granted; the message is only printed. The quality is a
// TF2 quality name (unique, strange, unusual…) or a hex colour.

static const char g_sQualityNames[][] =
{
	"normal", "unique", "vintage", "genuine", "strange", "unusual", "haunted",
	"collectors", "decorated", "community", "selfmade", "valve"
};

static const char g_sQualityColors[][] =
{
	"B2B2B2", "FFD700", "476291", "4D7455", "CF6A32", "8650AC", "38F3AB",
	"AA0000", "FAFAFA", "70B04A", "70B04A", "A50F79"
};

void FakeItem_Init()
{
	RegAdminCmd("sm_fakeitem", Command_FakeItem, ADMFLAG_CUSTOM6, "Print a fake item found message: sm_fakeitem <player> <method> <quality> <item>");
}

/** Legacy method aliases ("Found" → "has found:", "Craft" → "has crafted:", …). */
void FakeItem_Method(const char[] method, char[] out, int maxlen)
{
	if (StrEqual(method, "Found", false) || StrEqual(method, "Drop", false))
	{
		strcopy(out, maxlen, "has found:");
	}
	else if (StrEqual(method, "Craft", false) || StrEqual(method, "Crafted", false))
	{
		strcopy(out, maxlen, "has crafted:");
	}
	else if (StrEqual(method, "Trade", false) || StrEqual(method, "Traded", false))
	{
		strcopy(out, maxlen, "has traded for:");
	}
	else if (StrEqual(method, "Buy", false) || StrEqual(method, "Bought", false) || StrEqual(method, "Store", false))
	{
		strcopy(out, maxlen, "has purchased:");
	}
	else if (StrEqual(method, "Unbox", false) || StrEqual(method, "Unboxed", false) || StrEqual(method, "Uncrate", false)
		|| StrEqual(method, "crate", false))
	{
		strcopy(out, maxlen, "has unboxed:");
	}
	else if (StrEqual(method, "Gift", false))
	{
		strcopy(out, maxlen, "has received a gift:");
	}
	else if (StrEqual(method, "Earned", false) || StrEqual(method, "Earneded", false))
	{
		strcopy(out, maxlen, "has earned:");
	}
	else if (StrEqual(method, "Refund", false) || StrEqual(method, "Refunded", false))
	{
		strcopy(out, maxlen, "has been refunded:");
	}
	else if (StrEqual(method, "Wrapped", false) || StrEqual(method, "Wrap", false))
	{
		strcopy(out, maxlen, "has wrapped a gift:");
	}
	else
	{
		// Anything else is printed as typed.
		strcopy(out, maxlen, method);
	}
}

void FakeItem_Color(const char[] quality, char[] out, int maxlen)
{
	for (int i = 0; i < sizeof(g_sQualityNames); i++)
	{
		if (StrEqual(quality, g_sQualityNames[i], false))
		{
			Format(out, maxlen, "\x07%s", g_sQualityColors[i]);
			return;
		}
	}
	if (strlen(quality) == 6 && Plus_IsHex(quality))
	{
		Format(out, maxlen, "\x07%s", quality);
		return;
	}
	strcopy(out, maxlen, "\x01");
}

public Action Command_FakeItem(int client, int args)
{
	if (args != 4)
	{
		Plus_Reply(client, "Usage: !fakeitem <client> <\"item method\"> <\"item quality\"> <\"item name\">");
		return Plugin_Handled;
	}
	if (client != 0 && GetFeatureStatus(FeatureType_Native, "BaseComm_IsClientGagged") == FeatureStatus_Available
		&& BaseComm_IsClientGagged(client))
	{
		Plus_Reply(client, "You are gagged, so you can't print an item message.");
		return Plugin_Handled;
	}
	char pattern[MAX_TARGET_LENGTH], targetName[MAX_TARGET_LENGTH];
	GetCmdArg(1, pattern, sizeof(pattern));
	int targets[MAXPLAYERS];
	bool ml;
	int count = ProcessTargetString(pattern, client, targets, sizeof(targets), COMMAND_FILTER_CONNECTED,
		targetName, sizeof(targetName), ml);
	if (count <= 0)
	{
		ReplyToTargetError(client, count);
		return Plugin_Handled;
	}
	char method[64], methodText[64], quality[32], color[16], item[64];
	GetCmdArg(2, method, sizeof(method));
	FakeItem_Method(method, methodText, sizeof(methodText));
	GetCmdArg(3, quality, sizeof(quality));
	FakeItem_Color(quality, color, sizeof(color));
	GetCmdArg(4, item, sizeof(item));
	for (int i = 0; i < count; i++)
	{
		int target = targets[i];
		if (target <= 0 || !IsClientInGame(target))
		{
			continue;
		}
		char name[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(target, name, sizeof(name), GetClientTeam(target) == view_as<int>(TFTeam_Blue) ? "\x0799CCFF" : "\x07FF4040");
		Titan_PrintNamed(0, "%s %s %s%s", name, methodText, color, item);
	}
	return Plugin_Handled;
}
