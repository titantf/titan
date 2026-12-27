// titan-seasonal: the themes of a map (titantf/titan#330, #1768): another sky,
// light and fog on a map that was made for something else. Our own rewrite of
// the idea of "[TF2] Themes" by J-Factor (GPL v3,
// https://forums.alliedmods.net/showthread.php?t=105608); the table is in
// themes_pure.sp, who gets to choose in themes_choose.sp, the menu in
// themes_menu.sp, a mix of an admin's own in themes_custom.sp and the presets that
// every server shares in themes_presets.sp (#1857).
//
// What a theme changes, without client commands or screen overlays, and all of it
// on the map that is running, without a new round:
//   - the sky picture (sv_skyname). The server sends the new name to everyone, and
//     TF2 compares it with the picture it has every time it draws the sky
//     (R_DrawSkyBox), then loads the new one. Valve's skybox_swapper does the same.
//     Pyroland's sky needs small files from our server, sent when the map starts with it
//     (#1690): players who fetch them get it (Theme_SkyOwn), others the closest of the game;
//   - the light of the map (light style 0) and, for the four dark steps, a limit on
//     the exposure (themes_exposure.sp). Players, robots and anything else that moves
//     keep their own light and only the exposure makes them darker, so they stand out
//     from the walls. On a running map it changes in small steps over a few seconds;
//   - the fog: one of our own through weather_fog.sp, at most THEME_FOG_MAX, and
//     the colour of the fog in the far scenery. Only for players with `snow` on
//     (!snow, the settings menu, the website): the others keep the map's;
//   - the colours: one or two colour files over the whole picture
//     (themes_color.sp, titantf/titan#1857), sent like the sky when the map starts with it;
//   - leaves, rain or snow around each player (weather.sp), for those with `snow` on;
//   - the glow of the sun goes out.
// The map gives all of it back when the theme ends; the next map starts fresh.
// The weather goes first (weather.sp): a storm at night has the storm's fog.

#define THEME_STEP        1.0   // seconds from one step of the light to the next
#define THEME_SUNS        8

static ConVar s_cvSky;
static ThemeId s_eTheme = Theme_None;    // the theme on this map
static int s_iThemeVersion;              // ... and which state of it: a mix and a preset can change
static char s_sMapSky[64];               // the map's own sky
static char s_sSkySent[64];              // the sky of ours that this map offers for download, "" for none
static int s_iSun = -1;                  // the brightness of its sun, -1 for none
static bool s_bMapNight;                 // it is night already
static int s_iLight = THEME_LIGHT_MAP;   // the light now, and where it is going
static int s_iLightGoal = THEME_LIGHT_MAP;
static Handle s_hLight;
static int s_iSuns[THEME_SUNS];          // the suns put out (refs)
static int s_iSunCount;
static int s_iSkyFogWas[MAXPLAYERS + 1][2]; // the player's own colours of the far fog
static bool s_bSkyFogSet[MAXPLAYERS + 1];

void Theme_Init()
{
	s_cvSky = FindConVar("sv_skyname");
	ThemeChoose_Init();
	ThemeMenu_Init();
}

/** After Weather_OnMapStart. The fog goes up with the weather, in OnConfigsExecuted. */
void Theme_OnMapStart()
{
	s_eTheme = Theme_None;
	s_iThemeVersion = 0;
	s_iLight = THEME_LIGHT_MAP;
	s_iLightGoal = THEME_LIGHT_MAP;
	s_hLight = null; // the map change stopped it
	s_iSunCount = 0;
	ThemeExposure_OnMapStart();
	for (int client = 0; client <= MAXPLAYERS; client++)
	{
		s_bSkyFogSet[client] = false;
	}
	Theme_ReadMap();
	char sky[64];
	s_cvSky.GetString(sky, sizeof(sky));
	ThemeMenu_OnMapStart();
	ThemeColor_OnMapStart();
	s_sSkySent[0] = '\0';
	ThemePresets_OnMapStart(); // a saved choice can be a preset
	ThemeChoose_OnMapStart(sky);
	Theme_OfferSky();
	ThemeColor_Offer(s_eTheme);
	if (s_eTheme == Theme_None && !StrEqual(sky, s_sMapSky, false) && Theme_IsOurSky(sky))
	{
		s_cvSky.SetString(s_sMapSky); // left behind by the plugin before this one, and nobody wants it now
	}
}

/** Only the sky of the theme this map starts with: every file makes a first join longer (#1690). */
static void Theme_OfferSky()
{
	if (s_eTheme == Theme_None || !Theme_SkyIsOwn(s_eTheme))
	{
		return;
	}
	ThemeLook look;
	Look_Of(s_eTheme, look);
	strcopy(s_sSkySent, sizeof(s_sSkySent), look.sky);
	char path[PLATFORM_MAX_PATH];
	for (int side = 0; side < sizeof(g_sThemeOwnSides); side++)
	{
		Format(path, sizeof(path), "materials/skybox/%s%s.vmt", look.sky, g_sThemeOwnSides[side]);
		AddFileToDownloadsTable(path);
	}
}

