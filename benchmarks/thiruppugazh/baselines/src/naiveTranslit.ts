// Independent per-letter control. No contextual voicing, spelling expansion or sandhi.
const consonants = new Map(Array.from('கஙசஞடணதநபமயரலவழளறனஜஷஸஹ', (c,i) =>
  [c, 'k ng ch ny t n th n p m y r l v zh l r n j sh s h'.split(' ')[i]!]));
const vowels = new Map(Array.from('அஆஇஈஉஊஎஏஐஒஓஔ', (c,i) =>
  [c, 'a aa i ii u uu e ee ai o oo au'.split(' ')[i]!]));
const signs = new Map(Array.from('ாிீுூெேைொோௌ்', (c,i) =>
  [c, 'aa i ii u uu e ee ai o oo au '.split(' ')[i]!]));

export function transliterate(input: string) {
  const chars = Array.from(input.normalize('NFC').toLowerCase());
  let out = '';
  for (let i=0; i<chars.length; i++) {
    const c = chars[i]!;
    const base = consonants.get(c);
    if (base) {
      const vowel = signs.get(chars[i+1] ?? '');
      out += base + (vowel ?? 'a');
      if (vowel !== undefined) i++;
    } else out += vowels.get(c) ?? (/[a-z]/.test(c) ? c : ' ');
  }
  return out.replace(/ +/g, ' ').trim();
}
