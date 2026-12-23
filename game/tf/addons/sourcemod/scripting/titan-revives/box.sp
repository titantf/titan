// The revive marker's health for the one player who revives, in TF2's own HUD
// notification box (user message HudNotifyCustom, #1438):
//   Reviving Scout  40 / 75
//
// TF2 has a revive display of its own, but the client draws it from the heal
// target of the medigun in the local player's hands, so the server can not show
// it to another class without giving them a medigun. A Medic who does heal the
// marker with a medigun has it, and gets no box.
//
// TF2 has one such box: a new message replaces its text in place, with no
// animation, so it never stacks and never blinks. The server can not close it.
// TF2 does, 3 s after the last message, so the last message says how the revive
// ended. A client with cl_hud_minmode 1 ignores the box and gets a text line.

/** From TF2's scripts/mod_textures.txt: two hands meeting. */
#define REVIVE_BOX_ICON "ico_notify_highfive"
/** g_iBoxNext: TF2 already shows this Medic the marker. */
#define REVIVE_BOX_TF2 -1

/** userid of the dead player in the client's box, 0 without a box. */
static int g_iBoxOwner[MAXPLAYERS + 1];
/** The same for this tick, and its text. */
static int g_iBoxNext[MAXPLAYERS + 1];
static char g_sBoxNext[MAXPLAYERS + 1][REVIVE_BOX_LEN];
/** The text on screen and when it was sent. */
static char g_sBoxSent[MAXPLAYERS + 1][REVIVE_BOX_LEN];
static float g_flBoxSent[MAXPLAYERS + 1];
static bool g_bBoxMinmode[MAXPLAYERS + 1];

void Box_Reset(int client)
{
	g_iBoxOwner[client] = 0;
	g_iBoxNext[client] = 0;
	g_sBoxSent[client][0] = '\0';
	g_flBoxSent[client] = 0.0;
	g_bBoxMinmode[client] = false;
}

void Box_Begin()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		g_iBoxNext[client] = 0;
	}
}

/** This tick's text for a helper. Between two markers the box stays with the one it shows. */
void Box_Stage(int client, int owner, int marker, const char[] text)
{
	if (!Revives_IsHuman(client) || g_iBoxNext[client] == REVIVE_BOX_TF2)
	{
		return;
	}
	if (Box_ShownByTF2(client, marker))
	{
		g_iBoxNext[client] = REVIVE_BOX_TF2;
		return;
	}
	int userid = GetClientUserId(owner);
	if (g_iBoxNext[client] == 0 || userid == g_iBoxOwner[client])
	{
		g_iBoxNext[client] = userid;
		strcopy(g_sBoxNext[client], sizeof(g_sBoxNext[]), text);
	}
}

/** Sends what this tick staged, and the last text to who stopped. */
void Box_End()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_iBoxNext[client] > 0)
		{
			Box_Update(client);
			continue;
		}
		if (g_iBoxOwner[client] > 0 && g_iBoxNext[client] == 0)
		{
			Box_Finish(client);
		}
		g_iBoxOwner[client] = 0;
	}
}

/** A Medic whose medigun heals this marker: TF2 draws the revive for them. */
static bool Box_ShownByTF2(int client, int marker)
{
	if (TF2_GetPlayerClass(client) != TFClass_Medic)
	{
		return false;
	}
	int weapon = GetEntPropEnt(client, Prop_Send, "m_hActiveWeapon");
	return weapon > MaxClients && HasEntProp(weapon, Prop_Send, "m_hHealingTarget")
		&& GetEntPropEnt(weapon, Prop_Send, "m_hHealingTarget") == marker;
}

static void Box_Update(int client)
{
	if (g_iBoxOwner[client] != g_iBoxNext[client])
	{
		if (g_iBoxOwner[client] == 0)
		{
			QueryClientConVar(client, "cl_hud_minmode", OnBoxMinmodeQueried, GetClientUserId(client));
		}
		g_iBoxOwner[client] = g_iBoxNext[client];
		g_flBoxSent[client] = 0.0;
	}
	if (g_bBoxMinmode[client])
	{
		Hud_Line(client, g_sBoxNext[client]);
		return;
	}
	bool changed = !StrEqual(g_sBoxNext[client], g_sBoxSent[client]);
	if (g_flBoxSent[client] == 0.0 || Box_Due(GetEngineTime() - g_flBoxSent[client], changed))
	{
		Box_Send(client, g_sBoxNext[client]);
	}
}

static void Box_Finish(int client)
{
	int owner = GetClientOfUserId(g_iBoxOwner[client]);
	if (!Revives_IsHuman(client) || g_bBoxMinmode[client])
	{
		return; // the text line is cleared by Hud_End
	}
	char name[MAX_NAME_LENGTH];
	char text[REVIVE_BOX_LEN];
	bool revived = false;
	strcopy(name, sizeof(name), "your teammate");
	if (owner > 0 && IsClientInGame(owner))
	{
		Titan_CleanClientName(owner, name, sizeof(name));
		revived = IsPlayerAlive(owner);
	}
	Box_EndText(name, revived, text, sizeof(text));
	Box_Send(client, text);
}

/** TF2's payload: the text, the icon, the background (2 RED, 3 BLU). */
static void Box_Send(int client, const char[] text)
{
	BfWrite message = UserMessageToBfWrite(StartMessageOne("HudNotifyCustom", client, USERMSG_RELIABLE));
	message.WriteString(text);
	message.WriteString(REVIVE_BOX_ICON);
	message.WriteByte(GetClientTeam(client));
	EndMessage();
	strcopy(g_sBoxSent[client], sizeof(g_sBoxSent[]), text);
	g_flBoxSent[client] = GetEngineTime();
}

public void OnBoxMinmodeQueried(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue, int userid)
{
	if (GetClientOfUserId(userid) == client && result == ConVarQuery_Okay)
	{
		g_bBoxMinmode[client] = StringToInt(cvarValue) != 0;
	}
}
