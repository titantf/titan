// titan-effects: !hide, other players' trails off for one viewer. The command is
// trails-chroma's, whose own trails nobody can pick any more: it said "Hidden" and
// hid neither the item trails (trail.sp) nor the Titan+ ones (titan-plus). This
// module hides both, until the player leaves or the map changes.

static bool s_bHideTrails[MAXPLAYERS + 1];

void HideTrails_Init()
{
	AddCommandListener(Listener_Hide, "sm_hide");
	int trail = -1;
	while ((trail = FindEntityByClassname(trail, "env_spritetrail")) != -1)
	{
		SDKHook(trail, SDKHook_SetTransmit, Hook_HideTrail);
	}
}

/** trails-chroma stays quiet: its config file turns its answer on again on every map. */
void HideTrails_OnConfigsExecuted()
{
	ConVar answers = FindConVar("sm_trails_allow_hide");
	if (answers != null)
	{
		answers.Flags &= ~FCVAR_NOTIFY;
		answers.BoolValue = false;
	}
}

void HideTrails_Reset(int client)
{
	s_bHideTrails[client] = false;
}

/** The command goes on after this: on Surf and Bunny Hop maps !hide also hides the players (surf/hide.smx). */
public Action Listener_Hide(int client, const char[] command, int args)
{
	if (Effects_IsHuman(client))
	{
		s_bHideTrails[client] = !s_bHideTrails[client];
		if (s_bHideTrails[client])
		{
			PrintToChat(client, CHAT_TAG ... " Other players' trails are now hidden on this map. Type !hide again to show them.");
		}
		else
		{
			PrintToChat(client, CHAT_TAG ... " Other players' trails are now visible.");
		}
	}
	return Plugin_Continue;
}

public void OnEntityCreated(int entity, const char[] classname)
{
	if (StrEqual(classname, "env_spritetrail"))
	{
		SDKHook(entity, SDKHook_SetTransmit, Hook_HideTrail);
	}
}

/** Only a trail behind another player: the game's own trails hang on arrows and other projectiles. */
public Action Hook_HideTrail(int entity, int viewer)
{
	if (viewer <= 0 || viewer > MaxClients || !s_bHideTrails[viewer])
	{
		return Plugin_Continue;
	}
	int wearer = GetEntPropEnt(entity, Prop_Send, "moveparent");
	return wearer > 0 && wearer <= MaxClients && wearer != viewer ? Plugin_Handled : Plugin_Continue;
}
