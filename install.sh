#!/usr/bin/env bash
set -euo pipefail

if (( $# == 0 )); then
    set -- stock-tracker weather-tracker news-tracker
fi

for extension in "$@"; do
    case "${extension%/}" in
        stock-tracker|weather-tracker|news-tracker) ;;
        *) echo "Usage: ./install.sh [stock-tracker] [weather-tracker] [news-tracker]" >&2; exit 2 ;;
    esac
done

if [[ -n ${BASH_SOURCE[0]:-} ]]; then
    cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
else
    # Piped through bash, so the extension sources aren't beside the script.
    workdir=$(mktemp -d)
    [[ $workdir == /* ]] || workdir="$PWD/$workdir"
    trap 'rm -rf -- "$workdir"' EXIT
    curl -fsSL https://github.com/stxlogic/gnome-extensions/archive/refs/heads/main.tar.gz -o "$workdir/source.tar.gz"
    tar -xzf "$workdir/source.tar.gz" -C "$workdir" --strip-components=1
    cd -- "$workdir"
fi

for extension in "$@"; do
    (
        cd -- "$extension"
        echo "Installing ${extension%/}..."
        legacy="${extension%/}@local"
        if [[ -d "${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/$legacy" ]]; then
            echo "Legacy copy detected. Before enabling the new tracker, run gnome-extensions disable $legacy" >&2
        fi
        glib-compile-schemas --strict --dry-run schemas
        extras=()
        if [[ ${extension%/} == news-tracker ]]; then
            extras=(--extra-source=reader.js --extra-source=feeds.js --extra-source=sax.js --extra-source=htmlparser.js --extra-source=news-symbolic.svg)
        elif [[ ${extension%/} == stock-tracker ]]; then
            extras=(--extra-source=stocks-symbolic.svg)
        fi
        gnome-extensions pack --force --extra-source=LICENSE "${extras[@]}" .
        gnome-extensions install --force "./${extension%/}@stxlogic.com.shell-extension.zip"
    )
done

echo "Sign out and back in to load the installed code. Enable new widgets in Extensions."
