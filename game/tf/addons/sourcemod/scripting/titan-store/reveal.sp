// What a used item shows: chest HUD, item messages, effect text and the
// loot voice lines. Called from Use_OnResult in use.sp.

/**
 * Reveal the applied result (chest HUD, item messages, effect text). `late`: the player
 * pressed a while ago, so nothing that takes the screen (menus, panels) opens (#1467).
 */
void Use_Reveal(int client, JSONObject result, bool late = false)
{
	char kind[16], message[256];
	result.GetString("kind", kind, sizeof(kind));
	result.GetString("message", message, sizeof(message));
	TitanAPI_SanitizeRemoteText(message, sizeof(message));

	JSONObject item = view_as<JSONObject>(result.Get("item"));
	char name[96], quality[24];
	item.GetString("name", name, sizeof(name));
	item.GetString("quality", quality, sizeof(quality));
	delete item;
	Store_PrintItemMessageAll(client, "Player used", quality, name);

	JSONArray items = view_as<JSONArray>(result.Get("items"));
	Use_RevealItems(client, items, kind);
	delete items;

	if (StrEqual(kind, "giftCard") || StrEqual(kind, "refund") || StrEqual(kind, "expPack")
		|| StrEqual(kind, "expander"))
	{
		Titan_PrintPlain(client, "%s", message);
		if (g_cvReopenInventory.BoolValue && !late && !g_bUseFromShop[client])
		{
			FakeClientCommandEx(client, "sm_inventory");
		}
	}
	else if (StrEqual(kind, "mystery"))
	{
		char playerName[TITAN_CHAT_NAME_BYTES];
		TitanChat_StyledName(client, playerName, sizeof(playerName), "\x07FF4040");
		PrintToChat(client, "\x07FFFFFF❄ \x07FF4040▬▬▬\x07FFFFFF▬▬▬\x07FF4040▬▬▬\x07FFFFFF▬▬▬\x07FF4040▬▬▬\x07FFFFFF▬▬▬\x07FF4040▬▬▬\x07FFFFFF▬▬▬\x07FF4040▬▬▬\x07FFFFFF ❄");
		Titan_PrintNamed(client, "     \x07FFFFFF%t", "Reveal christmas", playerName);
	}
	else if (StrEqual(kind, "plusGift"))
	{
		Titan_PrintPlain(client, "%s", message);
		if (StrContains(message, "Welcome") == 0)
		{
			char playerName[TITAN_CHAT_NAME_BYTES], plainName[MAX_NAME_LENGTH];
			TitanChat_StyledName(client, playerName, sizeof(playerName));
			GetClientName(client, plainName, sizeof(plainName));
			Titan_PrintPlainAll("%t", "Reveal plus", playerName);
			PrintCenterTextAll("%t", "Reveal plus", plainName);
		}
		// legacy sm_reloadadmins: roles/plus arrive through the snapshot rev bump
		TitanAPI_RefreshPlayer(client, "profile,plus,roles");
	}
	else if (StrEqual(kind, "questAlter"))
	{
		Titan_PrintPlain(client, "%t", "Reveal contracts");
		if (!late)
		{
			FakeClientCommandEx(client, "sm_quests");
		}
	}
	else if (StrEqual(kind, "cheatCode"))
	{
		Use_RevealCheat(client, result, message);
	}
	else if (StrEqual(kind, "chest") && StrContains(message, "Golden Key:") == 0)
	{
		// a Golden Key made this chest roll twice (#1050): say which item it kept
		Titan_PrintPlain(client, "%s", message);
	}
	else if (!StrEqual(kind, "chest") && !StrEqual(kind, "fragment"))
	{
		Titan_PrintPlain(client, "%s", message);
	}
}

