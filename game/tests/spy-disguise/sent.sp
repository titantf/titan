// spy-disguise-test.sp: what the engine sends to whom, and the verdict on it.

/* ------------------------------ the snapshots ------------------------------ */

void HookTransmit()
{
	GameData conf = new GameData("spy-disguise-test");
	StartPrepSDKCall(SDKCall_Static);
	PrepSDKCall_SetFromConf(conf, SDKConf_Signature, "CreateInterface");
	PrepSDKCall_AddParameter(SDKType_String, SDKPass_Pointer);
	PrepSDKCall_AddParameter(SDKType_PlainOldData, SDKPass_Plain);
	PrepSDKCall_SetReturnInfo(SDKType_PlainOldData, SDKPass_Plain);
	Handle call = EndPrepSDKCall();
	delete conf;
	if (call == null)
	{
		SetFailState("DSG no CreateInterface");
	}
	Address ents = SDKCall(call, "ServerGameEnts001", 0);
	delete call;
	if (ents == Address_Null)
	{
		SetFailState("DSG no ServerGameEnts001");
	}
	g_hTransmit = new DynamicHook(7, HookType_Raw, ReturnType_Void, ThisPointer_Ignore);
	g_hTransmit.AddParam(HookParamType_Int);
	g_hTransmit.AddParam(HookParamType_Int);
	g_hTransmit.AddParam(HookParamType_Int);
	g_hTransmit.HookRaw(Hook_Post, ents, Transmit_Post);
}

/** CCheckTransmitInfo: the client's edict at 0, then the PVS (8192 bytes, its size), then the bits of what is sent. */
MRESReturn Transmit_Post(DHookParam params)
{
	Address info = view_as<Address>(params.Get(1));
	Address edict = view_as<Address>(LoadFromAddress(info, NumberType_Int32));
	Address entity = view_as<Address>(LoadFromAddress(edict + view_as<Address>(12), NumberType_Int32));
	for (int who = 0; who < Who_Count; who++)
	{
		if (!Here(who) || GetEntityAddress(g_iBot[who]) != entity)
		{
			continue;
		}
		Address bits = view_as<Address>(LoadFromAddress(info + view_as<Address>(8200), NumberType_Int32));
		for (int i = 0; i < BITS; i++)
		{
			g_iBits[who][i] = LoadFromAddress(bits + view_as<Address>(i * 4), NumberType_Int32);
		}
		g_bSnap[who] = true;
		g_bWas[who] = Here(Who_Spy) && TF2_IsPlayerInCondition(g_iBot[Who_Spy], TFCond_Disguised);
		if (g_bWas[who] != g_bLast)
		{
			g_bLast = g_bWas[who];
			g_iSwitch = GetGameTickCount();
		}
		g_iSince[who] = GetGameTickCount() - g_iSwitch;
		break;
	}
	return MRES_Ignored;
}

bool InSnapshot(int who, int entity)
{
	return entity > 0 && entity < 2048 && (g_iBits[who][entity >> 5] & (1 << (entity & 31))) != 0;
}

/** The parts of the Spy's look that exist now go on the list, then the last snapshots are read. */
public void OnGameFrame()
{
	if (!Here(Who_Spy))
	{
		return;
	}
	for (int i = g_hParts.Length - 1; i >= 0; i--)
	{
		int entity = EntRefToEntIndex(g_hParts.Get(i, Part::ref));
		if (entity <= MaxClients)
		{
			g_hParts.Erase(i);
		}
		else if (Ended(entity))
		{
			g_hParts.Set(i, true, Part::ended);
		}
	}
	for (int plugin = 0; plugin < PLUGINS; plugin++)
	{
		int own[PARTS], enemy[PARTS], friends[PARTS];
		Function read = Find(plugin, "Test_Parts");
		if (read == INVALID_FUNCTION)
		{
			continue;
		}
		Call_StartFunction(PluginOf(plugin), read);
		Call_PushCell(g_iBot[Who_Spy]);
		Call_PushArrayEx(own, PARTS, SM_PARAM_COPYBACK);
		Call_PushArrayEx(enemy, PARTS, SM_PARAM_COPYBACK);
		Call_PushArrayEx(friends, PARTS, SM_PARAM_COPYBACK);
		Call_Finish();
		for (int part = 0; part < PARTS; part++)
		{
			Know(own[part], Kind_Own, plugin, part);
			Know(enemy[part], Kind_Enemy, plugin, part);
			Know(friends[part], Kind_Friends, plugin, part);
		}
	}
	for (int who = 0; who < Who_Count; who++)
	{
		if (g_bSnap[who])
		{
			g_bSnap[who] = false;
			Read(who);
		}
	}
}

