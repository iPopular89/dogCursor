@echo off
setlocal
cd /d "%~dp0"
if not exist "..\dist" mkdir "..\dist"

where cl >nul 2>nul
if %errorlevel%==0 (
  echo Building DogCursor-Windows-x64.exe with MSVC...
  set RES=
  if exist DogCursor.rc (
    where rc >nul 2>nul && (rc /nologo /fo DogCursor.res DogCursor.rc && set RES=DogCursor.res)
  )
  cl /nologo /O1 /Os /GL /MT /W3 /DUNICODE /D_UNICODE /DNDEBUG ^
    main_win32.c dog_engine.c %RES% ^
    /Fe:..\dist\DogCursor-Windows-x64.exe ^
    /link /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF /LTCG ^
    user32.lib gdi32.lib gdiplus.lib shell32.lib advapi32.lib winmm.lib
  del /q main_win32.obj dog_engine.obj DogCursor.res 2>nul
  goto :done
)

where x86_64-w64-mingw32-gcc >nul 2>nul
if %errorlevel%==0 (
  echo Building DogCursor-Windows-x64.exe with MinGW-w64...
  set RES=
  if exist DogCursor.rc (
    where x86_64-w64-mingw32-windres >nul 2>nul && (x86_64-w64-mingw32-windres DogCursor.rc -O coff -o DogCursor.res.o && set RES=DogCursor.res.o)
  )
  x86_64-w64-mingw32-gcc -std=c99 -Os -s -flto -ffunction-sections -fdata-sections ^
    -municode -mwindows -DNDEBUG ^
    main_win32.c dog_engine.c %RES% -o ..\dist\DogCursor-Windows-x64.exe ^
    -Wl,--gc-sections -Wl,--strip-all ^
    -luser32 -lgdi32 -lgdiplus -lshell32 -ladvapi32 -lwinmm -lm
  del /q DogCursor.res.o 2>nul
  goto :done
)

where gcc >nul 2>nul
if %errorlevel%==0 (
  echo Building DogCursor-Windows-x64.exe with GCC...
  set RES=
  if exist DogCursor.rc (
    where windres >nul 2>nul && (windres DogCursor.rc -O coff -o DogCursor.res.o && set RES=DogCursor.res.o)
  )
  gcc -std=c99 -Os -s -flto -ffunction-sections -fdata-sections ^
    -municode -mwindows -DNDEBUG ^
    main_win32.c dog_engine.c %RES% -o ..\dist\DogCursor-Windows-x64.exe ^
    -Wl,--gc-sections -Wl,--strip-all ^
    -luser32 -lgdi32 -lgdiplus -lshell32 -ladvapi32 -lwinmm -lm
  del /q DogCursor.res.o 2>nul
  goto :done
)

echo Error: No C compiler found ^(install Visual Studio Build Tools or MinGW-w64^).
exit /b 1

:done
if exist "..\dist\DogCursor-Windows-x64.exe" (
  for %%A in ("..\dist\DogCursor-Windows-x64.exe") do echo Built: %%~fA ^(%%~zA bytes^)
)
