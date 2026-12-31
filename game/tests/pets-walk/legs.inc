// Part of pets-walk-test.sp: does a pet look as if it walks (titantf/titan#2011)? Every pet of pets.cfg goes once over
// a flat floor to its owner. While it goes, its bones are measured: the most that the distance between two of them
// changes, so a model that is only carried along has 0, whatever its animation is called. Also how high it goes over the
// floor and how far it tilts, for a pet that moves by code ("motion"), and the run pose of the mercenaries and robots.

/** pw_legs <0 small, 1 normal, 2 big>: every pet goes over a flat floor. */
Action Command_Legs(int args)
{
	g_iLegsSize = GetCmdArgInt(1);
	Flats();
	Function count = Pets("Test_Count");
	if (g_hFlats.Length == 0 || count == INVALID_FUNCTION || g_bRuns)
	{
		LogMessage("PW legs cannot run: %d flat places", g_hFlats.Length);
		return Plugin_Handled;
	}
	int pets;
	Call_StartFunction(FindPluginByFile(PETS), count);
	Call_Finish(pets);
	g_hLegs.Clear();
	for (int type = 1; type <= pets; type++)
	{
		int job[2];
		job[0] = type;
		g_hLegs.PushArray(job);
	}
	LogMessage("PW legs on %d flat places, %d pets", g_hFlats.Length, pets);
	SetVariantString("::PwStart<-function(e,n){e.ValidateScriptScope();local s=e.GetScriptScope();s.pwn<-n;s.pwlo<-{};s.pwhi<-{};s.pwbig<-0.0};"
		... "::PwBones<-function(e){local s=e.GetScriptScope();local n=s.pwn;local b=[];for(local i=0;i<n;i++)b.push(e.GetBoneOrigin(i));"
		... "for(local k=0;k<3;k++)for(local i=0;i<n;i++){local j=k==0?0:(k==1?n-1:(i+n/2)%n);local d=(b[i]-b[j]).Length();local y=k*1000+i;"
		... "if(!(y in s.pwlo)){s.pwlo[y]<-d;s.pwhi[y]<-d};if(d<s.pwlo[y])s.pwlo[y]=d;if(d>s.pwhi[y])s.pwhi[y]=d;if(d>s.pwbig)s.pwbig=d}};"
		... "::PwEnd<-function(e){local s=e.GetScriptScope();local m=0.0;foreach(k,v in s.pwlo)if(s.pwhi[k]-v>m)m=s.pwhi[k]-v;"
		... "e.KeyValueFromString(\"targetname\",m+\" \"+s.pwbig+\" \"+e.GetSequenceName(e.GetSequence()))}");
	AcceptEntityInput(0, "RunScriptCode");
	StopClock();
	g_bLegs = true;
	for (int client = 1; client <= MaxClients; client++)
	{
		g_Leg[client].step = Legs_None;
		if (IsClientInGame(client) && IsFakeClient(client) && GetClientTeam(client) == 2)
		{
			Legs_Next(client);
		}
	}
	return Plugin_Handled;
}

/** Level, clear floors for a pet to go over, from the places for a jump. */
void Flats()
{
	g_hFlats.Clear();
	for (int i = 0; i < g_hSpots.Length; i++)
	{
		float from[3], start, best[3], most = 0.0;
		g_hSpots.GetArray(i, from);
		if (!Floor(from, start))
		{
			continue;
		}
		for (int way = 0; way < 16; way++)
		{
			float at[3], end[3], length = 0.0;
			for (float far = 20.0; far <= FLAT_LONG; far += 20.0)
			{
				float floor;
				at[0] = from[0] + far * Cosine(FLOAT_PI * way / 8.0);
				at[1] = from[1] + far * Sine(FLOAT_PI * way / 8.0);
				at[2] = from[2];
				if (!Floor(at, floor) || FloatAbs(floor - start) > 1.0 || !Clear(from, at) || TheNavMesh.GetNavArea(at, 50.0) == NULL_AREA)
				{
					break;
				}
				if (Fits(at))
				{
					end = at;
					length = far;
				}
			}
			if (length > most)
			{
				most = length;
				best = end;
			}
		}
		if (most >= FLAT_LEAST)
		{
			float flat[6];
			for (int k = 0; k < 3; k++)
			{
				flat[k] = from[k];
				flat[k + 3] = best[k];
			}
			g_hFlats.PushArray(flat);
		}
	}
}

