// titan-chat: why a Slender Fortress flashlight gives no light (#6318).
// The flashlight is a dynamic light of the game (light_dynamic). mastercomfig's lighting=very_low, low and medium set
// `r_dynamic 0` and `r_maxdlights 0`, and then the game draws none. A server can read these two and not change them, so
// who turns the flashlight on with one of them off gets the console line, once a map. The help menu of the mode
// (sf2.phrases.txt, Controls) and the docs name the same line.

#define LIGHT_FIX "r_dynamic 1; r_maxdlights 32"
#define LIGHT_PROJECTED 4 // EF_DIMLIGHT: the player's own game draws the flashlight (mat_supportflashlight 1), no dynamic light

static bool s_bLightAsked[MAXPLAYERS + 1]; // on this map
static bool s_bLightTold[MAXPLAYERS + 1];

void SlenderLight_Init()
{
	LogMessage("titan-chat: a Slender Fortress flashlight without light names the setting (#6318)");
}

void SlenderLight_OnPutInServer(int client)
{
	s_bLightAsked[client] = false;
	s_bLightTold[client] = false;
}

public void SF2_OnClientActivateFlashlight(int client)
{
	if (s_bLightAsked[client] || !Chat_IsHuman(client) || GetEntProp(client, Prop_Send, "m_fEffects") & LIGHT_PROJECTED)
	{
		return;
	}
	s_bLightAsked[client] = true;
	QueryClientConVar(client, "r_dynamic", OnQuery_SlenderLight);
	QueryClientConVar(client, "r_maxdlights", OnQuery_SlenderLight);
}

public void OnQuery_SlenderLight(QueryCookie cookie, int client, ConVarQueryResult result, const char[] cvarName, const char[] cvarValue)
{
	if (result != ConVarQuery_Okay || StringToInt(cvarValue) > 0 || !Chat_IsHuman(client) || s_bLightTold[client])
	{
		return;
	}
	s_bLightTold[client] = true;
	Titan_PrintPlain(client, "Your flashlight gives no light because your game has dynamic lights turned off. Type `%s` in the console. More: `/slhelp`, Controls.", LIGHT_FIX);
}
