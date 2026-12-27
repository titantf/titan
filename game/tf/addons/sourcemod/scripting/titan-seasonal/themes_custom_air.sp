// titan-seasonal: the fog and weather pages of "Customize" in !themes
// (titantf/titan#1857). The mix itself and the other pages are in themes_custom.sp.

// ---- the fog ---------------------------------------------------------------------

void ThemeCustom_Fog(int client)
{
	char line[64], title[32];
	int percent = RoundToNearest(g_ThemeDraft[client].fogDensity * 100.0);
	int style = percent > 0 ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED;
	Menu menu = new Menu(Menu_OnCustomFog);
	Titan_MenuTitle(menu, Fog_MapKeeps() ? "Customize -> Fog\nThis map keeps its own fog: Slender bosses see as far as it lets them" : "Customize -> Fog");
	strcopy(line, sizeof(line), "Strength: off");
	if (percent > 0)
	{
		Format(line, sizeof(line), "Strength: %d%%", percent);
	}
	menu.AddItem("", line);
	Format(line, sizeof(line), "Distance: %s", g_sLookFarTitles[Look_FarStep(g_ThemeDraft[client].fogEnd)]);
	menu.AddItem("", line, style);
	Look_FogTitle(g_ThemeDraft[client].fogColor, title, sizeof(title));
	Format(line, sizeof(line), "Colour: %s", title);
	menu.AddItem("", line, style);
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_OnCustomFog(Menu menu, MenuAction action, int client, int item)
{
	if (ThemeCustom_Leaves(menu, action, client, item))
	{
		return 0;
	}
	if (item == 2)
	{
		ThemeCustom_FogColors(client, 0);
		return 0;
	}
	if (item == 0)
	{
		Look_NextThick(g_ThemeDraft[client]);
		if (g_ThemeDraft[client].fogDensity == 0.0 && g_ThemeDraft[client].air[0] > 0)
		{
			g_ThemeDraft[client].air[0] = 0;
			Seasonal_Reply(client, "The lightning is a glow in the fog, so it is off now too.");
		}
	}
	else
	{
		Look_NextFar(g_ThemeDraft[client]);
	}
	ThemeCustom_Preview(client, false);
	ThemeCustom_Fog(client);
	return 0;
}

static void ThemeCustom_FogColors(int client, int first)
{
	char line[64], title[32];
	Look_FogTitle(g_ThemeDraft[client].fogColor, title, sizeof(title));
	Menu menu = new Menu(Menu_OnCustomFogColor);
	Titan_MenuTitle(menu, "Customize -> Fog -> Colour");
	for (int i = 0; i < sizeof(g_sLookFogTitles); i++)
	{
		ThemeCustom_Line(line, sizeof(line), StrEqual(title, g_sLookFogTitles[i]), g_sLookFogTitles[i]);
		menu.AddItem("", line);
	}
	menu.ExitBackButton = true;
	menu.DisplayAt(client, first, MENU_TIME_FOREVER);
}

public int Menu_OnCustomFogColor(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_Cancel && item == MenuCancel_ExitBack && ThemeCustom_Has(client))
	{
		ThemeCustom_Fog(client);
		return 0;
	}
	if (ThemeCustom_Leaves(menu, action, client, item))
	{
		return 0;
	}
	for (int i = 0; i < 3; i++)
	{
		g_ThemeDraft[client].fogColor[i] = g_iLookFogColors[item][i];
		g_ThemeDraft[client].farColor[i] = g_iLookFogColors[item][i]; // the hills behind the map go with it
	}
	ThemeCustom_Preview(client, false);
	ThemeCustom_FogColors(client, GetMenuSelectionPosition());
	return 0;
}

// ---- what is in the air ----------------------------------------------------------

void ThemeCustom_Air(int client)
{
	char line[64];
	Menu menu = new Menu(Menu_OnCustomAir);
	Titan_MenuTitle(menu, "Customize -> Weather\nChoose again for more or less");
	for (int i = 0; i < THEME_AIRS; i++)
	{
		Format(line, sizeof(line), "%s: %s", g_sLookAirTitles[i], g_sLookAmounts[g_ThemeDraft[client].air[i]]);
		menu.AddItem("", line);
	}
	menu.ExitBackButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_OnCustomAir(Menu menu, MenuAction action, int client, int item)
{
	if (ThemeCustom_Leaves(menu, action, client, item))
	{
		return 0;
	}
	g_ThemeDraft[client].air[item] = (g_ThemeDraft[client].air[item] + 1) % (THEME_AIR_MOST + 1);
	Look_Clamp(g_ThemeDraft[client]); // lightning brings some fog
	ThemeCustom_Preview(client, false);
	ThemeCustom_Air(client);
	return 0;
}
