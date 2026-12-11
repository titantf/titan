// titan-supply: right side panel block (legacy titan/panel.sp:166-197), drawn by
// titan-hud (optional) through TitanHud_SetPanelLine, refreshed from
// TitanHud_OnPanelRefresh right before every redraw:
//   - the April Fools bomb: "Destroy the bomb before it explodes! mm:ss"
//     (every player, while a bomb drop is ticking);
//   - the first live supply faucet: "<tier> Supply Faucet mm:ss" (or "Ns")
//     plus "> RED|BLU <name> (N.Ns)" per player looting it, gated on the
//     `supplyFaucets` setting.

#define SUPPLY_PANEL_OWNER "supply"
#define SUPPLY_PANEL_ORDER 110   // legacy order: after the contract block (100)


static bool Panel_Setting(int client, const char[] key)
{
	int value = 1;
	return !g_bApi || !TitanAPI_GetSetting(client, key, value) || value != 0;
}

public void TitanHud_OnPanelRefresh(int client)
{
	if (!g_bHud || !Titan_IsValidClient(client, false))
	{
		return;
	}
	char text[512];
	Panel_BombText(text, sizeof(text));
	if (Panel_Setting(client, "supplyFaucets"))
	{
		Panel_FaucetText(text, sizeof(text));
	}
	if (text[0] == '\0')
	{
		TitanHud_ClearPanel(client, SUPPLY_PANEL_OWNER);
		return;
	}
	TitanHud_SetPanelLine(client, SUPPLY_PANEL_OWNER, SUPPLY_PANEL_ORDER, text);
}

static void Panel_BombText(char[] text, int maxlen)
{
	if (Util_Holiday() != HOLIDAY_APRILFOOLS)
	{
		return;
	}
	for (int i = g_hSupplyDrops.Length - 1; i >= 0; i--)
	{
		int drop = EntRefToEntIndex(g_hSupplyDrops.Get(i));
		if (drop > 0 && g_iSupplyDropTimeleft[drop] > 0)
		{
			int left = g_iSupplyDropTimeleft[drop];
			Format(text, maxlen, "%sDestroy the bomb before it explodes!\n%02d:%02d\n \n", text, left / 60, left % 60);
		}
	}
}

static void Panel_FaucetText(char[] text, int maxlen)
{
	int maxEntities = GetMaxEntities();
	for (int faucet = MaxClients + 1; faucet < maxEntities && faucet < sizeof(g_iFaucetTimeleft); faucet++)
	{
		if (g_iSupplyFaucetParent[faucet] == INVALID_ENT_REFERENCE || g_iFaucetTimeleft[faucet] <= 0)
		{
			continue;
		}
		int left = g_iFaucetTimeleft[faucet];
		if (left > 60)
		{
			Format(text, maxlen, "%s%s Supply Faucet %02d:%02d\n", text, g_sFaucetName[faucet], left / 60, left % 60);
		}
		else
		{
			Format(text, maxlen, "%s%s Supply Faucet %ds\n", text, g_sFaucetName[faucet], left);
		}
		for (int j = 1; j <= MaxClients; j++)
		{
			if (Titan_IsValidClient(j, false) && EntRefToEntIndex(g_iPickupItem[j]) == faucet)
			{
				Format(text, maxlen, "%s > %s %N (%.1fs)\n", text,
					GetClientTeam(j) == view_as<int>(TFTeam_Blue) ? "BLU" : "RED", j, g_flPickupTime[j]);
			}
		}
		Format(text, maxlen, "%s \n", text);
		break;   // legacy shows the first live faucet only
	}
}
