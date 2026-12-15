/**
 * One-line installers:
 *   curl -fsSL https://status.example.com/install/agent.sh | sudo sh -s -- --token TOKEN
 *   curl -fsSL https://status.example.com/install/prober.sh | sudo sh -s -- --token TOKEN
 * Binaries come from your GitHub releases (set RELEASES below or pass --releases URL).
 */
export function installScript(kind: 'agent' | 'prober', server: string): string {
  const bin = kind === 'agent' ? 'vigil-agent' : 'vigil-prober';
  return `#!/bin/sh
set -eu
SERVER="${server}"
RELEASES="\${VIGIL_RELEASES:-https://github.com/heartnathan/vigil/releases/latest/download}"
TOKEN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --token) TOKEN="$2"; shift 2;;
    --releases) RELEASES="$2"; shift 2;;
    --server) SERVER="$2"; shift 2;;
    *) echo "unknown option $1"; exit 1;;
  esac
done
[ -n "$TOKEN" ] || { echo "usage: sh install.sh --token TOKEN"; exit 1; }
OS=$(uname -s | tr '[:upper:]' '[:lower:]')
case "$(uname -m)" in
  x86_64|amd64) ARCH=amd64;; aarch64|arm64) ARCH=arm64;; armv7*) ARCH=armv7;; *) echo "unsupported arch"; exit 1;;
esac
URL="$RELEASES/${bin}-$OS-$ARCH"
echo "Downloading $URL"
curl -fsSL "$URL" -o /usr/local/bin/${bin}
chmod +x /usr/local/bin/${bin}
umask 077
cat > /etc/${bin}.env <<EOF
VIGIL_SERVER=$SERVER
VIGIL_TOKEN=$TOKEN
EOF
if [ "$OS" = "linux" ] && command -v systemctl >/dev/null 2>&1; then
  cat > /etc/systemd/system/${bin}.service <<EOF
[Unit]
Description=Vigil ${kind}
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=/etc/${bin}.env
ExecStart=/usr/local/bin/${bin}
Restart=always
RestartSec=10
${kind === 'agent' ? 'DynamicUser=yes' : 'AmbientCapabilities=CAP_NET_RAW'}

[Install]
WantedBy=multi-user.target
EOF
  systemctl daemon-reload
  systemctl enable --now ${bin}
  echo "${bin} installed and running."
elif [ "$OS" = "darwin" ]; then
  PL=/Library/LaunchDaemons/dev.vigil.${kind}.plist
  cat > "$PL" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>dev.vigil.${kind}</string>
<key>ProgramArguments</key><array><string>/usr/local/bin/${bin}</string></array>
<key>EnvironmentVariables</key><dict><key>VIGIL_SERVER</key><string>$SERVER</string><key>VIGIL_TOKEN</key><string>$TOKEN</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
</dict></plist>
EOF
  launchctl load -w "$PL"
  echo "${bin} installed as a launchd daemon."
else
  echo "Installed /usr/local/bin/${bin}. Start it with: VIGIL_SERVER=$SERVER VIGIL_TOKEN=... ${bin}"
fi
`;
}
