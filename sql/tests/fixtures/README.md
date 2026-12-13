# Sample search keys

The seven distinct source lines in `sample` and `sample-other` are already
search-normalized. The last input is a test alias for the start of song 6.
Run this from the repository root to regenerate the fixture.

```sh
python3 -I specs/reference/keys_oracle.py \
  'முத்தைத்தரு பத்தித் திருநகை' 'அத்திக்கிறை சத்திச் சரவண' 'பெருமாளே' \
  'பள்ளி அறையில் படித்தான்' 'பல்லி சுவரில் ஓடியது' 'திருப்புகழ் மாதிரி' \
  'முருகன் temple வழிபாடு' 'முத்தை தரு' |
python3 -I -c '
import json, sys
rows = []
for line in sys.stdin:
    text, *keys = line.rstrip("\n").split("\t")
    rows.append(dict(normalized=text, **dict(k.split("=", 1) for k in keys)))
print(json.dumps(rows, ensure_ascii=False, indent=2))
' > sql/tests/fixtures/sample-keys.json
```
