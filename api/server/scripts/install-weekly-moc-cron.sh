#!/bin/sh
# Install (or print/remove) the weekly MindFerry Map/MOC regeneration cron.
#
# The job runs weekly-moc.js inside the backend container, the same
# docker-exec pattern the raindrop/skyloom/vault cron scripts use.
# Schedule: Mondays 03:17 host time. The script itself is due-gated
# (mocDue: missing, >=7d stale, or content drifted), so a weekly slot is
# enough and an accidental extra run is a no-op.
#
# Usage:
#   sh install-weekly-moc-cron.sh            # print the crontab line only
#   sh install-weekly-moc-cron.sh --print    # same, explicit
#   sh install-weekly-moc-cron.sh --install  # add the line to your crontab
#   sh install-weekly-moc-cron.sh --remove   # remove the line again
#
# --install is idempotent: the line carries a "# mindferry-weekly-moc"
# marker and is never duplicated. Overrides via environment:
#   MINDFERRY_CONTAINER  container name   (default: mindferry-backend)
#   MINDFERRY_MOC_LOG    log file         (default: $HOME/mindferry-weekly-moc.log)
#   MINDFERRY_MOC_SCHEDULE  cron schedule (default: "17 3 * * 1")
set -eu

CONTAINER="${MINDFERRY_CONTAINER:-mindferry-backend}"
LOG="${MINDFERRY_MOC_LOG:-$HOME/mindferry-weekly-moc.log}"
SCHEDULE="${MINDFERRY_MOC_SCHEDULE:-17 3 * * 1}"
MARKER="# mindferry-weekly-moc"
LINE="$SCHEDULE docker exec $CONTAINER node /app/api/server/scripts/weekly-moc.js >> $LOG 2>&1 $MARKER"

case "${1:---print}" in
  --print)
    echo "$LINE"
    echo "# Install with: sh $0 --install   (or paste the line into: crontab -e)"
    ;;
  --install)
    current="$(crontab -l 2>/dev/null || true)"
    if printf '%s\n' "$current" | grep -qF "$MARKER"; then
      echo "already installed:"
      printf '%s\n' "$current" | grep -F "$MARKER"
      exit 0
    fi
    { printf '%s\n' "$current" | sed '/^$/d'; printf '%s\n' "$LINE"; } | crontab -
    echo "installed:"
    echo "$LINE"
    ;;
  --remove)
    current="$(crontab -l 2>/dev/null || true)"
    if ! printf '%s\n' "$current" | grep -qF "$MARKER"; then
      echo "not installed, nothing to remove"
      exit 0
    fi
    printf '%s\n' "$current" | grep -vF "$MARKER" | crontab -
    echo "removed: $MARKER"
    ;;
  *)
    echo "usage: sh $0 [--print|--install|--remove]" >&2
    exit 2
    ;;
esac