void Know(int ref, int kind, int plugin, int part)
{
	if (ref >= 0 || ref == INVALID_ENT_REFERENCE || EntRefToEntIndex(ref) <= MaxClients)
	{
		return;
	}
	Part known;
	for (int i = 0; i < g_hParts.Length; i++)
	{
		g_hParts.GetArray(i, known);
		if (known.ref == ref)
		{
			return;
		}
	}
	known.ref = ref;
	known.kind = kind;
	known.plugin = plugin;
	known.part = part < 7 ? part : 6;
	known.ended = false;
	g_hParts.PushArray(known);
}

void Read(int who)
{
	if (!InSnapshot(who, g_iBot[who]))
	{
		Bad("a snapshot of %s without themselves: the offsets are wrong", g_sWho[who]);
		return;
	}
	g_iSnaps[who]++;
	bool enemySide = who == Who_Target || who == Who_Enemy;
	Part part;
	for (int i = 0; i < g_hParts.Length; i++)
	{
		g_hParts.GetArray(i, part);
		int entity = EntRefToEntIndex(part.ref);
		if (!InSnapshot(who, entity))
		{
			continue;
		}
		char name[64];
		FormatEx(name, sizeof(name), "%s %s", g_sPlugins[part.plugin], g_sParts[part.plugin][part.part]);
		if (part.ended || Ended(entity))
		{
			// The game takes the name away when the effect is removed, one tick before the entity goes.
			if (!Ended(entity) && g_hTold.SetValue("removed", 1, false))
			{
				LogMessage("DSG info %s had just been removed when this snapshot was read", name);
			}
			continue;
		}
		g_iSent[who][part.kind][part.plugin][part.part]++;
		if (part.kind == Kind_Own && (g_bNothing || g_bWas[who]) && Undrawn(entity))
		{
			if (g_hTold.SetValue(name, 1, false))
			{
				LogMessage("DSG info the Spy's own %s is there, switched off", name);
			}
			continue;
		}
		if (g_bNothing)
		{
			Bad("%s is sent to %s while the Spy is hidden", name, g_sWho[who]);
		}
		else if (part.kind == Kind_Own)
		{
			if (g_bWas[who] && !Edge(who, name))
			{
				Bad("the Spy's own %s is sent to %s in the disguise", name, g_sWho[who]);
			}
		}
		else if (!g_bWas[who])
		{
			if (!Edge(who, name))
			{
				Bad("the copied %s is sent to %s without a disguise", name, g_sWho[who]);
			}
		}
		else if (part.kind == Kind_Friends)
		{
			if (enemySide)
			{
				Bad("the %s for friends is sent to %s", name, g_sWho[who]);
			}
		}
		else if (!enemySide && !IsDisguiseWearable(entity)) // TF2 itself draws those for the enemies only
		{
			Bad("the copied %s is sent to %s", name, g_sWho[who]);
		}
	}
}

/**
 * The game changes the condition and tells the plugins a moment later, so the snapshot in between still has the look
 * from before. Those are counted, not wrong; a look that stays for more than EDGE ticks is.
 */
bool Edge(int who, const char[] name)
{
	if (g_iSince[who] > EDGE)
	{
		return false;
	}
	g_iEdges++;
	char text[96];
	FormatEx(text, sizeof(text), "edge %s %s", name, g_sWho[who]);
	if (g_hTold.SetValue(text, 1, false))
	{
		LogMessage("DSG info %s still sent to %s, %d ticks after the switch %s a disguise", name, g_sWho[who], g_iSince[who], g_bWas[who] ? "to" : "from");
	}
	return true;
}

/** An effect in the second half of its end (titan/effect-end.inc): it is sent stopped to everybody, so its sparks go. */
bool Ended(int entity)
{
	char name[32];
	GetEntPropString(entity, Prop_Data, "m_iName", name, sizeof(name));
	return StrEqual(name, EFFECT_END_NAME) && GetEntProp(entity, Prop_Send, "m_bActive") == 0;
}

/** A light that is off, or an entity that no client draws. */
bool Undrawn(int entity)
{
	return (HasEntProp(entity, Prop_Send, "m_fEffects") && (GetEntProp(entity, Prop_Send, "m_fEffects") & 32) != 0)
		|| (HasEntProp(entity, Prop_Data, "m_On") && GetEntProp(entity, Prop_Data, "m_On", 1) == 0);
}

bool IsDisguiseWearable(int entity)
{
	return HasEntProp(entity, Prop_Send, "m_bDisguiseWearable") && GetEntProp(entity, Prop_Send, "m_bDisguiseWearable") != 0;
}

/** Each kind of mistake is told once per watch, with the number of ticks since the disguise changed. */
void Bad(const char[] format, any ...)
{
	char text[192];
	VFormat(text, sizeof(text), format, 2);
	g_iBad++;
	if (g_hTold.SetValue(text, 1, false))
	{
		LogMessage("DSG FAIL %s (%d ticks after the last change)", text, GetGameTickCount() - g_iChanged);
	}
}

