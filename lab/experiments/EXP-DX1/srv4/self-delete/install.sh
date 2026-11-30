#!/usr/bin/env bash
# [DX-SRV4] Install the self-delete timer on the rented machine (first thing after login, before bootstrap):
#   sudo install -m 600 -o root -g root self-delete.env /root/srv4-self-delete.env     (the private file, from the Mac)
#   sudo bash lab/experiments/EXP-DX1/srv4/self-delete/install.sh
# Copies the script to /usr/local/sbin (so a removed or changed checkout cannot stop it), the two units to
# /etc/systemd/system, proves the key with one GET (it must print HTTP 200), starts the idle clock now and enables the
# timer. With a key that does not answer 200 it stops without enabling, unless --anyway is given (the deadline and the
# idle rule then log every minute but cannot delete: the orchestrator must delete by hand).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
[[ $(uname -s) == Linux && $EUID == 0 ]] || { echo "install.sh: run with sudo on the rented Linux machine" >&2; exit 2; }
command -v curl >/dev/null && command -v systemctl >/dev/null && command -v pgrep >/dev/null || { echo "install.sh: needs curl, systemctl and pgrep" >&2; exit 2; }
install -m 700 -o root -g root "$here/self-delete.sh" /usr/local/sbin/srv4-self-delete
install -m 644 -o root -g root "$here/srv4-self-delete.service" "$here/srv4-self-delete.timer" /etc/systemd/system/
if ! /usr/local/sbin/srv4-self-delete check; then
  [[ ${1:-} == --anyway ]] || { echo "install.sh: the key did not answer 200; timer NOT enabled (rerun with --anyway to enable it without a working key)" >&2; exit 1; }
  echo "install.sh: enabling without a working key, as asked (--anyway)" >&2
fi
mkdir -p /run/srv4-self-delete && date +%s > /run/srv4-self-delete/last-active
systemctl daemon-reload
systemctl enable --now srv4-self-delete.timer
/usr/local/sbin/srv4-self-delete status
systemctl list-timers srv4-self-delete.timer --no-pager
echo "install.sh: timer enabled; log /var/log/srv4-self-delete.log; postpone with: sudo srv4-self-delete postpone MINUTES --by NAME"
