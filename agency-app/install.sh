#!/bin/bash
# Installs the agency app for this user only. No administrator password, nothing outside ~/Agency and two Desktop files.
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
  launcher "$desk/Agency.command" 4700 ""; launcher "$desk/Agency practice.command" 4701 "--practice"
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
main "$@"
