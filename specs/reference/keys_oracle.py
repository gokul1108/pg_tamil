"""Non-normative oracle for pg_tamil search keys, rules version 1.

contracts.md is the normative source. This script exists so that golden
values in fixtures can be produced by an implementation independent of the
Rust core. If this script and contracts.md disagree, contracts.md wins and
this script is fixed.

Covers: compact_ascii (C5), roman_key (C6), roman_skeleton (C7), a simplified
C4 tokenizer, and the C8 query variants including per-variant tokens.
Does NOT implement search normalization (C2) beyond NFC, nor C3 diagnostics;
feed it NFC text that is already search-normalized.

Usage:  python3 -I keys_oracle.py "முத்தைத்தரு பத்தித் திருநகை" "muthai tharu pathi"
        python3 -I keys_oracle.py --plan "muthai tharu pathi"
"""

import re
import sys
import unicodedata

PULLI = "்"

# C5 compact_ascii
CONS_ASCII = {
    "க": "k", "ங": "G", "ச": "c", "ஞ": "J", "ட": "T", "ண": "N", "த": "t",
    "ந": "n", "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ல": "l", "வ": "v",
    "ழ": "z", "ள": "L", "ற": "R", "ன": "Q", "ஜ": "j", "ஷ": "S", "ஸ": "s",
    "ஹ": "h",
}
SIGN_ASCII = {
    "ா": "A", "ி": "i", "ீ": "I", "ு": "u", "ூ": "U",
    "ெ": "e", "ே": "E", "ை": "Y", "ொ": "o", "ோ": "O",
    "ௌ": "W",
}
VOWEL_ASCII = {
    "அ": "a", "ஆ": "A", "இ": "i", "ஈ": "I", "உ": "u", "ஊ": "U", "எ": "e",
    "ஏ": "E", "ஐ": "Y", "ஒ": "o", "ஓ": "O", "ஔ": "W",
}

# C6 roman_key
CONS_ROMAN = {
    "க": "k", "ங": "ng", "ச": "s", "ஞ": "nj", "ட": "d", "ண": "n", "த": "th",
    "ந": "n", "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ல": "l", "வ": "v",
    "ழ": "zh", "ள": "l", "ற": "r", "ன": "n", "ஜ": "j", "ஷ": "sh", "ஸ": "s",
    "ஹ": "h",
}
SIGN_ROMAN = {
    "ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo",
    "ெ": "e", "ே": "e", "ை": "ai", "ொ": "o", "ோ": "o",
    "ௌ": "au",
}
VOWEL_ROMAN = {
    "அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e",
    "ஏ": "e", "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
}


def units(s):
    """Split into (kind, base, sign). kind: C (pulli), CA (inherent a),
    CV (vowel sign), V (independent vowel), Q (aytham), O (other)."""
    out, i = [], 0
    while i < len(s):
        c = s[i]
        nxt = s[i + 1] if i + 1 < len(s) else ""
        if c in CONS_ASCII:
            if nxt == PULLI:
                out.append(("C", c, None)); i += 2
            elif nxt in SIGN_ASCII:
                out.append(("CV", c, nxt)); i += 2
            else:
                out.append(("CA", c, None)); i += 1
        elif c in VOWEL_ASCII:
            out.append(("V", c, None)); i += 1
        elif c == "ஃ":
            out.append(("Q", c, None)); i += 1
        else:
            out.append(("O", c, None)); i += 1
    return out


def compact_ascii(text):
    out = []
    for kind, base, sign in units(unicodedata.normalize("NFC", text)):
        if kind == "C":
            out.append(CONS_ASCII[base])
        elif kind == "CA":
            out.append(CONS_ASCII[base] + "a")
        elif kind == "CV":
            out.append(CONS_ASCII[base] + SIGN_ASCII[sign])
        elif kind == "V":
            out.append("x" + VOWEL_ASCII[base])
        elif kind == "Q":
            out.append("q")
        # O: dropped (spaces, Latin, digits, punctuation)
    return "".join(out)


