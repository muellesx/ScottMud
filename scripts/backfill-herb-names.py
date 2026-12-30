#!/usr/bin/env python3
"""Finds of herbs that look alike ("brown broad-headed mushroom": astaldo and tyelka), told apart from the session logs.

ScottMud kept each find by its look until 2026-12-29. The transcripts have the room and time of each find; the logs
have the examine that followed. They are paired by order within a session, only where both have the same finds of a look
there. Writes herb-names-backfill.json, which ScottMud applies once when it next starts. Reads everything else only.
"""
import bisect, collections, glob, json, os, re, sys
from datetime import datetime, timezone
D = os.path.expanduser('~/Library/Application Support/ScottMud/')
FIND = re.compile(r'You find (?:an?|some|the) (.+?)(?:, but are unable to carry it with you)?!')
jar = json.load(open(D + 'supplies.json')).get('herbJar', {})
names = collections.defaultdict(set)
for k in jar:
    m = re.match(r'\[(.+?)\] (.+)', k)
    if m: names[m[2]].add(m[1])
for k, v in names.items(): names[k] = {a for a in v if not any(b != a and b.startswith(a) and len(a) >= 14 for b in v)}
names = {k: v for k, v in names.items() if len(v) > 1}

def which(look, text):  # herbs.ts whichHerb
    t = re.sub(r'\s+', ' ', text.lower())
    at = lambda w: (lambda m: m.start() if m else -1)(re.search(r'(?<![a-z])' + re.escape(w), t))
    whole = sorted((at(n), -len(n), n) for n in names[look] if at(n) >= 0)
    if whole: return whole[0][2]
    seen = set(re.split(r'[\s-]+', look)); words = lambda n: re.split(r'[\s-]+', n)
    own = [n for n in names[look] if any(len(w) > 3 and w not in seen and at(w) >= 0 and not any(o != n and w in words(o) for o in names[look]) for w in words(n))]
    return own[0] if len(own) == 1 else None

files = sorted(f for f in glob.glob(D + 'logs/*.log') if 'gmcp' not in f)
starts = [datetime.strptime(os.path.basename(f)[:19], '%Y-%m-%d-%H-%M-%S').strftime('%Y-%m-%dT%H:%M:%S') for f in files]
seen = collections.defaultdict(list)
for l in open(D + 'transcripts.jsonl'):
    e = json.loads(l)
    for m in FIND.finditer(e['reply']):
        i = bisect.bisect_right(starts, e['at'][:19]) - 1
        if m[1].lower() in names and i >= 0: seen[i, m[1].lower()].append((e['at'], e['roomId']))
finds, total, odd = [], 0, 0
for i, f in enumerate(files):
    t = open(f, errors='replace').read(); ms = list(FIND.finditer(t)); by = collections.defaultdict(list)
    for j, m in enumerate(ms):
        if m[1].lower() not in names: continue
        end = min(ms[j + 1].start() if j + 1 < len(ms) else len(t), m.end() + 3000)
        x = re.search(r'>>> exa[^\n]*\n(?:> )*([^>]+)', t[m.end():end])
        by[m[1].lower()].append(which(m[1].lower(), x[1]) if x else None)
    for look, ids in by.items():
        total += len(ids); at = sorted(seen.get((i, look), []))
        if len(at) != len(ids): odd += len(ids); continue
        finds += [{'room': r, 'look': look, 'name': f'[{n}] {look}', 'at': a} for (a, r), n in zip(at, ids) if n]
print(f'{total} finds of {len(names)} looks; {len(finds)} told apart; {odd} left (logs and transcripts differ there)')
print(collections.Counter(f['name'] for f in finds))
out = sys.argv[1] if len(sys.argv) > 1 else D + 'herb-names-backfill.json'
json.dump({'applied': False, 'finds': finds}, open(out, 'w'))
