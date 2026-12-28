// titan-items: item chat messages (legacy titan/item/function/{message,item,
// rarity}.sp). The grant itself is server-side now; TitanItems_AnnounceItem
// only prints the legacy "<name> has <method>: <item>" line.

/** Legacy PrintItemMessage: only to players with item notifications on. */
void Messages_PrintItem(int client, const char[] message)
{
	if (!Items_IsHuman(client) || !g_bItemNotifications[client])
	{
		return;
	}
	char text[512];
	strcopy(text, sizeof(text), message);
	Titan_RemoveHexColors(text, sizeof(text));
	Titan_PrintLine(client, C_DEFAULT, text);
}

/** Legacy PrintItemMessageAll. */
void Messages_PrintItemAll(const char[] message)
{
	for (int i = 1; i <= MaxClients; i++)
	{
		Messages_PrintItem(i, message);
	}
}

/** Legacy announcement half of Item_Create. */
void Messages_AnnounceItem(int client, const char[] method, const char[] quality, const char[] name, int quantity, bool announceAll)
{
	if (!Items_IsHuman(client) || quantity < 1 || method[0] == '\0' || quality[0] == '\0' || name[0] == '\0')
	{
		return;
	}
	char cleanName[ITEM_NAME_LEN];
	strcopy(cleanName, sizeof(cleanName), name);
	Titan_RemoveHexColors(cleanName, sizeof(cleanName));
	char color[16];
	TitanItems_RarityColor(quality, color, sizeof(color));
	char message[512], playerName[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, playerName, sizeof(playerName), C_DEFAULT);
	if (quantity == 1)
	{
		Format(message, sizeof(message), "%s has %s: \x07%s%s", playerName, method, color, cleanName);
		Titan_FitHint(client, "new item", "New Item: %s " ... FIT_NAME, quality, cleanName);
	}
	else
	{
		Format(message, sizeof(message), "%s has %s: \x07%s%s %s(x%d)", playerName, method, color, cleanName, C_WHITE, quantity);
		Titan_FitHint(client, "new item", "New Items: %s " ... FIT_NAME ... " (x%d)", quality, cleanName, quantity);
	}
	if (announceAll)
	{
		Messages_PrintItemAll(message);
	}
	else
	{
		Messages_PrintItem(client, message);
	}
}

public any Native_AnnounceItem(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	char method[64]; // "earned from playing 10 hours in 7 days" needs more than 32
	char quality[32];
	char name[ITEM_NAME_LEN];
	GetNativeString(2, method, sizeof(method));
	GetNativeString(3, quality, sizeof(quality));
	GetNativeString(4, name, sizeof(name));
	Messages_AnnounceItem(client, method, quality, name, GetNativeCell(5), GetNativeCell(6));
	return 0;
}