/** Unload: the map gets its light, its sun and its far fog back. Its sky stays, so a new version knows there was a theme. */
void Theme_OnPluginEnd()
{
	ThemeMenu_PreviewEnd();
	if (s_iLight != THEME_LIGHT_MAP)
	{
		Theme_SetLight(THEME_LIGHT_MAP);
	}
	s_eTheme = Theme_None;
	Theme_SunBack();
	ThemeColor_Set(Theme_None, true);
	Theme_SkyFogAll();
}

/** A new round has made the map's entities again: the sun is back and our colours are gone. */
void Theme_OnRoundStart()
{
	if (!Theme_SkyIsMap(s_eTheme))
	{
		int left = 0;
		for (int i = 0; i < s_iSunCount; i++)
		{
			if (EntRefToEntIndex(s_iSuns[i]) != INVALID_ENT_REFERENCE)
			{
				s_iSuns[left++] = s_iSuns[i];
			}
		}
		s_iSunCount = left;
		Theme_SunOut();
	}
	ThemeExposure_OnRoundStart();
	ThemeColor_OnRoundStart();
}

void Theme_OnClientDisconnect(int client)
{
	s_bSkyFogSet[client] = false;
	ThemeColor_OnClientDisconnect(client);
	ThemeCustom_OnClientDisconnect(client);
}

/** The theme on this map, Theme_None for the map's own look. */
ThemeId Theme_Current()
{
	return s_eTheme;
}

/** ... and its name for people. */
void Theme_CurrentTitle(char[] title, int maxlen)
{
	Theme_ChoiceTitle(view_as<int>(s_eTheme), title, maxlen);
}

/** It is night on this map already. */
bool Theme_MapIsNight()
{
	return s_bMapNight;
}

/** The map's own sky, and the brightness of its sun (-1 for none). */
int Theme_MapLook(char[] sky, int maxlen)
{
	strcopy(sky, maxlen, s_sMapSky);
	return s_iSun;
}

/** The map's own sky and sun, from the entities it was made with. */
static void Theme_ReadMap()
{
	s_sMapSky[0] = '\0';
	s_iSun = -1;
	char classname[32], light[64];
	int count = EntityLump.Length();
	for (int i = 0; i < count && (s_sMapSky[0] == '\0' || s_iSun == -1); i++)
	{
		EntityLumpEntry entry = EntityLump.Get(i);
		classname[0] = '\0';
		light[0] = '\0';
		entry.GetNextKey("classname", classname, sizeof(classname));
		if (StrEqual(classname, "worldspawn"))
		{
			entry.GetNextKey("skyname", s_sMapSky, sizeof(s_sMapSky));
		}
		else if (StrEqual(classname, "light_environment") && s_iSun == -1)
		{
			entry.GetNextKey("_light", light, sizeof(light));
			s_iSun = Theme_SunBrightness(light);
		}
		delete entry;
	}
	if (s_sMapSky[0] == '\0')
	{
		s_cvSky.GetString(s_sMapSky, sizeof(s_sMapSky));
	}
	s_bMapNight = Theme_IsNightSky(s_sMapSky);
}

/**
 * Gives the map a theme, or its own look back (Theme_None). `atOnce`: the map is
 * starting, so there is nobody to see the light change. A map that is night
 * already keeps its look when the theme is night.
 */
void Theme_Set(ThemeId theme, bool atOnce, const char[] why)
{
	if (theme == Theme_Night && s_bMapNight)
	{
		LogMessage("Theme: night wanted (%s), but this map is night already and stays as it is", why);
		theme = Theme_None;
	}
	ThemeLook look;
	Look_Of(theme, look);
	if (theme == s_eTheme && look.version == s_iThemeVersion)
	{
		return;
	}
	s_eTheme = theme;
	s_iThemeVersion = look.version;
	char sky[64];
	Theme_SkyName(theme, sky, sizeof(sky));
	s_cvSky.SetString(sky);
	for (int client = 1; client <= MaxClients; client++)
	{
		Theme_SkyOwn(client);
	}
	Theme_LightTo(theme == Theme_None ? THEME_LIGHT_MAP : Theme_LightFor(theme, s_iSun), atOnce);
	if (Theme_SkyIsMap(theme))
	{
		Theme_SunBack();
	}
	else
	{
		Theme_SunOut();
	}
	Theme_SkyFogAll();
	int colors = ThemeColor_Set(theme, atOnce);
	if (!atOnce)
	{
		Weather_Refresh(); // the fog, and what falls
	}
	float exposure = Theme_LightExposure(s_iLightGoal);
	char limit[24] = "exposure as the map";
	if (exposure > 0.0)
	{
		Format(limit, sizeof(limit), "exposure up to %.2f", exposure);
	}
	LogMessage("Theme: %s on (%s): sky %s, light %c (%s), %s, %d suns out, %d colour files", look.name, why, sky,
		Theme_LightStyle(s_iLightGoal), g_sLookLights[s_iLightGoal - THEME_LIGHT_LOW], limit, s_iSunCount, colors);
}