void Judge(bool good, const char[] format, any ...)
{
	char text[256];
	VFormat(text, sizeof(text), format, 3);
	LogMessage("DSG %s %s", good ? "ok" : "FAIL", text);
}

public void TF2_OnConditionAdded(int client, TFCond condition)
{
	if (client == g_iBot[Who_Spy] && condition == TFCond_Disguised)
	{
		g_iChanged = GetGameTickCount();
		LogMessage("DSG disguised, class %d, target %d", GetEntProp(client, Prop_Send, "m_nDisguiseClass"), GetEntPropEnt(client, Prop_Send, "m_hDisguiseTarget"));
	}
}

public void TF2_OnConditionRemoved(int client, TFCond condition)
{
	if (client == g_iBot[Who_Spy] && condition == TFCond_Disguised)
	{
		g_iChanged = GetGameTickCount();
	}
}

/** dsg_watch [hidden]: count from here on. */
Action Command_Watch(int args)
{
	g_bNothing = args > 0;
	g_iBad = 0;
	g_iEdges = 0;
	g_hTold.Clear();
	for (int who = 0; who < Who_Count; who++)
	{
		g_iSnaps[who] = 0;
		g_bSnap[who] = false;
		for (int kind = 0; kind < 3; kind++)
		{
			for (int plugin = 0; plugin < PLUGINS; plugin++)
			{
				for (int part = 0; part < 7; part++)
				{
					g_iSent[who][kind][plugin][part] = 0;
				}
			}
		}
	}
	return Plugin_Handled;
}

/**
 * dsg_judge own|copy|nothing|clean <name> [parts that are not there]: what was sent since dsg_watch.
 * own: the Spy's own look reached the enemy and the friend. copy: the target's look reached the enemy.
 * nothing: no part reached anyone. clean: only that no snapshot was wrong.
 */
Action Command_Judge(int args)
{
	char what[16], name[64], without[128];
	GetCmdArg(1, what, sizeof(what));
	GetCmdArg(2, name, sizeof(name));
	GetCmdArg(3, without, sizeof(without));
	Judge(g_iSnaps[Who_Enemy] > 20 && g_iSnaps[Who_Friend] > 20 && g_iSnaps[Who_Spy] > 20, "%s: %d snapshots of the enemy, %d of the friend, %d of the Spy",
		name, g_iSnaps[Who_Enemy], g_iSnaps[Who_Friend], g_iSnaps[Who_Spy]);
	Judge(g_iBad == 0, "%s: %d wrong", name, g_iBad);
	if (g_iEdges > 0)
	{
		LogMessage("DSG info %s: %d parts of the look before, within %d ticks of the switch", name, g_iEdges, EDGE);
	}
	int kind = StrEqual(what, "own") ? Kind_Own : Kind_Enemy;
	bool must = StrEqual(what, "own") || StrEqual(what, "copy");
	for (int plugin = 0; plugin < PLUGINS && must; plugin++)
	{
		for (int part = 0; part < 7; part++)
		{
			// The sixth lost trail is the special one, the statue is the Golden skin, the last letters are the end of the title.
			if (g_sParts[plugin][part][0] == '\0' || StrContains(without, g_sParts[plugin][part]) != -1)
			{
				continue;
			}
			int enemy = g_iSent[Who_Enemy][kind][plugin][part], ally = g_iSent[Who_Friend][kind][plugin][part];
			if (kind == Kind_Own)
			{
				Judge(enemy > 0 && ally > 0, "%s: own %s to the enemy %d times, to the friend %d", name, g_sParts[plugin][part], enemy, ally);
			}
			else
			{
				Judge(enemy > 0, "%s: copied %s to the enemy %d times, to the friend %d, to the Spy %d", name, g_sParts[plugin][part], enemy, ally,
					g_iSent[Who_Spy][kind][plugin][part]);
			}
		}
	}
	if (kind == Kind_Enemy && must)
	{
		LogMessage("DSG info %s: the Spy's own body to the friend %d times, to the Spy %d", name, g_iSent[Who_Friend][Kind_Friends][4][1], g_iSent[Who_Spy][Kind_Friends][4][1]);
	}
	char text[64];
	Function read = Find(0, "Test_Text");
	Call_StartFunction(PluginOf(0), read);
	Call_PushCell(g_iBot[Who_Spy]);
	Call_PushStringEx(text, sizeof(text), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
	Call_PushCell(sizeof(text));
	Call_Finish();
	LogMessage("DSG info %s: the title over the Spy says \"%s\"", name, text);
	g_bNothing = false;
	return Plugin_Handled;
}
