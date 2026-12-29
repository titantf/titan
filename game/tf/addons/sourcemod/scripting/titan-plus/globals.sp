// titan-plus: shared state (cached `plus` section), Titan+ status and the
// `plus.set` emitter with its optimistic local patch.

#define PLUS_TAG_MAX   64
#define PLUS_HEX_MAX   8
#define PLUS_HUD_MAX   12 // target HUD colour: RRGGBB or RRGGBBAA
#define LOST_POINTS    7
#define LOST_VALUE_MAX 64
#define RAINBOW_PARTS  3

#define PLUS_COLOR "\x0799CCFF"
#define PLUS_TAG   TITAN_TAG

bool g_bApi;
bool g_bChat;

/** Cached values of the snapshot (profile.plus.active + section `plus`). */
enum struct PlusState
{
	bool loaded;
	bool plus;
	char tag[PLUS_TAG_MAX];
	char tagColor[PLUS_HEX_MAX];
	char prefixColor[PLUS_HEX_MAX];
	bool rainbow[RAINBOW_PARTS]; // rainbow.sp: tag, name, message
	int trailType;
	char trailColor[PLUS_HEX_MAX];
	char hudColor[PLUS_HUD_MAX];
}

PlusState g_Plus[MAXPLAYERS + 1];

/** Lost trails by point (0 lFoot, 1 rFoot, 2 lHand, 3 rHand, 4 back, 5 head, 6 special). */
char g_sLost[MAXPLAYERS + 1][LOST_POINTS][LOST_VALUE_MAX];
/** The last pick of a "Random" point (lost.sp), for a Spy who copies this player (disguise.sp). */
char g_sLostPicked[MAXPLAYERS + 1][LOST_POINTS][LOST_VALUE_MAX];
/** Lost trail points that a limit left out since the last spawn (lost.sp): a disguise does not copy them. */
bool g_bLostOver[MAXPLAYERS + 1][LOST_POINTS];

/** Contract keys of the points (`plus.lostTrails.<key>`, `plus.set {point}`). */
char g_sLostKeys[LOST_POINTS][] = { "lFoot", "rFoot", "lHand", "rHand", "back", "head", "special" };
/** Legacy menu labels of the points. */
char g_sLostLabels[LOST_POINTS][] = { "Left Foot", "Right Foot", "Left Hand", "Right Hand", "Back", "Head", "Special" };

void Plus_ResetClient(int client)
{
	PlusState empty;
	g_Plus[client] = empty;
	for (int i = 0; i < LOST_POINTS; i++)
	{
		g_sLost[client][i][0] = '\0';
		g_sLostPicked[client][i][0] = '\0';
		g_bLostOver[client][i] = false;
	}
}

bool Plus_IsHuman(int client)
{
	return client > 0 && client <= MaxClients && IsClientInGame(client) && !IsFakeClient(client);
}

void Plus_Reply(int client, const char[] format, any ...)
{
	char buffer[254];
	SetGlobalTransTarget(client);
	VFormat(buffer, sizeof(buffer), format, 3);
	if (client == 0)
	{
		PrintToServer("titan.tf | %s", buffer);
		return;
	}
	PrintToChat(client, "%s%s", PLUS_TAG, buffer);
}

/** Read the cached `plus` section and Titan+ status (never on hot paths). */
void Plus_Load(int client)
{
	if (!g_bApi || !Plus_IsHuman(client))
	{
		return;
	}
	bool active = false;
	TitanAPI_GetBool(client, "profile.plus.active", active);
	g_Plus[client].plus = active;
	TitanAPI_GetString(client, "plus.customTitle", g_Plus[client].tag, sizeof(PlusState::tag));
	TitanAPI_GetString(client, "plus.customTitleColor", g_Plus[client].tagColor, sizeof(PlusState::tagColor));
	TitanAPI_GetString(client, "plus.chatPrefixColor", g_Plus[client].prefixColor, sizeof(PlusState::prefixColor));
	Rainbow_Load(client);
	TitanAPI_GetString(client, "plus.trailColor", g_Plus[client].trailColor, sizeof(PlusState::trailColor));
	TitanAPI_GetString(client, "plus.targetHudColor", g_Plus[client].hudColor, sizeof(PlusState::hudColor));
	int trailType = 0;
	TitanAPI_GetInt(client, "plus.trailType", trailType);
	g_Plus[client].trailType = (trailType >= 0 && trailType <= 3) ? trailType : 0;
	char path[48];
	for (int i = 0; i < LOST_POINTS; i++)
	{
		Format(path, sizeof(path), "plus.lostTrails.%s", g_sLostKeys[i]);
		if (!TitanAPI_GetString(client, path, g_sLost[client][i], LOST_VALUE_MAX))
		{
			g_sLost[client][i][0] = '\0';
		}
	}
	bool first = !g_Plus[client].loaded;
	if (first)
	{
		Effects_LoadSettings(client);
	}
	g_Plus[client].loaded = true;
	Trail_CheckStatus(client);
	Lost_CheckStatus(client, first);
}

