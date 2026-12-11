// titan-items: the sell-back panel (legacy titan/item/inventory/sell.sp). The
// price shown is the server's (`sellPriceCents`, 60 % of the shop price); the
// `items.sell` event carries it only as the expected payout, so a changed
// price is refused instead of paid. The shop does not buy back items above
// $5 000, gifts or EXP packs (server rule).

#define SELL_MAX_PRICE_CENTS 500000

void Sell_Panel(int client)
{
	char title[512];
	Format(title, sizeof(title), "%s%s %s\n%s", g_Selected[client].favourite ? "★ " : "", g_Selected[client].quality, g_Selected[client].name, g_Selected[client].type);
	Titan_RemoveHexColors(title, sizeof(title));

	Panel panel = new Panel();
	panel.SetTitle(title);
	panel.DrawItem(" ", ITEMDRAW_SPACER);
	panel.DrawText(g_Selected[client].description);
	panel.DrawItem(" ", ITEMDRAW_SPACER);
	char money[32];
	char line[64];
	bool sellable = g_Selected[client].sellable && g_Selected[client].sellPriceCents > 0;
	Titan_FormatCredits(sellable ? g_Selected[client].sellPriceCents : 0, money, sizeof(money));
	Format(line, sizeof(line), "Sell for %s (60%%)", money);
	panel.DrawItem(line, sellable ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	panel.DrawText(" ");
	if (g_Selected[client].priceCents > SELL_MAX_PRICE_CENTS)
	{
		PrintToChat(client, "%s The shop does not buy back items of this high value.", CHAT_TAG);
	}
	for (int i = 0; i < 4; i++)
	{
		panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	}
	panel.DrawItem("[<]", ITEMDRAW_CONTROL);
	panel.DrawItem("[>]", ITEMDRAW_DISABLED);
	panel.DrawItem("[Close]", ITEMDRAW_CONTROL);
	panel.Send(client, Sell_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Sell_PanelHandler(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select || !Items_IsHuman(client))
	{
		return 0;
	}
	if (key == 3)
	{
		if (g_Selected[client].favourite)
		{
			Items_Hud(client, true, "You cannot sell favourited items.");
			PrintToChat(client, "%s You cannot sell favourited items.", CHAT_TAG);
			Inspect_Open(client, g_Selected[client].inventoryId);
		}
		else
		{
			Actions_Sell(client);
		}
	}
	else if (key == 8)
	{
		Inspect_Open(client, g_Selected[client].inventoryId);
	}
	return 0;
}