def roman_word(word):
    us = units(word)
    out = []
    for i, (kind, base, sign) in enumerate(us):
        if kind == "O":
            continue
        if kind == "V":
            out.append(VOWEL_ROMAN[base]); continue
        if kind == "Q":
            out.append("h"); continue
        prev = us[i - 1] if i > 0 else None
        nxt = us[i + 1] if i + 1 < len(us) else None
        prev_pulli = prev[1] if prev and prev[0] == "C" else None
        prev_vowel = prev is not None and prev[0] in ("CA", "CV", "V")
        gem_first = kind == "C" and nxt is not None and nxt[0] != "O" and nxt[1] == base
        gem_second = prev_pulli == base
        nxt_base = nxt[1] if nxt is not None and nxt[0] != "O" else None
        r = CONS_ROMAN[base]
        if base == "க":
            if gem_first or gem_second:
                r = "k"
            elif prev_pulli == "ங" or (prev_vowel and kind != "C"):
                r = "g"
        elif base == "ச":
            if gem_first or gem_second:
                r = "ch"
            elif prev_pulli == "ஞ":
                r = "j"
        elif base == "ட":
            r = "t" if (gem_first or gem_second) else "d"
        elif base == "த":
            if prev_pulli == "ந":
                r = "dh"
        elif base == "ப":
            if prev_pulli == "ம":
                r = "b"
        elif base == "ற":
            if gem_first:
                r = "t"
            elif gem_second:
                r = "r"
            elif prev_pulli == "ன":
                r = "dr"
        elif kind == "C" and base == "ங" and nxt_base == "க":
            r = "n"
        elif kind == "C" and base == "ஞ" and nxt_base == "ச":
            r = "n"
        if kind == "C":
            out.append(r)
        elif kind == "CA":
            out.append(r + "a")
        else:
            out.append(r + SIGN_ROMAN[sign])
    return "".join(out)


LATIN_RE = re.compile(r"[A-Za-z\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u024f]")
# C3 inventory: the only scalars that belong to the Tamil token class (C4).
TAMIL_SCALARS = (set(CONS_ASCII) | set(VOWEL_ASCII) | set(SIGN_ASCII)
                 | {"ஃ", PULLI, "\u0bd7"})


def is_tamil_char(ch):
    return ch in TAMIL_SCALARS


def tokens_with_gaps(text):
    """Simplified C4. Returns [(kind, token, adjacent)] for searchable Tamil and
    Latin tokens. Latin tokens are lowercased. adjacent is True when only U+0020
    characters (or nothing) separate the token from the previous searchable
    token: the C8 adjacency condition for sandhi rules."""
    runs, cur, kind = [], "", None          # runs: (kind or None, text)
    for ch in unicodedata.normalize("NFC", text):
        k = "tamil" if is_tamil_char(ch) else ("latin" if LATIN_RE.fullmatch(ch) else None)
        if k != kind and cur:
            runs.append((kind, cur)); cur = ""
        kind = k
        cur += ch
    if cur:
        runs.append((kind, cur))
    out, gap_ok = [], True
    for k, t in runs:
        if k is not None and searchable(k, t):
            out.append((k, t if k == "tamil" else t.lower(), gap_ok and bool(out)))
            gap_ok = True
        elif k is None and set(t) <= {" "}:
            pass                             # spaces keep adjacency
        else:
            gap_ok = False                   # digits, punctuation, other, unsearchable
    return out


def searchable(kind, tok):
    if kind == "tamil":
        return any(u[0] != "O" for u in units(tok))
    return roman_skeleton(tok.lower()) != ""


def tokens(text):
    return [(k, t) for k, t, _ in tokens_with_gaps(text)]


def roman_tamil_token(w):
    if w.startswith("ஸ்ரீ"):
        return "sri" + roman_word(w[len("ஸ்ரீ"):])
    return roman_word(w)


def c4_tokens(text):
    """All Tamil and Latin C4 tokens, in order, with NO searchability filter.
    C6/C9 keys use this; only C8 (query planning) applies searchable()."""
    runs, cur, kind = [], "", None
    for ch in unicodedata.normalize("NFC", text):
        k = "tamil" if is_tamil_char(ch) else ("latin" if LATIN_RE.fullmatch(ch) else None)
        if k != kind and cur:
            runs.append((kind, cur)); cur = ""
        kind = k
        cur += ch
    if cur:
        runs.append((kind, cur))
    return [(k, t) for k, t in runs if k is not None]


def roman_key(text):
    """C6: every C4 Tamil token transliterated, every C4 Latin token lowercased,
    joined by one space. A token whose output is empty (e.g. stray marks only)
    is omitted. No C8 searchable() filter."""
    parts = []
    for kind, tok in c4_tokens(text):
        r = roman_tamil_token(tok) if kind == "tamil" else tok.lower()
        if r:
            parts.append(r)
    return " ".join(parts)


