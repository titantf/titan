// The rewards of a level-up (LevelUp_OnReward, notice `economy.levelReward`):
// chat line, hint and a panel that opens the chest in one press (#2029). The announcement and
// the sounds are in levelup.sp.
// Rebirth perks (#756): `economy.levelReward` also carries `perkCents` (the
// extra credits of the rebirth credit bonus, already in `cents`) and
// `perkChest` (the chest came out higher from the rebirth chest floor or
// luck); both are shown and logged as `[rebirth-perks]`.
// Several levels at once (#1701): every level pays its own credits and chest.
// `economy.levelReward` then carries `levels` (how many) and `chests
// [{rarity, qty}]`, highest rarity first, next to `chest` (the best one) and
// `cents` (the total). The player reads one line and one panel with all of
// it, logged as `[level-reward]`; the highest tier passed is announced.

/** "Open it now" of the level-up panel. The panel opens by itself, so it uses 7 and 0: 1 to 6 are weapon keys (#4000). */
#define LEVELUP_KEY_OPEN 7

/** The chest of the level-up panel on screen, opened by its "Open it now" (#141). */
static char g_sLevelUpChest[MAXPLAYERS + 1][48];

void LevelUp_OnReward(int client, JSONObject data)
{
	if (!Economy_IsHuman(client) || data == null)
	{
		return;
	}
	int level = data.GetInt("level");
	int cents = data.GetInt("cents");
	int from = LevelUp_From(data, level);
	int levels = data.HasKey("levels") ? data.GetInt("levels") : 1;
	char chest[32], credits[32], prefix[512], text[512];
	data.GetString("chest", chest, sizeof(chest));
	Titan_FormatCredits(cents, credits, sizeof(credits));
	int perkCents = data.HasKey("perkCents") ? data.GetInt("perkCents") : 0;
	bool perkChest = data.HasKey("perkChest") && data.GetBool("perkChest");
	char perk[64];
	LevelUp_PerkText(perkCents, perkChest, perk, sizeof(perk));
	if (perk[0] != '\0')
	{
		LogMessage("[rebirth-perks] %L level %d: +%d cents, %s chest%s", client, level, perkCents, chest,
			perkChest ? " (raised)" : "");
	}

	char chestLines[256];
	int chests = LevelUp_ChestLines(data, chest, chestLines, sizeof(chestLines));
	Display_Notification(client, "earned", prefix, sizeof(prefix));
	Format(text, sizeof(text), "%s\x07%s%s", prefix, ECON_RARITY_MYTHIC, credits);
	if (chests > 1)
	{
		Format(text, sizeof(text), "%s\x01 and \x07%s%d chests\x01 for %d levels", text, ECON_RARITY_MYTHIC, chests, levels);
		LogMessage("[level-reward] %L level %d to %d: %d levels, %d cents, %d chests", client, from, level, levels, cents, chests);
		PrintHintText(client, "Rewards Earned: %d Chests", chests);
	}
	else
	{
		PrintHintText(client, "Reward Earned: %s Chest", chest);
	}
	Display_ItemMessage(client, text);

	int mode = g_iLevelUpMode[client];
	if (mode != 1 && mode != 2)
	{
		return;
	}
	bool tiers = g_iRebirths[client] == 0;
	Panel panel = new Panel();
	Titan_PanelTitle(panel, tiers && LevelUp_PromotionPassed(from, level) ? "PROMOTION\n \n" : "Level Up\n \n");
	char line[192], formatted[TITAN_LEVEL_TEXT];
	TitanLevel_Format(level, formatted, sizeof(formatted));
	Format(line, sizeof(line), "You have reached\nLevel %s!", formatted);
	panel.DrawText(line);
	panel.DrawText(" ");
	if (levels > 1)
	{
		Format(line, sizeof(line), "You gained %d levels at once.", levels);
		panel.DrawText(line);
		panel.DrawText(" ");
	}
	char tier[64], color[16];
	if (tiers && LevelUp_TierPassed(from, level, tier, sizeof(tier), color, sizeof(color)))
	{
		panel.DrawText("Unlocked:");
		Format(line, sizeof(line), " ⤷ %s", tier);
		panel.DrawText(line);
		panel.DrawText(" ");
	}
	panel.DrawText("You have earned:");
	panel.DrawText(chestLines);
	Format(line, sizeof(line), " ⤷ %s", credits);
	panel.DrawText(line);
	if (perk[0] != '\0')
	{
		Format(line, sizeof(line), " ⤷ Rebirth perk: %s", perk);
		panel.DrawText(line);
	}
	char chestName[48];
	Format(chestName, sizeof(chestName), "%s Chest", chest);
	int on;
	if (chest[0] != '\0' && g_bApi && TitanAPI_GetSetting(client, "autoOpenChests", on) && on != 0)
	{
		panel.DrawText(chests > 1 ? " \nYour chests open by themselves." : " \nYour chest opens by itself."); // #2281
		chest[0] = '\0'; // nothing to offer, and no way to titan.tf needed
	}
	bool offer = chest[0] != '\0' && LevelUp_CanOfferChest(client, chestName);
	if (chest[0] != '\0' && !offer)
	{
		panel.DrawText(chests > 1 ? " \nYour chests are in your inventory.\n \nOpen them at titan.tf/inventory"
			: " \nYour chest is in your inventory.\n \nOpen it at titan.tf/inventory"); // #1670
	}
	panel.DrawText(" ");
	if (offer)
	{
		panel.CurrentKey = LEVELUP_KEY_OPEN;
		panel.DrawItem(chests > 1 ? "Open the best one now" : "Open it now");
		panel.CurrentKey = TITAN_MENU_KEY_EXIT;
		panel.DrawItem("Later", ITEMDRAW_CONTROL);
		// Named after Send: the panel it replaces is cancelled inside Send and clears the name.
		panel.Send(client, LevelUp_PanelHandler, MENU_TIME_FOREVER);
		strcopy(g_sLevelUpChest[client], sizeof(g_sLevelUpChest[]), chestName);
	}
	else
	{
		panel.CurrentKey = TITAN_MENU_KEY_EXIT;
		panel.DrawItem("Continue", ITEMDRAW_CONTROL);
		panel.Send(client, Titan_MenuHandler_Close, MENU_TIME_FOREVER);
	}
	delete panel;
	LevelUp_Sound(client, LEVELUP_SOUND_PANEL);
}

