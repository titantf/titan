// titan-chat: Chat Bubble items (owner seq 2286). Idea from TF2-ChatBubbles
// by DosMike (MIT, https://github.com/DosMike/TF2-ChatBubbles); this is our
// own code with our own annotation helper (no tf2hudmsg dependency).
//
// `!cb` (also `!bubble`, `!bubbles`, `!chatbubble`) opens the bubble menu:
// keys 1 to 8 are the eight quick slots of the loadout (`chatbubble1`..8),
// each line shows its phrase and an empty slot has no line; key 9 opens the
// backpack list of Chat Bubbles (titan-items `sm_allbubbles`) to equip others.
// `sm_cb <1-8>` says a slot at once, for binds. Using a phrase:
// - shows TF2's callout above the player's head for TITAN_FX_BUBBLE_SECONDS to
//   players within TITAN_FX_BUBBLE_RANGE units who have `chatBubbles` on. It is
//   the only place the phrase shows: it is never printed in chat (#1776);
// - who walks into range sees it for the time left, who walks out loses it;
// - the phrase goes to the chat log for moderation, marked as a bubble (Say_Log);
// - a hidden player's bubble goes to their own team only (cloak, Dead Ringer,
//   invisible, disguised: titan/hidden.inc, #1446), and a bubble that is up
//   leaves the other screens the moment its speaker hides;
// - one bubble per TITAN_FX_BUBBLE_COOLDOWN seconds; dead, spectating and
//   gagged players cannot use one.
// Phrases are written by staff (players never type them); the server checks
// them and the plugin checks them again (TitanFx_Read).

#define BUBBLE_SLOTS 8
#define BUBBLE_ANNOTATION_BASE 0x7C00
#define BUBBLE_PHRASE_LEN 136
#define BUBBLE_MENU_KEY_ALL 9
#define BUBBLE_MENU_BYTES 49 // of one phrase in the menu: eight fit in the 511 bytes of a panel

static char g_sBubble[MAXPLAYERS + 1][BUBBLE_SLOTS][BUBBLE_PHRASE_LEN];
static float g_fBubbleReady[MAXPLAYERS + 1];
static float g_fBubbleUntil[MAXPLAYERS + 1]; // game time the bubble on screen ends (0 = none)

void Bubbles_Init()
{
	static const char commands[][] = { "sm_cb", "sm_bubble", "sm_bubbles", "sm_chatbubble" };
	for (int i = 0; i < sizeof(commands); i++)
	{
		RegConsoleCmd(commands[i], Command_Cb, "Open the chat bubble menu, or say a quick slot at once: sm_cb [1-8]");
	}
}

/** Seconds between two looks at who is in range, only while a bubble is up. */
#define BUBBLE_CHECK_SECONDS 0.25

// The bubble on screen of each speaker.
static char g_sBubbleUp[MAXPLAYERS + 1][BUBBLE_PHRASE_LEN];
static float g_vBubbleAt[MAXPLAYERS + 1][3]; // where the speaker's head is, or was when they died
static bool g_bBubbleTeamOnly[MAXPLAYERS + 1];
static bool g_bBubbleSeen[MAXPLAYERS + 1][MAXPLAYERS + 1]; // [speaker][viewer]: on this viewer's screen
static Handle g_hBubbleCheck;

void Bubbles_OnPutInServer(int client)
{
	g_fBubbleReady[client] = 0.0;
	g_fBubbleUntil[client] = 0.0;
	for (int speaker = 1; speaker <= MaxClients; speaker++)
	{
		g_bBubbleSeen[speaker][client] = false;
	}
	for (int i = 0; i < BUBBLE_SLOTS; i++)
	{
		g_sBubble[client][i][0] = '\0';
	}
}

void Bubbles_OnDisconnect(int client)
{
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (viewer != client && g_bBubbleSeen[client][viewer])
		{
			Bubbles_Hide(client, viewer);
		}
	}
	Bubbles_OnPutInServer(client);
}

/** Read the eight quick slots (called by Cache_Load). */
void Bubbles_OnCache(int client)
{
	char key[24], color[TITAN_FX_COLOR_LEN];
	for (int i = 0; i < BUBBLE_SLOTS; i++)
	{
		Format(key, sizeof(key), "chatbubble%d", i + 1);
		TitanFx_Read(client, key, TITAN_FX_BUBBLE_MAX, false, color, sizeof(color), g_sBubble[client][i], BUBBLE_PHRASE_LEN);
	}
}

