// titan-legends: on a robot server a legend is a boss of its own that hunts
// the defenders, not one of the wave's robots (#1294). It is promoted from a
// wave robot, and that robot's MvM bot kept fetching, carrying and deploying
// the bomb, its wave waited for it, and a hit cap plus body resistances made
// it far tougher than its health.
// - Promoted (spawn.sp Spawn_Promote): attribute 400 (cannot pick up the
//   intelligence), and neutral-fight.sp Neutral_OnBlockedTouch keeps it off
//   the bomb, the hatch (func_capturezone) and the gates
//   (trigger_capture_area); a bomb it holds is dropped, then and each tick.
//   Its bot drops Aggressive (pushes for the gates), SuppressFire,
//   IgnoreEnemies and AlwaysFireWeapon and takes IgnoreFlag: an MvM bot with
//   no bomb to fetch hunts the defenders. It leaves its squad and its
//   behaviour starts over as its new class: a promoted Medic, Engineer or
//   Sniper kept its old robot's plan and stood in the robots' spawn (#1292).
// - Not a wave member (MvM): its old icon's count on the wave bar
//   (tf_objective_resource) goes down by one and its icon becomes
//   MVMBOSS_ICON, so its death takes no other robot's count. TF2 still waits
//   for every robot its wave spawned, so once the wave bar has no robot left
//   (support robots never count) and the legend has fought MVMBOSS_MIN_TICKS
//   seconds, it leaves: no kill is reported and the wave ends.
// - Full damage: no hold to LEGENDS_HIT_CAP and no body resistance (stats.sp).
//   A hit still scores at most LEGENDS_HIT_CAP; what no scored hit took is
//   the kill's `remaining` (spawn-options.sp), so the pool loses exactly the
//   robot's pool points. On x1000 its health is many times those (#1464).
// One line at promotion:
//   "Legends: Legend <n> <name> (slot <s>) on MvM: bomb pickup blocked, wave member no (wave count X -> Y), damage cap none (#1294)"

#define MVMBOSS_ICON        "titan_legend"
#define MVMBOSS_FLAG_NORMAL   1
#define MVMBOSS_FLAG_SUPPORT  2
#define MVMBOSS_FLAG_MINIBOSS 8
#define MVMBOSS_LEAVE_TICKS 3  // power ticks (seconds) the wave bar is empty before the legend leaves
#define MVMBOSS_MIN_TICKS   30 // ... and a legend fights at least this long first

static char s_sMvmIcon[MAX_LEGENDS_ACTIVE][64];
static bool s_bMvmMini[MAX_LEGENDS_ACTIVE];
static bool s_bMvmInWave[MAX_LEGENDS_ACTIVE]; // still on the wave bar (its icon could not change)
static int s_iMvmEmpty[MAX_LEGENDS_ACTIVE];

/** Spawn_Promote, before the legend's class: the icon and giant flag its robot spawned with. */
void MvmBoss_Capture(int client, int slot)
{
	s_sMvmIcon[slot][0] = '\0';
	s_bMvmMini[slot] = false;
	if (!g_bRobotServer)
	{
		return;
	}
	if (HasEntProp(client, Prop_Send, "m_iszClassIcon"))
	{
		GetEntPropString(client, Prop_Send, "m_iszClassIcon", s_sMvmIcon[slot], sizeof(s_sMvmIcon[]));
	}
	s_bMvmMini[slot] = GetEntProp(client, Prop_Send, "m_bIsMiniBoss") != 0;
}

