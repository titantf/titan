// titan-consumables: The Designer (legacy consumable/designer.sp). The next chat line of
// its user (titan-chat's TitanChat_CaptureInput) is shown on everyone's HUD.
// Refunded when no line comes within DESIGNER_WAIT seconds, when the user is gagged by
// then, leaves, or the map ends. Refused (not spent) while gagged and while another line
// of the user is awaited (Player_CheckUsable).

#define DESIGNER_WAIT 60.0

bool g_bDesignerWaiting[MAXPLAYERS + 1];
static float s_flDesignerUntil[MAXPLAYERS + 1]; // GetEngineTime() the wait ends
static char s_sDesignerEvent[MAXPLAYERS + 1][80]; // the consume to refund
static Handle s_hDesignerHud;

void Designer_Init()
{
	s_hDesignerHud = CreateHudSynchronizer();
}

/** Applied consume `eventId`: the user's next chat line is captured. False = refund. */
bool Designer_Apply(int client, const char[] eventId)
{
	if (!g_bChat || g_bDesignerWaiting[client] || Megaphone_Gagged(client)
		|| !TitanChat_CaptureInput(client, Designer_OnInput, GetClientUserId(client), DESIGNER_WAIT))
	{
		return false;
	}
	g_bDesignerWaiting[client] = true;
	s_flDesignerUntil[client] = GetEngineTime() + DESIGNER_WAIT;
	strcopy(s_sDesignerEvent[client], sizeof(s_sDesignerEvent[]), eventId);
	Results_Keep(client, eventId, "Item_TheDesigner");
	Panel panel = new Panel();
	panel.DrawItem("The next message you send to the server\nwill be printed on everyone's hud.", ITEMDRAW_RAWLINE);
	panel.Send(client, Titan_MenuHandler_Close, 5);
	delete panel;
	Titan_PrintPlain(client, "The next message you send within 60 seconds will be printed on everyone's hud.");
	return true;
}

public void Designer_OnInput(int client, const char[] text, any userid)
{
	if (client == 0 || GetClientUserId(client) != userid || !g_bDesignerWaiting[client])
	{
		return;
	}
	if (text[0] == '\0')
	{
		if (s_flDesignerUntil[client] - GetEngineTime() > 1.0)
		{
			RequestFrame(Frame_DesignerEmpty, userid); // leaving, or a line of colour codes only
		}
		else
		{
			Designer_GiveBack(client, "You did not send a message in time.");
		}
		return;
	}
	if (Megaphone_Gagged(client))
	{
		Designer_GiveBack(client, "You are gagged, so nobody sees your message.");
		return;
	}
	g_bDesignerWaiting[client] = false;
	Keep_Drop(s_sDesignerEvent[client]);
	char line[192];
	strcopy(line, sizeof(line), text);
	TitanAPI_SanitizeRemoteText(line, sizeof(line));
	SetHudTextParams(0.1, 0.8, 5.0, 255, 255, 255, 255);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i))
		{
			ShowSyncHudText(i, s_hDesignerHud, "%N: %s", client, line);
		}
	}
}

/** An empty line with time left: the user is still here, so the wait goes on. */
public void Frame_DesignerEmpty(int userid)
{
	int client = GetClientOfUserId(userid);
	if (client == 0 || !IsClientInGame(client) || !g_bDesignerWaiting[client])
	{
		return;
	}
	float left = s_flDesignerUntil[client] - GetEngineTime();
	if (left < 1.0 || !g_bChat || !TitanChat_CaptureInput(client, Designer_OnInput, userid, left))
	{
		Designer_GiveBack(client, "You did not send a message in time.");
	}
}

static void Designer_GiveBack(int client, const char[] why)
{
	g_bDesignerWaiting[client] = false;
	Titan_PrintPlain(client, "\x07FF4040%s", why);
	Results_Undelivered(client, s_sDesignerEvent[client], "Item_TheDesigner");
}

/** The user leaves or the map ends while a line is awaited: refunded. */
void Designer_ResetClient(int client)
{
	if (!g_bDesignerWaiting[client])
	{
		return;
	}
	g_bDesignerWaiting[client] = false; // first, as the cancel may answer at once
	if (g_bChat)
	{
		TitanChat_CancelCapture(client);
	}
	if (g_bApi && Cons_IsHuman(client))
	{
		Results_Undelivered(client, s_sDesignerEvent[client], "Item_TheDesigner");
	}
}