public Action Command_Cb(int client, int args)
{
	if (!Chat_IsHuman(client))
	{
		return Plugin_Handled;
	}
	if (args >= 1)
	{
		char arg[8];
		GetCmdArg(1, arg, sizeof(arg));
		int slot = StringToInt(arg);
		if (slot < 1 || slot > BUBBLE_SLOTS)
		{
			Chat_Reply(client, "Use sm_cb with a quick slot from 1 to 8, for example: bind f1 \"sm_cb 1\"");
			return Plugin_Handled;
		}
		Bubbles_Use(client, slot - 1);
		return Plugin_Handled;
	}
	Bubbles_Menu(client);
	return Plugin_Handled;
}

static void Bubbles_Menu(int client)
{
	Panel panel = TitanMenu_Page("Chat Bubbles");
	char line[BUBBLE_MENU_BYTES];
	int equipped = 0;
	for (int i = 0; i < BUBBLE_SLOTS; i++)
	{
		if (g_sBubble[client][i][0] == '\0')
		{
			continue;
		}
		TitanMenu_Fit(line, sizeof(line), g_sBubble[client][i]);
		panel.CurrentKey = i + 1; // the key stays the number of the quick slot
		panel.DrawItem(line);
		equipped++;
	}
	if (equipped == 0)
	{
		panel.DrawText("You have no bubble equipped.");
		panel.DrawText("Equip one here or with !loadout.");
	}
	panel.CurrentKey = BUBBLE_MENU_KEY_ALL;
	panel.DrawItem("All my bubbles");
	TitanMenu_PageEnd(panel, false, false);
	panel.Send(client, Panel_ChatBubbles, MENU_TIME_FOREVER);
	delete panel;
}

public int Panel_ChatBubbles(Menu menu, MenuAction action, int client, int key)
{
	if (action != MenuAction_Select)
	{
		return 0;
	}
	if (key == BUBBLE_MENU_KEY_ALL)
	{
		FakeClientCommand(client, "sm_allbubbles");
	}
	else if (key >= 1 && key <= BUBBLE_SLOTS)
	{
		Bubbles_Use(client, key - 1);
	}
	return 0;
}

/** The speaker hides while their bubble is up: only their own team keeps it (#1446). */
void Bubbles_OnConditionAdded(int client, TFCond condition)
{
	if (g_fBubbleUntil[client] > GetGameTime() && Titan_HidesCondition(condition))
	{
		g_bBubbleTeamOnly[client] = true;
		Bubbles_Update(client);
	}
}

/** Say quick slot `slot` (0-7) of `client`. */
void Bubbles_Use(int client, int slot)
{
	if (slot < 0 || slot >= BUBBLE_SLOTS || g_sBubble[client][slot][0] == '\0')
	{
		Chat_Reply(client, "That quick slot is empty. Equip a Chat Bubble to it on the website or with !loadout.");
		return;
	}
	// A bubble is chat: gagged or muted players cannot use one (Designer).
	if (Chat_IsGagged(client) || (g_bBaseComm && BaseComm_IsClientMuted(client)))
	{
		Chat_Reply(client, "You cannot use chat bubbles while you are gagged or muted.");
		return;
	}
	if (GetClientTeam(client) <= 1 || !IsPlayerAlive(client))
	{
		Chat_Reply(client, "You can use a chat bubble when you are alive.");
		return;
	}
	float now = GetGameTime();
	if (now < g_fBubbleReady[client])
	{
		Chat_Reply(client, "Chat bubble ready in %d s", RoundToCeil(g_fBubbleReady[client] - now));
		return;
	}
	g_fBubbleReady[client] = now + float(TITAN_FX_BUBBLE_COOLDOWN);
	bool teamOnly = Titan_IsHidden(client);
	// Every viewer's `chatBubbles` first, as Say does for its settings.
	Cache_RefreshAllSettings();
	Bubbles_Start(client, g_sBubble[client][slot], teamOnly);
	Say_Log(client, g_sBubble[client][slot], false, teamOnly, _, _, true);
}

