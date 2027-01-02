// pets_tf2: a pet that stands still on the map and belongs to no player there: a stray (stray-look.sp, #3610) and the
// pet of the stadium's holder (stadium-pet.sp, #6994). Both make the entity with NewPet, which has no collision.

/** Its skin, size and dye. `size` is times the size of its species. */
void Stand_Look(int pet, int type, int skin, float size, bool dyed, const int colour[3])
{
	Parts_Skin(pet, type, skin);
	float scale = Stand_Scale(type, size);
	if (g_Pet[type].lift < 0.0) // its origin is under the floor (LowOrigin in pet.sp, #1865)
	{
		char value[16];
		FormatEx(value, sizeof value, "%.3f 0", Pet_Drawn(type, scale));
		SetVariantString(value);
		AcceptEntityInput(pet, "SetModelScale");
	}
	SetEntPropFloat(pet, Prop_Send, "m_flModelScale", Pet_Drawn(type, scale));
	SetEntityRenderMode(pet, RENDER_TRANSADD);
	if (dyed && g_Pet[type].canBeColored)
		SetEntityRenderColor(pet, colour[0], colour[1], colour[2], 255);
	Motion_Poses(pet);
}

static float Stand_Scale(int type, float size)
{
	return size * (g_Pet[type].modelScale > 0.0 ? g_Pet[type].modelScale : 1.0);
}

/** Puts it on the floor at `at`, its front to `yaw`; `feet`: where its feet are, or its origin for a model without "feet". */
void Stand_Place(int pet, int type, const float at[3], float yaw, float size, float feet[3])
{
	float ang[3], pos[3], ahead[3], right[3], up[3], scale = Stand_Scale(type, size);
	ang[1] = yaw - g_Pet[type].turn;
	feet = at;
	if (g_Pet[type].height == HEIGHT_CUSTOM) // it flies, or comes down while it rests
		feet[2] += g_Pet[type].heightRest >= 0.0 ? g_Pet[type].heightRest : float(g_Pet[type].heightCustom);
	feet[2] += g_Pet[type].lift * size;
	pos = feet;
	if (g_Pet[type].hasFeet) // as FeetTo (pet.sp)
	{
		GetAngleVectors(ang, ahead, right, up);
		for (int i = 0; i < 3; i++)
			pos[i] -= (ahead[i] * g_Pet[type].feet[0] - right[i] * g_Pet[type].feet[1] + up[i] * g_Pet[type].feet[2]) * scale;
	}
	TeleportEntity(pet, pos, ang, NULL_VECTOR);
	Stand_Play(pet, g_Pet[type].animIdle);
}

void Stand_Play(int pet, const char[] anim)
{
	if (anim[0] == '\0')
		return;
	SetVariantString(anim);
	AcceptEntityInput(pet, "SetAnimation");
}

/** Its animation is over and does not start again by itself. */
bool Stand_IsDone(int pet)
{
	return GetEntProp(pet, Prop_Data, "m_bSequenceFinished") && !GetEntProp(pet, Prop_Data, "m_bSequenceLoops");
}