DIGRAPHS = [("zh", "l"), ("sh", "s"), ("ch", "s"), ("th", "t"), ("dh", "t"),
            ("kh", "k"), ("gh", "k"), ("ph", "p"), ("bh", "p")]
SINGLES = str.maketrans({"d": "t", "g": "k", "b": "p", "f": "p", "j": "s",
                         "c": "s", "z": "l", "q": "k", "w": "v"})
VOWELS = [("aa", "a"), ("ee", "i"), ("ii", "i"), ("oo", "u"), ("uu", "u"),
          ("ae", "e"), ("ei", "ai")]


def roman_skeleton(roman):
    s = re.sub("[^a-z]", "", roman.lower())        # step 1
    for a, b in DIGRAPHS:                           # step 2
        s = s.replace(a, b)
    s = s.translate(SINGLES).replace("x", "ks").replace("h", "")  # step 3
    for a, b in VOWELS:                             # step 4
        s = s.replace(a, b)
    s = re.sub(r"(.)\1+", r"\1", s)                 # step 5
    return s.replace("ntr", "nr")                   # step 6


def is_tamil(text):
    return any("஀" <= ch <= "௿" for ch in text)



# ---------------------------------------------------------------------------
# C8 query variants (compact_patterns and skeleton_variants), rules version 1
# ---------------------------------------------------------------------------
import heapq

GEM_CONS = {"க", "ச", "த", "ப"}
HARD_CONS = {"க", "ச", "ட", "த", "ப", "ற"}
SIGN_FOR_VOWEL = {"அ": "", "ஆ": "ா", "இ": "ி", "ஈ": "ீ", "உ": "ு",
                  "ஊ": "ூ", "எ": "ெ", "ஏ": "ே", "ஐ": "ை", "ஒ": "ொ",
                  "ஓ": "ோ", "ஔ": "ௌ"}
ASCII_CONSONANTS = set("bcdfghjklmnpqrstvwxyz")
KIND_ORDER = {"literal": 0, "gemination": 1, "elision": 2, "spelling": 3}
SPELLING_WORK_CAP = 64


# A query token inside a whole-query variant: (kind, text, src_start, src_end, adjacent)
# src_start..src_end are indices into the searchable-token list of the query.


def roman_of(kind, text):
    return roman_tamil_token(text) if kind == "tamil" else text


def compact_of(toks):
    return "".join(compact_ascii(t[1]) for t in toks if t[0] == "tamil")


def skeleton_of(toks):
    return roman_skeleton(" ".join(r for r in (roman_of(t[0], t[1]) for t in toks) if r))


def variant_tokens(toks, compact_only):
    out = []
    for kind, text, a, b, _ in toks:
        if compact_only and kind != "tamil":
            continue
        out.append({"text": text,
                    "compact": compact_ascii(text) if kind == "tamil" else None,
                    "skeleton": roman_skeleton(roman_of(kind, text)),
                    "source_tokens": {"start": a, "end": b}})
    return out


def sandhi_variants(toks):
    out = []  # (cost, kind, toks)
    for i in range(len(toks) - 1):
        (ka, a, sa, ea, adja), (kb, b, sb, eb, adjb) = toks[i], toks[i + 1]
        if ka != kb or not adjb:
            continue
        if ka == "tamil":
            ua, ub = units(a), units(b)
            if ub and ub[0][0] in ("C", "CA", "CV") and ub[0][1] in GEM_CONS:
                c = ub[0][1]
                if ua and ua[-1] == ("C", c, None):
                    na = a[:-2]
                else:
                    na = a + c + PULLI
                out.append((300, "gemination", toks[:i] + [(ka, na, sa, ea, adja)] + toks[i + 1:]))
            if ua and ub and ua[-1][0] == "CV" and ua[-1][2] == "ு" \
                    and ua[-1][1] in HARD_CONS and ub[0][0] == "V":
                joined = a[:-1] + SIGN_FOR_VOWEL[ub[0][1]] + b[1:]
                out.append((400, "elision", toks[:i] + [(ka, joined, sa, eb, adja)] + toks[i + 2:]))
        else:
            if len(a) >= 2 and a[-1] == "u" and a[-2] in ASCII_CONSONANTS and b[:1] in tuple("aeiou"):
                out.append((400, "elision", toks[:i] + [(ka, a[:-1], sa, ea, adja)] + toks[i + 1:]))
    return out


