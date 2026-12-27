// titan-seasonal: the colours of a theme (titantf/titan#1857), included before
// themes.sp. A color_correction entity over the whole map with one of six colour
// files, two at once for some themes: those of "[TF2] Themes" by J-Factor (GPL v3),
// where dusk is a darker one of ours and night is our own. Players fetch the files
// of the theme a map starts with from our download server (#1690); the server itself
// does not need them. A game without a file keeps its colours, as when a theme is
// put on later.
//
// Black stays black. Night and dusk pull down the bright parts most: white is a dim
// blue or red there, so no wall in the sun is left, and what was dark already (players,
// robots) keeps nearly all it had. The colours come and go over a few seconds.
// The map's own colour files wait while a theme has some, and come back after it.
//
// The game reads a file when the entity is new and forgets it when the entity is
// gone, so other colours are other entities. The preview for one admin
// (themes_menu.sp) uses that: for those seconds the map's entities are made again
// with a hook that keeps them from that admin, who gets some of their own.

#define THEME_COLOR_NAME   "titan_theme_color"
#define THEME_COLOR_FADE   3.0
#define THEME_COLOR_MAPS   8     // colour files of a map we can put on hold

static ThemeId s_eColorTheme = Theme_None;       // whose colours are up
static int s_iColorRef[THEME_COLOR_MOST] = { INVALID_ENT_REFERENCE, ... };
static int s_iColorSelf[THEME_COLOR_MOST] = { INVALID_ENT_REFERENCE, ... }; // the preview's
static int s_iColorGuest;                        // the admin who looks at a theme alone, 0 = nobody
static ThemeId s_eColorGuest = Theme_None;
static int s_iColorMap[THEME_COLOR_MAPS];        // the map's own, on hold (refs)
static int s_iColorMapCount;

/** Before the theme of the map is set. */
void ThemeColor_OnMapStart()
{
	s_eColorTheme = Theme_None;
	s_iColorGuest = 0;
	s_iColorMapCount = 0;
	for (int i = 0; i < THEME_COLOR_MOST; i++)
	{
		s_iColorRef[i] = INVALID_ENT_REFERENCE;
		s_iColorSelf[i] = INVALID_ENT_REFERENCE;
	}
}

/** Map start: only the files of the theme this map starts with, every file makes a first join longer (#1690). */
void ThemeColor_Offer(ThemeId theme)
{
	char files[THEME_COLOR_MOST][16], path[PLATFORM_MAX_PATH];
	int count = Theme_ColorFiles(theme, files);
	for (int i = 0; i < count; i++)
	{
		ThemeColor_Path(files[i], path, sizeof(path));
		AddFileToDownloadsTable(path);
	}
}

/** Gives the map the colours of a theme (Theme_None: its own); `atOnce` without the slow change. Returns how many files are up. */
int ThemeColor_Set(ThemeId theme, bool atOnce)
{
	ThemeColor_Drop(s_iColorRef, atOnce);
	s_eColorTheme = theme;
	int up = ThemeColor_Make(theme, s_iColorRef, atOnce);
	if (up > 0)
	{
		ThemeColor_MapHold();
	}
	else
	{
		ThemeColor_MapBack();
	}
	return up;
}

/** A new round takes away what plugins made and starts the map's own again. */
void ThemeColor_OnRoundStart()
{
	ThemeLook look;
	Look_Of(s_eColorTheme, look);
	if (look.colors[0] != '\0')
	{
		ThemeColor_Drop(s_iColorRef, true);
		ThemeColor_Make(s_eColorTheme, s_iColorRef, true);
		s_iColorMapCount = 0;
		ThemeColor_MapHold();
	}
	if (s_iColorGuest != 0)
	{
		ThemeColor_Drop(s_iColorSelf, true);
		ThemeColor_Make(s_eColorGuest, s_iColorSelf, true);
	}
}

/** Shows one player the colours of a theme; the others keep those of the map. */
void ThemeColor_Preview(int client, ThemeId theme)
{
	s_iColorGuest = client;
	s_eColorGuest = theme;
	ThemeColor_Drop(s_iColorRef, true);
	ThemeColor_Make(s_eColorTheme, s_iColorRef, true); // new ones, that this player never gets
	ThemeColor_Make(theme, s_iColorSelf, true);
}

/** They have the colours of everyone else again. */
void ThemeColor_PreviewEnd()
{
	if (s_iColorGuest == 0)
	{
		return;
	}
	s_iColorGuest = 0;
	ThemeColor_Drop(s_iColorSelf, true);
	ThemeColor_Drop(s_iColorRef, true);
	ThemeColor_Make(s_eColorTheme, s_iColorRef, true);
}

