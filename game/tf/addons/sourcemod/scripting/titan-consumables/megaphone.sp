// titan-consumables: the Chat Megaphone (titantf/titan#935). Arms the user:
// their next chat line (titan-chat's TitanChat_CaptureInput) shows in the
// middle of every player's screen for MEGAPHONE_HOLD seconds and once in chat.
// The line goes through the checks every player text on items gets first
// (TitanFx_IsShowable: TITAN_FX_MESSAGE_MAX characters, no colour codes, no
// staff or system imitations, no links; then TitanAPI_SanitizeRemoteText).
// A refused line or a command (! or /) is not shown and the megaphone stays
// armed for the rest of the wait. Nothing sent within MEGAPHONE_WAIT seconds
// (or gagged meanwhile): refunded through `store.consume.undelivered`.
// Leaving the server while armed spends it; a map change refunds it. One armed megaphone per server.
// Refused (not spent) without titan-chat, while gagged, while another
// megaphone or the user's Designer waits for a line, and during the server
// cooldown (titan_consumables_megaphone_cooldown, from the last line shown).
// Off in MvM, Attack on Teufort and Dodgeball (Slots_ModeAllows).

#define MEGAPHONE_WAIT 60.0
#define MEGAPHONE_HOLD 8.0
#define MEGAPHONE_SOUND "ui/system_message_alert.wav"
#define MEGAPHONE_EVENT_LEN 80

static int s_iMegaphoneUser;      // userid of the armed user (0 = none)
static int s_iMegaphoneClient;    // and their client index
static float s_flMegaphoneUntil;  // GetEngineTime() the wait ends
static int s_iMegaphoneAt;        // GetTime() of the last line shown (0 = never)
static char s_sMegaphoneEvent[MEGAPHONE_EVENT_LEN]; // the consume to refund
static Handle s_hMegaphoneHud;

void Megaphone_Init()
{
	s_hMegaphoneHud = CreateHudSynchronizer();
}

void Megaphone_Precache()
{
	PrecacheSound(MEGAPHONE_SOUND);
}

/** Gagged by basecomm (SourceComms gags go through it too). */
bool Megaphone_Gagged(int client)
{
	return GetFeatureStatus(FeatureType_Native, "BaseComm_IsClientGagged") == FeatureStatus_Available
		&& BaseComm_IsClientGagged(client);
}

/** This player's own megaphone waits for a line. */
bool Megaphone_IsArmed(int client)
{
	return Megaphone_Waiting() && s_iMegaphoneUser == GetClientUserId(client);
}

/** The map ends while the user is armed: they did not leave, so it is refunded. Userids find nobody any more at that time. */
void Megaphone_OnMapChange(int client)
{
	if (Cons_IsHuman(client) && s_iMegaphoneUser != 0 && s_iMegaphoneClient == client)
	{
		Megaphone_Refund(client, "The map ended before you sent a message.", "map change");
	}
}

/** Someone on this server is armed and still waiting. */
static bool Megaphone_Waiting()
{
	return s_iMegaphoneUser != 0 && GetClientOfUserId(s_iMegaphoneUser) != 0
		&& GetEngineTime() < s_flMegaphoneUntil + 2.0;
}

/** Refusals before the consume: the Chat Megaphone is not spent. */
bool Megaphone_CheckUsable(int client)
{
	if (!g_bChat)
	{
		Titan_PrintPlain(client, "\x07FF4040Chat Megaphones are not available on this server right now. The item was not consumed.");
	}
	else if (Megaphone_Gagged(client))
	{
		Titan_PrintPlain(client, "\x07FF4040You are gagged. The item was not consumed.");
	}
	else if (Megaphone_Waiting())
	{
		Titan_PrintPlain(client, "\x07FF4040Another Chat Megaphone is waiting for a message. Try again in a minute. The item was not consumed.");
	}
	else if (g_bDesignerWaiting[client])
	{
		Titan_PrintPlain(client, "\x07FF4040Send your Designer message first. The item was not consumed.");
	}
	else if (Cons_CooldownLeft(s_iMegaphoneAt, g_cvMegaphoneCooldown) > 0)
	{
		Cons_PrintCooldown(client, "Chat Megaphone", Cons_CooldownLeft(s_iMegaphoneAt, g_cvMegaphoneCooldown));
	}
	else
	{
		return true;
	}
	return false;
}

