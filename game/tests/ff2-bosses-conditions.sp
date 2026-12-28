// Part of ff2-bosses-test.sp (titantf/titan#3707): tells the plugins when a condition of a player starts or ends.
//
// SourceMod's own TF2_OnConditionAdded and TF2_OnConditionRemoved come from the state that the server sends to connected
// players (extensions/tf2/conditions.cpp). Here only bots play, nothing is sent, and no plugin hears of a condition. FF2
// then never takes back what the rage of Vagineer and GentleSpy does: they stay invulnerable for the whole round.

bool g_bTold[MAXPLAYERS + 1][CONDITIONS];
GlobalForward g_hAdded;
GlobalForward g_hRemoved;

void Conditions_Start()
{
	g_hAdded = new GlobalForward("TF2_OnConditionAdded", ET_Ignore, Param_Cell, Param_Cell);
	g_hRemoved = new GlobalForward("TF2_OnConditionRemoved", ET_Ignore, Param_Cell, Param_Cell);
}

public void OnClientPutInServer(int client)
{
	for (int i = 0; i < CONDITIONS; i++)
	{
		g_bTold[client][i] = false;
	}
}

public void OnGameFrame()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		for (int i = 0; i < CONDITIONS && IsClientInGame(client); i++)
		{
			bool has = TF2_IsPlayerInCondition(client, view_as<TFCond>(i));
			if (has != g_bTold[client][i])
			{
				g_bTold[client][i] = has;
				Call_StartForward(has ? g_hAdded : g_hRemoved);
				Call_PushCell(client);
				Call_PushCell(i);
				Call_Finish();
			}
		}
	}
}

/** Damage does nothing to them now. */
bool Protected(int client)
{
	return TF2_IsPlayerInCondition(client, TFCond_Ubercharged) || TF2_IsPlayerInCondition(client, TFCond_Bonked)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedHidden) || TF2_IsPlayerInCondition(client, TFCond_UberchargedCanteen)
		|| TF2_IsPlayerInCondition(client, TFCond_UberchargedOnTakeDamage);
}