/** Spawn_Promote, once it is the legend: no bomb, no wave, its bot hunts (see the top of the file). */
void MvmBoss_Promoted(int client, int slot)
{
	s_iMvmEmpty[slot] = 0;
	s_bMvmInWave[slot] = false;
	if (!g_bRobotServer)
	{
		return;
	}
	if (g_bAttrib)
	{
		TF2Attrib_SetByDefIndex(client, 400, 1.0); // cannot pick up the intelligence
	}
	bool dropped = MvmBoss_DropBomb(client);
	if (IsFakeClient(client))
	{
		// 9226: Aggressive 2, SuppressFire 8, IgnoreEnemies 1024, AlwaysFireWeapon 8192. 131072: IgnoreFlag.
		SetVariantString("if (self.IsBotOfType(1337)) { self.RemoveBotAttribute(9226); self.AddBotAttribute(131072); try { self.LeaveSquad() } catch (e) {} self.SetMission(0, true) }");
		AcceptEntityInput(client, "RunScriptCode");
	}
	bool mvm = Legends_IsMvM();
	int before = MvmBoss_WaveLeft(), after = before;
	char icon[64];
	if (mvm && s_sMvmIcon[slot][0] != '\0')
	{
		SetVariantString("NetProps.SetPropString(self, \"m_PlayerClass.m_iszClassIcon\", \"titan_legend\")"); // MVMBOSS_ICON
		AcceptEntityInput(client, "RunScriptCode");
		if (HasEntProp(client, Prop_Send, "m_iszClassIcon"))
		{
			GetEntPropString(client, Prop_Send, "m_iszClassIcon", icon, sizeof(icon));
		}
		if (StrEqual(icon, MVMBOSS_ICON))
		{
			MvmBoss_Uncount(s_sMvmIcon[slot], s_bMvmMini[slot] ? MVMBOSS_FLAG_MINIBOSS : MVMBOSS_FLAG_NORMAL);
			after = MvmBoss_WaveLeft();
		}
		else
		{
			s_bMvmInWave[slot] = true; // its death takes its count as any robot's
		}
	}
	LogMessage("Legends: Legend %s %s (slot %d) on %s: bomb pickup blocked%s, wave member %s (icon %s, wave count %d -> %d), damage cap none (#1294)",
		g_Boss[slot].numeral, g_Boss[slot].name, slot, mvm ? "MvM" : "a robot server", dropped ? " (bomb dropped)" : "",
		s_bMvmInWave[slot] ? "yes (icon kept)" : "no", s_sMvmIcon[slot][0] != '\0' ? s_sMvmIcon[slot] : "none", before, after);
}

/** A bomb the legend carries is dropped. True when it held one. */
static bool MvmBoss_DropBomb(int client)
{
	if (!HasEntProp(client, Prop_Send, "m_hItem"))
	{
		return false;
	}
	int item = GetEntPropEnt(client, Prop_Send, "m_hItem");
	if (item <= MaxClients || !IsValidEntity(item))
	{
		return false;
	}
	char cls[32];
	GetEntityClassname(item, cls, sizeof(cls));
	if (!StrEqual(cls, "item_teamflag"))
	{
		return false;
	}
	AcceptEntityInput(item, "ForceDrop");
	return true;
}

/** neutral-fight.sp Neutral_OnBlockedTouch: a robot server's legend touches no bomb, hatch or gate (resupply it may). */
bool MvmBoss_Blocks(int entity, int other)
{
	if (!g_bRobotServer || Legends_SlotOf(other) == -1)
	{
		return false;
	}
	char cls[32];
	GetEntityClassname(entity, cls, sizeof(cls));
	return !StrEqual(cls, "func_regenerate");
}

/** Robot servers: hits on the legend of `slot` deal all their damage (no hold to the cap, #1294). */
bool MvmBoss_FullHits(int slot)
{
	return g_bRobotServer && !g_bBossNeutral[slot];
}

/** Each power tick (unstick.sp Unstick_Tick): no bomb in hand, and the legend leaves once its wave has no robot left (true: it left). */
bool MvmBoss_Tick(int client, int slot)
{
	if (slot == -1 || !MvmBoss_FullHits(slot))
	{
		return false;
	}
	if (MvmBoss_DropBomb(client))
	{
		LogMessage("Legends: Legend %s %s (slot %d) dropped the bomb it held (#1294)", g_Boss[slot].numeral, g_Boss[slot].name, slot);
	}
	int left = Legends_IsMvM() && GameRules_GetRoundState() == RoundState_RoundRunning && !MvmBoss_BetweenWaves() ? MvmBoss_WaveLeft() : -1;
	int inWave = MvmBoss_LegendsInWave();
	if (left < 0 || left > inWave)
	{
		s_iMvmEmpty[slot] = 0;
		return false;
	}
	if (++s_iMvmEmpty[slot] < MVMBOSS_LEAVE_TICKS || g_iBossTicks[slot] < MVMBOSS_MIN_TICKS)
	{
		return false;
	}
	LogMessage("Legends: Legend %s %s (slot %d) left so the wave can end: wave robots left %d, legends on the wave bar %d (#1294)",
		g_Boss[slot].numeral, g_Boss[slot].name, slot, left, inWave);
	Fight_Despawn(slot, "leaves with the last of the wave");
	return true;
}