/** Cheat code: "<player> used the cheat code <word>" to all; a shared one also as centre text. */
static void Use_RevealCheat(int client, JSONObject result, const char[] message)
{
	Titan_PrintPlain(client, "%s", message);
	JSONObject cheat = result.HasKey("cheat") ? view_as<JSONObject>(result.Get("cheat")) : null;
	if (cheat == null)
	{
		return;
	}
	char word[48], name[64], kind[16];
	cheat.GetString("word", word, sizeof(word));
	cheat.GetString("name", name, sizeof(name));
	cheat.GetString("kind", kind, sizeof(kind));
	delete cheat;
	TitanAPI_SanitizeRemoteText(word, sizeof(word));
	TitanAPI_SanitizeRemoteText(name, sizeof(name));
	char playerName[TITAN_CHAT_NAME_BYTES], coloured[64];
	TitanChat_StyledName(client, playerName, sizeof(playerName));
	FormatEx(coloured, sizeof(coloured), "\x07E0DA66%s", word);
	Titan_PrintPlainAll("%t", "Reveal cheat", playerName, coloured);
	if (StrEqual(kind, "shared"))
	{
		char plainName[MAX_NAME_LENGTH];
		GetClientName(client, plainName, sizeof(plainName));
		PrintCenterTextAll("%t", "Reveal shared cheat", plainName, name);
	}
}

static void Use_RevealItems(int client, JSONArray items, const char[] kind)
{
	bool chest = StrEqual(kind, "chest");
	bool fragment = StrEqual(kind, "fragment");
	char name[96], quality[24], type[48], display[160];
	for (int i = 0; i < items.Length; i++)
	{
		JSONObject granted = view_as<JSONObject>(items.Get(i));
		granted.GetString("name", name, sizeof(name));
		granted.GetString("quality", quality, sizeof(quality));
		granted.GetString("type", type, sizeof(type));
		delete granted;
		Store_PrintItemMessageAll(client, chest || fragment ? "Player unboxed" : "Player was gifted", quality, name);
		if ((chest || fragment) && !(GetClientButtons(client) & IN_SCORE))
		{
			Store_DisplayName("", name, display, sizeof(display));
			TrimString(display);
			SetHudTextParams(-1.0, -1.0, 5.0, 255, 255, 255, 255);
			ShowSyncHudText(client, g_hCountdownHud, "%T", "Reveal unboxed", client, display, type);
		}
		if (chest)
		{
			Use_SpeakLoot(client, quality);
		}
	}
	if (fragment)
	{
		bool supplyDrop = StrContains(g_sUseFunction[client], "SupplyDrop") != -1;
		switch (GetRandomInt(supplyDrop ? 1 : 2, 3))
		{
			case 1:
			{
				Titan_SpeakConcept(client, "TLK_MVM_LOOT_COMMON");
			}
			case 2:
			{
				Titan_SpeakConcept(client, "TLK_MVM_LOOT_RARE");
			}
			case 3:
			{
				Titan_SpeakConcept(client, "TLK_MVM_LOOT_ULTRARARE");
			}
		}
	}
}

/** Legacy Chest_Callback voice line by rarity. */
static void Use_SpeakLoot(int client, const char[] rarity)
{
	if (StrEqual(rarity, "Common") || StrEqual(rarity, "Uncommon") || StrEqual(rarity, "Rare"))
	{
		Titan_SpeakConcept(client, "TLK_MVM_LOOT_COMMON");
	}
	else if (StrEqual(rarity, "Epic") || StrEqual(rarity, "Legendary"))
	{
		Titan_SpeakConcept(client, "TLK_MVM_LOOT_RARE");
	}
	else if (StrEqual(rarity, "Mythic") || StrEqual(rarity, "Holy") || StrEqual(rarity, "Divine")
		|| StrEqual(rarity, "Grand") || StrEqual(rarity, "Sacred") || StrEqual(rarity, "Exotic")
		|| StrEqual(rarity, "Corrupted") || StrEqual(rarity, "Lost") || StrEqual(rarity, "Iconic")
		|| StrEqual(rarity, "Titanium"))
	{
		Titan_SpeakConcept(client, "TLK_MVM_LOOT_ULTRARARE");
	}
}