/** The next pet for this bot; the last bot that has none ends it. */
void Legs_Next(int client)
{
	Leg fresh;
	g_Leg[client] = fresh;
	while (g_hLegs.Length > 0)
	{
		int job[2];
		g_hLegs.GetArray(0, job);
		g_hLegs.Erase(0);
		fresh.type = job[0];
		fresh.tries = job[1];
		float flat[6], from[3];
		g_hFlats.GetArray((job[0] + job[1]) % g_hFlats.Length, flat);
		for (int k = 0; k < 3; k++)
		{
			from[k] = flat[k];
			fresh.goal[k] = flat[k + 3];
		}
		from[2] += 3.0;
		fresh.goal[2] += 3.0;
		Soldier(client);
		TeleportEntity(client, from, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		bool has;
		Call_StartFunction(FindPluginByFile(PETS), Pets("Test_One"));
		Call_PushCell(client);
		Call_PushCell(fresh.type);
		Call_PushCell(g_iLegsSize);
		Call_Finish(has);
		if (!has)
		{
			LogMessage("PW FAIL %s: the server does not have pet %d", g_sBuild, fresh.type);
			continue;
		}
		fresh.step = Legs_Settle;
		fresh.since = GetGameTime();
		fresh.pose = 1.0;
		fresh.low = 99999.0;
		fresh.high = -99999.0;
		fresh.tilt = { 999.0, -999.0, 999.0, -999.0 };
		g_Leg[client] = fresh;
		return;
	}
	Call_Pet(client, -1);
	for (int i = 1; i <= MaxClients; i++)
	{
		if (g_Leg[i].step != Legs_None)
		{
			return;
		}
	}
	if (g_bLegs)
	{
		g_bLegs = false;
		LogMessage("PW legs done %s", g_sBuild);
	}
}

void Legs_Frame()
{
	if (!g_bLegs)
	{
		return;
	}
	for (int client = 1; client <= MaxClients; client++)
	{
		if (g_Leg[client].step == Legs_None || !IsClientInGame(client))
		{
			continue;
		}
		float least;
		int pet = Where(client, least);
		if (!IsPlayerAlive(client) || (pet <= MaxClients && GetGameTime() - g_Leg[client].since > 0.5))
		{
			if (!IsPlayerAlive(client))
			{
				TF2_RespawnPlayer(client);
			}
			Legs_Again(client, "no pet");
			continue;
		}
		if (pet > MaxClients)
		{
			Legs_Watch(client, pet);
		}
	}
}

/** It did not get to go: later once more, at another place. */
void Legs_Again(int client, const char[] why)
{
	int job[2];
	job[0] = g_Leg[client].type;
	job[1] = g_Leg[client].tries + 1;
	if (job[1] < LEGS_TRIES)
	{
		g_hLegs.PushArray(job);
	}
	else
	{
		LogMessage("PW FAIL %s: pet %d was not measured on a flat floor: %s", g_sBuild, job[0], why);
	}
	Legs_Next(client);
}

void Script(int pet, const char[] code)
{
	SetVariantString(code);
	AcceptEntityInput(pet, "RunScriptCode");
}

/** The answer of a script that writes it in the entity's name. */
void Answer(int pet, const char[] code, char[] answer, int maxlength)
{
	DispatchKeyValue(pet, "targetname", "");
	Script(pet, code);
	GetEntPropString(pet, Prop_Data, "m_iName", answer, maxlength);
	DispatchKeyValue(pet, "targetname", "tf2_pet");
}

/** The number of bones of the model, from its file; 0 = it cannot be read. `seen`: those that the server knows. */
int Bones(int type, int &seen)
{
	char model[PLATFORM_MAX_PATH];
	Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Model"));
	Call_PushCell(type);
	Call_PushStringEx(model, sizeof(model), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
	Call_PushCell(sizeof(model));
	Call_Finish();
	File file = OpenFile(model, "rb", true);
	if (file == null)
	{
		return 0;
	}
	int bones = 0;
	if (!file.Seek(156, SEEK_SET) || !file.ReadInt32(bones) || bones < 0 || bones > 128) // studiohdr_t.numbones
	{
		bones = 0;
	}
	int first, flags;
	seen = 0;
	if (file.ReadInt32(first)) // boneindex
	{
		for (int i = 0; i < bones; i++)
		{
			if (file.Seek(first + 216 * i + 160, SEEK_SET) && file.ReadInt32(flags) && (flags & 0x300) != 0) // BONE_USED_BY_HITBOX, _ATTACHMENT
			{
				seen++;
			}
		}
	}
	delete file;
	return bones;
}

void Legs_Watch(int client, int pet)
{
	Leg leg;
	leg = g_Leg[client];
	float now = GetGameTime(), tick = GetTickInterval(), pos[3], ang[3];
	GetEntPropVector(pet, Prop_Data, "m_vecOrigin", pos);
	GetEntPropVector(pet, Prop_Data, "m_angRotation", ang);
	float cycle = GetEntPropFloat(pet, Prop_Data, "m_flCycle");
	int sequence = GetEntProp(pet, Prop_Send, "m_nSequence");
	if (leg.step == Legs_Settle)
	{
		// A very big pet still goes round its owner then: one who is moved meanwhile turns it back, and that is no fault of it.
		int unused;
		float none;
		if (now - leg.since < SETTLE || (now - leg.since < PATIENCE && Legs_State(client, unused, none) == 2))
		{
			return;
		}
		char code[64], answer[64];
		int bones = Bones(leg.type, leg.seen);
		if (bones == 0)
		{
			LogMessage("PW FAIL %s: the bones of pet %d cannot be counted", g_sBuild, leg.type);
			Legs_Next(client);
			return;
		}
		FormatEx(code, sizeof(code), "::PwStart(self,%d)", bones);
		Script(pet, code);
		Answer(pet, "self.KeyValueFromString(\"targetname\",\"\"+self.LookupPoseParameter(\"move_x\"))", answer, sizeof(answer));
		leg.poseAt = StringToInt(answer);
		leg.step = Legs_Go;
		leg.since = now;
		leg.stood = now;
		leg.last = pos;
		leg.pitch = ang[0];
		leg.cycleAt = cycle;
		leg.sequence = sequence;
		TeleportEntity(client, leg.goal, NULL_VECTOR, view_as<float>({ 0.0, 0.0, 0.0 }));
		Bare(client, pet, pos, ang);
		Calm_Start(client, pos);
		g_Leg[client] = leg;
		return;
	}
	float step[2];
	step[0] = pos[0] - leg.last[0];
	step[1] = pos[1] - leg.last[1];
	float moved = SquareRoot(step[0] * step[0] + step[1] * step[1]);
	if (GetVectorDistance(pos, leg.last) > 100.0)
	{
		Legs_Again(client, "it was put next to its owner");
		return;
	}
	leg.last = pos;
	if (moved > 60.0 * tick)
	{
		leg.stood = now;
	}
	float bare[3], turned[3];
	Bare(client, pet, bare, turned);
	Calm_Look(client, bare);
	int motion;
	float pace;
	int state = Legs_State(client, motion, pace);
	// The walking NPC moves on some ticks only: it goes until it has not moved for a while.
	if (leg.step == Legs_Go && now - leg.stood < 0.1 && state == 2)
	{
		leg.ticks++;
		char name[32];
		GetEntityClassname(pet, name, sizeof(name));
		leg.walked += StrEqual(name, "titan_pet") ? 1 : 0;
		leg.speed += moved / tick;
		// The NPC moves on some ticks only, so its speed is the mean of about a tenth of a second.
		leg.going += (moved / tick - leg.going) * (leg.ticks == 1 ? 1.0 : tick / 0.1);
		float fits = pace > 0.0 ? leg.going / pace : 1.0;
		leg.fits += fits < 0.5 ? 0.5 : (fits > 1.8 ? 1.8 : fits);
		leg.rate += GetEntPropFloat(pet, Prop_Send, "m_flPlaybackRate");
		if (sequence == leg.sequence)
		{
			float part = cycle - leg.cycleAt;
			leg.cycle += part < -0.5 ? part + 1.0 : (part > 0.0 ? part : 0.0);
		}
		if (leg.poseAt >= 0)
		{
			float pose = GetEntPropFloat(pet, Prop_Send, "m_flPoseParameter", leg.poseAt);
			leg.pose = pose < leg.pose ? pose : leg.pose;
		}
		float floor;
		if (Floor(pos, floor) || Floor(leg.goal, floor))
		{
			float over = pos[2] - floor;
			leg.low = over < leg.low ? over : leg.low;
			leg.high = over > leg.high ? over : leg.high;
			// Even steps: it goes up, odd ones: down. Leaning into a turn tilts a pet, but does not lift it.
			bool up = leg.steps % 2 == 0;
			if (leg.ticks == 1 || (up ? over > leg.stepAt : over < leg.stepAt))
			{
				leg.stepAt = over;
			}
			else if (FloatAbs(over - leg.stepAt) >= LEGS_LIFT)
			{
				leg.stepAt = over;
				leg.steps++;
			}
		}
		float pitch = Turned(ang[0]), roll = Turned(ang[2]);
		leg.tilt[0] = pitch < leg.tilt[0] ? pitch : leg.tilt[0];
		leg.tilt[1] = pitch > leg.tilt[1] ? pitch : leg.tilt[1];
		leg.tilt[2] = roll < leg.tilt[2] ? roll : leg.tilt[2];
		leg.tilt[3] = roll > leg.tilt[3] ? roll : leg.tilt[3];
		leg.rolled += FloatAbs(Turned(ang[0] - leg.pitch));
		if (GetGameTickCount() >= leg.until)
		{
			leg.until = GetGameTickCount() + LEGS_BONES;
			leg.looks++;
			Script(pet, "::PwBones(self)");
		}
	}
	leg.pitch = ang[0];
	leg.cycleAt = cycle;
	leg.sequence = sequence;
	g_Leg[client] = leg;
	if (now - leg.since > PATIENCE)
	{
		Legs_Again(client, "it did not come to rest");
	}
	else if (now - leg.stood > LEGS_REST)
	{
		if (leg.ticks < LEGS_TICKS)
		{
			Legs_Again(client, "it did not go");
			return;
		}
		Legs_Result(client, pet, state, motion, pace);
	}
}

/** What pets_tf2 says the pet does: 1 rests, 2 walks, 3 jumps. */
int Legs_State(int client, int &motion, float &pace)
{
	int state;
	Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Look"));
	Call_PushCell(client);
	Call_PushCellRef(motion);
	Call_PushFloatRef(pace);
	Call_Finish(state);
	return state;
}

void Legs_Result(int client, int pet, int state, int motion, float pace)
{
	Leg leg;
	leg = g_Leg[client];
	char name[64], answer[128], part[3][64];
	Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Name"));
	Call_PushCell(leg.type);
	Call_PushStringEx(name, sizeof(name), SM_PARAM_STRING_UTF8, SM_PARAM_COPYBACK);
	Call_PushCell(sizeof(name));
	Call_Finish();
	Answer(pet, "::PwEnd(self)", answer, sizeof(answer));
	if (ExplodeString(answer, " ", part, sizeof(part), sizeof(part[])) < 3 || leg.looks < 4)
	{
		LogMessage("PW FAIL %s: the bones of pet %d (%s) were not measured: %d looks, %s", g_sBuild, leg.type, name, leg.looks, answer);
		Legs_Next(client);
		return;
	}
	float ticks = float(leg.ticks);
	bool roams;
	Call_StartFunction(FindPluginByFile(PETS), Pets("Test_Roams"));
	Call_PushCell(leg.type);
	Call_Finish(roams);
	LogMessage("PW leg build=%s type=%d size=%d motion=%d bones=%.2f big=%.1f cycle=%.2f pose=%.2f speed=%.0f rate=%.2f fits=%.2f seen=%d roams=%d pace=%.0f height=%.1f low=%.1f pitch=%.1f roll=%.1f rolled=%.0f steps=%d rests=%d walked=%.2f ticks=%d tries=%d starts=%d backs=%d name=%s",
		g_sBuild, leg.type, g_iLegsSize, motion, StringToFloat(part[0]), StringToFloat(part[1]), leg.cycle, leg.poseAt >= 0 ? leg.pose : -1.0,
		leg.speed / ticks, leg.rate / ticks, leg.fits / ticks, leg.seen, roams, pace, leg.high - leg.low, leg.low, leg.tilt[1] - leg.tilt[0], leg.tilt[3] - leg.tilt[2],
		leg.rolled, leg.steps, state == 1 ? 1 : 0, float(leg.walked) / ticks, leg.ticks, leg.tries,
		g_Calm[client].starts, g_Calm[client].backs, name);
	Legs_Next(client);
}
