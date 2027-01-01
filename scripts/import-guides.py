#!/usr/bin/env python3
"""Copies the quest walkthroughs at thecheatershandgui.wixsite.com/gene into ScottMud's guide store.

  python3 -I scripts/import-guides.py <folder for the pages> <guides.json to write> [--fetch]

--fetch downloads the pages first (one a second). Each entry's text is kept line for line as the site has it. Which of
ScottMud's quests an entry belongs to is set out below: worked out by reading both sides (the site names its quests its
own way, and the orbs show most of theirs without a name). A "?" marks a likely match rather than a certain one, mostly
where several quests share one orb hint. The guide text itself stays in the data folder, not in the repository.
"""
import glob, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser

SITE = 'https://thecheatershandgui.wixsite.com/gene'
BLOCKS = {'p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}
SKIP = {'script', 'style', 'noscript', 'nav', 'header', 'footer'}
ZONES = {'ansalon': ['Ansalon', 'Krynn'], 'gondor': ['Gondor', 'Shire'], 'cadu': ['Khalakhor'], 'kalad': ['Kalad']}

# entry id → quests. (Two entries of one name on a page: the second ends in -2.)
MATCH = {
  'ansalon': '''ballista-quest=ansalon-1 flaming-two-handed-sword-quest=ansalon-8? idol-quest=ansalon-9 shell-quest=ansalon-13
    solamnic-sword-quest=ansalon-7 knight-armour-quest=ansalon-14? lost-chalice-quest=krynn-17 yellow-patch-quest=krynn-21
    ember-in-box-quest=krynn-34 free-griffon-quest=krynn-42 wine-racks-quest=krynn-41 bless-figure-quest=krynn-40
    polar-bear-quest=krynn-32 handkerchief-quest=ansalon-10 free-merchant-quest=ansalon-12 vault-explore=krynn-45
    rainbow-colored-strip-quest=ansalon-3? seeker-quest-in-mithas=ansalon-4? find-treasure-quest=ansalon-15
    slave-rescue-quest=ansalon-11 malt-and-hop-quest=krynn-25? peat-quest=krynn-26? authorization-quest=krynn-27
    griffon-quest=krynn-29 map-quest=krynn-23? disks-quest=krynn-22? disks-quest-2=krynn-22 elven-prisoner-quest=krynn-19
    ferret-name=ansalon-5 free-slave=ansalon-2 apple-quest=krynn-9 tantalon-beers-quest=krynn-10 muffin-quest=krynn-11
    spectacles-quest=krynn-12 solamnic-quest=krynn-13 joy-of-light-darkness-quest=krynn-33?,krynn-30?
    warning-sign-quest=krynn-15? build-prototype-explosive=krynn-35? boards-secure-quest=krynn-16 amulet-quest=krynn-20
    recover-toron-standard=krynn-44 cleanse-fountain=krynn-43 help-refugees=krynn-18 prayerbook-quest=krynn-36
    prisoner-questioning-quest=krynn-38,krynn-39,krynn-37 dragonlance-quest=krynn-31''',
  'avenir': '''black-flower-quest=avenir-16 letter-delivery-quest=avenir-8 nochipa-silve-quest=avenir-10,avenir-11
    back-scratcher-quest=avenir-9 fisherman-quest=avenir-7 smith-quest=avenir-20 librarian-quest=avenir-6
    faerie-quest=avenir-15 wolf-carving-quest=avenir-19 bury-bones-quest=avenir-18
    cheynals-perfumes-quest=avenir-27?,avenir-28?,avenir-29? water-poisoning-quest=avenir-13 tomato-drop-quest=avenir-14
    bakonas-hat-quest=avenir-21 rotten-meat-quest=avenir-5 magic-square-quest=avenir-3 imp-quest=avenir-1
    fat-rat-for-mom-quest=avenir-4''',
  'cadu': '''rescue-girl-quest=khalakhor-27 true-name-quest=khalakhor-26,khalakhor-33 statues-quest=khalakhor-16
    help-spirit-quest=khalakhor-28 treasure-quest=khalakhor-18,khalakhor-20,khalakhor-19? dragon-zap-quest=khalakhor-31
    grovel-quest=khalakhor-21 snail-quest=khalakhor-22 spy-quest=khalakhor-23 corsica-quest=khalakhor-24
    wand-transform-quest=khalakhor-25 paint-dragon=khalakhor-29?,khalakhor-30? kato-quest=khalakhor-29?,khalakhor-30?
    jabberwocky-quest=khalakhor-32''',
  'calia': '''sign-registry-quest=calia-22? rub-statues-quest=calia-23? stolen-cassock-quest=calia-24?
    giagias-clothes-quest=calia-25? dramaticus-wine-quest=calia-26? delphos-temple-quest=calia-19
    edoral-entrance-quest=calia-34 serpentine-ring-quest=calia-35? sword-in-stone-quest=calia-36 beast-eye-quest=calia-37
    gelan-tour-quest=calia-7 gopheroo-quest=calia-9 number-game-quest=calia-10 alchemist-potion-quest=calia-11
    wolf-quest=calia-3 polish-spears-quest=calia-4 obelisks-quest=calia-2 mermaid-quest=calia-5 marble-leg-quest=calia-20
    frog-quest=calia-21 demon-quest=calia-12 weapon-of-light-quest=calia-1 water-seed-quest=calia-13 hylar-quest=calia-28?
    lucky-lure-quest=calia-6 entrance-quest=calia-29 tour-quests=calia-30,calia-31 aeria-staff-quest=calia-33?''',
  'earthsea': '''sandal-quest=earthsea-20 apple-quest=earthsea-10 headache-quest=earthsea-5 clams-quest=earthsea-9
    teddy-bear-quest=earthsea-6 blue-seashell-quest=earthsea-14 feeding-cat-quest=earthsea-8 lucky-items-quest=earthsea-16
    secret-parchment-quest=earthsea-4 goat-quest=earthsea-7,earthsea-19 baby-bird-quest=earthsea-17
    letter-to-aunty-quest=earthsea-3 gardeners-entrance-quest=earthsea-1 stop-drum-quest=earthsea-12
    kargish-temples-quest=earthsea-18,earthsea-11 takwa-sheeps-quest=earthsea-2 help-olin-quest=earthsea-13''',
  'emerald': 'antique-sword-quest=emerald-1 torque-quest=emerald-9',
  'faerun': 'eggs-for-the-jovial-human=faerun-1 flowers-for-the-frumpy-cheerful-human=faerun-2 fruit-for-the-girl=faerun-3',
  'gondor': '''lost-ring-quest=gondor-23 uruk-quest=gondor-24 eagle-egg-quest=gondor-26 eraedan-quest=gondor-38
    minas-morgul-entrance-quest=gondor-30 log-quest=gondor-32? golden-standard-quest=gondor-31 gaerhir-letter-quest=gondor-33
    golden-dust-quest=gondor-29 post-office-quest=gondor-2 bank-quest=gondor-3 adventurers-guild-quest=gondor-4
    elfhelm-quest=gondor-5 orc-spy=gondor-27 hunting-horn-quest=gondor-8 lady-gilraen-quest=gondor-6 murder-quest=gondor-13
    golden-standard-quest-2=gondor-31 drugs-quest=gondor-1 silver-dust-quest=gondor-29 pippin-quest=gondor-34?
    oats-to-geradan-quest=gondor-35 firewood-to-fergil=gondor-36? rangers-stew-quest=gondor-25 reiders-quest=gondor-17?
    reports-quest=gondor-18 thornlin-quest=gondor-19 linyenwo-statue-quest=gondor-9 dock-repair-quest=gondor-16
    pelargir-beacon-quest=gondor-14 raichim-pig-quest=gondor-28 rangers-entrance-quest=gondor-20?
    enchanced-seed-quest=gondor-21 haradrim-banner-quest=gondor-7? missing-ranger-quest=gondor-22? elrond-quest=shire-10
    bilbo-quest=shire-9 celeia-quest=shire-8 miller-quest=shire-21 chess-quest=gondor-11 ball-quest=shire-18?
    milk-cow-quest=shire-16 bodulas-quest=shire-24 hay-quest=shire-13 letter-quest=shire-2,shire-1?
    help-mrs-maggot-1=shire-5 help-mrs-maggot-2=shire-6 fix-bracelet=shire-7 help-tom-1=shire-11,shire-12
    help-tom-2=shire-11,shire-12 pie-quest=shire-17 barrow-quest=gondor-12 camp-map-quest=shire-25 old-pott-quest=shire-26?
    jagged-black-scimitar-quest=shire-27 goblin-caves-prisoner-quest=shire-29,shire-30,shire-31,shire-32
    torches-quest=shire-28 bracelet-quest=shire-15? black-horse-quest=shire-3 moria-locked-exit-quest=shire-23''',
  'kalad': '''deep-dragon-skin-quest=kalad-18 yochlol-heart-quest=kalad-19 aid-kid-quest=kalad-4? dagger-quest=kalad-5
    halfling-beer-quest=kalad-6 clerk-quest=kalad-7 end-suffering-quest=kalad-8 pirate-quest=kalad-10 polish-bell-quest=kalad-22?
    pants-quest=kalad-23? watchmaker-quest=kalad-24? pie-quest=kalad-25? peace-treaty-quest=kalad-26? coffee-quest=kalad-20
    noble-ring-quest=kalad-27 locket-quest=kalad-9 sheet-quest=kalad-33 citadel-politics-quest=kalad-32,kalad-30,kalad-31
    poor-human-quest=kalad-1 thanar-medallion-quest=kalad-2 destroy-chains-quest=kalad-11 minotaur-quest=kalad-29
    golden-medallion-quest=kalad-28 goblin-rescue-quest=kalad-34 pure-snow-white-sword-quest=kalad-13 tablet-quest=kalad-3
    maroon-dragon-scale-quest=kalad-12 beggars-entrance-quest=kalad-21 bounty-quest=kalad-10? mara-rune-quest=kalad-17
    sheik-problem-quest=kalad-15 poisoned-pond-quest=kalad-16 mummy-in-desert-tower-quest=kalad-14''',
  'khalakhor': '''mail-delivery-quest=khalakhor-4 eil-galaith-entrance=khalakhor-7 introducing-quest=khalakhor-1?
    embankment-inspection-quest=khalakhor-2? incense-quest=khalakhor-3? honey-and-candles-quest=khalakhor-5?
    blubber-oil-quest=khalakhor-6?''',
  'raumdor': 'sacrificial-knife-quest=raumdor-1 beast-quest=raumdor-4? drakmere-lords-scripture=raumdor-2',
  'sparkle': 'merc-spy-quest=sparkle-20 lift-king-quest=sparkle-3 sacrifice-duck-quest=sparkle-2 figurine-quest=sparkle-1',
  'terel': '''octarine-flower-quest=terel-25 lost-kid-quest=terel-5 sandal-quest=terel-24 obelisk-quest=terel-23
    dark-presense-quest=terel-15,terel-14 witch-ring-quest=terel-18 love-potion-quest=terel-26 gardener-gloves-quest=terel-28
    virgin-quest=terel-12 zodiac-quest=terel-16,terel-3,terel-1,terel-13,terel-2,terel-17,terel-4 labal-ring=terel-35
    berions-letter=terel-36,terel-37? dabaay-assassin=terel-31 cat-quest=terel-19 bracelet-quest=terel-20
    vermin-quest=terel-21 jester-quest=terel-6 beard-quest=terel-7 wrestler-belt-quest=terel-8 juggler-quest=terel-9
    rod-dancer-quest=terel-10 magican-treasure-quest=terel-11 accuse-quest=terel-27 ribos-dragon-quest=terel-22''',
}
# The site gives these three no title, only where to start (their text stays as it is).
TITLES = {('faerun', 0): 'Eggs for the jovial human', ('faerun', 1): 'Flowers for the frumpy cheerful human', ('faerun', 2): 'Fruit for the girl'}


class Page(HTMLParser):
  def __init__(self):
    super().__init__()
    self.lines, self.cur, self.skip, self.links = [], None, 0, []
  def handle_starttag(self, tag, attrs):
    if tag in SKIP: self.skip += 1
    if self.skip: return
    if tag in BLOCKS: self.cur = []
    if tag == 'br' and self.cur is not None: self.cur.append('\n')
    href = dict(attrs).get('href') if tag == 'a' else None
    if href and 'wix.com' not in href and 'wixsite.com' not in href: self.links.append(href)
  def handle_endtag(self, tag):
    if tag in SKIP: self.skip -= 1
    if tag in BLOCKS and self.cur is not None:
      self.lines += ''.join(self.cur).split('\n')
      self.cur = None
  def handle_data(self, data):
    if not self.skip and self.cur is not None: self.cur.append(data.replace('\n', ' '))


def read(file):
  p = Page()
  p.feed(open(file, encoding='utf8').read())
  return [re.sub('[\u200b\u200e]', '', l.replace('\xa0', ' ')).rstrip() for l in p.lines], list(dict.fromkeys(p.links))

def fetch(folder):
  get = lambda url: urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'}), timeout=25).read()
  for url in re.findall(r'<loc>([^<]+)', get(f'{SITE}/pages-sitemap.xml').decode()):
    if not url.startswith(SITE): continue
    open(os.path.join(folder, os.path.basename(url) + '.html'), 'wb').write(get(url))
    time.sleep(1)

slug = lambda s: re.sub('[^a-z0-9]+', '-', re.sub("['’]", '', s.lower())).strip('-')
RULE = re.compile(r'^\s*[=+]{10,}\s*$')
SPACED = re.compile(r"^(?:[A-Z'&-](?: +|$)){3,}$")

def main():
  folder, out = sys.argv[1:3]
  os.makedirs(folder, exist_ok=True)
  if '--fetch' in sys.argv: fetch(folder)
  match = {f'{p}/{k}': v.split(',') for p, rows in MATCH.items() for k, v in (r.split('=') for r in rows.split())}
  pages, entries, used = [], [], set()
  for file in sorted(glob.glob(os.path.join(folder, '*.html'))):
    page = os.path.basename(file)[:-5]
    lines, links = read(file)
    text = '\n'.join(lines).strip('\n')
    if not any(RULE.match(l) for l in lines) and page not in MATCH:
      if text or links: pages.append({'id': page, 'url': SITE if page == 'gene' else f'{SITE}/{page}', 'text': '\n'.join([text, *links]).strip()})
      continue
    blocks = [[]]
    for l in lines:
      if RULE.match(l): blocks.append([])
      else: blocks[-1].append(l)
    section, untitled = '', 0
    for b in blocks:
      while b and not b[0].strip(): b = b[1:]
      while b and not b[-1].strip(): b = b[:-1]
      if not b: continue
      if len(b) == 1 and SPACED.match(b[0].strip()):
        section = ' '.join(w.replace(' ', '') for w in re.split(' {2,}', b[0].strip())).title()
        continue
      if len(b) == 1 and slug(b[0]) == page: continue # the page's own heading
      title = re.sub(r'\s*\*{3}.*$', '', b[0].strip())
      if (page, untitled) in TITLES: title = TITLES[page, untitled]; untitled += 1
      plain = re.sub(r'\s*\(.*\)$|\s*[–-] removed\?$', '', title)
      base = f'{page}/{slug(plain)}'
      gid, n = base, 2
      while gid in used: gid, n = f'{base}-{n}', n + 1
      used.add(gid)
      entries.append({'id': gid, 'title': plain, 'page': page, 'zones': ZONES.get(page, [page.title()]), **({'section': section} if section and section.lower() != page else {}),
        'url': f'{SITE}/{page}', 'text': '\n'.join(b), 'quests': [{'id': q.rstrip('?'), **({'likely': True} if q.endswith('?') else {})} for q in match.pop(gid, [])]})
  if match: sys.exit(f'No such entry on the site: {", ".join(match)}')
  os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
  tmp = out + '.tmp'
  json.dump({'version': 1, 'site': 'The Cheaters Handguide', 'url': SITE, 'fetchedAt': datetime.now(timezone.utc).isoformat(timespec='seconds'), 'entries': entries, 'pages': pages}, open(tmp, 'w'), ensure_ascii=False, indent=1)
  os.replace(tmp, out)
  print(f'{len(entries)} entries, {sum(bool(e["quests"]) for e in entries)} matched to {len({q["id"] for e in entries for q in e["quests"]})} quests, {len(pages)} other pages')
  print('unmatched:', ', '.join(e['id'] for e in entries if not e['quests']))

main()
