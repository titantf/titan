// titan-mvm: reads a mission file (popfile) line by line. File.ReadLine asks the engine's file system for one byte at
// a time, and a mission has 100 KB and more: a map start stood still for it. This takes the file in blocks and hands
// out the same lines. One file at a time. Pure part, included by mission-title-pure.sp, the first file that needs it.

#define POPLINES_BLOCK 4096

static File s_PopFile;
static char s_PopBlock[POPLINES_BLOCK];
static int s_iPopAt;  // the next byte of the block
static int s_iPopLen; // the bytes in the block

/** False when there is no such file. It may be loose, in the map or in a VPK. `search` is OpenFile's search path. */
bool PopLines_Open(const char[] path, const char[] search = "GAME")
{
	PopLines_Close();
	s_PopFile = OpenFile(path, "r", true, search);
	return s_PopFile != null;
}

/** The next line with its line end; false after the last one. The rest of a line that does not fit is the next line. */
bool PopLines_Next(char[] line, int maxlen)
{
	int len;
	while (len < maxlen - 1 && (s_iPopAt < s_iPopLen || PopLines_Fill()))
	{
		int c = s_PopBlock[s_iPopAt++];
		if (c == '\0')
		{
			c = '\n'; // as File.ReadLine has it
		}
		line[len++] = c;
		if (c == '\n')
		{
			break;
		}
	}
	line[len] = '\0';
	return len > 0;
}

void PopLines_Close()
{
	delete s_PopFile;
	s_iPopAt = 0;
	s_iPopLen = 0;
}

static bool PopLines_Fill()
{
	s_iPopAt = 0;
	s_iPopLen = s_PopFile == null ? 0 : s_PopFile.ReadString(s_PopBlock, sizeof(s_PopBlock), sizeof(s_PopBlock));
	return s_iPopLen > 0;
}
