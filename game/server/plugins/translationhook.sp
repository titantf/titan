// translationhook: English story subtitles for the Machine Attacks maps. A map's game_text messages are
// replaced with the lines of configs/maps_translation/<map>.cfg and repeated in chat when they show.
// The old titan Machine Attacks servers' plugin (myst), ported to SourceMod 1.12 (titantf/titan#593).
// Changed: the AcceptInput offset is SourceMod's own (the plugin's gamedata file had 37, TF2 now has 39),
// one hook per entity, no auto-updater, no files written. Built by setup.sh with TITAN_GAMEMODES=mvm.
#pragma semicolon 1
#pragma newdecls required
#include <sourcemod>
#include <titan/version>
#include <sdktools>
#include <dhooks>

#define TEXT_LENGTH 256
// Shorter messages are map counters and blanks.
#define CHAT_MIN_LENGTH 6
// A map shows a line again after 2 or 3 seconds to keep it on screen: chat prints it once (titantf/titan#1453).
#define CHAT_REPEAT 5.0
// hudtextparms_t: x, y (float), effect (int), then r1 g1 b1 (bytes).
#define PARMS_COLOR 12

DynamicHook g_hAcceptInput;
KeyValues g_hLines;
// Line -> game time the map last showed it.
StringMap g_hShown;

public Plugin myinfo =
{
	name        = "Titan.TF - Machine Attacks Subtitles",
	author      = "myst",
	description = "Translated map messages, also in chat",
	version     = TITAN_VERSION,
	url         = "https://titan.tf"
};

public void OnPluginStart()
{
	g_hShown = new StringMap();
	GameData gamedata = new GameData("sdktools.games");
	int offset = gamedata == null ? -1 : gamedata.GetOffset("AcceptInput");
	delete gamedata;
	if (offset == -1)
	{
		SetFailState("SourceMod's sdktools.games has no AcceptInput offset");
	}

	// bool CBaseEntity::AcceptInput(const char *input, CBaseEntity *activator, CBaseEntity *caller, variant_t value, int output)
	g_hAcceptInput = new DynamicHook(offset, HookType_Entity, ReturnType_Bool, ThisPointer_CBaseEntity);
	g_hAcceptInput.AddParam(HookParamType_CharPtr);
	g_hAcceptInput.AddParam(HookParamType_CBaseEntity);
	g_hAcceptInput.AddParam(HookParamType_CBaseEntity);
	g_hAcceptInput.AddParam(HookParamType_Object, 20, DHookPass_ByVal | DHookPass_ODTOR | DHookPass_OCTOR | DHookPass_OASSIGNOP);
	g_hAcceptInput.AddParam(HookParamType_Int);

	char map[PLATFORM_MAX_PATH];
	GetCurrentMap(map, sizeof(map));
	LoadLines(map);
	int entity = -1;
	while ((entity = FindEntityByClassname(entity, "game_text*")) != -1)
	{
		Translate(Reference(entity));
	}
}

// Before the map's entities exist, so each one finds its line when it is created.
public void OnMapInit(const char[] mapName)
{
	LoadLines(mapName);
}

public void OnMapEnd()
{
	g_hShown.Clear();
	delete g_hLines;
}

void LoadLines(const char[] map)
{
	delete g_hLines;
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "configs/maps_translation/%s.cfg", map);
	if (!FileExists(path))
	{
		return;
	}
	g_hLines = new KeyValues("translation");
	if (!g_hLines.ImportFromFile(path))
	{
		LogError("Cannot read %s", path);
		delete g_hLines;
	}
}

// game_text is not sent to players, so SourceMod hands it over as a reference (negative) already.
int Reference(int entity)
{
	return entity < 0 ? entity : EntIndexToEntRef(entity);
}

// game_text and game_text_tf. Their keyvalues are set only after this forward: wait a frame.
public void OnEntityCreated(int entity, const char[] classname)
{
	if (g_hLines != null && strncmp(classname, "game_text", 9) == 0)
	{
		RequestFrame(Translate, Reference(entity));
	}
}

// A line's key is the entity's targetname and its id in the map file: "t_1_1_97941".
void Translate(int ref)
{
	int entity = EntRefToEntIndex(ref);
	if (g_hLines == null || entity == INVALID_ENT_REFERENCE)
	{
		return;
	}
	char name[128], key[160], text[TEXT_LENGTH];
	GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
	FormatEx(key, sizeof(key), "%s_%d", name, GetEntProp(entity, Prop_Data, "m_iHammerID"));
	g_hLines.GetString(key, text, sizeof(text));
	if (text[0] != '\0')
	{
		// KeyValues hands over a \n of the file as two characters; the HUD only breaks at a real one.
		ReplaceString(text, sizeof(text), "\\n", "\n");
		SetEntPropString(entity, Prop_Data, "m_iszMessage", text);
		g_hAcceptInput.HookEntity(Hook_Pre, entity, OnAcceptInput);
	}
}

public MRESReturn OnAcceptInput(int entity, DHookReturn hReturn, DHookParam hParams)
{
	char text[TEXT_LENGTH];
	if (hParams.IsNull(1))
	{
		return MRES_Ignored;
	}
	hParams.GetString(1, text, sizeof(text));
	if (!StrEqual(text, "Display", false))
	{
		return MRES_Ignored;
	}

	GetEntPropString(entity, Prop_Data, "m_iszMessage", text, sizeof(text));
	ReplaceString(text, sizeof(text), "\n", " ");
	if (strlen(text) >= CHAT_MIN_LENGTH && !ShownJustNow(text))
	{
		PrintToChatAll("\x01\x07%06X%s", TextColor(entity), text);
	}
	return MRES_Ignored;
}

bool ShownJustNow(const char[] text)
{
	float now = GetGameTime();
	float last;
	bool shown = g_hShown.GetValue(text, last) && now - last < CHAT_REPEAT;
	g_hShown.SetValue(text, now);
	return shown;
}

// game_text has its own colour, game_text_tf has none: white.
int TextColor(int entity)
{
	int offset = FindDataMapInfo(entity, "m_textParms");
	if (offset == -1)
	{
		return 0xFFFFFF;
	}
	offset += PARMS_COLOR;
	return GetEntData(entity, offset, 1) << 16 | GetEntData(entity, offset + 1, 1) << 8 | GetEntData(entity, offset + 2, 1);
}
