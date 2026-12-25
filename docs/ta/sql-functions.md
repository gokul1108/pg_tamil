# SQL செயற்கூறுகள்

**தமிழ்** · [English](../en/sql-functions.md) · [வழிகாட்டி](README.md)

> **வரைவு.** தமிழ் வாசகர் ஒருவர் இதை இன்னும் சரிபார்க்கவில்லை.

PostgreSQL 16, 17, 18-க்கான `pg_tamil` நீட்டிப்பு. நிறுவும் முறை: [Operations](../operations.md) (ஆங்கிலம்).

- `version` என்பது விதிகளின் பதிப்பு. இப்போது `1` மட்டுமே உள்ளது. அதன் திறவுகோல்களும் எழுத்துகளும் சொற்பிரிப்பும் ஒருபோதும் மாறாது. எனவே அவற்றைச் சேமிக்கலாம், index செய்யலாம். மதிப்பெண்கள் மட்டும் முதல் வெளியீடு வரை மாறலாம்.
- `profile` எப்போதும் `'literature'`.
- ஏதேனும் ஓர் உள்ளீடு `NULL` என்றால், `tamil_tokenize`, `tamil_candidates` இரண்டும் எந்த வரிசையையும் தராது. மற்றவை `NULL` தரும்.
- `version` ஏற்கும் செயற்கூறுகள் `IMMUTABLE`. எனவே index-களிலும் generated column-களிலும் அவற்றைப் பயன்படுத்தலாம். `tamil_rank`-உம் அப்படியே. `tamil_letters`, `tamil_length` இரண்டும் `STABLE` என்பதால் அங்கே பயன்படுத்த முடியாது. எல்லாமே `PARALLEL SAFE`.
- இடங்கள் 1-இலிருந்து எண்ணப்படும். முடிவிடம் சேராது. `substr(text, start, end - start)` அந்தப் பகுதியைத் தரும்.

## உரை

### `tamil_letters(input text) → text[]`

உரையிலுள்ள தமிழ் எழுத்துகள். மற்றவை விடப்படும்.

### `tamil_length(input text) → integer`

ஒவ்வொரு தமிழ் எழுத்தையும் ஒன்றாக எண்ணும். இடைவெளி உட்பட மற்ற ஒவ்வொரு குறியும் ஒன்று.

```sql
SELECT tamil_letters('தமிழ்'), tamil_length('தமிழ்'), length('தமிழ்');
--  {த,மி,ழ்} | 3 | 5
```

இவை இரண்டும் உரையைச் சீராக்குவதில்லை. உயிர்க்குறிகள் பிரிந்திருக்கக்கூடும் என்றால், முதலில் `tamil_normalize` பயன்படுத்தவும்.

### `tamil_normalize(input text, version integer) → text`

ஒரே உரையின் வெவ்வேறு குறியீட்டு வடிவங்களை ஒரே வடிவமாக்கும்.

```sql
SELECT tamil_normalize('ஶிவ  சிவ', 1);
--  ஸிவ சிவ
```

### `tamil_tokenize(input text, version integer) → table (token, script, start_char, end_char)`

உரையைச் சொற்களாகப் பிரிக்கும்.

```sql
SELECT * FROM tamil_tokenize('முருகன் temple 12', 1);
--  முருகன் | tamil |  1 |  8
--  temple | latin |  9 | 15
--  12     | digit | 16 | 18
```

## தேடல்

### `tamil_search_keys(line text, profile text, version integer) → jsonb`

ஒரு வரிக்காகத் தேடல் சேமிக்கும் நான்கு திறவுகோல்கள். வரி 4,096 பைட்டுக்குள் இருக்க வேண்டும்.

```sql
SELECT tamil_search_keys('முத்தைத்தரு பத்தித் திருநகை', 'literature', 1) ->> 'roman_skeleton';
--  mutaitarupatitirunakai
```

