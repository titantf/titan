// titan-players: the word "New" in the settings menu (#3001): at a setting, at its
// section, at a hit of `!settings <text>` and at Settings in `!today`. Which settings
// are new to a player is the server's rule, the one of the website: this file only
// gets their keys, with one read when a menu opens (GET /players/:id/new-settings).
// The menu never waits for it: it opens without marks, and is drawn again with them
// if it is still on screen. Without an answer there are no marks, and that is all.
// Opening a section sends its new settings once (`player.settings.seen`). Their marks
// stay while the player is in that section, then they are gone here and on the site.

#define SETTINGS_NEW_MARK " (New)"
/** Seconds an answer is good for. A read that did not come back is tried again after it. */
#define SETTINGS_NEW_FRESH 30.0

/** Our own menu on the player's screen. */
enum SettingsView
{
	SettingsView_None,
	SettingsView_Today,
	SettingsView_Pages,
	SettingsView_Found,
	SettingsView_Page
}

static bool s_New[MAXPLAYERS + 1][sizeof(g_TitanSettings)];  // has its mark
static bool s_Sent[MAXPLAYERS + 1][sizeof(g_TitanSettings)]; // its section was opened, and the server told
static float s_AskedAt[MAXPLAYERS + 1];
static int s_Request[MAXPLAYERS + 1];                        // tells the last read's answer from an older one
static SettingsView s_View[MAXPLAYERS + 1];
static int s_ViewPage[MAXPLAYERS + 1];                       // the section, for SettingsView_Page
static int s_ViewFirst[MAXPLAYERS + 1];                      // first row on screen

void SettingsNew_OnDisconnect(int client)
{
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		s_New[client][def] = false;
		s_Sent[client][def] = false;
	}
	s_AskedAt[client] = 0.0;
	s_Request[client] = (s_Request[client] + 1) & 0x7FFF;
	s_View[client] = SettingsView_None;
}

/* ---------------------------------- read ----------------------------------- */

/** One read for all the marks. Called when a menu opens, which does not wait for it. */
void SettingsNew_Ask(int client)
{
	char steamId[24], path[64];
	float now = GetEngineTime();
	if (s_AskedAt[client] > 0.0 && now - s_AskedAt[client] < SETTINGS_NEW_FRESH)
	{
		return;
	}
	if (!g_bApi || !TitanAPI_GetSteamId64(client, steamId, sizeof(steamId)))
	{
		return;
	}
	s_AskedAt[client] = now;
	s_Request[client] = (s_Request[client] + 1) & 0x7FFF;
	Format(path, sizeof(path), "/players/%s/new-settings", steamId);
	TitanAPI_Get(path, null, SettingsNew_OnAnswer, GetClientUserId(client) | (s_Request[client] << 16));
}

public void SettingsNew_OnAnswer(int status, JSON body, const char[] error, any data)
{
	int asked = data;
	int client = GetClientOfUserId(asked & 0xFFFF);
	if (client == 0 || (asked >>> 16) != s_Request[client] || status != 200 || body == null)
	{
		return; // gone, an older read, or no answer: the menu stays as it is
	}
	JSONArray keys = view_as<JSONArray>(view_as<JSONObject>(body).Get("keys"));
	if (keys == null)
	{
		return;
	}
	bool isNew[sizeof(g_TitanSettings)];
	char key[32];
	for (int i = 0; i < keys.Length; i++)
	{
		int def = keys.GetString(i, key, sizeof(key)) ? TitanSettings_Find(key) : -1;
		if (def != -1)
		{
			isNew[def] = true;
		}
	}
	delete keys;
	bool changed = false;
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		// One that was opened is not new again, also when the server has not saved it yet.
		if (!s_Sent[client][def] && s_New[client][def] != isNew[def])
		{
			s_New[client][def] = isNew[def];
			changed = true;
		}
	}
	if (changed)
	{
		SettingsNew_Redraw(client);
	}
}

/* ---------------------------------- marks ---------------------------------- */

/** The setting is new, and it has a row for this player. */
bool SettingsNew_Has(int client, int def)
{
	return s_New[client][def] && Settings_IsRow(client, def)
		&& (g_Player[client].plus || !Settings_IsPlusPage(g_TitanSettings[def].section));
}