/**
 * The panel lines of the chests a level-up gave, highest rarity first
 * (" ⤷ 2x Rare Chest"), one line without a count for a single chest. Returns
 * how many chests they are. A server from before #1701 sends no `chests`.
 */
static int LevelUp_ChestLines(JSONObject data, const char[] best, char[] out, int maxlen)
{
	Format(out, maxlen, " ⤷ %s Chest", best);
	JSONArray list = data.HasKey("chests") ? view_as<JSONArray>(data.Get("chests")) : null;
	if (list == null)
	{
		return 1;
	}
	int total;
	char lines[256], rarity[32];
	for (int i = 0; i < list.Length; i++)
	{
		JSONObject entry = view_as<JSONObject>(list.Get(i));
		int qty = entry.GetInt("qty");
		entry.GetString("rarity", rarity, sizeof(rarity));
		delete entry;
		total += qty;
		Format(lines, sizeof(lines), "%s%s ⤷ %dx %s Chest", lines, i > 0 ? "\n" : "", qty, rarity);
	}
	delete list;
	if (total <= 1)
	{
		return 1;
	}
	strcopy(out, maxlen, lines);
	return total;
}

/**
 * What the rebirth perks added to a level-up reward ("+$0.25, better chest"),
 * empty when they added nothing.
 */
static void LevelUp_PerkText(int perkCents, bool perkChest, char[] out, int maxlen)
{
	out[0] = '\0';
	if (perkCents > 0)
	{
		char extra[32];
		Titan_FormatCredits(perkCents, extra, sizeof(extra));
		Format(out, maxlen, "+%s", extra);
	}
	if (perkChest)
	{
		Format(out, maxlen, "%s%sbetter chest", out, out[0] != '\0' ? ", " : "");
	}
}

/** Whether titan-items will ask to open this chest: only where it can be opened (#1670). */
static bool LevelUp_CanOfferChest(int client, const char[] name)
{
	return GetFeatureStatus(FeatureType_Native, "TitanItems_CanOfferChest") == FeatureStatus_Available
		&& TitanItems_CanOfferChest(client, name);
}

/** "Open it now" opens the chest; "Later" leaves it in the inventory. */
public int LevelUp_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action == MenuAction_Select && key == LEVELUP_KEY_OPEN && g_sLevelUpChest[client][0] != '\0')
	{
		if (GetFeatureStatus(FeatureType_Native, "TitanItems_OpenOfferedChest") != FeatureStatus_Available
			|| !TitanItems_OpenOfferedChest(client, g_sLevelUpChest[client]))
		{
			Titan_PrintToChat(client, "Your chest can't open here right now. It is in your inventory: titan.tf/inventory");
		}
	}
	if (action == MenuAction_Select || action == MenuAction_Cancel)
	{
		g_sLevelUpChest[client][0] = '\0';
	}
	return 0;
}