(கீழுள்ள `STORED` என்ற சொல் PostgreSQL 18-இல் கட்டாயம்.) இரண்டு எழுத்துமுறைகளின் `roman_skeleton` ஒன்றாக இருந்தால், தேடலுக்கு அவை ஒரே ஒலி. Generated column ஒன்றும் index ஒன்றும் இருந்தால் எளிய தேடலை நீங்களே அமைக்கலாம்:

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE lines (
  id bigint PRIMARY KEY,
  line text NOT NULL,
  skeleton text GENERATED ALWAYS AS
    (tamil_search_keys(line, 'literature', 1) ->> 'roman_skeleton') STORED
);
CREATE INDEX ON lines USING gin (skeleton gin_trgm_ops);
```

### `tamil_candidates(query text, profile text, version integer) → table (variant, kind, cost)`

நீங்கள் தட்டச்சு செய்ததைத் தேடல் எப்படியெல்லாம் படித்துப் பார்க்கிறது என்பது. செலவு குறைந்தது முதலில்.

```sql
SELECT * FROM tamil_candidates('aththikku irai', 'literature', 1);
--  aththikku irai | literal  |   0
--  aththikku ire  | spelling | 300
--  aththikk irai  | elision  | 400
```

### `tamil_explain_match(line text, query text, profile text, version integer) → jsonb`

ஒரு வரி ஏன் பொருந்துகிறது, அல்லது பொருந்தவில்லை என்பதை விளக்கும்.

```sql
SELECT tamil_explain_match('முத்தைத்தரு பத்தித் திருநகை', 'muthai tharu pathi', 'literature', 1);
```

| புலம் | பொருள் |
|---|---|
| `matched` | பொருத்தம் ஏதேனும் உண்டா |
| `accepted` | மதிப்பெண் `accept_threshold`-ஐ எட்டுகிறதா. இல்லையென்றால் அந்த வரி அதிகபட்சம் ஒரு பரிந்துரையாக மட்டுமே காட்டப்படலாம் |
| `accept_threshold` | தேவையான மதிப்பெண்: 5000, மிகக் குறுகிய தேடலுக்கு 6500 |
| `tier` | பொருத்தத்தின் தரம். சிறந்தது முதலில்: `exact_original`, `exact_normalized`, `compact`, `sandhi_rule`, `approximate` |
| `match_kind` | `literal`, `compact`, `sandhi` அல்லது `transliteration` |
| `score` | 0 முதல் 10000 வரை |
| `spans` | வரியில் பொருந்திய பகுதிகள் |
| `evidence` | பொருத்தத்துக்கான சான்றுகள் |
| `penalties` | தோராயப் பொருத்தம் என்றால்: பயன்பட்ட எழுத்துமுறை, அதன் செலவு, வேறுபாடு (`skeleton_distance_bp`, 0 முதல் 10000). எழுத்தெழுத்தாகச் சரிபார்த்த திருத்தம் என்றால் வேறுபாடு `null` |

பொருத்தம் இல்லையென்றால் `tier`, `match_kind`, `score`, `penalties` ஆகியவை `null`.

இது ஒரு வரியை மட்டும் தனியாகப் பார்க்கிறது. ஒரு சொல் உங்கள் பாடல்களில் எவ்வளவு அடிக்கடி வருகிறது, வேறு வரி சிறந்ததா, இது பாடலின் முதல் வரியா என்பவை இதற்குத் தெரியாது. எனவே செயலியில் மதிப்பெண் வேறுபடலாம். ஒப்புதல் பெற்ற மாற்று எழுத்துமுறைகளும், இரண்டு வரிகளில் பரவிய பொருத்தங்களும் இதில் சேராது.

### `tamil_plan_query(query text, version integer, stats jsonb) → jsonb`
### `tamil_rank(plan jsonb, candidates jsonb) → jsonb`

தேடலின் இரண்டு படிகள். வரிகளைத் தாங்களே எடுத்துத் தருபவர்களுக்கானவை. [இந்த முழுமையான தேடல்](../../examples/sql/README.md) (ஆங்கிலம்) இரண்டையும் பயன்படுத்துகிறது. அதிலிருந்து தொடங்கவும்.

**இவற்றின் JSON வடிவம் இன்னும் உறுதியாகவில்லை.** முதல் வெளியீட்டுக்கு முன் அது மாறலாம். தற்போதைய வடிவம் [contracts](../../specs/contracts.md) ஆவணத்தில் உள்ளது (C8, C10, எடுத்துக்காட்டுகள் C18). அதில் இடங்கள் பைட்டுகளில், 0-இலிருந்து எண்ணப்படும்.

- `stats` வடிவம்: `{"song_count": N, "terms": [["சொல்", அது உள்ள பாடல்களின் எண்ணிக்கை], …]}`. புள்ளிவிவரம் இல்லையென்றால் `{"song_count": 0, "terms": []}`. ஒரு சொல் அதிகபட்சம் 512 பைட்.
- `tamil_rank` அதிகபட்சம் 2,500 வரிகளை ஏற்கும். ஒரு `jsonb` உள்ளீடு அதிகபட்சம் 64 MiB.

## பிழைகள்

நீட்டிப்பு தானே எழுப்பும் பிழைகளின் SQLSTATE `22023`. செய்தி ஒரு குறியீட்டுடன் தொடங்கும். `DETAIL` பகுதி JSON. நிறுத்தப்பட்ட கட்டளை (`57014`) போன்ற மற்ற பிழைகள் PostgreSQL-இலிருந்து வருபவை.

| குறியீடு | எப்போது |
|---|---|
| `EmptyQuery` | தமிழ்ச் சொல்லோ ஆங்கில எழுத்துச் சொல்லோ இல்லை |
| `QueryTooLong` | இரு முனைகளிலும் உள்ள இடைவெளிகளைத் தவிர்த்து 200 Unicode குறிகளுக்கு மேல் |
| `InputTooLarge` | வரி 4,096 பைட்டுக்கு மேல், அல்லது மற்ற உரை 1 MiB-க்கு மேல் |
| `UnknownRulesVersion` | பதிப்பு 0, அல்லது 1-க்கு மேல் |
| `StatsInvalid` | ஒரு சொல் 0 பாடல்களில், அல்லது மொத்தப் பாடல்களை விட அதிகமானவற்றில் உள்ளதாகச் சொன்னால் |
| `InvalidInput` | தெரியாத profile, எதிர்மப் பதிப்பு எண், அல்லது தவறான வடிவமோ அளவோ கொண்ட JSON |