void ThemeColor_OnClientDisconnect(int client)
{
	if (client == s_iColorGuest)
	{
		ThemeColor_PreviewEnd();
	}
}

static void ThemeColor_Path(const char[] file, char[] path, int maxlen)
{
	char name[16];
	Theme_ColorFile(file, name, sizeof(name));
	Format(path, maxlen, "materials/titan/themes/%s.raw", name);
}

/** Makes the entities of a theme's colour files, full at once or coming up slowly. Returns how many. */
static int ThemeColor_Make(ThemeId theme, int refs[THEME_COLOR_MOST], bool atOnce)
{
	char files[THEME_COLOR_MOST][16], path[PLATFORM_MAX_PATH];
	int count = Theme_ColorFiles(theme, files);
	int up = 0;
	ThemeLook look;
	Look_Of(theme, look);
	for (int i = 0; i < count; i++)
	{
		int entity = Titan_CanSpawnEntity() ? CreateEntityByName("color_correction") : -1;
		if (entity <= MaxClients)
		{
			LogMessage("Theme: no room for entities, not all colours of %s", look.name);
			break;
		}
		ThemeColor_Path(files[i], path, sizeof(path));
		DispatchKeyValue(entity, "targetname", THEME_COLOR_NAME);
		DispatchKeyValue(entity, "filename", path);
		DispatchKeyValueFloat(entity, "minfalloff", -1.0); // both -1: the whole map
		DispatchKeyValueFloat(entity, "maxfalloff", -1.0);
		DispatchKeyValueFloat(entity, "maxweight", float(look.strength) / 100.0);
		DispatchKeyValueFloat(entity, "fadeInDuration", THEME_COLOR_FADE);
		DispatchKeyValueFloat(entity, "fadeOutDuration", THEME_COLOR_FADE);
		DispatchKeyValue(entity, "StartDisabled", atOnce ? "0" : "1");
		if (!DispatchSpawn(entity))
		{
			RemoveEntity(entity);
			continue;
		}
		ActivateEntity(entity);
		refs[i] = EntIndexToEntRef(entity);
		up++;
		if (s_iColorGuest != 0)
		{
			Snowfall_Send(entity, 0); // "always" skips the hook
			SDKHook(entity, SDKHook_SetTransmit, Hook_ThemeColorTransmit);
		}
		if (!atOnce)
		{
			AcceptEntityInput(entity, "Enable");
		}
	}
	return up;
}

/** Takes entities away, now or after their colours have faded. */
static void ThemeColor_Drop(int refs[THEME_COLOR_MOST], bool atOnce)
{
	for (int i = 0; i < THEME_COLOR_MOST; i++)
	{
		int entity = EntRefToEntIndex(refs[i]);
		refs[i] = INVALID_ENT_REFERENCE;
		if (entity <= MaxClients || !IsValidEntity(entity))
		{
			continue;
		}
		if (atOnce)
		{
			RemoveEntity(entity);
			continue;
		}
		AcceptEntityInput(entity, "Disable");
		Titan_KillEntityIn(entity, THEME_COLOR_FADE + 0.5);
	}
}

/** During a preview: its colours only for that admin, the map's for all the others. */
public Action Hook_ThemeColorTransmit(int entity, int viewer)
{
	Snowfall_Send(entity, 0); // the engine has just set it to "always" again
	bool own = false;
	for (int i = 0; i < THEME_COLOR_MOST; i++)
	{
		own = own || EntRefToEntIndex(s_iColorSelf[i]) == entity;
	}
	return own == (viewer == s_iColorGuest) ? Plugin_Continue : Plugin_Handled;
}

/** Puts the map's own colour files on hold, those that are on. */
static void ThemeColor_MapHold()
{
	int entity = -1;
	char name[32];
	while (s_iColorMapCount < THEME_COLOR_MAPS && (entity = FindEntityByClassname(entity, "color_correction")) != -1)
	{
		GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
		if (!StrEqual(name, THEME_COLOR_NAME) && HasEntProp(entity, Prop_Data, "m_bEnabled") && GetEntProp(entity, Prop_Data, "m_bEnabled"))
		{
			AcceptEntityInput(entity, "Disable");
			s_iColorMap[s_iColorMapCount++] = EntIndexToEntRef(entity);
		}
	}
}

static void ThemeColor_MapBack()
{
	for (int i = 0; i < s_iColorMapCount; i++)
	{
		if (EntRefToEntIndex(s_iColorMap[i]) != INVALID_ENT_REFERENCE)
		{
			AcceptEntityInput(s_iColorMap[i], "Enable");
		}
	}
	s_iColorMapCount = 0;
}
