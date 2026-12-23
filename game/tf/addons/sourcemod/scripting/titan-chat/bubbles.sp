// titan-chat: Chat Bubble items (owner seq 2286). Idea from TF2-ChatBubbles
// by DosMike (MIT, https://github.com/DosMike/TF2-ChatBubbles); this is our
// own code with our own annotation helper (no tf2hudmsg dependency).
//
// `!cb` (also `!bubble`, `!bubbles`, `!chatbubble`) opens the bubble menu:
// keys 1 to 8 are the eight quick slots of the loadout (`chatbubble1`..8),
// each line shows its phrase; key 9 opens the backpack list of Chat Bubbles
// (titan-items `sm_allbubbles`) to equip others. `sm_cb <1-8>` says a slot at
// once, for binds. Using a phrase:
// - shows TF2's callout above the player's head for TITAN_FX_BUBBLE_SECONDS to
//   players within TITAN_FX_BUBBLE_RANGE units who have `chatBubbles` on (one
//   annotation id per speaker: a new bubble replaces the old one);
// - says the phrase through the normal chat path (Say_Log + Say_Broadcast:
//   name formatting, hideChat, team rules);
// - a hidden player's bubble and line go to their own team only (cloak, Dead
//   Ringer, invisible, disguised: titan/hidden.inc, #1446), and a bubble that
//   is up leaves the other screens the moment its speaker hides;
// - one bubble per TITAN_FX_BUBBLE_COOLDOWN seconds; dead, spectating and
//   gagged players cannot use one.
// Phrases are written by staff (players never type them); the server checks
// them and the plugin checks them again (TitanFx_Read).

#define BUBBLE_SLOTS 8
#define BUBBLE_ANNOTATION_BASE 0x7C00
#define BUBBLE_PHRASE_LEN 136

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

void Bubbles_OnPutInServer(int client)
{
	g_fBubbleReady[client] = 0.0;
	g_fBubbleUntil[client] = 0.0;
	for (int i = 0; i < BUBBLE_SLOTS; i++)
	{
		g_sBubble[client][i][0] = '\0';
	}
}

void Bubbles_OnDisconnect(int client)
{
	Bubbles_Hide(client);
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
	Menu menu = new Menu(Menu_ChatBubbles);
	Titan_MenuTitle(menu, "Chat Bubbles\n ");
	char info[8], line[BUBBLE_PHRASE_LEN + 8];
	for (int i = 0; i < BUBBLE_SLOTS; i++)
	{
		IntToString(i, info, sizeof(info));
		if (g_sBubble[client][i][0] == '\0')
		{
			menu.AddItem(info, "(empty)", ITEMDRAW_DISABLED);
			continue;
		}
		Format(line, sizeof(line), "%s", g_sBubble[client][i]);
		menu.AddItem(info, line);
	}
	menu.AddItem("all", "[All my bubbles]");
	menu.Pagination = MENU_NO_PAGINATION;
	menu.ExitButton = true;
	menu.Display(client, MENU_TIME_FOREVER);
}

public int Menu_ChatBubbles(Menu menu, MenuAction action, int client, int item)
{
	if (action == MenuAction_End)
	{
		delete menu;
	}
	else if (action == MenuAction_Select)
	{
		char info[8];
		menu.GetItem(item, info, sizeof(info));
		if (StrEqual(info, "all"))
		{
			FakeClientCommand(client, "sm_allbubbles");
		}
		else
		{
			Bubbles_Use(client, StringToInt(info));
		}
	}
	return 0;
}

/** The speaker hides while their bubble is up: only their own team keeps it (#1446). */
void Bubbles_OnConditionAdded(int client, TFCond condition)
{
	if (g_fBubbleUntil[client] > GetGameTime() && Titan_HidesCondition(condition))
	{
		g_fBubbleUntil[client] = 0.0;
		Bubbles_Hide(client, true);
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
	// Every viewer's settings first (chatBubbles, hideChat), as Say does.
	Cache_RefreshAllSettings();
	Bubbles_Show(client, g_sBubble[client][slot], teamOnly);
	Say_Log(client, g_sBubble[client][slot], false, teamOnly);
	Say_Broadcast(client, g_sBubble[client][slot], teamOnly, false);
}

/** Who sees `speaker`'s bubble: near, bubbles on, and own team only for a hidden player. */
static bool Bubbles_CanSee(int viewer, int speaker, const float origin[3], bool teamOnly)
{
	if (!Chat_IsHuman(viewer))
	{
		return false;
	}
	if (viewer == speaker)
	{
		return true;
	}
	if (!g_Cache[viewer].bubbles || (teamOnly && GetClientTeam(viewer) != GetClientTeam(speaker)))
	{
		return false;
	}
	float eye[3];
	GetClientEyePosition(viewer, eye);
	return GetVectorDistance(origin, eye) <= TITAN_FX_BUBBLE_RANGE;
}

static void Bubbles_Show(int speaker, const char[] phrase, bool teamOnly)
{
	float origin[3];
	GetClientEyePosition(speaker, origin);
	Event event = CreateEvent("show_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetFloat("worldPosX", origin[0]);
	event.SetFloat("worldPosY", origin[1]);
	event.SetFloat("worldPosZ", origin[2]);
	event.SetInt("id", BUBBLE_ANNOTATION_BASE + speaker);
	event.SetInt("follow_entindex", speaker);
	event.SetFloat("lifetime", float(TITAN_FX_BUBBLE_SECONDS));
	// The client reads %...% in annotation text as a key bind and prints
	// "< NOT BOUND >" for anything else, so a typed "50%" shows the full-width
	// "％", which draws as a percent sign (#1283, #1307).
	char shown[256];
	strcopy(shown, sizeof(shown), phrase);
	ReplaceString(shown, sizeof(shown), "%", "％");
	event.SetString("text", shown);
	event.SetInt("visibilityBitfield", -1);
	event.SetBool("show_distance", false);
	event.SetBool("show_effect", false);
	event.SetString("play_sound", "misc/null.wav");
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (Bubbles_CanSee(viewer, speaker, origin, teamOnly))
		{
			event.FireToClient(viewer);
		}
	}
	event.Cancel();
	g_fBubbleUntil[speaker] = teamOnly ? 0.0 : GetGameTime() + float(TITAN_FX_BUBBLE_SECONDS);
}

/** Remove `speaker`'s bubble from every other screen (they left), or only from those not on their team (they hid). */
static void Bubbles_Hide(int speaker, bool othersOnly = false)
{
	Event event = CreateEvent("hide_annotation", true);
	if (event == null)
	{
		return;
	}
	event.SetInt("id", BUBBLE_ANNOTATION_BASE + speaker);
	for (int viewer = 1; viewer <= MaxClients; viewer++)
	{
		if (viewer != speaker && Chat_IsHuman(viewer)
			&& !(othersOnly && GetClientTeam(viewer) == GetClientTeam(speaker)))
		{
			event.FireToClient(viewer);
		}
	}
	event.Cancel();
}
