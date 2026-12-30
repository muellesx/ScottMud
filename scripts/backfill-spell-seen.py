#!/usr/bin/env python3
"""What the game said as each of the spells in Scar's book took effect, what their runes and the "spells" list
said of them, and their scrolls, from the session logs (spelltips.ts).

ScottMud notes this itself from 2026-12-29 on. Writes spell-seen-backfill.json, which it takes in once, when it next
starts. Reads everything else only.
"""
import glob, json, os, re
D = os.path.expanduser('~/Library/Application Support/ScottMud/')
book = json.load(open(D + 'supplies.json')).get('spellbook', {})
names = {s['name'] for c in book.get('chapters', []) for s in c['spells']}
seen, about, runes, scroll = {}, {}, {}, {}
for f in sorted(glob.glob(D + 'logs/*.log')):
    if 'gmcp' in f: continue
    L = open(f, errors='replace').read().split('\n')
    for i, l in enumerate(L):
        d = re.match(r'(?:> *)*([a-z]+) {2,}(\S.* - .*)$', l)
        if d and d[1] in names: about[d[1]] = d[2].strip()
        r = re.search(r"describe an? (.*?spell that .+?)\. Once comprehended.*copy the spell '([^']+)'", l)
        if r: runes[re.sub('[^a-z]', '', r[2].lower())] = r[1]
        h = re.match(r'>>> help sohm (\w+)$', l)
        if h and h[1] in names:
            end = next((j for j in range(i + 1, min(i + 80, len(L))) if L[j].startswith('>>>')), None)
            body = '\n'.join(L[i + 1:end]).strip().rstrip('>').strip() if end else ''
            if 'Spell Type:' in body and 'Description:' in body: scroll[h[1]] = body
        m = re.match(r'>>> cast (\w+)', l)
        if not m or m[1].lower() not in names: continue
        after = []
        for x in L[i + 1:i + 12]:
            if x.startswith('>>>'): break
            x = re.sub(r'^(?:>\s*)+', '', x).strip()
            if x: after.append(x)
        if not after or re.match(r'What\b|Cast what|You (?:are too busy|do not feel ready|need )', after[0]): continue
        s = seen.setdefault(m[1].lower(), {'casts': 0, 'lines': {}})
        s['casts'] += 1
        for x in after[1:]:
            if re.match(r'You(?:r)? ', x): s['lines'][x] = s['lines'].get(x, 0) + 1
about = {**runes, **about}
json.dump({'applied': False, 'seen': seen, 'about': about, 'help': scroll}, open(D + 'spell-seen-backfill.json', 'w'), indent=1)
print(json.dumps({'seen': seen, 'about': about, 'scrolls': list(scroll)}, indent=1))
