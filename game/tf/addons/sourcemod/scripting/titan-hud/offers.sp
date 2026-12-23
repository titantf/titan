// titan-hud: the blocks of the side panel's Auto mode (#1419, setting
// `sidePanel`: 0 Manual, 1 Auto). The owners offer what the player tracks with
// TitanHud_OfferPanelLine from TitanHud_OnPanelRefresh; the ranking is in
// auto.sp, which also drops an offer that is not tracked. Offers live for one redraw, so a block whose owner stops offering
// it (or is unloaded) is gone at the next one.

ArrayList g_hOffers[MAXPLAYERS + 1];     // AutoItem
ArrayList g_hAutoHeld[MAXPLAYERS + 1];   // keys of the last redraw, in order
float g_fAutoSortAt[MAXPLAYERS + 1];

void Offers_ClearClient(int client)
{
	delete g_hOffers[client];
	delete g_hAutoHeld[client];
	g_fAutoSortAt[client] = 0.0;
}

/** Before the owners refresh: forget the last offers. */
void Offers_Begin(int client)
{
	if (g_hOffers[client] == null)
	{
		g_hOffers[client] = new ArrayList(sizeof(AutoItem));
		g_hAutoHeld[client] = new ArrayList(ByteCountToCells(AUTO_KEY_LEN));
		return;
	}
	g_hOffers[client].Clear();
}

// native bool TitanHud_IsPanelAuto(int client);
public any Native_IsPanelAuto(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	return client > 0 && client <= MaxClients && g_Cache[client].panelAuto;
}

// native void TitanHud_OfferPanelLine(int client, const char[] owner, const char[] id, int rank, int percent, bool here, const char[] text);
public any Native_OfferPanelLine(Handle plugin, int numParams)
{
	int client = GetNativeCell(1);
	if (client <= 0 || client > MaxClients || !g_Cache[client].panelAuto || g_hOffers[client] == null)
	{
		return 0;
	}
	AutoItem item;
	char id[40];
	GetNativeString(2, item.owner, sizeof(item.owner));
	GetNativeString(3, id, sizeof(id));
	FormatEx(item.key, sizeof(item.key), "%s:%s", item.owner, id);
	item.tier = AUTO_TIER_PROGRESS;
	item.order = GetNativeCell(4);
	item.percent = GetNativeCell(5);
	item.here = GetNativeCell(6);
	GetNativeString(7, item.text, sizeof(item.text));
	Offers_Push(client, item);
	return 0;
}

/** Add one block, or replace the one with the same key. */
static void Offers_Push(int client, AutoItem item)
{
	if (item.text[0] == '\0')
	{
		return;
	}
	int index = g_hOffers[client].FindString(item.key);
	if (index == -1)
	{
		g_hOffers[client].PushArray(item, sizeof(AutoItem));
	}
	else
	{
		g_hOffers[client].SetArray(index, item, sizeof(AutoItem));
	}
}

/** What the Auto panel of `client` shows, as blocks in order. */
void Offers_Blocks(int client, const char[] spectators, ArrayList blocks)
{
	AutoItem item;
	strcopy(item.key, sizeof(item.key), "spectators");
	strcopy(item.owner, sizeof(item.owner), "spectators");
	strcopy(item.text, sizeof(item.text), spectators);
	item.tier = AUTO_TIER_SPECTATORS;
	Offers_Push(client, item);
	PanelLine line;
	for (int i = 0; g_hPanel[client] != null && i < g_hPanel[client].Length; i++)
	{
		g_hPanel[client].GetArray(i, line, sizeof(line));
		Auto_FromLine(line, item);
		Offers_Push(client, item);
	}
	float now = GetEngineTime();
	bool resort = now - g_fAutoSortAt[client] >= AUTO_SORT_EVERY;
	if (resort)
	{
		g_fAutoSortAt[client] = now;
	}
	Auto_Rank(g_hOffers[client], g_hAutoHeld[client], resort);
	Auto_Blocks(g_hOffers[client], g_hAutoHeld[client], blocks);
}
