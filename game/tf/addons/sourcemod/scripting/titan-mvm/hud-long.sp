// titan-mvm: on-screen texts that are too long for TF2 are shortened and shown (#3504).
//
// TF2 refuses a HUD message of more than 255 bytes, so the player sees nothing. On 27 Dec 2026 that happened 3,476
// times in 3.5 minutes to one player. The sigsegv extension lists the charge of every item that is made for another
// class, one line each, and sends the list again every 4 ticks. With many such items or long names it gets too long.
//
// Only a text that TF2 would refuse is touched: the last lines are left out. The log has the full text, at most once in
// ten minutes. SourceMod holds the message back in its own, bigger buffer, so all of it can be read here.

#define HUD_LONG_LOG 600 // seconds between two log lines

static Handle s_hHudLong;
static char s_sHudLong[MAXPLAYERS + 1][TITAN_LIMIT_HUD + 1];
static bool s_bHudLong[MAXPLAYERS + 1]; // goes out in the next frame
static float s_fHudLong[MAXPLAYERS + 1][6]; // x, y, fade in, fade out, hold, effect time
static int s_iHudLong[MAXPLAYERS + 1][4]; // the colour
static int s_iHudLongLogged;

void HudLong_Init()
{
	UserMsg id = GetUserMessageId("HudMsg");
	if (id == INVALID_MESSAGE_ID)
	{
		LogError("long HUD texts: no HudMsg message, they are not shortened");
		return;
	}
	s_hHudLong = CreateHudSynchronizer();
	HookUserMessage(id, Message_HudLong, true);
}

public Action Message_HudLong(UserMsg id, BfRead msg, const int[] players, int count, bool reliable, bool init)
{
	int bytes = msg.BytesLeft;
	if (bytes <= HUD_LONG_MESSAGE)
	{
		return Plugin_Continue;
	}
	float place[6];
	int colour[4];
	static char text[1024];
	msg.ReadByte(); // channel
	place[0] = msg.ReadFloat();
	place[1] = msg.ReadFloat();
	for (int i = 0; i < 4; i++)
	{
		colour[i] = msg.ReadByte();
	}
	for (int i = 0; i < 5; i++) // the second colour and the effect
	{
		msg.ReadByte();
	}
	for (int i = 2; i < 6; i++)
	{
		place[i] = msg.ReadFloat();
	}
	msg.ReadString(text, sizeof(text));
	int now = GetTime();
	bool log = now - s_iHudLongLogged >= HUD_LONG_LOG;
	if (log)
	{
		s_iHudLongLogged = now;
		LogMessage("long HUD text: %d bytes, TF2 takes %d (#3504). In full: %s", bytes, HUD_LONG_MESSAGE, text);
	}
	int left = HudLong_Cut(text, sizeof(text), TITAN_LIMIT_HUD);
	if (log)
	{
		LogMessage("long HUD text: shown with %d bytes, %d lines left out", strlen(text), left);
	}
	for (int i = 0; i < count; i++)
	{
		int client = players[i];
		strcopy(s_sHudLong[client], sizeof(s_sHudLong[]), text);
		s_fHudLong[client] = place;
		s_iHudLong[client] = colour;
		if (!s_bHudLong[client])
		{
			s_bHudLong[client] = true;
			RequestFrame(Frame_HudLong, client); // no message can go out from inside a message hook
		}
	}
	return Plugin_Handled;
}

public void Frame_HudLong(int client)
{
	s_bHudLong[client] = false;
	if (!IsClientInGame(client))
	{
		return;
	}
	SetHudTextParams(s_fHudLong[client][0], s_fHudLong[client][1], s_fHudLong[client][4], s_iHudLong[client][0],
		s_iHudLong[client][1], s_iHudLong[client][2], s_iHudLong[client][3], 0, s_fHudLong[client][5],
		s_fHudLong[client][2], s_fHudLong[client][3]);
	ShowSyncHudText(client, s_hHudLong, "%s", s_sHudLong[client]);
}
