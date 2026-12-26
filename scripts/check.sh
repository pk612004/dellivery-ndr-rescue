#!/bin/sh
# Every check, in parallel. Same work as `npm test` + `npm run eval`.
export LOG=0; d=$(mktemp -d); code=0; pids=""
for f in conversations reliability http; do node --test --test-force-exit test/$f.test.js > "$d/$f" 2>&1 & pids="$pids $!:$f"; done
node scripts/eval.js > "$d/eval" 2>&1 & pids="$pids $!:eval"
for p in $pids; do n=${p#*:}; if wait ${p%%:*}; then echo "ok   $n"; else echo "FAIL $n"; code=1; grep -E "✖|AssertionError|^\{" "$d/$n" | sort -u | cut -c1-600 | head -30; fi; done
grep -hE "^ℹ (pass|fail)" "$d"/*; tail -2 "$d/eval"; exit $code
