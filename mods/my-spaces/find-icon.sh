# Prints a project's best icon as "<mtime>\t<size>\t<path>", or nothing.
# $1: the space's name, $2: the folder its first terminal is in. Only reads. Runs on the space's machine.
norm() { printf %s "$1" | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9'; }
# A folder of projects (~/Projects) is not a project.
many() { [ "$(ls -d "$1"/*/.git 2>/dev/null | wc -l)" -ge 2 ]; }
name=$(norm "$1"); cwd=$2; dir=
top=$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null)
# The project named like the space: the repo its terminal is in, one near it or in ~/Projects...
[ -n "$top" ] && [ "$(norm "${top##*/}")" = "$name" ] && dir=$top
# Inside a repo, only look beside it: an app's source folder often has the repo's name (App/App).
near=$cwd; [ -n "$top" ] && near=$(dirname "$top")
if [ -z "$dir" ] && [ -n "$name" ]; then
  for root in "$near" "$(dirname "$near")" "$HOME/Projects"; do
    case $root in / | . | "$HOME" | "$(dirname "$HOME")") continue ;; esac
    for d in "$root"/*/; do
      d=${d%/}
      if [ -d "$d" ] && [ "$(norm "${d##*/}")" = "$name" ] && ! many "$d"; then dir=$d; break 2; fi
    done
  done
fi
# ...else the repo the terminal is in.
[ -z "$dir" ] && [ "$top" != "$HOME" ] && dir=$top
[ -n "$dir" ] || exit 0
if [ "$(uname)" = Darwin ]; then st() { stat -f '%m	%z	%N' "$@"; }; else st() { stat -c '%Y	%s	%n' "$@"; }; fi
cd "$dir" || exit 0
look() { find . -maxdepth 7 \( -name '.?*' -o -name node_modules -o -name build -o -name dist -o -name out -o -name target -o -name vendor -o -name Pods -o -name DerivedData -o -name '*.app' -o -name '*.xcarchive' -o -name docs -o -name design -o -name 'test*' -o -name 'Test*' -o -name fixtures -o -name examples \) -prune \
  -o -type f \( "$@" \) -print 2>/dev/null; }
# The icons a web page or its manifest names, whatever the files are called: "<rank>	<mtime>	<size>	<path>".
named() {
  look -name index.html -o -iname '*.webmanifest' -o -name manifest.json | while IFS= read -r f; do
    case $f in *.html) sep='<' ;; *) sep='{' ;; esac
    head -c 200000 "$f" | tr '\n\r\t' '   ' | LC_ALL=C awk -v RS="$sep" -v html="$sep" '
      function attr(k,  v) {
        if (!match($0, (html == "<" ? "[ ]" k "[ ]*=" : "\"" k "\"[ ]*:") "[ ]*[\"\047][^\"\047]*")) return ""
        v = substr($0, RSTART, RLENGTH); sub(/^[^=:]*[=:][ ]*["\047]/, "", v); return v
      }
      {
        if (html == "<") { if (tolower($0) !~ /^link /) next; rel = tolower(attr("rel")); url = attr("href"); if (rel !~ /(^| )(icon|apple-touch-icon)( |$)/) next }
        else { rel = ""; url = attr("src"); if (attr("purpose") == "maskable") next }
        sub(/[?#].*/, "", url); sub(/^%[A-Z_]+%/, "", url); sub(/^(\.?\/)+/, "", url)
        if (url == "" || url ~ /:|\.\./ || tolower(url) !~ /\.(png|svg|ico)$/) next
        n = split(attr("sizes"), all, " "); px = 0
        for (i = 1; i <= n; i++) { split(tolower(all[i]), wh, "x"); if (wh[2] != "" && wh[1] != wh[2]) next; if (wh[1] + 0 > px) px = wh[1] + 0 }
        rank = tolower(url) ~ /\.ico$/ ? 12 : tolower(url) ~ /\.svg$/ ? 9 : px >= 512 ? 5 : rel ~ /apple/ ? 6 : px >= 180 ? 7 : 10
        print rank "\t" url
      }' | while IFS='	' read -r rank url; do
        for d in "${f%/*}/public" "${f%/*}" "${f%/*}/static"; do
          if [ -f "$d/$url" ]; then printf '%s\t' "$rank"; st "$d/$url"; break; fi
        done
      done
  done
}
{ named
  look -path '*.appiconset/*.png' -o -name '*.icns' -o -iname 'apple-touch-icon*.png' -o -iname 'icon*.png' -o -iname 'icon.svg' -o -iname 'android-chrome-*.png' -o -iname 'favicon*' -o -iname 'logo.png' -o -iname 'logo.svg' |
    while IFS= read -r f; do st "$f"; done; } |
  awk -F '\t' -v dir="$dir" '
    function take(time, size, path,  d, k) {
      d = gsub(/\//, "/", p); k = s * 100 + d
      if (best == "" || k < bk || (k == bk && size + 0 > bz)) { best = time "\t" size "\t" dir substr(path, 2); bk = k; bz = size + 0 }
    }
    NF == 4 { s = $1; p = $4; take($2, $3, $4); next }
    { p = tolower($3); n = p; sub(/.*\//, "", n); s = 0 }
    p ~ /watch|preview|concept|maskable|imageset|fontawesome/ { next }
    p ~ /appiconset\// { s = p ~ /mac/ ? 1 : 2 }
    !s && n ~ /\.icns$/ { s = n ~ /^(app)?icon/ ? 3 : 4 }
    !s && n ~ /^(icon|android-chrome).*512/ { s = 5 }
    !s && n ~ /^apple-touch-icon/ { s = 6 }
    !s && n ~ /^(icon|android-chrome).*(192|256)/ { s = 7 }
    !s && n ~ /^icon\.(svg|png)$/ { s = 8 }
    !s && n == "favicon.svg" { s = 9 }
    !s && n == "favicon.png" { s = 10 }
    !s && n ~ /^logo\./ { s = 11 }
    !s && n == "favicon.ico" { s = 12 }
    !s { next }
    { take($1, $2, $3) }
    END { if (best != "") print best }'
