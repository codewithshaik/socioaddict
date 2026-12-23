#!/bin/bash
# Installs the agency app for this user only. No administrator password, nothing outside ~/Agency, ~/Applications and your Desktop.
# Run it again to update: your posts, results and keys in ~/Agency stay as they are.
set -euo pipefail
main() {
  local NODE=v26.15.1 REF="${AGENCY_REF:-HEAD}" HOME_DIR="$HOME/Agency" os arch
  case "$(uname -s)" in Darwin) os=darwin ;; Linux) os=linux ;; *) echo "This installer is for Mac and Linux."; exit 1 ;; esac
  case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; x86_64) arch=x64 ;; *) echo "This computer's processor is not supported."; exit 1 ;; esac
  # A Terminal running in Intel mode on an Apple chip still gets the Apple version.
  if [ "$os" = darwin ] && [ "$(sysctl -in hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; fi
  umask 077; mkdir -p "$HOME_DIR"; tmp="$(mktemp -d "$HOME_DIR/.install.XXXXXX")"; trap 'rm -rf "${tmp:-}"' EXIT

  if [ "$("$HOME_DIR/node/bin/node" -v 2>/dev/null || true)" != "$NODE" ]; then
    echo "Getting Node.js $NODE, the engine the app runs on..."
    local f="node-$NODE-$os-$arch.tar.gz"
    curl -fsSL --retry 3 "https://nodejs.org/dist/$NODE/$f" -o "$tmp/$f"
    curl -fsSL --retry 3 "https://nodejs.org/dist/$NODE/SHASUMS256.txt" -o "$tmp/sums"
    (cd "$tmp" && grep " $f\$" sums > one && if command -v shasum >/dev/null; then shasum -a 256 -c one; else sha256sum -c one; fi) >/dev/null || { echo "The Node.js download was damaged. Run the installer again."; exit 1; }
    mkdir "$tmp/node"; tar -xzf "$tmp/$f" -C "$tmp/node" --strip-components 1
    rm -rf "$HOME_DIR/node"; mv "$tmp/node" "$HOME_DIR/node"
  fi

  echo "Getting the app..."
  mkdir "$tmp/repo"
  if [ -n "${AGENCY_SOURCE:-}" ]; then mkdir "$tmp/repo/agency-app"; (cd "$AGENCY_SOURCE" && tar --exclude node_modules -cf - .) | tar -xf - -C "$tmp/repo/agency-app"
  else curl -fsSL --retry 3 "https://codeload.github.com/codewithshaik/socioaddict/tar.gz/$REF" -o "$tmp/app.tgz"; tar -xzf "$tmp/app.tgz" -C "$tmp/repo" --strip-components 1; fi
  [ -f "$tmp/repo/agency-app/server/index.js" ] || { echo "The app was not found in the download."; exit 1; }
  (cd "$tmp/repo/agency-app" && PATH="$HOME_DIR/node/bin:$PATH" npm ci --omit=dev --ignore-scripts --no-audit --no-fund --no-update-notifier --loglevel=error)
  rm -rf "$HOME_DIR/app"; mv "$tmp/repo/agency-app" "$HOME_DIR/app"

  local desk="$HOME/Desktop"; [ -d "$desk" ] || desk="$HOME_DIR"
  # The .command files do the same as the apps, with a Terminal window that shows what happens.
  launcher "$desk/Agency.command" 4700 ""; launcher "$desk/Agency practice.command" 4701 "--practice"
  # An older copy that is still running would keep showing the old version. Its work carries on after the next start.
  local p; for p in 4700 4701; do
    curl -fs -o /dev/null -X POST -H "Origin: http://127.0.0.1:$p" -H "Content-Type: application/json" -d "{}" "http://127.0.0.1:$p/api/quit" && sleep 2
    if curl -fs -o /dev/null "http://127.0.0.1:$p/"; then echo "The old version is still open. Close its Terminal window, then open the app again."; fi
  done
  if [ "$os" = darwin ] || [ -n "${AGENCY_TEST_MAC:-}" ]; then
    mac_app "Agency" 4700 ""; mac_app "Agency practice" 4701 "--practice"
    echo; echo "Done. Agency is in the Applications folder of your home folder, and on your Desktop."
    [ -x "$HOME/.local/bin/claude" ] || command -v claude >/dev/null || echo "Next: open Agency, then Connections. It shows how to connect your own Claude plan."
    return
  fi
  echo; echo "Done. Open \"Agency practice\" on your Desktop to try it free, or \"Agency\" for the real one."
}
launcher() {
  cat > "$1" <<L
#!/bin/bash
url=http://127.0.0.1:$2
if curl -fs -o /dev/null "\$url/"; then echo "It is already running."; open "\$url" 2>/dev/null; exit 0; fi
(for i in 1 2 3 4 5 6 7 8 9 10; do sleep 1; if curl -fs -o /dev/null "\$url/"; then open "\$url" 2>/dev/null; break; fi; done) &
awake=""; command -v caffeinate >/dev/null && awake="caffeinate -i"
exec \$awake "\$HOME/Agency/node/bin/node" "\$HOME/Agency/app/server/index.js" $3
L
  chmod 700 "$1"
}
# A small Mac app that starts the engine without a Terminal window. It is made on this computer, so macOS does not block it.
mac_app() {
  local app="$HOME/Applications/$1.app" new desk="$HOME/Desktop"; mkdir -p "$HOME/Applications"; new="$(mktemp -d "$HOME_DIR/.app.XXXXXX")"
  mkdir -p "$new/Contents/MacOS" "$new/Contents/Resources"
  cat > "$new/Contents/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>$1</string>
<key>CFBundleIdentifier</key><string>local.agency.p$2</string>
<key>CFBundleExecutable</key><string>agency</string>
<key>CFBundleIconFile</key><string>agency</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>LSUIElement</key><true/>
</dict></plist>
P
  cat > "$new/Contents/MacOS/agency" <<L
#!/bin/bash
url=http://127.0.0.1:$2; log="\$HOME/Agency/log-$2.txt"
if curl -fs -o /dev/null "\$url/"; then open "\$url"; exit 0; fi
awake=""; command -v caffeinate >/dev/null && awake="caffeinate -i"
AGENCY_APP=1 nohup \$awake "\$HOME/Agency/node/bin/node" "\$HOME/Agency/app/server/index.js" $3 > "\$log" 2>&1 < /dev/null &
for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do sleep 1; if curl -fs -o /dev/null "\$url/"; then open "\$url"; exit 0; fi; done
osascript -e 'display alert "The agency app did not start" message "The file log-$2.txt in the Agency folder of your home folder says why."'
L
  chmod 755 "$new" "$new/Contents" "$new/Contents/MacOS" "$new/Contents/Resources"; chmod 755 "$new/Contents/MacOS/agency"; chmod 644 "$new/Contents/Info.plist"
  if command -v iconutil >/dev/null && command -v sips >/dev/null; then
    local set="$new/agency.iconset" s; mkdir "$set"
    for s in 16 32 128 256 512; do sips -z $s $s "$HOME_DIR/app/public/icon.png" --out "$set/icon_${s}x${s}.png"; sips -z $((s*2)) $((s*2)) "$HOME_DIR/app/public/icon.png" --out "$set/icon_${s}x${s}@2x.png"; done >/dev/null 2>&1 || true
    iconutil -c icns "$set" -o "$new/Contents/Resources/agency.icns" 2>/dev/null || true; rm -rf "$set"
  fi
  # Only an app that this installer made is replaced.
  if [ -e "$app" ] && ! grep -q "local.agency.p$2" "$app/Contents/Info.plist" 2>/dev/null; then echo "Another app called $1 is already there, so it was left alone."; rm -rf "$new"; return; fi
  rm -rf "$app"; mv "$new" "$app"; if [ -d "$desk" ] && [ ! -e "$desk/$1" ]; then ln -s "$app" "$desk/$1"; fi
}
main "$@"