/** Legends out whose icon stayed on the wave bar. */
static int MvmBoss_LegendsInWave()
{
	int count = 0;
	for (int slot = 0; slot < MAX_LEGENDS_ACTIVE; slot++)
	{
		if (g_iBoss[slot] != 0 && s_bMvmInWave[slot])
		{
			count++;
		}
	}
	return count;
}

static int MvmBoss_Resource()
{
	int resource = FindEntityByClassname(-1, "tf_objective_resource");
	return resource != -1 && HasEntProp(resource, Prop_Send, "m_nMannVsMachineWaveClassCounts") ? resource : -1;
}

static bool MvmBoss_BetweenWaves()
{
	int resource = MvmBoss_Resource();
	return resource == -1 || !HasEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves")
		|| GetEntProp(resource, Prop_Send, "m_bMannVsMachineBetweenWaves") != 0;
}

/** The wave bar property `prop` of half `half` (0 the first 12 entries, 1 the next). */
static void MvmBoss_Prop(const char[] prop, int half, char[] out, int maxlen)
{
	FormatEx(out, maxlen, "%s%s", prop, half == 0 ? "" : "2");
}

/** Robots the wave still needs killed: normal and giant entries of the wave bar (no support). -1 without a wave bar. */
static int MvmBoss_WaveLeft()
{
	int resource = MvmBoss_Resource();
	if (resource == -1)
	{
		return -1;
	}
	int left = 0;
	char counts[48], flags[48];
	for (int half = 0; half < 2; half++)
	{
		MvmBoss_Prop("m_nMannVsMachineWaveClassCounts", half, counts, sizeof(counts));
		MvmBoss_Prop("m_nMannVsMachineWaveClassFlags", half, flags, sizeof(flags));
		if (!HasEntProp(resource, Prop_Send, counts) || !HasEntProp(resource, Prop_Send, flags))
		{
			continue;
		}
		int size = GetEntPropArraySize(resource, Prop_Send, counts);
		for (int i = 0; i < size; i++)
		{
			int flag = GetEntProp(resource, Prop_Send, flags, 4, i);
			if ((flag & MVMBOSS_FLAG_NORMAL) != 0 || ((flag & MVMBOSS_FLAG_MINIBOSS) != 0 && (flag & MVMBOSS_FLAG_SUPPORT) == 0))
			{
				left += GetEntProp(resource, Prop_Send, counts, 4, i);
			}
		}
	}
	return left;
}

/** One robot of `icon` off the wave bar, as TF2 takes a dead robot off (the first entry of that icon with `flag`). */
static void MvmBoss_Uncount(const char[] icon, int flag)
{
	int resource = MvmBoss_Resource();
	if (resource == -1)
	{
		return;
	}
	char names[48], counts[48], flags[48], active[48], name[64];
	for (int half = 0; half < 2; half++)
	{
		MvmBoss_Prop("m_iszMannVsMachineWaveClassNames", half, names, sizeof(names));
		MvmBoss_Prop("m_nMannVsMachineWaveClassCounts", half, counts, sizeof(counts));
		MvmBoss_Prop("m_nMannVsMachineWaveClassFlags", half, flags, sizeof(flags));
		MvmBoss_Prop("m_bMannVsMachineWaveClassActive", half, active, sizeof(active));
		if (!HasEntProp(resource, Prop_Send, counts) || !HasEntProp(resource, Prop_Send, flags) || !HasEntProp(resource, Prop_Data, names))
		{
			continue;
		}
		int size = GetEntPropArraySize(resource, Prop_Send, counts);
		for (int i = 0; i < size; i++)
		{
			GetEntPropString(resource, Prop_Data, names, name, sizeof(name), i);
			if (!StrEqual(name, icon) || (GetEntProp(resource, Prop_Send, flags, 4, i) & flag) == 0)
			{
				continue;
			}
			int count = GetEntProp(resource, Prop_Send, counts, 4, i) - 1;
			if (count <= 0)
			{
				count = 0;
				if (HasEntProp(resource, Prop_Send, active))
				{
					SetEntProp(resource, Prop_Send, active, 0, 4, i);
				}
			}
			SetEntProp(resource, Prop_Send, counts, count, 4, i);
			return;
		}
	}
}
