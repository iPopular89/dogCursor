#!/bin/zsh
set -eu
cd "${0:A:h}"
mkdir -p ../dist
out="../dist/DogCursor-Windows-x64.exe"
res_obj=""

if [[ -f DogCursor.rc && -f DogCursor.ico ]]; then
  if command -v x86_64-w64-mingw32-windres >/dev/null 2>&1; then
    x86_64-w64-mingw32-windres DogCursor.rc -O coff -o /tmp/dogcursor_res.o
    res_obj="/tmp/dogcursor_res.o"
  elif [[ -x /opt/homebrew/opt/llvm/bin/llvm-windres ]]; then
    /opt/homebrew/opt/llvm/bin/llvm-windres --target=x86_64-w64-mingw32 DogCursor.rc -O coff -o /tmp/dogcursor_res.o
    res_obj="/tmp/dogcursor_res.o"
  fi
fi

ZIG_BIN="${ZIG_BIN:-$(command -v zig || echo /tmp/zig-tc/zig)}"

if command -v x86_64-w64-mingw32-gcc >/dev/null 2>&1; then
  x86_64-w64-mingw32-gcc -std=c99 -Os -s -flto -ffunction-sections -fdata-sections \
    -municode -mwindows -DNDEBUG -Wall -Wextra \
    main_win32.c dog_engine.c ${res_obj:+"$res_obj"} -o "$out" \
    -Wl,--gc-sections -Wl,--strip-all \
    -luser32 -lgdi32 -lgdiplus -lshell32 -ladvapi32 -lwinmm -lm
elif [[ -x "$ZIG_BIN" ]]; then
  "$ZIG_BIN" cc -target x86_64-windows-gnu -std=c99 -Oz -s -ffunction-sections -fdata-sections \
    -municode -DNDEBUG -Wall -Wextra \
    main_win32.c dog_engine.c ${res_obj:+"$res_obj"} -o "$out" \
    -Wl,--subsystem,windows -Wl,--gc-sections -Wl,--strip-all \
    -luser32 -lgdi32 -lgdiplus -lshell32 -ladvapi32 -lwinmm -lm
else
  echo "Error: install mingw-w64 or zig to cross-compile." >&2
  exit 1
fi

rm -f /tmp/dogcursor_res.o
ls -lh "$out"
file "$out"
(cd ../dist && rm -f DogCursor-Windows-x64.zip && zip -q -9 DogCursor-Windows-x64.zip DogCursor-Windows-x64.exe)
ls -lh ../dist/DogCursor-Windows-x64.zip