/** The sky picture of a theme, the map's own for Theme_None and for a mix that keeps it. */
static void Theme_SkyName(ThemeId theme, char[] sky, int maxlen)
{
	Theme_SkyForAll(theme, sky, maxlen);
	if (StrEqual(sky, THEME_SKY_MAP))
	{
		strcopy(sky, maxlen, s_sMapSky);
	}
}

/** The theme leaves the map its own sky, and with it the glow of its sun. */
static bool Theme_SkyIsMap(ThemeId theme)
{
	ThemeLook look;
	Look_Of(theme, look);
	return StrEqual(look.sky, THEME_SKY_MAP);
}

/** The sky of this map is a download of ours: this player gets it when their game has the files (asked once a map). */
void Theme_SkyOwn(int client)
{
	ThemeId theme = client == Fog_PreviewClient() ? Fog_ThemeSeen(client) : s_eTheme;
	if (theme != Theme_None && Theme_SkyIsOwn(theme) && Seasonal_IsHuman(client) && Fall_HasFiles(client))
	{
		ThemeLook look;
		Look_Of(theme, look);
		if (StrEqual(look.sky, s_sSkySent)) // else the closest one of the game stays
		{
			s_cvSky.ReplicateToClient(client, look.sky);
		}
	}
}

/** Shows one player the sky of a theme; the others keep theirs (the preview of themes_menu.sp). */
void Theme_SkyTo(int client, ThemeId theme)
{
	char sky[64];
	Theme_SkyName(theme, sky, sizeof(sky));
	s_cvSky.ReplicateToClient(client, sky);
	Theme_SkyOwn(client);
}

static void Theme_LightTo(int goal, bool atOnce)
{
	s_iLightGoal = goal;
	if (atOnce)
	{
		if (s_iLight != goal)
		{
			Theme_SetLight(goal);
		}
		return;
	}
	if (s_iLight != goal && s_hLight == null)
	{
		s_hLight = CreateTimer(THEME_STEP, Timer_ThemeLight, _, TIMER_REPEAT | TIMER_FLAG_NO_MAPCHANGE);
	}
}

public Action Timer_ThemeLight(Handle timer)
{
	if (s_iLight != s_iLightGoal)
	{
		Theme_SetLight(Theme_LightStep(s_iLight, s_iLightGoal));
	}
	if (s_iLight != s_iLightGoal)
	{
		return Plugin_Continue;
	}
	s_hLight = null;
	return Plugin_Stop;
}

static void Theme_SetLight(int light)
{
	char style[2];
	style[0] = Theme_LightStyle(light);
	SetLightStyle(0, style);
	ThemeExposure_Set(Theme_LightExposure(light));
	s_iLight = light;
}

/** Puts out the suns that shine, and remembers them. */
static void Theme_SunOut()
{
	int sun = -1;
	while (s_iSunCount < THEME_SUNS && (sun = FindEntityByClassname(sun, "env_sun")) != -1)
	{
		if (GetEntProp(sun, Prop_Data, "m_bOn"))
		{
			AcceptEntityInput(sun, "TurnOff");
			s_iSuns[s_iSunCount++] = EntIndexToEntRef(sun);
		}
	}
}

static void Theme_SunBack()
{
	for (int i = 0; i < s_iSunCount; i++)
	{
		if (EntRefToEntIndex(s_iSuns[i]) != INVALID_ENT_REFERENCE)
		{
			AcceptEntityInput(s_iSuns[i], "TurnOn");
		}
	}
	s_iSunCount = 0;
}

static void Theme_SkyFogAll()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Seasonal_IsHuman(client))
		{
			Theme_SkyFog(client);
		}
	}
}

/**
 * The colour of the fog in the far scenery (the 3D skybox) for this player: the
 * theme's with `snow` on, else the map's. Whether there is any, and how far off,
 * stays the map's; on a Slender map the colour too (Fog_MapKeeps). The game copies the map's colours
 * to a player once, when they join, so this is done again at every spawn (Fog_Apply).
 */
void Theme_SkyFog(int client)
{
	static const char props[][] = { "m_skybox3d.fog.colorPrimary", "m_skybox3d.fog.colorSecondary" };
	ThemeId theme = Fog_ThemeSeen(client);
	if (theme != Theme_None && Theme_HasFog(theme) && g_bSnowSetting[client] && !Fog_MapKeeps())
	{
		ThemeLook look;
		Look_Of(theme, look);
		int color = look.farColor[0] | (look.farColor[1] << 8) | (look.farColor[2] << 16) | (255 << 24);
		if (GetEntProp(client, Prop_Send, props[0]) == color)
		{
			return;
		}
		for (int i = 0; i < sizeof(props); i++)
		{
			if (!s_bSkyFogSet[client])
			{
				s_iSkyFogWas[client][i] = GetEntProp(client, Prop_Send, props[i]); // the map's, not the last theme's
			}
			SetEntProp(client, Prop_Send, props[i], color);
		}
		s_bSkyFogSet[client] = true;
	}
	else if (s_bSkyFogSet[client])
	{
		for (int i = 0; i < sizeof(props); i++)
		{
			SetEntProp(client, Prop_Send, props[i], s_iSkyFogWas[client][i]);
		}
		s_bSkyFogSet[client] = false;
	}
}