/** Applied consume `eventId`: the user's next chat line is captured. False = refund. */
bool Megaphone_Apply(int client, const char[] eventId)
{
	if (!g_bChat || Megaphone_Gagged(client) || Megaphone_Waiting() || g_bDesignerWaiting[client]
		|| Cons_CooldownLeft(s_iMegaphoneAt, g_cvMegaphoneCooldown) > 0)
	{
		return false;
	}
	int userid = GetClientUserId(client);
	if (!TitanChat_CaptureInput(client, Megaphone_OnInput, userid, MEGAPHONE_WAIT))
	{
		return false; // another capture (Titan+ tag entry…) is waiting
	}
	s_iMegaphoneUser = userid;
	s_iMegaphoneClient = client;
	s_flMegaphoneUntil = GetEngineTime() + MEGAPHONE_WAIT;
	strcopy(s_sMegaphoneEvent, sizeof(s_sMegaphoneEvent), eventId);
	Results_Keep(client, eventId, "Item_ChatMegaphone");
	Titan_PrintPlain(client, "Chat Megaphone ready: your next chat message (within 60 seconds) shows in the middle of everyone's screen.");
	LogMessage("Chat Megaphone: %L armed it", client);
	return true;
}

public void Megaphone_OnInput(int client, const char[] text, any userid)
{
	if (client == 0 || GetClientUserId(client) != userid || userid != s_iMegaphoneUser)
	{
		return;
	}
	float left = s_flMegaphoneUntil - GetEngineTime();
	if (text[0] == '\0')
	{
		if (left > 1.0)
		{
			RequestFrame(Frame_MegaphoneEmpty, userid); // leaving, or a line of colour codes only
		}
		else
		{
			Megaphone_Refund(client, "You did not send a message in time.", "sent nothing");
		}
		return;
	}
	if (Megaphone_Gagged(client))
	{
		Megaphone_Refund(client, "You are gagged, so the megaphone stays quiet.", "gagged");
		return;
	}
	if (text[0] == '!' || text[0] == '/')
	{
		Titan_PrintPlain(client, "\x07FF4040Commands do not go through the megaphone. Send a normal chat message.");
		Megaphone_Rearm(client, left);
		return;
	}
	char line[TITAN_FX_TEXT_LEN];
	strcopy(line, sizeof(line), text);
	TrimString(line);
	if (g_bApi)
	{
		TitanAPI_SanitizeRemoteText(line, sizeof(line));
	}
	if (!TitanFx_IsShowable(line, TITAN_FX_MESSAGE_MAX))
	{
		Titan_PrintPlain(client, "\x07FF4040That message cannot go through the megaphone (up to %d characters, no links, no staff or system names). Try another one.",
			TITAN_FX_MESSAGE_MAX);
		Megaphone_Rearm(client, left);
		return;
	}
	Megaphone_Show(client, line);
}

/** An empty line with time left: still here = wait on, gone = spent. */
public void Frame_MegaphoneEmpty(int userid)
{
	int client = GetClientOfUserId(userid);
	if (userid != s_iMegaphoneUser)
	{
		return;
	}
	if (client == 0 || !IsClientInGame(client))
	{
		s_iMegaphoneUser = 0;
		Keep_Drop(s_sMegaphoneEvent);
		LogMessage("Chat Megaphone: its user left before sending a message (spent)");
		return;
	}
	Megaphone_Rearm(client, s_flMegaphoneUntil - GetEngineTime());
}

/** Wait for another line for the rest of the time; refund when none is left. */
static void Megaphone_Rearm(int client, float left)
{
	if (left < 1.0 || !g_bChat || !TitanChat_CaptureInput(client, Megaphone_OnInput, GetClientUserId(client), left))
	{
		Megaphone_Refund(client, "The megaphone is out of time.", "out of time");
	}
}

static void Megaphone_Refund(int client, const char[] why, const char[] logWhy)
{
	s_iMegaphoneUser = 0;
	Titan_PrintPlain(client, "\x07FF4040%s", why);
	LogMessage("Chat Megaphone: %L refunded (%s)", client, logWhy);
	Results_Undelivered(client, s_sMegaphoneEvent, "Item_ChatMegaphone");
}

static void Megaphone_Show(int client, const char[] line)
{
	s_iMegaphoneUser = 0;
	Keep_Drop(s_sMegaphoneEvent);
	s_iMegaphoneAt = GetTime();
	SetHudTextParams(-1.0, 0.3, MEGAPHONE_HOLD, 255, 215, 0, 255, 0, 0.0, 0.2, 0.5);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (Cons_IsHuman(i))
		{
			ShowSyncHudText(i, s_hMegaphoneHud, "%N:\n%s", client, line);
		}
	}
	EmitSoundToAll(MEGAPHONE_SOUND);
	char name[TITAN_CHAT_NAME_BYTES];
	TitanChat_StyledName(client, name, sizeof(name));
	Titan_PrintPlainAll("%s used a \x0700BFFFChat Megaphone\x01: %s", name, line);
	LogMessage("Chat Megaphone: %L showed \"%s\"", client, line);
}