bool SettingsNew_HasSection(int client, int page)
{
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		if (g_TitanSettings[def].section == page && SettingsNew_Has(client, def))
		{
			return true;
		}
	}
	return false;
}

bool SettingsNew_HasAny(int client)
{
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		if (SettingsNew_Has(client, def))
		{
			return true;
		}
	}
	return false;
}

/** `text` as a row of a menu, with the mark when `isNew`. A long one is cut before the mark. */
void SettingsNew_Text(char[] out, int maxlen, const char[] text, bool isNew)
{
	TitanMenu_Fit(out, maxlen, text, isNew ? TITAN_MENU_WIDTH - strlen(SETTINGS_NEW_MARK) : TITAN_MENU_WIDTH);
	if (isNew)
	{
		StrCat(out, maxlen, SETTINGS_NEW_MARK);
	}
}

/** The same for a row that already ends with the mark: too long, it is cut before it. */
void SettingsNew_Keep(char[] row, int maxlen)
{
	char text[112];
	strcopy(text, sizeof(text), row);
	int end = strlen(text) - strlen(SETTINGS_NEW_MARK);
	text[end < 0 ? 0 : end] = '\0';
	SettingsNew_Text(row, maxlen, text, true);
}

/* ---------------------------------- seen ----------------------------------- */

/** The player opened this section: its marks go. One event, and none when nothing in it is new. */
void SettingsNew_Open(int client, int page)
{
	JSONArray keys = new JSONArray();
	bool sending[sizeof(g_TitanSettings)];
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		if (g_TitanSettings[def].section == page && !s_Sent[client][def] && SettingsNew_Has(client, def))
		{
			sending[def] = true;
			keys.PushString(g_TitanSettings[def].key);
		}
	}
	if (g_bApi && keys.Length > 0)
	{
		JSONObject payload = new JSONObject();
		payload.Set("keys", keys);
		if (TitanAPI_Emit(client, TITAN_EV_PLAYER_SETTINGS_SEEN, payload, TITAN_EV_PLAYER_SETTINGS_SEEN_FLAGS))
		{
			for (int def = 0; def < sizeof(g_TitanSettings); def++)
			{
				s_Sent[client][def] = s_Sent[client][def] || sending[def];
			}
		}
		delete payload;
	}
	delete keys;
}

/** The player left the section: what they saw there has no mark any more. */
void SettingsNew_Leave(int client)
{
	for (int def = 0; def < sizeof(g_TitanSettings); def++)
	{
		if (s_Sent[client][def])
		{
			s_New[client][def] = false;
		}
	}
}

/* --------------------------------- on screen -------------------------------- */

/** After DisplayAt, which closes the menu before it: this menu is on screen now, from row `first`. */
void SettingsNew_Shown(int client, SettingsView view, int first, int page = 0)
{
	s_View[client] = view;
	s_ViewFirst[client] = first;
	s_ViewPage[client] = page;
}

/** A menu of ours was picked from or closed. */
void SettingsNew_Closed(int client)
{
	s_View[client] = SettingsView_None;
}

/** Row `item` is drawn (MenuAction_DisplayItem): keeps the first row of the page on screen. */
void SettingsNew_Drawn(int client, int item)
{
	if (item < s_ViewFirst[client] || item >= s_ViewFirst[client] + TITAN_MENU_PAGE_ITEMS)
	{
		s_ViewFirst[client] = item;
	}
}

/** Draws our own menu again at the same rows. Never over another menu. */
static void SettingsNew_Redraw(int client)
{
	int first = s_ViewFirst[client];
	switch (s_View[client])
	{
		case SettingsView_Today:
		{
			Today_Redraw(client, first);
		}
		case SettingsView_Pages:
		{
			Settings_RedrawPages(client, first);
		}
		case SettingsView_Found:
		{
			SettingsSearch_Redraw(client, first);
		}
		case SettingsView_Page:
		{
			Settings_ShowPage(client, s_ViewPage[client], first);
		}
	}
}