/** Who sees `speaker`'s bubble: near, bubbles on, speaker not muted, and own team only for a hidden player. */
static bool Bubbles_CanSee(int viewer, int speaker)
{
	if (!Chat_IsHuman(viewer))
	{
		return false;
	}
	if (viewer == speaker)
	{
		return true;
	}
	if (!g_Cache[viewer].bubbles || IsClientMuted(viewer, speaker) || (g_bBubbleTeamOnly[speaker] && GetClientTeam(viewer) != GetClientTeam(speaker)))
	{
		return false;
	}
	float eye[3];
	GetClientEyePosition(viewer, eye);
	return GetVectorDistance(g_vBubbleAt[speaker], eye) <= TITAN_FX_BUBBLE_RANGE;
}

/** Put a new bubble of `speaker` on every screen it belongs on. */
static void Bubbles_Start(int speaker, const char[] phrase, bool teamOnly)
{
	strcopy(g_sBubbleUp[speaker], sizeof(g_sBubbleUp[]), phrase);
	g_bBubbleTeamOnly[speaker] = teamOnly;
	g_fBubbleUntil[speaker] = GetGameTime() + float(TITAN_FX_BUBBLE_SECONDS);
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		g_bBubbleSeen[speaker][viewer] = false;
	}
	Bubbles_Update(speaker);
	if (g_hBubbleCheck == null)
	{
		g_hBubbleCheck = CreateTimer(BUBBLE_CHECK_SECONDS, Timer_BubbleCheck, _, TIMER_REPEAT);
	}
}

/** Follow who is near while a bubble is up; stops with the last one. */
public Action Timer_BubbleCheck(Handle timer)
{
	bool any = false;
	float now = GetGameTime();
	for (int speaker = 1; speaker <= MaxClients; speaker++)
	{
		if (g_fBubbleUntil[speaker] > now && IsClientInGame(speaker))
		{
			any = true;
			Bubbles_Update(speaker);
		}
	}
	if (any)
	{
		return Plugin_Continue;
	}
	g_hBubbleCheck = null;
	return Plugin_Stop;
}

/** Show `speaker`'s bubble to who may see it now and does not, and take it from who may not. */
static void Bubbles_Update(int speaker)
{
	// A dead speaker's eyes are wherever they look on: the bubble stays put.
	if (IsPlayerAlive(speaker))
	{
		GetClientEyePosition(speaker, g_vBubbleAt[speaker]);
	}
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		bool sees = Bubbles_CanSee(viewer, speaker);
		if (sees == g_bBubbleSeen[speaker][viewer])
		{
			continue;
		}
		g_bBubbleSeen[speaker][viewer] = sees;
		if (sees)
		{
			Bubbles_Show(speaker, viewer);
		}
		else
		{
			Bubbles_Hide(speaker, viewer);
		}
	}
}

/** Draw `speaker`'s bubble on `viewer`'s screen for the time it has left. */
static void Bubbles_Show(int speaker, int viewer)
{
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetFloat("worldPosX", g_vBubbleAt[speaker][0]);
	event.SetFloat("worldPosY", g_vBubbleAt[speaker][1]);
	event.SetFloat("worldPosZ", g_vBubbleAt[speaker][2]);
	event.SetInt("id", BUBBLE_ANNOTATION_BASE + speaker);
	event.SetInt("follow_entindex", speaker);
	event.SetFloat("lifetime", g_fBubbleUntil[speaker] - GetGameTime());
	// The client reads %...% in annotation text as a key bind and prints
	// "< NOT BOUND >" for anything else, so a typed "50%" shows the full-width
	// "％", which draws as a percent sign (#1283, #1307).
	char shown[256];
	strcopy(shown, sizeof(shown), g_sBubbleUp[speaker]);
	ReplaceString(shown, sizeof(shown), "%", "％");
	event.SetString("text", shown);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", false);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	event.FireToClient(viewer);
	event.Cancel();
}

/** Take `speaker`'s bubble from `viewer`'s screen. */
static void Bubbles_Hide(int speaker, int viewer)
{
	if (!Chat_IsHuman(viewer))
	{
		return;
	}
	Event event = CreateEvent("hide_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetInt("id", BUBBLE_ANNOTATION_BASE + speaker);
	event.FireToClient(viewer);
	event.Cancel();
}
