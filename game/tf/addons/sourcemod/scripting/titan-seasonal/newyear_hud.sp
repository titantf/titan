// titan-seasonal: the New Year's line on every HUD (newyear.sp, titantf/titan#1243),
// at the height of the news (titan/common/hudplace.inc). It is there for a minute and
// a half around a midnight, and a new wave, a level-up or a breakthrough, each of
// another plugin, may come in that time. Two texts at one place cannot be read
// (titantf/titan#3254), so the line makes way: who gets another text there is without
// it for as long as that one shows. The clock over the map and the voice go on.
//
// Every centred text of any plugin or map is a "HudMsg", which is looked at only
// while the line is up.

static Handle s_hNYHud;
static UserMsg s_iNYHudMsg;
static bool s_bNYHudUp;                    // the line is up: "HudMsg" is looked at
static bool s_bNYHudOurs;                  // the text that goes out now is the line itself
static bool s_bNYHudClear;                 // the next frame takes the line from who got news
static bool s_bNYHudNews[MAXPLAYERS + 1];  // ... these
static int s_iNYHudFree[MAXPLAYERS + 1];   // unix time the place is free again for a player
static char s_sNYHudText[64];
static int s_iNYHudSent;

void NYHud_Init()
{
	s_hNYHud = CreateHudSynchronizer();
	s_iNYHudMsg = GetUserMessageId("HudMsg");
}

/** The line on every human's HUD, near the top (sent again only when it changes, or to refresh it). */
void NYHud_Show(const char[] text, int r, int g, int b)
{
	int now = GetTime();
	if (StrEqual(text, s_sNYHudText) && now - s_iNYHudSent < 1)
	{
		return;
	}
	strcopy(s_sNYHudText, sizeof(s_sNYHudText), text);
	s_iNYHudSent = now;
	if (!s_bNYHudUp && s_iNYHudMsg != INVALID_MESSAGE_ID)
	{
		s_bNYHudUp = true;
		HookUserMessage(s_iNYHudMsg, Message_NYHud);
	}
	SetHudTextParams(-1.0, TITAN_HUD_NEWS_Y, 1.2, r, g, b, 255, 0, 0.0, 0.0, 0.2);
	s_bNYHudOurs = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Seasonal_IsHuman(client) && now >= s_iNYHudFree[client])
		{
			ShowSyncHudText(client, s_hNYHud, "%s", text);
		}
	}
	s_bNYHudOurs = false;
}

/** The line is over: other texts are no longer looked at. */
void NYHud_Off()
{
	if (s_bNYHudUp)
	{
		s_bNYHudUp = false;
		UnhookUserMessage(s_iNYHudMsg, Message_NYHud);
	}
}

/** Any text on a HUD: one at the line's place has it to itself. */
public Action Message_NYHud(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	if (s_bNYHudOurs)
	{
		return Plugin_Continue;
	}
	msg.ReadByte(); // channel
	float x = msg.ReadFloat();
	float y = msg.ReadFloat();
	if (!NY_HudCovers(x, y))
	{
		return Plugin_Continue;
	}
	for (int i = 0; i < 9; i++) // two colours and the effect
	{
		msg.ReadByte();
	}
	float shows = msg.ReadFloat(); // fades in
	shows += msg.ReadFloat();      // and out
	shows += msg.ReadFloat();      // and stays
	msg.ReadFloat();
	char text[256];
	msg.ReadString(text, sizeof(text));
	if (text[0] == '\0')
	{
		return Plugin_Continue; // takes a text away
	}
	int free = GetTime() + NY_HudWait(shows);
	for (int i = 0; i < count; i++)
	{
		s_iNYHudFree[players[i]] = free;
		s_bNYHudNews[players[i]] = true;
	}
	if (!s_bNYHudClear)
	{
		s_bNYHudClear = true;
		RequestFrame(Frame_NYHudClear); // no message can go out while another one does
	}
	return Plugin_Continue;
}

void Frame_NYHudClear()
{
	s_bNYHudClear = false;
	for (int client = 1; client <= MaxClients; client++)
	{
		if (s_bNYHudNews[client] && Seasonal_IsHuman(client))
		{
			ClearSyncHud(client, s_hNYHud);
		}
		s_bNYHudNews[client] = false;
	}
}