def spelling_alternatives(t, single_latin):
    alts = []  # (cost, new_token, occurrence_index)
    if t.endswith("am"):
        alts.append((200, t[:-2] + "um", len(t) - 2))
    elif t.endswith("um"):
        alts.append((200, t[:-2] + "am", len(t) - 2))
    if t.endswith("ai"):
        alts.append((300, t[:-2] + "e", len(t) - 2))
    elif t.endswith("e"):
        alts.append((300, t[:-1] + "ai", len(t) - 1))
    j = 0
    while j < len(t):
        if t[j:j + 2] == "oa":
            alts.append((400, t[:j] + "o" + t[j + 2:], j)); j += 2
        elif t[j] == "o":
            alts.append((400, t[:j] + "oa" + t[j + 1:], j)); j += 1
        else:
            j += 1
    if t.isascii() and len(t) >= 5:
        for old, new in (("ny", "nj"), ("rr", "tr"), ("ye", "e")):
            if (single_latin or old == "rr") and (t.startswith(old) if old == "ye" else old in t):
                alts.append((300, t.replace(old, new, 1), t.index(old)))
    alts.sort(key=lambda x: (x[0], x[1], x[2]))
    seen, keep = set(), []
    for c, nt, occ in alts:
        if nt != t and nt not in seen:
            seen.add(nt); keep.append((c, nt))
        if len(keep) == 3:
            break
    return keep


def spelling_variants(toks):
    single_latin = sum(t[0] == "latin" for t in toks) == 1
    choices = [[(0, t[1])] + (spelling_alternatives(t[1], single_latin) if t[0] == "latin" else []) for t in toks]
    if all(len(c) == 1 for c in choices):
        return []
    def state(vec):
        cost = sum(choices[i][v][0] for i, v in enumerate(vec))
        nt = [(toks[i][0], choices[i][v][1]) + toks[i][2:] for i, v in enumerate(vec)]
        return cost, skeleton_of(nt), vec, nt
    start = tuple(0 for _ in toks)
    heap, seen, out = [state(start)], {start}, []
    pops = 0
    while heap and pops < SPELLING_WORK_CAP:
        cost, sk, vec, nt = heapq.heappop(heap); pops += 1
        if vec != start:
            out.append((cost, "spelling", nt))
        for i in range(len(vec)):
            if vec[i] + 1 < len(choices[i]):
                nv = vec[:i] + (vec[i] + 1,) + vec[i + 1:]
                if nv not in seen:
                    seen.add(nv); heapq.heappush(heap, state(nv))
    return out


def plan_variants(query, with_tokens=False):
    toks = [(k, t, i, i + 1, adj) for i, (k, t, adj) in enumerate(tokens_with_gaps(query))]
    whole = [(0, "literal", toks)] + sandhi_variants(toks) + spelling_variants(toks)
    result = {}
    for name, enc, compact_only in (("compact_patterns", compact_of, True),
                                    ("skeleton_variants", skeleton_of, False)):
        rows = []
        for order, (cost, kind, t) in enumerate(whole):
            e = enc(t)
            if e:
                rows.append((cost, e, KIND_ORDER[kind], order, kind, t))
        rows.sort(key=lambda r: (r[0], r[1], r[2], r[3]))
        seen, keep = set(), []
        for cost, e, _, _, kind, t in rows:
            if e not in seen:
                seen.add(e)
                v = {"text": e, "cost": cost, "kind": kind}
                if with_tokens:
                    v["tokens"] = variant_tokens(t, compact_only)
                keep.append(v)
            if len(keep) == 8:
                break
        result[name] = keep
    return result


if __name__ == "__main__":
    if sys.argv[1:2] in (["--plan"], ["--plan-tokens"]):
        import json
        wt = sys.argv[1] == "--plan-tokens"
        for arg in sys.argv[2:]:
            print(arg, json.dumps(plan_variants(arg, wt), ensure_ascii=False))
        sys.exit(0)
    for arg in sys.argv[1:]:
        if is_tamil(arg):
            rk = roman_key(arg)
            print(f"{arg}\tcompact_ascii={compact_ascii(arg)}\troman_key={rk}"
                  f"\troman_skeleton={roman_skeleton(rk)}")
        else:
            print(f"{arg}\troman_skeleton={roman_skeleton(arg)}")
