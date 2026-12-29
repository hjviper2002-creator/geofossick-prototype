#!/bin/bash
# Called by apk-smoke.yml inside the running emulator (cwd android-apk). Never exits non-zero before results are saved.
set -x
Q="${1:-Doolan Street, Nambour}"
OUT="$GITHUB_WORKSPACE/smoke-out"; mkdir -p "$OUT"
APK=android/app/build/outputs/apk/debug/app-debug.apk
PKG=au.com.outdooradventureoz.app
adb wait-for-device
adb shell settings put global window_animation_scale 0
adb install -r -g "$APK" > "$OUT/install.txt" 2>&1
adb shell appops set $PKG android:mock_location allow || true
adb emu geo fix 152.9603 -26.688 || true
adb logcat -c
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LC=$!
adb shell am start -W -n $PKG/.MainActivity > "$OUT/am_start.txt" 2>&1
for i in $(seq 1 30); do PID=$(adb shell pidof $PKG | tr -d '\r'); [ -n "$PID" ] && break; sleep 1; done
echo "PID=$PID" >> "$OUT/am_start.txt"
sleep 8
adb forward tcp:9222 localabstract:webview_devtools_remote_$PID
curl -s localhost:9222/json > "$OUT/devtools.json"
timeout 600 python3 ../.github/scripts/apk_smoke.py "$Q" "$OUT" $PKG 2>&1 | tee "$OUT/smoke.txt"
adb exec-out screencap -p > "$OUT/99_end.png"
adb shell dumpsys gfxinfo $PKG > "$OUT/gfxinfo.txt" 2>&1
adb shell dumpsys activity processes > "$OUT/processes.txt" 2>&1
adb logcat -b events -d > "$OUT/events.txt" 2>&1
grep -iE "am_anr|not responding" "$OUT/events.txt" "$OUT/logcat.txt" > "$OUT/anr.txt" || true
adb shell ls -la /data/anr > "$OUT/anr_ls.txt" 2>&1 || true
kill $LC || true
grep -E "chromium|Capacitor|Console|AndroidRuntime|FATAL|ANR|Choreographer" "$OUT/logcat.txt" | tail -400 > "$OUT/logcat_app.txt" || true
exit 0
