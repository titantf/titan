// titan-mvm: room for the robots that come back all the time, below 6 defenders (titantf/titan#2084). TF2 sends a
// group of robots only when all of it fits under tf_mvm_max_invaders next to every robot that is alive. Support robots
// and mission robots (spies, snipers, engineers, sentry busters) are replaced as soon as they die, so their places
// never get free. scale.sp lowers the limit for few defenders to no less than the mission's biggest group: with nine
// such robots alive next to a group of 10, the group never came and the wave never ended. So the limit grows by the
// most of them seen alive at once in the wave, up to the server's own limit. It goes back at the next wave start.
//
// A mission can raise the limit itself (RobotLimit), up to 50 in one. TF2 makes that many bots when a wave is set up,
// so they took the players' places and nobody could join (titantf/titan#2195). ScaleSupport_Most keeps those free.

static bool g_bScaleSupportLook;    // a look waits for the next frame

void ScaleSupport_Init()
{
	HookEvent("player_spawn", Event_ScaleSupportSpawn);
}

/** The mission's own limit of robots alive at once, less when it takes players' places and every group still fits. */
int ScaleSupport_Most(ConVar invaders)
{
	char normal[12];
	invaders.GetDefault(normal, sizeof(normal));
	ConVar players = FindConVar("tf_mvm_max_connected_players");
	int places = Scale_RobotPlaces(MaxClients, players == null ? 0 : players.IntValue, StringToInt(normal));
	// With players on BLU, Attack on Teufort itself raises the limit by their number and sets it again after
	// every change made here.
	if (g_iScaleAliveBase <= places || ScaleSupport_HumanOnBlue())
	{
		return g_iScaleAliveBase;
	}
	return Scale_RoomLimit(g_iScaleAliveBase, places, Scale_PopLeast() + g_iScaleSupport);
}

static bool ScaleSupport_HumanOnBlue()
{
	for (int client = 1; client <= MaxClients; client++)
	{
		if (Mvm_IsHuman(client) && GetClientTeam(client) == view_as<int>(TFTeam_Blue))
		{
			return true;
		}
	}
	return false;
}

public void Event_ScaleSupportSpawn(Event event, const char[] name, bool dontBroadcast)
{
	if (!g_bScaleSupportLook && Scale_AliveNow() < g_iScaleAliveBase && Scale_IsRobot(GetClientOfUserId(event.GetInt("userid"))))
	{
		// The populator gives the robot its class icon right after the spawn.
		g_bScaleSupportLook = true;
		RequestFrame(Frame_ScaleSupport);
	}
}

public void Frame_ScaleSupport(any unused)
{
	g_bScaleSupportLook = false;
	if (g_iScaleDefenders <= 0)
	{
		return;
	}
	int support = ScaleSupport_Alive();
	if (support <= g_iScaleSupport)
	{
		return;
	}
	g_iScaleSupport = support;
	int before = Scale_AliveNow();
	Scale_SetAlive(Scale_AliveFor(g_iScaleDefenders));
	if (Scale_AliveNow() != before)
	{
		LogMessage("MvM scale: %d support and mission robots alive in wave %d, so at most %d robots alive at once, not %d (server %d): every group fits (#2084)", support, Mvm_CurrentWave(), Scale_AliveNow(), before, g_iScaleAliveBase);
	}
}

/** Robots alive that TF2 replaces: by the wave bar, or not on it at all (then nobody knows). */
static int ScaleSupport_Alive()
{
	int resource = Mvm_ObjectiveResource();
	char icons[SCALE_SLOTS][SCALE_ICON_LEN];
	int flags[SCALE_SLOTS];
	for (int slot = 0; resource != -1 && slot < SCALE_SLOTS; slot++)
	{
		flags[slot] = Scale_SlotGet(resource, "m_nMannVsMachineWaveClassFlags", slot);
		Scale_SlotIcon(resource, slot, icons[slot], SCALE_ICON_LEN);
	}
	int count = 0;
	char icon[SCALE_ICON_LEN];
	for (int client = 1; client <= MaxClients; client++)
	{
		if (!Scale_IsRobot(client) || !IsPlayerAlive(client))
		{
			continue;
		}
		GetEntPropString(client, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
		bool known = false;
		bool support = false;
		for (int slot = 0; slot < SCALE_SLOTS; slot++)
		{
			if (icon[0] != '\0' && StrEqual(icons[slot], icon))
			{
				known = true;
				support = support || Scale_ComesBack(flags[slot]);
			}
		}
		if (!known || support)
		{
			count++;
		}
	}
	return count;
}
