// titan-server: resized props do not freeze each round start (titantf/titan#5312).
//
// A prop that the mapper resized ("modelscale") gets a new collision shape each time it is made, which is at every round
// start. CPhysicsCollision::ConvexFromVerts builds the shape from its points, then builds it a second time from its
// faces (RebuildConvexFromPlanes) to drop spare points on flat faces. The second build takes eight times as long as the
// first: 169 ms of each round start on ctf_doublecross_snowy. The points come from a finished shape, which has no spare
// ones to drop, and the second build only rounds it: on large or complex props it is up to 0.09 units off the model's own
// shape, the first one 0.02 (tests/test-titan-server-resized.sp compares both with the model).
//
// ConvexFromVerts keeps the first shape when the second build gives nothing. So its call becomes "gives nothing":
//
//     push 0.01; push shape; push this; call RebuildConvexFromPlanes; add esp, 16; test eax, eax; je <keep the first>
//
// That code is changed only where all of it reads as above. After a TF2 update that changes it, nothing happens but a
// line in the log.

#define RESIZED_GAMEDATA "titan.resized"
#define RESIZED_VTABLE_CONVEXFROMVERTS 8 // the third function of IPhysicsCollision, after two destructors
#define RESIZED_LOOK 96                  // bytes of ConvexFromVerts that hold the call
#define RESIZED_CALL 5                   // bytes of the call

Address g_pResizedCall = Address_Null;
int g_iResizedWas[RESIZED_CALL];

void Resized_Init()
{
	if (!Resized_Find())
	{
		LogMessage("Resized props: the second build of their shape was not found (gamedata/%s.txt), maps with many of them freeze at round starts (#5312)", RESIZED_GAMEDATA);
		return;
	}
	Resized_BuildTwice(false);
	LogMessage("Resized props: their shape is built once (#5312)");
}

void Resized_OnPluginEnd()
{
	Resized_BuildTwice(true);
}

/** Changes the call to "gives nothing" (xor eax, eax and three empty bytes), or puts it back. */
void Resized_BuildTwice(bool twice)
{
	static const int nothing[RESIZED_CALL] = { 0x31, 0xC0, 0x90, 0x90, 0x90 };
	if (g_pResizedCall == Address_Null)
	{
		return;
	}
	for (int i = 0; i < RESIZED_CALL; i++)
	{
		StoreToAddress(g_pResizedCall + view_as<Address>(i), twice ? g_iResizedWas[i] : nothing[i], NumberType_Int8);
	}
}

static bool Resized_Find()
{
	char path[PLATFORM_MAX_PATH];
	BuildPath(Path_SM, path, sizeof(path), "gamedata/%s.txt", RESIZED_GAMEDATA);
	if (!FileExists(path)) // else SourceMod logs an error of its own
	{
		return false;
	}
	GameData conf = new GameData(RESIZED_GAMEDATA);
	if (conf == null)
	{
		return false;
	}
	Address at = conf.GetMemSig("physcollision");
	delete conf;
	for (int i = 0; i < 2 && at != Address_Null; i++) // the pointer, then the object's list of functions
	{
		at = LoadFromAddress(at, NumberType_Int32);
	}
	if (at == Address_Null)
	{
		return false;
	}
	at = LoadFromAddress(at + view_as<Address>(RESIZED_VTABLE_CONVEXFROMVERTS), NumberType_Int32);
	int code[RESIZED_LOOK];
	for (int i = 0; i < RESIZED_LOOK; i++)
	{
		code[i] = LoadFromAddress(at + view_as<Address>(i), NumberType_Int8) & 0xFF;
	}
	int call = Resized_FindCall(code, RESIZED_LOOK);
	if (call == -1)
	{
		return false;
	}
	for (int i = 0; i < RESIZED_CALL; i++)
	{
		g_iResizedWas[i] = code[call + i];
	}
	g_pResizedCall = at + view_as<Address>(call);
	return true;
}

/** Where the call of the second build starts in `code`, -1 when the code is not as at the top of this file. */
int Resized_FindCall(const int[] code, int length)
{
	static const int before[] = { 0x68, 0x0A, 0xD7, 0x23, 0x3C }; // push 0.01
	static const int after[] = { 0x83, 0xC4, 0x10, 0x85, 0xC0, 0x74 }; // add esp, 16; test eax, eax; je
	for (int i = 0; i < length - 32; i++)
	{
		if (!Resized_Same(code, i, before, sizeof(before)))
		{
			continue;
		}
		for (int call = i + sizeof(before); call < i + 16; call++)
		{
			if (code[call] == 0xE8 && Resized_Same(code, call + RESIZED_CALL, after, sizeof(after)))
			{
				return call;
			}
		}
	}
	return -1;
}

static bool Resized_Same(const int[] code, int at, const int[] want, int count)
{
	for (int i = 0; i < count; i++)
	{
		if (code[at + i] != want[i])
		{
			return false;
		}
	}
	return true;
}