/** Titan+ gate of every command but !lt, which is free in part (lost_menu.sp) (the server checks again: PLUS_REQUIRED). */
bool Plus_Require(int client)
{
	if (!Lost_Ready(client))
	{
		return false;
	}
	if (!g_Plus[client].plus)
	{
		Plus_Reply(client, "You must be a Titan Plus subscriber to access this command.");
		return false;
	}
	return true;
}

/** Legacy IsValidHexadecimal (an empty string is valid: it resets the colour). */
bool Plus_IsHex(const char[] text)
{
	int len = strlen(text);
	if (len > 6)
	{
		return false;
	}
	for (int i = 0; i < len; i++)
	{
		int c = CharToLower(text[i]);
		if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')))
		{
			return false;
		}
	}
	return true;
}

/** "FF8800" → r, g, b (white when empty or invalid). */
void Plus_HexToRgb(const char[] hex, int &r, int &g, int &b)
{
	int color = 0xFFFFFF;
	if (hex[0] != '\0' && Plus_IsHex(hex))
	{
		StringToIntEx(hex, color, 16);
	}
	r = (color >> 16) & 0xFF;
	g = (color >> 8) & 0xFF;
	b = color & 0xFF;
}

/** Emit `plus.set {field, value}` (string value) and patch the local snapshot. */
bool Plus_SetString(int client, const char[] field, const char[] value, const char[] snapshotKey)
{
	JSONObject payload = new JSONObject();
	payload.SetString("field", field);
	payload.SetString("value", value);
	bool ok = TitanAPI_Emit(client, TITAN_EV_PLUS_SET, payload, TITAN_EV_PLUS_SET_FLAGS);
	delete payload;
	if (ok)
	{
		JSONObject patch = new JSONObject();
		patch.SetString(snapshotKey, value);
		TitanAPI_PatchLocal(client, "plus", patch);
		delete patch;
	}
	return ok;
}

/** True when a `plus.set` result names keys the server kept (a newer website write). */
bool Plus_HasIgnored(JSONObject result)
{
	if (result == null || !result.HasKey("ignored"))
	{
		return false;
	}
	JSONArray ignored = view_as<JSONArray>(result.Get("ignored"));
	if (ignored == null)
	{
		return false;
	}
	bool any = ignored.Length > 0;
	delete ignored;
	return any;
}

bool Plus_SetInt(int client, const char[] field, int value, const char[] snapshotKey)
{
	JSONObject payload = new JSONObject();
	payload.SetString("field", field);
	payload.SetInt("value", value);
	bool ok = TitanAPI_Emit(client, TITAN_EV_PLUS_SET, payload, TITAN_EV_PLUS_SET_FLAGS);
	delete payload;
	if (ok)
	{
		JSONObject patch = new JSONObject();
		patch.SetInt(snapshotKey, value);
		TitanAPI_PatchLocal(client, "plus", patch);
		delete patch;
	}
	return ok;
}

/** Emit `plus.set {field:"lostTrail", point, value}`; point "all" = the six particle points. */
bool Plus_SetLostTrail(int client, const char[] point, const char[] value)
{
	JSONObject payload = new JSONObject();
	payload.SetString("field", "lostTrail");
	payload.SetString("point", point);
	payload.SetString("value", value);
	bool ok = TitanAPI_Emit(client, TITAN_EV_PLUS_SET, payload, TITAN_EV_PLUS_SET_FLAGS);
	delete payload;
	if (ok)
	{
		JSONObject patch = new JSONObject();
		for (int i = 0; i < LOST_POINTS; i++)
		{
			if (StrEqual(point, g_sLostKeys[i]) || (StrEqual(point, "all") && i < LOST_POINTS - 1))
			{
				patch.SetString(g_sLostKeys[i], value);
			}
		}
		TitanAPI_PatchLocal(client, "plus.lostTrails", patch);
		delete patch;
	}
	return ok;
}
