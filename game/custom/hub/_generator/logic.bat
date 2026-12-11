@echo off
setlocal

if not exist "output" mkdir output
for %%i in (configs\*.cfg) do (
	echo "Found config: %%~ni"
	for /f "tokens=*" %%f in (maps.txt) do (
		echo "Generating %%f"
		copy /y "%%i" "output\%%f.cfg"
	)
)