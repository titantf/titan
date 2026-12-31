// titan-mvm: which robot of a squad must stay below 6 defenders (titantf/titan#5451). A robot of a squad with IgnoreFlag
// does not go for the bomb, it only follows its leader. TF2 lets it stand still once the leader is dead. scale-wave.sp
// cuts robots in the robots' spawn, so without its leader such a robot stood there for good, where no defender can
// come, and the wave never ended. TF2 spawns a whole squad in one tick and tells no plugin who leads it. So a robot
// that goes for the bomb itself stays when a squad robot that ignores the bomb spawned in the same tick.

#define SQUAD_IGNORE_FLAG 131072    // CTFBot::IGNORE_FLAG
#define SQUAD_YES 5432              // the answer of the script, in a number of the robot that nothing else uses

static int s_iSquadTick[MAXPLAYERS + 1];    // the tick of its last spawn

void ScaleSquad_Spawned(int client)
{
	s_iSquadTick[client] = GetGameTickCount();
}

/** Robots that spawned in the same tick may need this one as their leader: it must not be cut. */
bool ScaleSquad_Leads(int client)
{
	char mates[256];
	for (int other = 1; other <= MaxClients; other++)
	{
		if (other != client && s_iSquadTick[other] == s_iSquadTick[client] && Scale_IsRobot(other) && IsPlayerAlive(other))
		{
			Format(mates, sizeof(mates), "%s%s%d", mates, mates[0] == '\0' ? "" : ",", other);
		}
	}
	if (mates[0] == '\0')
	{
		return false;
	}
	char code[768];
	FormatEx(code, sizeof(code), "if (self.IsBotOfType(1337) && self.IsInASquad() && !self.HasBotAttribute(%d)) { foreach (i in [%s]) { local mate = PlayerInstanceFromIndex(i); if (mate != null && mate.IsBotOfType(1337) && mate.IsInASquad() && mate.HasBotAttribute(%d)) { NetProps.SetPropInt(self, \"m_iHammerID\", %d); break } } }",
		SQUAD_IGNORE_FLAG, mates, SQUAD_IGNORE_FLAG, SQUAD_YES);
	int before = GetEntProp(client, Prop_Data, "m_iHammerID");
	SetVariantString(code);
	AcceptEntityInput(client, "RunScriptCode", client, client); // runs now, in this frame
	bool leads = GetEntProp(client, Prop_Data, "m_iHammerID") == SQUAD_YES;
	SetEntProp(client, Prop_Data, "m_iHammerID", before);
	return leads;
}
