#!/bin/zsh -l
set -eu
cd -- "${0:A:h:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:$PATH"
if ! command -v pnpm >/dev/null || [[ ! -d apps/web/node_modules ]]; then
  echo 'Install pnpm and run pnpm install in the SF Fight Club checkout first.'
  exit 1
fi
echo 'Opening the host desk in your browser. Leave this window running through the show.'
echo 'Close any phone rooms when you finish. Press Control-C here to stop the studio.'
exec pnpm studio "$@"
