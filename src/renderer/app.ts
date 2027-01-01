// Renderer entry: wires the telnet stream to output, triggers, mapper, vitals and UI.

import { Effects } from './effects';
import './errtrap'; // (first of all: catches what stops startup)
import { LatencyView } from './latencyview';
import { SpellbookView } from './spellbookview';
import { spellDrawing } from './spellicons';
import { copiedLine, spellEffectOf, readScroll, spellSlots, spellTip, type Scroll } from './spelltips';
import { parseSpellbook, memorisedLine, memoriseRefusal, spellWord } from './spellbook';
import { REPLAY, advanceTo, jumpTo } from './replayclock';
import { Consoles } from './consoles';
import { herbFindChance } from './mechanics'; // (first: a replay's clock is in place before anything sets a timer)
import { Daytime } from './daytime';
import { herbSurvey, needsHerbCheck } from './herbsurvey';
import { LOOT_AREAS, lootRun, REFILL_MS, type LootProgress } from './lootrun';
import { MiddleEarthClock, showTime, type Anchor } from './metime';
import { KaladClock, inKalad, showKalad, type KaladKept } from './kaladtime';
import { isPasserBy, movedLine } from './passerby';
import { sellLoads, timeToBank, stepsBetween } from './saleloads';
import { parseSaddlebag, steedNeedLine, steedNeedFill, STEED_NEEDS, steedWatchLine, steedWatchEntered, steedWatchTick, steedWatchClosed, steedStabled, type SteedNeed, type SteedWatch, type SteedEvent } from './steed';
import { SkillBar, drawSkill, press, skillSig, skillTip, COLS, type Press, type Skill, type SkillState } from './skillbar';
import { readHerb, bracketName, namesForLook, whichHerb, herbLabel, HERB_GROUPS, herbStat, type HerbUse, herbsOnlyPossible, searchesAllHerbs } from './herbs';
import { parseSpellList, parseSpellHelp, learnedLine, isCombatSpell, isComponent, isShard, SHARD_BOX, isShatterSpell, gemMakes, shatterLine, nothingToShatter, specialLine, type Spell } from './spells';
import { effectOf, herbOwnLine, measured, jarEffect, observedAverage, COOLDOWN_READY, type EffectKind } from './herbeffects';
import { withSofterRetry } from './imagesafety';
import { Finances, coinsShort, goldUp, worth, worthWords, type Denom } from './finances';
import { Character } from './character';
import { GameVerbs } from './gamecmds';
import { Stats, STAT_KEYS, STAT_SHORT, BAR_TOP, LEVELS, rangeOf, readMeditation, isMeditationLine, statChange, LADDERS, ADVANCE, type StatScale, type StatKey } from './stats';
import { loginInventory, permanentWhy, questWhy, markQuest, mark as markPermanent, emptyPermanent } from './permanent';
import { SLOT_LABEL, slotsFromText, slotsFromName, type Slot } from './equipslots';
import type { ClientApi, Settings, TelnetEvent, PromptJob, TranscriptEntry } from '../shared/types';
import { DEFAULT_SETTINGS, migrateAgent, meantForClaude, isChatPassthrough, isChatPassthroughSoFar, DEFAULT_CHAT_PASSTHROUGH, BUILTIN_PROMPTS, DEFAULT_PICTURES } from '../shared/types';
import { AnsiParser, stripAnsi } from './ansi';
import { Output } from './output';
import { Automation } from './automation';
import { Mapper, MapData, MoveOutcome, Room, describePath, emptyMap, isStdDir, normalizeDir, exploreStatus, roomTitle, dirVector, isTimedAction } from './mapper';
import { chime, askTone, arrivedTone, alarm, celebrate, chaChing } from './sound';
import { RoomDetails } from './roomdetails';
import { Links, refKind, refId } from './links';
import { Correlator, scanAllAsync } from './correlate';
import { lodging, LODGED, Places } from './places';
import { yes, known, said, textOf, placeDef, SALES, TRADES, type SaleId } from './roomfacts';
import { singular, Supplies, STOMACH, HUNGRY_AT, PACK, HERB_BOX, HERB_KEY, oneOf as oneOfSupply } from './supplies';
import { ConnectionsView } from './connectionsview';
import { PAGER_RE, isAttackLine, LOOK_ONLY } from './agent';
import { TextEditor, isEditorPrompt } from './texteditor';
import { pickWord, headNoun, ORDINALS } from './pickword';
import { SHIP_IN, travel, VoyageIO } from './voyage';
import { Players, SELF, PlayerWatcher, Person, descKey, splitContents, dossierFromCommand, PlayerLinker, playerLike } from './players';
import { Conversations, Lore } from './conversations';
import { thingWord, thingNumber, livingAt, livingIndex, orderFrom, THING_ORDERS, type StackPart, type ThingOrder } from './pickword';
import { Npcs, callsItself, APPRAISE_NEXT, examinedDesc, looksLiving, ownerIn, GENERATED, rankOfCompare, rankOf, foeStats, comparedName, isCompared, classOf, className, rankLevel, RANK_LABELS, spreadText, type StatBands } from './npcs';
import { TURN_TO, healthWord, Encounter, Foe, foeWord, YOU_HIT, HEALTH_REPLY, YOU_ATTACK, YOU_ASSIST, judgeCompare, counted, sameMob, ungender } from './combat';
import { Team, type Mate } from './team';
import { GamePanels, type PanelGroup } from './panels';
import { EncounterView, healthFill, manaBar, vitalBar, type RosterMob } from './encounterview';
import { LOOTED, DEPOSITED, parseLoot, coinWords } from './loot';
import { XpMeter } from './xpmeter';
import { CombatLog, isMissLine, blowShare } from './combatlog';
import { HealthGauge } from './healthgauge';
import { describeImbuements } from './imbuements';
import { armourBreakChance, ARMOUR_DAMAGED, GEAR_BROKE } from './mechanics';
import { penLoss, breakChance, weaponWear, armourWear, capacityKg, encBand, COIN_GRAMS, maxHp, maxMana, hpPerTick, manaPerTick, maxFatigue, fatiguePerMinute, fleeAt, restMinutes, expOnKill, statToExp, DEATH_COST } from './mechanics';
import { CombatModel } from './combatmodel';
import { Equipment, skillLevel, ARMOUR_COMPARE, Item, LOOT, notAPickup, COMPARE_REPLY, OFFER, NOT_INTERESTING, coinsToCc } from './equipment';
import { EquipmentView, type EquipmentViewDeps } from './equipmentview';
import { readHerbSale } from './herbsale';
import { wareKinds, herbTest } from './warekinds';
import { scarFigures, npcFigures, itemFigures, type Figure } from './numbers';
import { NumbersView } from './numbersview';
import { fromBand, type Estimate } from './estimate';
import { parseShopList, bulkOf, saidLimit, shopLimit, joinListings, menuWords, coinsShort as ccShort, type ShopWare } from './shop';
import { askList, listingCommand, listsKind, tidyCmd, usualCommands } from './listings';
import { ListingDialog } from './listingdlg';
import { roomCommands, verbSpread, whenText, holds, captainOf, KEY_USED, type CommandInfo, type RoomState } from './roomcommands';
import { resultText, resultChoices, type Has } from './commandresult';
import { bootOf, planVisit, due as askDue, sizingKind, sameOne, Visit, TIMED, type Kind } from './discovery';
import { ShopView } from './shopview';
import { NpcsView } from './npcsview';
import { PlayersView, type PlayersViewDeps } from './playersview';
import { Guilds, guildBook } from './guilds';
import { GuildsView, type GuildsViewDeps } from './guildsview';
import { MapView, ScarMarker } from './mapview';
import { Vitals, vitalFill, vitalLadder, INTOX_LADDER, loadColor, HEALTH_LADDER } from './vitals';
import { completionText } from './completion';
import { SettingsDialog } from './settings';
import { Agent, AgentState } from './agent';
import { Transcriber } from './transcript';
import { guildJoined, type XpGuild } from './xpmeter';
import { SongbookView } from './songbookview';
import { pickHerb, LASTING_EATEN, LASTING_MS, type HerbChoice } from './autoherb';
import { described, newFace, portraitPrompt, selfPerson, type Face } from './playerpicture';
import { parseWho, whoCards, whoLine, WhoView, WHO_FILTER, type WhoFilter, type WhoState } from './wholist';
import { nextAuto, songRestMs, Toggles, type AutoSkill } from './autocast';
import { minstrelLine, minstrelSkills, parseSongbook, songCommand, joinedMinstrels, copiedSong, songBegun, isHealing, songHealed, songFailed, SONG_LANDS, songNote, powerWay, songForCombat, songsAbout, wantsFoe, type MinstrelData } from './minstrel';
import { HealRates, chooseHeal, type HealChoice } from './healing';
import { learnWords, emptyLearnt, itemNoun, type ItemWordsLearnt } from './itemwords';
import { thingCommands } from './thingcmds';
import { gotten, itemNouns, mayAnswer, nth, pluralName, sameThing, splitOrdinal } from './naming';
import { MapSearch } from './search';
import { ClaudePanel } from './claudepanel';
import { QuestBook, questKnowhow } from './quests';
import { Library } from './library';
import { Guides } from './guides';
import { LibraryView } from './libraryview';
import { RoomPictures, artGroup, setStretchGroup } from './pictures';
import { skillGate, staleWhy } from './staleness';
import { questItemsIn, nounsIn, wantedThings } from './inquiry';
import { isDetritus, isCoins, isLeftover, DROP_LEFTOVERS } from './detritus';
import { QuestView } from './questview';
import type { QuestExtras, Quest } from './quests';
import { byId, openPop, isOpen, PopName } from './popouts';
import { ShipWatch } from './ships';
import { GrowthWatch } from './growth';

declare global { interface Window { mud: ClientApi } }
/**
 * Imbued items are never sold: the game's keep protection does it (a shop won't sell what's kept, lib/shop.c). Before
 * any "sell", whoever sends it, each imbued thing he carries that isn't known to be kept is kept first. Nothing is
 * stopped: "sell spear" goes through, and the kept one stays.
 */
function imbuedSellGuard(cmd: string): boolean {
  if (!/^\s*sell\s/i.test(cmd) || !equipment || !supplies) return false;
  // (and the ones last seen in a container: one may have just come out, unseen yet. The game takes commands in order,
  // so the keep lands before the sale; one still inside just gets "Keep what?": keep reaches only what's in hand)
  const inside = Object.values(supplies.data.containers ?? {}).flatMap(b => b.contents.map(c => c.name));
  const names = [...new Set([...(supplies.data.carried ?? []).map(c => c.name), ...inside].filter(n => isImbued(n) && !supplies!.isKept(n)).map(n => oneOfItem(n)))];
  if (!names.length) return false;
  const keep = (w: string) => { if (settings.echoCommands) echoCmd(`[ScottMud] keep ${w}`); window.mud.send(`keep ${w}`, false); };
  const alone = names.map(n => aloneWord(n));
  if (alone.every(w => w)) { for (const w of new Set(alone)) keep(w!); return false; }
  // (another thing he has answers to its noun: which ordinal it is, is asked first, and the sale goes out after)
  void (async () => {
    for (const n of names) {
      const f = await findHeld(quietStep, n);
      if (f) keep(f.word);
      else if ((supplies!.data.carried ?? []).some(c => oneOfItem(c.name) === n)) { tell(`Not sold: ScottMud couldn't tell which of his things is the imbued ${n}, to keep it first. Nothing was sent.`); return; }
    }
    window.mud.send(cmd, false);
  })();
  return true;
}
/**
 * Imbued: the game calls every imbued thing unusual, peculiar or exotic (by how rare its imbuement is, imbuements.ts),
 * so the name alone says so, examined or not; or the Codex has seen its imbuement lines.
 */
const IMBUED_WORDS = /\b(?:unusual|peculiar|exotic)\b/i;
function isImbued(name: string): boolean {
  const n = oneOfItem(name.replace(/\s*\(.*?\)\s*$/, ''));
  return IMBUED_WORDS.test(n) || !!equipment?.imbued(n);
}
window.setInterval(() => keepImbued(), 30_000); // (what he already carries, too: not only what just arrived)
/** Each imbued thing he has in hand and isn't kept yet: kept now (the game's keep: no shop takes it), once a minute at most each. */
const imbuedKeepAsked = new Map<string, number>();
function keepImbued() {
  if (!connected || !inGame || !supplies) return;
  for (const n of (supplies.data.carried ?? []).map(c => c.name)) {
    if (!isImbued(n) || supplies.isKept(n) || Date.now() - (imbuedKeepAsked.get(n) ?? 0) < 60_000) continue;
    imbuedKeepAsked.set(n, Date.now());
    withHeld(oneOfItem(n), w => { const c = `keep ${w}`; if (settings.echoCommands) echoCmd(`[ScottMud] ${c}`); window.mud.send(c, false); });
  }
}
/**
 * His pack on the floor (a sale sets it down to empty it; he may have dropped it himself): the room it's in.
 * While it's there, nobody walks him out of that room: not Claude, not a walk, not upkeep. Only the player,
 * typing the move again within 15 seconds of being told, leaves it behind on purpose. Cleared when he picks it up.
 */
let packOnFloor: { roomId: string; noun: string } | null = (() => { try { return JSON.parse(localStorage.getItem('packOnFloor') ?? 'null'); } catch { return null; } })(); // (kept over a reload)
const setPackOnFloor = (v: typeof packOnFloor) => { packOnFloor = v; if (v) localStorage.setItem('packOnFloor', JSON.stringify(v)); else localStorage.removeItem('packOnFloor'); };
let packLeaveWarned: { cmd: string; at: number } | null = null;
function packLeaveGuard(cmd: string): boolean {
  const here = mapper?.current;
  if (!packOnFloor || !here || here.id !== packOnFloor.roomId) return false;
  const c = cmd.trim().toLowerCase();
  const d = normalizeDir(c);
  const move = !!dirVector(d) || c in here.exits || d in here.exits || /^(?:enter|climb|go|leave|out|swim|board|jump|crawl|squeeze|follow)\b/.test(c) || /^\d*[nsewud]{1,2}(?:\s+\d*[nsewud]{1,2})+$/.test(c);
  if (!move) return false;
  // the player, typing the same move again straight after being warned: his choice
  if (packLeaveWarned && packLeaveWarned.cmd === c && Date.now() - packLeaveWarned.at < 15_000 && Date.now() - lastTypedAt < 2000) { packLeaveWarned = null; setPackOnFloor(null); return false; }
  packLeaveWarned = { cmd: c, at: Date.now() };
  output.system(`⚠ Scar's ${packOnFloor.noun} is on the floor here: not leaving without it ("${cmd.trim()}" not sent). Pick it up first ("get ${packOnFloor.noun}"). To leave it here on purpose, type "${cmd.trim()}" again.`);
  claudePanel?.note(`Refused "${cmd.trim()}": Scar's ${packOnFloor.noun} is on the floor here and he doesn't leave without it.`, 'error');
  return true;
}
/** Game lines about the pack: dropped (it's on the floor here) or picked up (it isn't). */
function packFloorLine(plain: string) {
  const pk = supplies?.data.pack?.name;
  if (!pk) return;
  const l = plain.replace(/^(?:>\s*)+/, '').trim().toLowerCase();
  const noun = pk.split(' ').pop()!.toLowerCase();
  if (!l.includes(noun)) return;
  if (/^you drop\b/.test(l) && mapper.current) setPackOnFloor({ roomId: mapper.current.id, noun });
  else if (/^you (?:get|take|pick up)\b/.test(l) && !/\bfrom the\b/.test(l)) { setPackOnFloor(null); packLeaveWarned = null; }
}
// (every picture asked of Gemini: refused by its safety filter, tried again with the touchy parts of its description taken out)
/**
 * Pictures as the window shows them: an object URL (a short "blob:" link to the bytes, held once) instead of the
 * data URL the main process sends (the whole picture as about a megabyte of text). With the text, every thumbnail
 * redrawn, every comparison of a picture's source and every picture set copied and parsed that megabyte again; with
 * the link, the browser keeps one decoded copy. Nothing reads the bytes themselves, so nothing else changes.
 *
 * Mob, object, template, player and portrait pictures ("type:…" keys) are kept by key for the session, a missing
 * one too, so asking again costs nothing; painting, deleting or sharing a picture drops what's kept of it. Room
 * pictures (bare room ids) aren't kept here: pictures.ts keeps the few it needs and lets go of the rest (picUrlDone).
 */
const picUrls = new Map<string, string | null>();
function picUrlOf(dataUrl: string): string {
  const comma = dataUrl.indexOf(',');
  const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? 'image/png';
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}
const keptPic = (key: string) => /^[a-z]+:/.test(key);
function picDropped(key: string) { const u = picUrls.get(key); if (u) URL.revokeObjectURL(u); picUrls.delete(key); }
/** A room picture's link no longer needed (pictures.ts): its bytes are let go. */
function picUrlDone(url: string | null | undefined) { if (url?.startsWith('blob:')) URL.revokeObjectURL(url); }
const mud: typeof window.mud = { ...window.mud,
  imageLoad: async (key: string) => {
    if (keptPic(key) && picUrls.has(key)) return picUrls.get(key)!;
    const d = await window.mud.imageLoad(key);
    const url = d ? picUrlOf(d) : null;
    if (keptPic(key)) { if (picUrls.has(key)) { picUrlDone(url); return picUrls.get(key)!; } picUrls.set(key, url); } // (two asked at once: the first kept)
    return url;
  },
  imageDelete: async (key: string) => { picDropped(key); return window.mud.imageDelete(key); },
  imageShare: async (key: string, from: string) => { picDropped(key); return window.mud.imageShare(key, from); },
  // (a replay saves its stores once, at the end; nothing else is kept from it: REPLAY.md)
  ...(REPLAY ? { saveStore: async () => {}, saveMap: async () => {}, saveSettings: async () => {}, appendTranscript: () => {} } : {}),
  // every command to the game, whoever sends it (the player, Claude, upkeep): its verb is learnt from the reply (not a hidden one: a password)
  // (while he's writing in the game's editor, nothing but his own lines: editorType)
  send: (cmd: string, hidden?: boolean) => { if (REPLAY) return; if (!hidden && editor.open && !pagerOpen) { editorRefused(cmd); return; } if (!hidden && (imbuedSellGuard(cmd) || packLeaveGuard(cmd))) return; if (!hidden) gameVerbs?.sent(cmd); return window.mud.send(cmd, hidden); },
  imageGenerate: withSofterRetry(async (...a) => {
    const res = await window.mud.imageGenerate(...a);
    if (!res.ok) return res;
    const key = a[0];
    picDropped(key);
    const url = picUrlOf(res.dataUrl);
    if (keptPic(key)) picUrls.set(key, url);
    return { ...res, dataUrl: url };
  }, (_key, level) => output?.system(`Gemini refused that picture; trying again with ${level === 1 ? 'the touchier parts of the description' : 'the written-out description'} left out…`)) };
// (elements of Quests, Library, Players and Connections may be in their own windows: found there too)
const $ = <T extends HTMLElement>(id: string) => byId<T>(id);

let settings: Settings;
let connected = false;
/**
 * Whether he's in the game (past the name and password, and done recovering what he had): ScottMud's own commands
 * wait until then. At the name prompt a command is taken for a name ("We have no player by the name Spells"), and
 * one sent while the login recovers his things ("You recover …", about 40 lines over several seconds) reads an
 * inventory that's still filling. True on a reload while connected; false from a fresh connection until
 * "You finally recover …" (or, with nothing to recover, a moment after "Welcome to Genesis.").
 */
let inGame = true, recovering = false, loginT: number | undefined;
const heldSends: string[] = [];
function nowInGame() {
  window.clearTimeout(loginT);
  if (inGame) return;
  inGame = true; recovering = false;
  for (const c of heldSends.splice(0)) claudeSend(c);
  nextQuiet();
  void reequip();
}
/** What he wore and wielded as the last session ended (read as a new connection opens, before the login's inventory). */
let equipAtLogin: { name: string; wield: boolean }[] = [];
/**
 * Back in the game: what he wore and wielded last time, on again (the login recovers it into his hands, not onto
 * him). "wear all" when everything he'd wear is what he wore (one command); otherwise each by name; then the weapon.
 */
async function reequip() {
  const was = equipAtLogin.splice(0);
  if (!was.length || !supplies || REPLAY) return;
  await new Promise<string>(res => quietly('i', res));
  const carried = supplies.data.carried ?? [];
  const onNow = new Set(carried.filter(c => /^(?:worn|wielded)$/i.test(c.category)).map(c => c.name));
  const wear = was.filter(w => !w.wield && !onNow.has(w.name) && carried.some(c => c.name === w.name));
  const wield = was.filter(w => w.wield && !onNow.has(w.name) && carried.some(c => c.name === w.name));
  if (!wear.length && !wield.length) return;
  const step = (c: string) => new Promise<string>(res => quietly(c, res, true));
  const wearable = carried.filter(c => !/^(?:worn|wielded)$/i.test(c.category) && (!!equipment?.find(c.name)?.slot || /^clothes$/i.test(c.category))).map(c => c.name);
  const others = wearable.filter(n => !wear.some(w => w.name === n));
  if (wear.length && !others.length) await step('wear all');
  else for (const w of wear) await itemCmd(step, x => `wear ${x}`, oneOfItem(w.name));
  for (const w of wield) await itemCmd(step, x => `wield ${x}`, oneOfItem(w.name));
  await step('i');
  tell(`Back in the game: ${[...wear.map(w => w.name), ...wield.map(w => w.name)].length} things worn and wielded again, as he had them.`);
}
function loginLine(t: string) {
  if (inGame) return;
  if (/^Preparing to recover\b/i.test(t)) { recovering = true; window.clearTimeout(loginT); loginT = window.setTimeout(nowInGame, 60_000); return; }
  if (/^You finally recover\b|^You recover nothing\b/i.test(t)) { window.clearTimeout(loginT); loginT = window.setTimeout(nowInGame, 800); return; }
  if (!recovering && /^(?:Welcome to Genesis\.|Last logout at\b|Last login at\b|Reconnected\b|You are reconnected|Welcome back)/i.test(t)) { window.clearTimeout(loginT); loginT = window.setTimeout(nowInGame, 2500); }
}
let serverEchoes = false; // password mode
const ansi = new AnsiParser();
const output = new Output($('output'), $('tail'));
/**
 * ScottMud's own word on what it's doing (walking, selling, herbs, the Codex, painting…): in the Claude panel, not among the
 * game's lines (the player's wish, 2026-12-28). The game window keeps the game's text, answers to what's typed there
 * and the connection's state (output.system).
 */
function tell(text: string) {
  if (output.silent) return; // (a replay shows nothing)
  if (claudePanel) claudePanel.status(text); else toldEarly.push(text);
}
/** Said while starting, before there was a panel to say it in. */
const toldEarly: string[] = [];
const playerLinker = new PlayerLinker(() => players);
output.linker = t => playerLinker.find(t);
output.onPerson = id => showPlayer(id);
/** The consoles above the main one (consoles.ts): lines their filters take move to them. */
const consoles = new Consoles($('left'), $('output-wrap'), output, $('output'));
// (the encounter is declared further down: read only once the file has loaded)
consoles.inFight = () => { try { return encounter.active; } catch { return false; } };
/** A command's echo: a fight's (kill, cast…) in the combat console, the rest in the main one. */
function echoCmd(text: string) { if (!consoles.echo(text)) output.echo(text); }
/**
 * A line of the fight that names a foe it's fighting (a spell landing, its special move, "…releases his grip on
 * you"): for the combat console. Not speech, nor a "compare stats" line (an appraisal during the fight).
 */
function foeLine(t: string): boolean {
  if (!consoles.inFight()) return false;
  if (/: |\b(?:says|shouts|asks|whispers|sings)\b/.test(t) || /\b(?:than|as) (?:you|the .+)\.$/.test(t)) return false;
  const low = t.toLowerCase();
  try { return !!combatLog?.liveFoes().some(d => low.includes(d)); } catch { return false; } // (before the combat log is made, while the file loads)
}
// (the encumbrance bar goes with what Scar carries, in the Inventory panel)
// (the bars not in another panel go under the portrait, two to a row: health | mana, fatigue | panic, intox | food)
// (the stuffed bar is the Food panel's title bar; experience progress the Stats panel's, quest progress the Quests panel's)
// (the stuffed bar: in the Inventory's Food heading, which is drawn afresh each time; the bar itself is kept)
const foodBar = Object.assign(document.createElement('div'), { id: 'food-bar' });
const vitals = new Vitals($('scar-vitals'), [{ el: $('char-vitals'), keys: new Set(['encumbrance']) }, { el: foodBar, keys: new Set(['food']) }, { el: $('stats-xp-bar'), keys: new Set(['progress']) }, { el: $('quests-xp-bar'), keys: new Set(['progress_quest']) }]);
/** Scar's health bar, running ahead of the game's word: each blow he takes comes off it (yellow) until the next word confirms it. */
const scarHealth = new HealthGauge(true); // (his word comes before the blow's line: the game sends it as his hit points drop)
/** His own "health" (the blows he's taken have crossed into a lower word): the reply confirms his bar. */
const HEALTH_SELF = /^You are physically (.+?) and mentally (.+?)\.?$/;
let selfHealthAt = 0;
function askScarHealth() { askHealth(null); }
/**
 * One check of everyone's health: "health all" answers with his own ("You are physically … and mentally …") and then
 * everyone's he can see in the room, his foes all among them (cmd/live/state.c health: "all" is display_self and then
 * parse_this "[the] %l", each "The <name> is <word>.", in the room's order). So his own and every foe's in one command,
 * for what used to be "health" and "health enemy" each. Only while the one he's on has a look-alike here, and which of
 * them it is isn't known yet, is it "health enemy" (the game's own word for the one he fights): "health all" names two
 * alike the same, and what "health enemy" said tells which of its lines is his (Encounter.healthAll). Asked at most every 1.5 s, quietly but ahead of the queue, under one "Assessing Health" fold a fight.
 */
let healthT = 0, healthFoe: Foe | null = null;
let healthFold: { fold: ReturnType<Output['fold']>; roomId?: string; at: number } | null = null;
function askHealth(f: Foe | null) {
  if (!connected || !inGame || REPLAY) return;
  if (f) healthFoe = f;
  const wait = 1500 - (Date.now() - Math.max(selfHealthAt, healthAskedAt));
  if (wait > 0) { window.clearTimeout(healthT); healthT = window.setTimeout(() => askHealth(null), wait); return; }
  const foe = healthFoe && encounter.list.includes(healthFoe) ? healthFoe : null;
  healthFoe = null;
  selfHealthAt = healthAskedAt = Date.now();
  const alike = !!foe && Math.max(encounter.here(foe.desc) ?? 0, encounter.count(foe.desc)) > 1;
  if (foe) healthAsk = { desc: foe.desc, at: Date.now() };
  if (foe && encounter.here(foe.desc) === 1 && encounter.count(foe.desc) === 1) foe.copy = 1; // (the only one of its kind here)
  const cmd = foe && alike && !foe.copy ? `health ${target(foe)}` : 'health all';
  // (one fold for the fight's checks, or for a check out of a fight, while he stays where he is)
  // ("Monitoring battle with the grim male orc", every foe of the fight named as they join it)
  const foes = [...new Set(encounter.list.map(x => x.desc))];
  const caption = foes.length ? `Monitoring battle with ${foes.length < 3 ? foes.join(' and ') : `${foes.slice(0, -1).join(', ')}, and ${foes.at(-1)}`}` : 'Assessing Health';
  if (!healthFold || healthFold.roomId !== mapper.current?.id || Date.now() - healthFold.at > (encounter.active ? 60_000 : 5_000)) healthFold = { fold: gagFold(caption), roomId: mapper.current?.id, at: Date.now() };
  else if (foes.length) healthFold.fold.title(caption);
  healthFold.at = Date.now();
  quietly(cmd, () => {}, false, healthFold.fold);
  // (ahead of whatever else waits: a fight's bars go by it)
  const i = quietQueue.findIndex(x => x.cmd === cmd);
  if (i > 0) quietQueue.unshift(...quietQueue.splice(i, 1));
}
vitals.gauge = key => (key === 'health' && scarHealth.word ? scarHealth.bar : null);
// his health isn't among the bars under his portrait: it's on the map, top left, where an encounter shows it
vitals.skip.add('health'); vitals.skip.add('mana'); vitals.skip.add('fatigue'); // (mana under it, then fatigue)
vitals.skip.add('panic'); // (not shown)
vitals.skip.add('intoxication'); // (a meter up the bottle's side on the doll: bottleCell)
/** What's on him for a while (stone skin…): effects.ts. Up here: the map's health box draws them. */
const effects = new Effects();
// (elemental focus's lengths, timed before it was an effect: focusLasted)
try { effects.seedLasted('afocus', JSON.parse(localStorage.getItem('focusLasted') ?? '[]') as number[]); } catch { /* none */ }
effects.onChange = (id, on) => {
  renderMapHealth();
  const d = effects.def(id);
  if (!on && d) { const ty = effects.typical(id); tell(`${d.name} has worn off${ty ? ` (it lasts about ${Math.round(ty / 60_000)} min)` : ''}.`); }
};
vitals.onRender = renderMapHealth;
/** Scar's health bar on the map (as in an encounter): green what's left, yellow what blows have taken since the game's last word. */
function renderMapHealth() {
  const box = document.getElementById('map-health');
  if (!box) return;
  const word = vitals.words().health;
  box.hidden = !word;
  if (!word) return;
  const g = scarHealth.word ? scarHealth.bar : { shown: vitalFill('health', word) ?? 1, est: vitalFill('health', word) ?? 1 };
  const name = document.createElement('div'); name.className = 'enc-top-name'; name.textContent = 'Scar';
  const bar = document.createElement('div'); bar.className = 'enc-top-bar';
  const w = document.createElement('span'); w.className = 'enc-word'; w.textContent = word;
  bar.append(...healthFill(g.shown, g.est, 'left', 'enc-top-fill'), w);
  box.title = `Health: ${word}${g.est < g.shown ? `\nYellow: about ${Math.round((g.shown - g.est) * 100)}% of his hit points taken by blows since, by what they said (a "health" confirms it once that's enough to change the word)` : ''}`;
  const mw = vitals.words().mana, fw = vitals.words().fatigue;
  box.replaceChildren(name, bar, ...(mw ? [manaBar(vitalFill('mana', mw) ?? 0.5, mw)] : []), ...(fw ? [fatigueBar(fw)] : []), ...effectIcons());
  renderLoadMeter();
  try { renderSteed(); } catch { /* (declared further down: not while this file is still loading) */ }
}
/** His load: the meter left of his portrait, from the game's encumbrance word (with the kilograms, where they're known). */
function renderLoadMeter() {
  const m = document.getElementById('hud-load'), fill = m?.firstElementChild as HTMLElement | null;
  if (!m || !fill) return;
  const w = vitals.words().encumbrance;
  m.hidden = !w;
  if (!w) return;
  const f = Math.max(0.04, Math.min(1, vitalFill('encumbrance', w) ?? 0));
  fill.style.height = `${Math.round(f * 100)}%`;
  fill.style.background = loadColor(f);
  const l = scarLoad(w);
  m.title = `Load: ${w}${l ? ` (${l.text})` : ''}${l?.tip ? `\n${l.tip}` : ''}`;
}
// ---- his steed's card, under his own: a smaller portrait, how tired, thirsty and hungry it is, and its saddlebag's load.
// The steed and its commands are a domain's (Bree's stable), not the mudlib's: "hpack" lists the saddlebag as a boxed
// table ("| augmented mail hauberk | Torso | 2 |"), or "The leather saddlebag (open) is empty."; "hglance" says
// "Your steed is very thirsty." / "…hungry." / "…not tired." (steed.ts).
let steedAskAt = 0, steedBagT = 0, steedLinkAt = 0; // (steedLinkAt: when the link last opened)
let steedRefused: { extra: number; at: number } | null = null;
/** Where his steed is, as the game's own lines say (steed.ts): kept over a reload. */
let steedWatch: SteedWatch = (() => { try { return JSON.parse(localStorage.getItem('steedWatch') ?? '') as SteedWatch; } catch { return { how: 'unknown' }; } })();
/** A room in a few words: its short name, or the start of its first sentence. */
const steedRoomName = (r: Room) => { const t = (r.short || r.name.split(/[.!?]/)[0]).replace(/\s+/g, ' ').trim(); return t.length > 48 ? `${t.slice(0, 46).replace(/\s+\S*$/, '')}…` : t; };
/** "in Edoras", but "on a grassy plain" as it is. */
const steedRoomIn = (r: Room) => { const n = steedRoomName(r); return /^(?:on|in|at|before|inside|outside|under|near|by|along|beside)\b/i.test(n) ? n[0].toLowerCase() + n.slice(1) : `in ${n}`; };
function steedSet(next: { state: SteedWatch; event?: SteedEvent } | SteedWatch) {
  const st = 'state' in next ? next.state : next, ev = 'state' in next ? next.event : undefined;
  if (st === steedWatch && !ev) return;
  steedWatch = st; localStorage.setItem('steedWatch', JSON.stringify(st));
  const s = supplies?.data.steed?.name;
  if (ev && s) {
    const at = st.roomId ? mapper.data.rooms[st.roomId] : undefined, where = at ? ` ${steedRoomIn(at)}` : '';
    // (it didn't follow: said loudly, at once, since nothing in the game says so; walked away from: said once, quietly)
    if (ev === 'behind') { alarm(); output.warn(`[ScottMud] The ${s} did not follow: it was left${where}.`); claudePanel?.note(`The ${s} did not follow Scar: it was left${where}. Click its card to walk back.`, 'error'); }
    else claudePanel?.note(`The ${s} is not being led: it stays${where}.`);
  }
  window.setTimeout(renderSteed, ev ? 0 : 300);
}
window.setInterval(() => { if (connected) steedSet(steedWatchTick(steedWatch, Date.now())); }, 1000);
function steedHere(): boolean {
  const s = supplies?.data.steed?.name, id = mapper.current?.id;
  if (!s) return false;
  if (steedWatch.how === 'riding' || steedWatch.how === 'leading' || steedWatch.how === 'unknown') return true;
  return !!id && (id === steedWatch.roomId || (lastContents.get(id)?.parts ?? []).some(p => counted(p).desc.toLowerCase() === s));
}
function steedNeed(need: SteedNeed, word: string) {
  if (!supplies) return;
  const v = supplies.data.steedVitals ?? { at: '' };
  supplies.data.steedVitals = { ...v, [need]: word, at: new Date().toISOString() };
  supplies.touch();
  renderSteed();
}
/** A line of the game's about his steed: its health ("The haughty sorrel horse is feeling very well."), its bag filled or emptied. */
function steedCardLine(t: string) {
  const s = supplies?.data.steed?.name;
  if (!s) return;
  if (steedStabled(t)) { supplies!.steedGone(); steedSet({ how: 'unknown' }); renderSteed(); return; }
  const nl = steedNeedLine(t);
  if (nl) steedNeed(nl.need, nl.word); // ("hglance", typed or asked quietly)
  // (anything put in or taken from the saddlebag: the bag listed again, a moment later)
  // full: "You didn't put anything in the leather saddlebag (open)." with things loose to put in it (seen live
  // 2026-12-25, two large steel shields refused): it holds what's in it, and less than that and the lightest of them
  if (/^You didn't put anything in the .*\bsaddlebag\b/i.test(t)) { // (the fill's own reply, whatever it was typed as: "fp")
    const loose = (supplies?.toSell() ?? []).filter(x => !/ \(in the .*\)$/.test(x)).map(x => oneOfItem(x.replace(/^\d+ × /, '')));
    const kgs = loose.map(n => { const it = equipment?.find(n); return it ? equipment!.weight(it)?.kg : undefined; }).filter((x): x is number => !!x);
    if (kgs.length) steedRefused = { extra: Math.min(...kgs), at: Date.now() };
  }
  if (/^You .*\bsaddlebag\b/i.test(t)) steedBagSoon();
  steedSet(steedWatchLine(steedWatch, s, t, mapper.current?.id));
}
function steedBagSoon() {
  window.clearTimeout(steedBagT);
  steedBagT = window.setTimeout(() => { if (connected && supplies?.data.steed) quietly('hpack', steedBagRead, false, postBattleFold()); }, 1500);
}
function steedBagRead(reply: string) {
  if (!supplies) return;
  const p = parseSaddlebag(reply);
  if (!p) return;
  const was = supplies.data.steedBag;
  supplies.data.steedBag = { bag: p.bag ?? was?.bag ?? 'leather saddlebag', contents: p.contents, at: new Date().toISOString() };
  // (it refused something as he filled it: it holds about what's in it now, and less than that and the refused thing)
  if (steedRefused && Date.now() - steedRefused.at < 15_000) {
    const bag = supplies.data.steedBag.bag, kg = packLoad(bag).kg, caps = (supplies.data.packCaps ??= {}), w = caps[bag];
    if (kg > 0) caps[bag] = { lo: Math.max(w?.lo ?? 0, kg), hi: Math.max(kg, Math.min(w?.hi ?? Infinity, kg + steedRefused.extra)), at: new Date().toISOString() };
    steedRefused = null;
  }
  supplies.touch();
  renderSteed();
}
/** Its vitals asked now and then while it's with him: every 90 s in a fight, 5 min otherwise. */
function steedAsk() {
  const s = supplies?.data.steed?.name;
  if (!s || !connected || !steedHere() || quiet || quietQueue.length || claudeBusy() || sellingNow) return;
  // (logged in again: the room he's in isn't known until the game has listed it. Asked before that, "What?" had the horse
  // he quit on forgotten, and where it stood, 2026-12-30)
  { const id = mapper.current?.id; if (steedLinkAt && !(Date.parse((id && lastContents.get(id)?.at) || '') > steedLinkAt)) return; }
  if (!supplies!.data.steedBag) steedBagSoon(); // (its bag not listed yet: once)
  if (Date.now() - steedAskAt < (encounter.active ? TIMED.steedVitals.fighting : TIMED.steedVitals.every)) return;
  steedAskAt = Date.now();
  // (a quiet command's reply may not pass the line reader: read here too)
  quietly('hglance', r => {
    // ("What?": the steed's commands are gone with it, so he has none: left behind before a quit, 2026-12-26. Unless
    // it's standing here, not led: then it's still his)
    if (/^What\?/m.test(r) && !/^Your (?:steed|horse|pony|mount)\b/im.test(r)) {
      // (on foot in a shop it was "What?" with the horse at his side, and "hpack" answered: 2026-12-29. A bag that
      // can still be looked in is still his)
      quietly('hpack', bag => {
      if (parseSaddlebag(bag)) { steedBagRead(bag); return; }
      const id = mapper.current?.id;
      if (!(id && (lastContents.get(id)?.parts ?? []).some(p => counted(p).desc.toLowerCase() === s))) { const was = steedWatch.roomId ? mapper.data.rooms[steedWatch.roomId] : undefined; supplies?.steedGone(); steedSet({ how: 'unknown' }); renderSteed(); claudePanel.note(was ? `The ${s} is no longer ${steedRoomIn(was)}, where it was left: its card is gone.` : `No ${s.replace(/^(?:an?|the) /i, '')} any more ("hglance" is "What?"): its card is gone.`); }
      }, false, gagFold(`Assessing the ${s.replace(/^(?:an?|the) /i, '')}`));
      return;
    }
    for (const l of r.split('\n')) { const nl = steedNeedLine(l); if (nl) steedNeed(nl.need, nl.word); }
  }, false, gagFold(`Assessing the ${s.replace(/^(?:an?|the) /i, '')}`));
}
window.setInterval(steedAsk, 20_000);
/** The steed's card: under Scar's, smaller; health, then fatigue, then the saddlebag's load. */
function renderSteed() {
  const box = document.getElementById('hud-steed');
  const s = supplies?.data.steed;
  if (!box) return;
  box.hidden = !s;
  if (!s) return;
  const v = supplies!.data.steedVitals, bag = supplies!.data.steedBag;
  const here = steedHere();
  box.classList.toggle('away', !here);
  box.classList.toggle('behind', !here && !!steedWatch.behind);
  const stands = !here && steedWatch.roomId ? mapper.data.rooms[steedWatch.roomId] : undefined;
  box.onclick = stands ? () => travelTo(stands) : null;
  box.style.cursor = stands ? 'pointer' : '';
  // the load: what's in the bag by the Codex's weights, against what it's been learnt to hold
  const { kg, unweighed, capKg } = bag ? packLoad(bag.bag) : { kg: 0, unweighed: 0, capKg: null };
  const load = document.createElement('div'); load.className = 'steed-load';
  const lf = document.createElement('div'); lf.className = 'hud-load-fill';
  const f = capKg ? Math.max(0.04, Math.min(1, kg / capKg)) : bag?.contents.length ? 0.5 : 0.04;
  lf.style.height = `${Math.round(f * 100)}%`; lf.style.background = loadColor(f);
  load.append(lf);
  const n = (bag?.contents ?? []).reduce((a, c) => a + c.count, 0);
  load.title = bag ? `Saddlebag: ${n ? `${n} thing${n === 1 ? '' : 's'}, about ${kg.toFixed(1)} kg${unweighed ? ` (and ${unweighed} not weighed yet)` : ''}` : 'empty'}${capKg ? ` of about ${capKg.toFixed(0)} kg` : n ? '\nWhat it holds isn\'t known yet (learnt when it refuses something): the bar is a guess' : ''}${n ? `\n${bag.contents.map(c => `${c.count > 1 ? `${c.count} × ` : ''}${c.name}`).join(', ')}` : ''}` : 'Saddlebag: not listed yet ("hpack")';
  const pic = document.createElement('div'); pic.className = 'steed-portrait';
  const url = mobPicture(s.name);
  if (url) pic.style.backgroundImage = `url("${url}")`; else pic.textContent = '🐎';
  pic.title = `${s.name}${here ? '' : stands ? ` (${steedWatch.behind ? 'it did not follow: left' : 'left'} ${steedRoomIn(stands)}: click to walk there)` : ' (not here)'}`;
  const side = document.createElement('div'); side.className = 'steed-vitals';
  const name = document.createElement('div'); name.className = 'enc-top-name'; name.textContent = s.name.replace(/\b\w/g, c => c.toUpperCase());
  side.append(name);
  if (stands) { const w = document.createElement('div'); w.className = 'steed-where'; w.textContent = `${steedWatch.behind ? 'Left behind' : 'Left'} ${steedRoomIn(stands)}`; side.append(w); }
  // (tired, thirsty, hungry, top to bottom: each full when it's not at all, draining as the need grows)
  const COLOR: Record<SteedNeed, string> = { tired: '#e0a526', thirsty: '#4aa3d9', hungry: '#b9853e' };
  const when = v?.at ? ` (hglance, ${new Date(v.at).toLocaleTimeString()})` : '';
  for (const need of STEED_NEEDS) {
    const w = v?.[need];
    side.append(w ? vitalBar(steedNeedFill(w), w, COLOR[need], `${need[0].toUpperCase()}${need.slice(1)}: ${w}${when}`) : vitalBar(0, `${need}: not known yet`, COLOR[need], `Read from "hglance" (asked every few minutes while it's with him)`));
  }
  box.replaceChildren(load, pic, side);
}
/** His active effects, a row of small icons under his bars: each with what's left of it as a dial, dimmed and
 *  pulsing once the game warns it's fading. */
function effectIcons(): HTMLElement[] {
  const ids = effects.active();
  // (herbs' effects too: declared further down, so not while this file is still loading)
  let herbal: HTMLElement[] = [];
  try { herbal = herbEffectIcons(); } catch { /* not yet */ }
  if (!ids.length && !herbal.length) return [];
  const row = document.createElement('div'); row.className = 'effect-row';
  row.append(...herbal);
  const mins = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);
  for (const id of ids) {
    const d = effects.def(id)!, st = effects.on.get(id)!;
    const el = document.createElement('div'); el.className = `effect-icon${st.fading ? ' fading' : ''}`;
    const left = effects.left(id), ty = effects.typical(id);
    if (left !== null && ty) el.style.setProperty('--left', String(Math.max(0, Math.min(1, left / ty))));
    else el.classList.add('no-dial');
    const ic = document.createElement('span'); ic.textContent = d.icon; el.append(ic);
    el.title = [`${d.name}${st.fading ? ' (fading)' : ''}`, d.what,
      st.fromStart ? `On for ${mins(Date.now() - st.since)}.` : 'Seen on him ("exa me"); when it began isn\'t known.',
      left !== null ? `About ${mins(left)} left (it has lasted about ${mins(ty!)}, ${effects.timesMeasured(id)} timed).` : ty ? '' : 'How long it lasts isn\'t known yet: learnt the first time its start and end are both seen.',
      st.fading ? 'The game has warned it\'s fading.' : ''].filter(Boolean).join('\n');
    row.append(el);
  }
  return [row];
}
/** His fatigue bar, under mana (on the map and in an encounter): full = rested, with what rest would take in its tooltip. */
function fatigueBar(word: string): HTMLElement {
  return vitalBar(vitalFill('fatigue', word) ?? 0.5, word, '#e0a526', ['Fatigue: ' + word, vitalTip('fatigue', word)].filter(Boolean).join('\n'));
}
vitals.tipFor = (k, w) => (k === 'encumbrance' ? scarLoad(w)?.tip : undefined) ?? vitalTip(k, w);
// the inventory's load bar: kilograms carried / what he can carry, not the game's word (that's in its tooltip)
vitals.labelFor = (k, w) => (k === 'encumbrance' ? scarLoad(w)?.text : undefined);
let automation: Automation;
let mapper: Mapper;
let mapView: MapView;
let agent: Agent;
let transcriber: Transcriber;
let search: MapSearch;
let claudePanel: ClaudePanel;
let quests: QuestBook;
/** Scar growing (stats, training, items…): blocked quests get flagged to be looked at again. */
let growth: GrowthWatch | undefined;
let supplies: Supplies | undefined;
/** His team (GMCP char.team): each teammate's health and whom they fight (team.ts). Up here: the GMCP handler and the
 *  fight's lines reach it before the rest of the file has run. */
const team = new Team();
/** Joining a teammate's fight by himself (assist): on unless the player turned it off. */
let autoAssist = localStorage.getItem('autoAssist') !== 'off';
/** Rooms' territories, as the NPC Codex reads them (npcs.territoryOf): forgotten whenever the map changes. (Up here: the map
 *  can change while this file is still loading.) */
const territories = new Map<string, { key: string; name: string; sec?: string } | undefined>();
// (herb state read by panels that draw while this file is still loading: up here, see renderSpells)
/** Create herb run, going: how far it has got, and whether he has asked it to stop. */
let herbSurveying: { stop: boolean; checked: number; spots: number } | null = null;
let herbRun: { zone?: string; visited: Set<string>; stop: boolean; found: number; searched: number } | null = null;
/** A loot run, going (lootrun.ts): where, how far it has got, and why it was told to stop. */
let looting: { area: string; stop: string | null; p?: LootProgress } | null = null;
let wantedCache: { at: number; map: Map<string, string[]> } | null = null;
const COMPONENT_LOW = 3;
/** A herb-panel redraw the spells asked for, waiting for the next tick (see renderSpells). */
let herbsFromSpells = 0;
/** Herbs/Components categories folded away by a click on their heading: kept between sessions. (Up here: the panels
 *  render while this file is still loading, and reading it before its line throws.) */
const herbGroupsShut = new Set<string>(JSON.parse(localStorage.getItem('herbGroupsShut') ?? '[]') as string[]);
let suppliesSaveTimer: number | undefined;
let finances: Finances | undefined;
let financesSaveTimer: number | undefined;
/** Columns Genesis lays its text out for, and the least width the game output gets for them (see fitColumns). */
const GAME_COLUMNS = 80;
let leftMin = 0;
let fitColumns: () => void = () => {};
let gameVerbs: GameVerbs | undefined;
let gameVerbsSaveTimer: number | undefined;
let character: Character | undefined;
let characterSaveTimer: number | undefined;
let stats: Stats | undefined;
let statsSaveTimer: number | undefined;
let growthSaveTimer: number | undefined;
let questView: QuestView;
let library: Library;
let guides = new Guides(null);
let links: Links;
let correlator: Correlator;
let connView: ConnectionsView | undefined;
let linksSaveTimer: number | undefined;
let libraryView: LibraryView | undefined;
let librarySaveTimer: number | undefined;
let pictures: RoomPictures | undefined;
/** Each area's art style guide (written by Claude in /maintain): every room picture in the area is painted to match. */
interface ArtStyle { guide: string; anchor?: string; at: string }
let artStyles: { zones: Record<string, ArtStyle> } = { zones: {} };
const saveArtStyles = () => mud.saveStore('artstyles', artStyles);
let roomDetails: RoomDetails | undefined;
let questSaveTimer: number | undefined;
let players: Players;
let conversations: Conversations | undefined;
let lore: Lore | undefined;
let convSaveTimer: number | undefined;
let playersView: PlayersView | undefined, whoView: WhoView | undefined;
let npcs: Npcs | undefined;
let npcsView: NpcsView | undefined;
let latencyView: LatencyView | undefined;
let npcsSaveTimer: number | undefined;
/** The level an appraise enemy lesson would bring, from the last guild skill list seen. */
let appraiseNext: string | null = null;
/** The level an appraise object lesson would bring, from the last guild skill list seen. */
let objectNext: string | null = null;
/** The level a trading lesson would bring. */
let tradingNext: string | null = null;
let playersSaveTimer: number | undefined;
let playerWatcher: PlayerWatcher | undefined;
/** The lines after a room's exits line, until the prompt: what (and who) is in the room. */
let inRoomContents = false;
const gmcpLatest = new Map<string, unknown>();

// ------------------------------------------------------------------ text pipeline
let buffer = '';
let partialTimer: number | undefined;

let lastLine = '';

// ------------------------------------------------------------------ quest completions
// The last few minutes of play (commands and game lines), so when a quest is solved what led to it
// and what the game said can be kept with the quest.
const recentPlay: { t: number; cmd?: string; line?: string; room?: string }[] = [];
function notePlay(e: { cmd?: string; line?: string }) {
  if (e.cmd) { possessionsCommand(e.cmd); herbCommand(e.cmd); }
  if (e.cmd && /^\s*sell\b/i.test(e.cmd)) sellRecheck();
  if (e.cmd) { seenCommand(e.cmd); packPutCommand(e.cmd); growth?.onCommand(e.cmd); supplies?.onCommand(e.cmd); finances?.onCommand(e.cmd); gemBankCommand(e.cmd); herbTyped(e.cmd); if (herbUsePending && !/^\s*(?:eat|apply|chew|smoke|inhale|drink|open|get|close)\b/i.test(e.cmd)) herbUsePending.moved = true; /* (a command after the herb: what follows is its reply, not the herb's) */ herbSearchCommand(e.cmd); searchSent(e.cmd); herbShowCommand(e.cmd); { const c = /^\s*cast\s+(\w+)\s*$/i.exec(e.cmd); const sp = c ? supplies?.data.spells?.[c[1].toLowerCase()] : undefined; if (sp && isCombatSpell(sp)) combatLog?.specialCast(sp.name); } } else if (e.line) { fareLine(e.line.replace(/^(?:>\s*)+/, '').trim()); packFillLine(e.line.replace(/^(?:>\s*)+/, '').trim()); supplies?.steedLine(e.line.replace(/^(?:>\s*)+/, '').trim()); steedCardLine(e.line.replace(/^(?:>\s*)+/, '').trim()); possessionsLine(e.line.replace(/^(?:>\s*)+/, '').trim()); skillsLine(e.line); xpMeter?.line(e.line); packCapacityLine(e.line); supplies?.qlistLine(e.line); herbLine(e.line); landTimeLine(e.line); gearHarmLine(e.line); const blow = combatLog?.line(e.line, { foeKey: fightFoeKey, armourAt, wielded: () => supplies?.data.wielded ?? [], fight: fightNow }); if (combatLog?.lastKind) output.markRecent(e.line, combatLog.lastKind === 'mine' ? 'blow-mine' : 'blow-theirs'); if (blow || combatLog?.lastKind) consoles.moveRecent(e.line); customBlow(); if (/^(?:>\s*)*You killed\b/.test(e.line)) combatLog?.flush(); growth?.onLine(e.line); stoneLine(e.line); grindLine(e.line); daytime.line(e.line); herbEffectLine(e.line); herbVerbLine(e.line); herbIdentifyLine(e.line); herbShopLine(e.line); meditateLine(e.line); hotSignLine(e.line); herbSearchLine(e.line); spellLine(e.line); effectLine(e.line); encounterLine(e.line); equipLoot(e.line); itemSources(e.line); keepBought(e.line); lootLine(e.line); const a = APPRAISE_NEXT.exec(e.line.trim()); if (a) appraiseNext = a[1].toLowerCase(); const o = /^Appraise object\s+(?:\d+ [pgsc]\s+)*\s*([a-z]+ [a-z]+)\s{2,}[a-z]+ [a-z]+\s*$/i.exec(e.line.trim()); if (o) objectNext = o[1].toLowerCase(); const tr = /^Trading\s+(?:\d+ [pgsc]\s+)*\s*([a-z]+ [a-z]+)\s{2,}[a-z]+ [a-z]+\s*$/i.exec(e.line.trim()); if (tr) tradingNext = tr[1].toLowerCase(); }
  recentPlay.push({ t: Date.now(), room: mapper?.current?.id, ...e });
  const cut = Date.now() - 3 * 60_000;
  while (recentPlay.length && (recentPlay[0].t < cut || recentPlay.length > 1500)) recentPlay.shift();
}
/**
 * The skills list ("skills"), two to a line: "Appraise object: superior journeyman*  Location sense: novice
 * amateur" (cmd/live/state.c, ranks from lib/skill_raise.c sk_rank). The skills the Codex's readings depend on
 * are taken from it: appraise object (weight, volume, comparisons), appraise value (worth), trading (sales).
 */
function skillsLine(line: string) {
  if (!equipment) return;
  const E = equipment;
  for (const m of line.matchAll(/([A-Z][a-z]+(?: [a-z]+)*):\s+((?:[a-z]+ )?[a-z]+)\*?(?=\s{2,}|\s*$)/g)) {
    const [, name, rank] = m;
    if (skillLevel(rank) === null) continue;
    const n = name.toLowerCase();
    E.setSkillRank(n, rank); // (every skill: weapon skills set how sharp a weapon compare is)
    if (n === 'appraise object' && E.skill !== rank) { E.setSkill(rank); tell(`Codex: Scar's appraise object is ${rank} (level ${skillLevel(rank)}).`); }
    else if (n === 'appraise value' && E.data.valueSkill !== rank) { E.setValueSkill(rank); tell(`Codex: Scar's appraise value is ${rank} (level ${skillLevel(rank)}): what appraisals say things are worth is judged by it.`); }
    else if (n === 'herbalism' && supplies && supplies.data.herbalismRank !== rank) { const had = supplies.data.herbalismRank; supplies.data.herbalismRank = rank; if (had) herbalismImproved(); else supplies.touch(); }
    else if (n === 'trading' && E.trading !== rank) { E.setTrading(rank); tell(`Codex: Scar's trading is ${rank} (level ${skillLevel(rank)}).`); }
  }
}
let lastLoginAt = 0;
let completionTimer: number | undefined;
/** A quest was just solved: in a few seconds (for what the game says after), keep the last 90 s or so. */
function questSolved(amount?: string) {
  if (completionTimer !== undefined) return; // the line and the experience vital arrive together: one is enough
  const at = Date.now();
  completionTimer = window.setTimeout(() => {
    completionTimer = undefined;
    const win = recentPlay.filter(e => e.t >= at - 90_000 && e.t <= at + 8_000);
    const roomId = [...win].reverse().find(e => e.cmd && e.t <= at && e.room)?.room ?? mapper.current?.id;
    const questId = agent?.questInHand();
    const c = quests.addCompletion({
      at: new Date(at).toISOString(), roomId, roomName: roomId ? mapper.data.rooms[roomId]?.name : undefined, amount,
      text: completionText(win), questId, how: 'live',
    });
    const q = c.questId ? quests.get(c.questId) : undefined;
    tell(q ? `Quest solved: what the game said is saved with "${quests.label(q)}" (marked solved).` : `Quest solved: what the game said is saved as ${c.id}; Claude (or you) can attach it to its quest.`);
  }, 8_000);
}
/** Mail asking for its subject or who else gets it (genesis-mudlib/secure/mail_reader.c): the answer's the game's, word for word. */
const MAIL_ASK = /^(?:>\s*)*(?:Subject|CC): ?$/;
const PASSWORD_RE = /pass(?:word|phrase)[^:]*:\s*$/i;

/**
 * How a game line should look in a busy place: passers-by coming and going, riders, followers and distant
 * shouts faded ('ambient'); the conversation Scar is in picked out ('talk' for the others, 'talk-self' for
 * his own). The conversation itself is recorded here too (see conversations.ts).
 */
const PASSING = /^(?:An?|The)\s+[\w' -]+? (?:arrives|leaves|has arrived|rides|is riding|flies|follows|leaves following|arrives following|arrives riding|starts leading|stops leading|mounts|dismounts|enters|wanders)\b|^[A-Z][a-z']+ (?:arrives|leaves|rides|mounts|dismounts)\b|^An? (?:male |female )?[\w-]+ voice (?:shouts|yells|cries)\b|\b(?:flies|fly) overhead\b|\bblows in from\b|\bbriefly visible\b/;
function lineLook(plain: string): string | undefined {
  const t = plain.replace(/^(?:>\s*)+/, '').trim();
  if (!t) return undefined;
  const conv = conversations?.line(t, mapper.current?.id, mapper.current ? roomTitle(mapper.current) : undefined);
  if (conv) { const c = conversations!.current; const me = conversations!.self(); return c && c.lines.at(-1)?.who === me ? 'talk-self' : 'talk'; }
  if (PASSING.test(t) && !/\b(?:attacks?|you)\b/i.test(t)) {
    // (someone in the conversation leaving isn't background)
    const c = conversations?.current;
    if (c && c.people.some(p => t.toLowerCase().includes(p.toLowerCase()))) return undefined;
    return 'ambient';
  }
  return undefined;
}

/** A command that only asks (nothing changes): ScottMud's own sends of these are its checks, gagged with their replies. */
const CHECK_CMD = /^(?:i|inv|inventory|qlist|spells|help .+|stats(?: reset)?|skills|score|health(?: .+)?|exa(?:mine)? .+|look(?: (?:in|at) .+)?|l(?: (?:in|at) .+)?|appraise .+|compare .+|account|v)$/i;
const isCheckCmd = (cmd: string) => CHECK_CMD.test(cmd.trim());
/** Replies expected to checks sent straight out (health: in a fight, not through the queue): gagged when they come. */
const gagExpect: { re: RegExp; until: number }[] = [];
let gagPromptNext = false;
/** Whether this line is one of ScottMud's checks' replies (or the prompt that ends one): hidden from the game window. */
function checkGag(plain: string, isPrompt: boolean): boolean {
  const q = quiet;
  const absorbed = quietLine(plain, isPrompt);
  foldNow = absorbed && q?.fold && foldTakes(q.cmd, plain.replace(/^(?:>\s*)+/, '').trim(), q.askedIn) ? q.fold : null;
  const t = plain.replace(/^(?:>\s*)+/, '').trim();
  if (absorbed && q && !q.mine && (isCheckCmd(q.cmd) || (statWatching && /^(?:meditate|rise)$/.test(q.cmd)))) { gagPromptNext = !isPrompt; return true; }
  if (isPrompt) { const g = gagPromptNext && !t; gagPromptNext = false; return g; }
  const now = Date.now();
  for (let i = gagExpect.length - 1; i >= 0; i--) if (gagExpect[i].until < now) gagExpect.splice(i, 1);
  const i = gagExpect.findIndex(g => g.re.test(t));
  if (i >= 0) { gagExpect.splice(i, 1); gagPromptNext = true; return true; }
  return false;
}
/**
 * The game's pager (std/player/more.c): a long text stops every page at "-- More -- 30/244 -- (<cr> t b r n a <num> q x
 * !<cmd> h ?) --" and takes the next line typed as its key; anything it doesn't know (a command: "spells") is swallowed
 * and the prompt shown again. ScottMud's output scrolls, so the pager only gets in the way: "a" ("display all the text
 * remaining if it isn't too much") is sent for it at once, and the whole text comes. If that's refused ("Cannot print
 * remainder"), the pager asks again: then a page at a time (<cr>). Not while Claude is reading: its own reader pages
 * through (agent.ts).
 */
let pagerOpen = false, pagerAllAt = 0;
/** The game's own text editor (texteditor.ts): open while he writes a bug report, a note or a mail. */
const editor = new TextEditor();
const EDITOR_KEY = 'gameEditorOpen'; // (kept over a reload of the window: the game doesn't say its prompt again)
function editorChanged() {
  if (editor.open) sessionStorage.setItem(EDITOR_KEY, '1'); else sessionStorage.removeItem(EDITOR_KEY);
  if (editor.open) { if (walk.active || walk.queue.length || voyage) walk.stop(false); output.system('Writing in the game: each line you enter here goes into the text as you typed it. ** on a line of its own finishes it, ~q cancels it.'); return; }
  // (what waited while he wrote: a moment later, or this very prompt would be taken for its reply's end)
  window.setTimeout(() => { if (editor.open || !inGame) return; for (const c of heldSends.splice(0)) claudeSend(c); nextQuiet(); }, 300);
}
/** A line he typed while the editor is open: into the text, word for word. */
function editorType(line: string) {
  if (promptWaiting() || isEditorPrompt(stripAnsi(buffer))) onPrompt();
  lastTypedAt = Date.now();
  if (settings.echoCommands) echoCmd(line);
  window.mud.send(line, false);
}
let editorSaidAt = 0;
/** Something other than his typing (a click on the map, a button) would have gone into the text: said, not sent. */
function editorRefused(cmd: string) {
  if (Date.now() - editorSaidAt > 1500) output.system(`Not sent: "${cmd.trim()}". Scar is still writing in the game's editor: ** on a line of its own finishes the text, ~q cancels it.`);
  editorSaidAt = Date.now();
}
function pagerLine(plain: string, isPrompt: boolean) {
  const t = plain.replace(/^(?:>\s*)+/, '').trim();
  if (!PAGER_RE.test(t)) { if (isPrompt) pagerOpen = false; return; } // (an ordinary prompt: the pager has closed)
  pagerOpen = true;
  if (REPLAY || !connected || claudePanel?.running) return;
  const key = Date.now() - pagerAllAt < 3000 ? '' : 'a';
  if (key) pagerAllAt = Date.now();
  window.setTimeout(() => {
    if (!pagerOpen || !connected) return;
    const id = mapper.noteCommand(key);
    if (id >= 0) transcriber.sent(id, key, 'player', mapper.current, Object.keys(mapper.current?.exits ?? {}));
    mud.send(key, false);
  }, 50);
}
function processLine(raw: string, isPrompt: boolean) {
  pagerLine(stripAnsi(raw), isPrompt);
  const plain = stripAnsi(raw);
  if (editor.line(plain, isPrompt)) editorChanged();
  if (!isPrompt) searchBusyLine(plain);
  if (plain.trim()) lastLine = plain;
  const segs = ansi.parse(raw);
  const trig = automation.matchTriggers(plain);
  // ScottMud's own checks (the inventory, qlist, a look in a container, appraisals, stats, health…): their replies are
  // read for what they need, and shown like everything else: nothing the game sends is hidden (the player's wish,
  // 2026-12-25). checkGag still runs for the quiet queue's reading of the reply.
  checkGag(plain, isPrompt);
  const fold = foldNow;
  if (isPrompt) gameVerbs?.prompt(); else gameVerbs?.line(plain);
  const look = isPrompt && !plain.replace(/^(?:>\s*)+/, '').trim() ? undefined : lineLook(plain);
  // misses (the game's gagmisses is off so the combat log can count them): read, not shown
  // misses: never in the main console; the combat console shows them when there is one. Any other line a console's
  // filter takes goes there instead of the main console (consoles.ts).
  // (panic back to nothing, std/combat/cbase.c cb_add_panic: every few rounds of a fight, and the Panic bar shows it)
  // (he panicked and ran, cmd/live and std/combat/cbase.c run_away: where he ends up is no portal of the last command)
  // (std/combat/cbase.c cb_run_away: he's sent out of random exits until one takes him, the new room shown, and only
  // then "Your legs run away with you!": the arrival is put right as a flee, mapper.ts fled())
  if (!isPrompt && /^(?:>\s*)*Your legs run away with you!/.test(plain)) { const d = mapper.fled(); if (d !== null) tell(`(map: he fled ${d}: the step put on the map as he ran is set right)`); }
  if (fold) { fold.add(segs, trig.highlight, isPrompt ? 'prompt' : undefined); output.clearPartial(); } // (a folded check's reply: inside its fold; its prompt, shown as it came before its end was known, taken back out of the game window)
  else {
    // (every line shown: in a console whose filter takes it (a miss in the combat console), else in the main one)
    const miss = !isPrompt && isMissLine(plain), cls = [isPrompt ? 'prompt' : '', look ?? ''].filter(Boolean).join(' ') || undefined;
    const t0 = plain.replace(/^(?:>\s*)+/, '').trim();
    const taken = !isPrompt && consoles.route(t0, o => o.append(segs, trig.highlight, cls), miss || foeLine(t0));
    if (!taken) output.append(segs, trig.highlight, cls);
  }
  agent?.onLine(plain, isPrompt);
  transcriber?.line(plain, isPrompt);
  mapper.feedLine(plain, isPrompt);
  if (plain.trim() && !isPrompt) for (const f of [...lineWaiters]) f(plain.trim());
  if (plain.trim() && !isPrompt) onShipLine(plain);
  if (playerWatcher) {
    // The room's contents end at its prompt: who's living there is read then.
    const closeContents = () => {
      if (!contentsNow) return;
      // who's living: the game lists a room's things in one sentence, then its living in the next; with only one
      // line, it's whatever the Codex, a name or a creature word says is living
      // (the room's info came after its text (at login): the contents were the new room's)
      if (mapper.current && mapper.current.id !== contentsNow.roomId && roomSeen.at >= contentsNow.at) contentsNow.roomId = mapper.current.id;
      const cn = contentsNow, lines = cn.lines;
      const living = (lines.length >= 2 ? lines.slice(1).flat() : (lines[0] ?? []).filter(p => livingGuess(p, cn.roomId))).filter(p => !/\bcorpses?\b/i.test(p)).map(p => counted(p).desc);
      roomPeople.set(cn.roomId, [...new Set(living)]);
      { const n = new Map<string, number>(); for (const p of (lines.length >= 2 ? lines.slice(1).flat() : lines[0] ?? [])) { const c = counted(p); if (living.includes(c.desc)) n.set(c.desc, (n.get(c.desc) ?? 0) + c.n); } livingCount.set(cn.roomId, n); }
      roomItems.set(cn.roomId, [...new Set(cn.parts.filter(p => !/\bcorpses?\b/i.test(p) && !living.includes(counted(p).desc)).map(p => counted(p).desc))]);
      lastContents.set(cn.roomId, { at: new Date().toISOString(), parts: cn.parts, living: [...new Set(living)] });
      shipAt.delete(cn.roomId); // (what's here now says whether a ship is in)
      noteSightings(cn.roomId, cn.parts.filter(p => !living.includes(counted(p).desc)), new Date().toISOString());
      if (cn.roomId === roomSeen.id) roomSeen.read = true;
      contentsNow = null; saveContents(); renderHere();
      void groundLoot(cn.roomId, cn.parts, [...new Set(living)]);
    };
    // (the prompt glued to the next line: "> The hungry male halfling says: …" is the prompt, then someone talking. Read
    // as more of the contents, the room's living became the chatter, and nobody in it was sized up, 2026-12-26)
    if (!isPrompt && inRoomContents && /^>\s*\S/.test(plain)) { closeContents(); inRoomContents = false; }
    const t = plain.replace(/^(?:>\s*)+/, '').trim();
    // (a room whose only way out is a door says so in a line of its own and has no "obvious exits" line: the Herb
    // store, "There is an open wooden door leading north." Its contents follow it just the same)
    const exitsLine = settings.mapper.exitsRegex.some(s => { try { return new RegExp(s).test(t); } catch { return false; } }) || DOOR_EXIT.test(t);
    // (when the room last changed, as the lines saw it: at login the game sends the room's text before its room info)
    if (mapper.current && mapper.current.id !== roomSeen.id) {
      if (supplies?.data.steed) steedSet(steedWatchEntered(steedWatch, roomSeen.id || undefined, mapper.current.id, Date.now()));
      visit = new Visit(mapper.current.id); doorAt.delete(mapper.current.id);
      Object.assign(roomSeen, { id: mapper.current.id, at: Date.now(), text: false, read: false });
    }
    if (!isPrompt && t) roomSeen.text = true;
    if (mapper.current && !isPrompt) doorLine(t, mapper.current.id);
    playerWatcher.line(plain, inRoomContents && !exitsLine, isPrompt);
    if (inRoomContents && !exitsLine && !isPrompt && npcs && !movedLine(t)) for (const part of splitContents(t)) npcs.seen(part, mapper.current?.id);
    // the people in the room's contents ("A tall male human", never a player, who shows by name): each to be examined while describing it
    if (!isPrompt && !inRoomContents && mapper.current) livingMoved(t, mapper.current.id);
    if (exitsLine && !isPrompt && mapper.current) { roomPeople.set(mapper.current.id, []); roomItems.set(mapper.current.id, []); contentsNow = { roomId: mapper.current.id, parts: [], lines: [], at: Date.now() }; }
    else if (inRoomContents && !isPrompt && contentsNow && mapper.current?.id === contentsNow.roomId && t && !NOT_CONTENTS.test(t) && !movedLine(t)) { const ps = splitContents(t); contentsNow.parts.push(...ps); contentsNow.lines.push(ps); }
    if (isPrompt && inRoomContents && contentsNow) closeContents();
    // (a room with no exits line, a ship's deck, has no listing read: what was kept of it from before isn't known to
    // be there now. The sloop's deck kept three captains and two ships from earlier trips, and they were sized up as
    // "seventh thing", "eighth thing"…, 2026-12-28)
    if (isPrompt && mapper.current && roomSeen.id === mapper.current.id && roomSeen.text && !roomSeen.read && !contentsNow) {
      const id = mapper.current.id;
      roomSeen.read = true;
      roomPeople.set(id, []); roomItems.set(id, []); livingCount.set(id, new Map());
      lastContents.set(id, { at: new Date().toISOString(), parts: [], living: [] });
      saveContents(); renderHere();
    }
    if (isPrompt) inRoomContents = false; else if (exitsLine) inRoomContents = true;
  }
  vitals.feedLine(plain);
  packFloorLine(plain);
  { const b = blowShare(plain); if (b?.dir === 'in') { scarHealth.hit(b.pct); vitals.refresh(); if (encounter.active) encounterView?.render(); if (scarHealth.shouldAsk()) askScarHealth(); } }
  { const h = HEALTH_SELF.exec(plain.replace(/^(?:>\s*)+/, '').trim()); if (h && scarHealth.confirm(h[1])) { vitals.feedGmcp({ health: h[1].trim().toLowerCase() }); if (encounter.active) encounterView?.render(); } }
  // (the game's own line wrapping is off: every event comes on one line)
  if (!isPrompt && /^(?:>\s*)*You killed\b/.test(plain)) { postBattle = { at: Date.now(), roomId: mapper.current?.id }; window.setTimeout(() => xpStatsCheck(true), 1500); }
  if (!isPrompt) { loginLine(plain.replace(/^(?:>\s*)+/, '').trim()); const rk = supplies?.recoveredLine(plain); if (rk?.length) rekeepSoon(rk); }
  if (!isPrompt) { overheard(plain); contentsEvent(plain); if (supplies?.onItemEvent(plain)) window.setTimeout(keepImbued, 400); }
  // a skill standing in the way here, in reply to a command just sent: the room is due another look once Scar trains it
  if (!isPrompt && mapper.current && Date.now() - mapper.lastCommandAt < 6000) {
    const t = plain.replace(/^(?:>\s*)+/, '').trim();
    const sk = t ? skillGate(t) : null;
    if (sk) mapper.addSkillGate(mapper.current.id, { skill: sk, rev: growth?.trained(sk) ?? 0, text: t, cmd: mapper.lastCommand });
  }
  if (/\blinkdead\b|\binstantly connecting\b|\byou (?:reconnect|take over your|regain control of your)\b/i.test(plain)) linkdeadAt = Date.now();
  if (isPrompt && compareAsk?.lines.length) compareAsk.closed = true; // the compare reply is over (an examine may follow)
  const lampEv = supplies?.onLine(plain);
  if (!isPrompt) { finances?.line(plain, mapper.current ? roomTitle(mapper.current) : undefined); if (!(Date.now() < statRaisedUntil && isMeditationLine(plain))) stats?.line(plain); character?.line(plain); } else finances?.prompt();
  // Scar died: his stats shrank, mostly inside their steps (std/player/death_sec.c): meditation's readings of them no longer hold
  if (!isPrompt && /^You (?:die|are dead)\b/.test(plain.replace(/^(?:>\s*)+/, '').trim()) && Date.now() > replayingUntil) stats?.died();
  if (lampEv) onLampEvent(lampEv);
  if (lampEv === 'inventory') roomDetails?.refresh(); // (a command that needs something held)
  if (!isPrompt && plain.trim()) { notePlay({ line: plain }); if (/^(?:>\s*)*You feel more experienced!\s*$/.test(plain.trim())) questSolved(); }
  for (const c of trig.commands) sendCommand(c, true);
}

function onText(text: string) {
  buffer += text;
  let nl: number;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    processLine(buffer.slice(0, nl), false);
    buffer = buffer.slice(nl + 1);
  }
  window.clearTimeout(partialTimer);
  if (buffer) {
    // Show the unfinished line now (copy the parser so styles aren't applied twice). Not while a folded check's reply
    // is arriving: it would show in the game window, then move into the fold when the line is whole (the flicker the
    // player saw, 2026-12-27)
    if (quietFoldAnswering()) output.clearPartial(); else output.setPartial(ansi.clone().parse(buffer));
    lastLine = stripAnsi(buffer);
    // No GA/EOR? Treat a stalled line that looks like a prompt (or the "-- More --" pager) as one.
    partialTimer = window.setTimeout(() => {
      if (buffer && (new RegExp(settings.mapper.promptRegex + '\\s*$').test(stripAnsi(buffer)) || PAGER_RE.test(stripAnsi(buffer).trim()) || isEditorPrompt(stripAnsi(buffer)))) onPrompt();
    }, 250);
  } else output.clearPartial();
}

function onPrompt() {
  if (herbUsePending?.ate) herbUsePending.closed = true; // (the herb's reply is over: herbEffectLine)
  window.clearTimeout(partialTimer);
  processLine(buffer, true);
  buffer = '';
}

// ------------------------------------------------------------------ light: the lamp
// ScottMud keeps Scar's lamp itself as he moves, whoever is walking: lit on stepping into a dark room,
// put out on stepping into one known to be lit (oil is precious), refilled from a flask when it runs
// low or goes out, and empty flasks dropped. At login it reads the inventory and says if Scar is short of
// a lamp, oil or food.
let loginCheck = false;
/** The window just reloaded and the live session is being replayed to it (its login isn't a new one). */
let replayingUntil = 0;
/** When the game last said Scar was taking his linkdead body back. */
let linkdeadAt = 0;
/** When the last supply check started (it shows on the map until the inventory comes back). */
let checkStartedAt = 0;
let lampLast = { cmd: '', at: 0 };
let darkWarnedAt = 0;
let recountTimer: number | undefined;

/** Send a command of ScottMud's own upkeep (the lamp, eating, checks): shown as Claude's, since it acts for Scar; the map doesn't treat it as a move. */
function claudeSend(cmd: string) {
  if (!connected || REPLAY) return; // (a replay: the commands are the session's own, never new ones)
  if (!inGame || editor.open) { if (!heldSends.includes(cmd)) heldSends.push(cmd); return; } // (or done writing: editorChanged) (sent once he's in: loginLine)
  if (lampLast.cmd === cmd && Date.now() - lampLast.at < 2500) return; // once is enough
  lampLast = { cmd, at: Date.now() };
  echoCmd(`[Claude] ${cmd}`);
  aimFromCommand(cmd);
  notePlay({ cmd });
  mapper.noteCommand(cmd, true); // (counted, so its prompt doesn't close the next command's reply early)
  mud.send(cmd, false);
}
function recountSoon() { window.clearTimeout(recountTimer); recountTimer = window.setTimeout(() => { if (connected) quietly('i', () => {}); }, 1200); }

function needLight(): boolean { return mapper.seenDark || yes(mapper.current, 'dark'); }
/** The last time ScottMud tried to light the lamp, and in which room (one try per room until something changes). */
let lightTry = { room: '', at: 0 };
function lightUp(force = false) {
  const d = supplies!.data;
  const room = mapper.current?.id ?? '';
  if (!force && lightTry.room === room && Date.now() - lightTry.at < 20_000) return; // tried here just now: not again (no loops)
  lightTry = { room, at: Date.now() };
  if (d.lamp === false || (d.flasks === 0 && d.low)) {
    if (Date.now() - darkWarnedAt > 120_000) { darkWarnedAt = Date.now(); tell(`It's dark here and Scar has ${d.lamp === false ? 'no lamp' : 'no oil left'}. Buy some.`); }
    return;
  }
  claudeSend('light lamp');
  lookAfterLight = true; // look once it's lit, to see the room
}
let lookAfterLight = false;

function lampOnArrival(r: Room) {
  if (!supplies) return;
  const d = supplies.data;
  if (mapper.seenDark) { if (!d.lit) lightUp(); return; }
  if (!d.lit) mapper.setDark(r.id, false); // seen without a light: this room is lit
  else if (known(r, 'dark') === false) claudeSend('extinguish lamp'); // lit room, lamp burning: save the oil
}

function onLampEvent(ev: NonNullable<ReturnType<Supplies['onLine']>>) {
  const d = supplies!.data;
  switch (ev) {
    case 'dark': if (!d.lit) { if (mapper.current) mapper.setDark(mapper.current.id, true); lightUp(); } break;
    case 'lit': if (lookAfterLight) { lookAfterLight = false; if (mapper.seenDark || yes(mapper.current, 'dark')) claudeSend('look'); } break;
    case 'empty': lookAfterLight = false; if (d.flasks !== 0) claudeSend('fill lamp with oil'); else tell('Scar\'s lamp has no oil and he has no flasks: buy some.'); break;
    case 'bought-lamp': if (d.flasks) window.setTimeout(() => claudeSend('fill lamp with oil'), 600); break;
    case 'low': if (d.flasks !== 0) claudeSend('fill lamp with oil'); break;
    case 'died': if (d.flasks !== 0) claudeSend('fill lamp with oil'); else tell('Scar\'s lamp has run out of oil and he has no flasks left: buy some at a shop that sells it.'); break;
    case 'filled': if (!d.lit && needLight()) { lightTry = { room: '', at: 0 }; lightUp(true); } recountSoon(); break; // the recount shows any flask now empty
    case 'no-oil': d.flasks = 0; tell('No oil left to fill the lamp with: buy some at a shop that sells it.'); break;
    case 'inventory': {
      infoKnown.set('i', { reply: '', epoch: possessionsEpoch, at: Date.now() }); // (no caller reads the inventory's text: the supplies have it)
      for (let i = 0; i < d.empties; i++) window.setTimeout(() => { lampLast = { cmd: '', at: 0 }; claudeSend('drop empty flask'); }, 300 * i);
      finances?.inventory(d.purse ?? '');
      appraiseGemsSoon();
      stashShardsSoon();
      if (loginCheck && !assessAsked && supplies) { loginInventory(supplies.data.permanent!, supplies.data.carried ?? []); supplies.touch(); } // (what came back with him: see permanent.ts)
      if (loginCheck) { loginCheck = false; assessSupplies(assessAsked); assessAsked = false; }
      window.setTimeout(keepSupplies, 1500);
      break;
    }
    case 'ate': window.setTimeout(eatIfHungry, 4000); break; // the stomach vital follows; still hungry, eat again
    case 'too-much': window.setTimeout(eatIfHungry, 1500); break; // too big (now learnt): something else, if there is
  }
}

// ---- encounter mode: while Scar fights, the map shows the fight
// Who he's fighting, in aggro order (combat.ts); the foe with his focus large, with a health bar over
// its head, the others small along the bottom. A foe's picture is painted by Gemini the first time he
// fights it (never ahead of time: most mobs are never fought). Health comes from "health <it>", asked
// now and then while the fight lasts.
let encounterView: EncounterView | undefined;
const encounter = new Encounter(() => { encounterView?.render(); for (const f of encounter.list) void foePicture(f); if (encounter.active) miniCombat?.(true); renderCombatHalo(); fightPanels(); });
/** In a fight the game panel's panels are put away (the mobs' column down the right takes their place); a few seconds
 *  after it's over they come back (not between one kill and the next foe turning on him). */
let fightStowed = false, unstowT = 0;
function fightPanels() {
  const on = connected && encounter.active;
  if (on) { window.clearTimeout(unstowT); unstowT = 0; if (!fightStowed) { fightStowed = true; gamePanels?.stow(['map']); } return; } // (the map stays up: the player's wish, 2026-12-25)
  if (fightStowed && !unstowT) unstowT = window.setTimeout(() => { unstowT = 0; if (encounter.active) return; fightStowed = false; gamePanels?.unstow(); }, 4000);
}
/** Whether the Codex counts this description as a mob (not an NPC that's only maybe one, never a player). */
/** Scar's own steed (its description as the room gives it): never sized up, fought or taken for a mob. */
encounter.here = desc => { const id = mapper.current?.id; return id ? [...livingCounts(id)].reduce((t, [d, n]) => t + (sameMob(d, desc) ? n : 0), 0) : undefined; };
function isSteed(desc: string): boolean { const s = supplies?.data.steed?.name; return !!s && desc.toLowerCase() === s; }
function isMobDesc(desc: string, roomId: string): boolean {
  if (players?.find(desc) || !npcs || isSteed(desc)) return false;
  const n = npcs.find(desc) ?? npcHere(desc, roomId) ?? copyOfMob(desc);
  return !!n && npcs.classify(n).cls === 'mob';
}
/** The room's mobs in the room's order, each with the foe it is if it's fighting him; then the fight's other foes. */
function fightRoster(): RosterMob[] {
  const id = mapper.current?.id, out: RosterMob[] = [];
  const foes = [...encounter.list];
  // (two of a description: each foe at its own copy's place when it's known, from the ordinal he attacked it by, so the
  // cards keep their order as he turns from one to the other; the rest in the places left, the one he's on first)
  foes.sort((a, b) => (b === encounter.focus ? 1 : 0) - (a === encounter.focus ? 1 : 0));
  if (id) for (const [desc, n] of livingCounts(id)) {
    const fighting = encounter.list.some(f => sameMob(desc, f.desc));
    if (!fighting && !isMobDesc(desc, id)) continue;
    const slots: (Foe | null)[] = Array.from({ length: n }, () => null);
    for (const f of foes.filter(x => sameMob(desc, x.desc) && x.copy && x.copy <= n && !slots[x.copy - 1])) slots[f.copy! - 1] = f;
    for (const f of foes.filter(x => sameMob(desc, x.desc) && !slots.includes(x))) { const i = slots.indexOf(null); if (i < 0) break; slots[i] = f; }
    for (const f of slots) if (f) foes.splice(foes.indexOf(f), 1);
    // (which place is whose, once it's known: every foe's own, or all but one, which has the place left)
    const unsure = slots.filter(f => f && !f.copy).length;
    const sure = n > 1 && (!unsure || (unsure === 1 && slots.every(Boolean)));
    slots.forEach((f, k) => out.push({ desc, copy: k + 1, ...(sure ? { nth: ORDINALS[k] } : {}), foe: f, picture: mobPicture(desc) }));
  }
  for (const f of foes) out.push({ desc: f.desc, copy: out.filter(m => m.desc === f.desc).length + 1, foe: f, picture: mobPicture(f.desc) });
  return out;
}
/** A mob's kept picture (by description, as a foe's is), loaded once; none painted for one not fighting him. */
function mobPicture(desc: string): string | null {
  const key = `mob:${desc}`;
  if (foePics.has(key)) return foePics.get(key) ?? null;
  if (!foeLoading.has(key)) {
    foeLoading.add(key);
    void mud.imageLoad(key).catch(() => null).then(url => { foeLoading.delete(key); if (!foePics.has(key)) foePics.set(key, url); if (url) encounterView?.render(); });
  }
  return null;
}
/**
 * A kill command he (or Claude) sends: which of the room's living it names, as the game's parser picks it (the n-th of
 * everything its words fit, in the room's order: "kill second watching orc"; no ordinal, the first), so that when the
 * game says "You attack the watching small male orc." the tracker knows which of two of them it is.
 */
function aimFromCommand(cmd: string) {
  const m = /^\s*(?:kill|attack)\s+(?:the\s+)?(.+?)!?\s*$/i.exec(cmd);
  const t = m && livingByWords(m[1]);
  if (!t) return;
  // (the one he's on, of this description: the copy its card shows, so the tracker can tell a turn to another
  // from an attack on the same one; alone of its kind in the room, the first)
  const top = encounter.focus;
  if (top && sameMob(t.desc, top.desc) && top.copy === undefined) top.copy = t.of === 1 ? 1 : fightRoster().find(x => x.foe === top)?.copy;
  encounter.aim(t.desc, t.k);
}
/** Which of the room's living a command's words pick, as the game counts them ("second orc"): its description, and which copy of `of`. */
function livingByWords(said: string): { desc: string; k: number; of: number } | null {
  const id = mapper.current?.id, o = splitOrdinal(said.toLowerCase());
  if (!id) return null;
  const words = (o ? o.rest : said.toLowerCase()).split(/\s+/).filter(Boolean);
  let n = o ? o.n : 1;
  if (!words.length) return null;
  for (const [desc, of] of livingCounts(id)) {
    const dw = desc.toLowerCase().split(/\s+/);
    if (!words.every(w => dw.includes(w)) && !(words.length === 1 && creatureNouns(desc).includes(words[0]))) continue;
    if (n <= of) return { desc, k: n, of };
    n -= of;
  }
  return null;
}
/** A click on a mob's portrait: his attack turned on it (cmd/live/social.c kill: in a fight, it changes his target). */
function strikeMob(m: RosterMob) {
  if (!connected) return;
  void attackMob(m.desc, m.copy, w => sendCommand(`kill ${w}`));
}
/** Scar in combat (combat.ts: a blow either way, an attack, the game naming his fight; until the last foe is gone, he
 *  leaves it, or the game says he's fighting no one): a red halo round his portrait. */
function renderCombatHalo() {
  const p = document.getElementById('hud-portrait');
  if (!p) return;
  const on = connected && encounter.active;
  p.classList.toggle('in-combat', on);
  p.title = (on ? `Scar is in combat with ${encounter.list.map(f => `the ${f.desc}`).join(', ')}` : 'Scar') + ': click for the Character panel; Shift-drag to move his picture, Shift-scroll to zoom, right-click to reset';
}
/**
 * The crop of his round portrait in the game panel, set by the player: with Shift held, drag it to move the picture and
 * scroll to zoom; right-click puts it back. (Without Shift it's a plain button: the standard pointer, a click.) Kept per portrait (the picture's own key), so a new painting starts from the default
 * (his head and shoulders, the top quarter of his whole figure: ui2.css).
 */
type HudCrop = { x: number; y: number; z: number };
const HUD_CROP_DEFAULT: HudCrop = { x: 24, y: 1, z: 400 };
let hudDragged = false, hudAspect = 1; // (the picture's height / width, from the image itself)
const hudCropKey = () => `hudCrop:${portraitKey()}`;
function hudCrop(): HudCrop { try { const c = JSON.parse(localStorage.getItem(hudCropKey()) ?? 'null'); if (c && [c.x, c.y, c.z].every(Number.isFinite)) return c; } catch { /* default */ } return { ...HUD_CROP_DEFAULT }; }
function applyHudCrop(c = hudCrop()) {
  const p = document.getElementById('hud-portrait');
  if (!p) return;
  p.style.backgroundPosition = `${c.x}% ${c.y}%`;
  p.style.backgroundSize = `${c.z}%`;
}
function hudCropUrl(url: string | null) {
  applyHudCrop();
  if (!url) return;
  const im = new Image();
  im.onload = () => { if (im.naturalWidth) hudAspect = im.naturalHeight / im.naturalWidth; };
  im.src = url;
}
function initHudCrop() {
  const p = document.getElementById('hud-portrait');
  if (!p) return;
  p.title = 'Scar: click for the Character panel; Shift-drag to move his picture, Shift-scroll to zoom, right-click to reset';
  // (the grab hand only while Shift is held over it)
  const shiftCursor = (e: KeyboardEvent | MouseEvent) => p.classList.toggle('shift-pan', e.shiftKey && !!p.style.backgroundImage);
  window.addEventListener('keydown', shiftCursor); window.addEventListener('keyup', shiftCursor); p.addEventListener('mousemove', shiftCursor);
  window.addEventListener('blur', () => p.classList.remove('shift-pan'));
  // (Shift held anywhere: the room panel's mobs take a sword for the cursor, a click attacking them)
  const shiftHeld = (e: KeyboardEvent | MouseEvent) => document.body.classList.toggle('shift-held', e.shiftKey);
  window.addEventListener('keydown', shiftHeld); window.addEventListener('keyup', shiftHeld); window.addEventListener('mousemove', shiftHeld);
  window.addEventListener('blur', () => document.body.classList.remove('shift-held'));
  let start: { x: number; y: number; c: HudCrop } | null = null;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  p.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.shiftKey || !p.style.backgroundImage) return;
    start = { x: e.clientX, y: e.clientY, c: hudCrop() };
    hudDragged = false;
    try { p.setPointerCapture(e.pointerId); } catch { /* (no such pointer) */ }
  });
  p.addEventListener('pointermove', e => {
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (!hudDragged && Math.hypot(dx, dy) < 4) return; // (a click, not a drag)
    hudDragged = true;
    p.style.cursor = 'grabbing';
    // with percent positions the picture moves by (box − picture) × p: so a drag of d px is d / (picture − box) of it
    const box = p.clientWidth, w = box * start.c.z / 100, h = w * hudAspect;
    const c = { ...start.c, x: w > box ? clamp(start.c.x - dx / (w - box) * 100, 0, 100) : start.c.x, y: h > box ? clamp(start.c.y - dy / (h - box) * 100, 0, 100) : start.c.y };
    applyHudCrop(c);
    localStorage.setItem(hudCropKey(), JSON.stringify(c));
  });
  const end = (e: PointerEvent) => { if (!start) return; start = null; p.style.cursor = ''; try { p.releasePointerCapture(e.pointerId); } catch { /* gone */ } };
  p.addEventListener('pointerup', end);
  p.addEventListener('pointercancel', end);
  p.addEventListener('wheel', e => {
    if (!e.shiftKey || !p.style.backgroundImage) return;
    e.preventDefault();
    const c = hudCrop();
    // (macOS turns a Shift-scroll sideways: its delta comes as deltaX)
    c.z = Math.round(clamp(c.z * Math.exp(-(e.deltaY || e.deltaX) * 0.002), 100, 1000));
    applyHudCrop(c);
    localStorage.setItem(hudCropKey(), JSON.stringify(c));
  }, { passive: false });
  p.addEventListener('contextmenu', e => {
    if (!p.style.backgroundImage) return;
    e.preventDefault();
    localStorage.removeItem(hudCropKey());
    applyHudCrop();
  });
}
/** The mini-map's combat state (set up with the mini-map): true when he's fighting, false when "exa me" says he isn't. */
let miniCombat: ((fighting: boolean) => void) | null = null;
encounter.onFoe = (desc, what, ms) => {
  if (what === 'killed' && mapper.current) { fallen.push({ roomId: mapper.current.id, desc, at: Date.now() }); if (fallen.length > 50) fallen.shift(); }
  npcFight(desc, what, ms);
};
const foePics = new Map<string, string | null>();
const foePainting = new Set<string>();
let healthAsk: { desc: string; at: number } | null = null;

/** The domain a room is in: the land map it's part of (out of any building), by its continent ("Krynn") or its own name ("Sparkle"). */
/**
 * The game's text as running paragraphs: it breaks its lines at about 75 characters itself, and a tooltip narrower
 * than that wrapped each of those lines again (short ragged ones). A blank line, or a line that ends a sentence and is
 * well short of the width (a list, a heading), still ends a paragraph.
 */
function unwrapGame(text: string): string {
  const lines = text.replace(/\r/g, '').split('\n');
  let out = '';
  lines.forEach((l, i) => {
    const t = l.trim();
    if (i === 0) { out = t; return; }
    const prev = lines[i - 1].trim();
    out += !t || !prev || (prev.length < 50 && /[.!?:"]$/.test(prev)) ? `\n${t}` : ` ${t}`;
  });
  return out.replace(/\n{3,}/g, '\n\n');
}

/** The map a room is on, out of any building it's in. */
function outerZone(id: string) {
  let z = mapper.zone(mapper.data.rooms[id]?.zone);
  for (let i = 0; z?.kind === 'interior' && z.parent && i < 20; i++) z = mapper.zone(z.parent);
  return z;
}
/** The room panel's domains: every one on the map, and the quest book's that aren't on it yet. */
function domainChoice(r: Room): { value: string; options: string[] } {
  const value = domainOfRoom(r.id) ?? '—';
  if (outerZone(r.id)?.kind !== 'land') return { value, options: [] };
  const names = new Map<string, string>();
  for (const n of [...Object.values(mapper.data.zones ?? {}).filter(z => z.kind === 'land').map(z => z.continent ?? z.name), ...quests.zones.map(z => z.name)]) if (n && !names.has(n.toLowerCase())) names.set(n.toLowerCase(), n);
  return { value, options: [...names.values()].sort((a, b) => a.localeCompare(b)) };
}
/** A false exit deleted (and the way back from the room it led to), from the map or the room panel. */
function deleteExit(room: Room, dir: string) {
  const r = mapper.removeExit(room.id, dir);
  if (!r) return;
  const back = r.back ? ` and "${r.back.dir}" from ${roomTitle(mapper.data.rooms[r.back.roomId])}` : '';
  tell(`Deleted the "${dir}" exit from ${roomTitle(room)}${back}. Undo on the map brings it back.`);
  renderRoom();
}
function setDomain(r: Room, domain: string) {
  const z = outerZone(r.id);
  if (!z || !mapper.setContinent(z.id, domain === z.name ? '' : domain)) return;
  const n = Object.values(mapper.data.rooms).filter(x => outerZone(x.id)?.id === z.id).length;
  tell(`${n === 1 ? 'This room is' : `The ${n} rooms on this map (${z.name}) are`} in ${domain} now. Undo on the map puts it back.`);
}
function domainOfRoom(id: string): string | undefined {
  const z = outerZone(id);
  if (!z) return undefined;
  return z.kind === 'land' ? (z.continent ?? z.name) : mapper.zoneTitle(z);
}

/** The Codex's entry for a foe, if it has one (by its description, here first). */
function foeNpc(f: Foe) { return npcs ? npcHere(f.desc, mapper.current?.id) : undefined; }
/**
 * A foe's picture: one per description, even when many descriptions are one NPC in the Codex (the same
 * mob code dressed in random adjectives: each stunted, lethargic or puny kobold looks like itself).
 */
function foeKey(f: Foe) { return `mob:${f.desc}`; } // (by description alone: the same key whether or not the Codex knows which NPC it is yet)

/** A foe's picture: the one kept, else painted now (it's being fought, so it's worth it). */
async function foePicture(f: Foe, repaint = false) {
  const key = foeKey(f);
  if (foePainting.has(key) || foeLoading.has(key)) return;
  // size it up first, so its picture has the right tone (finishCompare comes back here)
  // (sized up first: finishCompare paints it; while another foe is being sized up, this one waits its turn)
  if (!repaint && connected && !compared.has(f.desc) && encounter.list.includes(f)) { compareFoe(f); return; }
  if (!repaint && compareAsk?.desc === f.desc) return;
  // one of a template's many: its template's picture (painted once for them all), not one of its own
  {
    const tn = foeNpc(f), t = tn ? npcs?.template(tn) : mapper.current ? guessTemplate(f.desc, mapper.current.id) : undefined;
    if (t && !repaint) {
      const pic = await paintTemplate(t, 'Encounter');
      if (pic) { foePics.set(key, pic); encounterView?.render(); }
      return;
    }
  }
  // (repainting one asked for: the tone it was painted in, unless its size is known now)
  const tone = f.size === 'stronger' ? 'dramatic' : f.size ? 'gentle' : repaint ? (localStorage.getItem(`foeTone:${key}`) ?? 'neutral') : 'neutral';
  if (!foePics.has(key)) {
    foeLoading.add(key);
    const saved = await mud.imageLoad(key).catch(() => null);
    foeLoading.delete(key);
    foePics.set(key, saved);
    encounterView?.render();
  }
  const have = foePics.get(key);
  const painted = localStorage.getItem(`foeTone:${key}`) ?? (have ? 'dramatic' : null); // (pictures from before tones were all dramatic)
  // a picture it has is never painted again by itself (Gemini costs money): only the player's ↻ repaints
  if (!repaint && have) return;
  void painted;
  if (!repaint && foeTried.has(`${key}|${tone}`)) return; // painted (or tried) in this tone already
  foeTried.add(`${key}|${tone}`);
  if (!(await mud.geminiHasKey().catch(() => false))) return;
  const n = foeNpc(f);
  // the examine of this very description if there is one (its cosmetic differences), else the latest
  const lastLook = [...(n?.looks ?? [])].reverse().find(l => examinedDesc(l.text) === f.desc) ?? n?.looks.at(-1);
  // its looks without its gear lines (the gear is spelled out on its own, below)
  const look = lastLook?.text.split('\n').filter(l => !lastLook.possessions.includes(l.trim())).join(' ').replace(/\s+/g, ' ').slice(0, 700);
  // exactly what it wields, wears and carries: nothing more (a soul with a spear it hasn't got is wrong)
  const gear = lastLook ? (lastLook.possessions.length
    ? `Its equipment, exactly and only this: ${lastLook.possessions.join(' ')} Give it no other weapon, armour, shield or gear.`
    : 'It wields, wears and carries nothing at all: no weapon, no armour, no shield, no gear.')
    : 'Show it with no weapon, armour or gear unless the description above names them.';
  // the tone follows how it measures up to Scar: a weak little thing shouldn't look like a nightmare
  const style = tone === 'dramatic'
    ? 'A dramatic painterly fantasy portrait of this creature as it faces you in a fight: its whole figure, lit from the side, against a dark plain background.'
    : tone === 'gentle'
      ? 'A light, gentle painterly fantasy illustration of this creature, small and not very threatening, more pitiable or a little comical than frightening: its whole figure in soft daylight against a plain muted background. Nothing grim or gory.'
      : 'A painterly fantasy illustration of this creature: its whole figure in natural light against a plain muted background, neither cute nor horrifying.';
  const prompt = [
    `${style} A square picture, the creature centred in it. No text, no lettering, no frames, no other figures.`,
    `Creature: ${n?.name ? `${n.name}, ` : ''}${f.desc}.`,
    look ? `What it looks like: ${look}` : '',
    gear,
  ].filter(Boolean).join('\n\n');
  foePainting.add(key); encounterView?.render();
  try {
    const res = await mud.imageGenerate(key, prompt, settings.pictures?.model ?? '', '1:1');
    if (res.ok) { foePics.set(key, res.dataUrl); localStorage.setItem(`foeTone:${key}`, tone); foeErrors.delete(key); }
    else { foeErrors.set(key, res.error); foeTried.delete(`${key}|${tone}`); } // (failed: try again next fight)
  } catch (e) { foeErrors.set(key, e instanceof Error ? e.message : String(e)); foeTried.delete(`${key}|${tone}`); } finally { foePainting.delete(key); encounterView?.render(); }
}
/** Paint a mob's picture again (the player found it bad or wrong): by its description, in or out of a fight. */
async function repaintFoe(desc: string): Promise<string | null> {
  const f = encounter.list.find(x => x.desc === desc) ?? { desc, since: Date.now() };
  await foePicture(f, true);
  return foePics.get(foeKey(f)) ?? null;
}
const foeLoading = new Set<string>();
const foeTried = new Set<string>();
/** Why a foe's picture couldn't be painted (shown in its place). */
const foeErrors = new Map<string, string>();

/** While fighting: "health <it>" for a foe Scar has just struck (at most every few seconds), quietly. */
let healthAskedAt = 0;
/**
 * What to call a foe in a command: "enemy" for the one Scar is fighting (the game's own word for it: exact,
 * even with two of the same description in the room), else its noun ("orc", "second orc").
 */
const target = (f: Foe) => (encounter.focus === f ? 'enemy' : npcWord(f.desc));
/** The nouns a creature answers to, the likeliest first: what the game took for its kind, else its description's own. */
function creatureNouns(desc: string): string[] {
  const n = npcs ? npcs.find(desc) ?? npcHere(desc, mapper.current?.id) : undefined;
  return n ? npcs!.nounsFor(n, desc) : [headNoun(desc)];
}
/** How to name a creature in a command: its noun, with an ordinal when others here answer to it too (its first copy). */
function npcWord(desc: string): string {
  const here = mapper.current?.id ? livingCounts(mapper.current.id) : undefined;
  return here?.has(desc) ? pickWord(desc, 1, here, creatureNouns) : creatureNouns(desc)[0];
}
/** The lines of a "health all" as they come, by description: taken together once the last is in (Encounter.healthAll). */
let healthBurst: { lines: Map<string, string[]>; t: number } | null = null;
function healthBurstDone() {
  const b = healthBurst;
  if (!b) return;
  window.clearTimeout(b.t); healthBurst = null;
  for (const [d, lines] of b.lines) encounter.healthAll(d, lines);
}
function askFoeHealth(f: Foe) {
  if (!connected || REPLAY || !encounter.list.includes(f)) return;
  askHealth(f); // ("health all": his own and every foe's at once)
}
window.setInterval(() => {
  // nothing said about it for 20 s: over. Both sides swing every round, five seconds by default and never under two
  // (std/combat/cbase.c speed), and his misses are shown, so four rounds of silence is no fight (it died unseen, or left)
  if (encounter.active && Date.now() - encounter.lastAt > 20_000) encounter.end();
  else if (encounter.active && encounter.prune(30_000)) { encounterView?.render(); renderCombatHalo(); } // a foe silent this long has left the fight
  if (!encounter.active) compared.clear();
}, 5000);

/**
 * Sizing a foe up the moment Scar attacks it: "compare stats with <it>". The reply is read for weaker
 * or stronger (its picture's tone follows) and kept on its Codex entry.
 */
let compareAsk: { desc: string; at: number; lines: string[]; timer: number; closed: boolean; word?: string } | null = null;
const compared = new Set<string>();
function compareFoe(f: Foe) {
  // (a compare whose reply never came back, say from a reload or a dropped connection, mustn't block every one after it)
  if (compareAsk && Date.now() - compareAsk.at > 15_000) compareAsk = null;
  if (!connected || compared.has(f.desc) || compareAsk) return;
  // (sized up already on walking in, this one or its look-alike here: not again as the fight starts. The room's sizing up
  // and this kept apart lists, so a mob compared on arrival was compared again when attacked, 2026-12-25)
  if (sizedHere.roomId === mapper.current?.id && [...sizedHere.copies.keys()].some(k => sameMob(k.replace(/#\d+$/, ''), f.desc))) { compared.add(f.desc); return; }
  compared.add(f.desc);
  compareAsk = { desc: f.desc, at: Date.now(), lines: [], timer: 0, closed: true, word: target(f) };
  // quietly (its reply kept, not shown), and only then the examine, so each reply goes with its own command
  const fold = sizingFold([f.desc]);
  visitAsk(`compare stats with ${target(f)}`, reply => {
    if (compareAsk) compareAsk.lines = reply.split('\n').filter(l => /^You (?:are|seem)\b|\bthan (?:you|the)\b|\b(?:equal|same|comparable)\b/i.test(l));
    // never examined: examine it now (its Codex entry fills, and its picture shows what it really carries)
    if (!foeNpc(f)?.looks.length) visitAsk(`exa ${target(f)}`, exa => { npcFromReply(`exa ${foeWord(f)}`, exa, mapper.current?.id); finishCompare(); }, false, fold);
    else finishCompare();
  }, false, fold);
}
function finishCompare() {
  const c = compareAsk;
  compareAsk = null;
  if (!c) return;
  if (!isCompared(c.lines.join('\n'), c.desc)) c.lines = []; // (someone else was compared)
  const f = encounter.list.find(x => x.desc === c.desc) ?? { desc: c.desc, since: c.at }; // (killed meanwhile: still worth a picture for next time)
  const text = c.lines.join('\n').trim();
  if (f && text) { f.compare = text; f.size = judgeCompare(text); encounterView?.render(); }
  const n = f ? foeNpc(f) : undefined;
  if (n && text) npcs!.appraised(n.id, text, mapper.current?.id);
  if (text) rankFoe(c.desc, text); // (this very foe's reading, on its fight)
  if (n && text && c.word && c.word !== 'enemy') npcs!.learnWords(n.id, c.word, true); // (the game took that word for it)
  if (f) void foePicture(f); // (waited for this, to paint it in the right tone)
  const next = encounter.list.find(x => !compared.has(x.desc));
  if (next) void foePicture(next); // the next foe to size up (one compare at a time)
}

// ---- teaming: a teammate's fight, joined (cmd/live/social.c assist: "assist <them>" attacks whom they attack, in the
// same room; "You are already fighting the X." when he is). Health of the team asked quietly while one fights
// (cmd/live/state.c health team: their words, one line each), at most every 6 s.
let assistAt = 0, teamHealthAt = 0;
/** The word to name a teammate by in a command: their name, or their noun (and an ordinal, if others here share it). */
function mateWord(m: Mate): string { return /^[A-Z]/.test(m.name) && !/^(?:A|An|The)\s/.test(m.name) ? m.name.toLowerCase() : npcWord(m.name.replace(/^(?:an?|the)\s+/i, '').toLowerCase()); }
/** Join the teammate's fight: he attacks whom they're attacking. */
function assistMate(m: Mate, typed = false) {
  if (!connected || REPLAY) return;
  assistAt = Date.now();
  if (typed) sendCommand(`assist ${mateWord(m)}`);
  else { tell(`Team: assisting ${m.name} (${m.target}). Turn auto-assist off in the encounter screen.`); sendCommand(`assist ${mateWord(m)}`); }
}
/** A teammate started on a foe while he stands idle: join in, by himself, unless that's turned off or he's busy. */
function assistSoon() {
  if (!autoAssist || !connected || REPLAY || encounter.active || walk.active || claudePanel?.running || Date.now() - assistAt < 4000) return;
  const h = vitalWord('health'), fill = h ? vitalFill('health', h) : null;
  if (fill !== null && fill < 0.3) return; // (too hurt to wade in: he decides)
  const m = team.fighting()[0];
  if (m) window.setTimeout(() => { if (!encounter.active && team.fighting().includes(m)) assistMate(m); }, 600);
}
let teamFightKey = '';
window.setInterval(() => {
  // (a teammate's fight gone quiet: off the screen)
  const k = team.fighting().map(m => `${m.name}|${m.target}`).join(',');
  if (k !== teamFightKey) { teamFightKey = k; encounterView?.render(); }
  if (!connected || REPLAY || !team.fighting().length || Date.now() - teamHealthAt < 6000) return;
  teamHealthAt = Date.now();
  quietly('health team', reply => { let ch = false; for (const l of reply.split('\n')) ch = team.line(l) || ch; if (ch) encounterView?.render(); });
}, 2000);

/** A combat line: the aggro list, and after a blow on a foe, how it's holding up. */
function encounterLine(line: string) {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  // "health all": his own line, then everyone's in the room's order, two of a kind named the same. All of them are
  // taken together. A line on its own is "health enemy"'s, the one he's on.
  if (encounter.active && HEALTH_SELF.test(t)) { healthBurstDone(); healthBurst = { lines: new Map(), t: window.setTimeout(healthBurstDone, 80) }; }
  const hr = encounter.active ? HEALTH_REPLY.exec(t) : null;
  if (hr && healthBurst && healthWord(t)) { const d = hr[1].toLowerCase(); healthBurst.lines.set(d, [...(healthBurst.lines.get(d) ?? []), t]); return; }
  if (t && !HEALTH_SELF.test(t)) healthBurstDone();
  if (healthAsk && Date.now() - healthAsk.at < 3000 && encounter.health(healthAsk.desc, t)) { healthAsk = null; return; }
  if (hr && encounter.health(hr[1], t)) return;
  // the compare reply: what comes back in the moment after asking, other than the fight's own blows
  if (compareAsk && !compareAsk.closed && t && !YOU_HIT.test(t) && !/^(?:You (?:attack|killed|feel)|The [\w' -]+ (?:attacks|died|hits|misses))\b/.test(t)) compareAsk.lines.push(t);
  const attacked = YOU_ATTACK.exec(t) ?? YOU_ASSIST.exec(t);
  // a teammate's health, their foe, a foe of theirs dying: the encounter's team rows, and maybe his assist
  if (team.line(t)) { encounterView?.render(); assistSoon(); }
  // it attacked Scar (he didn't start it): a mob that attacks on sight
  const atk = /^(?:The |An? )?([a-z][\w' -]{2,60}?) attacks you!?$/.exec(t);
  if (atk && npcs && !encounter.list.some(f => f.desc === atk[1].toLowerCase())) { const n = npcs.find(atk[1]) ?? npcHere(atk[1], mapper.current?.id); if (n) npcs.markAggressive(n.id); }
  encounter.onLine(line);
  if (attacked || TURN_TO.test(t)) attackBegun();
  if (attacked) { const f = encounter.list.find(x => x.desc === attacked[1].replace(/^(?:the|an?)\s+/i, '').replace(/[.!]+$/, '').toLowerCase()); if (f) compareFoe(f); }
  const hit = YOU_HIT.exec(t);
  // his blow has taken it into a lower health word than the game last said: ask (not if that blow killed it)
  if (hit) { const f = encounter.list.find(x => x.desc === hit[1].toLowerCase()); if (f) { encounter.lastAt = Date.now(); if (f.gauge?.shouldAsk()) window.setTimeout(() => { if (encounter.list.includes(f)) askFoeHealth(f); }, 300); } }
}

/**
 * One of his weapon's own blows just landed (a message that isn't a standard one: "You almost sever the left thigh of
 * the dark guard"). Its damage learnt (in enough health readings): the foe's bar moves by it, and health is asked when it
 * crosses a word, as for a standard blow. Not yet: health is asked after each one, so each reading covers as few
 * blows as it can and the blow's damage can be told from the others'.
 */
const BLOW_LEARNT_AFTER = 6;
function customBlow() {
  const c = combatLog?.lastCustom;
  if (!c || !combatLog) return;
  combatLog.lastCustom = null;
  const f = encounter.list.find(x => x.desc === c.foe);
  if (!f) return;
  encounter.lastAt = Date.now();
  const dmg = combatLog.learntDamage(c.key);
  const learnt = dmg !== null && combatLog.blowSamples(c.key) >= BLOW_LEARNT_AFTER;
  if (learnt) { (f.gauge ??= new HealthGauge()).hit(dmg); encounterView?.render(); }
  if (!learnt || f.gauge?.shouldAsk()) window.setTimeout(() => { if (encounter.list.includes(f)) askFoeHealth(f); }, 300);
}

// ---- the Codex · Objects: appraising what Scar picks up, quietly
// Every item looted or picked up that the Codex hasn't read yet is appraised, out of sight (the reply is
// kept, not shown), and a weapon of the kind Scar wields is compared with his: if it looks better, one
// line says so. Your own "appraise …" and "compare … with …" are read too, and shown as usual.
let equipment: Equipment | undefined;
/** What Scar's weapons and armour have actually done in fights (combatlog.ts), kept in combat.json. */
let combatLog: CombatLog | undefined;
let combatSaveTimer: number | undefined;
let xpMeter: XpMeter | undefined;
/** Where a blow at Scar landed, and what he wears there: the body under his body armour (and cloak), an arm under a shield too. */
function armourAt(hitloc: string): string[] {
  const sl = supplies?.data.slots ?? {};
  const shields = [...(sl.lhand ?? []), ...(sl.rhand ?? [])].filter(n => equipment?.find(n)?.slot === 'armour');
  const at = /^head$/.test(hitloc) ? sl.head : /^body$/.test(hitloc) ? [...(sl.chest ?? []), ...(sl.cloak ?? [])] : /\barm$/.test(hitloc) ? [...(sl.arms ?? []), ...shields] : /^legs?$/.test(hitloc) ? sl.legs : /^feet|foot$/.test(hitloc) ? sl.feet : /^hands?$/.test(hitloc) ? sl.hands : [];
  return [...new Set(at ?? [])];
}
/** A foe, as the combat log files it: its NPC Codex entry (random adjectives and all), else its description. */
/**
 * What the arithmetic and the fights make of a mob, for its Codex head: its size and the experience a kill gives
 * (from "compare stats" and Scar's stats), how many of his landed blows kill one and how hard its blows land on him
 * (combatlog.ts), and what it fights with and wears (examined, and as the fights showed).
 */
/** Each mob's facts, worked out once until the Codex, the fights or the experience readings change (or half a minute
 *  goes by): the NPC card's ranking asks for every mob's at each open. */
const mobFactsCache = new Map<string, import('./npcsview').MobFacts>();
let mobFactsAt = 0, mobFactsXp = -1;
function mobFactsDirty() { mobFactsCache.clear(); mobRankCache.clear(); }
function mobFacts(n: import('./npcs').Npc): import('./npcsview').MobFacts {
  if (Date.now() - mobFactsAt > 30_000 || mobFactsXp !== xpFitVersion) { mobFactsCache.clear(); mobFactsAt = Date.now(); mobFactsXp = xpFitVersion; }
  const hit = mobFactsCache.get(n.id);
  if (hit) return hit;
  const f = mobFactsNow(n);
  mobFactsCache.set(n.id, f);
  return f;
}
/** Just what ranking every mob needs (its size, the experience a kill gives, its hit points): blows to kill, the
 *  slow part (a few milliseconds a mob, seconds over the whole Codex), left out. */
const mobRankCache = new Map<string, import('./npcsview').MobFacts>();
let mobRankAt = 0, mobRankXp = -1;
function mobRankFacts(n: import('./npcs').Npc): import('./npcsview').MobFacts {
  if (Date.now() - mobRankAt > 30_000 || mobRankXp !== xpFitVersion) { mobRankCache.clear(); mobRankAt = Date.now(); mobRankXp = xpFitVersion; }
  const hit = mobFactsCache.get(n.id) ?? mobRankCache.get(n.id);
  if (hit) return hit;
  const f = mobFactsNow(n, true);
  mobRankCache.set(n.id, f);
  return f;
}
function mobFactsNow(n: import('./npcs').Npc, light = false): import('./npcsview').MobFacts {
  const sc = scarStatsNow();
  const size = npcs?.size(n) ?? undefined;
  const vals = Object.values(sc);
  const ka = vals.length >= 6 ? { lo: vals.reduce((s, x) => s + x.lo, 0) / 6, hi: vals.reduce((s, x) => s + x.hi, 0) / 6 } : null;
  // (what he gets: the kill's worth less his brutality's share, then less his guild's tax, std/living/savevars.c add_exp_combat)
  xpFits(); // (the fit settles the tax in use)
  const tax = xpMeter?.tax ?? null;
  const keep = (1 - (xpMeter?.data.brute?.b ?? 0.4)) * (1 - (tax?.pct ?? 0) / 100);
  const predicted = size && ka ? (() => { const a = expOnKill(Math.round(ka.hi), Math.round(size.lo)) * keep, b = expOnKill(Math.round(ka.lo), Math.round(size.hi)) * keep; return { lo: Math.min(a, b), hi: Math.max(a, b) }; })() : undefined;
  // measured from the progress words: the experience, and its size worked back from it (exp_on_kill rises with the
  // victim's size: bisect), where that's sharper than "compare stats"
  const kind = npcs!.kindKey(n); // (what's measured in fights is filed by kind: npcs.ts kindKey)
  const meas = xpFits().get(kind);
  const good = meas && meas.kills >= 3 && meas.margin < meas.xp * 0.6 ? meas : undefined;
  const xp = good ? { lo: Math.max(0, good.xp - good.margin), hi: good.xp + good.margin, measured: good } : predicted;
  const brute = xpMeter?.data.brute;
  let sizeOut = size, sizeFromXp = false;
  if (good && ka) {
    const vaFor = (kaV: number, x: number) => { let lo = 0, hi = 400; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (expOnKill(kaV, m) < x) lo = m; else hi = m; } return (lo + hi) / 2; };
    const r = { lo: vaFor(ka.hi, Math.max(1, (good.xp - good.margin) / keep)), hi: vaFor(ka.lo, (good.xp + good.margin) / keep) };
    if (!size || r.hi - r.lo < size.hi - size.lo) { sizeOut = r; sizeFromXp = true; }
  }
  if (light) { const hp = foeHpEstimate(kind) ?? undefined; return { ...(hp ? { hp } : {}), ...(sizeOut ? { size: sizeOut } : {}), ...(xp ? { xp } : {}) } as import('./npcsview').MobFacts; }
  // Scar's blows to kill one, weapon by weapon: what his fights with it against this kind showed, or (not enough of
  // those) what its hit points and his weapon's damage make of it; the one he wields now first
  const wieldedNow = (supplies?.data.wielded ?? []).map(w => w.toLowerCase());
  const weapons = [...new Set([...wieldedNow, ...(combatLog?.data.fights ?? []).filter(r => r.dir === 'out' && r.foe === n.id && r.hits).map(r => r.gear)])].filter(g => equipment?.find(g)?.slot === 'weapon' || wieldedNow.includes(g));
  const byWeapon = weapons.map(g => ({ weapon: g, ...(blowsToKill(n.id, g) ?? {}) })).filter((x): x is { weapon: string; blows: number; landed: number; sure: number; how: 'fights' | 'predicted' } => 'blows' in x);
  const main = byWeapon.find(x => wieldedNow.includes(x.weapon));
  const toKill = main ? { ...main, others: byWeapon.filter(x => x !== main).map(x => ({ weapon: x.weapon, blows: x.blows, how: x.how })) } : undefined;
  // its blows at him
  let inn = 0, indmg = 0;
  for (const r of combatLog?.data.fights ?? []) if (r.dir === 'foe' && r.foe === kind) { inn += r.hits; indmg += r.dmg; }
  const look = n.looks.at(-1);
  const poss = look?.possessions ?? [];
  // ("He is wielding a long sharp dagger in his right hand.", "She is wearing a blouse, a pair of trousers and boots.")
  const listed = (verb: RegExp) => poss.flatMap(x => { const m = new RegExp(`\\bis (?:${verb.source}) (.+?)\\.?$`, 'i').exec(x.trim()); return m ? m[1].replace(/\s+in (?:his|her|its|both) [\w ]*hands?$/i, '').split(/,\s*|\s+and\s+/).map(y => oneOfItem(y)).filter(Boolean) : []; });
  const natural = (w: string) => /\b(?:fist|foot|elbow|knee|claws?|teeth|bite|tail|horns?|hooves?|jaws?|hand)\b/.test(w);
  const wields = [...new Set([...listed(/wielding|holding/), ...(combatLog?.weaponsOf(kind) ?? []).filter(w => !natural(w))])];
  const wears = [...new Set([...listed(/wearing/), ...Object.values(combatLog?.armourOf(kind) ?? {})])];
  const hp = foeHpEstimate(kind) ?? undefined, acAt = combatLog?.foeAcAt(kind);
  return { ...(hp ? { hp } : {}), ...(acAt && Object.keys(acAt).length ? { acAt } : {}), ...(sizeOut ? { size: sizeOut } : {}), ...(sizeFromXp ? { sizeFromXp } : {}), ...(xp ? { xp } : {}), ...(brute ? { brute: { word: brute.word, keep: 1 - brute.b } } : {}), ...(tax ? { tax } : {}), ...(toKill ? { toKill } : {}), ...(inn ? { itsBlow: { pct: indmg / inn, landed: inn } } : {}), wields, wears, specials: (combatLog?.specialsOf(n.id) ?? []).map(([m, k]) => { const h = combatLog?.specialHurtText(n.id, m, scarMaxHp() ?? undefined); return [h ? `${m} → ${h}` : m, k] as [string, number]; }), traits: combatLog?.traitsOf(n.id) ?? [] };
}

let guildInfo: XpGuild | null = null;
let xpFitCache: { at: number; fits: Map<string, import('./xpmeter').XpFit> } | null = null, xpChanges = 0;
/** Experience a kill of each NPC kind gives, measured from the progress words (xpmeter.ts), held loosely to what its size predicts. */
/** How each kind of foe is filed for the experience fit. */
const xpKind = (desc: string) => { const n = npcs?.find(desc); return n ? npcs!.kindKey(n) : desc; };
/** Bumped each time a new fit lands: what's worked out from it (mob facts, rankings) is worked out again. */
let xpFitVersion = 0;
let xpFitJob: { at: number; steps: Generator<void, Map<string, import('./xpmeter').XpFit>, void> } | null = null;
let xpFitTimer: number | undefined;
/**
 * What each kind of foe is worth in experience (xpmeter.ts fit). The fit takes seconds, so it is never run while
 * something waits on it: this gives the latest fit there is (empty before the first), and when the meter has
 * changed since, a new one is worked out in slices of about 10 ms once the meter has been quiet for a second and a
 * half. When it lands, what's shown is redrawn.
 */
function xpFits(): Map<string, import('./xpmeter').XpFit> {
  if (!xpMeter) return new Map();
  if (!(xpFitCache && xpFitCache.at === xpChanges) && !xpFitJob) { window.clearTimeout(xpFitTimer); xpFitTimer = window.setTimeout(startXpFit, 1500); }
  return xpFitCache?.fits ?? new Map();
}
/** The fit at once, waiting for it (for a question asked of it now: /guildtax). */
function xpFitsNow(): Map<string, import('./xpmeter').XpFit> {
  if (!xpMeter) return new Map();
  if (!(xpFitCache && xpFitCache.at === xpChanges)) { xpFitJob = null; xpFitCache = { at: xpChanges, fits: xpMeter.fit(xpKind) }; xpFitVersion++; }
  return xpFitCache.fits;
}
function startXpFit() {
  if (!xpMeter || xpFitJob || (xpFitCache && xpFitCache.at === xpChanges)) return;
  const job = { at: xpChanges, steps: xpMeter.fitSteps(xpKind) };
  xpFitJob = job;
  const slice = () => {
    if (xpFitJob !== job) return; // (replaced)
    const until = performance.now() + 10;
    for (;;) {
      const r = job.steps.next();
      if (r.done) {
        xpFitJob = null;
        xpFitCache = { at: job.at, fits: r.value }; xpFitVersion++;
        renderHere(); renderCharacter();
        if (xpFitCache.at !== xpChanges) xpFits(); // (it changed meanwhile: another, once it's quiet)
        return;
      }
      if (performance.now() > until) break;
    }
    window.setTimeout(slice, 0);
  };
  slice();
}
/** Scar now, for a fight's record: his strength (the Stats panel's middle) and his skill with a weapon's type. */

/**
 * What the game says when his gear takes harm in a fight. Armour: "The X took the full brunt of that last hit and looks
 * a bit more damaged than before." (std/armour.c got_hit: one condition step), with the chance it breaks next time.
 * Anything: "The X breaks!!!" (remove_broken: it comes off, or out of his hand). A weapon's dulling says nothing
 * (std/weapon.c set_dull): only its appraisals show that. Either way, it's appraised next at the checkup.
 */
function gearHarmLine(raw: string) {
  if (!equipment || !supplies) return;
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  const mine = () => [...(supplies!.data.wielded ?? []), ...(supplies!.data.worn ?? [])].map(oneOfItem);
  const whose = (said: string) => { const n = said.toLowerCase().replace(/^(?:your|his|her|its)\s+/, ''); return mine().find(m => m === n || m.endsWith(` ${n}`) || n.endsWith(` ${m}`)) ?? (mine().includes(n) ? n : undefined); };
  let m = ARMOUR_DAMAGED.exec(l);
  if (m) {
    const name = whose(m[1]);
    if (!name) return;
    const w = equipment.wearStep(name);
    localStorage.setItem(`checkup:${equipment.find(name)?.name ?? name}`, '0'); // (appraised at the next checkup: its exact condition)
    const p = armourBreakChance(w?.dull ?? 1);
    const pct = Math.round(p * 100);
    const msg = `Scar's ${name} took damage in that fight (about ${w ? Math.round(w.dull) : 1} step${w && Math.round(w.dull) === 1 ? '' : 's'} worn now). Next time it's damaged: ${pct ? `about a ${pct}%` : 'no'} chance it breaks (std/armour.c, F_ARMOUR_BREAK).`;
    if (pct >= 10) { tell(`⚠ ${msg} Have it repaired soon.`); askTone(); }
    else tell(msg);
    renderSlots();
    return;
  }
  m = GEAR_BROKE.exec(l);
  if (m) {
    const name = whose(m[1]);
    if (!name) return;
    const it = equipment.find(name);
    if (it) { (it.wear ??= []).push({ at: new Date().toISOString(), dull: 10, corr: it.wear.at(-1)?.corr ?? 0 }); equipment.looked(); }
    localStorage.setItem(`wearWarned:${it?.name ?? name}`, 'broken');
    const weapon = (supplies.data.wielded ?? []).map(oneOfItem).includes(name);
    const msg = `⚠ Scar's ${name} broke! ${weapon ? 'He isn\'t wielding it any more: wield something else.' : 'It came off: nothing protects him there now.'} Broken gear can't be repaired; it needs replacing.`;
    tell(msg); alarm();
    quietly('i', () => renderSlots()); // (what he has on now)
  }
}

/** His own gear (wielded or worn) was appraised or examined: its wear kept, and a warning when it's getting near breaking. */
function ownWear(name: string, text: string) {
  if (!equipment || !supplies) return;
  const it = equipment.find(name);
  const mine = [...(supplies.data.wielded ?? []), ...(supplies.data.worn ?? [])].map(n => oneOfItem(n).toLowerCase());
  if (!it || !mine.includes(it.name.toLowerCase())) return;
  const w = equipment.noteWear(it.name, text);
  if (!w) return;
  combatModel.dirty(); mobFactsDirty(); // (hit points worked out from his blows: with the wear they were really dealt with)
  const cond = /It looks like it is ([^.]+)\./i.exec(text)?.[1] ?? /(?:is|looks) (in [^.]+|a little [^.]+|likely to [^.]+)\./i.exec(text)?.[1];
  const said = (k: string) => { const prev = localStorage.getItem(`wearWarned:${it.name}`); if (prev === k) return false; localStorage.setItem(`wearWarned:${it.name}`, k); return true; };
  if (it.slot === 'weapon') {
    const ww = weaponWear(text);
    if (ww?.broken) { if (said('broken')) { tell(`⚠ Scar's ${it.name} is broken. A smith can't fix that: it needs replacing.`); } return; }
    const p = breakChance(w.dull, w.corr);
    if (w.dull >= 4 || w.corr >= 2) {
      if (said(`${w.dull}/${w.corr}`)) { const m = `⚠ Scar's ${it.name} is ${cond ?? 'badly worn'}: the next time it dulls there's about a ${Math.round(p * 100)}% chance it breaks (std/weapon.c, F_WEAPON_BREAK). Have a smith repair it soon.`; tell(m); }
    } else if (w.was && w.dull + w.corr < w.was.dull + w.was.corr) { localStorage.removeItem(`wearWarned:${it.name}`); tell(`Scar's ${it.name} is ${cond ?? 'repaired'} again.`); }
  } else if (it.slot === 'armour' && w.dull >= 3.5) {
    if (said(`${w.dull}`)) { const m = `⚠ Scar's ${it.name} is ${cond ?? 'badly worn'}: worn armour protects less and can break. Have it repaired soon.`; tell(m); }
  }
}

/**
 * Equipment checkups: what he wields and wears is appraised now and then, quietly, so its wear is known (the combat
 * analysis uses it; a warning comes before anything breaks). A weapon after every 120 landed blows with it (it dulls
 * silently), armour when the game says it was damaged (it always does); either every 6 hours as well; one thing a minute at most, only while the player is at the keyboard (typed in the last three
 * minutes), and never mid-fight, mid-sale or while Claude is busy.
 */
window.setInterval(() => {
  if (!equipment || !supplies) return;
  // his own gear with no wear kept yet: its earlier appraisals start the log (the first, before any fight with it)
  for (const nm of [...(supplies.data.wielded ?? []), ...(supplies.data.worn ?? [])]) {
    const it = equipment.find(oneOfItem(nm));
    if (!it || it.wear?.length || (it.slot !== 'weapon' && it.slot !== 'armour')) continue;
    const seed = it.readings.map(r => ({ at: r.at, w: it.slot === 'weapon' ? weaponWear(r.text) : (x => (x === null ? null : { dull: x, corr: 0 }))(armourWear(r.text)) })).filter(r => r.w).sort((a, b) => a.at.localeCompare(b.at));
    if (seed.length) { it.wear = seed.map(r => ({ at: r.at, dull: r.w!.dull, corr: r.w!.corr })); equipment.looked(); }
  }
  if (!connected || Date.now() - lastTypedAt > 180_000 || encounter.active || sellingNow || claudeBusy() || quiet || quietQueue.length) return;
  // what he wears or wields and the Codex has never read (put on straight from a shop, a chest or the floor): first
  const unread = [...(supplies.data.wielded ?? []), ...(supplies.data.worn ?? [])].map(oneOfItem)
    .find(nm => !equipment!.find(nm)?.readings.length && !appraisingNow.has(nm) && Date.now() - Number(sessionStorage.getItem(`unread:${nm}`) ?? 0) > 10 * 60_000);
  if (unread) {
    sessionStorage.setItem(`unread:${unread}`, String(Date.now())); // (one try each ten minutes: a refusal mustn't loop)
    appraisingNow.add(unread);
    appraiseObject(unread, reply => { appraisingNow.delete(unread); const it = equipment!.appraised(unread, reply); if (it) { supplies?.keepFromText(it.name, reply); localStorage.setItem(`checkup:${it.name}`, String(Date.now())); renderSlots(); } });
    return;
  }
  const last = (n: string) => Number(localStorage.getItem(`checkup:${n}`) ?? 0);
  const blowsSince = (g: string, t: number) => (combatLog?.data.fights ?? []).filter(r => r.dir === 'out' && r.gear === g && r.hits && Date.parse(r.at) > t).reduce((s, r) => s + r.hits, 0);
  const due = [...(supplies.data.wielded ?? []).map(n => ({ n: oneOfItem(n), weapon: true })), ...(supplies.data.worn ?? []).map(n => ({ n: oneOfItem(n), weapon: false }))]
    // armour: when the game has said it was damaged (its checkup set to 0, gearHarmLine: the game always says so,
    // std/armour.c got_hit), else every 6 hours; a weapon (it dulls silently): after 120 landed blows, or 6 hours of use
    .filter(x => { const it = equipment!.find(x.n); if (!it || (it.slot !== 'weapon' && it.slot !== 'armour')) return false; const t = last(it.name); return x.weapon ? (blowsSince(it.name, t) >= 120 || (Date.now() - t > 6 * 3600_000 && blowsSince(it.name, t) > 0)) : Date.now() - t > 6 * 3600_000; })
    .sort((a, b) => last(a.n) - last(b.n));
  const x = due[0];
  if (!x) return;
  const it = equipment.find(x.n)!;
  localStorage.setItem(`checkup:${it.name}`, String(Date.now()));
  appraiseObject(x.n, reply => { if (equipment!.appraised(it.name, reply)) ownWear(it.name, reply); });
}, 60_000);

const scarForFights = () => combatModel.scarNow();
/**
 * What Scar is as a fight begins, for its record (combatlog.ts FightContext): his stats' middles, his skill with the
 * weapon in hand, his defence and parry, how loaded and how tired he is, whether he can see, how drunk, and whether
 * he's recovering from a death. Whatever isn't known is left out.
 */
function fightNow(): import('./combatlog').FightNow {
  const mid = (k: import('./stats').StatKey) => { const b = statBounds(k); return b ? Math.round((b.lo + b.hi) / 2) : undefined; };
  const rank = (name: string) => { const r = equipment?.data.skills?.[name]; return r ? skillLevel(r) ?? undefined : undefined; };
  const enc = encBand(vitalWord('encumbrance') ?? '');
  const fat = vitalWord('fatigue') ? vitalFill('fatigue', vitalWord('fatigue')!) : undefined;
  const ix = intoxNow();
  return {
    str: mid('strength'), dex: mid('dexterity'),
    skill: scarForFights().skill, defence: rank('defence'), parry: rank('parry'),
    load: enc ? Math.round(((enc[0] + enc[1]) / 2) * 100) / 100 : undefined,
    fatigue: fat === undefined || fat === null ? undefined : Math.round((1 - fat) * 100) / 100, // (the bar is full when rested)
    dark: mapper?.seenDark ? true : mapper?.current ? false : undefined,
    intox: ix ?? undefined,
    recovering: xpMeter?.recovering ?? undefined,
    effects: effects.active().length ? effects.active() : undefined, // (stone skin… on as it began: effects.ts)
  };
}
const scarStatsNow = (): StatBands => Object.fromEntries((stats?.ranges() ?? []).map(r => [r.stat, { lo: r.lo, hi: r.hi }]));
// The combat model (combatmodel.ts): what the fights say of weapons, foes and Scar. Kept apart from the window so it
// can be tested by itself; these names are how the rest of the app asks it.
const combatModel = new CombatModel({ log: () => combatLog, equipment: () => equipment, npcs: () => npcs, stat: k => statBounds(k) });
const foeHpEstimate = (foe: string, except?: string) => combatModel.foeHp(foe, except);
const blowsToKill = (foe: string, gear: string) => combatModel.blowsToKill(foe, gear);
const weaponFights = (it: Item) => combatModel.weaponFights(it);
/** What a foe's fights are filed under: its kind in the Codex (npcs.ts kindKey), else its description until it has an entry. */
function fightFoeKey(desc: string): string { const n = npcs ? npcHere(desc, mapper.current?.id) : undefined; return n ? npcs!.kindKey(n) : desc; }
function foeLabel(key: string): string { const n = npcs?.get(key); return n ? (n.descs[0] ?? n.kind) : npcs?.kindLabel(key) ?? key; }
let equipmentView: EquipmentView | undefined;
let numbersView: NumbersView | undefined;
/** Scar's own hidden numbers (numbers.ts), from what each part of the app knows of him now. */
function scarNumbers(): Figure[] {
  const place = (key: string): [number, number] | null => {
    const w = vitalWord(key), l = vitalLadder(key), i = w ? l.indexOf(w.trim().toLowerCase()) : -1;
    return i < 0 ? null : [i, l.length];
  };
  return scarFigures({
    ranges: stats?.ranges() ?? [], vital: place, encumbrance: vitalWord('encumbrance') ?? undefined, carried: carriedKg(),
    brute: xpMeter?.data.brute ?? null, tax: xpMeter?.tax ?? null, skills: equipment?.data.skills ?? {},
    ac: (['head', 'body', 'left arm', 'right arm', 'legs'] as const).map(where => {
      const worn = armourAt(where).map(x => { const it = equipment?.find(x); return it ? combatModel.armour(it) : null; }).filter((e): e is Estimate => !!e);
      return { place: where, measured: combatLog?.myAcAt(where, armourAt(where)) ?? null, worn: worn.length ? { ...worn[0], value: worn.reduce((t, e) => t + e.value, 0), sd: Math.hypot(...worn.map(e => e.sd)) } : null };
    }),
  });
}
const scarHpEstimate = (): Estimate | null => { const con = statBounds('constitution'); return con ? fromBand(maxHp(con.lo), maxHp(con.hi), 'mudlib') : null; };
function itemNumbers(it: Item): Figure[] { const str = statBounds('strength'); return itemFigures(equipment!, combatModel, it, str ? fromBand(str.lo, str.hi, 'mudlib') : null); }
/** One item's entry, in a card over the main window (clicking an item anywhere): the Objects screen without its list. */
let itemCard: EquipmentView | undefined;
let itemCardDeps: EquipmentViewDeps | undefined;
function showItem(id: string) {
  const dlg = document.getElementById('item-dlg') as HTMLDialogElement | null;
  if (!dlg || !itemCard) { openPop('equipment', 'equipment-dlg'); equipmentView?.reveal(id); return; }
  // open at once, with the item's name and a spinner; its card (which takes a moment to work out) fills it after
  const body = document.getElementById('item-dlg-body');
  const name = equipment?.get(id)?.name ?? '';
  const wait = document.createElement('div'); wait.className = 'item-loading';
  wait.append(Object.assign(document.createElement('div'), { className: 'item-spinner' }), Object.assign(document.createElement('div'), { className: 'item-loading-name', textContent: name }));
  body?.querySelectorAll('.item-loading').forEach(e => e.remove());
  body?.classList.add('item-busy'); body?.prepend(wait);
  if (!dlg.open) dlg.showModal();
  const token = (showItemToken = (showItemToken + 1) % 1e9);
  requestAnimationFrame(() => window.setTimeout(() => {
    if (token !== showItemToken) return; // (another item asked for meanwhile)
    try { itemCard!.reveal(id, true); } finally { wait.remove(); body?.classList.remove('item-busy'); }
  }, 0));
}
let showItemToken = 0;
let equipSaveTimer: number | undefined;
function equipmentChanged() {
  if (equipmentView && isOpen('equipment')) equipmentView.render();
  if (itemCard && (document.getElementById('item-dlg') as HTMLDialogElement | null)?.open) itemCard.render();
  window.clearTimeout(equipSaveTimer);
  equipSaveTimer = window.setTimeout(() => mud.saveStore('equipment', equipment!.data), 500);
}

/**
 * The experience count's "stats" check, by itself: a count is only used once "stats" has shown Scar not recovering
 * lost experience, so it's asked once a count begins (at login, and at the first kill after), and while a count
 * began during a recovery, every ten kills, until the recovery's over: then the count is reset (stats reset) so a
 * clean one starts.
 */
/**
 * A look at himself now and then ("exa me"), so his titles (a guild's goes up with its rank) stay current in the
 * Character panel: at login, then every 20 minutes while the player is at the keyboard (typed in the last 3
 * minutes: never while he's left alone).
 */
let lastTypedAt = 0;
/** A game line for the active effects (effects.ts); and "exa me", typed or ScottMud's own, read whole for them: its
 *  lines from "…presenting yourself as:" until the game stops answering. */
let selfLook: { lines: string[]; t: number } | null = null;
function effectLine(line: string) {
  effects.line(line);
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  if (/^You are (?:an? )?.+, presenting yourself as:$/i.test(t)) { selfLook = { lines: [], t: 0 }; }
  if (!selfLook) return;
  selfLook.lines.push(t);
  window.clearTimeout(selfLook.t);
  selfLook.t = window.setTimeout(() => { const s = selfLook; selfLook = null; if (s) { effects.selfExamined(s.lines); if (character) players?.own(character.data, { lines: s.lines, roomId: mapper.current?.id }); miniCombat?.(fightingInSelfLook(s.lines.join('\n'))); } }, 700);
  if (selfLook.lines.length > 40) { window.clearTimeout(selfLook.t); effects.selfExamined(selfLook.lines); selfLook = null; }
}
/**
 * Whether "exa me" says he's fighting: std/living/description.c describe_combat adds "You are in combat with X" (X
 * fights back), "You are fighting X", or "X is/are fighting you." (only someone else fighting him); with no fight, none.
 * Confirmed live: "You are fighting the orcish runt." in an "exa me" (session logs); the other two forms only from source.
 */
function fightingInSelfLook(text: string): boolean {
  return /^(?:>\s*)?You are (?:fighting|in combat with) /m.test(text) || /\b(?:is|are)(?: also)? fighting you\.\s*$/m.test(text);
}
// (the dial under his bars runs down: redrawn now and then while anything's on)
window.setInterval(() => { if (effects.active().length || herbEffectsOn()) renderMapHealth(); }, 5_000);
function selfExamDue(force = false) {
  if (!connected || Date.now() < replayingUntil) return;
  const last = Number(localStorage.getItem('selfExamAt') ?? 0);
  if (!force && (Date.now() - lastTypedAt > TIMED.selfExam.idleAfter || Date.now() - last < TIMED.selfExam.every)) return;
  localStorage.setItem('selfExamAt', String(Date.now()));
  quietly('exa me', () => {});
}
window.setInterval(() => selfExamDue(), 60_000);
// ---- who's in the game (wholist.ts): "who f", asked now and then while he's at the keys, folded away in the Claude window
let whoNow: WhoState | null = null, whoAskedAt = 0;
/** Whom the Who panel includes, as he left its buttons. */
const whoFilter: WhoFilter = { ...WHO_FILTER };
try { Object.assign(whoFilter, JSON.parse(localStorage.getItem('whoInclude') ?? '{}')); } catch { /* as they start */ }
for (const b of document.querySelectorAll<HTMLButtonElement>('#who-filters button')) {
  const k = b.dataset.f as keyof WhoFilter, show = () => b.setAttribute('aria-pressed', String(whoFilter[k]));
  b.onclick = () => { whoFilter[k] = !whoFilter[k]; localStorage.setItem('whoInclude', JSON.stringify(whoFilter)); show(); whoView?.render(); };
  show();
}
/** A "who f" answered, his or ScottMud's: those he knows on file, and who is on now. */
function whoReply(reply: string) {
  const w = players && parseWho(reply);
  if (!w) return;
  const on = new Map(w.known.map(k => [k.name, k.linkdead]));
  whoNow = { total: w.total, online: new Map(), unknown: w.unknown };
  for (const p of players.whoKnows(w.known)) whoNow.online.set(p.id, { linkdead: !!on.get(p.name!) });
  whoAskedAt = Date.now();
  whoView?.render();
  void paintWho();
}
/** Everyone in the Who panel of whom there's a description but no picture yet: painted, one at a time, once each (the player's wish, 2026-12-31). */
let paintingWho = false;
const whoPaintTried = new Set<string>(); // (one that couldn't be painted isn't asked for again until ScottMud is reloaded)
async function paintWho() {
  if (paintingWho || REPLAY || !players) return;
  paintingWho = true;
  try {
    for (const { p } of whoCards(players, whoNow)) {
      if (whoPaintTried.has(p.id) || !described(p)) continue;
      if (await herePic(playerPicKey(p))) continue;
      whoPaintTried.add(p.id);
      await codexPlayerPortrait(p);
    }
  } finally { paintingWho = false; }
}
function whoDue() {
  if (!connected) { if (whoNow) { whoNow = null; whoAskedAt = 0; whoView?.render(); } return; }
  if (REPLAY || !players || !inGame || encounter.active || Date.now() < replayingUntil || Date.now() - steedLinkAt < 10_000) return;
  if (Date.now() - whoAskedAt < TIMED.who.every || (whoAskedAt && Date.now() - lastTypedAt > TIMED.who.idleAfter)) return;
  whoAskedAt = Date.now();
  quietly('who f', whoReply, false, gagFold('Checking players online'));
}
window.setInterval(whoDue, 5_000);

/** After any "sell" (typed, Claude's or the shop run's): what's carried and in each container read again once the shop has answered, so the inventory is right whatever words the shop used. */
let sellRecheckT: number | undefined;
function sellRecheck() { window.clearTimeout(sellRecheckT); sellRecheckT = window.setTimeout(() => { if (connected) void checkInventory(); }, 2500); }

/** What he'd kept, brought back at login without its keep (see Supplies.recoveredLine): kept again, once the login has settled. */
const rekeep = new Set<string>();
let rekeepT: number | undefined;
function rekeepSoon(names: string[]) {
  for (const n of names) rekeep.add(n);
  window.clearTimeout(rekeepT);
  rekeepT = window.setTimeout(async () => {
    const step = (c: string) => new Promise<string>(res => quietly(c, res));
    for (const n of [...rekeep]) { rekeep.delete(n); if (connected && !supplies?.isKept(n)) await itemCmd(step, w => `keep ${w}`, n); }
  }, 6000);
}

let xpStatsAt = 0;
/**
 * After a kill, the checks that follow ("stats" for the experience, "hpack" for the saddlebag after the loot went in,
 * "exa me" to see whether he's still fighting) under one "Post-battle assessment" fold: made with the first of them,
 * for 30 s after the kill while he's in the same room. Otherwise none (each check as it was).
 */
let postBattle: { at: number; roomId?: string; fold?: ReturnType<Output['fold']> } | null = null;
function postBattleFold(): ReturnType<Output['fold']> | undefined {
  const p = postBattle;
  if (!p || Date.now() - p.at > 30_000 || p.roomId !== mapper.current?.id) return undefined;
  return (p.fold ??= gagFold('Post-battle assessment'));
}
function xpStatsCheck(afterKill: boolean) {
  if (!xpMeter || !connected || Date.now() < replayingUntil) return;
  // after every kill: "stats" (the experience counter read fresh each time, so the combat analysis is never behind),
  // once for kills that come together; at login, only when the count needs settling
  if (afterKill) { if (Date.now() - xpStatsAt < 1000) return; }
  else {
    const due = xpMeter.statsDue();
    if (due !== 'confirm' || Date.now() - xpStatsAt < 120_000) return; // (a count begun while recovering: the next kill's stats sees if that's over)
  }
  xpStatsAt = Date.now();
  // (after a kill always in the post-battle assessment's fold, a new one if he's moved on since; else in its own)
  const fold = afterKill ? postBattleFold() ?? (postBattle = { at: Date.now(), roomId: mapper.current?.id }, postBattleFold()) : undefined;
  quietly('stats', () => window.setTimeout(() => {
    if (!xpMeter?.recoveryOver) return;
    xpMeter.recoveryOver = false;
    tell('Experience: the recovery from the death is over, so the progress counter is reset for a clean count (the combat analyzer can use it from here).');
    quietly('stats reset', () => quietly('stats', () => {}));
  }, 600), false, fold);
}

/** Commands sent quietly, one at a time: their replies are read, not shown. */
const quietQueue: { cmd: string; done: (reply: string) => void; mine?: boolean; tries?: number; fold?: ReturnType<Output['fold']> }[] = [];
let quiet: { cmd: string; lines: string[]; done: (reply: string) => void; timer: number; epoch: number; pid?: number; sentAt?: number; mine?: boolean; tries?: number; fold?: ReturnType<Output['fold']>; askedIn?: string } | null = null;
/**
 * ScottMud's own checks shown folded: the command and its whole reply out of sight under one line that opens to show
 * them (the player's wish, 2026-12-25: "qlist" as "Checking Qarraba"). More can be added here.
 */
const FOLDED: { re: RegExp; title: string }[] = [{ re: /^date$/i, title: 'Checking when the game started' }, { re: /^qlist$/i, title: 'Checking Qarraba' }, { re: /^exa(?:mine)? (?:herb )?jar$/i, title: 'Checking herb jar' }, { re: /^exa(?:mine)? me$/i, title: 'Checking Scar' }, { re: /^stats(?: reset)?$/i, title: 'Checking experience' }, /* (his look at himself every 20 min, selfExamDue; a fight's has the post-battle fold) */ { re: /^(?:i|inv|inventory)$/i, title: 'Checking inventory' }, { re: /^read spellbook$/i, title: 'Reading the spellbook' }, { re: /^spells$/i, title: 'Checking spells' }, { re: /^spelleffects$/i, title: 'Checking spell effects' }];
/**
 * Whether a line read while a folded check waits is that check's reply, to go in its fold. The quiet queue takes every
 * line until the prompt as the reply, and lines that only came meanwhile (an NPC's emote, the room he walked into, a
 * search's find) were folded away with it (2026-12-25). What each check answers in:
 *  - qlist: the qarraba's table, or the game refusing ("You are busy with other things right now", searching);
 *  - compare stats: "You are stronger than…" / "The X is braver than you." / "Compare <whom/what>…?" / "You find no…";
 *  - an examine: anything but what plainly is something else (someone coming or going, speech, the exits of a room).
 * Nothing once he's in another room than the one it was asked in.
 */
function foldTakes(cmd: string, t: string, askedIn: string | undefined): boolean {
  if (!t) return true; // (a blank line or the prompt that ends it)
  if (askedIn !== mapper.current?.id) return false;
  const c = cmd.trim().toLowerCase();
  if (c === 'who f') return !!whoLine(t) || /^There are \d+ players in the game\b|^You are the only player\b|^Players in the realms\b|^\* linkdead\b|^[A-Z][a-z']+[*+]*(?:\s+[A-Z][a-z']+[*+]*)*$/.test(t);
  if (c === 'drink from bottle') return /^You (?:drink|can(?:no|')t|don't|have)\b|\bbottle\b|\b(?:empty|drunk|sober|intoxicated|tipsy)\b|^What\?/i.test(t);
  if (/^exa(?:mine)? bottle$/.test(c)) return !/\b(?:says|asks|shouts|tells you|exclaims):/i.test(t) && !isPasserBy(t);
  if (c === 'hglance') return /^Your (?:steed|horse|pony|mount)\b/i.test(t) || !!steedNeedLine(t) || /^You (?:are not|aren't) (?:riding|leading)\b|^You have no\b|^What\?$/i.test(t);
  if (/^(?:get|fill|empty|put|store|cut|look in|open|close|i)\b/.test(c) && (/\b(?:attacks? you|your attack|dodges?|parr(?:y|ies))\b|\bwith (?:his|her|its|your|their) [\w' -]+\.$/i.test(t) || isPasserBy(t) || /\b(?:says|asks|shouts|whispers|tells you|exclaims)\b.*:/i.test(t))) return false;
  if (c === 'health all' || /^health\b/.test(c)) return !!HEALTH_SELF.exec(t) || HEALTH_REPLY.test(t) || HEALTH_NAMED.test(t) || /^You (?:are not fighting|cannot see|can only determine|would be feeling)\b|^Determine whose\b/.test(t);
  if (c === 'hpack') return /^[|+]/.test(t) || /\bsaddlebag\b|^You (?:are not|aren't|have no)\b/i.test(t);
  if (c === 'qlist') return /^[|+]/.test(t) || /^You are busy with other things\b/.test(t);
  // (the herb jar's examine: its description, open or closed, and its table; supplies.ts HERB_BOX)
  if (/^exa(?:mine)? (?:herb )?jar$/.test(c)) return /^[|+]|\bDescription\s+Type\s+Str\s+Qty$|^It is (?:open|closed)\.|^A large transparent blue jar\b/.test(t) || /^You are busy with other things\b/.test(t);
  // (and the game's refusals, cmd/live/state.c compare: "You can only compare your stats to those of another living."
  // for a "thing" that was no one showed in the game window, 2026-12-28)
  if (/^compare\b/.test(c)) return /\b(?:than|as \w+ as) (?:you|the [\w' -]+)\.$|^You are (?:as|equally)\b|^Compare\b|^You find no\b|^Compare <whom|^You can only compare your stats\b|^The stats of .+ can only be compared\b|^It is pointless to compare\b|^You can't compare broken\b/i.test(t);
  if (isPasserBy(t) || /\b(?:says|asks|shouts|whispers|tells you|exclaims|sings|says to you)\b.*:/i.test(t)) return false;
  // (a look at the room: the whole room is its reply, its exits line too; not a blow)
  if (/^(?:l|look)$/.test(c)) return !YOU_HIT.test(t) && !/\b(?:attacks? you|your attack|dodges?|parr(?:y|ies))\b/i.test(t);
  // (an examine is about it: "He is wielding…". A line of his own ("You close your eyes and focus…", a blow of his) or
  // a blow at him, come in mid-fight, isn't: blows end "with his scimitar.", or tell of a dodge or a parry)
  if ((/^exa(?:mine)?\b/.test(c) || c === 'stats') && ((/^You\b/.test(t) && !/^exa(?:mine)? me$|^stats$/.test(c)) || /\b(?:attacks? you|your attack|dodges?|parr(?:y|ies)|with (?:his|her|its|your|their) [\w' -]+\.$)/i.test(t))) return false;
  if (settings.mapper.exitsRegex.some(x => { try { return new RegExp(x).test(t); } catch { return false; } })) return false;
  return true;
}
/** A player's health in "health all", by name, with no "The": "Lunatari is somewhat hurt." (cmd/live/state.c, SD_HEALTH). */
const HEALTH_NAMED = new RegExp(`^[A-Z][\\w'-]+ is (?:${HEALTH_LADDER.join('|')})\\.$`);
/** A fold for ScottMud's own checks, in the Claude window (out of the game's output: the player's wish, 2026-12-25). */
function gagFold(title: string): ReturnType<Output['fold']> { return output.fold(title, claudePanel ?? undefined); }
/** The fold the line just read belongs in (a folded check's reply), set by checkGag. */
let foldNow: ReturnType<Output['fold']> | null = null;
/**
 * Scar is in the middle of a search ("You start to search." until what it found, or didn't): the game answers
 * anything else with "You are busy with other things right now", so ScottMud's own commands wait for it to end.
 */
let searchingUntil = 0;
function searchBusyLine(raw: string) {
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  if (/^You start to search\b/i.test(l)) searchingUntil = Date.now() + 20_000;
  else if (searchingUntil && SEARCH_DONE.test(l)) searchingUntil = 0;
}
/**
 * A search just sent, its "You start to search." not come yet: ScottMud's checks wait from the moment it goes, or one
 * sent meanwhile takes that line and its prompt as its own reply and its real answer spills into the game window (the
 * jar's examine, 2026-12-27). A few seconds, made 20 when the search starts; a search refused ends sooner.
 */
function searchSent(cmd: string) { if (/^\s*search\b/i.test(cmd)) searchingUntil = Math.max(searchingUntil, Date.now() + 4000); }
const BUSY = /^\s*(?:>\s*)*You are busy with other things right now\b/m;
/** mine: a step Claude is seen taking (the sell routine): echoed as Claude's, not ScottMud's. */
function quietly(cmd: string, done: (reply: string) => void, mine = false, fold?: ReturnType<Output['fold']>) {
  if (REPLAY) return; // (a replay asks the game nothing: what was asked then is in the session, and read as typed)
  // a question whose answer is already known (asked since anything of his changed, in the last minute), or already
  // waiting to be asked: answered from that, not asked of the game again
  const k = infoKey(cmd);
  if (k) {
    const c = infoKnown.get(k);
    if (c && c.epoch === possessionsEpoch && Date.now() - c.at < INFO_FRESH_MS) { infoSaved++; window.setTimeout(() => done(c.reply), 0); return; }
    const waiting = quietQueue.find(x => x.cmd && infoKey(x.cmd) === k) ?? (quiet && infoKey(quiet.cmd) === k ? quiet : undefined);
    if (waiting) { infoSaved++; const first = waiting.done; waiting.done = r => { first(r); done(r); }; return; }
  }
  quietQueue.push({ cmd, done, mine, fold }); if (!quiet) nextQuiet();
}

// ---- what ScottMud already knows: info commands aren't asked again while nothing they'd answer can have changed
/** How long an answer is trusted with nothing changed (things can still change unannounced: a thief, a rot). */
const INFO_FRESH_MS = 60_000;
/** Goes up whenever anything of his may have changed: a command that moves, uses or changes things, or a line saying so. */
let possessionsEpoch = 0;
/** The last answer to each info command, and the epoch it was asked in. */
const infoKnown = new Map<string, { reply: string; epoch: number; at: number }>();
/** Questions answered without asking the game (for /checks). */
let infoSaved = 0;
const infoAsked = new Map<string, number>();
/**
 * An info command's key, or null: the inventory, the qarraba's list, a look at himself or his bottle, a look inside one
 * of his containers ("exa haversack" and "look in haversack" are the same question).
 */
function infoKey(cmd: string): string | null {
  const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^(?:i|inv|inventory)$/.test(c)) return 'i';
  if (c === 'qlist' || c === 'exa me' || c === 'exa bottle' || c === 'exa jar') return c;
  const m = /^(?:exa|examine|look in|l in) (?:my )?([\w ]+)$/.exec(c);
  if (!m || !supplies) return null;
  if (/ (?:in|from|on) /.test(m[1]) || splitOrdinal(m[1])) return null; // ("exa second berry in jar" is about the berry, not the jar)
  const noun = m[1].split(' ').pop()!;
  const boxes = [...supplies.containerNames(), supplies.data.pack?.name ?? ''].filter(Boolean);
  return boxes.some(b => b.split(' ').pop() === noun) ? `in:${noun}` : null;
}
/** Commands that change nothing he has: moving, looking, asking. Anything else (get, put, sell, eat, an alias…) may. */
const HARMLESS = /^(?:n|s|e|w|ne|nw|se|sw|u|d|up|down|north|south|east|west|northeast|northwest|southeast|southwest|in|out|enter|l|look|exa|examine|read|health|stats|skills|score|who|v|i|inv|inventory|qlist|appraise|compare|say|tell|reply|shout|emote|help|time|date|kill|attack|consider|search)\b/i;
/** A command went out (his, Claude's or ScottMud's): if it may change his things, what's known of them is stale. */
function possessionsCommand(cmd: string) { if (!HARMLESS.test(cmd.trim()) || /^(?:exa|look|l)\b.*\b(?:corpse|chest|box)\b/i.test(cmd)) { possessionsEpoch++; possessionsAt = Date.now(); } }
/** A game line saying something of his changed (given, stolen, broken, rotted, bought, sold). */
const POSSESSIONS_LINE = /^(?:You (?:get|take|pick up|drop|put|give|eat|drink|wield|wear|remove|stop wielding|buy|bought|sold|sell|fill|empty|receive|light|extinguish|open|close)\b|.+ (?:gives|hands) you\b|.+ (?:breaks|rots|decays|crumbles|disintegrates|falls apart|vanishes)\b|.+ steals?\b)/i;
function possessionsLine(t: string) { if (POSSESSIONS_LINE.test(t)) { possessionsEpoch++; possessionsAt = Date.now(); } }
function nextQuiet() {
  // (a delayed call after one finished: another may have gone out meanwhile, and its reply mustn't be lost)
  if (quiet) return;
  const q = quietQueue.shift();
  // disconnected: each one still waiting is answered with nothing, so whoever waits on it isn't left hanging
  if (q && !connected) { quiet = null; for (const x of [q, ...quietQueue.splice(0)]) { try { x.done(''); } catch (e) { console.warn(e); } } return; }
  if (!q) { quiet = null; return; }
  // (logging in: held until he's in the game, sent by nowInGame)
  if (q.cmd && !inGame) { quietQueue.unshift(q); quiet = null; return; }
  // (the pager waiting for a key: anything sent now would be swallowed by it, std/player/more.c's default case)
  if (q.cmd && pagerOpen) { quietQueue.unshift(q); quiet = null; window.setTimeout(nextQuiet, 400); return; }
  // (he's writing in the game's editor: it would be written into his text. Sent once he's done: editorChanged)
  if (q.cmd && editor.open) { quietQueue.unshift(q); quiet = null; return; }
  // (a step on its way: held until its room has come, else the room's text comes as the reply and the real reply after
  // it; an "hglance" sent with a "w" had its steed lines shown and the room's taken for its reply, 2026-12-25)
  if (q.cmd && mapper.moving()) { quietQueue.unshift(q); quiet = null; window.setTimeout(nextQuiet, 250); return; }
  // (searching: held until the search is over, so it isn't answered "busy")
  if (q.cmd && Date.now() < searchingUntil) { quietQueue.unshift(q); window.setTimeout(nextQuiet, 500); return; }
  // a mark in the queue (no command): everything before it has had its reply
  if (!q.cmd) { quiet = null; try { q.done(''); } finally { nextQuiet(); } return; }
  possessionsCommand(q.cmd);
  quiet = { cmd: q.cmd, lines: [], done: q.done, timer: window.setTimeout(quietTimeout, 4000), sentAt: Date.now(), epoch: possessionsEpoch, mine: q.mine, tries: q.tries };
  { const k = infoKey(q.cmd); if (k) infoAsked.set(k, (infoAsked.get(k) ?? 0) + 1); }
  herbCommand(q.cmd);
  // (counted, so its prompt doesn't close the next command's reply early; and its place in line kept: what comes while a
  // command sent before it is still being answered is that command's, its prompt too, not this check's: quietLine)
  quiet.pid = mapper.noteCommand(q.cmd, true);
  finances?.onCommand(q.cmd);
  supplies?.onCommand(q.cmd); // (an "i" is read for the inventory, hidden or not)
  const folded = FOLDED.find(f => f.re.test(q.cmd.trim())); // (whoever in ScottMud sent it: the sale's steps too)
  // (a fold of its own, or one a run of checks shares: a room's sizing up)
  if (q.fold || folded) { quiet.fold = q.fold ?? gagFold(folded!.title); quiet.askedIn = mapper.current?.id; quiet.fold.add([{ text: `[ScottMud] ${q.cmd}`, style: {} }], null, 'echo'); }
  else if (q.mine) echoCmd(`[Claude] ${q.cmd}`); else if (settings.echoCommands) echoCmd(`[ScottMud] ${q.cmd}`); // (its checks too: their replies show)
  mud.send(q.cmd, false);
}
/** A folded check is out and it's its turn to be answered (no command sent before it still waiting): what comes is its. */
function quietFoldAnswering(): boolean {
  const q = quiet;
  if (!q?.fold) return false;
  const a = mapper.answering();
  return q.pid === undefined || a === null || a >= q.pid;
}
/** A check's wait run out: still in line behind a command being answered, it waits on (up to 20 s); else it's over. */
function quietTimeout() {
  const q = quiet;
  if (!q) return;
  const a = mapper.answering();
  if (q.pid !== undefined && a !== null && a < q.pid && Date.now() - (q.sentAt ?? 0) < 20_000) { q.timer = window.setTimeout(quietTimeout, 1000); return; }
  finishQuiet();
}
function finishQuiet() {
  const q = quiet;
  if (!q) return;
  window.clearTimeout(q.timer);
  quiet = null;
  const reply = q.lines.join('\n');
  // answered "busy" (something kept him at it that ScottMud didn't see start): asked again shortly, not answered with that
  if (BUSY.test(reply) && (q.tries ?? 0) < 8) { quietQueue.unshift({ cmd: q.cmd, done: q.done, mine: q.mine, tries: (q.tries ?? 0) + 1 }); window.setTimeout(nextQuiet, 2000); return; }
  // (remembered only if nothing changed while it was out, and it was answered)
  { const k = infoKey(q.cmd); if (k && reply && q.epoch === possessionsEpoch) infoKnown.set(k, { reply, epoch: q.epoch, at: Date.now() }); }
  // (the inventory is filed before whoever asked for it goes on: its prompt comes here first, so they went by the one
  // before, and a key just handed over "isn't something Scar holds", 2026-12-30)
  if (infoKey(q.cmd) === 'i') { const ev = supplies?.onLine(''); if (ev) onLampEvent(ev); roomDetails?.refresh(); }
  try { q.done(reply); } finally { window.setTimeout(nextQuiet, 300); }
}
/** A line while a quiet command is out: part of its reply (hidden), unless it's plainly the fight or someone talking. */
function quietLine(plain: string, isPrompt: boolean): boolean {
  if (!quiet) return false;
  // (a command sent before this check is still being answered (mapper.ts pending, one prompt a command): its lines and
  // its prompt aren't this check's. Taken for it, they closed it early ("You attack the dark guard." and the kill's
  // prompt for "health all"), and its real reply then showed in the game window with a stray prompt, 2026-12-27)
  if (quiet.pid !== undefined) { const a = mapper.answering(); if (a !== null && a < quiet.pid) { if (isPrompt) { window.clearTimeout(quiet.timer); quiet.timer = window.setTimeout(quietTimeout, 4000); } return false; } }
  const t = plain.replace(/^(?:>\s*)+/, '').trim();
  // (the pager stopping a long reply isn't its end: "a" brings the rest, pagerLine)
  if (PAGER_RE.test(t)) { window.clearTimeout(quiet.timer); quiet.timer = window.setTimeout(finishQuiet, 6000); return true; }
  if (isPrompt) { if (quiet.lines.length) finishQuiet(); return !t; }
  if (!t) return true;
  // (a table's rows and borders are the reply whatever words they hold: "| 1 | [rushwash] bunch of leaves | Herb |"
  // isn't someone leaving)
  if (/^[|+]/.test(t)) { quiet.lines.push(t); return true; }
  if (YOU_HIT.test(t) || /\b(?:attacks you|hits you|died|You killed|tells you|says:|shouts:)\b/.test(t)) return false;
  // (a wizard's title can read like someone coming: "Lord Ormath arrives precisely when he means to, male Istari")
  if (quiet.cmd === 'who f' && whoLine(t)) { quiet.lines.push(t); return true; }
  // (someone coming or going isn't part of the reply either: it still shows, a check being gagged)
  if (isPasserBy(t)) return false;
  quiet.lines.push(t);
  return true;
}

/**
 * What Scar carries, read now and out of sight: the inventory, then a look inside each container (his
 * backpack, a jar…). Returns what's carried, what's in each container, and what's left to sell.
 */
function checkInventory(): Promise<{ carried: unknown; containers: unknown; to_sell: string[]; kept: string[]; hold?: string[] }> {
  return new Promise(resolve => {
    if (!supplies || !connected) { resolve({ carried: [], containers: {}, to_sell: [], kept: [] }); return; }
    const sp = supplies;
    quietly('i', () => {
      const boxes = sp.containerNames().filter(b => !HERB_BOX.test(b)); // (the herb container's contents come from its own listing)
      let left = boxes.length;
      const done = () => { keepSupplies(); resolve({ carried: sp.data.carried, containers: sp.data.containers ?? {}, ...(tradeHold.size ? { hold: [...tradeHold].map(n => `${n}: looks better than what Scar has on; the player is deciding whether to trade up. Don't sell it.`) } : {}), to_sell: sp.toSell().filter(x => { const n = oneOfItem(x.replace(/ \(in the .*\)$/, '').replace(/^\d+ × /, '')); return !tradeHold.has(n) && !isImbued(n); }).map(x => { const n = x.replace(/ \(in the .*\)$/, '').replace(/^\d+ × /, ''); return `${x} [${itemKind(x)}]${equipment && !equipment.valuedNow(n) ? ' [value?]' : ''}`; }), kept: [...(sp.data.kept ?? []), ...(sp.data.unsellable ?? []).map(n => `${n} (won't sell: kept or a quest item)`)] }); };
      if (!left) { done(); return; }
      for (const b of boxes) quietly(`exa ${itemNoun(b)}`, reply => { for (const l of reply.split('\n')) sp.onLine(l); if (--left === 0) done(); });
    });
  });
}

/** What kind of thing an item is, for shops that only buy one kind: from the Codex · Objects, else its inventory category or its noun. */
function itemKind(entry: string): 'weapon' | 'armour' | 'other' {
  const name = entry.replace(/ \(in the .*\)$/, '').replace(/^\d+ × /, '');
  const known = equipment?.find(name);
  if (known && known.slot !== 'other') return known.slot;
  const cat = supplies?.data.carried?.find(c => c.name === name)?.category ?? '';
  if (/^weapons?$/.test(cat)) return 'weapon';
  if (/^armou?rs?$/.test(cat)) return 'armour';
  if (/\b(?:sword|shortsword|longsword|broadsword|cutlass|scimitar|sabre|saber|rapier|dagger|knife|dirk|club|mace|hammer|axe|hatchet|waraxe|spear|pike|polearm|halberd|staff|quarterstaff|flail|whip|bow|crossbow|sling|javelin|trident|morningstar|cudgel|maul)$/.test(name)) return 'weapon';
  if (/\b(?:helm|helmet|cap|shield|buckler|boots|greaves|bracers|gauntlets|gloves|armour|armor|mail|chainmail|platemail|plate|breastplate|cuirass|jerkin|hauberk|coif|vambraces|leggings|robe|cloak|tunic)$/.test(name)) return 'armour';
  return 'other';
}

/** Scar's supplies (lamp, oil, food, the pack) kept, so a shop run's "sell all" leaves them be. Once each per session. */
const keepAsked = new Set<string>();
/** A supply Scar depends on: his lamp, oil flasks, food, the pack. */
const isSupplyItem = (name: string, category = '') => /\blamp\b|\bflasks? of (?:lamp-)?oil\b|\boil-?flasks?\b/i.test(name) || PACK.test(name) || category === 'food' || !!supplies?.data.foods[name] || FOOD_WORD.test(name);
const FOOD_WORD = /\b(?:bread|loaf|cheese|soup|stew|meat|steak|duck|chicken|fish|pie|sandwich|oats|porridge|apple|berr(?:y|ies)|nuts|ham|bacon|sausage|roast|cake|biscuits?|ration|egg|potato|jerky|pastry|bun|muffin)s?$/i;
function keepSupplies() {
  if (!supplies || !connected) return;
  for (const c of supplies.data.carried ?? []) {
    // only what's known not to be kept (the game has said so), and never what it says can't be kept (food)
    if (!isSupplyItem(c.name, c.category) || c.category === 'food' || !supplies.isKnownNotKept(c.name) || supplies.isNotKeepable(c.name) || keepAsked.has(c.name)) continue;
    keepAsked.add(c.name);
    withHeld(oneOfItem(c.name), (w, alone) => claudeSend(`keep ${c.count > 1 && alone ? pluralName(w) : w}`));
  }
  // supplies that went into a container ("fill backpack" takes whatever isn't kept): out again, and kept
  for (const [box, { contents }] of Object.entries(supplies.data.containers ?? {})) for (const c of contents) {
    // (not the qarraba's: herbs aren't food, and they stay in their jar)
    if (box === HERB_KEY || HERB_BOX.test(box)) continue;
    if (!isSupplyItem(c.name) || supplies.isNotKeepable(c.name) || supplies.isKept(c.name) || keepAsked.has(`out:${c.name}`)) continue;
    keepAsked.add(`out:${c.name}`);
    void (async () => {
      const one = oneOfItem(c.name);
      const r = await itemCmdAll(act, w => `get ${w} from ${box.split(' ').pop()}`, one, c.count, { box });
      if (gotten(r)) await itemCmdAll(act, w => `keep ${w}`, one, c.count);
    })();
  }
}

/** A corpse looted, or a bank deposit: what mobs are worth (loot.ts). */
function lootLine(line: string) {
  if (!npcs) return;
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  let m = LOOTED.exec(t);
  if (m) { const { items, coinsCc } = parseLoot(m[1]); const desc = m[2].toLowerCase(); npcs.looted({ npcId: npcHere(desc, mapper.current?.id)?.id, desc, items, coinsCc, at: new Date().toISOString() }); return; }
  m = DEPOSITED.exec(t);
  if (m) {
    // the check: what the loot banked since the last deposit should have come to, against what was deposited
    const cc = coinWords(m[1]);
    const r = npcs.deposited(cc, item => equipment?.sellValue(item) ?? null);
    if (r.corpses) tell(`Codex: deposited ${cc} copper; the ${r.corpses} corpse${r.corpses === 1 ? '' : 's'} looted since the last deposit should have come to about ${Math.round(r.predictedCc)}${r.unvalued ? ` (${r.unvalued} item${r.unvalued === 1 ? '' : 's'} not valued yet)` : ''}.`);
  }
  // a shop that won't buy something ("The bone flute is not interesting."): kept as a quote of nothing at this shop
  const ni = NOT_INTERESTING.exec(t);
  if (ni && equipment) equipment.quoted(ni[1].toLowerCase(), 0, mapper.current?.id);
  // a shopkeeper's offer ("I could offer about 5 silver and 58 copper coins for your worn shortsword.", "You would get 12 silver and 33 copper coins for the crude leather vest."): its sell value
  const o = OFFER.exec(t);
  if (o && equipment) { const cc = coinsToCc(o[1]); if (cc !== undefined) equipment.quoted(o[2].toLowerCase(), cc, mapper.current?.id); }
}

/**
 * Where things come from, onto their Codex entries: bought (at which shop, for how much), seen for sale in a
 * shop's list, looted from a corpse (whose), picked up off the ground, given by someone, taken out of
 * something that isn't Scar's (a donation box, a chest).
 */
let lastPaid: { cc: number; to: string; at: number } | null = null;
function itemSources(line: string, past?: { roomId?: string; room?: string; at?: string }) {
  if (!equipment || !(connected || past)) return;
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  if (!t) return;
  const here = past ? (past.roomId ? mapper.data.rooms[past.roomId] : undefined) : mapper.current;
  const at = { roomId: here?.id ?? past?.roomId, room: here ? roomTitle(here) : past?.room, when: past?.at };
  const E = equipment;
  const each = (list: string, src: Omit<import('./equipment').ItemSource, 'first' | 'last' | 'times'>) => {
    for (const raw of list.split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean)) {
      if (/\bcoins?\b|\bcorpse\b|\btickets?\b/i.test(raw)) continue;
      const name = oneOfItem(raw);
      if (name && !junk(name)) E.foundAt(name, src);
    }
  };
  let m: RegExpExecArray | null;
  // paying: "You give 9 gold and 14 silver coins to the shopkeeper." then "He gives you 10 copper coins back."
  if ((m = /^You (?:give|pay) (.+?coins?) to (?:the )?(.+?)\.?$/i.exec(t))) { const cc = coinsToCc(m[1]); if (cc !== undefined) lastPaid = { cc, to: m[2], at: Date.now() }; return; }
  if ((m = /^(?:He|She|It|The [\w' -]+?) gives you (.+?coins?) back\.?$/i.exec(t))) { const cc = coinsToCc(m[1]); if (lastPaid && cc !== undefined) lastPaid.cc -= cc; return; }
  // bought
  if ((m = /^You bought (.+?)\.?$/i.exec(t) ?? /^You pay [^.]*? and get (?:your )?(.+?)\.?$/i.exec(t))) {
    const paid = lastPaid && Date.now() - lastPaid.at < 5000 ? lastPaid : null;
    each(m[1], { how: 'bought', from: paid?.to, cc: paid && paid.cc > 0 ? paid.cc : undefined, ...at });
    lastPaid = null;
    return;
  }
  // a shop's list: "A blue-steel broadsword                   11 gc  2 sc  9 cc"
  if ((m = /^(?:An?\s+|The\s+|\d+\s+)?([a-z][\w' -]+?)\s{2,}((?:\d+\s*[pgsc]c\s*)+)$/i.exec(t))) {
    const cc = coinsToCc(m[2].replace(/(\d+)\s*pc/gi, '$1 platinum').replace(/(\d+)\s*gc/gi, '$1 gold').replace(/(\d+)\s*sc/gi, '$1 silver').replace(/(\d+)\s*cc/gi, '$1 copper'));
    const name = oneOfItem(m[1]);
    if (name && !junk(name)) E.foundAt(name, { how: 'for sale', cc, ...at });
    return;
  }
  // given: "Yanvar gives you many little blue berries."
  if ((m = /^(.+?) gives you (.+?)\.?$/.exec(t)) && !/\bback$/i.test(m[2]) && !/^You\b/.test(m[1]) && !/^(?:an? |the )?(?:pat|hug|kiss|look|glance|nod|smile|wink|grin|wave|hand|chance|moment|feeling|impression|creeps|lecture|warning|piece of (?:his|her|its|their) mind)\b/i.test(m[2])) { each(m[2], { how: 'given', from: m[1].replace(/^The /, ''), ...at }); return; }
  // picked up / taken out of something / looted
  if ((m = /^You (?:get|take|pick up) (.+?)(?: from (.+?))?\.$/i.exec(t)) && !notAPickup(m[1])) {
    const from = m[2]?.replace(/\s*\(.*?\)\s*$/, '').trim();
    if (!from) { each(m[1], { how: 'ground', ...at }); return; }
    const corpse = /^(?:the )?corpse of (?:an? |the )?(.+)$/i.exec(from);
    if (corpse) { each(m[1], { how: 'looted', from: corpse[1], ...at }); return; }
    // (out of his own pack or pouch: not a find)
    const box = oneOfItem(from.replace(/^(?:the|your)\s+/i, ''));
    const mine = [...(supplies?.containerNames() ?? []), supplies?.data.pack?.name ?? ''].filter(Boolean);
    if (/^your\b/i.test(from) || mine.some(c => c === box || c.endsWith(box.split(' ').pop()!))) return;
    each(m[1], { how: 'container', from: box, ...at });
  }
}

/** Just bought ("You pay the storekeeper and get your flask of oil."): a supply is kept at once. */
function keepBought(line: string) {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  const m = /^You pay [^.]*? and get (?:your |an? |the )?(.+?)\.?$/i.exec(t) ?? /^You bought (?:an? |the |some )?(.+?)\.?$/i.exec(t);
  if (!m || !connected) return;
  const name = m[1].toLowerCase().replace(/\s*\(.*\)$/, '');
  if (!isSupplyItem(name)) { boughtGear(name); return; }
  // gathered a moment (three flasks bought in a row are kept together: "keep flasks")
  boughtToKeep.set(name, (boughtToKeep.get(name) ?? 0) + 1);
  window.clearTimeout(keepTimer);
  keepTimer = window.setTimeout(() => {
    for (const [n, k] of boughtToKeep) { lampLast = { cmd: '', at: 0 }; withHeld(oneOfItem(n), (w, alone) => claudeSend(`keep ${k > 1 && alone ? pluralName(w) : w}`)); }
    boughtToKeep.clear();
  }, 1500);
}
const boughtToKeep = new Map<string, number>();
let keepTimer: number | undefined;

/** One of an item, from the game's words for some of it: "seven crude leather vests" -> "crude leather vest", "a dirty sack (open)" -> "dirty sack". */
function oneOfItem(text: string): string {
  const t = text.trim().replace(/\s*\(.*?\)\s*$/, '');
  const m = /^(?:an?|the|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|many|several|some|a few|\d+)\s+(.+)$/i.exec(t);
  const rest = (m ? m[1] : t).toLowerCase();
  if (!m || /^(?:an?|the|one)\s/i.test(t)) return rest;
  // plural: the head noun singular ("pairs of steel boots" -> "pair of steel boots", "vests" -> "vest")
  const sing = singular;
  const of = rest.indexOf(' of ');
  // ("four sweet-smelling bunch of golden flowers": the game's words for several sweet-smelling golden flowers)
  if (/^\S.*? bunch of /.test(rest)) return oneOfSupply(t).name;
  if (of > 0) { const head = rest.slice(0, of).split(' '); head[head.length - 1] = sing(head[head.length - 1]); return `${head.join(' ')}${rest.slice(of)}`; }
  const w = rest.split(' '); w[w.length - 1] = sing(w[w.length - 1]); return w.join(' ');
}

/** Is this thing something an open quest is after (then it's never detritus)? */
function questWants(name: string): boolean {
  const n = name.toLowerCase();
  return allWanted().some(w => n.includes(w) || w.includes(oneOfItem(n)));
}
/** What open quests are after, all together: worked out once a couple of seconds, not once per thing he carries. */
let questWantCache: { at: number; list: string[] } | null = null;
function allWanted(): string[] {
  if (!questWantCache || Date.now() - questWantCache.at > 2000) questWantCache = { at: Date.now(), list: [...new Set(quests.all.flatMap(q => wantedThings(q)))] };
  return questWantCache.list;
}
/** Litter (bones, rocks, rags, broken leavings) unless something marks it out or a quest wants it. */
// (nor anything the Codex knows is worn or wielded, whatever its name: "a twisted elven skull" is a helmet, "made to be worn
// on the head", 2026-12-27. By its exact name only: an orc skull isn't the elven one)
const gear = (n: string) => { const it = equipment?.all.find(i => i.name === n || i.variants?.includes(n)); return it?.slot === 'armour' || it?.slot === 'weapon'; };
const junk = (name: string) => isDetritus(name, n => questWants(n) || isSpellComponent(n) || gear(n));

/**
 * What the herb jar said of a herb (supplies.ts jarLine): its own listing first, then by its true name (the listing's
 * bracket, else the one an herbalist or its examine gave), then by its description alone, but only where nothing
 * says it's a different herb: a loose "little blue berry" may be attanar or blueberry.
 */
function jarOf(name: string): import('./supplies').JarSays | undefined {
  const sp = supplies;
  if (!sp) return undefined;
  const own = sp.herbStock().find(h => h.name === name)?.jar;
  if (own) return own;
  const desc = herbKey(name), tn = (bracketName(name) ?? sp.data.herbInfo?.[herbInfoKey(name)]?.trueName)?.toLowerCase();
  const jar = sp.data.herbJar ?? {};
  if (tn && jar[`[${tn}] ${desc}`]) return jar[`[${tn}] ${desc}`];
  const byDesc = jar[desc];
  if (!byDesc) return undefined;
  if (tn) return byDesc.trueName === tn ? byDesc : undefined;
  // (no true name known: only if the jar has seen one herb by that description)
  const names = new Set(Object.keys(jar).filter(k => k.replace(/^\[[^\]]*\]\s*/, '') === desc && k.startsWith('[')).map(k => k));
  return names.size <= 1 ? byDesc : undefined;
}
/** His herb container (supplies.ts HERB_BOX): the word the game takes for it, the command that lists it, what's in it. */
const hbw = () => supplies?.herbBoxWord() ?? 'qarraba';
const hbList = () => supplies?.herbListCmd() ?? 'qlist';
const herbStock = () => supplies?.herbStock() ?? [];
/**
 * Herbs back into the herb container. Into the jar always "put herbs in jar": every herb belongs in it, and a herb's
 * own words ("aromatic seeds", "berry") were refused there (the player's wish, 2026-12-27). Into a qarraba, the one
 * herb by name, as before (`one`).
 */
const putHerbsIn = (step: (cmd: string) => Promise<string>, one: () => Promise<string>) => supplies?.herbBoxKind() === 'jar' ? step(`put herbs in ${hbw()}`) : one();
/** An appraise of one of his things (which names what it read, so the right one of several is known by its answer). */
function appraiseObject(name: string, done: (reply: string) => void) {
  void (async () => {
    const f = await findHeld(quietStep, name);
    if (f?.reply) { done(f.reply); return; }
    done(await itemCmd(quietStep, w => `appraise ${w}`, name));
  })();
}

/** Things whose first word marks them rare: kept at once (never sold or dropped by mistake), with a fanfare. */
const RARE = /^(?:unusual|peculiar|exotic)\b/i;

/** Looted or picked up: a rare thing kept; appraise what the Codex hasn't read; a weapon like his own, compare it with his. */
function equipLoot(line: string) {
  if (!connected) return;
  const m = LOOT.exec(line.replace(/^(?:>\s*)+/, '').trim());
  if (m && notAPickup(m[1])) return;
  if (!m) return;
  for (const part of m[1].split(/,\s*|\s+and\s+/).map(x => x.trim())) {
    if (!RARE.test(part)) continue;
    // (one of them, by the game's own plural: "a black iron greaves" stays greaves; "two ... bracerses" is bracers)
    const name = counted(part).desc.replace(/^(?:an?|the)\s+/i, '');
    withHeld(name, w => claudeSend(`keep ${w}`));
    celebrate();
    tell(`A rare find: the ${name}! Kept, so it's never sold or dropped by mistake.`);
  }
  // appraising what he picks up only while grinding: a ticket handed over, a purchase, a thing picked up
  // on the way aren't loot to judge (and their replies stay his to see)
  if (!equipment || !(grind.active || selling)) return;
  const items = m[1].split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(x => x && !/\bcoins?\b|\bcorpse\b|\btickets?\b/i.test(x) && !junk(x));
  for (const raw of items) {
    // one of it, as the game names one: no count ("seven", "many"), no "(open)", singular
    const name = oneOfItem(raw);
    const known = equipment.find(name);
    if (known?.readings.length) { compareWithMine(known); continue; }
    appraiseObject(name, reply => { const it = equipment!.appraised(name, reply); supplies?.keepFromText(it?.name ?? name, reply); if (it) compareWithMine(it); });
  }
}

/** Gear by its name: a weapon or something worn (so a purchase is worth appraising against his own). */
const GEAR_NAME = /\b(?:sword|longsword|shortsword|broadsword|blade|axe|battleaxe|dagger|knife|dirk|stiletto|mace|club|cudgel|hammer|warhammer|maul|spear|pike|lance|halberd|glaive|polearm|staff|quarterstaff|whip|scimitar|cutlass|rapier|sabre|saber|falchion|katana|flail|morningstar|trident|sickle|scythe)s?\b/i;
/** Things Scar bought this session (not in his last inventory yet, but his). */
const recentlyBought = new Set<string>();
/** Just bought something that looks like a weapon or armour: appraise it and compare it with his own. */
function boughtGear(name: string) {
  if (!equipment || !(GEAR_NAME.test(name) || slotsFromName(name).length)) return;
  recentlyBought.add(name);
  window.setTimeout(() => {
    const E = equipment!;
    const known = E.find(name);
    if (known?.readings.length) compareWithMine(known);
    else appraiseObject(name, reply => { const it = E.appraised(name, reply); supplies?.keepFromText(it?.name ?? name, reply); if (it) compareWithMine(it); });
  }, 1200);
}
/** Is this item Scar's and not on him (carried, in his pack's top level, or just bought)? */
function ownsSpare(it: Item): boolean {
  if (!equipment) return false;
  if (recentlyBought.has(it.name) || [...recentlyBought].some(n => equipment!.find(n) === it)) return true;
  return (supplies?.data.carried ?? []).some(c => !/^(?:worn|wielded)$/i.test(c.category) && (c.name === it.name || equipment!.find(c.name) === it));
}

/** A weapon of the kind Scar wields: compare it with his, and say so if it looks better. */
function compareWithMine(it: Item) {
  if (!equipment || (it.slot !== 'weapon' && it.slot !== 'armour')) return;
  const E = equipment;
  // what he has on in that slot, of the same kind (his sword for a sword, his helmet for a helmet)
  const onNow = (it.slot === 'weapon' ? supplies?.data.wielded : supplies?.data.worn) ?? [];
  const sameKind = (n: string) => { const k = E.find(n); return k !== it && (!k || !k.kind || !it.kind || k.kind === it.kind); };
  let mineName = onNow.find(sameKind);
  // wielding nothing (after logging in, weapons are only carried): the weapon of that kind he carries
  // stands for his own (one he has appraised first)
  let held = !!mineName;
  if (!mineName && it.slot === 'weapon' && !onNow.length) {
    const spare = (supplies?.data.carried ?? []).filter(c => /^weapons$/i.test(c.category) && c.name !== it.name && E.find(c.name) !== it && sameKind(c.name));
    mineName = (spare.find(c => E.find(c.name)?.readings.length) ?? spare[0])?.name;
    held = false;
  }
  if (!mineName) return;
  const go = (mine: Item) => {
    if (mine === it || mine.slot !== it.slot || !mine.kind || !it.kind || mine.kind !== it.kind) return; // (the same kind of gear only: never a pin against a helmet)
    const tell = () => { if (E.judge(it, mine) === 'better') offerTradeUp(it, mine, held); };
    if (!it.comparisons.some(c => c.other === mine.id)) void compareHeld(quietStep, it.name, mine.name).then(reply => { if (reply) E.compared(reply.split('\n').find(l => COMPARE_REPLY.test(l) || ARMOUR_COMPARE.test(l)) ?? reply); tell(); });
    else tell();
  };
  const known = E.find(mineName);
  // his own never appraised: appraise it too, so there's something to judge against
  if (known?.readings.length) go(known);
  else appraiseObject(oneOfItem(mineName), reply => { const m = E.appraised(mineName, reply); if (m) go(m); });
}

/**
 * A looted item clearly better than what Scar has on in that slot (same kind only): offer to trade up.
 * Not mid-fight: it waits until the fight is over. Once per item.
 */
const tradeOffered = new Set<string>();
const tradeQueue: { it: Item; mine: Item; held: boolean }[] = [];
/** Items that look better than what Scar has on, until he decides: a sell run leaves them alone. */
const tradeHold = new Set<string>();
function offerTradeUp(it: Item, mine: Item, held = true) {
  tradeHold.add(it.name);
  if (tradeOffered.has(it.id)) return;
  if (encounter.active || claudePanel?.picking || askResolve) { if (!tradeQueue.some(x => x.it === it)) tradeQueue.push({ it, mine, held }); return; }
  tradeOffered.add(it.id);
  const weapon = it.slot === 'weapon';
  const guess = equipment!.skill === 'untrained' ? ' (Scar\'s eye for gear is untrained, so it\'s a judgement from worth and comparison)' : '';
  claudePanel.choices(`The ${it.name} looks clearly better than your ${mine.name}${guess}. Trade up?`, [
    { id: 'yes', title: weapon ? `Yes, wield the ${it.name}` : `Yes, wear the ${it.name}`, detail: !held ? `wield the ${it.name} (you're wielding nothing now)` : weapon ? `unwield the ${mine.name}, wield the ${it.name}` : `remove the ${mine.name}, wear the ${it.name}` },
    { id: 'no', title: `No, keep the ${mine.name}` },
  ], c => {
    tradeHold.delete(it.name);
    if (c.id !== 'yes') { void sellRefused(it.name); return; }
    // (the old one stays in his pack: a shop run sells it)
    void (async () => {
      if (held) { await itemCmd(act, w => `${weapon ? 'unwield' : 'remove'} ${w}`, mine.name); }
      await itemCmd(act, w => `${weapon ? 'wield' : 'wear'} ${w}`, it.name);
      quietly('i', () => {});
    })();
  });
}
/** Held back from a sale (kept with the game's "keep") while he decided whether to trade up: the keep comes off if he says no. */
const tradeKept = new Set<string>();
/**
 * He turned down trading up to it: it's for selling like the rest. The keep a sale put on it comes off; then,
 * once any sale under way is over, it's sold here if he's in a shop (else the next sale takes it).
 */
async function sellRefused(name: string) {
  if (!connected || !supplies || isImbued(name)) return; // (imbued things are never sold)
  const unkept = tradeKept.delete(name);
  if (unkept) { await itemCmd(act, w => `unkeep ${w}`, name); supplies.setKept([name], false); }
  for (let i = 0; i < 120 && sellingNow; i++) await new Promise(r => window.setTimeout(r, 500));
  if (!connected || supplies.isKept(name)) return; // (kept by him: his to sell)
  const has = (supplies.data.carried ?? []).some(x => oneOfItem(x.name) === name);
  if (!has && !(supplies.toSell() ?? []).some(x => x.includes(name))) return; // (gone already: sold with the rest)
  if (!isShop(mapper.current?.id)) { if (unkept) tell(`The ${name} isn't kept any more: the next sale sells it.`); return; }
  let r = await itemCmd(act, w => `sell ${w}`, name);
  const pack = supplies.data.pack?.name;
  if (!SALE_MONEY.test(r.replace(/\s*\n\s*/g, ' ')) && pack && gotten(await itemCmd(act, w => `get ${w} from ${pack.split(' ').pop()}`, name, { box: pack }))) r = await itemCmd(act, w => `sell ${w}`, name);
  const flat = r.replace(/\s*\n\s*/g, ' ');
  const money = SALE_MONEY.exec(flat);
  if (money) { const cc = coinsToCc(money[1]) ?? coinWords(money[1]); if (cc) { equipment?.quoted(name, cc, mapper.current?.id); chaChing(); } tell(`Sold the ${name} you turned down, for ${money[1]}.`); }
  else tell(`Couldn't sell the ${name} here: "${r.split('\n')[0].trim()}". The next sale tries again.`);
  sellRecheck();
}
// trade-up offers that came up mid-fight: once it's over
window.setInterval(() => { if (tradeQueue.length && !encounter.active && !claudePanel?.picking && !askResolve) { const t = tradeQueue.shift()!; offerTradeUp(t.it, t.mine, t.held); } }, 1500);

/** Your own appraising and comparing: into the Codex too. */
function equipFromReply(cmd: string, reply: string) {
  if (!equipment) return;
  const c = cmd.trim();
  // (a room's key handed over, or used up: neither says so in words the inventory follows, so it's read again)
  if (connected && (LODGED.test(reply) || KEY_USED.test(reply))) quietly('i', () => {});
  const ap = /^(?:appraise|ap)\s+(.+)$/i.exec(c);
  if (ap && !/^(?:enemy|stats)\b/i.test(ap[1])) { const it = equipment.appraised(ap[1], reply); if (it) ownWear(it.name, reply); supplies?.keepFromText(it?.name ?? ap[1].toLowerCase(), reply); if (it && connected && ownsSpare(it)) compareWithMine(it); return; }
  // (a shop's ware asked to be shown: lib/shop.c do_show appraises it, as appraise would: not his own)
  const sh = /^show\s+(.+)$/i.exec(c);
  if (sh && isStoreRoom(mapper.current?.id)) { equipment.appraised(sh[1], reply); return; }
  // (his own "list" in a shop, or "read menu": the Shop panel shows it too, with the room's other lists)
  { const r = mapper.current, k = tidyCmd(c);
    if (r && !REPLAY && /^(?:list|browse|read|exa|examine|look at) ?/.test(k) && isStoreRoom(r.id) && (/^list(?: herbs)?$/.test(k) || Object.values(sellsBy(r)).includes(k))) {
      const l = joinListings([{ cmd: k, text: reply }]);
      if (l.wares.length || l.empty) {
        const was = shopLists[r.id]?.lists ?? [], lists = was.some(x => x.cmd === k) ? was.map(x => (x.cmd === k ? { cmd: k, text: reply } : x)) : [...was, { cmd: k, text: reply }];
        if (l.wares.length) keepShopLists(r.id, lists);
        showWares(r.id, lists);
      }
      return;
    } }
  const ex = /^(?:exa|examine|x)\s+(.+)$/i.exec(c);
  if (ex && supplies && equipment) { const owned = (supplies.data.carried ?? []).find(x => x.name.endsWith(ex[1].toLowerCase().split(' ').pop()!)); if (owned) equipment.imbuedSeen(oneOfItem(owned.name), reply); }
  if (ex && supplies && equipment) { const w = ex[1].toLowerCase().split(' ').pop()!; const mine = [...(supplies.data.wielded ?? []), ...(supplies.data.worn ?? [])].find(n => oneOfItem(n).toLowerCase().endsWith(w)); if (mine) ownWear(oneOfItem(mine), reply); }
  if (ex && supplies) { const named = /\byou do not want to sell the ([\w' -]+?)\b[.,]|\bdecide to <keep ([\w' -]+?)>/i.exec(reply); const owned = (supplies.data.carried ?? []).find(x => x.name.endsWith(ex[1].toLowerCase().split(' ').pop()!)); if (named && owned) supplies.keepFromText(owned.name, reply); }
  if (/^compare\s+(?!stats\b)/i.test(c)) { const l = reply.split('\n').find(x => COMPARE_REPLY.test(x.trim()) || ARMOUR_COMPARE.test(x.trim())); if (l) equipment.compared(l); }
}

// ---- grind mode: the player fights, Claude watches
// After each kill ScottMud loots the corpse (into the backpack too, if it knows how), then looks at Scar's
// load: loaded, the Loot button turns into Sell; pressed, Claude does the shop run start to finish (sell all, then
// wait in the shop until the player presses Resume Grind, which walks him back to where it started). Worn out, it says to let him rest before the next fight.
const grind = { active: false, home: null as string | null, returnTo: null as string | null, awaitingReturn: false };
/**
 * Exploring while grinding: a fight pauses Claude's exploring; once nobody is fighting (and any shop run
 * is done), it carries on by itself. `explore` is on while that pairing lasts; `resume` when there's an
 * interrupted exploration to pick back up.
 */
const exploreGrind = { explore: false, resume: false, quietSince: 0 };
let grindTiredAt = 0, lootHeavy = false;
/**
 * Selling while grinding with Loot on, run from the Loot button, never a question. Loaded, the button turns into
 * "Sell" (due); pressed, it says "Waiting" until the fight (and anything Claude is doing) is over, then "Selling"
 * while Claude walks to the shop and sells; once the run is over it is "Resume Grind" (back), which walks him back
 * to the room he left from and turns it back into Loot.
 */
// While it stands for the sale (any stage), nothing is picked up off the ground or from corpses: no kill's loot, no
// ground loot, not even what's imbued. (Scar's own weapon from a draconian's stone, and the sale's own steps, still are.)
type SellStage = 'none' | 'due' | 'waiting' | 'selling' | 'back';
let sellStage: SellStage = 'none';
/** The time of day per region, from the game's descriptions: which shops are closed now (daytime.ts). */
const daytime = new Daytime();
/** Middle-earth's clock and calendar (metime.ts), kept right by every answer to `time`. */
const meClock = new MiddleEarthClock();
/** Kalad's (kaladtime.ts): set by the game's up time at each login, kept right by Kabal's bell; its watches learned from `time`. */
const kaladClock = new KaladClock();
/** A line that may tell the time. (Not the session shown again after a reload: that was said earlier.) */
function landTimeLine(line: string) {
  if (REPLAY || Date.now() < replayingUntil) return;
  if (meClock.line(line, Date.now())) { void mud.saveStore('metime', meClock.anchor); renderLandTime(); }
  if (/^\s*Up time\s*:/.test(line)) kaladStarted(line);
  else if (hereInKalad() && kaladClock.line(line, Date.now())) { void mud.saveStore('kaladtime', kaladClock.kept); renderLandTime(); }
}
/** The reply to `date`: how long the game has been up sets Kalad's clock. */
function kaladStarted(reply: string) { if (kaladClock.started(reply, Date.now())) { void mud.saveStore('kaladtime', kaladClock.kept); renderLandTime(); } }
let kaladAsked: { id: string; yes: boolean } | null = null;
/** Whether he is in Kalad: by its own name, or on the land it shares with Cirath, by what the rooms about him say. */
function hereInKalad(): boolean {
  const id = mapper?.current?.id, domain = id ? domainOfRoom(id) ?? '' : '';
  if (!id || !/^(?:kalad|cirath)$/i.test(domain)) return false;
  if (/^kalad$/i.test(domain)) return true;
  if (kaladAsked?.id !== id) {
    kaladAsked = { id, yes: inKalad(id, mapper.data.rooms) };
  }
  return kaladAsked.yes;
}
/** The time in the land he is in, at the right of the room's name: only where its clock is known (Middle-earth, Kalad). */
function renderLandTime() {
  const el = $('land-time'), here = mapper?.current, now = Date.now();
  const inMe = !REPLAY && !!here && /^middle[ -]?earth$/i.test(domainOfRoom(here.id) ?? '');
  const shown = inMe || (!REPLAY && hereInKalad());
  el.hidden = !shown;
  if (!shown) return;
  const t = meClock.at(now), k = kaladClock.at(now), text = inMe ? showTime(t) : showKalad(k);
  if (el.textContent === text) return;
  el.textContent = text;
  const inMin = (at: number) => { const n = Math.max(1, Math.round((at - now) / 60_000)); return `in about ${n} minute${n === 1 ? '' : 's'} of our time`; };
  const night = t.word === 'night';
  el.title = inMe ? `Middle-earth: ${t.word}. ${night ? 'Dawn' : 'Nightfall'} ${inMin(meClock.next(night ? 6 : 20, now))}.`
    : `Kalad: ${k.offHours ? 'off-hours' : 'the city is awake'}. ${k.offHours ? 'It wakes' : 'Off-hours begin'} ${inMin(kaladClock.nextChange(now))}.`;
}
let sellStoppedExplore = false;
function setSellStage(s: SellStage) { sellStage = s; if (s !== 'waiting') sellStoppedExplore = false; renderClaudeControl(); renderGrindChoice(); }
/**
 * Grinding, once a sale is over (the shop run's, /sell's or the Sell button's: the stage is "back"): two buttons in the
 * room panel's row, Continue grind (back to the room he left from, as Resume Grind on the Loot button) and End grind.
 */
function renderGrindChoice() {
  const go = document.getElementById('room-grind-continue') as HTMLButtonElement | null, end = document.getElementById('room-grind-end') as HTMLButtonElement | null;
  if (!go || !end) return;
  go.hidden = end.hidden = !(grind.active && sellStage === 'back');
  if (go.hidden) return;
  const room = grind.returnTo ? mapper.data.rooms[grind.returnTo] : grind.home ? mapper.data.rooms[grind.home] : undefined;
  go.title = room ? `Walk back to ${roomTitle(room)} and grind on` : 'Grind on from here';
  go.disabled = !connected;
  go.onclick = () => sellButton();
  end.title = 'Turn grind mode off here';
  end.onclick = () => { setSellStage('none'); grindStop(); };
}
/** The Loot button pressed while it stands for the sale. */
function sellButton() {
  if (sellStage === 'due') { setSellStage('waiting'); sellTick(); return; }
  if (sellStage === 'waiting') { setSellStage('due'); tell('Sale called off: press Sell when you want it.'); return; }
  if (sellStage === 'selling') { tell('Claude is on the shop run: Stop ends it.'); return; }
  if (sellStage === 'back') {
    const room = grind.returnTo ? mapper.data.rooms[grind.returnTo] : grind.home ? mapper.data.rooms[grind.home] : undefined;
    setSellStage('none');
    if (!room) { tell('No room to go back to: grind on from here.'); return; }
    if (mapper.current?.id === room.id) { tell(`Back at ${roomTitle(room)}: grinding on.`); return; }
    travelTo(room);
  }
}
/** Waiting to sell: once nobody is fighting and Claude is free (an exploration paired with grinding is stopped; it carries on afterwards), the shop run starts. */
function sellTick() {
  if (sellStage === 'none') return;
  if (!grind.active || !lootMode) { setSellStage('none'); return; }
  if (sellStage !== 'waiting' || !connected || encounter.active || stone.recovery) return;
  if (claudeBusy()) {
    if (claudePanel.job === 'explore' && !sellStoppedExplore) { sellStoppedExplore = true; if (exploreGrind.explore) exploreGrind.resume = true; claudePanel.stop(); }
    return;
  }
  setSellStage('selling');
  if (!shopRun(true)) { setSellStage('due'); tell('The shop run couldn\'t start: press Sell to try again.'); }
}
window.setInterval(sellTick, 1000);
/** Loot (the mode button beside Grind, independent of it): on, every kill's corpse is emptied ("get all from corpse") and packed; off, corpses are left alone. Remembered. */
let lootMode = localStorage.getItem('lootMode') !== 'off';
function setLootMode(on: boolean) {
  lootMode = on; localStorage.setItem('lootMode', on ? 'on' : 'off');
  tell(on ? 'Loot on: every kill\'s corpse is looted and packed.' : 'Loot off: corpses are left alone.');
}
const LOAD_LADDER = ['unencumbered', 'lightly burdened', 'burdened', 'encumbered', 'loaded', 'heavily loaded', 'over taxed', 'collapsing under your load'];
const LOADED_AT = LOAD_LADDER.indexOf('over taxed'); // farm on until "over taxed", then it's time to sell
/** Verbs a shop run sends without asking; the second list even though they're on the refused list. */
const SHOPRUN_VERBS = ['sell', 'deposit', 'drop', 'get', 'take', 'put', 'wear', 'remove', 'fillpack', 'emptypack', 'i', 'inventory', 'list', 'value', 'keep', 'appraise', 'compare', 'exa', 'examine', 'look', 'l'];
const SHOPRUN_OVERRIDE = ['sell', 'drop', 'put', 'get', 'take', 'wear', 'remove', 'value', 'deposit'];

function grindStart(roomId: string) {
  grind.active = true; grind.home = roomId; grind.returnTo = null;
  if (claudePanel?.running && claudePanel.job === 'explore') exploreGrind.explore = true; // turned on mid-exploration: pair them
  tell(`Grind mode on at ${roomTitle(mapper.data.rooms[roomId])}: you fight, Claude attacks the next mob after each kill${lootMode ? ' and, when he\'s loaded, turns the Loot button into Sell (Loot is on: each kill is looted)' : ' (Loot is off: corpses are left, but for anything imbued, and no shop runs are offered)'}. The banner above the map (or /grind) ends it.`);
  renderGrindBanner();
  mapView?.draw();
  if (focus !== 'on') window.setTimeout(() => refocus(), 500);
  renderSpellBar();
}
/** Grind mode's button in the command bar, while it's on: clicking it ends grind mode. */
function renderGrindBanner() {
  const b = document.getElementById('grind-banner');
  if (!b) return;
  b.hidden = !grind.active;
  const home = grind.home ? mapper.data.rooms[grind.home] : undefined;
  b.replaceChildren(Object.assign(document.createElement('span'), { textContent: '⚔ Grinding' }));
  const sub = [home ? roomTitle(home) : '', grind.awaitingReturn ? 'waiting in the shop' : ''].filter(Boolean).join(' · ');
  if (sub) b.append(Object.assign(document.createElement('span'), { className: 'gb-sub', textContent: sub }));
  b.title = `Grind mode is on${home ? ` (home: ${roomTitle(home)})` : ''}${grind.awaitingReturn ? ', waiting in the shop' : ''}. Click to end it (Clear only stops what Claude is doing).`;
}
function grindStop() {
  if (!grind.active) return;
  grind.active = false;
  grind.awaitingReturn = false;
  sellStage = 'none';
  exploreGrind.explore = false; exploreGrind.resume = false;
  renderGrindBanner();
  renderGrindChoice();
  tell('Grind mode off.');
  mapView?.draw();
}

/**
 * Draconians that die to stone (the narrowfaced ones, Krynn's baaz): "The draconian turns into stone!", then "You stop
 * wielding the X." / "Oh no! The weapon is stuck in the stone!", and when "The stone statue crumbles to dust." the
 * weapon and everything it carried drop to the floor ("A black steel longsword drops to the ground."): there is no
 * corpse. Always (whatever the modes): the weapon is picked up and wielded again at once. Loot on: what else
 * dropped is judged like a corpse's loot (lootKill takes stone.drops instead of the corpse).
 */
const stone = { at: 0, diedAt: 0, weapons: [] as string[], drops: [] as string[], recovery: null as Promise<void> | null, crumbled: null as (() => void) | null, crumbleAt: 0 };
function stoneLine(line: string) {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  if (/^The [\w -]*draconian turns into stone!$/i.test(t)) { stone.at = stone.diedAt = Date.now(); stone.weapons = []; stone.drops = []; return; }
  if (Date.now() - stone.at > 8000 && !stone.recovery) return;
  let m: RegExpExecArray | null;
  if ((m = /^You (?:stop wielding|let go of) (?:the |your )(.+?)\.$/i.exec(t))) { const w = m[1].toLowerCase(); if (!stone.weapons.includes(w)) stone.weapons.push(w); return; }
  // stuck: everything waits (the next attack, the loot) until the statue crumbles (at once, or a while later) and the weapon is back in hand
  if (/^Oh no! The weapon is stuck in the stone!$/i.test(t) && !stone.recovery) {
    const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
    stone.recovery = (async () => {
      const crumbled = await new Promise<boolean>(res => { const timer = window.setTimeout(() => { stone.crumbled = null; res(false); }, 90_000); stone.crumbled = () => { window.clearTimeout(timer); stone.crumbled = null; res(true); }; });
      const weapons = [...stone.weapons];
      if (!crumbled) { tell(`The ${weapons.join(' and ') || 'weapon'} is still stuck in the draconian's stone statue: it gives it up when the statue crumbles.`); return; }
      const back: string[] = [];
      for (const w of weapons) {
        const g = await itemCmd(step, n_ => `get ${n_}`, w, { ground: true });
        if (!/You (?:get|take|pick up)\b/i.test(g)) { tell(`The ${w} fell out of the crumbled statue, but couldn't be picked up: ${g.split('\n').find(l => l.trim()) ?? ''}`); continue; }
        const r = await itemCmd(step, n_ => `wield ${n_}`, w);
        if (/You (?:wield|are already wielding)\b/i.test(r)) back.push(w); else tell(`Picked up the ${w}, but couldn't wield it again: ${r.split('\n').find(l => l.trim()) ?? ''}`);
      }
      if (back.length) tell(`The draconian turned to stone around the ${back.join(' and ')}: picked up and wielded again.`);
    })().finally(() => { stone.recovery = null; });
    return;
  }
  if ((m = /^(.+?) drops? to the ground\.$/.exec(t)) && Date.now() - stone.crumbleAt < 5000) { stone.drops.push(m[1]); return; }
  if (/^The stone statue crumbles to dust\.$/i.test(t)) {
    const late = Date.now() - stone.diedAt > 3000;
    stone.crumbleAt = stone.diedAt = Date.now(); stone.drops = [];
    if (stone.crumbled) stone.crumbled();
    // (crumbled a while after the kill, the kill's looting long done: what it dropped is looted now)
    else if (late) window.setTimeout(() => { if (!encounter.active && stone.drops.length) { if (lootMode) void lootKill(); } }, 800);
  }
}

/** A line of game text while grinding: a kill (loot it), or loot too heavy to carry. */
function grindLine(line: string) {
  if (!connected) return;
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  if (/^You killed\b/.test(t)) {
    lootHeavy = false;
    // Loot (its own toggle, grinding or not): the corpse emptied and packed;
    // then Grind (its own toggle): the next mob, and a shop run offered when he's loaded
    const next = () => { if (grind.active) { window.setTimeout(attackNext, 300); window.setTimeout(grindAssess, 1200); } };
    // (a draconian gone to stone: the weapon back in hand before anything else: stoneLine)
    const after = (f: () => void) => window.setTimeout(() => { if (stone.recovery) void stone.recovery.finally(f); else f(); }, 600);
    // (the looting and the packing after, folded in the Claude window under "Autolooting corpse of a grim male orc")
    const who = /^You killed (?:the |an? )?(.+?)\.?$/.exec(t)?.[1]?.toLowerCase();
    const fold = () => (lootFold = gagFold(`Autolooting corpse of ${who ? `${/^[aeiou]/.test(who) ? 'an' : 'a'} ${who}` : 'the kill'}`));
    const done = () => { lootFold = null; next(); };
    if (lootMode) after(() => { fold(); void lootKill().finally(done); });
    else after(done); // (Loot off: nothing taken, the corpse not looked in: the player's wish, 2026-12-27)
    return;
  }
  if (/\b(?:too heavy|can(?:no|')t carry|carrying too much|you are (?:too )?(?:heavily )?(?:loaded|encumbered)|is too much for you to carry)\b/i.test(t)) lootHeavy = true;
}

// ------------------------------------------------------------------ looting
// Loot is taken whole: no rule of worth by weight (what it sells for a kilogram against his load) leaves anything
// behind any more; the player asked for that rule to go (2026-12-23). The pack and the shop run handle the weight.
/** Things on the ground here that wouldn't come up ("can not be taken", too heavy…): not tried again. */
const groundRefused = new Set<string>();
/** Names the game answered "The X cannot be taken." (part of a room's scenery, or a creature by that name): never tried again, anywhere. */
const cantTake = new Set<string>((() => { try { return JSON.parse(localStorage.getItem('cantTake') ?? '[]') as string[]; } catch { return []; } })());
let groundAt = '';
/**
 * Loot on, Scar comes into a room with things lying about and no other player there: he picks it all up, coins too,
 * never the room's fixed things or litter; then packs it. Not in a fight, and not while
 * travel is walking him somewhere (it'd get in the walk's way).
 */
const maybePlayer = (d: string) => playerDesc(d) || (/^[A-Z][a-z'-]+$/.test(d.trim()) && !npcs?.find(d));
async function groundLoot(roomId: string, parts: string[], living: string[]) {
  if (looting) return; // (a loot run picks up for itself)
  if (!lootMode || !connected || encounter.active || walk.active || voyage || agent?.walkingTo || claudePanel?.running || sellingNow) return;
  if (sellStage !== 'none') return; // (the Loot button stands for the sale: nothing more is picked up)
  if (mapper.current?.id !== roomId) return;
  // (someone's there who may be a player, or anyone with a name: their things may be theirs)
  if (living.some(maybePlayer)) return;
  const key = `${roomId}|${parts.join(',')}`;
  if (key === groundAt) return; // (the same room as just looked at: once)
  groundAt = key;
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  const took: string[] = [];
  for (const shown of parts) {
    const part = shown.replace(/^\[(.*)\]\.?$/, '$1'); // ("[a shortsword]": the brackets aren't part of its name)
    const c = counted(part);
    // (never a ship at a pier: "get large merchant ship" was "You have got to be kidding!", and ships move on, so no
    // one room's refusal kept it from being tried at the next)
    if (living.includes(c.desc) || livingGuess(part, roomId) || /\bcorpses?\b/i.test(part) || isFixed(roomId, part) || VEHICLE.test(c.desc) || (isLeftover(part) && !questWants(c.desc) && !gear(oneOfItem(c.desc)))) continue;
    if (isCoins(c.desc)) { const r = await step('get coins'); if (/^You (?:get|take|pick up)\b/im.test(r)) took.push(part); continue; }
    const name = oneOfItem(c.desc);
    if (junk(part) || groundRefused.has(`${roomId}|${name}`) || cantTake.has(name)) continue;
    for (let i = 0; i < Math.min(c.n, 5); i++) {
      const r = await itemCmd(step, n_ => `get ${n_}`, name, { ground: true });
      if (!/^You (?:get|take|pick up)\b/im.test(r)) { groundRefused.add(`${roomId}|${name}`); if (/\bcannot be taken\b/i.test(r)) { cantTake.add(name); localStorage.setItem('cantTake', JSON.stringify([...cantTake])); } break; }
      if (i === 0) took.push(c.n > 1 ? `${c.n} × ${name}` : name);
    }
  }
  if (took.length) await packAway(step);
  // (said only when something came up: what he left lying, the room shows anyway)
  if (took.length) tell(`Loot here: picked up ${took.join(', ')}.`);
}
/** A kill looted: everything off the corpse, packed. */
/** The fold a kill's looting goes under while it's under way (grindLine), else none. */
let lootFold: ReturnType<Output['fold']> | null = null;
/** Whether a "get all" brought body parts up with the rest. */
const tookLeftovers = (reply: string) => /\bYou (?:get|take)\s+([^.]+?)(?:\s+from\b[^.]*)?\./i.exec(reply.replace(/\s*\n\s*/g, ' '))?.[1].split(/,\s*|\s+and\s+/).some(isLeftover) ?? false;
async function lootKill() {
  if (!connected || sellStage !== 'none') return; // (time to sell, or selling: corpses are left alone)
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res, false, lootFold ?? undefined));
  const full = (n: string) => n.replace(/^(?:an?|the)\s+/i, '').toLowerCase();
  if (stone.drops.length && Date.now() - stone.diedAt < 15000) {
    // (turned to stone: no corpse; what it had lies on the floor, all of it taken; the weapon stuck in it is back in hand already)
    const drops = stone.drops.splice(0);
    const mine = new Set((supplies?.data.wielded ?? []).map(w => w.toLowerCase()));
    for (const d of drops) {
      if (isCoins(d)) { await step('get coins'); continue; }
      const name = oneOfItem(counted(d).desc);
      if (mine.has(full(name))) continue;
      await itemCmd(step, n_ => `get ${n_}`, name, { ground: true });
    }
  } else {
    // (body parts come with it, and are left behind: the player's wish, 2026-12-31)
    const r = await step('get all from corpse');
    if (tookLeftovers(r)) await step(DROP_LEFTOVERS);
  }
  await packAway(step);
}
/** A steed's saddlebag refusing (no steed here, he isn't with it): words of the game's parser and of not finding it. */
const STEED_REFUSED = /^\s*(?:>\s*)*(?:What\s?\?|Fill what|Empty what|You find no|There is no|You (?:do not|don't) (?:have|see)|You can(?:'|no)t\b|\w[\w ]* (?:is|isn't) not here)/im;
/**
 * What he picked up, put away: in his steed's saddlebag when he has one ("fill saddlebag on horse"), which holds more than
 * his pack; in his pack when he has no steed, or it isn't with him.
 */
async function packAway(step: (cmd: string) => Promise<string>): Promise<boolean> {
  const sc = supplies?.steedCommands();
  if (sc) { const r = await step(sc.fill); if (!STEED_REFUSED.test(r)) return true; }
  const pc = supplies?.packCommands();
  if (pc) { await step(pc.fill); return true; }
  return false;
}

/**
 * Grinding, a kill looted and nobody else fighting him: a quiet look at the room, and if mobs are still
 * there, attack the next one (the player clears a room of them). Only kinds of mob he has killed before
 * (by the Codex: never a shopkeeper or quest giver), listed as "a/an/two …" (never a player, who shows by
 * name), not corpses, nothing he sized up as stronger than him; not when he can't carry more or a shop run or question is under way.
 */
function attackNext() {
  if (!grind.active || !connected || encounter.active || lootHeavy || claudeBusy() || claudePanel?.picking || askResolve) return;
  if (sellStage === 'waiting' || sellStage === 'selling' || sellStage === 'back') return; // (on the way to sell: no new fight)
  // (no fight started unfocused when a spell needs focus: focusing first; the next attack comes when it takes)
  if (needsFocus() && focus === 'off') { refocus(); return; }
  const here = mapper.current?.id;
  quietly('look', reply => {
    if (!grind.active || encounter.active || mapper.current?.id !== here) return;
    const lines = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean);
    const exitsAt = lines.findIndex(l => settings.mapper.exitsRegex.some(s => { try { return new RegExp(s).test(l); } catch { return false; } }));
    if (exitsAt < 0) return;
    const NUM = /^(?:an?|one|two|three|four|five|six|seven|eight|nine|ten)\s/i;
    const mobs: { desc: string; k: number }[] = [];
    const counts = new Map<string, number>(); // (for each one's ordinal among those of its description)
    for (const l of lines.slice(exitsAt + 1)) for (const part of splitContents(l)) {
      const p = part.trim();
      if (!NUM.test(p) || /\bcorpse\b|\bremains\b/i.test(p)) continue;
      const { desc } = counted(p);
      if (isSteed(desc)) continue; // (his own horse)
      // only a kind of mob Scar has killed before (the Codex has a won fight with it): never a shopkeeper or quest giver
      const n = npcs ? npcs.find(desc) ?? npcHere(desc, here) : undefined; // (a new adjective on a known kind counts: "sickly male kobold")
      if (!n || !n.fights.some(f => f.outcome === 'won') || players.find(desc)?.status === 'player') continue;
      if (npcs!.classify(n).cls === 'npc') continue; // (a shopkeeper, a guard, anyone with a part to play: never)
      // never one that's hard for him (his call, not ScottMud's): that very one, as it sized up here (sizeUpRoom); one
      // not sized up yet, by its kind: passed over when most of its kind's copies were hard, or, with no fights sized
      // up, when the last one of it sized up anywhere was stronger
      const { n: of } = counted(p), before = counts.get(desc) ?? 0;
      counts.set(desc, before + of);
      const s = npcs!.spread(n);
      const kindHard = s ? (s.count[3] + s.count[4]) * 2 > s.fights : (npcs!.difficulty(n)?.level ?? 0) >= 3;
      for (let k = before + 1; k <= before + of; k++) {
        const r = here ? copyRank(here, desc, k) : undefined;
        if (r !== undefined ? rankLevel(r) >= 3 : kindHard) continue;
        mobs.push({ desc, k });
        break;
      }
    }
    const next = mobs[0];
    if (!next) return;
    void attackMob(next.desc, next.k, w => claudeSend(`kill ${w}`));
  }, false, postBattleFold() ?? gagFold('Looking for the next foe')); // (in the post-battle assessment's fold: the player's wish, 2026-12-27)
}

/** Exploring while grinding: once nobody's fighting, no shop run or question is under way, for a few seconds, Claude carries on exploring. */
function exploreGrindTick() {
  if (!exploreGrind.explore || !exploreGrind.resume || !grind.active || !connected) { exploreGrind.quietSince = 0; return; }
  const busy = encounter.active || claudeBusy() || !!claudePanel?.picking || !!askResolve || walk.active || !!voyage;
  if (busy) { exploreGrind.quietSince = 0; return; }
  if (!exploreGrind.quietSince) { exploreGrind.quietSince = Date.now(); return; }
  if (Date.now() - exploreGrind.quietSince < 4000) return;
  exploreGrind.resume = false; exploreGrind.quietSince = 0;
  tell('Nobody\'s fighting: Claude carries on exploring.');
  claudePanel.ask('The fight (or shop run) that interrupted you is over and nobody is fighting Scar. Carry on exploring this zone exactly where you left off: don\'t redo what\'s already done. If something attacks again, stop as before.', 'explore', { focus: false });
}
window.setInterval(exploreGrindTick, 1000);
// back at the grind spot after a shop run (the player sent him): exploring, if paired, carries on
window.setInterval(() => {
  if (!grind.awaitingReturn || !grind.active) { grind.awaitingReturn = false; return; }
  if (mapper.current?.id && mapper.current.id === grind.returnTo) { grind.awaitingReturn = false; renderGrindBanner(); if (exploreGrind.explore) exploreGrind.resume = true; }
}, 1000);
// a shop run that came due mid-fight: asked once the fight is over
window.setInterval(() => { if (assessAfterFight && !encounter.active) { assessAfterFight = false; window.setTimeout(grindAssess, 1500); } }, 1000);

/** After a kill and its loot: loaded, the Loot button turns into Sell (only with Loot on: with it off he isn't collecting to sell); worn out, say to rest. */
let assessAfterFight = false;
function grindAssess() {
  if (!grind.active) return;
  if (encounter.active) { assessAfterFight = true; return; } // still fighting: ask once it's over
  const load = vitalWord('encumbrance') ?? '';
  const loaded = LOAD_LADDER.indexOf(load) >= LOADED_AT || lootHeavy;
  if (lootMode && loaded && sellStage === 'none') {
    setSellStage('due');
    tell(`Scar is ${lootHeavy ? 'carrying all he can' : load}: time to sell. The Loot button is now Sell.`);
    return;
  }
  if (tooTired() && Date.now() - grindTiredAt > 5 * 60_000) { grindTiredAt = Date.now(); tell(`Scar is ${vitalWord('fatigue')}: let him rest before the next fight.`); }
}

/** The shop run: Claude's from start to finish. */
function shopRun(grinding = grind.active): boolean {
  let back: Room | undefined;
  if (grinding) {
    if (sellStage !== 'selling') setSellStage('selling'); // (however it was started, /sell included: Resume Grind follows it)
    grind.returnTo = mapper.current?.id ?? grind.home;
    // the run ends in the shop (he may want to look around or spend); the player says when to go back, and
    // exploring (if it was paired with grinding) picks up again once he's back there
    grind.awaitingReturn = true;
    exploreGrind.resume = false;
    renderGrindBanner();
    back = grind.returnTo ? mapper.data.rooms[grind.returnTo] : undefined;
  }
  selling = true; // (what comes out of the pack is appraised and compared, grind mode or not)
  const head = grinding ? 'Shop run (grind mode; I\'ve approved it, it\'s all yours).' : 'Sell run (I\'ve approved it, it\'s all yours; not grind mode).';
  const end = grinding
    ? `Then stay in the shop you finished at: don't go to a bank, and don't walk back. End with one line saying what the run made, that Scar is in that shop, and that you'll take him back to ${back ? roomTitle(back) : 'the farming spot'} when I say.`
    : 'Then stay in the shop and end with one line saying what the sale made.';
  const ok = claudePanel.ask(`${head} ${SELL_TO_SHOP} ${end}`, 'shoprun');
  if (!ok && grinding) { grind.awaitingReturn = false; renderGrindBanner(); }
  return ok;
}

/** What Claude is told to do for a sale away from a shop: get him there, then the routine does the rest. */
const SELL_TO_SHOP = 'Selling: grind_status lists the shops to sell at, best first: open now, then those that take weapons and armour (what mobs mostly carry), then those that have bought from Scar, then nearest (each says what it buys, and its hours if it keeps any). If Scar isn\'t in one, walk_to the first on the list; never one marked closed_now. If a shop\'s door turns him away (closed for the night), go to the next on the list. In the shop, call sell_here: it does the whole sale itself (the pack on the floor, what the Codex lacks taken out and sold one at a time, then the rest, until the pack and his horse\'s saddlebag are empty, walking to a bank and back by itself if his coins get too heavy) and reports the total. If it says still_selling, call it again to wait for it. Don\'t sell, drop or get anything by hand. If it says some things were left (a shop that only buys one kind), and another shop nearby buys them, walk_to it and sell_here again.';

/** /sell: the sale, the same whoever starts it. In a shop, it starts at once; elsewhere Claude takes Scar to one first. */
async function sellRun() {
  if (grind.active) { shopRun(true); return; }
  if (!connected) { claudePanel.note('Connect to the game first.', 'error'); return; }
  if (sellingNow) { claudePanel.note('A sale is already under way.'); return; }
  if (isShop(mapper.current?.id)) { const r = await sellHere(); if (r.note && !r.ok) claudePanel.note(r.note, 'error'); return; }
  if (claudeBusy()) { claudePanel.note('Claude is busy with something else. Click Stop first, then /sell.', 'error'); return; }
  selling = true;
  shopRun(false);
}

// ---- the sale itself: one routine, whoever starts it (/sell in a shop, Claude's sell_here, grind mode's shop run)
let sellingNow = false;
/** A step of the sale: sent, seen as Claude's, its reply awaited. */
const act = (cmd: string, fold?: ReturnType<Output['fold']>) => new Promise<string>(res => quietly(cmd, res, true, fold));

// ------------------------------------------------------------------ searching: done when the game says what it found
// "You start to search hay." … "Searching through the hay, you find an open hatch" / "Your search reveals nothing special."
const SEARCH_DONE = /^(?:Your search\b|Searching\b|You (?:find|found|don't find|did not find|stop searching)\b|You search\b(?! for)(?!.*\bstart))/i;
let searchDoneAt = 0;
const searchWaiters: (() => void)[] = [];
function searchLine(t: string) { if (/^You start to search\b/i.test(t)) return; if (SEARCH_DONE.test(t)) { searchDoneAt = Date.now(); for (const f of searchWaiters.splice(0)) f(); } }
/** Resolves when a search sent at `since` is done (at once if it already is; after 15 seconds at most). */
function afterSearch(since: number): Promise<void> {
  if (searchDoneAt >= since) return Promise.resolve();
  return new Promise(res => { let t = 0; const f = () => { window.clearTimeout(t); res(); }; t = window.setTimeout(() => { const i = searchWaiters.indexOf(f); if (i >= 0) searchWaiters.splice(i, 1); res(); }, 15_000); searchWaiters.push(f); });
}

// ------------------------------------------------------------------ the bottle: staying drunk
// Scar carries a bottle he refills at a tavern ("a big bottle": "Right now it is completely filled with Gontish grog.").
// He sobers one point every 20 seconds (std/living/savevars.c: F_INTERVAL_BETWEEN_INTOX_HEALING, F_SOBER_RATE); GMCP
// says so a word at a time (Char.Vitals intoxication), each word a tick. The level his own drinking last took him to is
// kept: when he's sobered below it, he drinks from the bottle (its own rises don't raise the level, so it never climbs).
// No bottle, an empty one, or the game refusing: the player is told, with a tone.
let bottleOn = localStorage.getItem('bottleKeep') !== 'off';
let bottleState: { says: string; empty: boolean; at: number } | null = (() => { try { return JSON.parse(localStorage.getItem('bottleState') ?? 'null'); } catch { return null; } })();
// (the level to keep is saved: a reload or a new login no longer forgets it, so he goes on drinking from the bottle)
let intoxLast: { i: number; at: number } | null = null, intoxTarget: number | null = (() => { const v = Number(localStorage.getItem('intoxTarget') ?? 'NaN'); return Number.isInteger(v) && v > 0 ? v : null; })(), bottleDrankAt = 0, bottleBusy = false, bottleAlertAt = 0;
function setIntoxTarget(i: number | null) { intoxTarget = i; if (i === null) localStorage.removeItem('intoxTarget'); else localStorage.setItem('intoxTarget', String(i)); }
/** How drunk he is now, on the intox ladder (null: not heard). */
const intoxNow = () => { const w = vitals.words().intoxication; const i = w ? INTOX_LADDER.indexOf(w.trim().toLowerCase()) : -1; return i < 0 ? null : i; };
const intoxTicks: number[] = (() => { try { return JSON.parse(localStorage.getItem('intoxTicks') ?? '[]'); } catch { return []; } })();
/** How long one intoxication word takes to go (the median of the last ones seen), in seconds. */
const intoxTick = () => { if (!intoxTicks.length) return null; const s = [...intoxTicks].sort((a, b) => a - b); return Math.round(s[Math.floor(s.length / 2)]); };
/** His bottle (carried, not a drink in the Drinks line): its name as the inventory has it. */
const bottleName = () => (supplies?.data.carried ?? []).find(c => /\bbottle\b/i.test(c.name) && !/^drinks?$/i.test(c.category))?.name;
function bottleAlert(msg: string) {
  // (in the Claude window, not the game's output: the player's wish, 2026-12-25)
  if (claudePanel) claudePanel.note(`Bottle: ${msg}`); else tell(`Bottle: ${msg}`);
  if (Date.now() - bottleAlertAt > 120_000) { bottleAlertAt = Date.now(); askTone(); }
}
function intoxChanged(word: string) {
  const i = INTOX_LADDER.indexOf(word.trim().toLowerCase());
  if (i < 0) return;
  const now = Date.now(), prev = intoxLast;
  intoxLast = { i, at: now };
  renderSlots(); // (the bottle's mark: below the level kept or not)
  // the first word heard (a login, a reload): already below the level kept, he drinks
  if (!prev) { if (bottleOn && intoxTarget !== null && i < intoxTarget) void drinkFromBottle(word); return; }
  if (i === prev.i) return;
  if (i < prev.i) {
    // a tick: one word gone, with no drink in between
    if (i === prev.i - 1 && prev.at > bottleDrankAt + 3000) { intoxTicks.push((now - prev.at) / 1000); if (intoxTicks.length > 30) intoxTicks.shift(); localStorage.setItem('intoxTicks', JSON.stringify(intoxTicks)); }
    if (bottleOn && intoxTarget !== null && i < intoxTarget) void drinkFromBottle(word);
    if (i === 0) setIntoxTarget(null); // (sober: nothing to keep up until he drinks again)
    return;
  }
  // higher: his own drinking sets the level to keep (the bottle's own swigs don't)
  if (now - bottleDrankAt > 5000) { setIntoxTarget(i); renderSlots(); }
}
async function drinkFromBottle(word: string) {
  if (bottleBusy || !connected) return;
  if (Date.now() - bottleDrankAt < 8000) return;
  const name = bottleName();
  if (!name) { bottleAlert(`Scar has sobered to "${word}" and has no bottle to drink from.`); return; }
  if (bottleState?.empty) { bottleAlert(`Scar has sobered to "${word}", and his ${name} is empty: refill it at a tavern.`); return; }
  bottleBusy = true;
  const fold = gagFold('Drank from bottle'); // (the drink and its look at the bottle, folded in the Claude window)
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res, false, fold));
  try {
    bottleDrankAt = Date.now();
    const r = await step('drink from bottle');
    const first = r.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean)[0] ?? '';
    if (!r.trim() || NOT_UNDERSTOOD.test(r) || /\b(?:empty|nothing (?:in|left)|You can(?:no|')t|You don't have|too much|can't drink|unable)\b/i.test(r)) {
      if (/\b(?:empty|nothing (?:in|left))\b/i.test(r)) setBottle(bottleState?.says ?? 'empty', true);
      bottleAlert(`couldn't drink from it (intox "${word}"): ${first || 'no reply'}`);
      return;
    }
    fold.add([{ text: `[ScottMud] sobered to "${word}"; keeping "${INTOX_LADDER[intoxTarget ?? 0]}"`, style: {} }], null, 'echo'); // (why, inside: the caption is just "Drank from bottle")
    // (how full it is: looked at every fourth swig; an empty one says so when he next drinks)
    swigsSinceLook++;
    if (swigsSinceLook >= 4) { swigsSinceLook = 0; await step('exa bottle'); }
    if (bottleState?.empty) bottleAlert(`that was the last of it: the ${name} is empty. Refill it at a tavern.`);
  } finally { bottleBusy = false; }
}
let swigsSinceLook = 0;
function setBottle(says: string, empty: boolean) {
  swigsSinceLook = 0;
  const was = bottleState?.empty;
  bottleState = { says, empty, at: Date.now() };
  localStorage.setItem('bottleState', JSON.stringify(bottleState));
  if (was && !empty) { if (claudePanel) claudePanel.note(`Bottle: ${says} again.`); else tell(`Bottle: ${says} again.`); }
  renderSlots();
}
/** What the game says of the bottle: "Right now it is completely filled with Gontish grog." / "… it is empty." */
function bottleLine(t: string) {
  const m = /\bbottle\b.*\bRight now it (?:is|contains) (.+?)\.?$/i.exec(t);
  if (m) { setBottle(m[1], /\bempty\b/i.test(m[1]) && !/\bfilled\b/i.test(m[1])); return; }
  if (/^Your? .*\bbottle\b.*\b(?:is (?:now )?empty|emptied)\b/i.test(t) || /^The bottle is empty\b/i.test(t)) setBottle('empty', true);
  // refilled (or bought another): read it again
  // ("You fill the big glass bottle with many mugs of black meade.")
  if (/\b(?:fill|refill)s? (?:your |the )?(?:[\w-]+ ){0,4}bottle\b(?! with what)|\bbottle\b.* (?:is )?(?:re)?filled\b/i.test(t) && !/Right now|^Fill what\b/i.test(t)) {
    if (bottleState?.empty) setBottle('refilled', false); // (full enough to drink again, at once; the look says how full)
    window.setTimeout(() => quietly('exa bottle', () => {}), 1200);
  }
}
/** Auto-drink, on or off: its skill, or a right-click on the Intox bar or the bottle. */
document.getElementById('scar-vitals')?.addEventListener('contextmenu', ev => {
  const bar = (ev.target as HTMLElement).closest<HTMLElement>('.vital');
  if (!bar || !/^Intox/i.test(bar.title)) return;
  ev.preventDefault();
  toggleBottle();
});
function toggleBottle() {
  bottleOn = !bottleOn; localStorage.setItem('bottleKeep', bottleOn ? 'on' : 'off');
  renderSlots();
  const tk = intoxTick();
  tell(bottleOn
    ? `Auto-drink is on: when Scar sobers below the level his own drinking last took him to${intoxTarget !== null ? ` ("${INTOX_LADDER[intoxTarget]}")` : ''}, he drinks from his bottle.${tk ? ` A tick (one intox word) takes about ${tk} seconds.` : ''}${bottleState ? ` The bottle: ${bottleState.says}.` : ''}`
    : 'Auto-drink is off: Scar leaves his bottle alone until you turn it on again.');
  // (turned on when he's already below the level kept: he drinks now, not at the next word)
  const i = intoxNow();
  if (bottleOn && i !== null && intoxTarget !== null && i < intoxTarget) void drinkFromBottle(INTOX_LADDER[i]);
}

// ------------------------------------------------------------------ herbs: the qarraba
// Herbs live in Scar's qarraba (supplies.ts HERB_BOX): loose ones are put in when the inventory shows any, what's in it
// is read from "qlist" (it lists even closed), and Claude takes one out when it's wanted. It's kept closed between uses.
let herbStashAt = 0, qlistTimer: number | undefined;
/** What's in the qarraba, read again (quietly) shortly: after something went in or came out. */
/**
 * The herb jar trued up: it's kept in step with each herb in or out (supplies.ts onItemEvent), and examined only when
 * something moved and its last listing is four minutes old, when he's free (no fight, no herb, sale or search under
 * way): not after every put and take (the player's wish, 2026-12-27). A qarraba's qlist is cheap and stays as it was.
 */
const JAR_TRUE_UP_MS = 4 * 60_000;
window.setInterval(() => {
  const sp = supplies;
  if (!sp || !connected || sp.herbBoxKind() !== 'jar' || !sp.jarMoved) return;
  if (Date.now() - Date.parse(sp.data.containers?.[HERB_KEY]?.at ?? '0') < JAR_TRUE_UP_MS) return;
  if (herbBusy || encounter.active || sellingNow || walk.active || Date.now() < searchingUntil || claudePanel?.running) return;
  quietly(hbList(), () => { renderHerbs(); renderHere(); });
}, 30_000);
/** After herbs went in or out: a qarraba listed again (qlist, cheap); the jar left to its periodic true-up (above). */
const relist = (step: (cmd: string) => Promise<string>) => supplies?.herbBoxKind() === 'jar' ? Promise.resolve('') : step(hbList());
function qlistSoon() { if (supplies?.herbBoxKind() === 'jar') { renderHerbs(); return; } window.clearTimeout(qlistTimer); qlistTimer = window.setTimeout(() => { if (connected && supplies?.herbBox()) quietly(hbList(), () => { renderHere(); }); }, 5000); } // (one for a run of herbs in or out)
/** A game line about herbs: the inventory showing loose ones (put them away), or something going in or out of the qarraba. */
function herbLine(line: string) {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  bottleLine(t);
  searchLine(t);
  herbCooldownLine(t);
  if (/^Herbs\s*:/.test(t) && supplies?.herbBox() && !inHerbShop()) window.setTimeout(() => void stashHerbs(), 1500);
  else if (/\b(?:into|from) (?:your |the )?(?:open |closed )?(?:[\w-]+ )*(?:qarraba|herb jar)\b/i.test(t)) qlistSoon();
}
/** Standing in a herbalist's shop (the room's herbShop, learnt from its herbalist's listing or a sale): herbs are left
 *  loose there, out of the qarraba, for sorting through. Asked for (Claude, a sale) they still go in. */
function inHerbShop(): boolean { return yes(mapper.current, 'herbs'); }
/** Loose herbs into the qarraba (open, put, close, list). True when there was anything to put in. */
async function stashHerbs(force = false): Promise<{ stashed: string[]; reply?: string } | null> {
  const sp = supplies;
  if (!sp || !connected || !sp.herbBox()) return null;
  const loose = sp.looseHerbs();
  if (!loose.length) return { stashed: [] };
  if (!force && (encounter.active || inHerbShop() || Date.now() - herbStashAt < 20_000)) return null;
  // (a spell being cast holds the component taken out for it: put back before it's done, the cast fails, "You need
  // both an onyx shard and a chicory herb to utilize the power of lithodermu.", 2026-12-21. Later, then)
  if (castBusy || castingNow()) { window.setTimeout(() => void stashHerbs(force), 4000); return null; }
  herbStashAt = Date.now();
  await act(`open ${hbw()}`);
  const reply = await act(`put herbs in ${hbw()}`);
  // (loose spell components too, in the same opening: not a second round for them)
  if (supplies?.herbBoxKind() !== 'jar') for (const c of looseComponents()) { componentStashTried.add(c.name); await itemCmdAll(act, w => `put ${w} in ${hbw()}`, oneOfItem(c.name), c.count); } // (the jar: herbs only, all in already)
  await act(`close ${hbw()}`);
  await relist(act);
  await act('i');
  renderHere();
  // (they didn't go in: not again for a while, and say so once)
  if (sp.looseHerbs().length) { herbStashAt = Date.now() + 10 * 60_000; tell(`Herbs: some wouldn't go into the ${hbw()} (${sp.looseHerbs().map(h => h.name).join(', ')}): "${reply.split('\n')[0]}"`); }
  return { stashed: loose.map(h => (h.count > 1 ? `${h.count} × ${h.name}` : h.name)), reply };
}
/** One herb (or a few) out of the qarraba, into his hands, to eat or apply (open, get, close, list). */
async function takeHerb(name: string, count = 1): Promise<{ ok: boolean; reply: string }> {
  if (!supplies?.herbBox()) return { ok: false, reply: 'Scar has no herb container (qarraba or herb jar).' };
  const n = Math.max(1, Math.min(10, Math.round(count)));
  const want = name.trim().toLowerCase();
  const fits = herbStock().filter(h => bracketName(h.name)?.toLowerCase() === want || sameThing(herbKey(h.name), want));
  const near = fits.length ? fits : herbStock().filter(h => mayAnswer(h.name, want.split(' ').pop()!) && want.split(' ').every(w => h.name.toLowerCase().includes(singular(w))));
  if (near.length !== 1) return { ok: false, reply: near.length ? `More than one herb in there fits "${name}": ${near.map(h => h.name).join(', ')}. Use the name as listed.` : `No herb in there is called "${name}": use the name as herb_status lists it.` };
  await act(`open ${hbw()}`);
  const got = await takeHerbs(act, near[0].name, Math.min(n, near[0].count));
  await act(`close ${hbw()}`);
  await relist(act);
  renderHere();
  return { ok: got.ok, reply: got.reply };
}
/** His herbs: loose, in the qarraba (read fresh), and what Lore says of each. */
async function herbStatus() {
  if (connected && supplies?.herbBox() && (supplies.herbBoxKind() !== 'jar' || supplies.jarMoved)) await act(hbList()); // (the jar: kept in step, examined only when something moved since)
  const inBox = supplies?.data.containers?.[HERB_KEY];
  const names = [...new Set([...(supplies?.looseHerbs() ?? []).map(h => h.name), ...(inBox?.contents ?? []).map(c => c.name)])];
  const said = (n: string) => (lore?.search(n.replace(/^(?:bits?|pinch(?:es)?|handfuls?|sprigs?|bunch(?:es)?) of /, '').split(' ').slice(-1)[0] ?? n) ?? []).slice(-3).map(x => ({ topic: x.topic, text: x.text, said_by: x.saidBy }));
  return {
    herb_container: supplies?.herbBox() ?? null,
    in_container: inBox ? inBox.contents.map(c => { const je = c.jar && jarEffect(c.jar); return { herb: c.name, count: c.count, ...(je ? { jar_says: je.text } : {}), ...(herbForQuest(c.name) ? { for_quest: true } : {}) }; }) : null,
    loose: (supplies?.looseHerbs() ?? []).map(h => herbForQuest(h.name) ? { ...h, for_quest: true } : h),
    ...(names.some(herbForQuest) ? { note: 'Herbs marked for_quest are kept for a quest: never eat, use or sell them.' } : {}),
    lore: Object.fromEntries(names.map(n => [n, said(n)]).filter(([, l]) => (l as unknown[]).length)),
  };
}
/** Everything queued so far (appraisals, compares) has had its reply. */
const settled = async () => { for (let i = 0; i < 4; i++) { await new Promise<void>(res => quietly('', () => res())); if (!quietQueue.some(q => q.cmd)) return; } }; // (a reply can queue more: an appraisal of his own, then the compare)
/** The money for a sale (genesis-mudlib lib/shop.c: "You got <coins>.", or a shopkeeper's own "gives you <coins>"). */
const SALE_MONEY = /\b(?:You got|gives you) ((?:[\w-]+ (?:platinum|gold|silver|copper)(?:,| and)? ?)+coins?)/i;
/** What it bought: "You sold <list>." (lib/shop.c wraps it at 75 columns), or a shopkeeper's own words, "The
 *  beak-nosed pale male human puts a wooden quarterstaff into the storeroom." (Scar's log of 2026-12-20: that shop
 *  never says "You sold"). The list is the first group that matched: soldList(). */
const SALE_WHAT = /\bYou sold (.+?)\.(?:\s|$)|\bputs (.+?) (?:into|in) (?:the|its|his|her) (?:storeroom|store|stock)\b/i;
const soldList = (flat: string): string | undefined => { const m = SALE_WHAT.exec(flat); return m ? m[1] ?? m[2] : undefined; };
const SALE_ONLY = /only interested in (weapons|armou?rs)\b/i;
/** What every room is (places.ts): the player's word, what the game showed, then what its name and text say. */
const places = new Places({
  rooms: () => mapper.data.rooms,
  replies: id => transcriber?.roomEntries(id) as TranscriptEntry[] ?? [],
  sells: () => new Map((supplies?.data.suppliers ?? []).map(s => [s.roomId, s.sells])),
  books: () => { const n = new Map<string, number>(); for (const b of library?.all ?? []) if (b.roomId) n.set(b.roomId, (n.get(b.roomId) ?? 0) + 1); return n; },
  portals: portalRooms,
});
/** Rooms at either end of a portal: a way out that isn't a walk (no direction, no ship, not a door into or out of a
 *  building) to another zone, one the game calls a portal, or one the map knows as such ("move me" to Cadu's castle). */
function portalRooms(): Map<string, string> {
  const out = new Map<string, string>(), rooms = mapper.data.rooms;
  for (const r of Object.values(rooms)) for (const [e, to] of Object.entries(r.exits)) {
    if (r.portals?.includes(e)) { out.set(r.id, `"${e}" is a portal`); if (to) out.set(to, `"${e}" from ${roomTitle(r)} comes out here`); continue; }
    if (out.has(r.id) || r.transit?.[e] || dirVector(normalizeDir(e)) || /^(?:in|out|enter|exit|leave|back|inside|outside)$/i.test(e.trim())) continue;
    const t = to ? rooms[to] : undefined, a = mapper.zone(r.zone), b = mapper.zone(t?.zone);
    if (/\b(?:portal|teleport|vortex|rift|pentagram|magic circle|shimmering|gateway)\b/i.test(e)
      || (t && t.zone !== r.zone && !(b?.kind === 'interior' && b.parent === r.zone) && !(a?.kind === 'interior' && a.parent === t.zone) && a?.kind !== 'ship' && b?.kind !== 'ship')) out.set(r.id, `"${e}" leads somewhere you don't walk to`);
  }
  return out;
}
/** Look over the places again, and draw the map if any changed. */
function refreshPlaces() { if (!REPLAY && places.refresh()) mapView?.draw(); }
function undoMap(): string { const did = mapper.undo(); if (did) refreshPlaces(); return did ? 'Undid the last map change.' : 'Nothing to undo.'; }
/** A room known to buy things: a shop by its name, or anywhere Scar has sold before (or the player says so). */
function isShop(id?: string): boolean {
  return !!id && places.is(mapper.data.rooms[id], 'shop');
}
/** A room he has sold something in (its sale in the transcripts): a shop for certain, not by its name. */
function soldHere(id?: string): boolean {
  if (!id) return false;
  return (transcriber?.roomEntries(id) ?? []).some(e => /^(?:\[claude\]\s*)?sell\b/i.test(e.cmd.trim()) && /\bYou (?:sold|got) /.test(e.reply));
}

// ---- the Shop panel (shopview.ts): walking into a shop lists it, quietly, and opens the panel; leaving closes it
/** A room that sells things: a shop by its name or one Scar has sold in (isShop), one with a selling flag, or one whose
 *  list is saved. */
function isStoreRoom(id?: string): boolean {
  const r = id ? mapper.data.rooms[id] : undefined;
  if (!id || !r) return false;
  if (places.is(r, 'food') || places.is(r, 'drink')) return true;
  if (said(r, 'shop') === false) return false; // (the player says it's no shop)
  return isShop(id) || !!savedShopList(id) || TRADES.some(k => places.is(r, k));
}
let shopView: ShopView | null = null;
let shopSeen: string | null = null;
let shopCardView: EquipmentView | null = null;
const shopCardBox = document.createElement('div');
function shopPanel(): ShopView | null {
  const card = document.getElementById('shop-card');
  if (!card) return null;
  return shopView ??= new ShopView(card, {
    equipment: () => equipment ?? undefined,
    picture: name => herePic(`obj:${name}`),
    detail: (box, w) => shopDetail(box, w),
    buy: (w, n) => shopBuy(w, n),
    bulk: () => { const r = mapper.current, limit = r ? shopLimitOf(r.id) : null; return { n: bulkOf(r?.bulkBuy, limit), set: !!r?.bulkBuy, limit }; },
    setBulk: n => { if (mapper.current) mapper.setBulkBuy(mapper.current.id, n); },
    relist: () => void shopList(true),
    buys: () => isShop(mapper.current?.id) || herbBuyerHere(),
    herbStacks: () => (herbBuyerHere() ? sellableStacks().length : null),
    sellAll: () => { if (herbBuyerHere()) { void sellHerbStacks(sellableStacks()); return; } const m = macros.find(x => x.id === 'macro:sell'); if (m) void runMacro(m); else void sellRun(); },
    canAct: () => connected && !encounter.active && !herbBusy,
  });
}
/** The last lists each shop gave (kept, so the panel has something to show offline): ScottMud's own quiet ones, and
 *  failing that the player's own, from the transcripts. */
interface SavedLists { at: string; lists: { cmd: string; text: string; /** The game start it was read in (discovery.ts): a menu is read again only after the next. */ boot?: string }[] }
const shopLists: Record<string, SavedLists> = (() => {
  try {
    const all = JSON.parse(localStorage.getItem('shopLists') ?? '{}') as Record<string, SavedLists & { text?: string; cmd?: string }>;
    for (const [id, l] of Object.entries(all)) if (!l.lists) all[id] = { at: l.at, lists: [{ cmd: l.cmd ?? 'list', text: l.text ?? '' }] }; // (saved when a shop had one list)
    return all;
  } catch { return {}; }
})();
function keepShopLists(id: string, lists: SavedLists['lists']) {
  shopLists[id] = { at: new Date().toISOString(), lists };
  const ids = Object.keys(shopLists).sort((x, y) => shopLists[y].at.localeCompare(shopLists[x].at));
  for (const old of ids.slice(200)) delete shopLists[old];
  localStorage.setItem('shopLists', JSON.stringify(shopLists));
}
const shopListScan = new Map<string, SavedLists | null>();
function savedShopList(id: string): SavedLists | null {
  if (shopLists[id]) return shopLists[id];
  if (!shopListScan.has(id)) {
    let best: SavedLists | null = null;
    for (const e of transcriber?.roomEntries(id) ?? []) if (/^list(?: herbs)?$/i.test(e.cmd.trim()) && (!best || e.at > best.at) && parseShopList(e.reply).wares.length) best = { at: e.at, lists: [{ cmd: tidyCmd(e.cmd), text: e.reply }] };
    shopListScan.set(id, best);
  }
  return shopListScan.get(id) ?? null;
}
/** The Shop panel with these lists as one. A list's heading, where there are several, is what the room's flags say it is. */
function showWares(id: string, lists: SavedLists['lists'], note?: string) {
  const v = shopPanel(), r = mapper.data.rooms[id];
  if (!v || !r) return;
  const served = new Map(askList(sellsBy(r)).map(x => [x.cmd, x.ids])), l = joinListings(lists);
  const isHerb = herbTest([...Object.values(supplies?.data.herbInfo ?? {}).map(h => h.trueName ?? ''), ...Object.keys(supplies?.data.herbJar ?? {}).map(h => bracketName(h) ?? ''), ...herbStock().map(h => bracketName(h.name) ?? '')].filter(Boolean));
  const kindsOf = () => wareKinds(l.wares, c => served.get(c ?? '') ?? [], n => equipment?.named(n)?.slot, isHerb);
  let kinds = kindsOf();
  // (a room for the night: rented by the command the inn goes by; and one offered only on a sign or by the keeper is
  // for sale too)
  const bed = places.is(r, 'lodging') ? lodging(r, transcriber?.roomEntries(id) ?? []) : undefined;
  if (bed?.cmd) {
    const listed = l.wares.filter(w => kinds.get(w.name) === 'lodging');
    for (const w of listed) w.rent = bed.cmd;
    if (!listed.length && l.wares.length) { l.wares.push({ name: 'room for the night', count: 1, cc: bed.cc ?? 0, maxCc: bed.cc ?? 0, menu: true, rent: bed.cmd, ...(bed.cc ? {} : { unpriced: true }) }); kinds = kindsOf(); }
  }
  v.show(roomTitle(r).replace(/\.$/, ''), l, note, kinds);
  gamePanels?.toggle('shop', true); // (open, and in front)
}
/** Whether the player took a listing command off the room. */
const listingOff = (r: Room, cmd: string | null | undefined) => !!cmd && !!r.commands?.some(k => k.off && k.cmd === cmd);
/** What a room sells, each with its listing command: null, not found yet; '', looked for in vain (listings.ts). */
function sellsBy(r: Room): Partial<Record<SaleId, string | null>> {
  const out: Partial<Record<SaleId, string | null>> = {}, es = transcriber?.roomEntries(r.id) ?? [];
  for (const id of SALES) if (places.is(r, id) || (id === 'herbs' && r.id === mapper.current?.id && herbBuyerHere())) out[id] = listingCommand(r, id, es);
  for (const id of SALES) if (listingOff(r, out[id])) out[id] = ''; // (taken off the room by the player: not asked)
  return out;
}
const agoText = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
let shopLive = false;
/** Walked into a room that sells things: everything it has is asked for (once he can: connected, not fighting, not
 *  selling, Claude not driving him), and the panel opens when it's all in. Not connected, it opens with what was last
 *  listed. Walked out: the panel shut. */
function shopWatch() {
  const id = mapper.current?.id ?? null;
  if (id !== shopSeen) {
    const same = id !== null && id === shopShown;
    shopSeen = id; shopLive = false;
    if (!same && gamePanels?.isOpen('shop')) gamePanels.toggle('shop', false);
    shopShown = null;
    if (!id || !isStoreRoom(id)) { if (same && gamePanels?.isOpen('shop')) gamePanels.toggle('shop', false); return; }
    shopShown = id;
    const saved = savedShopList(id);
    if (saved && !connected) showWares(id, saved.lists, `Last listed ${agoText(saved.at)}`);
  }
  if (!connected) { shopLive = false; return; } // (connecting in a shop lists it then)
  if (!id || shopLive || !isStoreRoom(id)) return;
  if (REPLAY || encounter.active || sellingNow || claudePanel?.running) return;
  shopLive = true;
  void shopList(false);
}
let shopShown: string | null = null;
// (and looked at every few seconds: a fight or a sale ending, or the connection coming up, doesn't redraw the room)
window.setInterval(() => { if (!REPLAY && mapper && transcriber) shopWatch(); }, 3000);
let listRun = 0;
/** When the game last started, from "date" at each login: null until read this session (what's kept stands meanwhile). */
let gameBoot: string | null = null;
/** The start as last read, in this session or one before. */
const bootKnown = () => gameBoot ?? localStorage.getItem('gameBoot');
/**
 * Everything the room he's in has for sale, asked for quietly and shown as one list: each listing command once, however
 * many of the room's flags it serves (listings.ts). A flag whose command isn't known has the usual ones tried, and what
 * lists it is kept. A flag the player ticked himself that none of them serves goes to Claude, then to the player.
 * force: List again was clicked, so a shop that says nothing is told of.
 */
async function shopList(force: boolean) {
  const r = mapper.current;
  if (!r || !connected) return;
  const run = ++listRun, id = r.id, here = () => run === listRun && connected && mapper.current?.id === id;
  const replies = new Map<string, string>(), fresh = new Set<string>();
  const ask = async (cmd: string) => {
    if (!replies.has(cmd)) { fresh.add(cmd); visit.take(cmd); }
    if (!replies.has(cmd)) replies.set(cmd, await Promise.race([quietStep(cmd), new Promise<string>(res => window.setTimeout(() => res(''), 20_000))]));
    return replies.get(cmd)!;
  };
  const by = sellsBy(r), lists: SavedLists['lists'] = [], stuck: SaleId[] = [];
  const have = (cmd: string) => lists.some(l => l.cmd === cmd);
  let first = '';
  // (a menu, pricelist or sign is the game's code: read once per start of the game and shown from what was kept until
  // then; a stock list changes by the minute: asked each visit. List again asks them all. discovery.ts)
  const keptOf = (cmd: string) => shopLists[id]?.lists.find(l => l.cmd === cmd);
  const kindOf = (cmd: string): Kind => { const k = keptOf(cmd), w = k ? joinListings([k]).wares : []; return w.length && w.every(x => x.menu) ? 'stable' : 'volatile'; };
  const plan = planVisit(askList(by).map(a => ({ cmd: a.cmd, kind: force ? 'volatile' as Kind : kindOf(a.cmd) })), cmd => { const k = keptOf(cmd); return k?.boot !== undefined ? { boot: k.boot } : undefined; }, gameBoot);
  for (const cmd of plan.fromKept) replies.set(cmd, keptOf(cmd)!.text);
  const take = async (cmd: string) => {
    const text = await ask(cmd);
    first ||= text.split('\n').find(l => l.trim())?.trim() ?? '';
    const l = joinListings([{ cmd, text }]);
    if (!have(cmd) && (l.wares.length || l.empty)) lists.push({ cmd, text, boot: fresh.has(cmd) ? gameBoot ?? '' : keptOf(cmd)?.boot });
  };
  for (const { cmd, ids } of askList(by)) {
    await take(cmd);
    if (!here()) return;
    mapper.setListing(id, ids.filter(k => !r.listings?.[k]?.cmd), cmd, 'seen'); // (it has worked here before: now on record)
  }
  for (const k of SALES) {
    if (by[k] !== null) continue;
    let found = '';
    for (const cmd of usualCommands(k)) {
      const text = await ask(cmd);
      if (!here()) return;
      if (listsKind(k, cmd, text)) { found = cmd; break; }
    }
    if (found) { await take(found); mapper.setListing(id, [k], found, 'seen'); }
    else if (r.facts?.[k]?.by === 'player') stuck.push(k);
    else mapper.setListing(id, [k], '', 'seen');
  }
  // (a shop whose flags don't say what it has, or only things listed apart: its plain "list" too)
  if (isShop(id) && !replies.has('list') && !(['weapons', 'armour', 'gems', 'magic'] as const).some(k => by[k])) { await take('list'); if (!here()) return; }
  if (joinListings(lists).wares.length) keepShopLists(id, lists);
  if (lists.length || herbBuyerHere()) showWares(id, lists);
  else if (force) tell(`Nothing was listed here${first ? `: "${first}"` : '.'}`);
  roomDetails?.refresh();
  if (stuck.length) findListing(r, stuck, [...replies.keys()]);
}
/** How many rooms each verb has worked in (roomcommands.ts): looked over again when more has been recorded, a minute apart at most. */
let spreadMemo: { n: number; at: number; spread: Map<string, number> } | null = null;
function commandSpread(): Map<string, number> {
  const n = transcriber?.entries.length ?? 0;
  if (!spreadMemo || (spreadMemo.n !== n && Date.now() - spreadMemo.at > 60_000)) spreadMemo = { n, at: Date.now(), spread: verbSpread(transcriber?.entries ?? []) };
  return spreadMemo.spread;
}
/** The commands that work in a room: its listing commands, what its exits need, what has worked there, and what's said of them. */
const roomHas = (r: Room): Has => id => (id === 'meditate' ? canMeditate(r) : places.is(r, id));
/** Who and what has been seen in a room, the ones here now first: its contents, who was there as he typed, the Codex, its ships' captains. */
function metIn(r: Room): string[] {
  const out = new Set<string>(), add = (d: string) => { const t = d.toLowerCase().replace(/^(?:the|an?) /, ''); if (t && t !== '(ship)' && !/[.!?:;]/.test(t) && !playerDesc(t) && !isSteed(t) && !/\bcorpses?\b/.test(t)) out.add(t); };
  for (const [d, n] of livingNow(r.id)) if (n > 0) add(d);
  for (const p of lastContents.get(r.id)?.parts ?? []) add(counted(p).desc);
  for (const e of transcriber?.roomEntries(r.id) ?? []) for (const d of e.here ?? []) add(d);
  for (const n of npcs?.all ?? []) if (n.places.some(p => p.roomId === r.id)) add(n.descs[0] ?? n.name ?? '');
  const c = captainOf(r); if (c) add(c);
  return [...out].slice(0, 60);
}
/** What Scar holds: carried, worn or wielded, not what's in his containers (the game looks no further for a key). Undefined: not read yet. */
const heldNames = (): string[] | undefined => supplies?.data.carried && [...supplies.data.carried.map(c => c.name), ...(supplies.data.worn ?? []), ...(supplies.data.wielded ?? [])].map(oneOfItem);
/** Whether he holds an object: by its Codex names, or the shorter or longer one the game lists it by. */
function holdsObject(what: string): boolean | undefined {
  const held = heldNames(), it = equipment?.named(what);
  if (!held || !connected) return undefined;
  const names = [what.toLowerCase(), ...(it ? [it.name, ...(it.variants ?? [])] : [])];
  return held.some(h => names.some(n => n === h || (h.includes(' ') && n.endsWith(` ${h}`)) || (n.includes(' ') && h.endsWith(` ${n}`))));
}
/** The Codex's objects by name, those he holds now first. */
function objectNames(): string[] {
  const all = (equipment?.all ?? []).map(i => i.name).sort(), mine = new Set((heldNames() ?? []).map(n => equipment?.named(n)?.name));
  return [...all.filter(n => mine.has(n)), ...all.filter(n => !mine.has(n))];
}
function commandsOf(r: Room): CommandInfo[] {
  return roomCommands(r, transcriber?.roomEntries(r.id) ?? [], { listings: askList(sellsBy(r)), lodging: places.is(r, 'lodging') ? lodging(r, transcriber?.roomEntries(r.id) ?? [])?.cmd : undefined, spread: commandSpread(), has: roomHas(r), object: n => equipment?.named(n)?.name, aliases: (settings.aliases ?? []).map(a => a.pattern), night: at => (meClock.anchor && Date.parse(at) ? meClock.at(Date.parse(at)).word === 'night' : undefined) });
}
/** A ship seen coming in or leaving, by room, since its contents were last read. */
const shipAt = new Map<string, boolean>();
const SHIP_WORD = /\b(?:ship|boat|sloop|vessel|ferry|galley|barge|cog|schooner|trawler|carrack|longship|raft|clipper|airship)\b/i;
function shipLine(line: string, roomId: string) {
  if (SHIP_IN.test(line) && !/leaves for/i.test(line)) shipAt.set(roomId, true);
  else if (SHIP_WORD.test(line) && /\b(?:starts moving away|sails away|casts off|departs|pulls away|leaves the (?:pier|dock|berth|harbou?r))\b/i.test(line)) shipAt.set(roomId, false);
}
/** Who is in a room: as it listed them, then whoever has come or gone since. */
function livingNow(roomId: string): Map<string, number> {
  const living = new Map(livingCounts(roomId));
  for (const [d, n] of livingCount.get(roomId) ?? []) living.set(d, n);
  return living;
}
/** How each door or gate of a room stood when it was last read, by the way it leads. */
const doorAt = new Map<string, Record<string, 'open' | 'closed'>>();
const DOOR_STATE = /^There (?:is|are) (?:an? |two |three )?(open|closed|locked) [\w' -]*?\b(?:doors?|gates?|hatch(?:es)?|trapdoors?|portcullis|portals?) leading (\w+)\.$/i;
function doorLine(t: string, roomId: string) {
  const m = DOOR_STATE.exec(t);
  if (m) doorAt.set(roomId, { ...doorAt.get(roomId), [m[2].toLowerCase()]: m[1].toLowerCase() === 'open' ? 'open' : 'closed' });
}
/** Who is with Scar now, for the record of a command he typed (and "(ship)" with a ship in): null where it isn't known. */
function hereNow(roomId: string): string[] | null {
  const r = mapper.data.rooms[roomId];
  if (!r || mapper.current?.id !== roomId || roomSeen.id !== roomId || !roomSeen.read) return null;
  const who = [...livingNow(roomId)].filter(([d, n]) => n > 0 && !playerDesc(d) && !isSteed(d)).map(([d]) => d).slice(0, 12);
  return roomState(r).shipIn() ? [...who, '(ship)'] : who;
}
/** How things stand in a room now, from what the game has said without being asked: who and what is here, a ship, the
 *  hour, an exit that refused. Nothing can be told of a room Scar isn't in, but the hour. */
function roomState(r: Room): RoomState {
  const here = connected && mapper.current?.id === r.id && roomSeen.id === r.id && roomSeen.read, seen = lastContents.get(r.id);
  const living = livingNow(r.id);
  const has = (re: (t: string) => boolean) => [...living].some(([d, n]) => n > 0 && re(d)) || (seen?.parts ?? []).some(p => !(seen?.living ?? []).includes(counted(p).desc) && re(counted(p).desc));
  return {
    present: what => (here ? has(t => t.toLowerCase().includes(what.toLowerCase())) : undefined),
    shipIn: () => (here ? shipAt.get(r.id) ?? has(t => SHIP_WORD.test(t)) : undefined),
    holding: holdsObject,
    night: () => (meClock.anchor ? meClock.at(Date.now()).word === 'night' : undefined),
    // (a door or gate says how it stands each time the room is read: "There is a closed great gate leading north.")
    refused: exit => (here ? (doorAt.get(r.id)?.[exit.toLowerCase()] !== undefined ? doorAt.get(r.id)![exit.toLowerCase()] !== 'open' : !!r.blocked?.[exit]) : undefined),
  };
}
/** What the flags are called in a sentence: "food and drink". */
const saleWords = (ids: SaleId[]) => ids.map(k => placeDef(k).label.replace(/^Sells /, '').toLowerCase()).join(' and ');
/** What Claude is finding the listing command for. */
let listingHunt: { roomId: string; ids: SaleId[] } | null = null;
/** The usual commands didn't list what the player says is sold here: Claude looks for one that does, and the player is asked if it can't. */
function findListing(r: Room, ids: SaleId[], tried: string[]) {
  const st = agent.status.state;
  const prompt = `I've marked the room I'm in (${roomTitle(r).replace(/\.$/, '')}) as selling ${saleWords(ids)}, and ScottMud needs the command that lists what's for sale. ${tried.length ? `It tried ${tried.map(t => `"${t}"`).join(', ')}: none of them listed ${saleWords(ids)}. ` : ''}Work out from the room, its signs and the things and people in it which command lists the wares with their prices, try it, and save it with set_listing_command (kinds: ${ids.join(', ')}). Only look: buy, sell and say nothing. If about ten tries don't find it, stop there and say in one line what you tried: ScottMud asks me then.`;
  // (Claude paused or off stays so)
  if (st === 'off' || st === 'paused' || claudeBusy() || REPLAY || !claudePanel.ask(prompt, 'listing', { focus: false })) { askListing(r.id, ids, tried.length ? `ScottMud tried ${tried.join(', ')}, and none of them worked.` : ''); return; }
  listingHunt = { roomId: r.id, ids };
  tell(`Claude is looking for the command that lists ${saleWords(ids)} here.`);
}
/** Claude is done looking: what it saved is asked for, and the player is asked about the rest. */
function listingHunted() {
  const h = listingHunt; listingHunt = null;
  const r = h && mapper.data.rooms[h.roomId];
  if (!h || !r) return;
  const left = h.ids.filter(k => !r.listings?.[k]?.cmd);
  if (left.length < h.ids.length) shopSeen = null;
  if (left.length) askListing(r.id, left, 'Claude couldn\'t find the command.');
}
/** The player's help with a listing command, one flag at a time: the overlay, once he's neither fighting nor typing. */
function askListing(roomId: string, ids: SaleId[], why: string) {
  mapper.setListing(roomId, ids, '', 'claude'); // (asked about once, not at every visit)
  const t = window.setInterval(() => {
    if (encounter.active || listingDlg.isOpen || document.querySelector('dialog[open]') || $<HTMLInputElement>('input').value) return;
    const id = ids.shift(), r = mapper.data.rooms[roomId];
    if (!id || !r) { window.clearInterval(t); return; }
    if (!r.listings?.[id]?.cmd) listingDlg.open(roomId, id, `${why} If you know what to type, put it here.`.trim());
  }, 700);
}
const listingDlg = new ListingDialog({
  room: id => mapper.data.rooms[id],
  command: (r, id) => { const c = listingCommand(r, id, transcriber?.roomEntries(r.id) ?? []); return listingOff(r, c) ? '' : c; },
  save: (r, id, cmd) => { if (listingOff(r, cmd)) mapper.setCommand(r.id, cmd, null); mapper.setListing(r.id, [id], cmd || null); roomChanged(); },
  why: r => mapper.current?.id !== r.id ? 'Scar isn\'t there now.' : !connected ? 'Not connected.' : encounter.active ? 'Scar is fighting.' : claudePanel?.running ? 'Claude is busy.' : '',
  ask: cmd => quietStep(cmd),
  find: (r, id) => { if (r.listings?.[id]?.by === 'player') mapper.setListing(r.id, [id], null); findListing(r, [id], []); }, // (his own given up for Claude's: one Undo brings it back)
});
/** A selling flag ticked by hand: its command is looked for now if Scar is there, else when he next comes in. */
function saleTicked(r: Room, id: SaleId) {
  if (listingCommand(r, id, transcriber?.roomEntries(r.id) ?? [])) return;
  if (r.listings?.[id]) mapper.setListing(r.id, [id], null, 'claude'); // (looked for before, in vain: ticked again, looked for again)
  if (mapper.current?.id !== r.id || !connected) tell(`ScottMud looks for the command that lists ${saleWords([id])} there when Scar is next in the room.`);
}
/** Something about a room was changed by hand: the map, and the Shop panel, go by it. */
function roomChanged() { places.refresh(); shopSeen = null; mapView.draw(); renderRoom(); }
/** The most this shop says it sells in one go. */
const shopLimitOf = (id: string) => shopLimit(transcriber?.roomEntries(id) ?? []);
/** Something bought as typed, so the shop's answer shows: its reply, or '' if none came (or he left). */
async function buyStep(cmd: string, id: string): Promise<string> {
  const t0 = new Date().toISOString();
  sendCommand(cmd);
  for (let i = 0; i < 40; i++) {
    await new Promise(r => window.setTimeout(r, 150));
    if (!connected || mapper.current?.id !== id) return '';
    const reply = transcriber.roomEntries(id).find(e => e.cmd === cmd && e.at >= t0)?.reply;
    if (reply) return reply;
  }
  return '';
}
/**
 * Buy one, or several, then the list again if it's a stock that goes down. A pub's menu and a herbalist take a number
 * ("buy 10 beer"); any other shop sells one a command (sys/formulas.h F_MAX_BUY_OBJECTS; its sign: "you will never buy more
 * than one item at a time"), so it's asked again and again, and stops at the first refusal. A shop that says how many it
 * sells at most is asked for that many instead.
 */
async function shopBuy(w: ShopWare, n = 1) {
  const id = mapper.current?.id;
  if (!connected || !id) return;
  if (w.rent) { await buyStep(w.rent, id); return; }
  const herbs = !w.menu && herbBuyerHere();
  if (!w.menu && !(herbs && n > 1)) {
    let got = 0;
    for (; got < n; got++) {
      if (encounter.active) break;
      // (which one it is, asked anew each time: with one gone from the shelf, the others have moved up)
      const word = herbs ? w.name : await wareWord(w.name); // (a herbalist goes by the herb's whole name: "buy grey willow")
      if (!word) { if (!got) tell(`Not bought: ScottMud couldn't tell which of the shop's things is the ${w.name}.`); break; }
      if (!connected || mapper.current?.id !== id) return;
      if (!/\bYou (?:pay|bought|get)\b/.test(await buyStep(`buy ${word}`, id))) break;
    }
    if (n > 1 && got < n) tell(`Bought ${got} of the ${n} (${w.name}).`);
    if (connected && mapper.current?.id === id) void shopList(true);
    return;
  }
  /** Asked for by a word: a number too many for the shop is asked again with the most it sells. */
  const ask = async (word: string) => {
    const reply = await buyStep(`buy ${n > 1 ? `${n} ` : ''}${word}`, id), most = n > 1 ? saidLimit(reply) : null;
    if (!most || most >= n) return reply;
    n = most;
    shopView?.render();
    return buyStep(`buy ${n > 1 ? `${n} ` : ''}${word}`, id);
  };
  if (herbs) { await ask(w.name); if (connected && mapper.current?.id === id) void shopList(true); return; }
  // (a menu's names aren't always what the keeper goes by: "buy beer" for a nice cold beer. A word he doesn't know costs nothing)
  const NOT_THAT = /\bin stock\b|\bon the menu\b|\bcheck the menu\b|\bisn't on it\b|\bI have no\b|\bwe don't have\b|\bdon't understand what you want\b|^\W*(?:Buy|Order) what\?|^\W*What\?/im;
  for (const word of menuWords(w.name, shopView?.wares().map(x => x.name) ?? [])) {
    const reply = await ask(word);
    if (!connected || mapper.current?.id !== id) return;
    if (!reply || !NOT_THAT.test(reply)) return;
  }
  tell(`The ${w.name} wasn't bought: the keeper goes by some other word for it.`);
}
/** A ware's card in the pane: the Codex's own when it has one; otherwise what the list says, and a way to see it. */
function shopDetail(box: HTMLElement, w: ShopWare) {
  const it = equipment?.find(w.name);
  if (it && itemCardDeps) {
    shopCardView ??= new EquipmentView(shopCardBox, { ...itemCardDeps, autoPaint: false });
    if (shopCardBox.parentElement !== box) box.replaceChildren(shopCardBox);
    shopCardView.reveal(it.id, true);
    return;
  }
  box.replaceChildren();
  const h = document.createElement('h3'); h.className = 'pl-title'; h.textContent = w.name.charAt(0).toUpperCase() + w.name.slice(1);
  const p = document.createElement('p'); p.className = 'muted'; p.textContent = `For sale at ${ccShort(w.cc)}${w.maxCc > w.cc ? ` to ${ccShort(w.maxCc)}` : ''}. Not in the Codex yet: have the shopkeeper show it, and Scar appraises it (it goes into the Codex · Objects).`;
  if (w.menu) { p.textContent = `${w.maxCc > w.cc ? `${ccShort(w.cc)} to ${ccShort(w.maxCc)}, by size` : ccShort(w.cc)} on the menu.`; box.append(h, p); return; } // (nothing to be shown)
  const b = document.createElement('button'); b.type = 'button'; b.textContent = '🔍 Show and appraise it';
  b.disabled = !connected;
  b.onclick = () => {
    b.disabled = true; b.textContent = 'Looking…';
    void wareWord(w.name).then(word => { if (word) quietly(`show ${word}`, reply => { equipment?.appraised(w.name, reply); shopView?.render(); }); else { tell(`ScottMud couldn't tell which of the shop's things is the ${w.name}.`); shopView?.render(); } });
  };
  box.append(h, p, b);
}

interface SellResult { ok: boolean; totalCc: number; sold: string[]; oneByOne: string[]; codexNew: string[]; painting: string[]; kept: string[]; left: string[]; only?: string; note?: string; /** The pack couldn't be picked back up: it's on the floor of the shop. */ packLeft?: boolean }

/**
 * Sell everything Scar carries and has in his pack, here, in a shop:
 *  - the pack comes off and goes on the floor (so "sell all" can't sell it, and nothing's too heavy to take out);
 *  - what the Codex hasn't got (an entry read at his appraise skill, a description, a price at his trading skill
 *    now) is taken out and sold one at a time first: appraised, examined, painted (Gemini: selling is allowed
 *    to), and the sale price is its price; a thing that looks better than his own is kept, not sold;
 *  - then the rest: everything out of the pack (or only the kind this shop buys), "sell all", again, until the
 *    pack is empty or nothing more sells;
 *  - the pack back on (and anything unsold back in it); a cha-ching, and the total.
 * No "value": the sale price is the price.
 */
/** The sale Claude asked for, while it goes. */
interface SaleRun { done: Promise<SellResult>; ended?: number }
let saleRun: SaleRun | null = null;
/** Walks him to a room on foot, as a double-click on the map does; false if he didn't get there (Esc, a typed command, a refusal). */
async function walkThere(id: string): Promise<boolean> {
  const room = mapper.data.rooms[id];
  if (!room || !mapper.pathTo(id, true)) return false; // (never by ship)
  if (mapper.current?.id === id) return true;
  travelTo(room, true);
  const t0 = Date.now();
  for (let still = 0; still < 5 && connected && Date.now() - t0 < 20 * 60_000;) { // (a refusal may turn out to have worked: a moment more)
    await new Promise(r => window.setTimeout(r, 300));
    still = walk.active ? 0 : mapper.current?.id === id ? 5 : still + 1;
  }
  return mapper.current?.id === id;
}
/** The nearest bank he can walk to and back from, where a deposit has worked (its main office may only change money). */
function nearestBank(from: string): { id: string; steps: number } | null {
  const R = mapper.data.rooms, avoid = (id: string) => yes(R[id], 'dangerous');
  let best: { id: string; steps: number } | null = null;
  for (const id of places.rooms('deposit')) {
    const worked = said(R[id], 'deposit') === true || (transcriber?.roomEntries(id) ?? []).some(e => /\bYou deposited\b/i.test(e.reply));
    if (!R[id] || avoid(id) || !worked) continue;
    const steps = stepsBetween(R, from, id, avoid);
    if (steps !== null && (!best || steps < best.steps) && stepsBetween(R, id, from, avoid) !== null) best = { id, steps };
  }
  return best;
}
const coinKg = () => Object.entries(finances?.data.held.coins ?? {}).reduce((g, [d, n]) => g + n * (COIN_GRAMS[d] ?? 0), 0) / 1000;

async function sellHere(): Promise<SellResult> {
  const res: SellResult = { ok: false, totalCc: 0, sold: [], oneByOne: [], codexNew: [], painting: [], kept: [], left: [] };
  if (!connected || !supplies) { res.note = 'Not connected.'; return res; }
  if (sellingNow) { res.note = 'A sale is already under way.'; return res; }
  sellingNow = true; selling = true;
  const sp = supplies, E = equipment;
  const roomId = mapper.current?.id;
  let coinsDown = false; // (coins of his on the shop's floor)
  // (loose herbs into the qarraba first: "sell all" would take them)
  if (sp.herbBox() && sp.looseHerbs().length) await stashHerbs(true);
  const sale = (reply: string): number => {
    const flat = reply.replace(/\s*\n\s*/g, ' ');
    if (/\bYou drop some of the change\b/i.test(flat)) coinsDown = true; // (paid more than he can carry: on the floor, lib/trade.c)
    const money = SALE_MONEY.exec(flat);
    const what = soldList(flat);
    const only = SALE_ONLY.exec(flat);
    if (only) res.only = /^weapon/i.test(only[1]) ? 'weapons' : 'armours';
    // (paid is sold, whatever the shop's words for what it took)
    if (!money) return 0;
    const cc = coinsToCc(money[1]) ?? coinWords(money[1]);
    res.totalCc += cc;
    if (what) res.sold.push(...what.split(/,\s*|\s+and\s+/).map(x => x.trim()).filter(Boolean));
    return cc;
  };
  try {
    // his steed's saddlebag emptied onto him first, so what was in it is his to sell (filled again with what's left)
    let steedEmptied = false;
    const sc = sp.steedCommands();
    if (sc) steedEmptied = !STEED_REFUSED.test(await act(sc.empty));
    if (sc && !steedEmptied && sp.data.steedBag?.contents.length) tell(`The saddlebag can't be reached from here (the ${sp.data.steed!.name} isn't with Scar), so what's in it isn't sold.`);
    tell('Selling: taking stock first…');
    await checkInventory();
    const pack = sp.data.pack?.name;
    const packNoun = pack ? pack.split(' ').pop()! : '';
    const baseName = (x: string) => oneOfItem(x.replace(/ \(in the .*\)$/, '').replace(/^\d+ × /, ''));
    const inPack = (x: string) => / \(in the .*\)$/.test(x);
    const list = sp.toSell().filter(x => !tradeHold.has(baseName(x)) && !isImbued(baseName(x))); // (imbued things are never sold)
    if (!list.length) { if (steedEmptied) await packAway(act); res.ok = true; res.note = 'Nothing to sell.'; tell('Selling: nothing to sell.'); return res; }

    // not a room he has sold in: ask about the first thing before anything comes off ("What?" anywhere but a shop).
    // A shop-like name isn't enough: "On Old Circle in the west of the merchant quarter" is a street, and the pack
    // went down on it (2026-12-22)
    if (!soldHere(roomId)) {
      const probe = await act(`value ${itemNoun(baseName(list[0]))}`); // (a question only: whichever answers)
      if (/^What\s?\?|no(?:body| one) (?:here )?to|There is no shopkeeper/im.test(probe.trim())) { if (steedEmptied) await packAway(act); res.note = 'Scar isn\'t in a shop.'; return res; }
    }

    // the pack off and on the floor
    let packOff = false, packWasWorn = false;
    if (pack) {
      const r = await act(`remove ${packNoun}`);
      packWasWorn = /^You (?:remove|take off)\b/im.test(r);
      const d = await act(`drop ${packNoun}`);
      packOff = /^You drop\b/im.test(d);
    }
    // (a pack that wouldn't go down, one he keeps: emptied where it is)
    const from = pack ? ` from ${packNoun}` : '';
    // (no one here buys: "sell x" is "What?". Everything stops, and what came out of the pack goes back in)
    let notShop = false;
    const takenOut: string[] = [];
    const refused = (r: string) => /^\s*(?:>\s*)*What\s?\?\s*$/m.test(r);
    // the pack back on, with whatever didn't sell back in it
    const packBack = async () => {
      if (!packOff) return;
      res.packLeft = undefined;
      const picked = (r: string) => /^You (?:get|take|pick up)\b/im.test(r);
      let got = await act(`get ${packNoun}`);
      if (!picked(got)) {
        // too heavy with what's in it: what's left comes out, the pack goes on, and it all goes back in
        await act(`get all${from}`);
        got = await act(`get ${packNoun}`);
        if (picked(got)) { const fill = sp.packCommands()?.fill; if (fill) await act(fill); }
      }
      let worn = false;
      if (!picked(got)) {
        // too heavy with the coins the sale paid (a shop pays in heaps of copper): the coins down a moment, the
        // pack up and on, then the coins back up (copper first down: the most weight for the least worth)
        const down: string[] = [];
        for (const kind of ['copper', 'silver', 'gold', 'platinum']) {
          const d = await act(`drop ${kind} coins`);
          if (!/^You drop\b/im.test(d)) continue;
          down.push(kind);
          got = await act(`get ${packNoun}`);
          if (picked(got)) break;
        }
        if (picked(got) && packWasWorn) { await act(`wear ${packNoun}`); worn = true; }
        const stayed: string[] = [];
        for (const kind of down.reverse()) {
          const g = await act(`get ${kind} coins`);
          const look = await act('look');
          if (!/^You (?:get|take|pick up)\b/im.test(g) || new RegExp(`\\b${kind} coins?\\b`, 'i').test(look.split('\n').slice(1).join(' '))) stayed.push(kind);
        }
        if (stayed.length) {
          coinsDown = true;
          res.note = `⚠ The ${packNoun} is back on Scar, but he's too heavy to carry all his coins: some ${stayed.join(' and ')} coins are on the floor here. Lighten his load (drop or sell something) and "get ${stayed[0]} coins".`;
          tell(res.note);
        }
      }
      if (!picked(got)) {
        // never walked away from: it stays here until he can carry it (and says so, loudly)
        const inside = (sp.data.containers?.[packNoun.replace(/^the /, '')]?.contents ?? []).map(c => c.name);
        const rare = inside.filter(n => isImbued(n));
        res.packLeft = true;
        res.note = `⚠ Scar couldn't pick his ${packNoun} back up ("${got.split('\n')[0]}"): it's on the floor here${rare.length ? `, with ${rare.join(', ')} in it` : ''}. Don't leave this room: lighten his load (drop or sell something) and "get ${packNoun}".`;
        tell(res.note);
        return;
      }
      packOff = false;
      if (packWasWorn && !worn) await act(`wear ${packNoun}`);
    };
    // his coins to the bank and back, when they're what keeps him from lifting more (the player's wish, 2026-12-29:
    // without asking)
    let trips = 0, soldAt = -1, bankWhy = '';
    const bankTrip = async (came: string): Promise<boolean> => {
      if (bankWhy || !roomId || !connected || encounter.active) return false;
      const stays = new Set([...(sp.data.kept ?? []), ...(sp.data.unsellable ?? [])]); // (what no shop takes is no reason to go)
      const bagged = (cs: { name: string; count: number }[] | undefined) => (cs ?? []).filter(c => !stays.has(c.name) && !isImbued(c.name)).reduce((n, c) => n + c.count, 0);
      const waiting = (steedEmptied ? bagged(sp.data.steedBag?.contents) : 0) + (pack ? bagged(sp.data.containers?.[pack]?.contents) : 0);
      const n = came ? (LOOT.exec(came.replace(/^(?:>\s*)+/, '').trim().split('\n')[0])?.[1] ?? '').split(/,\s*|\s+and\s+/).filter(Boolean).reduce((t, x) => t + counted(x).n, 0) : 0;
      if (!timeToBank({ coinKg: coinKg(), waiting, came: n })) return false;
      if (res.only && !n) return false; // (his hands full of what this shop won't buy)
      if (trips >= 5 || res.totalCc === soldAt) return false; // (nothing sold since the last trip: the coins aren't it)
      const bank = nearestBank(roomId);
      if (!bank) { bankWhy = 'Scar\'s coins weigh him down, and no bank he has used is within a walk from here. Deposit them, then sell again.'; return false; }
      await packBack();
      if (res.packLeft) { bankWhy = 'His coins weigh him down, and he couldn\'t pick up his pack to go to the bank.'; return false; }
      trips++; soldAt = res.totalCc;
      tell(`Selling: ${coinKg().toFixed(0)} kg of coins weigh Scar down, with ${waiting} thing${waiting === 1 ? '' : 's'} still to sell. To the bank (${bank.steps} step${bank.steps === 1 ? '' : 's'}) and back. Esc stops it.`);
      const stopped = (where: string) => { bankWhy = `The bank trip stopped ${where} (Scar is in ${mapper.current ? roomTitle(mapper.current) : 'a room not known'}). What's left is still in the saddlebag: sell again in a shop.`; return false; };
      if (!await walkThere(bank.id)) return stopped('on the way to the bank');
      // (deposited as they are: a deposit is free, while "minimize coins" costs the bank's fee, 9 to 33% of what's changed;
      // that's for the player to ask for: his word, 2026-12-31)
      const d = await act('deposit coins');
      if (!/\bYou deposited\b/i.test(d)) { bankWhy = `The bank didn't take Scar's coins ("${d.trim().split('\n')[0]}").`; if (!await walkThere(roomId)) return stopped('on the way back'); return false; }
      if (!await walkThere(roomId)) return stopped('on the way back to the shop');
      if (coinsDown) { for (const k of ['platinum', 'gold', 'silver', 'copper']) await act(`get ${k} coins`); coinsDown = false; }
      return true;
    };


    // what the Codex lacks, or hasn't a price for at his trading skill now: one at a time, first
    const seen = new Set<string>();
    const codexFirst = async (entries: string[]) => { for (const entry of entries) {
      const name = baseName(entry);
      if (seen.has(name)) continue;
      seen.add(name);
      if (!connected) break;
      const it = E?.find(name);
      const needCodex = !!E && (!it || !it.readings.length || !it.desc);
      const needPrice = !!E && !E.valuedNow(name);
      const hasPic = await mud.imageLoad(`obj:${it?.name ?? name}`).then(Boolean).catch(() => false);
      if (!needCodex && !needPrice && hasPic) continue;
      if (inPack(entry) && pack) {
        const got = await itemCmd(act, w => `get ${w}${from}`, name, { box: pack! });
        if (!gotten(got)) continue; // (too heavy, or not the word for it)
        takenOut.push(name);
      }
      if (needCodex && E) {
        const ap = await new Promise<string>(ok => appraiseObject(name, ok));
        const a = E.appraised(name, ap);
        if (!it) res.codexNew.push(name);
        if (a) { supplies?.keepFromText(a.name, ap); compareWithMine(a); }
        const look = await itemCmd(act, w => `exa ${w}`, name);
        if (a && !a.desc && look.trim() && !/^(?:Examine what|You find no)/i.test(look.trim())) { a.desc = look.trim(); E.looked(); }
      }
      const known = E?.find(name);
      if (known && !needCodex) compareWithMine(known); // (wearing or wielding one of its kind: compared first, for the Codex)
      if (known && !hasPic && (known.desc || known.readings.length)) { res.painting.push(known.name); void describeFollowPicture(known.name, known.desc ?? known.readings.at(-1)?.text ?? known.name); }
      await settled(); // (any compare it set off answered before deciding)
      if (tradeHold.has(name)) { await itemCmd(act, w => `keep ${w}`, name); tradeKept.add(name); res.kept.push(name); continue; }
      if (!needCodex && !needPrice) continue; // (only a picture was missing: it sells with the rest)
      const r = await itemCmd(act, w => `sell ${w}`, name);
      if (refused(r)) { notShop = true; break; }
      const cc = sale(r);
      if (cc && E) { const soldName = soldList(r.replace(/\s*\n\s*/g, ' ')); E.quoted(soldName ? oneOfItem(soldName) : name, cc, roomId); res.oneByOne.push(`${soldName ?? name} (${cc} cc)`); }
      else if (/not interesting|only interested/i.test(r) && E) E.quoted(name, 0, roomId);
    } };
    await codexFirst(list);

    // the rest: out of the pack (or just the kind this shop buys) and sold, until the pack is empty
    // what he carries loose that's of a kind he wears or wields: compared with his first, for the Codex
    // (what comes out of the pack is compared as it comes out)
    for (const entry of list) if (!inPack(entry)) { const k = E?.find(baseName(entry)); if (k) compareWithMine(k); }
    if (!notShop) notShop = !await sellLoads({
      act, pack: pack ? packNoun : null, steed: steedEmptied ? sc!.empty : null,
      connected: () => connected && mapper.current?.id === roomId, only: () => res.only, sale, refused, // (a bank trip cut short: nothing more is taken out or sold where he stands)
      steedRefused: r => STEED_REFUSED.test(r),
      // (one that "sell all" leaves alone, kept or worn: picked up while he can still lift it)
      packDone: async () => { if (packWasWorn || sp.isKept(pack!)) await packBack(); },
      bank: bankTrip,
      ready: async () => {
        await settled(); // (appraisals and compares of what came out, done before anything's sold)
        // (a later load brings things not in the first stock-taking: the same care as the first lot had)
        const carried = (sp.data.carried ?? []).filter(c => !/^(?:worn|wielded)$/.test(c.category)).map(c => c.name);
        for (const n of carried) if (isImbued(n) && !sp.isKept(n)) { await itemCmd(act, w => `keep ${w}`, oneOfItem(n)); sp.setKept([n], true); }
        await codexFirst(sp.toSell().filter(x => !inPack(x) && !tradeHold.has(baseName(x)) && !isImbued(baseName(x))));
        if (notShop) return false;
        for (const n of tradeHold) if (!res.kept.includes(n) && carried.some(c => oneOfItem(c) === n)) { await itemCmd(act, w => `keep ${w}`, n); tradeKept.add(n); res.kept.push(n); }
        return true;
      },
    });

    // not a shop after all: what came out goes back in first, so the pack is no heavier to lift than it was to wear
    if (notShop) {
      res.note = 'Nobody here buys ("sell" is "What?"): not a shop. Nothing was sold; the pack is going back on.';
      tell(`⚠ ${res.note}`);
      if (packOff) for (const n of takenOut.reverse()) await itemCmd(act, w => `put ${w} in ${packNoun}`, n);
      if (steedEmptied) await packAway(act);
    }
    await packBack();
    if (coinsDown && mapper.current?.id === roomId) for (const k of ['platinum', 'gold', 'silver', 'copper']) await act(`get ${k} coins`);
    await checkInventory();
    const left = sp.toSell().filter(x => !inPack(x) && !tradeHold.has(baseName(x)));
    res.left = left;
    if ((pack || steedEmptied) && left.length) await packAway(act);
    res.left.push(...sp.toSell().filter(inPack).filter(x => !left.some(y => baseName(y) === baseName(x)))); // (too heavy to come out of his pack)
    // (what the horse still has, listed: more than he could lift, or what this shop won't take)
    if (steedEmptied) {
      steedBagRead(await act('hpack'));
      const bag = (sp.data.steedBag?.contents ?? []).filter(c => !left.some(x => baseName(x) === c.name) && !sp.isKept(c.name));
      res.left.push(...bag.map(c => `${c.count > 1 ? `${c.count} × ` : ''}${c.name} (still in the saddlebag)`));
      if (bag.length && !res.only && !notShop) {
        const why = bankWhy || 'Scar couldn\'t lift the rest out of the saddlebag.';
        if (res.totalCc) tell(why); // (with nothing sold, the note itself is shown)
        res.note = [res.note, why].filter(Boolean).join(' ');
      }
    }
    res.ok = true;
    return res;
  } finally {
    sellingNow = false; selling = false;
    if (res.ok && res.totalCc > 0) {
      chaChing();
      const coins = ccToWords(res.totalCc);
      const lines = [`Sold for ${coins} in all.`];
      if (res.oneByOne.length) lines.push(`One at a time first (for the Codex and fresh prices): ${res.oneByOne.join(', ')}.`);
      if (res.codexNew.length) lines.push(`New in the Codex: ${res.codexNew.join(', ')}.`);
      if (res.painting.length) lines.push(`Painting: ${res.painting.join(', ')}.`);
      if (res.kept.length) lines.push(`Kept (they look better than his own): ${res.kept.join(', ')}.`);
      if (res.left.length) lines.push(`Not sold here${res.only ? ` (this shop only buys ${res.only})` : ''}: ${res.left.join(', ')}.`);
      tell(`💰 ${lines.join(' ')}`);
      claudePanel.note(`💰 ${lines[0]}`);
      if (res.packLeft && res.note) claudePanel.note(res.note, 'error');
    } else if (res.ok && res.note) claudePanel.note(res.note);
  }
}

/**
 * /catchup: the Codex brought up to Scar's skills now. Everything he carries, wields or wears that hasn't been
 * appraised at his appraise object now is appraised (sharper readings: its worth, its kind); then his weapons and
 * armour are compared with the others of their kind he has (each pair once at his skill now: a repeat tells nothing
 * new). Things inside his pack can't be appraised there: they're left (the next sale takes them out). Anywhere; a
 * couple of minutes; the commands show as Claude's.
 */
let catchingUp = false;
/** Pairs the game said can't be compared (a pin and a vest, though both are worn on the chest): not asked again. */
const notComparable = new Set<string>();
async function catchUp() {
  if (!connected || !supplies || !equipment) { claudePanel.note('Connect to the game first.', 'error'); return; }
  if (catchingUp || sellingNow) { claudePanel.note('Something like this is already under way.'); return; }
  if (claudeBusy()) { claudePanel.note('Claude is busy with something else. Click Stop first, then /catchup.', 'error'); return; }
  catchingUp = true;
  const E = equipment, sp = supplies;
  let appraised = 0, compared = 0;
  try {
    tell(`Catch-up: bringing the Codex up to Scar's skills (appraise object ${E.skill}, appraise value ${E.valueSkill}, trading ${E.trading})…`);
    await checkInventory();
    const names = [...new Set([...(sp.data.wielded ?? []), ...(sp.data.worn ?? []), ...(sp.data.carried ?? []).filter(c => !/^(?:food|herbs|torches)$/.test(c.category) && !isCoins(c.name)).map(c => c.name)].map(n => oneOfItem(n)))];
    for (const n of names) {
      if (!connected) break;
      const it = E.find(n);
      if (it?.readings.some(r => r.skill === E.skill && (r.valueSkill ?? r.skill) === E.valueSkill)) continue;
      const r = await new Promise<string>(ok => appraiseObject(n, ok));
      const a = E.appraised(n, r);
      if (a) { sp.keepFromText(a.name, r); appraised++; }
    }
    // weapons and armour: each compared with the others of its kind he has (the one in use first)
    const inUse = new Set([...(sp.data.wielded ?? []), ...(sp.data.worn ?? [])].map(oneOfItem));
    const gear = names.map(n => E.find(n)).filter((x): x is Item => !!x && (x.slot === 'weapon' || x.slot === 'armour') && !!x.kind);
    const kinds = new Map<string, Item[]>();
    for (const g of gear) { const k = `${g.slot}|${g.kind}`; kinds.set(k, [...(kinds.get(k) ?? []), g]); }
    for (const list of kinds.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => Number(inUse.has(b.name)) - Number(inUse.has(a.name)));
      for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
        if (!connected) break;
        const a = list[i], b = list[j];
        if (a.comparisons.some(c => c.other === b.id && c.skill === E.skill)) continue;
        if (notComparable.has(`${a.id}|${b.id}`)) continue; // (the game said they don't compare)
        const r = await compareHeld(act, a.name, b.name);
        if (!r) continue; // (which is which couldn't be told)
        if (/does not seem possible to compare|can only be compared/i.test(r)) { notComparable.add(`${a.id}|${b.id}`); continue; }
        if (E.compared(r.split('\n').find(l => COMPARE_REPLY.test(l) || ARMOUR_COMPARE.test(l)) ?? r)) compared++;
      }
    }
    const inPack = Object.values(sp.data.containers ?? {}).reduce((s, b) => s + b.contents.length, 0);
    const msg = `Catch-up done: ${appraised} thing${appraised === 1 ? '' : 's'} appraised at his skill now, ${compared} comparison${compared === 1 ? '' : 's'} made.${inPack ? ` ${inPack} kind${inPack === 1 ? '' : 's'} of thing in his pack weren't (they can't be appraised there: the next sale takes them out).` : ''}`;
    tell(msg);
  } finally { catchingUp = false; }
}

/** Copper as coins: 1234 -> "1 platinum, 0 gold…" trimmed ("12 silver and 34 copper"). */
function ccToWords(cc: number): string {
  const parts: string[] = [];
  let left = Math.round(cc);
  for (const [n, v] of [['platinum', 1728], ['gold', 144], ['silver', 12], ['copper', 1]] as const) { const k = Math.floor(left / v); left -= k * v; if (k) parts.push(`${k} ${n}`); }
  if (!parts.length) return 'nothing';
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)} coins` : `${parts[0]} coins`;
}

/** /grind: grind mode on, right where Scar is (you've brought him to the spot), or off if it's on. /grind <place>: Claude takes him there first. /grind stop ends it too. */
function grindAsk(rest = '') {
  const r = rest.trim();
  if (/^(?:stop|off|end)$/i.test(r)) { grindStop(); return; }
  // a toggle: /grind while grinding ends it
  if (!r && grind.active) { grindStop(); return; }
  if (!r) {
    if (!mapper.current) { tell('Where Scar is isn\'t known yet (type look), so grind mode can\'t start here.'); return; }
    grindStart(mapper.current.id);
    return;
  }
  if (!connected) { claudePanel.note('Connect to the game first.', 'error'); return; }
  claudePanel.ask(`Grind mode at ${r}: walk_to it, then grind_start there, and end your turn with one line: I take it from there.`, 'grind');
}

// ---- food and fatigue
/** Scar eats by himself from what he carries (off: food he carries for a quest is left alone). Kept across restarts. */
let autoEat = localStorage.getItem('autoEat') !== 'off';
let assessAsked = false;
let eatAt = 0;
const vitalWord = (k: string) => vitals.words()[k];
/** Tired enough to stop walking: exhausted, from "slightly exhausted" on (tired or weary, he walks on). */
function tooTired(): boolean { return /\bexhausted\b/.test(vitalWord('fatigue') ?? ''); }

/** Keep Scar fed: hungry enough, and carrying food that fits him, he eats. */
function eatIfHungry() {
  if (!autoEat || !supplies || !connected) return;
  const st = vitalWord('food');
  const i = st ? STOMACH.indexOf(st) : -1;
  if (i < 0 || i > HUNGRY_AT) return;
  if (Date.now() - eatAt < 3000) return;
  const meal = supplies.nextMeal();
  if (!meal) return; // nothing he can eat: the next supply check offers a run
  eatAt = Date.now();
  withHeld(oneOfItem(meal.name), w => claudeSend(`eat ${w}`));
}

/**
 * About to rest (too tired to go on): eat first if there's room in his stomach and food he can eat. Fatigue comes
 * back at 5 + 45 × how full he is a minute (sys/formulas.h F_FATIGUE_FORMULA): a full stomach rests up to ten
 * times as fast as an empty one. Once per rest.
 */
let restAteAt = 0;
function eatToRest() {
  if (!autoEat || !supplies || !connected || Date.now() - restAteAt < 60_000) return;
  const st = vitalWord('food');
  const i = st ? STOMACH.indexOf(st) : -1;
  if (i < 0 || i >= STOMACH.length - 1) return; // (full already, or not known)
  const meal = supplies.nextMeal();
  if (!meal) return;
  restAteAt = Date.now();
  tell('Scar eats before resting: a fuller stomach rests faster (5 + 45 × fullness fatigue a minute).');
  withHeld(oneOfItem(meal.name), w => claudeSend(`eat ${w}`));
}

/** The supply check, at login and by /assess_supplies: says what Scar is short of (lamp, oil, food), if anything. */
function assessSupplies(asked: boolean) {
  const need = supplies!.errands().filter(e => e.id !== 'empties');
  if (need.length) {
    const what = need.map(e => e.id === 'lamp' ? 'a lamp' : e.id === 'oil' ? 'lamp oil' : e.id === 'food' ? 'food' : e.id === 'pack' ? 'a backpack' : e.need);
    claudePanel.note(`Scar is short of ${what.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
  } else if (asked) claudePanel.note('Scar has what he needs.');
  eatIfHungry();
}

/** /assess_supplies: read the inventory, then the check (as at login). */
function startAssessment() {
  if (!connected) { claudePanel.note('Connect to the game first: the check reads Scar\'s inventory.', 'error'); return; }
  loginCheck = true; assessAsked = true; checkStartedAt = Date.now();
  lampLast = { cmd: '', at: 0 };
  quietly('i', () => {});
}

/**
 * Between steps of managed travel (each step goes once the last one's room has come back: no pause on top), and a
 * rest while Scar is too tired to go on.
 */
async function paceStep(): Promise<void> {
  let told = false;
  const t0 = Date.now();
  while (tooTired() && connected && Date.now() - t0 < 10 * 60_000) {
    if (!told) { told = true; eatToRest(); const tip = vitalTip('fatigue', vitalWord('fatigue') ?? ''); tell(`Scar is ${vitalWord('fatigue')}: resting until he has his breath back, then walking on.${tip && /about \d+ min/.test(tip) ? ` (${/about \d+ min/.exec(tip)![0]} on what's in his stomach.)` : ''}`); }
    await new Promise(r => setTimeout(r, 4000));
  }
}

// ------------------------------------------------------------------ ships: Board (next) ship, disembark on arrival
const shipWatch = new ShipWatch();
/** Waiting at a dock for the next ship, to board it the moment it's in. */
let boardWait = false;
let boardTries = 0;
/** When you got aboard the ship you're on (a port call straight after doesn't count). */
let boardedAt = 0;
let lastShipZone: string | null = null;
/** The land zone Scar was last in before boarding (a call at that same port isn't where he's going). */
let lastLandZone: string | null = null;
let boardedFromZone: string | null = null;
/** A port call heard aboard, waiting a moment for the crier to name the port ("The crew throws the anchor!" comes first). */
let dockCall: { timer: number; port?: string } | null = null;
let disembarkSentAt = 0;
/** Aboard: get off at the next port the ship calls at (on unless you turn it off). */
let autoDisembark = localStorage.getItem('autoDisembark') !== 'off';

const isAboard = () => mapper.zone(mapper.current?.zone)?.kind === 'ship';
/** The boarding command if you're on a dock (a known berth, or a Genesis ShipLines sign here), else null. */
function dockCommand(): string | null {
  const r = mapper.current;
  if (!r || isAboard()) return null;
  for (const [ex, tr] of Object.entries(r.transit ?? {})) if (tr.dests.some(d => mapper.zone(mapper.data.rooms[d]?.zone)?.kind === 'ship')) return ex;
  return shipWatch.shiplineSign ? 'board ship' : null;
}
/** The way off the ship from here ("disembark", unless the map knows this deck's own word). */
function leaveCommand(): string {
  const r = mapper.current;
  for (const [ex, tr] of Object.entries(r?.transit ?? {})) if (tr.dests.some(d => mapper.zone(mapper.data.rooms[d]?.zone)?.kind !== 'ship')) return ex;
  return 'disembark';
}

function boardShip() {
  const cmd = dockCommand() ?? 'board ship';
  const from = mapper.current?.id;
  boardTries++;
  sendCommand('buy ticket'); // the ticket first, always
  sendCommand(cmd);
  window.setTimeout(() => {
    if (isAboard()) { boardWait = false; boardTries = 0; renderShipBar(); return; }
    if (mapper.current?.id !== from) { boardWait = false; boardTries = 0; renderShipBar(); return; }
    if (boardTries >= 3) { boardWait = false; boardTries = 0; tell('Couldn\'t get aboard after three tries (see what the game said). Stopped waiting for the ship.'); }
    else { boardWait = true; tell('Not aboard yet: waiting for the next ship to come in (click the button to stop waiting).'); }
    renderShipBar();
  }, 6000);
}

function onShipLine(plain: string) {
  const sign = shipWatch.shiplineSign, wasIn = shipWatch.shipIn;
  const ev = shipWatch.line(plain);
  if (!ev) { if (sign !== shipWatch.shiplineSign || wasIn !== shipWatch.shipIn) renderShipBar(); return; }
  if (ev === 'in' && boardWait && dockCommand()) window.setTimeout(() => { if (boardWait && shipWatch.shipIn) boardShip(); }, 600);
  // the captain's welcome: the ship is ready now (a ship only just in may refuse: "not ready for boarding")
  else if (boardWait && dockCommand() && /Welcome to Genesis ShipLines!|Last Call from Genesis ShipLines!/i.test(plain)) window.setTimeout(() => { if (boardWait) boardShip(); }, 400);
  // in port: get off, unless it's the port he boarded at (a ship can call there again just after he's aboard).
  // (no timer: some legs take less than twenty seconds, Sparkle to Kalaman)
  if (ev === 'docked' && isAboard() && autoDisembark && !voyage && !agent?.onVoyage && Date.now() - boardedAt > 3000 && Date.now() - disembarkSentAt > 30_000) {
    const port = /\bwe have arrived at ([A-Z][\w' -]+?)\s*[!.]/i.exec(plain.replace(/^(?:>\s*)+/, ''))?.[1];
    if (dockCall) { if (port) dockCall.port = port; }
    else dockCall = { port, timer: window.setTimeout(() => {
      const at = dockCall?.port; dockCall = null;
      if (!isAboard() || !autoDisembark || voyage || agent?.onVoyage || Date.now() - disembarkSentAt < 30_000) return;
      const from = boardedFromZone ? mapper.zoneTitle(mapper.zone(boardedFromZone)) : '';
      if (at && from && from.toLowerCase().includes(at.toLowerCase())) { tell(`The ship is back at ${at}, where Scar boarded: staying aboard.`); return; }
      disembarkSentAt = Date.now();
      tell(`The ship is in port${at ? ` at ${at}` : ''}: disembarking. (Turn off "Disembark on arrival" to stay aboard.)`);
      sendCommand(leaveCommand());
    }, 1500) };
  }
  renderShipBar();
}

/** Getting off at a port, as "Disembark on arrival" says it (also for a trip's own stop, Claude's or the walker's). */
function announceDisembark(port?: string) {
  disembarkSentAt = Date.now();
  tell(`The ship is in port${port ? ` at ${port}` : ''}: disembarking.`);
}
/** Aboard on a trip (Claude's or the walker's): the port it gets off at, by its land's name. */
function tripPort(): string | null {
  const dest = agent?.walkingTo ?? (voyage ? travelDest : null);
  if (!dest || !isAboard()) return null;
  const leg = mapper.route(dest)?.find(l => l.kind === 'transit');
  const to = leg ? mapper.data.rooms[leg.to] : undefined;
  return to ? mapper.zoneTitle(to.zone) || roomTitle(to) : null;
}
/** The room panel's ship button: Board ship / Board next ship at a dock, the disembark toggle aboard. */
function renderShipBar() {
  const box = $('room-ship');
  if (!box) return;
  const aboard = isAboard();
  const zone = aboard ? mapper.current!.zone ?? null : null;
  if (zone && zone !== lastShipZone) { boardedAt = Date.now(); boardedFromZone = lastLandZone; boardWait = false; boardTries = 0; }
  if (!aboard && mapper.current?.zone) lastLandZone = mapper.current.zone;
  lastShipZone = zone;
  const dock = dockCommand();
  if (boardWait && !dock) { boardWait = false; boardTries = 0; tell('Left the dock: stopped waiting for the ship.'); }
  box.replaceChildren();
  const here = shownRoom() === mapper.current && !!mapper.current;
  box.hidden = !here || (!dock && !aboard);
  if (box.hidden) return;
  const b = document.createElement('button');
  if (dock) {
    b.className = `ship-btn${boardWait ? ' waiting' : ''}`;
    b.textContent = boardWait ? '⛵ Waiting for the ship… (click to stop)' : shipWatch.shipIn ? '⛵ Board ship' : '⛵ Board next ship';
    b.title = boardWait ? 'Boards the moment the next ship comes in ("buy ticket", then "' + dock + '"). Click to stop waiting.'
      : shipWatch.shipIn ? `A ship is in: "buy ticket", then "${dock}".` : `Waits here for the next ship and boards it as soon as it's in ("buy ticket", then "${dock}").`;
    b.onclick = () => {
      if (boardWait) { boardWait = false; boardTries = 0; tell('Stopped waiting for the ship.'); renderShipBar(); return; }
      boardTries = 0;
      if (shipWatch.shipIn) boardShip();
      else { boardWait = true; tell('Waiting for the next ship: boarding as soon as it comes in.'); renderShipBar(); }
    };
  } else if (tripPort()) {
    // (a trip aboard: it gets off at its port by itself, whatever the toggle)
    const port = tripPort()!;
    b.className = 'ship-btn toggle on';
    b.setAttribute('aria-pressed', 'true');
    b.textContent = `⚓ Disembarking at ${port}`;
    b.title = `On the way to ${port}: Scar gets off when the ship calls there (other ports, he stays aboard). Click to stop the trip and stay aboard.`;
    b.onclick = () => stopClaudeControl();
  } else {
    b.className = `ship-btn toggle${autoDisembark ? ' on' : ''}`;
    b.setAttribute('aria-pressed', String(autoDisembark));
    b.textContent = `⚓ Disembark on arrival: ${autoDisembark ? 'On' : 'Off'}`;
    b.title = autoDisembark ? 'At the next port the ship calls at, you get off. Click to stay aboard instead.' : 'You stay aboard at every port. Click to get off at the next one.';
    b.onclick = () => { autoDisembark = !autoDisembark; localStorage.setItem('autoDisembark', autoDisembark ? 'on' : 'off'); renderShipBar(); };
  }
  box.append(b);
}

/** Waiting for a particular game line (a ship arriving). */
const lineWaiters = new Set<(line: string) => void>();
/** Waiting for the game's answer to a command, by the mapper's response id. */
const responders = new Map<number, (reply: string) => void>();

/**
 * A trip to a room in another zone (by ship): runs until you arrive, it fails, or you take over
 * (typing, Esc, /stop). Same-zone walks use the plain walker.
 */
let voyage: { cancel: boolean } | null = null;

// ------------------------------------------------------------------ the travel arrow
// While ScottMud (travel mode, double-click, /goto) or Claude (walk_to) is taking Scar somewhere, the
// map shows an arrow pointing the way he's heading instead of the blue dot, so a managed trip is always
// plain to see. The heading is the next step of the route; aboard a ship or on a step with no
// direction, the way he last moved.
/** Where ScottMud's own walker or voyage is taking Scar (null: not travelling, or a walk you typed). */
let travelDest: string | null = null;
let lastMove: { dx: number; dy: number } | null = null;
let headingCache: { key: string; v: { dx: number; dy: number } | null } = { key: '', v: null };
/**
 * The map's "you are here" marker: blue while you have Scar (an arrow on a trip you started), purple
 * while Claude is in control: an arrow walking, an arrow with a wizard's cap guiding a quest, a
 * magnifying glass examining a room, a checklist checking or fetching supplies, a dot at other work.
 * Back to a blue dot whenever Scar is being asked something or you've taken over.
 */
/**
 * What Claude (or ScottMud acting for it) is doing with Scar outside a Claude run, the same states that
 * turn the map marker purple: a trip it started, waiting for a ship, staying aboard to the port, the
 * supply check. Null when Scar is yours.
 */
function claudeControl(): string | null {
  if (claudePanel?.running) return null; // (a run: the button already says Stop)
  if (!!askResolve || !!claudePanel?.picking) return null;
  if (looting) return looting.p?.doing === 'selling' ? `selling what he gathered at ${looting.area}` : `on a loot run of ${looting.area}`;
  const tripDest = agent?.walkingTo ?? (travelMode && (walk.active || walk.queue.length > 0 || !!voyage) ? travelDest : null);
  if (tripDest) { const r = mapper.data.rooms[tripDest]; return `taking Scar to ${r ? roomTitle(r) : 'somewhere'}`; }
  if (boardWait && dockCommand()) return 'waiting for the ship to board it';
  if (isAboard() && autoDisembark) return 'staying aboard to get off at the next port';
  if (loginCheck && Date.now() - checkStartedAt < 15_000) return 'checking his supplies';
  return null; // (grind mode isn't control: it has its own banner above the map, and Stop leaves it on)
}

/** The button's Stop: everything Claude has going with Scar ends, and he's yours. */
function stopClaudeControl() {
  stopLooting('you stopped it');
  if (walk.active || walk.queue.length || voyage) walk.stop();
  travelMode = null;
  agent?.stopTrip();
  if (boardWait) { boardWait = false; boardTries = 0; renderShipBar(); }
  if (isAboard() && autoDisembark) { autoDisembark = false; localStorage.setItem('autoDisembark', 'off'); renderShipBar(); tell('Disembark on arrival is off: Scar stays aboard until you say.'); }
  loginCheck = false;
  exploreGrind.resume = false; // (grind mode stays on: its banner ends it)
  tell(grind.active ? 'Stopped: Scar is yours (still in grind mode).' : 'Stopped: Scar is yours.');
  mapView?.draw();
}

function scarMarker(): ScarMarker {
  const m = scarMarkerBase();
  return grind.active ? { ...m, swords: true } : m;
}
function scarMarkerBase(): ScarMarker {
  const asked = !!askResolve || !!claudePanel?.picking || agent?.status.state === 'paused';
  if (asked) return { color: 'blue', shape: 'dot' };
  const heading = travelHeading();
  const claudeTravel = !!agent?.walkingTo || (!!travelMode && (walk.active || walk.queue.length > 0 || !!voyage));
  const job = claudePanel?.running ? claudePanel.job : null; // (any work, the background kind too: purple means Claude is active)
  if (looting) return heading ? { color: 'purple', shape: 'arrow', heading } : { color: 'purple', shape: 'checklist' };
  const checking = (loginCheck && Date.now() - checkStartedAt < 15_000) || job === 'shoprun';
  if (agent?.guiding) return { color: 'purple', shape: 'arrow', heading: heading ?? lastMove ?? { dx: 0, dy: -1 }, cap: true };
  if (claudeTravel && heading && !(isAboard() || (voyage && dockCommand()))) return { color: 'purple', shape: 'arrow', heading };
  // the ship: waiting at a berth to board one, or aboard to get off at the right port (ScottMud's doing)
  const tripDest = agent?.walkingTo ?? travelDest;
  const boardingHere = () => !!tripDest && mapper.route(tripDest)?.[0]?.kind === 'transit';
  const atBerth = !!dockCommand() && !isAboard() && (boardWait || ((claudeTravel || !!voyage) && boardingHere()));
  const aboard = isAboard() && (autoDisembark || claudeTravel || !!voyage);
  if (atBerth || aboard) return { color: 'purple', shape: 'anchor' };
  if (claudeTravel && heading) return { color: 'purple', shape: 'arrow', heading };
  if (checking) return { color: 'purple', shape: 'checklist' };
  if (job === 'describe' || job === 'explore' || job === 'quests' || job === 'library') return { color: 'purple', shape: 'glass' };
  if (job) return { color: 'purple', shape: 'dot' };
  if (heading) return { color: 'blue', shape: 'arrow', heading };
  return { color: 'blue', shape: 'dot' };
}

function travelHeading(): { dx: number; dy: number } | null {
  const dest = agent?.walkingTo ?? (walk.active || walk.queue.length || voyage ? travelDest : null);
  const cur = mapper?.current;
  if (!dest || !cur) return null;
  const key = `${cur.id}>${dest}`;
  if (headingCache.key === key) return headingCache.v;
  let step = mapper.pathTo(dest)?.[0];
  if (step === undefined) { const leg = mapper.route(dest)?.[0]; step = leg?.kind === 'walk' ? leg.path[0] : leg?.cmd; }
  let v: { dx: number; dy: number } | null = null;
  if (step !== undefined) {
    const toId = cur.exits[step];
    const to = toId ? mapper.data.rooms[toId] : undefined;
    if (to && to.zone === cur.zone && (to.x !== cur.x || to.y !== cur.y)) v = { dx: to.x - cur.x, dy: to.y - cur.y };
    else { const d = dirVector(normalizeDir(cur.implied?.[step] ?? step)); if (d && (d[0] || d[1])) v = { dx: d[0], dy: d[1] }; }
  }
  if (!v) { const t = mapper.data.rooms[dest]; v = t && t.zone === cur.zone && (t.x !== cur.x || t.y !== cur.y) ? { dx: t.x - cur.x, dy: t.y - cur.y } : lastMove ?? { dx: 0, dy: -1 }; }
  headingCache = { key, v };
  return v;
}
function startVoyage(room: Room, safe = false) {
  if (voyage) voyage.cancel = true;
  const v = { cancel: false };
  voyage = v;
  const io: VoyageIO = {
    mapper,
    send: cmd => new Promise<string>(res => {
      const id = sendCommand(cmd, true);
      if (id < 0) { v.cancel = true; res(''); return; }
      const t = window.setTimeout(() => { responders.delete(id); res(''); }, 20_000);
      responders.set(id, reply => { window.clearTimeout(t); res(reply); });
    }),
    waitLine: (match, ms) => new Promise<boolean>(res => {
      const done = (ok: boolean) => { window.clearTimeout(t); window.clearInterval(iv); lineWaiters.delete(f); res(ok); };
      const f = (l: string) => { if (match(l)) done(true); };
      const t = window.setTimeout(() => done(false), ms);
      const iv = window.setInterval(() => { if (v.cancel) done(false); }, 300);
      lineWaiters.add(f);
    }),
    say: t => tell(t),
    cancelled: () => v.cancel,
    pace: paceStep,
    shipIn: () => shipWatch.shipIn,
    disembark: (cmd, port) => { announceDisembark(port); return io.send(cmd); },
    safe,
  };
  void travel(io, room.id).then(r => {
    if (voyage === v) voyage = null;
    if (r.status === 'arrived') tell(r.message);
    else if (r.status !== 'cancelled') tell(`Stopped travelling: ${r.message}`);
    if (voyage === null) { travelDest = null; travelModeEnded(r.status === 'arrived', r.status === 'cancelled' ? 'stopped' : r.message); }
    mapView?.draw();
  });
}
function stopVoyage(announce = true) {
  if (!voyage) return false;
  voyage.cancel = true; voyage = null;
  travelDest = null;
  mapView?.draw();
  if (announce) tell('Stopped travelling.');
  return true;
}

// ------------------------------------------------------------------ sending
/** Sends one command; returns the mapper's id for its response (or -1). */
/** Commands you (or ScottMud's walker) sent, with the room they were sent from (for fallbacks on refusal). */
const playerSent = new Map<number, string>();
/** Fallback commands sent after a refused move: if they don't move you, the walk stops there. */
const fallbackSent = new Set<number>();

/** When a step last went out: what can wait (the room's panels) waits until he stops (renderRoom). */
let lastStepAt = 0;
function sendCommand(cmd: string, echo = true): number {
  if (REPLAY) return -1;
  if (!connected) { if (!offlineWalk(cmd)) output.system('Not connected. Click Connect or type /connect. (Offline, directions and room exits walk the map, and "look" shows the room.)'); return -1; }
  if (editor.open && !serverEchoes) { editorRefused(cmd); return -1; }
  if (/^\s*quit\s*$/i.test(cmd)) quitting();
  aimFromCommand(cmd);
  attackSent(cmd);
  // A prompt still sitting unfinished on screen belongs to earlier output: close it before this command.
  if (promptWaiting()) onPrompt();
  // A plain direction the room doesn't have, standing for a special exit that goes that way on the map ("u" -> "climb up").
  // (and a direction pointing at a sub-map's tile stands for its door: "enter smial")
  // (in the room it will be carried out in: typed ahead, that's the dot's, not the one the game has him in so far)
  const at = mapper.leadRoom;
  const special = serverEchoes ? null : mapper.exitMeant(at, cmd);
  if (special) cmd = special;
  // an exit that only opens after an action ("pull leather-bound book"): do that first
  for (const pre of serverEchoes ? [] : mapper.prereqFor(at, cmd)) {
    const pid = mapper.noteCommand(pre);
    if (pid >= 0) transcriber.sent(pid, pre, 'player', mapper.current, Object.keys(mapper.current?.exits ?? {}));
    if (echo && settings.echoCommands) echoCmd(pre);
    const sentAt = Date.now();
    mud.send(pre, false);
    // a search keeps him busy: the move goes once it's done (sooner, it's refused: "You are busy with other things")
    if (isTimedAction(pre)) {
      output.system(`(${pre} first: "${cmd}" goes when the search is done)`);
      void afterSearch(sentAt).then(() => sendCommand(cmd, echo));
      return -1;
    }
  }
  if (isStdDir(normalizeDir(cmd))) lastStepAt = Date.now();
  const id = serverEchoes ? -1 : mapper.noteCommand(cmd);
  if (id >= 0) playerSent.set(id, at?.id ?? '');
  if (id >= 0) transcriber.sent(id, cmd, 'player', mapper.current, Object.keys(mapper.current?.exits ?? {}));
  if (echo && settings.echoCommands && !serverEchoes) echoCmd(cmd);
  if (!serverEchoes) notePlay({ cmd });
  mud.send(cmd, serverEchoes);
  return id;
}

/**
 * Walker: sends a list of commands one at a time, waiting for each response.
 * Stops as soon as a move is refused, so one locked door doesn't scramble the rest.
 */
const walk = {
  queue: [] as string[],
  waiting: -1,          // response id we're waiting for
  stoppedOn: -1,        // id of the refused move that stopped us (in case it recovers)
  label: '',
  echo: true,
  start(cmds: string[], label: string, echo: boolean, paced = false) {
    this.stop(false);
    travelDest = null; // a walk you typed ("n;n;e"); travelTo names its destination after this
    this.queue = [...cmds]; this.label = label; this.echo = echo; this.paced = paced;
    this.step(); // the first step at once
  },
  next() {
    // managed travel: the next step as soon as the last one's room is back, and a rest when Scar is worn out
    if (this.queue.length && this.paced) {
      this.waiting = -2; // (between steps: still walking)
      void paceStep().then(() => { if (this.waiting === -2) this.step(); });
      return;
    }
    this.step();
  },
  paced: false,
  step() {
    const cmd = this.queue.shift();
    if (cmd === undefined) { this.waiting = -1; if (this.label) tell(`Arrived: ${this.label}.`); this.label = ''; if (!voyage) { travelDest = null; travelModeEnded(true); } mapView?.draw(); return; }
    this.waiting = sendCommand(cmd, this.echo);
    if (this.waiting < 0) this.stop(false);
  },
  stop(announce = true) {
    stopVoyage(announce);
    if (announce && (this.queue.length || this.waiting >= 0)) travelModeEnded(false, 'stopped');
    if (announce && (this.queue.length || this.waiting >= 0)) tell(`Stopped walking (${this.queue.length} step${this.queue.length === 1 ? '' : 's'} not sent).`);
    this.queue = []; this.waiting = -1; this.stoppedOn = -1; this.label = '';
    if (!voyage) travelDest = null;
    mapView?.draw();
  },
  get active() { return this.waiting >= 0 || this.waiting === -2; },
  onResponse(id: number, cmd: string, outcome: MoveOutcome, message: string) {
    if (id !== this.waiting) return;
    if (outcome === 'refused' && /\btoo (?:tired|exhausted|weary)\b/i.test(message)) {
      // worn out: rest, then the same step again
      this.queue.unshift(cmd); this.waiting = -2;
      tell('Scar is too tired to go on: resting, then walking on.');
      void (async () => { await new Promise(r => setTimeout(r, 8000)); await paceStep(); if (this.waiting === -2) this.step(); })();
      return;
    }
    if (outcome === 'refused' || outcome === 'same-room') {
      const left = this.queue.length;
      tell(`Stopped: "${cmd}" didn't move you${message ? ` — ${message}` : ''}${left ? ` (${left} step${left === 1 ? '' : 's'} not sent)` : ''}.`);
      if (!voyage) travelModeEnded(false, `"${cmd}" didn't move you`);
      this.stoppedOn = id; this.waiting = -1;
      return; // keep queue in case the move turns out to have worked
    }
    this.next();
  },
  onRecovered(id: number) {
    if (id !== this.stoppedOn) return;
    this.stoppedOn = -1;
    if (this.queue.length) { tell('That move worked after all — continuing.'); this.next(); }
  },
};

/** A line typed at the game prompt that was meant for Claude: asked there, and the Claude input takes over. */
function toClaude(text: string) {
  claudePanel.sendFromGame(text);
  $<HTMLInputElement>('claude-input').focus();
}

/** A bare "kill": the first mob in the room (the Codex's word that it's a mob, not an NPC that's only maybe one,
 *  never a player), by its description: attackMob finds the words for it. */
/** How rare an item is, by the word the game puts in its name (unusual < peculiar < exotic): its icon's border colour. */
function rarityClass(name: string | undefined): string {
  const m = /\b(unusual|peculiar|exotic)\b/i.exec(name ?? '');
  return m ? ` rare-${m[1].toLowerCase()}` : '';
}
/** Fights already warned about (hard or deadly), this session. */
const riskTold = new Set<string>();
/** The room's first mob (as the room lists them); `beaten`: the first of a kind he has killed before. */
function firstMobHere(beaten = false): string | null {
  const id = mapper.current?.id;
  if (!id || !npcs) return null;
  for (const d of roomPeople.get(id) ?? []) {
    if (livingCount.get(id)?.get(d) === 0) continue; // (died or left since the look)
    if (players?.find(d)) continue;
    const n = npcs.find(d) ?? npcHere(d, id) ?? copyOfMob(d);
    if (!n || npcs.classify(n).cls !== 'mob') continue;
    if (beaten && !n.fights.some(f => f.outcome === 'won')) continue;
    return d;
  }
  return null;
}

// ---- the attack button, left of the skills: lit while a kind of mob he has killed before is here. A click turns
// auto-herb on (it goes off by itself when the fight ends) and attacks the first of them.
let attackBusy = false, attackSig = '', attackAt = 0;
const attackable = () => (connected && inGame && !REPLAY ? firstMobHere(true) : null);
function renderAttack() {
  const b = document.getElementById('attack-btn');
  if (!b || !mapper) return; // (the map isn't read yet)
  // (worked out again when who's here changes, and now and then for what the Codex has learnt since)
  const id = mapper.current?.id ?? '', sig = `${connected}|${inGame}|${id}|${(roomPeople.get(id) ?? []).join()}|${[...(livingCount.get(id) ?? [])].join()}`;
  if (sig === attackSig && Date.now() - attackAt < 3_000) return;
  attackSig = sig; attackAt = Date.now();
  const mob = attackable();
  b.setAttribute('aria-disabled', String(!mob));
  b.dataset.tip = mob ? `Attack the ${mob}, with auto-herb on.` : 'Attack: no mob here that Scar has killed before.';
}
/**
 * In a fight the attack button's panel opens to both sides, a round button for each of his skills for one (Skill.combat), the
 * same skills as on the bar: what one shows and what a click does are its own. Out of a fight, the attack button alone.
 */
function renderCombatPanel() {
  const panel = document.getElementById('attack-panel');
  if (!panel) return;
  const open = encounter.active && connected;
  panel.classList.toggle('open', open);
  for (const side of ['harm', 'help'] as const) renderCombatSide(document.getElementById(`combat-${side}`)!, side, open);
}
/**
 * The skills he has clicked that haven't gone yet, on the bar or beside the attack button: held in until they do. (One
 * for a fight switched on: until its next cast is over; a spell: until it's cast; a herb: until it's taken. `cast`: its
 * cast has been seen to begin.)
 */
const pressedIn = new Map<string, { at: number; cast: boolean }>();
const isHerbSkill = (sk: Skill) => sk.id === 'herb-smart' || sk.group === 'Herbs';
/** What a click only turns on and off (a mode, a stance, the lamp): in for as long as it's on, as the attack button is in a fight. */
const isSwitch = (sk: Skill) => sk.group === 'Modes' || sk.group === 'Stances' || sk.id === 'item:lamp';
/** A click on a skill that goes off at some moment after it. */
function skillClicked(sk: Skill) { if (isHerbSkill(sk) || sk.group === 'Spells' || sk.combat || sk.kind === 'Song of Power') pressedIn.set(sk.id, { at: Date.now(), cast: false }); }
/** A skill's button in or out: in while it's being cast, queued, or clicked and not gone yet, out once it has fired; a switch, held in while it's on. */
function isPressed(sk: Skill, st: SkillState): Press {
  if (isSwitch(sk) && st.active) return 'held';
  if (st.casting || st.queued) { const p = pressedIn.get(sk.id); if (p && st.casting) p.cast = true; return 'in'; }
  if (isSwitch(sk)) return false;
  const p = pressedIn.get(sk.id);
  if (!p) return false;
  const gone = p.cast ? true // (cast, and the cast over)
    : isHerbSkill(sk) ? !!st.cooldown || Date.now() - p.at > 4000 // (taken: the wait for the next runs. Or refused)
    : st.auto ? !encounter.active // (on: it waits its turn, in a fight)
    : !!sk.combat && !st.active || Date.now() - p.at > 6000; // (switched off; or a cast that never began)
  if (gone) pressedIn.delete(sk.id);
  return gone ? false : 'in';
}
function renderCombatSide(box: HTMLElement, side: 'harm' | 'help', open: boolean) {
  box.inert = !open;
  if (!open) return; // (its buttons stay as they were while it closes)
  const skills = allSkills().filter(x => x.combat === side), had = new Map([...box.children].map(e => [(e as HTMLElement).dataset.id!, e as HTMLElement]));
  const ids = skills.map(x => x.id);
  for (const [id, e] of had) if (!ids.includes(id)) e.remove();
  skills.forEach((sk, i) => {
    let e = had.get(sk.id);
    if (!e) {
      e = document.createElement('div'); e.dataset.id = sk.id; e.setAttribute('role', 'button'); e.setAttribute('aria-label', sk.name);
      const now = () => allSkills().find(x => x.id === sk.id);
      e.onclick = () => { const x = now(), st = x?.state(); if (x && !st!.disabled && !st!.blocked) { skillClicked(x); x.use(); } renderCombatPanel(); };
      e.onmouseenter = () => renderCombatPanel(); // (its information, as it is now)
      e.oncontextmenu = ev => { ev.preventDefault(); const x = now(); if (x) combatMenu(x, ev); };
    }
    if (box.children[i] !== e) box.insertBefore(e, box.children[i] ?? null);
    const st = sk.state(), sig = skillSig(sk, st);
    if (e.dataset.sig !== sig) { e.dataset.sig = sig; e.className = 'skill-slot'; e.replaceChildren(); drawSkill(e, sk, st); }
    press(e, isPressed(sk, st));
    // (a toggle that's off looks it)
    e.classList.toggle('dim', !st.active && !st.cooldown && !st.casting && sk.group !== 'Items' && !st.disabled);
    if (e.matches(':hover') || !e.dataset.tip) e.dataset.tip = skillTip({ ...sk, foot: (sk.foot ?? '').replace(/[;.] drag to move\.$/i, '.') }, st);
  });
}
function combatMenu(sk: Skill, ev: MouseEvent) {
  document.querySelector('.skill-menu')?.remove();
  const items = sk.menu?.() ?? [];
  if (!items.length) return;
  const m = document.createElement('div'); m.className = 'ctx-menu skill-menu';
  const t = document.createElement('div'); t.className = 'ctx-title'; t.textContent = sk.name; m.append(t);
  for (const it of items) { const b = document.createElement('button'); b.type = 'button'; b.textContent = it.label; b.onclick = () => { m.remove(); it.run(); renderCombatPanel(); }; m.append(b); }
  document.body.append(m);
  const r = m.getBoundingClientRect(); m.style.left = `${Math.min(ev.clientX, window.innerWidth - r.width - 8)}px`; m.style.top = `${Math.max(8, ev.clientY - r.height)}px`;
  const close = (e: MouseEvent) => { if (!m.contains(e.target as Node)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
  window.setTimeout(() => document.addEventListener('mousedown', close, true), 0);
}
/**
 * An attack of his own, however he makes it (the attack button, "kill guard" typed, an alias, a click on a mob's card or
 * portrait): auto-herb goes on when the game says it has begun, or at once if he's in a fight already. Not Claude's.
 */
let ownAttackAt = 0;
function attackSent(cmd: string) {
  if (!/^\s*(?:kill|attack|assist)\s+\S/i.test(cmd)) return;
  ownAttackAt = Date.now();
  if (encounter.active) herbsForFight();
}
function attackBegun() {
  if (REPLAY) return;
  const now = Date.now(), claudes = /^\s*(?:kill|attack|assist)\b/i.test(lampLast.cmd) && now - lampLast.at < 15_000;
  // (words of the game's own for it, an alias it expands: something he typed just before)
  if (now - ownAttackAt < 15_000 || (now - lastTypedAt < 5_000 && !claudes)) herbsForFight();
}
function herbsForFight() {
  ownAttackAt = 0;
  if (!autoHerb) setAutoHerb(true, 'Auto-herb is on: Scar takes a herb each time he can and it would help.');
}
async function attackFirst() {
  const mob = attackable();
  if (!mob || attackBusy) { attackSig = ''; renderAttack(); return; }
  attackBusy = true;
  try {
    // (auto-herb goes on with it, as with any attack of his: attackBegun)
    await attackMob(mob, 1, w => handleInput(`kill ${w}`));
  } finally { attackBusy = false; }
}

function handleInput(line: string) {
  // Password: send verbatim, never echo, log or expand. Also guards servers that don't use IAC WILL ECHO.
  if (serverEchoes || PASSWORD_RE.test(lastLine)) { lastLine = ''; mud.send(line, true); return; }
  // writing in the game's editor: the line as it is
  if (connected && (editor.open || MAIL_ASK.test(lastLine))) { lastLine = ''; editorType(line); return; }
  if (line.startsWith('/') && clientCommand(line.slice(1))) return;
  // logged off: what walks the map offline (a direction, an exit, "look", a speedwalk) still does; anything else is for Claude
  if (!connected && line.trim() && !line.startsWith('/') && !/^#/.test(line.trim()) && !line.split(';').every(x => offlineWalk(x, true))) {
    toClaude(line.trim());
    return;
  }
  // a sentence typed here that's plainly for Claude ("what should I do next", "is this sword better?"), not an
  // alias: Claude gets it and the Claude input takes over. A leading "\\" sends it to the game as it is.
  if (meantForClaude(line, v => gameVerbs?.status(v)) && automation.matchAlias(line.trim()) === null) { toClaude(line.trim()); return; }
  if (/^\s*\\/.test(line)) line = line.replace(/^\s*\\\s*/, '');
  // "kill" with nothing to kill: the room's first mob
  if (/^\s*kill\s*$/i.test(line)) { const mob = firstMobHere(); if (mob) { void attackMob(mob, 1, w => handleInput(`kill ${w}`)); return; } output.system('No mob here that the Codex knows for one: "kill" goes to the game as it is.'); }
  // a fight with something sized up as hard or deadly: one line first, once a session for each (dying costs a
  // quarter of his experience: sys/formulas.h F_DIE_REDUCE_XP). It isn't stopped: it's his call.
  // (that very one's reading here when there is one; else by its kind: how its copies have varied, or its last sizing up)
  { const k = /^\s*(?:kill|attack)\s+(.+?)\s*$/i.exec(line); const n = k && npcs ? npcHere(livingByWords(k[1])?.desc ?? k[1], mapper.current?.id) : undefined;
    if (n && !riskTold.has(n.id)) {
      const here = mapper.current?.id, desc = here ? [...livingCounts(here)].find(([d2]) => npcs!.find(d2) === n || n.descs.includes(d2)) : undefined;
      const own = here && desc && desc[1] === 1 ? copyRank(here, desc[0], 1) : undefined;
      const s = npcs!.spread(n), d = npcs!.difficulty(n);
      const say = own !== undefined ? (rankLevel(own) >= 3 ? `looked ${RANK_LABELS[rankLevel(own)]} for Scar when he sized it up just now` : null)
        : s ? ((s.count[3] + s.count[4]) * 4 >= s.fights ? `can be hard: ${s.count[3] + s.count[4]} of its last ${s.fights} sized up were hard or worse, and this one hasn't been sized up` : null)
        : d && d.level >= 3 ? `looked ${d.label} for Scar when he sized it up${d.stale ? ' (a while ago)' : ''}` : null;
      if (say) { riskTold.add(n.id); output.system(`⚠ The ${desc?.[0] ?? n.descs[0] ?? n.kind} ${say}. Dying costs ${DEATH_COST}.`); }
    } }
  if (line.trim()) lastTypedAt = Date.now();
  if (line.trim()) { agent?.playerCommand(line); if (!LOOK_ONLY.test(line.trim())) agent?.playerTyped(line); }
  // typing takes over from an automatic walk or voyage (but only looking, like examining, doesn't)
  if (line.trim() && !LOOK_ONLY.test(line.trim())) stopLooting('you typed a command');
  if (!LOOK_ONLY.test(line.trim())) { if (walk.active || voyage) walk.stop(); else if (walk.stoppedOn >= 0) walk.stop(false); }
  const cmds = automation.expand(line);
  // Several moves in one line (speedwalk, "n;n;e"): send them one by one so a refusal stops the rest.
  const moves = cmds.filter(c => isStdDir(normalizeDir(c))).length;
  if (moves >= 2) walk.start(cmds, '', true);
  else for (const cmd of cmds) { const id = sendTyped(cmd); if (LOOK_ONLY.test(cmd.trim())) agent?.playerTyped(cmd, id); } // (looking: its reply is yours, Claude carries on)
}

/**
 * Typed ahead of a slow game: a step that can't be taken on trust from where the blue dot is (mapper.ts stepRefusal: no
 * such way on the map, a gate that may need knocking on or a door that may be shut, a way that turned him back) is
 * dropped, not sent (the player's wish, 2026-12-27). Caught up, every step goes to the game, which decides.
 */
let droppedSaidAt = 0;
function sendTyped(cmd: string): number {
  const why = connected ? mapper.stepRefusal(cmd) : null;
  if (why) {
    // (one line for a run of them, not one a keystroke)
    if (Date.now() - droppedSaidAt > 1500) output.system(`Dropped "${cmd.trim()}": ${why}. Wait for Scar to catch up, then go on.`);
    droppedSaidAt = Date.now();
    return -1;
  }
  return sendCommand(cmd);
}

// ------------------------------------------------------------------ Claude
let askResolve: ((a: 'once' | 'always' | 'skip') => void) | null = null;
let askTimer: number | undefined;

function askPlayer(cmd: string, verb: string): Promise<'once' | 'always' | 'skip'> {
  return new Promise(resolve => {
    const bar = $('agent-ask');
    $('agent-ask-cmd').textContent = cmd;
    askTone(); // you're needed: Claude is waiting for Allow / Skip
    $('agent-ask-always').textContent = `Always allow "${verb}"`;
    bar.hidden = false;
    const finish = (a: 'once' | 'always' | 'skip') => { window.clearTimeout(askTimer); bar.hidden = true; askResolve = null; resolve(a); };
    askResolve = finish;
    askTimer = window.setTimeout(() => { tell(`(Claude's request "${cmd}" timed out — skipped.)`); finish('skip'); }, 90_000);
  });
}

/** Paused for lack of keyboard/mouse activity: offer Resume, which also tells Claude to carry on. */
const IDLE_PAUSE = /no keyboard or mouse activity/;
let idleJob: PromptJob | null = null;
function showIdleOverlay() {
  const d = $<HTMLDialogElement>('idle-dlg');
  idleJob = claudeBusy() ? claudePanel.job : null;
  $('idle-job').textContent = idleJob ? `Resume lets Claude continue ${idleJob === 'describe' ? 'describing the room' : idleJob === 'explore' ? 'exploring the zone' : idleJob === 'quests' ? 'discovering quests' : 'what it was doing'} where it left off.` : 'Resume lets Claude continue where it left off.';
  if (!d.open) d.showModal();
}
/** Run something once Claude's current turn has ended (it ends its turn after offering choices, noticing a pause…). */
/**
 * Suggested connections are Claude's to settle, not the player's: whenever Claude has been free for a
 * couple of minutes and some are waiting, it works through a batch in the background (reading and
 * linking only; anything you ask Claude stops it). A run that settles none backs off for half an hour.
 */
let settleBackoffUntil = 0;
let settleBefore = -1;
function settleConnections(now = false) {
  if (!claudePanel || !links || !agent) return;
  const waiting = links.suggested.length;
  if (settleBefore >= 0 && !claudePanel.running) {
    if (waiting >= settleBefore) settleBackoffUntil = Date.now() + 30 * 60_000;
    settleBefore = -1;
  }
  if (!waiting || claudePanel.running || agent.status.state === 'off') return;
  if (!now && (Date.now() < settleBackoffUntil || Date.now() - claudePanel.idleSince < 120_000)) return;
  if (claudePanel.ask(BUILTIN_PROMPTS.connections, 'connections', { focus: false })) settleBefore = waiting;
}
// (no settling while the game idles: /maintain does it, and maintenance runs only offline, starting whenever Scar
// leaves the game on purpose; the Connections panel's button still settles them on demand)

/**
 * Maintenance after Scar leaves the game on purpose (Disconnect clicked, /disconnect, or "quit" sent): it
 * starts once the connection has closed and Claude is free. A dropped line or reloading the app doesn't.
 */
let quitAskedAt = 0;
let maintainAfterQuit = false;
function quitting() { quitAskedAt = Date.now(); }
window.setInterval(() => {
  if (!maintainAfterQuit) return;
  if (connected) { maintainAfterQuit = false; return; } // (back in before it could start)
  if (maintaining || claudeBusy()) return;
  maintainAfterQuit = false;
  tell('Scar has left the game: maintenance starts (it runs only while offline).');
  void maintain();
}, 3000);

/**
 * /maintain: the regular upkeep, all from what's saved (so it's fine while disconnected). ScottMud's own
 * part first, at once: quest leads synced into links, everything saved scanned for new suggestions, and
 * nothing painted. Then Claude's part
 * (BUILTIN_PROMPTS.maintain): every suggestion settled, open questions, blocked quests, new leads.
 */
let maintaining = false;
/** A sell run is under way: what comes out of the pack is appraised and compared (as when grinding). */
let selling = false;
/** A Claude run ended. */
function claudeRunEnded(job: string | null) {
  if (job === 'shoprun') { selling = false; if (sellStage === 'selling') { setSellStage('back'); tell('Shop run over: Resume Grind (the Loot button) takes him back.'); } }
}
async function maintain() {
  if (connected) { claudePanel.note('Maintenance runs only while offline: it starts by itself when you disconnect or Scar quits.', 'error'); return; }
  if (claudeBusy()) { claudePanel.note('Claude is busy with something else. Click Stop first, then /maintain.', 'error'); return; }
  if (maintaining) return;
  maintaining = true;
  claudePanel.note('Maintenance: looking through everything saved for new connections…');
  const synced = links.syncLeads(quests.all);
  // every described room checked for what open quests are after (a shop's display, a thing lying about): suggested links, settled below
  let wanted = 0;
  const replies = new Map<string, string[]>();
  for (const e of transcriber?.evidence ?? []) if (e.roomId) { const l = replies.get(e.roomId); if (l) l.push(e.reply); else replies.set(e.roomId, [e.reply]); }
  for (const r of Object.values(mapper.data.rooms)) {
    if (!r.summary) continue;
    const text = `${r.desc}\n${r.summary}\n${(replies.get(r.id) ?? []).join('\n')}`;
    for (const m of questItemsIn(text, quests.all)) {
      if (links.between(`room:${r.id}`, `quest:${m.questId}`)) continue;
      links.add({ a: `room:${r.id}`, b: `quest:${m.questId}`, kind: 'hint_for', evidence: m.line, note: `An open quest is after "${m.wants}", and this room has it.`, status: 'suggested', by: 'auto' });
      wanted++;
    }
  }
  if (wanted) tell(`Maintenance: ${wanted} room${wanted === 1 ? '' : 's'} with something an open quest is after, suggested for Claude to settle.`);
  let found = 0;
  try { found = await scanAllAsync(correlator, links, { map: mapper.data, quests, library }); } finally { maintaining = false; }
  tell(`Maintenance: ${synced ? `${synced} quest lead${synced === 1 ? '' : 's'} added as links, ` : ''}${found} new connection suggestion${found === 1 ? '' : 's'} from everything saved; ${links.suggested.length} for Claude to settle.`);
  // (no pictures: painting costs money, so it only happens when the player asks: /picture …)
  claudePanel.ask(BUILTIN_PROMPTS.maintain, 'maintain');
}

/**
 * Walking the map offline, to review it: logged off, a direction or one of the room's exits moves you on
 * the map (nothing goes to the game) and shows the room as it was recorded, its pictures for the way you
 * came in, and its area. Where Scar really is comes back on connecting.
 */
const offline: { realId: string | null; told: boolean } = { realId: localStorage.getItem('offlineRealId'), told: false };
function offlineWalk(raw: string, dryRun = false): boolean {
  const cmd = raw.trim();
  const r = mapper.current;
  if (!cmd || !r) return false;
  if (dryRun) {
    if (/^(?:l|look|glance)$/i.test(cmd)) return true;
    const d = normalizeDir(cmd);
    return cmd in r.exits || d in r.exits || Object.keys(r.exits).some(e => normalizeDir(e) === d) || !!mapper.exitMeant(r, cmd, true);
  }
  const show = (room: Room, how?: string) => {
    const a = mapper.areaOf(room);
    const exits = Object.entries(room.exits).map(([e, to]) => (to ? e : `${e} (unexplored)`)).join(', ') || 'none';
    output.system(`[offline${how ? `: ${how}` : ''}] ${roomTitle(room)}${a ? ` · ${a.name}` : ''} · ${mapper.zoneTitle(room.zone)}\n${room.desc.replace(/\s+/g, ' ').trim() || '(no description saved)'}\nExits: ${exits}`);
  };
  if (/^(?:l|look|glance)$/i.test(cmd)) { show(r); return true; }
  // the exit meant: its own name, the direction it stands for ("n"), or the special exit a direction points at
  const dir = normalizeDir(cmd);
  const exit = cmd in r.exits ? cmd : dir in r.exits ? dir
    : Object.keys(r.exits).find(e => normalizeDir(e) === dir)
    ?? mapper.exitMeant(r, cmd, true) ?? undefined;
  if (!exit || !(exit in r.exits)) return false;
  const to = r.exits[exit] ? mapper.data.rooms[r.exits[exit]!] : undefined;
  if (!to) { output.system(`[offline] ${exit}: not explored yet, so there's nothing on the map that way.`); return true; }
  if (!offline.realId) { offline.realId = mapper.data.currentId; if (offline.realId) localStorage.setItem('offlineRealId', offline.realId); }
  if (!offline.told) { offline.told = true; output.system('Walking the map offline: nothing is sent to the game, and Scar is put back where he really is when you connect.'); }
  mapper.data.currentId = to.id; // (not an undo step, not a map change: a look around)
  if (mapView) { mapView.selected = null; mapView.draw(); }
  show(to, exit);
  renderRoom();
  return true;
}

/**
 * Claude hands control back (its run is over, or what ScottMud was doing with Scar for it is): the game
 * input gets the focus, so the player can just type. Not when Claude ended on a question (its answer box
 * has it), and not taken from wherever the player is typing just now.
 */
let lastKey = 0;
document.addEventListener('keydown', () => { lastKey = Date.now(); }, true);
function focusGame() {
  const game = document.getElementById('input') as HTMLInputElement | null;
  const a = document.activeElement as HTMLElement | null;
  if (!game || a === game) return;
  if (Date.now() - lastKey < 2000) return;
  const ci = document.getElementById('claude-input') as HTMLInputElement | null;
  if (a === ci && ci?.value.trim()) return; // (an answer waiting there, or the player's own words)
  if (a && a !== document.body && a !== ci && a.closest('input, textarea, select, dialog, [contenteditable]')) return;
  game.focus();
}
let hadControl = false;
window.setInterval(() => {
  const has = (!!claudePanel?.running && claudePanel.job !== 'connections' && claudePanel.job !== 'maintain') || !!claudeControl();
  if (hadControl && !has) focusGame();
  hadControl = has;
}, 400);

/** Claude is working on something for you (a background connections run gives way to anything else, so it doesn't count). */
function claudeBusy(): boolean { return !!claudePanel?.running && claudePanel.job !== 'connections'; }

function whenIdle(fn: () => void) {
  if (!claudeBusy()) { fn(); return; }
  const t0 = Date.now();
  const wait = window.setInterval(() => {
    if (!claudeBusy()) { window.clearInterval(wait); fn(); }
    else if (Date.now() - t0 > 90_000) window.clearInterval(wait);
  }, 300);
}

function resumeAfterIdle() {
  $<HTMLDialogElement>('idle-dlg').close();
  agent.resume();
  const job = idleJob ?? 'plain';
  const go = () => claudePanel.ask("I'm back at the keyboard, and ScottMud has resumed you after the pause for inactivity. Carry on exactly where you left off: don't redo what's already done.", job, { focus: false });
  // Claude's current turn ends when it sees the pause; tell it to continue as soon as it has.
  if (!claudeBusy()) { go(); return; }
  const t0 = Date.now();
  const wait = window.setInterval(() => {
    if (!claudeBusy()) { window.clearInterval(wait); go(); }
    else if (Date.now() - t0 > 60_000) window.clearInterval(wait);
  }, 300);
}

/**
 * Attacked while Claude explores: one step back the way Scar came in (the room he was in before), sent
 * once. Whatever happens next is the player's call.
 */
let retreatedAt = 0;
function retreatOnce() {
  // (attacked the moment he walks in: the room he came from may not be noted yet)
  const cur = mapper.current, prevId = cur && entry.roomId !== cur.id ? entry.roomId : entry.prev, prev = prevId ? mapper.data.rooms[prevId] : undefined;
  if (!connected || !cur || !prev || Date.now() - retreatedAt < 5000) return;
  const back = Object.entries(cur.exits).find(([, to]) => to === prev.id)?.[0];
  if (!back) { tell(`Attacked: there's no known way straight back to ${roomTitle(prev)}. Scar is yours.`); return; }
  retreatedAt = Date.now();
  tell(`Attacked while exploring: one try at going back ${back}, to ${roomTitle(prev)}. Scar is yours after that.`);
  claudeSend(back);
}

let lastAgentState: AgentState | null = null;
function showAgentState(state: AgentState, reason: string) {
  if (state === 'paused' && lastAgentState !== 'paused' && IDLE_PAUSE.test(reason)) showIdleOverlay();
  if (state !== 'paused') { const d = document.getElementById('idle-dlg') as HTMLDialogElement | null; if (d?.open) d.close(); } // resumed some other way
  // Claude was busy and got paused (a stop pattern, you typing, a failed move, idle timeout…): chime.
  // (under attack: the alarm instead)
  if (state === 'paused' && lastAgentState !== 'paused' && (lastAgentState === 'working' || claudePanel?.running)) {
    const said = /^the game said "(.*)"\.$/.exec(reason)?.[1];
    if (said && isAttackLine(said)) {
      alarm();
      if (exploreGrind.explore && claudePanel?.job === 'explore') exploreGrind.resume = true;
      // exploring (not grinding: then the fight is wanted): one try at going back the way Scar came
      else if (claudePanel?.job === 'explore' && !grind.active) retreatOnce();
    }
    else chime();
  }
  lastAgentState = state;
  claudePanel?.refreshButton(); // the button beside the Claude input shows it (Resume, Stop…)
}

/** Locate: find the room the game says you're in (its GMCP id) on the map and make it your position. */
function locateMe(looked = false, before = mapper.current?.id) {
  // First have the game show the room, which sends its id fresh over GMCP; then find that id on the map.
  if (!looked && connected) { sendCommand('look'); window.setTimeout(() => locateMe(true, before), 2000); return; }
  const r = mapper.locate();
  if (r) {
    mapView.selected = null;
    mapView.multi.clear(); mapView.multiTiles.clear();
    mapView.center();
    renderRoom();
    tell(r.id === before ? `You're in "${roomTitle(r)}", where the map already had you.` : `Located: you're in "${roomTitle(r)}". The map now shows you there.`);
    return;
  }
  // Couldn't place you by id: still centre the map on where it has you.
  mapView.selected = null;
  mapView.multi.clear(); mapView.multiTiles.clear();
  mapView.center();
  renderRoom();
  if (!connected && !mapper.lastGmcpId) { tell('Not connected, so the game can\'t say which room you\'re in: centred the map on where it last had you.'); return; }
  tell(mapper.lastGmcpId
    ? 'The game says you\'re in a room that isn\'t on the map yet.'
    : 'The game didn\'t say which room you\'re in (no GMCP room info arrived). Try walking one step and back, then Locate again.');
}

function arrangeMap() {
  const anchor = mapView.selected ?? mapper.current?.id;
  if (!anchor) { tell('Select a room (or walk somewhere) to arrange the map around it.'); return; }
  const n = mapper.arrange(anchor);
  mapView.center();
  tell(`Re-arranged ${n} connected room${n === 1 ? '' : 's'}. Undo (⌘Z) puts them back.`);
}

/**
 * Travel mode ("take me to …" in the Claude chat): ScottMud's own traveller takes you there, ships and
 * tickets included, and rings the arrival tone when you're there and travel mode is over (the
 * interruption chime if it stops short).
 */
let travelMode: { id: string; name: string } | null = null;
function travelModeEnded(arrived: boolean, why?: string) {
  const t = travelMode;
  if (!t) return;
  travelMode = null;
  if (arrived && mapper.current?.id === t.id) { tell(`Travel mode over: you're at ${t.name}.`); arrivedTone(); }
  else { tell(`Travel mode stopped before ${t.name}${why ? `: ${why}` : '.'}`); chime(); }
}

function takeMeTo(id: string): { ok: true; plan: string; zone?: string } | { ok: false; problem: string } {
  const room = mapper.data.rooms[id];
  if (!room) return { ok: false, problem: `No room "${id}" on the map.` };
  if (!connected) return { ok: false, problem: 'Scar isn\'t in the game (not connected or not logged in), so he can\'t be taken anywhere. Connect and log in first.' };
  if (mapper.current?.id === id) return { ok: false, problem: 'You are already there.' };
  if (yes(room, 'dangerous')) return { ok: false, problem: `You marked ${roomTitle(room)} as dangerous, so Claude won't take you there. Walk there yourself (double-click it) if you mean to.` };
  // Claude started this trip: never through a room marked dangerous
  const path = mapper.pathTo(id, true);
  const legs = path ? null : mapper.route(id, true);
  if (!path && !legs && (mapper.pathTo(id) || mapper.route(id))) return { ok: false, problem: `Every known way to ${roomTitle(room)} goes through a room you marked as dangerous. Walk there yourself (double-click it) if you mean to.` };
  if (!path && !legs) return { ok: false, problem: `No known way to ${roomTitle(room)}${room.zone !== mapper.current?.zone ? ` (in ${(mapper.zoneTitle(room.zone) || 'another zone')}; no ship we know of goes there from here)` : ''}.` };
  travelMode = { id, name: roomTitle(room).replace(/\.$/, '') };
  travelTo(room, true);
  if (!walk.active && !voyage) { travelMode = null; return { ok: false, problem: 'Couldn\'t start (not connected?).' }; }
  const plan = path ? describePath(path) : legs!.map(l => l.kind === 'walk' ? describePath(l.path) : `${l.cmd} → ${(mapper.zoneTitle(l.zone) || '?')}`).join(', ');
  return { ok: true, plan, zone: mapper.zoneTitle(room.zone) };
}

function travelTo(room: Room, safe = false) {
  const path = mapper.pathTo(room.id, safe);
  if (!path) {
    // another zone: by ship
    const legs = mapper.route(room.id, safe);
    if (!legs) { tell(`No known way to "${room.name}"${room.zone !== mapper.current?.zone ? ` (it's in ${(mapper.zoneTitle(room.zone) || 'another zone')}, and no known ship goes there from here)` : ''}.`); travelModeEnded(false, 'no known way'); return; }
    walk.stop(false);
    const plan = legs.map(l => l.kind === 'walk' ? describePath(l.path) : `${l.cmd} → ${(mapper.zoneTitle(l.zone) || '?')}`).join(', ');
    tell(`Travelling to ${room.name} (${(mapper.zoneTitle(room.zone) || 'another zone')}): ${plan}. Type anything or press Esc to stop.`);
    travelDest = room.id;
    startVoyage(room, safe);
    mapView?.draw();
    return;
  }
  if (!path.length) { tell('You are already there.'); return; }
  const cur = mapper.current;
  const risky = cur ? riskyStep(path) : null;
  tell(`Walking to ${room.name}: ${describePath(path)}${risky ? ` (note: ${risky})` : ''}`);
  walk.start(path, room.name, false, true);
  travelDest = room.id;
  mapView?.draw();
}

/** Warn when the only path uses an exit that refused us before. */
function riskyStep(path: string[]): string | null {
  let r = mapper.current;
  for (const step of path) {
    if (!r) return null;
    if (r.blocked?.[step]) return `${step} from ${r.name} refused you last time: ${r.blocked[step]}`;
    const to = r.exits[step];
    r = to ? mapper.data.rooms[to] : null;
  }
  return null;
}

const HELP = `Client commands:
  /connect [host port]   connect (default from Settings)
  /disconnect            close the connection
  /autologin [on|off]    log in by itself (on: log in by hand once to keep it, in the keychain)
  /goto <name|id>        walk to a mapped room
  /find <words>          search the whole map: names, descriptions, findings, write-ups, notes, game text
  /find unexplored       nearest rooms that haven't been described yet, and how to get there
  /stop                  stop an automatic walk
  /map undo              undo the last map change (also ⌘Z)
  /map arrange           tidy the layout of the connected area (also the Arrange button)
  /map here <id>         mark a room as your current location
  /map merge <id> [into] merge a duplicate room into another (default: current room into <id>)
  /map link <exit> <id>  set where an exit of the current room leads (/map unlink <exit>)
  /map unblock <exit>    forget that an exit refused you
  /map clear             erase the map
  /gmcp <Package> [json] send a GMCP message
  /log <note>            write a note into the session log
  /clear                 clear the output window
  /describe              Claude fully describes the room you're in (Claude tab)
  /flag <why> | off      mark the selected room as of interest (purple dot on the map)
  /picture               Gemini paints the room shown its own picture (Settings → Pictures); an area's comes when its last room is described
  /picture cleanup       delete pictures nothing shows any more (rooms gone, old views: one picture a room)
  /room repaint          paint the selected room's own picture (again, if it has one)
  /area [<name> | off]   which area the selected room is in; put the selected rooms (box-select several) in an area of that name; or take them out
  /discover              at a quest orb: Claude records every quest and hint, then looks for leads on the map
  /guildtax [pct|auto]   his guild's tax on experience: show it, give the rate, or let ScottMud measure it
  /quests                Claude picks the five quests we're best placed to solve; pick one for a hint where to start
  /fresh <thing>         examine something and record its Codex details afresh (otherwise the first record stands)
  /ask <question>        ask Claude anything, e.g. /ask where did we see a silver key?
  /claude stop|resume    stop Claude, or let it continue after a stop
Also: #3n2e speedwalks · ';' separates commands · numpad moves (8=n, 9=ne, 5=look, +/- = up/down)
Logged off: directions and room exits walk the map (nothing is sent), "look" shows the room; Scar is put back on connecting
      ⌘F search · PageUp/PageDown scroll · Esc jumps back to the bottom`;

function clientCommand(text: string): boolean {
  const [cmd, ...args] = text.trim().split(/\s+/);
  const rest = args.join(' ');
  switch (cmd.toLowerCase()) {
    case 'help': HELP.split('\n').forEach(l => output.system(l)); return true;
    case 'connect': connect(args[0], args[1] ? Number(args[1]) : undefined); return true;
    case 'disconnect': quitting(); mud.disconnect(); return true;
    case 'clear': output.clear(); return true;
    case 'fresh': {
      if (!rest) output.system('/fresh <thing or creature>: examine it and record its Codex details afresh.');
      else if (!connected) output.system('Connect to the game first.');
      else { const t = rest.replace(/\s+/g, ' ').toLowerCase(); freshAsked = { target: t, at: Date.now() }; sendCommand(`exa ${t}`); }
      return true;
    }
    case 'log': mud.logNote(rest); output.system('Noted in log.'); return true;
    case 'gmcp': {
      const [pkg, ...json] = args;
      let data: unknown;
      if (json.length) { try { data = JSON.parse(json.join(' ')); } catch { data = json.join(' '); } }
      mud.sendGmcp(pkg, data); return true;
    }
    case 'find': {
      if (rest === 'unexplored' || rest === 'undescribed') {
        const near = mapper.nearest(r => ['none', 'partial'].includes(exploreStatus(r)), 10);
        if (!near.length) output.system(mapper.current ? 'Every room you can reach on the map has been described.' : 'Your location is unknown — type look first.');
        else {
          output.system('Nearest rooms not yet described:');
          near.forEach(n => output.system(`  [${n.room.id}] ${n.room.name.slice(0, 50)} — ${describePath(n.path)}${exploreStatus(n.room) === 'partial' ? ' (partly)' : ''}`));
        }
        return true;
      }
      if (!rest) { output.system('Usage: /find <words>   (searches names, descriptions, findings, write-ups, notes and recorded game text; "exact phrase", -exclude)'); return true; }
      const hits = search.search(rest, 12);
      if (!hits.length) { output.system('Nothing on the map matches.'); return true; }
      const dist = mapper.distances();
      for (const h of hits) {
        const r = mapper.data.rooms[h.roomId];
        const d = dist.get(h.roomId);
        output.system(`  [${r.id}] ${r.name.slice(0, 60)}${d ? ` — ${d.length ? describePath(d) : 'here'}` : ''}`);
        for (const m of h.matches.slice(0, 2)) output.system(`      ${m.label}: ${m.snippet}`);
      }
      return true;
    }
    case 'goto': {
      const hits = mapper.findRooms(rest);
      const exact = hits.find(r => r.id === rest) ?? hits.find(r => r.name.toLowerCase() === rest.toLowerCase());
      const pick = exact ?? (hits.length === 1 ? hits[0] : null);
      if (pick) { travelMode = null; travelTo(pick); }
      else if (hits.length) { output.system('Several rooms match — use /goto <id>:'); hits.slice(0, 15).forEach(r => output.system(`  [${r.id}] ${r.name}`)); }
      else output.system('No matching room.');
      return true;
    }
    case 'stop': walk.stop(); return true;
    case 'flag': {
      const r = shownRoom();
      if (!r) output.system('No room selected.');
      else if (!rest) output.system(textOf(r, 'interest') ? `Flagged: ${textOf(r, 'interest')}   (/flag off removes it)` : 'Usage: /flag <why this room is interesting>   or /flag off');
      else if (/^(off|clear|none|remove)$/i.test(rest)) { mapper.setInterest(r.id, null); output.system('Flag removed.'); }
      else { mapper.setInterest(r.id, rest); output.system(`Flagged "${r.short || r.name.slice(0, 60)}": ${rest}`); }
      return true;
    }
    case 'area': {
      // (batch painting is gone: an area's one picture comes when its last room is described, or from the button on the picture)
      if (/^(?:paint|repaint)\b/i.test(rest)) { output.system('An area has one picture now: it\'s painted when the last of its rooms is described, or now with the landscape button on the picture. A room\'s own picture: /room repaint, or the paint button.'); return true; }
      // /area: which area this room is in; /area <name>: the selected rooms (box-select several) or this one go in it; /area off: out of any
      const ids = mapView?.multi.size ? [...mapView.multi] : (shownRoom() ? [shownRoom()!.id] : []);
      const r = ids.length ? mapper.data.rooms[ids[0]] : undefined;
      if (!r || !r.zone) { output.system('Select a room on the map first.'); return true; }
      try {
        if (!rest) { const a = mapper.areaOf(r); const inside = !r.areaId && a; output.system(a ? `${roomTitle(r)} is in ${a.name}${inside ? ` (inside ${mapper.zone(r.zone)?.name ?? 'a building'}, entered from it)` : ''}: ${mapper.areaRooms(a.id).length} rooms and ${mapper.areaSubmaps(a.id).length} buildings or caves${a.note ? `. ${a.note}` : ''}.` : `${roomTitle(r)} is in no area of ${mapper.zoneTitle(r.zone)}. /area <name> puts it in one.`); return true; }
        if (/^(?:off|none|clear|remove)$/i.test(rest)) { const n = mapper.leaveOutOfAreas(ids); output.system(`${n} room${n === 1 ? '' : 's'} taken out of ${n === 1 ? 'its area' : 'their areas'}.`); mapView?.draw(); return true; }
        const zone = r.zone;
        const inZone = ids.filter(id => mapper.data.rooms[id]?.zone === zone);
        const a = mapper.createArea(zone, rest);
        const n = mapper.assignArea(inZone, a.id);
        output.system(`${n} room${n === 1 ? '' : 's'} put in ${a.name} (${mapper.areaRooms(a.id).length} rooms in it now)${inZone.length < ids.length ? `; ${ids.length - inZone.length} in another zone left out` : ''}.`);
        mapView?.draw();
      } catch (e) { output.system(e instanceof Error ? e.message : String(e)); }
      return true;
    }
    case 'room': {
      // /room repaint: the selected room's own picture (painted again if it has one)
      if (!/^repaint$/i.test(rest)) { output.system('Usage: /room repaint   (paints the picture of the room you\'re in, or the one selected)'); return true; }
      const r = mapView?.selected && mapView.selected !== mapper.current?.id ? shownRoom() : mapper.current ?? shownRoom();
      if (!r) output.system('No room selected.');
      else if (pictures) { if (pictures.isOff(r)) void pictures.make(r); else { void pictures.make(r); output.system(`Painting "${r.short || r.name.slice(0, 60)}"… it shows once Scar has stood there a while.`); } }
      return true;
    }
    case 'assess_supplies': case 'assess': startAssessment(); return true;
    case 'grind': grindAsk(rest); return true;
    case 'guildtax': {
      if (!guildInfo) { output.system('Scar isn\'t in a guild that ScottMud knows of (it notices "You are now a member of …" when he joins).'); return true; }
      const v = rest.trim().replace(/%$/, '');
      if (/^(?:auto|measure|clear)$/i.test(v)) delete guildInfo.taxPct;
      else if (/^\d+(?:\.\d+)?$/.test(v) && Number(v) < 100) guildInfo.taxPct = Number(v);
      else if (v) { output.system('Usage: /guildtax <percent> (the rate, if you know it), or /guildtax auto (ScottMud measures it).'); return true; }
      if (v) { void mud.saveStore('guild', guildInfo); xpChanges++; }
      xpFitsNow(); const t = xpMeter?.tax;
      output.system(`${guildInfo.name} (joined ${guildInfo.joined.slice(0, 10)}): tax ${t?.pct == null ? 'not measured yet (it needs readings since he joined, of foes measured before)' : `${t.pct.toFixed(1)}%${t.given ? ' (as you gave it)' : ` measured, ±${(t.sd ?? 0).toFixed(1)} from ${t.readings} reading${t.readings === 1 ? '' : 's'}`}`}.`);
      return true;
    }
    case 'shoprun': case 'shop_run': shopRun(); return true;
    case 'sell': void sellRun(); return true;
    case 'catchup': void catchUp(); return true;
    case 'autologin': {
      const arg = (args[0] ?? '').toLowerCase();
      if (arg === 'on') void mud.autologinSet(true).then(() => output.system('Auto-login: log in by hand once (name, then password) and it\'s kept, encrypted in the macOS keychain; every connection after logs in by itself. Already logged in: it waits for the next login.'));
      else if (arg === 'off') void mud.autologinSet(false).then(() => output.system('Auto-login off: the saved login is forgotten.'));
      else void mud.autologinStatus().then(st => output.system(st.arming ? 'Auto-login: waiting for the next login typed by hand, to keep it.' : st.name ? `Auto-login is on: ${st.name} logs in by himself at each connection. "/autologin off" forgets it.` : 'Auto-login is off. "/autologin on", then log in by hand once, and it\'s kept (encrypted in the macOS keychain).'));
      return true;
    }
    case 'walk': setWalkMode(/^(?:on|)$/i.test(rest) ? (rest ? true : !walkMode.on) : false); return true;
    case 'picture': case 'pic': {
      if (/^(?:cleanup|clean|prune)$/i.test(rest)) {
        void pictures?.prune(desc => !!npcs?.all.some(n => n.descs.includes(desc) || n.name?.toLowerCase() === desc)).then(n => output.system(n ? `${n} picture${n === 1 ? '' : 's'} nothing shows any more deleted from disk.` : 'No unused pictures.'));
        return true;
      }
      if (/^(?:missing|catch ?up|all|repaint|area)\b/i.test(rest)) { output.system('Rooms are painted one at a time, only when you ask: /picture (or /room repaint) for the room shown. An area\'s picture comes when its last room is described, or from the landscape button.'); return true; }
      const r = shownRoom();
      if (!r) output.system('No room to paint yet.');
      else if (pictures) { if (pictures.isOff(r)) void pictures.make(r); else { void pictures.make(r); output.system(`Painting "${r.short || r.name.slice(0, 60)}"… it shows once Scar has stood there a while.`); } }
      return true;
    }
    case 'describe': case 'discover': {
      const job = cmd.toLowerCase() === 'describe' ? 'describe' : 'quests';
      claudePanel.ask(BUILTIN_PROMPTS[job], job);
      return true;
    }
    case 'ask':
      if (!rest) output.system('Usage: /ask <question>   e.g. /ask what is left to explore near here?');
      else claudePanel.ask(rest);
      return true;
    case 'claude': {
      if (args[0] === 'resume') agent.resume();
      else if (args[0] === 'stop') { askResolve?.('skip'); agent.pause('you typed /claude stop.'); }
      else output.system(`Claude is ${agent.status.state}${agent.status.reason ? ` (${agent.status.reason})` : ''}. Use /claude stop or /claude resume.`);
      return true;
    }
    case 'map': {
      const cur: Room | null | undefined = mapper.current;
      const need = () => { if (!cur) output.system('Your current location is unknown — select a room and click Here first.'); return !!cur; };
      switch (args[0]) {
        case 'clear': if (confirm('Erase the whole map? Undo (⌘Z) brings it back until you reload ScottMud; after that it is gone for good.')) mapper.clear(); break;
        case 'arrange': arrangeMap(); break;
        case 'undo': output.system(undoMap()); break;
        case 'here': if (!args[1] || !mapper.data.rooms[args[1]]) output.system('Usage: /map here <id>'); else mapper.setCurrent(args[1]); break;
        case 'merge': {
          const [from, into] = args[2] ? [args[1], args[2]] : [cur?.id, args[1]];
          if (from && into && mapper.data.rooms[from] && mapper.data.rooms[into]) { quests.remapRoom(from, into, mapper.data.rooms[into].name); library.remapRoom(from, into, mapper.data.rooms[into].name); links.remapRoom(from, into); }
          output.system(from && into && mapper.merge(from, into) ? `Merged ${from} into ${into}.` : 'Usage: /map merge <duplicate-id> <real-id>  (or /map merge <real-id> to merge your current room into it)');
          break;
        }
        case 'link': if (need()) output.system(args[1] && args[2] && mapper.link(cur!.id, args[1], args[2]) ? `Linked ${args[1]} → ${args[2]}.` : 'Usage: /map link <exit> <room-id>'); break;
        case 'unlink': if (need()) output.system(args[1] && mapper.link(cur!.id, args[1], null) ? `Unlinked ${args[1]}.` : 'Usage: /map unlink <exit>'); break;
        case 'unblock': if (need()) output.system(args[1] && mapper.unblock(cur!.id, args[1]) ? `${args[1]} is no longer marked as refused.` : `No refused exit "${args[1] ?? ''}" here.`); break;
        default: output.system('Usage: /map undo | arrange | here <id> | merge <id> [into] | link <exit> <id> | unlink <exit> | unblock <exit> | clear');
      }
      return true;
    }
    default: return false; // not a client command: send as-is
  }
}

// ------------------------------------------------------------------ connection
function connect(host?: string, port?: number) {
  ansi.reset();
  buffer = '';
  mud.connect(host ?? settings.host, port ?? settings.port);
}

function setStatus(isConnected: boolean, message: string) {
  // back in the game: Scar is where he really was, not where the offline walk left the map
  if (isConnected && !connected && offline.realId) { if (mapper.data.rooms[offline.realId]) mapper.data.currentId = offline.realId; offline.realId = null; localStorage.removeItem('offlineRealId'); mapView?.draw(); renderRoom(); }
  if (!isConnected && connected && Date.now() - quitAskedAt < 120_000) { quitAskedAt = 0; maintainAfterQuit = true; }
  if (isConnected && !connected && !/still connected after reload/i.test(message)) { inGame = false; recovering = false; equipAtLogin = (supplies?.data.carried ?? []).filter(c => /^(?:worn|wielded)$/i.test(c.category)).map(c => ({ name: c.name, wield: /^wielded$/i.test(c.category) })); }
  if (!isConnected) { editor.reset(); sessionStorage.removeItem(EDITOR_KEY); inGame = false; heldSends.length = 0; window.clearTimeout(loginT); }
  if (isConnected && !connected) steedLinkAt = Date.now();
  if (connected && !isConnected && supplies?.data.steed) steedSet(steedWatchClosed(steedWatch, mapper.current?.id));
  // (the window closed while he was in the saddle: no word of the link closing reached it, so it's told at the next login,
  // before the map moves on from the room he quit in; 2026-12-31)
  if (isConnected && !connected && !/still connected after reload/i.test(message) && supplies?.data.steed) steedSet(steedWatchClosed(steedWatch, mapper.current?.id));
  connected = isConnected;
  spellbookView?.render();
  $('status').textContent = message; // (never shown: the button says which, the game's output has the words; kept for whoever reads them)
  window.setTimeout(renderClaudeControl, 0);
  window.setTimeout(renderHerbs, 0); // (its buttons work only in the game)
  const b = $('btn-connect');
  b.textContent = isConnected ? 'Disconnect' : 'Connect';
  b.classList.toggle('primary', !isConnected);
  if (!isConnected) encounter.end(); // (out of the game: in no fight)
  renderCombatHalo();
  if (!isConnected) { setSecret(false); mapper.gmcpAvailable = false; mapper.gmcpRooms = false; mapper.clearPendingMoves(); mapper.forgetAct(); walk.stop(false); } // (cut off: nothing sent before it took him anywhere)
}

function setSecret(on: boolean) {
  serverEchoes = on;
  const input = $<HTMLInputElement>('input');
  input.classList.toggle('secret', on);
  input.placeholder = on ? 'Password (hidden)…' : '';
  if (on) input.value = '';
}

function onEvent(ev: TelnetEvent) {
  switch (ev.type) {
    case 'status': if (/still connected after reload/.test(ev.message)) { replayingUntil = Date.now() + 3000; if (sessionStorage.getItem(EDITOR_KEY)) editor.open = true; } setStatus(ev.connected, ev.message); output.system(ev.message); break;
    case 'text': onText(ev.text); break;
    case 'prompt': onPrompt(); break;
    case 'echo': setSecret(ev.serverEchoes); break;
    case 'note': output.system(ev.message); break;
    case 'gmcpEnabled': mapper.gmcpAvailable = true; break;
    case 'gmcp': onGmcp(ev.pkg, ev.data); break;
    case 'latency': latencyView?.latency(ev.sample, ev.sentAt); break;
    case 'ping': latencyView?.ping({ at: ev.at, ms: ev.ms }); break;
  }
}

/**
 * A command the session being replayed sent (REPLAY.md): noted exactly as one typed is (the tail of sendCommand),
 * so its reply is read the way a typed command's is, and nothing goes to the game.
 */
function replaySent(cmd: string) {
  if (serverEchoes || cmd === '********') return; // (a password: never logged, nothing to note)
  if (/^\s*quit\s*$/i.test(cmd)) quitting();
  if (promptWaiting()) onPrompt();
  const id = mapper.noteCommand(cmd);
  if (id >= 0) { playerSent.set(id, mapper.current?.id ?? ''); transcriber.sent(id, cmd, 'player', mapper.current, Object.keys(mapper.current?.exits ?? {})); }
  notePlay({ cmd });
}
/**
 * The replay (REPLAY.md): each session's events, as the main process read them back from its logs, through the
 * same handlers as the game's output, with the clock at each one's time. Then the measured stores are saved, once.
 */
async function runReplay() {
  const failed: string[] = [];
  let sessions = 0, events = 0;
  /** Where the time went (ms): the timers falling due, and each kind of event. In the report. */
  const spent: Record<string, number> = { timers: 0 };
  if (combatLog) combatLog.limitedNote = 'replayed from a session log: times between health readings are estimated';
  for (const o of consoles.all()) o.silent = true; if (mapView) mapView.silent = true; // (nothing is shown or drawn: only the stores matter)
  for (;;) {
    const s = await window.mud.replayNext();
    if (!s) break;
    sessions++;
    $('status').textContent = `Replay ${s.index}/${s.total}: ${s.stamp}`;
    jumpTo(s.start);
    try {
      onEvent({ type: 'status', connected: true, message: `Replay: session ${s.stamp}` });
      let n = 0;
      for (const e of s.events) {
        const t0 = performance.now();
        advanceTo(e.t);
        const t1 = performance.now();
        if (e.ev.type === 'sent') replaySent(e.ev.line); else onEvent(e.ev);
        const t2 = performance.now();
        spent.timers += t1 - t0; spent[e.ev.type] = (spent[e.ev.type] ?? 0) + (t2 - t1);
        events++;
        if (++n % 200 === 0) await Promise.resolve(); // (what the handlers left to finish gets its turn)
      }
      advanceTo((s.events.at(-1)?.t ?? s.start) + 120_000); // (what was waiting on a timer: settled before the next)
      onEvent({ type: 'status', connected: false, message: 'Replay: session over' });
      // (what each start of ScottMud does: fights filed under a bare description go to the entry it has since got)
      combatLog?.flush();
      combatLog?.resolveFoes(desc => { const n = npcs!.find(desc); return n ? npcs!.kindKey(n) : undefined; });
      advanceTo((s.events.at(-1)?.t ?? s.start) + 180_000);
    } catch (err) {
      failed.push(`${s.stamp}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
    }
    await new Promise<void>(r => queueMicrotask(r));
  }
  combatLog?.flush(); // (a fight still open at the end: filed)
  const save = window.mud.saveStore;
  if (combatLog) await save('fights', combatLog.data);
  if (npcs) await save('npc-codex', npcs.data);
  if (equipment) await save('equipment', equipment.data);
  if (xpMeter) await save('xp', xpMeter.data);
  await save('players', players.data);
  await window.mud.replayFinish({
    sessions, events, failed, spentMs: Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v)])),
    fights: combatLog?.data.fights.length ?? 0,
    foes: new Set((combatLog?.data.fights ?? []).map(r => r.foe)).size,
    foesUnfiled: new Set((combatLog?.data.fights ?? []).map(r => r.foe).filter(f => !npcs?.get(f) && !npcs?.templates[f])).size,
    npcs: npcs?.all.length ?? 0, templates: Object.keys(npcs?.templates ?? {}).length,
    objects: equipment?.data.items?.length ?? 0,
    players: players.data.people.length,
    xpSessions: xpMeter?.data.sessions.length ?? 0,
  });
}

/** The unfinished line on screen is a whole prompt ("> "). */
const promptWaiting = () => !!buffer && new RegExp(settings.mapper.promptRegex + '\\s*$').test(stripAnsi(buffer));

function onGmcp(pkg: string, data: unknown) {
  // With another command already waiting, Genesis ends a reply with "> " and no GA after it, and the next one's room
  // follows at once (96 of the 99 steps typed ahead on 2026-12-28; never a GA later). The prompt closes the reply before
  // it: left open, the room was put down to the command before its own, and every step after it was a room out.
  if (promptWaiting()) onPrompt();
  gmcpLatest.set(pkg, data);
  const p = pkg.toLowerCase();
  // only the vitals get bars; Char.Status (strength, wisdom, race, mail…) is still kept for Claude
  if (p === 'char.team') { team.gmcp(data); encounterView?.render(); }
  if (p === 'char.vitals') {
    { const h = (data as Record<string, unknown>)?.health; if (typeof h === 'string') { scarHealth.confirm(h); combatLog?.myHealth(h, Date.now(), scarRegenPct()); } }
    vitals.feedGmcp(data);
    { const ix = (data as Record<string, unknown>)?.intoxication; if (typeof ix === 'string') intoxChanged(ix); } // (after: the bottle's mark reads the new word)
    // quest experience since login went up: a quest was solved (it's also sent, as "no measurable",
    // at login and after death)
    const pq = (data as Record<string, unknown>)?.progress_quest;
    if (typeof pq === 'string' && pq !== 'no measurable' && Date.now() - lastLoginAt > 15_000) questSolved(pq);
    const pg = (data as Record<string, unknown>)?.progress;
    if (typeof pg === 'string') xpMeter?.progress(pg);
  } else if (p === 'char.login') {
    lastLoginAt = Date.now();
    effects.loggedIn(); // (nothing from before the login is known to be on: the look at himself that follows says)
    // (a new login: his focus from before isn't known to be there)
    if (focus !== 'unknown') { focusOnAt = 0; setFocus('unknown'); }
    // (the name typed at the login prompt, then Scar where he logs in: not a portal; and any it was taken for, gone)
    mapper.forgetAct();
    mapper.loggedIn();
    const who = (data as { name?: string } | null)?.name;
    if (who) { const n = mapper.dropPortal(who); if (n) tell(`Map: "${who}" (the name typed to log in) had been taken for a portal in ${n} room${n === 1 ? '' : 's'}: removed.`); }
    // the supply check only on a real login: not the session replayed after ScottMud reloads, not a
    // reconnect from linkdead ("You were linkdead … instantly connecting")
    if (Date.now() < replayingUntil) return;
    window.setTimeout(() => xpStatsCheck(false), 8000);
    window.setTimeout(() => selfExamDue(true), 15000);
    window.setTimeout(() => {
      if (Date.now() - linkdeadAt < 20_000) return;
      loginCheck = true; checkStartedAt = Date.now(); quietly('i', () => {});
      quietly('date', reply => { kaladStarted(reply); const b = bootOf(reply); if (b) { if (b !== gameBoot) shopSeen = null; gameBoot = b; localStorage.setItem('gameBoot', b); } }); // (when the game last started: what's kept of its menus and signs is from then, discovery.ts)
    }, 5000);
  }
  else if (p === 'char.status') {
    data = ownStatus(data);
    growth?.onStatus(data);
    stats?.status(data);
    character?.status(data);
    // Scar's stat words: a change is a step of growth, which old strength readings allow for
    if (npcs && data && typeof data === 'object') {
      const { up, down } = npcs.scarStatus(data as Record<string, unknown>);
      if (up.length) tell(`Scar grew (${up.join(', ')}): strength readings of foes are adjusted for it.`);
      if (down.length) tell(`Scar shrank (${down.join(', ')}): his death took experience, and strength readings of foes are adjusted for it (they look that much harder).`);
      if (up.length || down.length) renderHere();
    }
  }
  else if (p === 'room.map' && data && typeof data === 'object') mapper.gmcpRoomMap(data as Record<string, unknown>);
  else if (p === 'room.info' && data && typeof data === 'object') mapper.gmcpRoomInfo(data as Record<string, unknown>);
}

// ------------------------------------------------------------------ map persistence & room panel
let saveTimer: number | undefined;
let unsavedSince = 0;
/**
 * Handing the map over to be saved stops the window for 170 ms (it's 12 MB): a second after every step he paused on, as
 * it was. Saved once he has stood still a few seconds, or half a minute after it changed whatever he's doing (and on
 * closing the window: beforeunload).
 */
function saveMapSoon() {
  unsavedSince ||= Date.now();
  window.clearTimeout(saveTimer);
  const go = () => {
    if (stillIn(4000) > 0 && Date.now() - unsavedSince < 30_000) { saveTimer = window.setTimeout(go, 1000); return; }
    unsavedSince = 0;
    void mud.saveMap(mapper.data);
  };
  saveTimer = window.setTimeout(go, 1000);
}
let lastCurrent: string | null | undefined;
function mapChanged() {
  territories.clear();
  search?.invalidate();
  renderQuestPanel();
  correlator?.invalidate();
  // When Scar moves, the panel (picture, description, …) follows the new room, even if another room was clicked earlier.
  const cur = mapper.current?.id ?? null;
  if (lastCurrent !== undefined && cur !== lastCurrent && mapView && !mapView.multi.size) mapView.selected = null;
  if (lastCurrent !== undefined && cur !== lastCurrent && mapper.current) {
    // (left the room: fled, or walked off after the fight; the foes that don't follow stop fighting him, cbase.c. Not
    // when they clung on as he left: they came along and the fight goes on)
    if (Date.now() - encounter.draggedAt > 5000) encounter.end();
    lampOnArrival(mapper.current);
    const was = lastCurrent ? mapper.data.rooms[lastCurrent] : undefined, now = mapper.current;
    if (was && was.zone === now.zone && (was.x !== now.x || was.y !== now.y)) lastMove = { dx: now.x - was.x, dy: now.y - was.y };
  }
  lastCurrent = cur;
  mapView?.draw();
  renderRoom();
  saveMapSoon();
}

/** Show a thing a connection points at: a room on the map, a quest, a book passage, the open questions. */
function openRef(ref: string) {
  const id = refId(ref);
  const show = (x: string) => openPop(x.replace(/-dlg$/, '') as PopName, x);
  switch (refKind(ref)) {
    case 'room': if (roomDetails?.isOpen) roomDetails.open(id); showRoomOnMap(id); break;
    case 'quest': show('quests-dlg'); questView.reveal(id); break;
    case 'book': show('library-dlg'); libraryView?.reveal(id); break;
    case 'passage': { const [b, n] = id.split('#'); show('library-dlg'); libraryView?.reveal(b, Number(n)); break; }
    case 'question': show('connections-dlg'); renderConnections(); break;
    case 'name': {
      const n = correlator.name(id);
      tell(`"${n.name}" is mentioned in: ${n.mentions.map(m => m.title).join('; ') || 'nothing yet'}.`);
      break;
    }
  }
}

function renderConnections() {
  const n = connView?.pending() ?? 0;
  // (no Connections button any more: Claude settles connections itself; the window still opens from a question link)
  const b = document.getElementById('btn-connections');
  if (b) { b.textContent = n ? `Connections (${n})` : 'Connections'; b.classList.toggle('has-pending', n > 0); }
  if (isOpen('connections')) connView?.renderInbox($('connections-dlg-body'));
}

function linksChanged() {
  correlator?.invalidate();
  renderConnections();
  questView?.render();
  libraryView?.render();
  roomDetails?.refresh();
  window.clearTimeout(linksSaveTimer);
  linksSaveTimer = window.setTimeout(() => mud.saveStore('links', links.data), 500);
}

/** One player's Codex entry, and one guild's, each in a card over the main window: the entry alone, like an NPC's. */
let playerCard: PlayersView | undefined, guildCard: GuildsView | undefined, guildsView: GuildsView | undefined, guilds: Guilds | undefined;
const cardDlg = (k: 'player' | 'guild') => document.getElementById(`${k}-dlg`) as HTMLDialogElement | null;
const cardOpen = (k: 'player' | 'guild') => !!cardDlg(k)?.open;
/** (the one asked for last on top: a guild from a player's card, a member from a guild's) */
function showCard(k: 'player' | 'guild') { const d = cardDlg(k); if (!d) return; if (d.open) d.close(); d.showModal(); d.scrollTop = 0; }
function showPlayer(id: string) { playerCard?.reveal(id); showCard('player'); }
function showGuild(id: string) { guildCard?.reveal(id); showCard('guild'); }
let guildsSaveTimer: number | undefined;
function guildsChanged() {
  if (guildsView && isOpen('guilds')) guildsView.render();
  if (cardOpen('guild')) guildCard?.render();
  if (cardOpen('player')) playerCard?.render();
  if (REPLAY) return;
  window.clearTimeout(guildsSaveTimer);
  guildsSaveTimer = window.setTimeout(() => { if (guilds) void mud.saveStore('guilds', guilds.data); }, 1000);
}
function playersChanged() {
  playerLinker.dirty();
  if (playersView && isOpen('players')) playersView.render();
  if (cardOpen('player')) playerCard?.render();
  whoView?.render();
  if (npcsView && isOpen('npcs')) npcsView.render();
  window.clearTimeout(playersSaveTimer);
  playersSaveTimer = window.setTimeout(() => mud.saveStore('players', players.data), 500);
}

/**
 * Examining players you meet: someone tracked who has never been examined (the first look stands), still in
 * the room after a moment, while you aren't walking and Claude isn't running (its replies would mix).
 */
const lastAutoExa = new Map<string, number>();
let autoExaTimer: number | undefined;
function maybeExamine(p: Person, how: string) {
  if (!$<HTMLInputElement>('players-autoexa').checked || how === 'left' || how === 'examined' || how === 'talked' || how === 'who') return;
  if (p.looks.length) return;
  if (Date.now() - (lastAutoExa.get(p.id) ?? 0) < 30 * 60_000) return;
  const room = mapper.current?.id;
  window.clearTimeout(autoExaTimer);
  autoExaTimer = window.setTimeout(() => {
    if (!connected || mapper.current?.id !== room || walk.active || walk.queue.length || voyage || claudeBusy() || serverEchoes) return;
    if ($<HTMLInputElement>('input').value.trim()) return; // you're typing
    const last = p.sightings.at(-1);
    if (last?.how === 'left' && last.roomId === room) return;
    // "exa volin", or "exa second half-elf" (the race, by its place among those here) for someone not introduced
    const target = p.name ? p.name.toLowerCase() : p.descs[0] ? npcWord(p.descs[0].toLowerCase()) : undefined;
    if (!target) return;
    lastAutoExa.set(p.id, Date.now());
    tell(`(Codex: examining ${players.label(p)})`);
    sendCommand(`exa ${target}`, true);
  }, 1500);
}

/** Examining someone, or reading something that names a player: into the dossier. */
function dossierFromReply(e: TranscriptEntry) {
  if (!players) return;
  const where = mapper.data.rooms[e.roomId];
  dossierFromCommand(players, e.cmd, e.reply, e.roomId, e.by === 'claude' ? 'claude' : 'player', where ? where.name : e.roomName);
  npcFromReply(e.cmd, e.reply, e.roomId);
  if (/^who\s+-?f$/i.test(e.cmd.trim())) whoReply(e.reply);
  spellsFromReply(e.cmd, e.reply);
  objectFromExamine(e);
  describeFollow(e);
  equipFromReply(e.cmd, e.reply);
}

/**
 * A "compare stats with" reply, filed on the right NPC. The reply names it the way the room does ("The rumpled
 * cold-eyed male dwarf is stronger than you"), which its examine may not ("a rumpled cold-eyed off-duty dwarf"):
 * the NPC with that name; else the one just examined here (and that name joins its descriptions, so the room's
 * card finds it); else one here the name's words fit. Never just whichever NPC anywhere the typed word fits.
 */
let lastExamined: { id: string; roomId?: string; at: number } | null = null;
/**
 * Each one in the room sized up on its own, once Scar stops there. Copies of one kind can roll different stats
 * (Westfold's orcs: most weaker than Scar, some stronger, with nothing in their looks to tell), so the meter on a card
 * goes by that very one's "compare stats with", not by the last of its kind sized up anywhere. Two with the same
 * description are told apart by ordinal ("compare stats with second brutal orc": the game's parser counts
 * them in the room's order; confirmed live, "kill second orc" attacked the second). An ordinal is a place in that
 * order, not a name: when the room's living change, readings of a description that has more than one copy are dropped
 * (and taken again while he stays). Until a copy is sized up, its card shows how its kind's copies have varied.
 */
/** The words that pick this copy out of the room's living (pickword.ts). */
const sizeUpWord = (desc: string, k: number, counts: Map<string, number>) => pickWord(desc, k, counts, creatureNouns);
/**
 * The room's things and living as its listing gave them, in order, for "thing" ordinals (pickword.ts thingWord); null
 * when the living have changed since (one killed: the count isn't the listing's any more), or the record is loose (a
 * ship came or went: whether it's in this room or another, the line doesn't say).
 */
function thingStack(roomId: string): StackPart[] | null {
  const seen = lastContents.get(roomId);
  if (!seen || seen.loose) return null;
  const living = seen.living ?? [];
  const stack = seen.parts.map(p => { const c = counted(p); return { desc: c.desc, n: c.n, living: living.includes(c.desc) && !/\bcorpses?\b/i.test(p) }; });
  const now = livingCounts(roomId), listed = new Map<string, number>();
  for (const p of stack) if (p.living) listed.set(p.desc, (listed.get(p.desc) ?? 0) + p.n);
  if (now.size !== listed.size || [...now].some(([d, n]) => listed.get(d) !== n)) return null;
  return stack;
}
const stackSig = (stack: StackPart[]) => stack.map(p => `${p.desc}×${p.n}${p.living ? '·' : ''}`).join('|');
/**
 * Where the living are in the room's count (pickword.ts ThingOrder), while the room stays as recorded: sure once a
 * compare's reply named whom it sized up; null when neither order fits what the replies said (by words then).
 */
const thingLearnt = new Map<string, { sig: string; order: ThingOrder | null; sure: boolean; ruled: ThingOrder[] }>();
function thingBase(roomId: string, stack: StackPart[]): { order: ThingOrder | null; sure: boolean; ruled: ThingOrder[] } {
  const l = thingLearnt.get(roomId);
  return l && l.sig === stackSig(stack) ? l : { order: 'listed', sure: false, ruled: [] };
}
/** The living description a compare's reply is about, among the room's. */
function comparedIn(stack: StackPart[], reply: string): string | null {
  return stack.find(p => p.living && isCompared(reply, p.desc))?.desc ?? null;
}
/** Who place n of the room's count is, as far as it's known (null: a thing, or not known). */
const thingAtNow = (roomId: string, stack: StackPart[], n: number) => { const o = thingBase(roomId, stack).order; return o ? livingAt(stack, n, o) : null; };
/** A compare sent to place n of the room's count answered: what's learnt of where the living are, and whom it named. */
function learnThing(roomId: string, stack: StackPart[], n: number, reply: string): string | null {
  const named = comparedIn(stack, reply), sig = stackSig(stack);
  if (named) { const o = orderFrom(stack, n, named); thingLearnt.set(roomId, { sig, order: o, sure: o !== null, ruled: [] }); }
  else if (/only compare your stats to those of another living/i.test(reply)) {
    // (a thing, not someone: every order that put someone there is wrong; the next one left, if any)
    const b = thingBase(roomId, stack);
    if (b.sure) thingLearnt.set(roomId, { sig, order: null, sure: false, ruled: [...THING_ORDERS] });
    else {
      const ruled = [...new Set([...b.ruled, ...THING_ORDERS.filter(o => livingAt(stack, n, o) !== null)])];
      thingLearnt.set(roomId, { sig, order: THING_ORDERS.find(o => !ruled.includes(o)) ?? null, sure: false, ruled });
    }
  }
  return named;
}
/**
 * The words that pick this copy for kill: "third thing" once a compare here has said where the living start (a guess
 * never aims an attack), else its own words (pickword.ts). kill counts the room's contents (cmd/live/social.c), the
 * same as compare does before Scar's own things.
 */
function mobWord(roomId: string | undefined, desc: string, k: number): string {
  const here = roomId ? livingCounts(roomId) : undefined;
  const stack = roomId ? thingStack(roomId) : null;
  if (roomId && stack) { const b = thingBase(roomId, stack); const w = b.sure && b.order ? thingWord(stack, desc, k, b.order) : null; if (w) return w; }
  return here?.has(desc) ? sizeUpWord(desc, Math.min(k, here.get(desc)!), here) : npcWord(desc);
}
/**
 * An attack on one of the room's living, by the words that pick it. When others here answer to the same noun, the
 * ordinal is checked first: a compare names whom it points at; if that isn't the one meant, the others are tried, and if
 * none is, nobody is attacked. ("thing" ordinals are used only once a compare here has confirmed the count: mobWord.)
 */
async function attackMob(desc: string, copy: number | undefined, send: (word: string) => void) {
  const roomId = mapper.current?.id, word = mobWord(roomId, desc, copy ?? 1);
  const o = splitOrdinal(word), here = roomId ? livingCounts(roomId) : new Map<string, number>();
  if (!o || o.rest === 'thing' || here.size < 2) { send(word); return; }
  const names = [...here.keys()].sort((a, b) => b.length - a.length);
  const isIt = async (w: string) => { const r = (await quietStep(`compare stats with ${w}`)); return names.find(d => isCompared(r, d)); };
  const total = [...here].filter(([d]) => creatureNouns(d).includes(o.rest)).reduce((t, [, n]) => t + n, 0);
  const others = Array.from({ length: Math.min(total, 6) }, (_, i) => i + 1).filter(n => n !== o.n);
  for (const n of [o.n, ...others]) {
    const w = nth(n, o.rest);
    if (!w) break;
    const who = await isIt(w);
    if (!connected || mapper.current?.id !== roomId) return; // (he's gone on)
    if (who === desc) { send(w); return; }
  }
  tell(`No attack: ScottMud couldn't tell which "${o.rest}" here is the ${desc}.`);
}
/**
 * The copies sized up in the room he's in: each one's own stats (foeStats: its reply against his stats then), or,
 * with his own not known, the reply's words as said (rank0).
 */
const sizedHere = { roomId: '', roster: '', tried: new Set<string>(), copies: new Map<string, { stats: StatBands | null; rank0: number; text: string; of: number; id?: string }>() };
/** A foe's own stats taken before its fight began (alone of its description in the room): for that fight, when it starts. */
const foeRank = new Map<string, { stats: StatBands; roomId?: string; at: number }>();
function foeRankFor(desc: string): StatBands | undefined {
  const r = foeRank.get(desc);
  return r && r.roomId === mapper.current?.id && Date.now() - r.at < 5 * 60_000 ? r.stats : undefined;
}
/** The living in a room, by description, and how many of each (in the game's order). */
function livingCounts(roomId: string): Map<string, number> {
  const seen = lastContents.get(roomId), out = new Map<string, number>();
  if (!seen) return out;
  const living = seen.living ?? [];
  for (const p of seen.parts) { if (/\bcorpses?\b/i.test(p)) continue; const c = counted(p); if (living.includes(c.desc)) out.set(c.desc, (out.get(c.desc) ?? 0) + c.n); }
  // (one he's killed since the room was last looked at isn't there any more: "Two nasty orcs" with one dead is one)
  const since = Date.parse(seen.at);
  for (const f of fallen) {
    if (f.roomId !== roomId || !(f.at > since)) continue;
    const k = [...out.keys()].find(d => sameMob(d, f.desc));
    if (k) { const n = out.get(k)! - 1; if (n > 0) out.set(k, n); else out.delete(k); }
  }
  return out;
}
/** The mobs he's killed and where (newest last): taken off a room's count until it's next looked at. */
const fallen: { roomId: string; desc: string; at: number }[] = [];
function rosterSync(roomId: string, counts: Map<string, number>) {
  const sig = [...counts].map(([d, k]) => `${d}×${k}`).sort().join('|');
  if (sizedHere.roomId !== roomId) { sizedHere.roomId = roomId; sizedHere.roster = sig; sizedHere.copies.clear(); sizedHere.tried.clear(); return; }
  if (sizedHere.roster === sig) return;
  sizedHere.roster = sig;
  sizedHere.tried.clear(); // (someone came or went: worth one more try each)
  // (one of a description, then and now: still that one; two or more: the ordinals may point elsewhere now)
  for (const [key, v] of [...sizedHere.copies]) { const desc = key.replace(/#\d+$/, ''); if (v.of > 1 || (counts.get(desc) ?? 0) !== 1) sizedHere.copies.delete(key); }
}
/** A copy's reading here, if it's been taken since the room last changed. */
function copyRank(roomId: string, desc: string, k: number): number | undefined {
  const c = sizedHere.roomId === roomId ? sizedHere.copies.get(`${desc}#${k}`) : undefined;
  if (!c) return undefined;
  if (!c.stats) return c.rank0;
  // (the reading picks its class; what's compared is that class's stats, from all its readings: steadier than one)
  const n = c.id ? npcs?.get(c.id) : undefined, cls = classOf(c.stats);
  const kept = n && cls !== null ? npcs!.stats(n, cls) : null;
  return rankOf(kept ?? c.stats, scarStatsNow()) ?? c.rank0;
}
/** A copy's class here (its title by size), if it's been sized up since the room last changed. */
function copyClass(roomId: string, desc: string, k: number): number | null {
  const c = sizedHere.roomId === roomId ? sizedHere.copies.get(`${desc}#${k}`) : undefined;
  return classOf(c?.stats);
}
let sizeUpT = 0, sizingUp = false;
/** The start of the game in which each kind of creature was last sized up (discovery.ts): a steady kind is sized up once per start. */
const sizedBoot: Record<string, string> = (() => { try { return JSON.parse(localStorage.getItem('sizedBoot') ?? '{}'); } catch { return {}; } })();
function sizedNow(id: string | undefined) { if (!id) return; sizedBoot[id] = gameBoot ?? ''; localStorage.setItem('sizedBoot', JSON.stringify(sizedBoot)); }
/**
 * Whether the one here needs no sizing up now: the very one read in this room before (discovery.ts sameOne), whose reading
 * stands; or of a steady kind sized up since the game last started, whose stats are the Codex's.
 */
function sizeKept(n: import('./npcs').Npc | undefined, roomId: string, of: number): StatBands | null {
  if (!n || !npcs) return null;
  if (of === 1) {
    const as = n.appraisals ?? [], killedAt = Math.max(0, ...n.fights.filter(f => f.outcome === 'won' && f.roomId === roomId).map(f => Date.parse(f.at) + (f.ms ?? 0)), ...fallen.filter(f => f.roomId === roomId && npcs!.find(f.desc) === n).map(f => f.at));
    const i = sameOne(as.map(a => ({ at: a.at, roomId: a.roomId, boot: a.boot, alone: a.alone, cls: classOf(a.stats) })), { roomId, boot: bootKnown(), resident: !!n.name && n.places.length === 1, killedAt });
    if (i >= 0) return as[i].stats!;
  }
  const kind = sizingKind((n.appraisals ?? []).filter(a => a.stats).map(a => classOf(a.stats)));
  const kept = sizedBoot[n.id] !== undefined ? { boot: sizedBoot[n.id] } : undefined;
  return kind === 'stable' && !askDue({ cmd: n.id, kind }, kept, gameBoot, false) ? npcs.stats(n) : null;
}
function sizeUpSoon() {
  if (REPLAY || !connected || !npcs) return;
  window.clearTimeout(sizeUpT);
  // (as soon as he's in: not on a walk through, sizeUpRoom)
  sizeUpT = window.setTimeout(sizeUpRoom, 300);
}
/**
 * The room's one "Sizing up X, Y, and Z" fold: every sizing up here, on walking in, when a fight starts (compareFoe)
 * and Codex maintenance's again, goes under it while he stays in the room; a new name added to its caption.
 */
let roomSizing: { roomId: string; names: string[]; fold: ReturnType<Output['fold']> } | null = null;
const sizingCaption = (names: string[]) => `Sizing up ${names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`}`;
function sizingFold(names: string[]): ReturnType<Output['fold']> {
  const roomId = mapper.current?.id ?? '';
  if (roomSizing?.roomId === roomId) {
    const had = roomSizing.names.map(n => ungender(n.toLowerCase()));
    for (const n of names) if (!had.some(h => h === ungender(n.toLowerCase()) || h.endsWith(` ${ungender(n.toLowerCase())}`))) roomSizing.names.push(n);
    roomSizing.fold.title(sizingCaption(roomSizing.names));
    return roomSizing.fold;
  }
  roomSizing = { roomId, names: [...names], fold: gagFold(sizingCaption(names)) };
  return roomSizing.fold;
}
/** A command ScottMud sends by itself on walking in: counted against the visit (discovery.ts). */
function visitAsk(cmd: string, done: (reply: string) => void, mine: boolean, fold?: Parameters<typeof quietly>[3]) { visit.take(cmd); quietly(cmd, done, mine, fold); }
function sizeUpRoom() {
  const roomId = mapper.current?.id;
  if (!roomId || !npcs || sizingUp || !connected) return;
  // (not before the room's listing is read: until then its record is from the last visit. In Newports' village,
  // empty, "compare stats with thing" went out on what an earlier visit had kept, 2026-12-28)
  if (roomSeen.id !== roomId || !roomSeen.read) return;
  const counts = livingCounts(roomId);
  rosterSync(roomId, counts);
  // (walking on, a fight, Claude at work or another compare out: not now; the next change in the room asks again)
  if (walk.active || encounter.active || claudePanel?.running || compareAsk) return;
  const due: { desc: string; k: number; of: number; n?: import('./npcs').Npc }[] = [];
  for (const [desc, of] of counts) {
    // (never a sentence taken for someone here: "this is a handful of purple foxglove flowers. …", a herb's examine
    // read as the room's contents, was sized up, 2026-12-25)
    if (playerDesc(desc) || isSteed(desc) || /[.!?:;]/.test(desc) || desc.split(/\s+/).length > 6 || /^this is\b/i.test(desc)) continue;
    const n = npcs.find(desc) ?? npcHere(desc, roomId);
    // (every one here, in the background, grinding or not: shopkeepers, always-easy kinds and ones the Codex doesn't
    // have yet too, so it has them all; one it doesn't have is examined first, which files it)
    // (each copy asked about once while the room stays as it is: a reply about someone else isn't asked again and again)
    // (the very one read here before, or a steady kind sized up since the game started: known, and nothing is asked)
    const kept = sizeKept(n, roomId, of);
    for (let k = 1; k <= Math.min(of, ORDINALS.length); k++) {
      if (sizedHere.copies.has(`${desc}#${k}`) || sizedHere.tried.has(`${desc}#${k}`)) continue;
      if (kept) sizedHere.copies.set(`${desc}#${k}`, { stats: kept, rank0: rankOf(kept, scarStatsNow()) ?? 0, text: '', of, id: n!.id });
      else due.push({ desc, k, of, n });
    }
  }
  if (!due.length) return;
  sizingUp = true;
  // (the whole run, its examines and compares and their replies, under one line: "Sizing up X, Y, and Z", which opens)
  const names = due.slice(0, 8).map(d => (d.of > 1 ? `${ORDINALS[d.k - 1] ?? d.k} ${d.desc}` : d.desc));
  const fold = sizingFold(names);
  const go = (i: number) => {
    if (i >= Math.min(due.length, 8) || visit.left <= 0 || mapper.current?.id !== roomId || encounter.active || !connected) { sizingUp = false; renderHere(); return; }
    const d = due[i];
    sizedHere.tried.add(`${d.desc}#${d.k}`);
    // (one of its description, but another here answers to the same word, "orc" for two kinds of orc: its first
    // and last words, "rabid orc", so the game picks this one)
    // (by its place in the room's count, "compare stats with third thing": no noun to get wrong; the reply names whom
    // it sized up, or says it was a thing, which says where the living are in the count; asked again from there once,
    // at most: "third thing", "fourth thing", "fifth thing", all things, on Gont's pier, 2026-12-28)
    const stack = thingStack(roomId);
    if (stack && livingIndex(stack, d.desc, d.k) !== null) {
      const byThing = (tries: number, sent?: string) => {
        const b = thingBase(roomId, stack);
        const tw = tries < 2 && b.order ? thingWord(stack, d.desc, d.k, b.order) : null;
        if (!tw || tw === sent) { byWords(); return; }
        const at = thingNumber(tw)!;
        visitAsk(`compare stats with ${tw}`, reply => {
          if (mapper.current?.id !== roomId) { window.setTimeout(() => go(i + 1), 300); return; }
          const named = learnThing(roomId, stack, at, reply);
          const rank = rankOfCompare(reply);
          // (someone else, or a thing: asked again from what that says; a reply that says neither: by its words)
          if (named !== d.desc || rank === null) {
            if (named || /only compare your stats to those of another living/i.test(reply)) window.setTimeout(() => byThing(tries + 1, tw), 300);
            else byWords();
            return;
          }
          const keep = (n: import('./npcs').Npc | undefined) => {
            const st = foeStats(reply, scarStatsNow());
            sizedHere.copies.set(`${d.desc}#${d.k}`, { stats: st, rank0: rank, text: reply.trim(), of: d.of, id: n?.id });
            if (d.of === 1 && st) foeRank.set(d.desc, { stats: st, roomId, at: Date.now() });
            if (n) { npcs!.appraised(n.id, reply, roomId, { boot: bootKnown() ?? undefined, alone: d.of === 1 }); sizedNow(n.id); }
            window.setTimeout(() => go(i + 1), 300);
          };
          if (d.n) { keep(d.n); return; }
          // (one the Codex doesn't have: examined, which files it; by its words where a corpse lies, whose open
          // contents examine counts too (cmd/live/things.c), else at the same place; filed as its description)
          const ew = stack.some(p => /\bcorpses?\b/i.test(p.desc)) ? sizeUpWord(d.desc, d.k, counts) : tw;
          visitAsk(`exa ${ew}`, exa => {
            const said = examinedDesc(exa);
            if (looksLiving(exa) && (!said || said === d.desc)) npcFromReply(`exa ${d.desc}`, exa, roomId);
            keep(npcs!.find(d.desc) ?? npcHere(d.desc, roomId));
          }, false, fold);
        }, false, fold);
      };
      byThing(0);
      return;
    }
    byWords();
    function byWords() {
    const word = sizeUpWord(d.desc, d.k, counts);
    const compare = (n: import('./npcs').Npc | undefined) => visitAsk(`compare stats with ${word}`, reply => {
      const rank = rankOfCompare(reply);
      if (n && rank === null && NOT_UNDERSTOOD.test(reply)) npcs!.learnWords(n.id, splitOrdinal(word)?.rest ?? word, false); // (not its noun: another next time)
      // (its reply names whom it sized up: only kept if that's the one asked about)
      if (rank !== null && mapper.current?.id === roomId && isCompared(reply, d.desc)) {
        const st = foeStats(reply, scarStatsNow());
        sizedHere.copies.set(`${d.desc}#${d.k}`, { stats: st, rank0: rank, text: reply.trim(), of: d.of, id: n?.id });
        if (d.of === 1 && st) foeRank.set(d.desc, { stats: st, roomId, at: Date.now() });
        if (n) { npcs!.appraised(n.id, reply, roomId, { boot: bootKnown() ?? undefined, alone: d.of === 1 }); sizedNow(n.id); }
      }
      window.setTimeout(() => go(i + 1), 300);
    }, false, fold);
    if (d.n) compare(d.n);
    else visitAsk(`exa ${word}`, exa => { npcFromReply(`exa ${word}`, exa, roomId); compare(npcs!.find(d.desc) ?? npcHere(d.desc, roomId)); }, false, fold);
    }
  };
  go(0);
}
/** A size-up just read: on its fight, if one is on with it; else kept for the fight it may start. */
function rankFoe(desc: string, text: string) {
  // (its own stats, worked out now against his own: kept on its fight, never a rank against him)
  const st = foeStats(text, scarStatsNow());
  if (!st || !npcs) return;
  const id = fightsOpen.get(desc);
  if (id) npcs.rankFight(id, st);
  else foeRank.set(desc, { stats: st, roomId: mapper.current?.id, at: Date.now() });
}

function fileCompare(reply: string, roomId: string | undefined, justExamined?: import('./npcs').Npc, typed?: string) {
  if (!npcs || !reply.trim() || !/\bthan\b/i.test(reply)) return;
  const full = comparedName(reply) ?? undefined;
  if (full && isSteed(full)) return; // (his horse is no one's reading)
  if (playerDesc(full)) return; // (a player's strength isn't an NPC's reading)
  // (made-up words several kinds here share, on one not examined yet: whose reading it is isn't known)
  if (full && !npcs.find(full) && npcs.rolled(full, roomId)) { rankFoe(full, reply); return; }
  const fits = (x: import('./npcs').Npc) => !!full && x.descs.some(d => full.split(' ').filter(w => w !== 'male' && w !== 'female').every(w => d.split(' ').includes(w)));
  const n = (full ? npcs.find(full) : undefined) ?? justExamined ?? (full && roomId && !GENERATED.test(full) ? npcs.all.find(x => x.places.some(p => p.roomId === roomId) && fits(x)) : undefined) ?? (!full && typed ? npcHere(typed, roomId) : undefined);
  if (!n) return;
  // (the room's name for it; but not words of the game's making on a mob found only by being the one just examined:
  // the reading may name another of the foes, and its words aren't this one's evidence)
  const byWords = !!full && npcs.find(full) === n;
  const other = !!full && GENERATED.test(full) && !byWords && !n.descs.includes(full); // (a reading of another foe)
  if (full && full.split(' ').length >= 2 && !n.descs.includes(full) && !other) n.descs.push(full);
  if (!other) npcs.appraised(n.id, reply, roomId);
  if (full) rankFoe(full, reply);
  npcsChanged();
  renderHere();
}

/** Examining someone who turns out to be an NPC (one examine tells): into the Codex's NPCs, and off its Players. */
function npcFromReply(cmd: string, reply: string, roomId: string | undefined) {
  if (!npcs) return;
  // "compare stats with impressive human": sizing it up, kept on its entry with Scar's appraise skill then
  const cmp = /^compare\s+(?:stats\s+)?(?:with|to)\s+(.+)$/i.exec(cmd.trim());
  // ("compare stats with third thing", typed: what it says of where the living start in the count is kept; filed
  // as whom it names)
  const cn = cmp ? thingNumber(cmp[1]) : null, cst = cn && roomId ? thingStack(roomId) : null;
  if (cmp && cn && cst && reply.trim()) { const named = learnThing(roomId!, cst, cn, reply); if (named) cmp[1] = named; }
  if (cmp && reply.trim()) {
    // the reply names it in full ("The serene swarthy male dwarf is stronger than you.", "You are stronger than
    // the orcish runt."): filed by that, never by whichever NPC anywhere the short word fits
    fileCompare(reply, roomId, lastExamined && Date.now() - lastExamined.at < 60_000 && lastExamined.roomId === roomId ? npcs.get(lastExamined.id) : undefined, cmp[1]);
    return;
  }
  // an examine: "exa kobold", or a short alias of the player's own the game expands ("ee") whose reply is plainly a living thing's examine
  const exa = /^(?:exa|examine|x|look at|l at)\s+(.+)$/i.exec(cmd.trim())
    ?? (/^\w{1,4}$/.test(cmd.trim()) && !/^(?:l|look|i|inv|n|s|e|w|ne|nw|se|sw|u|d|v|h|who|sc|score)$/i.test(cmd.trim()) && looksLiving(reply) ? [cmd, examinedDesc(reply) ?? encounter.focus?.desc ?? cmd.trim()] : null);
  if (!exa) return;
  // "exa third thing": filed as who that is, by the examine's own words or the room's count; never as "thing"
  const tn = thingNumber(exa[1]);
  if (tn) {
    const st = roomId ? thingStack(roomId) : null;
    const who = examinedDesc(reply) ?? (st && roomId ? thingAtNow(roomId, st, tn) : null);
    if (!who || !looksLiving(reply)) return;
    exa[1] = who;
  }
  // "exa enemy": the one Scar is fighting
  // (the examine not saying which: the focus's words, a guess while several fight him, used for its kind only)
  let guessed = false;
  if (/^enemy$/i.test(exa[1].trim())) { const said = examinedDesc(reply); const d = said ?? encounter.focus?.desc; if (!d) return; guessed = !said && encounter.list.length > 1; exa[1] = d; }
  // examining Scar's own backpack: how it's used (its commands)
  if (supplies?.data.pack && PACK.test(exa[1]) && reply.trim()) { supplies.packExamined(reply); return; }
  const zone = roomId ? mapper.data.rooms[roomId]?.zone : undefined;
  const n = npcs.examined(exa[1], reply, roomId, zone, guessed);
  if (!n) return;
  lastExamined = { id: n.id, roomId, at: Date.now() };
  npcs.assignTemplate(n, placeName(roomId), roomId ? npcs.territoryOf?.(roomId)?.key : undefined);
  if (!/^enemy$/i.test(exa[1].trim()) && /^(?:exa|examine|x|look at|l at)\s/i.test(cmd.trim())) npcs.learnWords(n.id, splitOrdinal(exa[1])?.rest ?? exa[1], true); // (not the "third" of "third dwarf") // (the game took that word for it)
  // examined by a description of its own ("stunted male kobold") whose reply doesn't say it: that's one of its looks too
  const said = examinedDesc(reply);
  const short = exa[1].trim().toLowerCase();
  // the description it goes by here: a foe's, or one of the room's people the command names ("exa seadog" for the brawny salty seadog)
  // (when the examine names it, "serene swarthy dwarf", only the room's description that has all its words: not another dwarf there)
  const people = roomId ? roomPeople.get(roomId) ?? [] : [];
  const ord = splitOrdinal(short);
  const word = ord ? ord.rest : short;
  const fitsWord = (d: string) => word.split(/\s+/).every(w => d.split(' ').includes(w));
  // "exa third dwarf": the third of the room's people the word fits, in the game's order
  const byOrd = ord ? people.filter(fitsWord)[ord.n - 1] : undefined;
  // else the one with all of the examine's words, or all but one ("mean short-legged off-duty dwarf" for the room's
  // "mean short-legged male dwarf"), and only if just one person here fits that
  const near = (d: string) => { if (!said) return false; const sw = said.split(' '), dw = d.split(' '); return sw[sw.length - 1] === dw[dw.length - 1] && sw.filter(w => !dw.includes(w)).length <= 1; };
  const nearOnes = said ? people.filter(d => fitsWord(d) && near(d)) : [];
  const inRoom = byOrd ?? people.find(d => [...word.split(/\s+/), ...(said ? said.split(' ') : [])].every(w => d.split(' ').includes(w))) ?? (nearOnes.length === 1 ? nearOnes[0] : undefined);
  const asked = encounter.list.find(f => foeWord(f) === short)?.desc ?? inRoom ?? (ord ? '' : short); // ("exa stunted kobold" for the stunted male kobold; never "third dwarf")
  if (!guessed && (!said || inRoom) && asked.split(' ').length >= 2 && !n.descs.includes(asked)) { n.descs.push(asked); npcsChanged(); }
  if (!guessed && (!said || inRoom)) npcs.wears(n, asked, roomId); // (the room's "serene swarthy male dwarf" for the examine's "serene swarthy dwarf")
  for (const d of n.descs) { const p = players.find(d); if (p && p.status !== 'player' && p.status !== 'npc') players.update(p.id, { status: 'npc' }, 'claude'); }
}

let npcsHereTimer: number | undefined;
/** One NPC's Codex entry, in a card over the main window (the Mobs screen without its list), like an item's. */
let npcCard: NpcsView | undefined;
/** The Codex card of an NPC; `desc`, the copy it was opened from (its own picture shown, not another copy's). */
function showNpc(id: string, desc?: string) {
  const dlg = document.getElementById('npc-dlg') as HTMLDialogElement | null;
  if (!dlg || !npcCard) { openPop('npcs', 'npcs-dlg'); npcsView?.reveal(id, desc); return; }
  // open at once, with its name and a spinner (as the item card does); the card fills it after
  const body = document.getElementById('npc-dlg-body');
  const n = npcs?.get(id);
  const wait = document.createElement('div'); wait.className = 'item-loading';
  wait.append(Object.assign(document.createElement('div'), { className: 'item-spinner' }), Object.assign(document.createElement('div'), { className: 'item-loading-name', textContent: n ? npcs!.label(n) : '' }));
  body?.querySelectorAll('.item-loading').forEach(e => e.remove());
  body?.classList.add('item-busy'); body?.prepend(wait);
  if (!dlg.open) dlg.showModal();
  const token = (showNpcToken = (showNpcToken + 1) % 1e9);
  requestAnimationFrame(() => window.setTimeout(() => {
    if (token !== showNpcToken) return;
    try { npcCard!.reveal(id, desc); } finally { wait.remove(); body?.classList.remove('item-busy'); }
  }, 0));
}
let showNpcToken = 0;
function npcsChanged() {
  mobFactsDirty();
  if (npcsView && isOpen('npcs')) npcsView.render();
  if (npcCard && (document.getElementById('npc-dlg') as HTMLDialogElement | null)?.open) npcCard.render();
  // (the room's cards follow the Codex: a dwarf just filed joins his template's stack at once)
  window.clearTimeout(npcsHereTimer); npcsHereTimer = window.setTimeout(renderHere, 250);
  window.clearTimeout(npcsSaveTimer);
  npcsSaveTimer = window.setTimeout(() => mud.saveStore('npc-codex', npcs!.data), 500);
}

/** The NPC in this room the words name ("impressive human", "goblin", its name). */
function npcHere(words: string, roomId: string | undefined) {
  // (made-up words, "ugly male orc": those exact words in this territory, or the territory's one class known to wear
  // new words each time (npcs.find). Never words contained in another's: "ugly male orc" isn't the Bree camp's
  // "grumpy ugly male orc", and a camp next door is another class)
  if (GENERATED.test(words.toLowerCase().trim()) || npcs!.rolled(words, roomId)) return npcs!.all.find(x => x.name?.toLowerCase() === words.toLowerCase()) ?? npcs!.find(words, roomId);
  const w = words.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (x: import('./npcs').Npc) => x.name?.toLowerCase() === words.toLowerCase() || x.descs.some(d => w.every(t => d.split(' ').includes(t)) && !(w.length >= 3 && !x.descs.includes(words.toLowerCase()) && GENERATED.test(d) && !npcs!.inTerritory(x, roomId))) || (!!x.called && w.every(t => x.called!.includes(t)));
  // (full words without a gender aren't those of another territory's kind that has one: npcs.find)
  return npcs!.all.find(x => x.places.some(p => p.roomId === roomId) && fits(x)) ?? npcs!.all.find(fits);
}

/**
 * Fights, from the encounter: every foe that joins is a fight with its NPC in the Codex, ending won (it
 * died), lost (Scar died), fled (Scar ran) or it fled. A foe not filed yet (its examine comes a moment
 * later) is matched again when the fight ends.
 */
const fightsOpen = new Map<string, string | null>(); // foe description -> NPC id (null: not known yet)
function npcFight(desc: string, what: 'joined' | 'killed' | 'fled' | 'lost' | 'escaped', ms?: number) {
  if (!npcs) return;
  const room = mapper.current?.id;
  const find = () => npcHere(desc, room)?.id ?? null;
  if (what === 'joined') {
    const id = find(); fightsOpen.set(desc, id);
    if (id) { npcs.fight(id, 'started', room); const r = foeRankFor(desc); if (r !== undefined) npcs.rankFight(id, r); } // (sized up before it began)
    return;
  }
  const id = fightsOpen.get(desc) ?? find();
  fightsOpen.delete(desc);
  if (what === 'killed') npcs.died(desc);
  if (!id) return;
  const outcome = what === 'killed' ? 'won' : what === 'fled' ? 'it fled' : what === 'lost' ? 'lost' : 'fled';
  npcs.fight(id, outcome, room, undefined, what === 'killed' ? ms : undefined);
}


/** First run: the Codex's NPCs from what's saved already (Claude's NPC write-ups, and examines in the recorded game text). */
function backfillNpcs() {
  if (!npcs || npcs.all.length) return;
  for (const e of transcriber.evidence) if (/^(?:exa|examine|x|look at|l at)\s/i.test(e.cmd.trim())) npcFromReply(e.cmd, e.reply, e.roomId);
  for (const r of Object.values(mapper.data.rooms)) for (const f of r.findings ?? []) if (f.kind === 'npc') npcs.fromFinding(f.item, f.description, r.id, f.at);
  if (npcs.all.length) tell(`Codex · NPCs started: ${npcs.all.length} NPCs from what's already saved (Codex → NPCs in the top bar).`);
}

function libraryChanged() {
  correlator?.invalidate();
  libraryView?.render();
  renderRoom();
  window.clearTimeout(librarySaveTimer);
  librarySaveTimer = window.setTimeout(() => mud.saveStore('library', library.data), 500);
}

/** Bumped whenever the quest book changes, so what's worked out from it (the inventory's quest texts) is kept till then. */
let questsRev = 0;
function questsChanged() {
  questsRev++;
  correlator?.invalidate();
  renderQuestPanel(true);
  links?.syncLeads(quests.all);
  questView?.render();
  renderRoom();
  mapView?.draw(); // quest tie-in dots
  window.clearTimeout(questSaveTimer);
  questSaveTimer = window.setTimeout(() => mud.saveStore('quests', quests.data), 500);
}

function showRoomOnMap(roomId: string) {
  mapView.reveal(roomId);
  renderRoom();
  window.focus(); // the map is in the main window: bring it forward
  $('room-pane').scrollTop = 0;
}

/**
 * A stretch's key: the one its style guide was saved under if it has one (any of its rooms: a stretch
 * changes as the map grows and is split, its guide stays with it), else its first room's.
 */
function stretchKey(st: { id: string; rooms: string[] }): string {
  const ids = new Set(st.rooms);
  const saved = Object.keys(artStyles.zones).find(k => k.startsWith('stretch:') && ids.has(k.slice(8)));
  return saved ?? `stretch:${st.id}`;
}
setStretchGroup(r => { const st = mapper.stretchOf(r.id); return st ? stretchKey(st) : undefined; });
/** The stretch an art key names (by any of its rooms). */
const stretchFor = (key: string) => (key.startsWith('stretch:') ? mapper.stretchOf(key.slice(8)) : undefined);
/** The room a sub-map is entered from (its door), for a building off a road with no area to take its look from. */
function doorRoom(zoneId: string | undefined): Room | undefined {
  const z = zoneId ? mapper.zone(zoneId) : undefined;
  if (!z || z.kind !== 'interior') return undefined;
  for (const r of Object.values(mapper.data.rooms)) if (r.zone === z.parent && Object.values(r.exits).some(to => to && mapper.data.rooms[to]?.zone === z.id)) return r;
  return undefined;
}

/** What an art group is called: a map area ("Orc camp, in Eriador"), a stretch ("Orc road, between Bree and Orc camp") or a zone. */
function artGroupName(key: string): string {
  if (key.startsWith('area:')) { const a = mapper.area(key.slice(5)); return a ? `${a.name}, in ${mapper.zoneTitle(a.zone)}` : key; }
  if (key.startsWith('stretch:')) { const st = stretchFor(key); return st ? `${mapper.stretchName(st)} (${mapper.zoneTitle(st.zone)})` : key; }
  return mapper.zone(key) ? mapper.zoneTitle(key) : key;
}
/** An art group's rooms worth a picture (described): a map area's, or a zone's that are in no area. */
const zoneRooms = (key: string) => Object.values(mapper.data.rooms).filter(r => artGroup(r) === key && (r.desc.trim() || r.name.length > 80));

/** Art groups (map areas, stretches, and zones for their rooms in neither) with described rooms: whether a map area has its picture, and its guide. */
async function artAreas(): Promise<{ zone: string; name: string; rooms: number; picture?: boolean; guide?: string; anchor?: string }[]> {
  const have = new Set(await mud.imageList().catch(() => [] as string[]));
  mapper.repairAreas();
  const by = new Map<string, Room[]>();
  for (const r of Object.values(mapper.data.rooms)) { const g = artGroup(r); if (g && r.summary?.trim()) by.set(g, [...(by.get(g) ?? []), r]); }
  return [...by.entries()].map(([zone, rs]) => ({ zone, name: artGroupName(zone), rooms: rs.length, ...(zone.startsWith('area:') ? { picture: have.has(zone) } : {}), guide: artStyles.zones[zone]?.guide, anchor: artStyles.zones[zone]?.anchor }))
    .sort((a, b) => Number(!!a.guide) - Number(!!b.guide) || b.rooms - a.rooms);
}

/** An art group's rooms for Claude to write its style guide from: titles and descriptions (trimmed), and which are painted. */
async function artArea(zone: string) {
  const isArea = zone.startsWith('area:');
  const a = isArea ? mapper.area(zone.slice(5)) : undefined;
  const st = stretchFor(zone);
  const z = mapper.zone(isArea ? a?.zone : st ? st.zone : zone);
  if (!z || (isArea && !a) || (zone.startsWith('stretch:') && !st)) throw new Error(`No area "${zone}". list_art_areas names them.`);
  const rooms = zoneRooms(zone);
  return {
    zone, name: artGroupName(zone), kind: z.kind, parent: z.parent ? mapper.zone(z.parent)?.name : undefined,
    guide: artStyles.zones[zone]?.guide ?? null, anchor: artStyles.zones[zone]?.anchor ?? null,
    zone_guide: isArea || st ? artStyles.zones[z.id]?.guide ?? null : undefined,
    ...(st ? { stretch: 'The rooms between areas: roads, countryside and the places along them. Its guide sets the land they share (terrain, ground, plants, weather, light) and names the places along it that stand out; it is painted from its ends, carrying on from the areas there.', ends: mapper.stretchEnds(st).map(e => ({ area: e.name, guide: artStyles.zones[`area:${e.id}`]?.guide ?? null })) } : {}),
    rooms: rooms.slice(0, 120).map(r => ({ id: r.id, title: r.short || r.name.slice(0, 80), desc: r.desc.replace(/\s+/g, ' ').trim().slice(0, 400) })),
    more: Math.max(0, rooms.length - 120),
  };
}

/**
 * Walk mode: the map turns so the way Scar faces points up, and the arrow keys walk him: ↑ goes the way
 * he faces, ← and → turn to the next way out of the room (only ways it has), ↓ turns to the way out
 * nearest behind him. Online the step goes to the game; offline it walks the map.
 */
const walkMode: { on: boolean; heading?: string } = { on: localStorage.getItem('walkMode') === 'on' };
const planarAngle = (dir: string) => { const v = dirVector(normalizeDir(dir)); return v && v[2] === 0 && (v[0] || v[1]) ? Math.atan2(v[1], v[0]) : null; };
function applyHeading() {
  if (!mapView) return;
  const a = walkMode.on && walkMode.heading ? planarAngle(walkMode.heading) : null;
  mapView.rotation = a === null ? 0 : -Math.PI / 2 - a;
  if (walkMode.on) mapView.follow = true;
  mapView.draw();
  const b = document.getElementById('map-walk');
  if (b) { b.classList.toggle('active', walkMode.on); b.title = walkMode.on ? `Walk mode on: ↑ walks ${walkMode.heading ?? 'ahead'}, ← → turn to the room's ways out, ↓ turns back (⌥↑ ⌥↓ for command history). Click to turn it off.` : 'Walk mode: the map turns with Scar and the arrow keys walk him (↑ ahead, ← → turn, ↓ back)'; }
}
function setWalkMode(on: boolean) {
  walkMode.on = on; localStorage.setItem('walkMode', on ? 'on' : 'off');
  if (on && !walkMode.heading) walkMode.heading = entry.facing && planarAngle(entry.facing) !== null ? entry.facing : Object.keys(mapper.current?.exits ?? {}).map(normalizeDir).find(d => planarAngle(d) !== null);
  applyHeading();
  if (pictures) pictures.show(shownRoom());
  tell(on ? 'Walk mode on: ↑ walks the way you face, ← and → turn to the room\'s ways out, ↓ turns back. ⌥↑/⌥↓ bring back earlier commands.' : 'Walk mode off.');
}
/** An arrow key in walk mode (from the dot's room: he may be ahead of the game). */
function walkKey(key: string) {
  const r = mapper.leadRoom;
  if (!r) return;
  const ways = Object.keys(r.exits).map(e => ({ exit: e, dir: normalizeDir(e), ang: planarAngle(e) })).filter((x): x is { exit: string; dir: string; ang: number } => x.ang !== null);
  const cur = walkMode.heading ? planarAngle(walkMode.heading) : null;
  if (key === 'ArrowUp') {
    const ahead = walkMode.heading ? Object.keys(r.exits).find(e => normalizeDir(e) === walkMode.heading) : undefined;
    if (!ahead) { tell(`No way ${walkMode.heading ?? 'ahead'} from here. ${ways.length ? `← → turn to the ways out (${ways.map(w => w.dir).join(', ')}).` : 'This room has no compass ways out: type the exit.'}`); return; }
    sendTyped(ahead);
    return;
  }
  if (!ways.length) { tell('This room has no compass ways out to turn to: type the exit.'); return; }
  const base = cur ?? -Math.PI / 2;
  const turn = (d: number) => ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let pick: typeof ways[number] | undefined;
  if (key === 'ArrowRight') pick = [...ways].filter(w => w.dir !== walkMode.heading).sort((a, b) => (turn(a.ang - base) || 7) - (turn(b.ang - base) || 7))[0];
  else if (key === 'ArrowLeft') pick = [...ways].filter(w => w.dir !== walkMode.heading).sort((a, b) => (turn(base - a.ang) || 7) - (turn(base - b.ang) || 7))[0];
  else if (key === 'ArrowDown') pick = [...ways].filter(w => w.dir !== walkMode.heading).sort((a, b) => Math.abs(Math.PI - turn(a.ang - base)) - Math.abs(Math.PI - turn(b.ang - base)))[0];
  if (!pick) { tell(`The only way out here is ${walkMode.heading}.`); return; }
  walkMode.heading = pick.dir;
  applyHeading();
  if (pictures) pictures.show(shownRoom());
}

/**
 * An NPC talking unprompted ("The brawny salty seadog says: Many a treasure lost in the great reef in
 * Branchala Bay!"): kept with the room as evidence (searches and /maintain see it) and on the NPC's Codex
 * entry. Only NPCs: a description ("The …"), or a name the Codex has as an NPC; players talk by name.
 */
const SPEECH = /^(?:(?:The|An?)\s+([a-z][\w' -]{2,60}?)|([A-Z][a-z'-]+))\s+(?:says|asks|exclaims|shouts|whispers|mutters|sings|cries|yells|rumbles|growls|grumbles|sighs|mumbles|murmurs|declares|announces)(?:[^:]{0,40})?:\s*(.+)$/;
function overheard(plain: string) {
  const t = plain.replace(/^(?:>\s*)+/, '').trim();
  const m = SPEECH.exec(t);
  const r = mapper.current;
  if (!m || !r || !transcriber) return;
  const who = (m[1] ?? m[2]).toLowerCase();
  const n = npcs ? (m[1] ? npcs.find(who) ?? npcHere(who, r.id) : npcs.all.find(x => x.name?.toLowerCase() === who)) : undefined;
  if (m[2] && !n) return; // (a name the Codex doesn't know as an NPC: maybe a player)
  const person = players?.find(m[1] ? descKey(m[1]) : m[2]);
  if (person && person.status !== 'npc') return; // a player (or likely one) talking: theirs, kept with the conversation, not an NPC's
  if (!transcriber.overheard({ id: r.id, name: r.name }, t)) return;
  correlator?.invalidate();
  if (n && !n.talk.some(x => x.text === t)) { n.talk.push({ at: new Date().toISOString(), text: t, by: 'auto', roomId: r.id, source: 'overheard' }); npcsChanged(); }
}

/**
 * Lines that come after a room's exits but aren't its contents: the fight ("You are in combat with…",
 * "The runt is fighting you."), what someone does or says, Scar's own doings. Only "A …, two … and …" lists are.
 */
const NOT_CONTENTS = /^(?:You\b|Your\b|This is\b|.+\b(?:is|are) (?:fighting|attacking) you\b|.+\b(?:says|asks|shouts|whispers|tells you|exclaims|sings)\b|.+:\s)/i;

/** What each room was last seen holding (the lines after its exits), kept across sessions: who and what is there. */
/** (living: the descriptions of who's living there: the game's second line, or what arrived since) */
let lastContents = new Map<string, { at: string; parts: string[]; living?: string[]; loose?: boolean }>();
let contentsNow: { roomId: string; parts: string[]; lines: string[][]; at: number } | null = null;
/** The room the lines last saw Scar in, and since when. */
/** The room he's in, as the lines see it: when it changed, whether its text has come since, and whether its listing
 *  has been read (or, with none, its record emptied): sizing up waits for that. */
const roomSeen = { id: '', at: 0, text: false, read: false };
/** What ScottMud has asked by itself in the room he's in (discovery.ts): each command once, all of it under one budget. */
let visit = new Visit('');
/** A door that is a room's only way out, in a line of its own ("There is an open wooden door leading north."). */
const DOOR_EXIT = /^There (?:is|are) (?:an? |two |three )?[\w -]*?\b(?:doors?|gates?|hatch(?:es)?|trapdoors?|portals?) leading \w+(?: and \w+)?\.$/i;
/** Creatures by kind (not "male"/"female": the game's things are called those too). */
const CREATURE = /\b(?:grasshoppers?|midges?|insects?|beetles?|flies|fly|bees?|wasps?|hornets?|butterfl(?:y|ies)|moths?|mosquito(?:e?s)?|gnats?|crickets?|locusts?|dragonfl(?:y|ies)|ants|worms?|slugs?|snails?|frogs?|toads?|lizards?|rabbits?|squirrels?|mice|mouse|hares?|ducks?|geese|goose|swans?|chickens?|hens?|roosters?|pigs?|cows?|sheep|goats?|foxe?s?|badgers?|bats?|man|men|woman|women|boy|girl|child|children|lady|gentleman|human|humans|elf|elves|half-elf|dwarf|dwarves|hobbit|hobbits|gnome|gnomes|goblin|goblins|hobgoblin|orc|orcs|uruk|uruks|kobold|kobolds|troll|trolls|ogre|ogres|giant|giants|runts?|warriors?|guards?|soldiers?|knights?|wolf|wolves|rats?|spiders?|snakes?|bears?|dogs?|cats?|horses?|birds?|crows?|deer|boar|creature|beast|undead|skeleton|zombie|ghost|minotaur|troloby|trolobies|merchant|shopkeeper|innkeeper|sailor|captain|pirate|thug|beggar|citizen|priest|monk|wizard|mage|witch|wardens?|road-wardens?|sentr(?:y|ies)|sentinels?|rangers?|riders?|horsem[ae]n|traders?|peddlers?|pedlars?|farmers?|peasants?|villagers?|travell?ers?|hunters?|fisherm[ae]n|shepherds?|herdsm[ae]n|nuns?|thie(?:f|ves)|bandits?|brigands?|ruffians?|outlaws?|mercenar(?:y|ies)|militi(?:a|am[ae]n)|watchm[ae]n|townsfolk|townsm[ae]n|maidens?|squires?|nobles?|lords?|ladies|kings?|queens?|princes?|princess(?:es)?|servants?|maids?|cooks?|bakers?|butchers?|blacksmiths?|smiths?|tanners?|scouts?|patrols?|archers?|swordsm[ae]n|students?|apprentices?|teachers?|scholars?|healers?|clerics?|druids?|sorcerers?|necromancers?|warlocks?|youths?|elders?|old-timers?|drunks?|drunkards?|wolfhounds?|hounds?|lions?|tigers?|apes?|monkeys?|boars?|stags?|elks?|moose|bulls?|oxen|ponies|pony|mules?|donkeys?|eagles?|hawks?|owls?|ravens?|vultures?|gulls?|seagulls?|crabs?|fish|eels?|sharks?|scorpions?|dragons?|wyverns?|drakes?|wights?|wraiths?|spectres?|specters?|ghouls?|demons?|imps?|golems?|elementals?|gibberers?|draconians?|centaurs?|harpies|harpy|griffins?|gryphons?)\b/i;
/** Someone living, with nothing but the room's one line to go on: known to the Codex, a name, or a creature word. */
/** Genesis's player races: a description ending in one may be a player. */
const PLAYER_RACES = /^(?:humans?|elf|elves|dwarf|dwarves|hobbits?|gnomes?|goblins?|half-elf|half-elves)$/;
/** The head noun of a description: "deranged female gibberer" -> "gibberer". */
const lastWord = (d: string) => d.toLowerCase().trim().split(/\s+/).pop() ?? '';
/** A mob the Codex knows comes in random-adjective copies (each "deranged female gibberer", "jabbering male
 *  gibberer" a new one), whose kind this description shares: a new copy, not yet seen itself. */
function copyOfMob(desc: string): import('./npcs').Npc | undefined {
  const k = lastWord(desc);
  // (never by a player race: a player not introduced is shown just so, "tall thin male human")
  if (!npcs || k.length < 3 || PLAYER_RACES.test(k)) return undefined;
  return npcs.all.find(n => n.descs.length >= 3 && n.descs.some(d => lastWord(d) === k) && npcs!.classify(n).cls === 'mob');
}

function livingGuess(part: string, roomId: string): boolean {
  if (/\bcorpses?\b/i.test(part)) return false;
  const c = counted(part);
  if (npcs?.find(c.desc) || npcHere(c.desc, roomId) || copyOfMob(c.desc)) return true;
  // (a thing that's never loot is never living either, capitalised or not: "Genesis ShipLines sign")
  const lastWord = c.desc.trim().split(/\s+/).pop() ?? '';
  if (NEVER_LOOT.test(lastWord) && !CREATURE.test(lastWord)) return false;
  const first = /^[A-Z][a-z'-]+/.exec(part.trim())?.[0];
  if (first && !/^(?:A|An|The|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Eleven|Twelve|Several|Many|Some)$/.test(first)) return true; // (a name: someone there)
  // (male or female: only the living are ("a cunning male halfling", whatever a halfling is))
  if (/\b(?:male|female)\b/i.test(c.desc)) return true;
  // (by its kind: "calm limping male dwarf" is a dwarf, "little female human scrubbing the floor" a human; "elite
  // guardsman of Kabal" a guardsman, not a Kabal; a keeper, a -sman: someone's job, "a gatekeeper". The gate of
  // Kabal's six guardsmen and gatekeeper were never sized up, 2026-12-26)
  const kind = splitKind(c.desc.replace(/\s+of\s+.*$/i, '')).kind;
  return CREATURE.test(kind) || /(?:keeper|sm[ae]n|wom[ae]n)s?$/i.test(kind.trim().split(/\s+/).pop() ?? '');
}

/**
 * A room's fixed things (a poster, a statue, a tent, a ship at the pier): kept out of "In this room". The game
 * lists a room's things before its living, in one sentence, but loose things (loot, a corpse) are in that
 * sentence too, so a thing counts as fixed when:
 *   - you said so (right-click its card), or
 *   - it's been seen here on two visits or more (an hour apart), and Scar has never had one, or
 *   - the room's own description names it ("A tall rubbish bin" in a room that mentions its bin), or
 *   - it's the kind of thing that's never loot (sign, poster, board, statue, ship…).
 * Never a corpse, coins, someone living, or something the Codex · Objects has appraised (Scar has held one).
 */
type FixedNote = { hours: string[]; manual?: 'fixed' | 'loose' };
let roomFixed: Record<string, Record<string, FixedNote>> = {};
let fixedTimer: number | undefined;
const saveFixed = () => { window.clearTimeout(fixedTimer); fixedTimer = window.setTimeout(() => mud.saveStore('roomfixed', roomFixed), 2000); };
const GEAR_WORD = /\b(?:armou?r|mail|ringmail|chainmail|platemail|helm|helmet|cap|shield|buckler|greaves|bracers|gauntlets?|gloves|boots|cloak|robe|vest|tunic|shirt|leggings|breastplate|sword|broadsword|longsword|shortsword|scimitar|sabre|saber|dagger|knife|stiletto|axe|handaxe|hatchet|mace|morningstar|flail|club|hammer|warhammer|maul|spear|halberd|glaive|partisan|pike|trident|staff|quarterstaff|quarterstaves|polearm|bow|crossbow|whip|ring|amulet|necklace)s?\b/i;
const NEVER_LOOT = /\b(?:signs?|posters?|board|noticeboard|bulletin board|statues?|column|pillar|tent|ship|boat|barque|vessel|trawler|clipper|galleon|ferry|raft|fountain|altar|orb|bin|well|bench|counter|plaque|monument|shrine|cart|wagon|stall|anvil|forge|furnace|cauldron|hooks?|rack|shelf|shelves|table|tables|chairs?|stool|throne|bed|chest of drawers|wardrobe|cabinet|barrel|barrels|crates|lamp-post|lamppost|totem|obelisk|gate|door|ladder|rope|mailbox|machine|map|tapestry|banner|painting)\b/i;
function fixedKey(part: string) { return counted(part).desc.toLowerCase(); }
function noteSightings(roomId: string, parts: string[], at: string) {
  const hour = at.slice(0, 13);
  const room = (roomFixed[roomId] ??= {});
  for (const part of parts) {
    const k = fixedKey(part);
    if (!k || /^corpses? of\b/.test(k) || isCoins(k)) continue;
    const f = (room[k] ??= { hours: [] });
    if (!f.hours.includes(hour)) { f.hours.push(hour); if (f.hours.length > 6) f.hours.shift(); }
  }
  saveFixed();
}
function isFixed(roomId: string, part: string): boolean {
  const k = fixedKey(part);
  if (!k || /^corpses? of\b/.test(k) || isCoins(k)) return false;
  const f = roomFixed[roomId]?.[k];
  if (f?.manual) return f.manual === 'fixed';
  if (npcs?.find(k) || npcHere(k, roomId) || players?.find(k)) return false;
  // (judged by what it is, not what it's of: "a statue of a grand stately human" is a statue)
  const head = k.replace(/\s+of\s+.*$/, '');
  // (someone living not filed yet: "A skillful experienced goblin", by the room's own line for the living, or its kind)
  if (lastContents.get(roomId)?.living?.includes(k) || CREATURE.test(head)) return false;
  if (equipment?.find(oneOfItem(k))) return false; // (a thing the Codex knows, worn, wielded or carried by anyone: loot)
  // (weapons and armour lie about where he fights, left behind kill after kill: seen there hour after hour, they're
  // still loot, never part of the room, 2026-12-20 on Mount Kyrus)
  if (GEAR_WORD.test(head)) return false;
  if (NEVER_LOOT.test(head)) return true;
  if ((f?.hours.length ?? 0) >= 2) return true;
  const r = mapper.data.rooms[roomId];
  const noun = k.split(' ').pop()!.replace(/s$/, '');
  if (r && noun.length >= 4 && new RegExp(`\\b${noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?\\b`, 'i').test(r.desc)) return true;
  return false;
}
/** Right-click a card in "In this room": mark it fixed (hidden here) or loose (shown). */
function setFixed(roomId: string, part: string, how: 'fixed' | 'loose') { ((roomFixed[roomId] ??= {})[fixedKey(part)] ??= { hours: [] }).manual = how; saveFixed(); renderHere(); }
/** What the saved game text already shows of each room's things (once, at start): sightings to learn from. */
function backfillSightings(entries: { roomId: string; at: string; reply: string }[]) {
  const EX = /^(?:There (?:is|are) [a-z]+ obvious exits?|Obvious exits?)/;
  for (const e of entries) {
    const lines = e.reply.split('\n');
    const i = lines.findIndex(l => EX.test(l.trim()));
    if (i < 0) continue;
    const first = lines.slice(i + 1).map(l => l.trim()).find(l => l && !l.startsWith('>'));
    if (!first || NOT_CONTENTS.test(first)) continue;
    noteSightings(e.roomId, splitContents(first), e.at);
  }
}
let contentsTimer = 0;
const saveContents = () => { window.clearTimeout(contentsTimer); contentsTimer = window.setTimeout(() => mud.saveStore('roomcontents', Object.fromEntries(lastContents)), 2000); };

/**
 * First time: what each room was last seen holding, from its recorded game text (the lines after the exits
 * line in its latest look or arrival), so "Last seen here" has something before you go back.
 */
function backfillContents() {
  if (lastContents.size || !transcriber) return;
  const exitsRe = settings.mapper.exitsRegex.map(x => { try { return new RegExp(x); } catch { return null; } }).filter((x): x is RegExp => !!x);
  for (const [roomId, es] of transcriber.byRoom(true)) {
    for (const e of [...es].reverse()) {
      const lines = e.reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim());
      const at = lines.findIndex(l => exitsRe.some(re => re.test(l)));
      if (at < 0) continue;
      const parts: string[] = [];
      for (const l of lines.slice(at + 1)) { if (!l || /^(?:The|An?) [\w' -]+ (?:says|asks|looks|arrives|leaves|attacks)\b/.test(l)) break; if (NOT_CONTENTS.test(l)) continue; parts.push(...splitContents(l)); }
      lastContents.set(roomId, { at: e.at, parts });
      break;
    }
  }
  if (lastContents.size) saveContents();
}

/**
 * The room's contents kept current between looks, from what the game says happens in it: you drop or take
 * something, someone arrives or leaves, a mob flees or dies (leaving its corpse), a corpse rots away,
 * someone else drops or picks something up. The next look sets it right again anyway.
 */
const NUMWORD = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "a orcish runt" -> "an orcish runt"; n of a thing, as the game writes it ("two orcish runts", "two corpses of orcish runts"). */
function someOf(n: number, desc: string): string {
  if (n === 1) return `${/^[aeiou]/i.test(desc) ? 'an' : 'a'} ${desc}`;
  const plural = (x: string) => (/(?:ch|sh|x|s)$/.test(x) ? `${x}es` : /[^aeiou]y$/.test(x) ? `${x.slice(0, -1)}ies` : x === 'man' ? 'men' : `${x}s`);
  const w = desc.split(' ');
  const of = w.indexOf('of');
  if (of > 0) { w[of - 1] = plural(w[of - 1]); const rest = w.slice(of + 1).join(' ').replace(/^(?:an?|the)\s+/, ''); return `${NUMWORD[n] ?? n} ${w.slice(0, of).join(' ')} of ${rest.replace(/(\w+)$/, x => plural(x))}`; }
  w[w.length - 1] = plural(w[w.length - 1]);
  return `${NUMWORD[n] ?? n} ${w.join(' ')}`;
}
/** A ship or a cart, by its noun: what comes and goes from a pier without being anyone. */
const VEHICLE = /\b(?:ship|sloop|boat|rowboat|trawler|ferry|galleon|schooner|vessel|barge|raft|airship|cog|caravel|frigate|longship|canoe|carriage|wagon|cart|coach)$/i;
/** "The X died." then "You killed the X.": one death told twice. */
let lastDeath: { desc: string; at: number } | null = null;
function contentsEvent(plain: string) {
  const r = mapper.current;
  if (!r || inRoomContents) return;
  const t = plain.replace(/^(?:>\s*)+/, '').trim();
  if (!t) return;
  const now = lastContents.get(r.id) ?? { at: new Date().toISOString(), parts: [] };
  const list = (s: string) => splitContents(s);
  const same = (part: string, what: string) => { const a = counted(part).desc.replace(/\s*\(.*?\)\s*$/, ''), b = counted(what).desc.replace(/\s*\(.*?\)\s*$/, ''); return a === b || oneOfItem(a) === oneOfItem(b); };
  const remove = (what: string) => {
    const i = now.parts.findIndex(p => same(p, what));
    if (i < 0) return false;
    // (as many as the line names: "You get three suits of polished copper ringmail" takes three, not one)
    const c = counted(now.parts[i]), k = Math.max(1, counted(what).n);
    if (c.n > k) now.parts[i] = someOf(c.n - k, c.desc); else now.parts.splice(i, 1);
    return true;
  };
  const add = (what: string) => {
    const i = now.parts.findIndex(p => same(p, what));
    // (the room's contents are a stack: what arrived last is listed first)
    const k = Math.max(1, counted(what).n);
    if (i < 0) { now.parts.unshift(someOf(k, counted(what.replace(/^(?:the)\s+/i, 'a ')).desc)); return; }
    const c = counted(now.parts.splice(i, 1)[0]);
    now.parts.unshift(someOf(c.n + k, c.desc));
  };
  let m: RegExpExecArray | null, changed = false, mv: ReturnType<typeof movedLine> = null;
  // things, not doings: "drops a rusty sword and two coins", never "drops to the ground and does a few pushups"
  const THINGS = /^(?:an?|the|some|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|many|\d+)\s+(?!(?:few|little|bit|moment|while|look|glance|step|breath|deep)\b)/i;
  const things = (s: string) => THINGS.test(s) && list(s).every(x => THINGS.test(x) && !/\b(?:then|and then|his|her|its|their)\b/i.test(x) && x.split(' ').length <= 8);
  // where someone goes: a direction or a way ("leaves north", "wanders off into the forest"), never "runs his fingers through his beard"
  // ("The tall grey-haired male wizard leaves the ship.": off its deck, 2026-12-28)
  const AWAY = /^(?:(?:in|out|inside|outside)$|(?:north|south|east|west|northeast|northwest|southeast|southwest|up|down|away|off|home|back)\b|(?:into|through|out of|towards?|to the|across|along|down the|up the|over the|past)\s|the (?:ship|boat|sloop|vessel|deck)\b)/i;
  // a ship coming in or putting out ("A large merchant ship navigates in from the northwest."): never someone, and
  // whether it's at this pier or another the line doesn't say, so the record is loose until the room's next listing
  const ship = (who: string) => VEHICLE.test(counted(who).desc);
  if ((mv = movedLine(t)) && ship(mv.who)) { now.loose = true; changed = true; }
  else if ((m = /^(.+?) (?:arrives|leaves|departs|sails|navigates)\b/.exec(t)) && !/^You\b/.test(t) && ship(m[1]) && m[1].split(' ').length <= 6) { now.loose = true; changed = true; }
  else if ((m = /^You drop (.+?)\.?$/i.exec(t))) { for (const x of list(m[1])) if (!/\bcoins?\b/i.test(x)) { add(x); changed = true; } }
  else if ((m = /^You (?:get|take|pick up) (.+?)\.?$/i.exec(t)) && !/\bfrom\b/i.test(m[1]) && !notAPickup(m[1])) { for (const x of list(m[1])) changed = remove(x) || changed; }
  else if ((m = /^(.+?) (?:drops|puts down) (.+?)\.?$/.exec(t)) && !/^You\b/.test(t) && things(m[2])) { for (const x of list(m[2])) add(x); changed = true; }
  else if ((m = /^(.+?) (?:picks up|gets|takes) (.+?)\.?$/.exec(t)) && !/^You\b/.test(t) && !/\bfrom\b/i.test(m[2]) && things(m[2])) { for (const x of list(m[2])) changed = remove(x) || changed; }
  else if ((mv = movedLine(t)) && !(mv.dir === 'out' && remove(mv.who))) { // (any mob's own word for moving: std/living/move.c)
    if (mv.dir === 'in') { add(mv.who); const d = counted(mv.who.replace(/^(?:the)\s+/i, 'a ')).desc; if (!(now.living ??= []).includes(d)) now.living.push(d); }
    changed = true;
  }
  else if (mv?.dir === 'out') changed = true;
  else if ((m = /^(.+?) arrives(?:\s+(?:from|through|out of|by)\b.*)?\.?$/.exec(t)) && !/^You\b/.test(t)) { add(m[1]); const d = counted(m[1].replace(/^(?:the)\s+/i, 'a ')).desc; if (!(now.living ??= []).includes(d)) now.living.push(d); changed = true; }
  else if ((m = /^(.+?) (?:leaves|wanders|walks|runs|staggers|limps|crawls|slithers|flies|swims|climbs|sneaks|departs|disappears|vanishes|panics and flees|flees)(?:\s+(.+?))?\.?$/.exec(t)) && !/^You\b/.test(t) && (!m[2] || AWAY.test(m[2]))) changed = remove(m[1]);
  else if ((m = /^(?:You killed (.+?)|The (.+?) died)\.?$/.exec(t))) {
    const who = (m[1] ?? m[2]).replace(/^(?:the|an?)\s+/i, '').toLowerCase();
    // (one death, told twice: "The orcish runt died." then "You killed the orcish runt.")
    if (lastDeath && lastDeath.desc === who && Date.now() - lastDeath.at < 2000) { lastDeath = null; return; }
    lastDeath = { desc: who, at: Date.now() };
    if (remove(who)) { add(`corpse of ${/^[aeiou]/i.test(who) ? 'an' : 'a'} ${who}`); changed = true; }
  }
  else if ((m = /^The corpse of (.+?) (?:rots|decays|crumbles|turns to dust|is gone|disappears)\b/i.exec(t))) changed = remove(`corpse of ${m[1]}`);
  if (!changed) return;
  now.at = new Date().toISOString();
  lastContents.set(r.id, now);
  saveContents();
  renderHere();
}

/** Pictures for the cards, loaded once each. */
const herePics = new Map<string, string | null>();
async function herePic(key: string): Promise<string | null> {
  void herePics; // (kept by mud.imageLoad now: see picUrls)
  return mud.imageLoad(key).catch(() => null);
}

/**
 * "In this room": a card for each thing in the room's contents, matched to its codex: an NPC (its portrait),
 * a player, an object (smaller), or not in a codex yet. The room you're in shows what's there now; another
 * room, what was last seen there. A card opens its codex entry.
 */
const herePinned: { fixed: string | null } = { fixed: null };
/**
 * Which template someone not examined yet most likely comes from, by how the room names them and where they are:
 * the same kind ("dwarf") and gender, worded the same way (as many adjectives before it as its members have:
 * "calm limping male dwarf"), met where its members are (this room, else this place, else this zone). Only when
 * one template fits; none when two could. Nothing is filed: a guess for the room's cards and pictures.
 */
function guessTemplate(desc: string, roomId: string): import('./npcs').NpcTemplate | undefined {
  if (!npcs) return undefined;
  const words = desc.toLowerCase().split(/\s+/);
  const kind = splitKind(desc).kind;
  const gender = words.includes('male') ? 'male' : words.includes('female') ? 'female' : undefined;
  const shape = (d: string) => { const w = d.split(' '); return w.filter(x => x !== 'male' && x !== 'female').length; };
  const r = mapper.data.rooms[roomId];
  const place = placeName(roomId);
  const fits: { t: import('./npcs').NpcTemplate; score: number }[] = [];
  for (const t of Object.values(npcs.templates)) {
    if (t.kind !== kind || (t.gender && gender && t.gender !== gender) || (!!t.gender !== !!gender && t.gender && !gender)) continue;
    const members = npcs.members(t);
    // worded like its members are in rooms ("adjective adjective male dwarf": as many words)
    const roomNames = members.flatMap(m => m.descs).filter(d => /\b(?:male|female)\b/.test(d) === !!gender && splitKind(d).kind === kind);
    if (roomNames.length && !roomNames.some(d => shape(d) === shape(desc))) continue;
    const here = members.some(m => m.places.some(p => p.roomId === roomId));
    const samePlace = !!place && t.place === place;
    const sameZone = !!r?.zone && members.some(m => m.places.some(p => mapper.data.rooms[p.roomId]?.zone === r.zone));
    const score = here ? 3 : samePlace ? 2 : sameZone ? 1 : 0;
    if (score) fits.push({ t, score });
  }
  if (!fits.length) return undefined;
  const best = Math.max(...fits.map(f => f.score));
  const top = fits.filter(f => f.score === best);
  return top.length === 1 ? top[0].t : undefined;
}
/** Rename a template where its name shows (a card's label): Enter keeps it, Esc leaves it as it was. */
function renameTemplateInline(label: HTMLElement, t: import('./npcs').NpcTemplate) {
  const inp = document.createElement('input');
  inp.className = 'here-rename'; inp.value = t.name;
  label.replaceChildren(inp);
  inp.focus(); inp.select();
  const done = (save: boolean) => { if (save && inp.value.trim() && inp.value.trim() !== t.name) { npcs?.renameTemplate(t.id, inp.value); tell(`Template renamed: ${inp.value.trim()}.`); } renderHere(); };
  inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); };
  inp.onblur = () => done(true);
  inp.onclick = e => e.stopPropagation();
}
/**
 * Someone's description split into their broad kind and the rest: "serene swarthy male dwarf" -> dwarf +
 * "serene swarthy male"; "little female human scrubbing the floor" -> human + "little female" (what they're
 * doing left off); "orcish runts" -> runt + "orcish".
 */
function splitKind(desc: string): { kind: string; rest: string } {
  const words = desc.toLowerCase().replace(/[.,]/g, '').split(/\s+/).filter(Boolean);
  // (what they're doing starts at an -ing word followed by what it's done to, "scrubbing the floor", "sitting on a
  // bench", or at "of", "with", "is"…; an -ing word before more description, "a calm limping male dwarf", describes them)
  const cut = words.findIndex((w, i) => i > 0 && ((/ing$/.test(w) && w.length > 4 && (i === words.length - 1 || /^(?:the|a|an|his|her|its|their|on|in|at|by|to|from|with|into|over|under|around|through|about|for|up|down|away|quietly|slowly)$/.test(words[i + 1] ?? ''))) || /^(?:of|with|from|in|on|at|who|that|is|are|wearing|holding)$/.test(w)));
  const core = cut > 0 ? words.slice(0, cut) : words;
  const last = core.pop() ?? '';
  const kind = last.replace(/(?:ves)$/, 'f').replace(/([^s])s$/, '$1'); // (dwarves -> dwarf, runts -> runt)
  return { kind, rest: core.join(' ') };
}
/** What lies loose in the room he's in, to pick up: corpses (how many) and things on the floor (coins, items; not the
 *  room's fixed things, nor anyone living). From the room's last look, if it's this room and recent. */
function lootHere(): { corpses: number; items: { desc: string; n: number }[] } {
  const r = mapper.current, seen = r ? lastContents.get(r.id) : undefined;
  const out = { corpses: 0, items: [] as { desc: string; n: number }[] };
  if (!r || !seen || Date.now() - Date.parse(seen.at) > 30 * 60_000) return out;
  for (const part of seen.parts) {
    if (isFixed(r.id, part)) continue;
    const c = counted(part);
    if (/^corpses? of\b/i.test(c.desc)) { out.corpses += c.n; continue; }
    if (/\b(?:corpse|remains|skeleton)s?\b/i.test(c.desc)) continue;
    const living = seen.living ? seen.living.includes(c.desc) : livingGuess(part, r.id);
    if (living || playerDesc(c.desc) || npcs?.find(c.desc)) continue;
    out.items.push({ desc: c.desc, n: c.n });
  }
  return out;
}
let lootingAll = false;
/** The Loot all button (under Herb run): shown while there's a corpse or something loose here. */
function renderLootAll() {
  const b = document.getElementById('room-loot-all') as HTMLButtonElement | null;
  if (!b) return;
  const l = lootHere();
  b.hidden = !lootingAll && !l.corpses && !l.items.length;
  if (b.hidden) return;
  const what = [l.corpses ? `${l.corpses} corpse${l.corpses === 1 ? '' : 's'}` : '', ...l.items.map(i => (i.n > 1 ? `${i.n} × ${i.desc}` : i.desc))].filter(Boolean);
  b.textContent = lootingAll ? '💰 Looting…' : '💰 Loot all';
  b.title = `Take everything here and pack it: ${what.join(', ')}.\n${l.corpses ? 'Each corpse emptied ("get all from corpse"), ' : ''}${l.items.length ? '"get all" for what lies on the floor, ' : ''}${(supplies?.steedCommands() ?? supplies?.packCommands()) ? `then "${(supplies!.steedCommands() ?? supplies!.packCommands())!.fill}"` : 'kept in hand (no pack known)'}.`;
  b.disabled = !connected || lootingAll || encounter.active;
  b.onclick = () => void lootAll();
}
/** The Sell button (under Loot all): shown while anything's in his pack; the same sale as /sell. */
function renderSellBtn() {
  const b = document.getElementById('room-sell') as HTMLButtonElement | null;
  if (!b) return;
  const pack = supplies?.data.pack?.name;
  const inPack = (pack ? supplies?.data.containers?.[pack]?.contents : null) ?? [];
  const n = inPack.reduce((a, c) => a + (c.count || 1), 0);
  b.hidden = !n && !sellingNow;
  if (b.hidden) return;
  const shop = isShop(mapper.current?.id);
  // what it should fetch, in platinum (1728 copper): shops' quotes where there are some, else the Codex's estimate;
  // "≈" when any of it is estimated or can't be priced yet
  let cc = 0, guessed = false, unpriced = 0;
  for (const c of inPack) {
    const name = oneOfItem(c.name), k = c.count || 1;
    const q = equipment?.sellValue(name) ?? null, e = q === null ? equipment?.estimatedSellValue(name) ?? null : null;
    if (q !== null) cc += q * k; else if (e !== null) { cc += e * k; guessed = true; } else unpriced += k;
  }
  const pc = (cc / 1728).toFixed(1);
  b.textContent = sellingNow ? '🪙 Selling…' : `🪙 Sell (${guessed || unpriced ? '≈' : ''}${pc} pc)`;
  b.title = `${n} thing${n === 1 ? '' : 's'} in the ${pack}: ${inPack.map(c => (c.count > 1 ? `${c.count} × ${c.name}` : c.name)).join(', ')}.\nWorth about ${pc} platinum (${Math.round(cc)} copper) at the shops${guessed ? ', partly estimated from appraisals' : ''}${unpriced ? `; ${unpriced} not priced yet` : ''}.\n${shop ? 'Sold here, as /sell does.' : 'As /sell does: Claude takes him to a shop first.'}`;
  b.disabled = !connected || sellingNow || encounter.active;
  b.onclick = () => void sellRun();
}
/**
 * Everything here taken: each corpse emptied in turn ("get all from first corpse", "…second corpse": get takes from
 * the first container a word names, cmd/live/things.c), then "get all" for what lies on the floor, then the pack filled.
 */
async function lootAll() {
  if (lootingAll || !connected) return;
  const l = lootHere();
  lootingAll = true; renderLootAll();
  const took: string[] = [];
  const grab = (r: string) => { for (const line of r.split('\n')) { const m = /^\s*(?:>\s*)*You (?:get|take|pick up) (.+?)(?: from .+)?\.$/i.exec(line); if (m) took.push(m[1]); } };
  try {
    const ord = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
    for (let i = 0; i < Math.min(l.corpses, ord.length); i++) grab(await act(l.corpses === 1 ? 'get all from corpse' : `get all from ${ord[i]} corpse`));
    // (one "get all" takes only what fits in his hands: then the pack's filled, and again while more comes; "Nothing
    // taken." or a round with nothing got ends it)
    const pc = supplies?.packCommands() ?? supplies?.steedCommands();
    for (let round = 0; round < 8; round++) {
      const before = round === 0 ? 0 : took.length; // (the first round packs what the corpses gave too)
      if (l.items.length) {
        const r = await act('get all');
        grab(r);
        // (a corpse can be carried, std/corpse.c, so "get all" may lift one: put back down)
        if (/You (?:get|take|pick up)\b[^\n]*\bcorpses?\b/i.test(r)) await act('drop corpses');
      }
      if (pc && took.length > before) await packAway(act);
      if (!l.items.length || took.length === before) break;
    }
    tell(took.length ? `Loot all: took ${took.join('; ')}${pc ? ', and filled the pack' : ''}.` : 'Loot all: nothing could be taken.');
  } finally { lootingAll = false; renderLootAll(); }
  await new Promise<string>(res => quietly('i', res));
}
function renderHere() {
  renderLootAll();
  if (REPLAY) return;
  sizeUpSoon(); // (the room's living, each sized up once he stops here)
  const box = document.getElementById('room-here');
  if (!box) return;
  const r = shownRoom();
  const seen = r ? lastContents.get(r.id) : undefined;
  box.replaceChildren();
  if (!r) { box.hidden = true; return; }
  box.hidden = false;
  // the room's description at the top, always (renderRoom keeps #room-desc to the room shown)
  const descText = document.getElementById('room-desc')?.textContent?.trim();
  if (descText) { const d = document.createElement('p'); d.className = 'here-desc'; d.textContent = descText; box.append(d); }
  if (!seen || !seen.parts.length) { if (!descText) box.hidden = true; return; }
  const live = connected && mapper.current?.id === r.id && Date.now() - Date.parse(seen.at) < 30 * 60_000;
  if (live) rosterSync(r.id, livingCounts(r.id)); // (readings of copies whose place in the room may have changed: dropped)
  const mins = Math.round((Date.now() - Date.parse(seen.at)) / 60000);
  const when = mins < 60 ? `${mins} min ago` : mins < 2880 ? `${Math.round(mins / 60)} h ago` : `${Math.round(mins / 1440)} days ago`;
  const head = document.createElement('div'); head.className = 'here-head'; head.textContent = live ? 'In this room' : `Last seen here (${when})`;
  const row = document.createElement('div'); row.className = 'here-row';
  box.append(head, row);
  const coins: string[] = [], litter: string[] = [];
  // the room's fixed things: left out (the heading says how many; a click shows them)
  const fixed = seen.parts.filter(p => isFixed(r.id, p));
  const showFixed = herePinned.fixed === r.id;
  if (fixed.length) {
    const t = document.createElement('span'); t.className = 'here-fixed-toggle';
    t.textContent = showFixed ? ` · hide ${fixed.length} fixed` : ` · ${fixed.length} fixed hidden`;
    t.title = `${fixed.join(', ')}\n(click to ${showFixed ? 'hide' : 'show'} them; right-click a card to mark it fixed or not)`;
    t.onclick = () => { herePinned.fixed = showFixed ? null : r.id; renderHere(); };
    head.append(t);
  }
  // many made from one template ("a calm limping male dwarf", "a mean short-legged male dwarf"…): one card, "×3"
  const tplOf = new Map<string, { t: import('./npcs').NpcTemplate; members: string[]; guessed: string[]; known?: import('./npcs').Npc }>();
  const shown: string[] = [];
  {
    // (each NPC and each corpse a card of its own: "Two nasty orcs" is two cards, never a stack, nor merged with others of its kind)
    const one = (desc: string) => `${/^[aeiou]/i.test(desc) ? 'an' : 'a'} ${desc}`;
    const parts = seen.parts.flatMap(part => {
      if (!showFixed && fixed.includes(part)) return [part];
      const c = counted(part);
      if (c.n < 2 || c.n > 12) return [part];
      const isLiving = /\bcorpses?\b/i.test(part) || (seen.living ? seen.living.includes(c.desc) : livingGuess(part, r.id));
      return isLiving ? Array.from({ length: c.n }, () => one(c.desc)) : [part];
    });
    for (const part of parts) {
      if (!showFixed && fixed.includes(part)) continue;
      const c0 = counted(part);
      const dead = /\bcorpses?\b/i.test(part);
      const who = npcs && !dead && !playerDesc(c0.desc) ? npcs.find(c0.desc) ?? npcHere(c0.desc, r.id) : undefined;
      // (not examined yet: the template its wording and whereabouts point to, as a guess; never a player)
      const living = !dead && (seen.living ? seen.living.includes(c0.desc) : livingGuess(part, r.id));
      // (not someone known to be a player; a "suspected" one in the Players codex may well be one of these guards)
      const guessed = !who && living && !playerDesc(c0.desc) ? guessTemplate(c0.desc, r.id) : undefined;
      const t = who ? npcs!.template(who) : guessed;
      if (!t) { shown.push(part); continue; }
      shown.push(part); tplOf.set(part, { t, members: [part], guessed: guessed ? [part] : [], known: who ?? undefined });
    }
  }
  // (coins and odds and ends are one card each, put where the game first listed them: room order within each row)
  let coinSlot: HTMLElement | null = null, litterSlot: HTMLElement | null = null;
  const slot = () => { const s = document.createElement('span'); row.append(s); return s; };
  const nthOf = new Map<string, number>(); // (which of its description each card is, in the room's order: its ordinal)
  for (const part of shown) {
    const c = counted(part);
    const nth = c.n === 1 ? (nthOf.set(c.desc, (nthOf.get(c.desc) ?? 0) + 1), nthOf.get(c.desc)!) : 1;
    if (isCoins(c.desc)) { coins.push(part); coinSlot ??= slot(); continue; }
    if (!/^[A-Z][a-z'-]+/.test(part.trim()) || /^(?:A|An|The|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Several|Many)\b/.test(part.trim())) {
      const living = npcs ? npcs.find(c.desc) ?? npcHere(c.desc, r.id) : undefined;
      if (!living && !/^corpses? of\b/i.test(c.desc) && junk(part)) { litter.push(part); litterSlot ??= slot(); continue; }
    }
    const card = document.createElement('div');
    const thumb = document.createElement('div'); thumb.className = 'here-thumb';
    const label = document.createElement('div'); label.className = 'here-label';
    let kind: 'npc' | 'player' | 'object' | 'unknown' | 'corpse' = 'unknown', key = '', open: (() => void) | null = null, name = c.desc;
    // a corpse isn't anything of its own: the creature it was, crossed out
    const dead = /^corpses? of (?:an? |the )?(.+)$/i.exec(c.desc)?.[1];
    if (dead) {
      const was = npcs ? npcs.find(dead) ?? npcHere(dead, r.id) : undefined;
      card.className = 'here-card here-corpse';
      thumb.textContent = (dead[0] ?? '?').toUpperCase();
      label.textContent = `corpse${c.n > 1 ? 's' : ''} of ${was?.name ?? dead}`;
      hereCount(card, c.n);
      card.title = `${part}${was ? ' (click: the creature it was)' : ''}`;
      if (was) { card.classList.add('clickable'); card.onclick = () => showNpc(was.id, dead); }
      card.append(thumb, label);
      row.append(card);
      void (async () => {
        let url = await herePic(`mob:${dead}`);
        if (!url && was) for (const d of was.descs) { url = await herePic(`mob:${d}`); if (url) break; }
        if (url) { const img = document.createElement('img'); img.className = 'here-thumb'; img.src = url; img.alt = ''; thumb.replaceWith(img); }
      })();
      continue;
    }
    const named = /^[A-Z][a-z'-]+/.exec(part.trim())?.[0];
    const person = (named && !/^(?:A|An|The|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Several|Many)$/.test(named) ? players?.find(named) : undefined)
      ?? (playerDesc(c.desc) ? players?.find(c.desc) : undefined); // (one not introduced yet, known by description)
    const npc = !person && npcs ? npcs.find(c.desc) ?? npcHere(c.desc, r.id) : undefined;
    const obj = !person && !npc && equipment ? equipment.find(oneOfItem(c.desc)) : undefined;
    if (person) { kind = 'player'; name = person.name ?? c.desc; key = playerPicKey(person); open = () => showPlayer(person.id); }
    else if (npc) { kind = 'npc'; name = npc.name ?? c.desc; key = `mob:${c.desc}`; open = () => showNpc(npc.id, c.desc); }
    else if (obj) { kind = 'object'; name = obj.name; key = `obj:${obj.name}`; open = () => { showItem(obj.id); }; }
    card.className = `here-card here-${kind}`;
    thumb.textContent = kind === 'unknown' ? '?' : (name[0] ?? '?').toUpperCase();
    label.textContent = name;
    hereCount(card, c.n); // (on the picture, not after the name, which a long one cut off)
    // someone living: their broad kind above the portrait ("dwarf"), and below just what sets them apart ("serene swarthy male")
    const living = kind === 'npc' || kind === 'player' || !!tplOf.get(part) || (kind === 'unknown' && (seen.living ? seen.living.includes(c.desc) : livingGuess(part, r.id)));
    if (living) {
      card.dataset.living = '1';
      const sk = splitKind(kind === 'player' ? person?.descs[0] ?? c.desc : c.desc);
      if (kind === 'player') {
        // a player: their name above the portrait (white, bold), what they look like below
        const top = document.createElement('div'); top.className = 'here-class here-pname'; top.textContent = person?.name ?? sk.kind ?? '';
        card.append(top);
        card.classList.add('has-class');
        label.textContent = person?.name ? (person.descs[0] ?? '') : sk.rest || c.desc;
      } else if (sk.kind) {
        // (how many: with the kind, "runt ×6")
        const cls = document.createElement('div'); cls.className = 'here-class'; cls.textContent = sk.kind;
        card.append(cls);
        card.classList.add('has-class');
        label.textContent = name.toLowerCase() === c.desc.toLowerCase() && sk.rest ? sk.rest : name;
      }
      // one of a template's many: its template's name beneath, not its own adjectives (right-click to rename it)
      const tp = tplOf.get(part);
      if (tp) {
        label.textContent = tp.t.name;
        card.classList.add('here-template');
        card.title = `${tp.t.name}${tp.members.length > 1 || c.n > 1 ? ` ×${c.n}` : ''}: ${tp.members.join(', ')}${tp.guessed.length ? `\n(${tp.guessed.length === tp.members.length ? 'not examined: a guess' : `${tp.guessed.length} not examined: guessed`} from how the room names ${tp.guessed.length === 1 ? 'him' : 'them'} and where)` : ''}\n(one picture for them all; right-click to rename the ${tp.t.named ? 'template' : 'template, named by ScottMud for now'})`;
        if (tp.guessed.length === tp.members.length) card.classList.add('here-guessed');
        if (kind === 'unknown') { kind = 'npc'; card.className = card.className.replace('here-unknown', 'here-npc'); }
        card.oncontextmenu = ev => { ev.preventDefault(); renameTemplateInline(label, tp.t); };
      }
    } else if (kind === 'object' || kind === 'unknown') {
      // a thing: its broad class above (the game's own word for it when the Codex has one: the short broad cutlass is a
      // "sword"), and below what sets it apart, or its whole name when the class isn't part of it
      const plain = (x: string) => x.toLowerCase().replace(/^(?:a |an |the )?(?:pair|set|suit) of /, '');
      const sk = splitKind(plain(name));
      const clsWord = (obj?.classWord ?? sk.kind).toLowerCase();
      if (clsWord) {
        const cls = document.createElement('div'); cls.className = 'here-class'; cls.textContent = clsWord;
        card.append(cls);
        card.classList.add('has-class', 'thing');
        const same = sk.kind === clsWord || sk.kind === clsWord.replace(/s$/, '');
        // (what's left of its name as written: "friendly WELCOME" from "friendly WELCOME poster")
        const ws = name.replace(/^(?:a |an |the )?(?:pair|set|suit) of /i, '').split(/\s+/);
        const at = ws.map(w => w.toLowerCase().replace(/[.,]/g, '')).lastIndexOf(sk.kind) >= 0 ? ws.map(w => w.toLowerCase().replace(/[.,]/g, '')).lastIndexOf(sk.kind) : ws.findIndex(w => w.toLowerCase().startsWith(sk.kind));
        const rest = at > 0 ? ws.slice(0, at).join(' ') : '';
        label.textContent = same && rest ? rest : name;
      }
    }
    card.title = kind === 'unknown' ? `${part}: not in the Codex yet` : `${part}: ${kind === 'npc' ? 'Codex · NPCs' : kind === 'player' ? 'Codex · Players' : 'Codex · Objects'} (click to open)`;
    if (open) { card.classList.add('clickable'); card.onclick = open; }
    // a mob he could fight, here now: Shift-click attacks it (a sword for the cursor while Shift is held), by the
    // ordinal the game's parser picks it by over everyone here its words fit ("kill second nasty orc"); a card for a
    // stack of them attacks its first
    if (live && kind === 'npc' && isMobDesc(c.desc, r.id)) {
      const first = c.desc;
      card.dataset.mob = '1';
      card.title += '\nShift-click: attack it.';
      card.onclick = ev => {
        if (!ev.shiftKey) { open?.(); return; }
        ev.preventDefault();
        if (!connected) return;
        void attackMob(first, nth, w => sendCommand(`kill ${w}`));
      };
    }
    // right-click: fixed here (hidden) or not
    if (kind === 'object' || kind === 'unknown') {
      const isF = fixed.includes(part);
      if (isF) card.classList.add('here-fixed');
      card.oncontextmenu = ev => { ev.preventDefault(); setFixed(r.id, part, isF ? 'loose' : 'fixed'); tell(isF ? `"${c.desc}" counts as something loose here now (shown in In this room).` : `"${c.desc}" counts as fixed here now (left out of In this room).`); };
      card.title += isF ? '\n(fixed here: right-click if it isn\'t)' : '\n(right-click: it\'s fixed here, leave it out)';
      // something loose: dragged onto his inventory (or one of his containers) to pick it up
      if (!isF) {
        card.draggable = true;
        card.addEventListener('dragstart', e => { e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify({ name: c.desc, from: GROUND })); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
        card.addEventListener('dragend', () => card.classList.remove('dragging'));
        card.title += '\nDrag onto your inventory or a container to pick it up.';
      }
    }
    card.append(thumb, label);
    // how hard a fight it looks: a five-step meter across the bottom of its picture. Each copy here sized up on its own
    // (sizeUpRoom): the hardest of them. None yet: how its kind's copies have varied (a faint bar at each step, as
    // strong as that step is common). Never fought sized up: its kind's last "compare stats with", as before.
    const diff = npc && npcs ? npcs.difficulty(npc) : null;
    const copies: { name: string; rank?: number; cls: number | null }[] = [];
    // (this card's own copy: the nth of its description here)
    if (npc && live) copies.push({ name: (nthOf.get(c.desc) ?? 1) > 1 || (livingCounts(r.id).get(c.desc) ?? 1) > 1 ? `${c.desc} (${ORDINALS[nth - 1] ?? nth})` : c.desc, rank: copyRank(r.id, c.desc, nth), cls: copyClass(r.id, c.desc, nth) });
    const known = copies.filter(x => x.rank !== undefined);
    const spread = npc && npcs ? npcs.spread(npc) : null;
    const meterOf = (level: number, rough: boolean) => {
      const meter = document.createElement('div');
      meter.className = `here-diff d${level}${rough ? ' rough' : ''}`;
      for (let i = 0; i < 5; i++) { const pip = document.createElement('span'); if (i <= level) pip.className = 'on'; meter.append(pip); }
      card.append(meter);
    };
    if (known.length) {
      const level = Math.max(...known.map(x => rankLevel(x.rank!)));
      meterOf(level, known.length < copies.length);
      card.title += `\n\nSized up just now${copies.length > 1 ? ' (the meter shows the hardest)' : ''}:\n${copies.map(x => `${x.name}: ${x.rank === undefined ? 'not yet' : `${x.cls !== null ? `a ${className(x.cls)}, ` : ''}${RANK_LABELS[rankLevel(x.rank)]}`}`).join('\n')}`;
    } else if (spread) {
      const meter = document.createElement('div');
      meter.className = 'here-diff spread';
      const most = Math.max(...spread.count);
      for (let i = 0; i < 5; i++) { const pip = document.createElement('span'); pip.className = `s${i}`; pip.style.opacity = spread.count[i] ? `${0.25 + 0.75 * (spread.count[i] / most)}` : '0'; meter.append(pip); }
      card.append(meter);
      card.title += `\n\nNot sized up yet: ${live ? 'it will be in a moment' : 'Scar isn\'t here'}. ${spreadText(spread)}`;
    } else if (diff) meterOf(diff.level, diff.rough || diff.stale);
    if (diff && !known.length && !spread) card.title += `\n\nLooks ${diff.label === 'even' ? 'like an even match' : diff.label} for Scar${diff.rough ? ' (rough: his appraise enemy is untrained)' : ''}${diff.stale ? ' (sized up before his appraise improved)' : ''}:\n${diff.lines.join('\n')}`;
    if (npc && (diff || known.length || spread)) {
      const xp = killXpText(npc!);
      if (xp) card.title += `\n\nA kill: ${xp}`;
      const sp = combatLog?.specialsOf(npcs!.kindKey(npc!)) ?? [];
      if (sp.length) card.title += `\n\nSpecial moves seen: ${sp.slice(0, 3).map(([m, k]) => { const h = combatLog?.specialHurtText(npcs!.kindKey(npc!), m, scarMaxHp() ?? undefined); return `${m.replace('{foe}', 'it')} (×${k}${h ? `, ${h}` : ''})`; }).join('; ')}`;
    }
    if (kind === 'object' || kind === 'unknown') card.className += rarityClass(c.desc);
    row.append(card);
    // its picture, if there is one (an NPC's, by this description or another it goes by)
    const tpl = tplOf.get(part)?.t ?? (npc ? npcs?.template(npc) : undefined);
    if (!key && tpl) key = `tpl:${tpl.id}`; // (a guessed one: its template's picture)
    if (key) void (async () => {
      // (a template's one picture first: every one of them shows the same; else its own)
      let url = tpl ? await herePic(`tpl:${tpl.id}`) : null;
      url ??= await herePic(key);
      if (!url && npc) for (const d of npc.descs) { url = await herePic(`mob:${d}`); if (url) break; }
      if (url) { const img = document.createElement('img'); img.className = 'here-thumb'; img.src = url; img.alt = ''; thumb.replaceWith(img); }
    })();
  }
  lumpCard(row, '🪙', 'coins', coins);
  if (coinSlot) coinSlot.replaceWith(row.lastElementChild!);
  lumpCard(row, '🦴', `odds and ends ×${lumpCount(litter)}`, litter);
  if (litterSlot) litterSlot.replaceWith(row.lastElementChild!);
  // players on a row of their own at the top, then NPCs (anything else living), then things; each in the order the game listed them
  const groups: Record<'player' | 'npc' | 'item', HTMLElement[]> = { player: [], npc: [], item: [] };
  for (const el of [...row.children] as HTMLElement[]) {
    const g = el.classList.contains('here-player') ? 'player' : el.classList.contains('here-npc') || el.dataset.living === '1' ? 'npc' : 'item';
    groups[g].push(el);
  }
  row.remove();
  for (const g of ['player', 'npc', 'item'] as const) {
    if (!groups[g].length) continue;
    const r2 = document.createElement('div'); r2.className = `here-row here-row-${g}`;
    r2.append(...groups[g]);
    box.append(r2);
  }
  // (the room panel: only when there's something to show)
  box.hidden = !box.querySelector('.here-card');
  // (at the next frame, once: reading its height here forced a layout of the whole window at every room render)
  if (!placeFrame) placeFrame = requestAnimationFrame(() => { placeFrame = 0; placeRoomPanel(); });
}
let placeFrame = 0;
/**
 * The room panel's place: its bottom half a card's height above the game panel's bottom (the control bar), growing
 * upward as rows are added; never above the top bar.
 */
function placeRoomPanel() {
  const box = document.getElementById('room-here'), pane = document.getElementById('room-pane');
  if (!box || !pane || box.hidden) return;
  // (its width: three cards narrower than half the game panel, wider (up to half) only as far as a row of cards needs
  // to sit unwrapped; the description wraps to whatever it is. The player's wish, 2026-12-27)
  const root = getComputedStyle(document.documentElement), px = (v: string, d: number) => parseFloat(root.getPropertyValue(v)) || d;
  const cw = px('--card-w', 72), gap = px('--card-gap', 6), full = pane.clientWidth * 0.5, chrome = box.offsetWidth - box.clientWidth + 20; // (border, scrollbar, and its 10px padding each side)
  const most = Math.max(0, ...[...box.querySelectorAll('.here-row')].map(r => r.querySelectorAll(':scope > .here-card').length));
  const want = Math.min(full, Math.max(full - 3 * (cw + gap), most ? most * cw + (most - 1) * gap + chrome : 0));
  if (Math.abs(box.offsetWidth - want) > 1) box.style.width = `${Math.round(want)}px`;
  const H = pane.clientHeight, h = box.offsetHeight;
  const card = px('--card-h', 104);
  box.style.top = `${Math.max(42, H - card / 2 - h)}px`;
}
{ const ro = new ResizeObserver(() => placeRoomPanel()); for (const id of ['room-here', 'room-pane']) { const el = document.getElementById(id); if (el) ro.observe(el); } }

/**
 * Codex maintenance (always on): everything examined is followed up, out of sight. Someone living: "compare
 * stats with" them (appraising them says nothing). An object Scar carries or that lies in the room (never the
 * room's fixed features): appraised, its hints chased ("carvings on the handle": exa carvings, read carvings),
 * all of it kept on its Codex · Objects entry, then a small picture painted for it, and the room's "In this room"
 * refreshed. Always on (Gemini's price is no object for the Codex; a picture already painted is never painted again).
 */
/** A quiet command and its reply; never waits more than 10 s (a lost reply mustn't stall what follows). */
const q = (cmd: string, fold?: ReturnType<Output['fold']>) => new Promise<string>(res => { let done = false; const t = window.setTimeout(() => { if (!done) { done = true; res(''); } }, 10_000); quietly(cmd, r => { if (!done) { done = true; window.clearTimeout(t); res(r); } }, false, fold); });
// (whole words: "There is nothing lovely about…" is a description, not "There is no breastplate here")
const USELESS = /^(?:you find no\b|you see no\b|there is no\b|there are no\b|examine what|read what|what\?|you cannot read|you can't read|appraise what)/i;
let describing: Promise<void> = Promise.resolve();
const comparedThisSession = new Set<string>();
/** What the player asked to have recorded afresh (/fresh): its examine's words, until that examine is answered. */
let freshAsked: { target: string; at: number } | null = null;
function describeFollow(e: { cmd: string; reply: string; roomId: string; by: string; fresh?: boolean }) {
  // (Claude's own "compare stats with …": that one's done, whoever sent it)
  const cs = /^compare stats with\s+(.+)$/i.exec(e.cmd.trim());
  if (cs) { const n = npcs ? npcHere(cs[1].trim(), e.roomId) : undefined; comparedThisSession.add(n?.id ?? cs[1].trim().toLowerCase()); }
  if (!connected || (e.by !== 'player' && e.by !== 'claude')) return;
  const m = /^(?:exa|examine|x|look at|l at)\s+(.+)$/i.exec(e.cmd.trim());
  if (!m || !e.reply.trim() || USELESS.test(e.reply.trim())) return;
  let target = m[1].trim();
  // (what's recorded already is left alone, unless he asked for it afresh)
  if (e.by === 'player' && freshAsked?.target === target.toLowerCase()) { e.fresh = Date.now() - freshAsked.at < 60_000; freshAsked = null; }
  // ("exa third thing": who or what that was, by the examine's words or the room's count; a thing that can't be
  // told isn't followed up: there's no name to file it by)
  const tn = thingNumber(target);
  if (tn) {
    const st = thingStack(e.roomId);
    const who = looksLiving(e.reply) ? examinedDesc(e.reply) ?? (st ? thingAtNow(e.roomId, st, tn) : null) : null;
    if (!who) return;
    target = who;
  }
  if (e.by === 'claude' && claudePanel?.running && looksLiving(e.reply)) { codexPortrait(e.reply, target); const d = examinedDesc(e.reply); window.setTimeout(() => { const pl = d && playerDesc(d) ? players?.find(d) : undefined; if (pl) void codexPlayerPortrait(pl); }, 600); }
  // Claude's examines, while it's at work: ScottMud sends nothing in among its commands (their replies would
  // cross). Someone living: Claude is told to size it up itself (codexNote, in its command's result); something
  // Scar holds: followed up here once Claude's run is over.
  if (e.by === 'claude' && claudePanel?.running) {
    if (looksLiving(e.reply)) return;
    if (examinedObject(target, e.reply, e.roomId, true) && !codexLater.some(x => x.cmd === e.cmd)) codexLater.push({ ...e, by: 'player' });
    return;
  }
  // someone living: painted if it has no picture yet (codex maintenance is the player's say-so for that)
  if (looksLiving(e.reply)) codexPortrait(e.reply, target);
  // a player: their own portrait (after the Players list has filed this examine)
  if (looksLiving(e.reply)) { const d = examinedDesc(e.reply); window.setTimeout(() => { const pl = d && playerDesc(d) ? players?.find(d) : players?.find(target); if (pl && (pl.status === 'player' || pl.status === 'likely')) void codexPlayerPortrait(pl); }, 600); }
  // someone living: sized up (appraising a creature tells nothing)
  if (looksLiving(e.reply)) {
    // (the one this examine filed: by its own description, not whichever NPC the typed word fits)
    const said = examinedDesc(e.reply);
    const n = npcs ? (said ? npcs.find(said) : undefined) ?? (lastExamined && Date.now() - lastExamined.at < 5000 ? npcs.get(lastExamined.id) : undefined) ?? npcHere(target, e.roomId) : undefined;
    const key = n?.id ?? target.toLowerCase();
    if (!e.fresh && (comparedThisSession.has(key) || n?.appraisals?.length)) return;
    comparedThisSession.add(key);
    const fold = sizingFold([n?.descs[0] ?? target]);
    describing = describing.then(async () => { const reply = await q(`compare stats with ${tn ? m[1].trim() : target}`, fold); fileCompare(reply, e.roomId, n, target); });
    return;
  }
  // an object: only one Scar carries or that lies in the room (not the room's fixed features)
  // only what Scar holds: the game won't appraise anything else (not in a container, not on the floor)
  const name = examinedObject(target, e.reply, e.roomId, true);
  if (!name || !equipment) {
    // (not on the lists: it may have come some way ScottMud doesn't follow, "pay for armour", a reward, a gift; the
    // inventory read again first, then once more)
    if (!(e as { retried?: boolean }).retried && equipment) { quietly('i', () => describeFollow({ ...e, retried: true } as typeof e)); return; }
    tell(`Codex maintenance: "${target}" isn't something Scar holds, so it isn't filed (the game only appraises what's in his hands or inventory; take it out or pick it up, then examine it again).`);
    return;
  }
  // (what its examine says is worn or wielded is gear, whatever its name: "The twisted elven skull is made to be worn on
  // the head", lib/wearable_item.c; "The <type> can be wielded …", std/weapon.c)
  const isGear = /\bis made to be worn\b|\bcan be wielded\b/i.test(e.reply);
  if (!isGear && junk(name)) { tell(`Codex maintenance: the ${name} is odds and ends, not filed (nothing about it marks it out, and no quest is after it).`); return; }
  const word = splitOrdinal(target) ? target : itemNoun(name); // (as he was just asked about it)
  equipment.learnWords(name, splitOrdinal(target)?.rest ?? target, true); // (the game took it: the examine worked)
  // recorded already: left alone, without a word (only a picture it never got is painted)
  if (!e.fresh && equipment.recorded(name)) { void describeFollowPicture(name, e.reply); return; }
  const queued = describingCount++;
  if (queued) tell(`Codex maintenance: the ${name} is queued (${queued} ahead of it).`);
  // (the limit is called off when the job ends: left running, it said "gave up on" everything two minutes after it was filed)
  let limit: number | undefined;
  describing = describing.then(() => Promise.race([new Promise<void>(res => { limit = window.setTimeout(() => { tell(`Codex maintenance: the ${name} still isn't finished after two minutes (its answers or its picture), so the next one goes ahead.`); res(); }, 120_000); }), (async () => {
    tell(`Codex maintenance: learning all about the ${name}…`);
    // its hints: markings on it (carvings, runes, an inscription: examined, then read) and parts of it
    // (handle, hilt, gem, lid: examined once), followed one level further; never what it's compared to
    // ("suited for cramped conditions like in a forest")
    const MARKS = /^(?:carvings?|inscriptions?|runes?|engravings?|etchings?|markings?|marks?|symbols?|glyphs?|letters?|words?|writing|script|labels?|seals?|crests?|emblems?|sigils?|insignias?|signatures?|stamps?|initials?|motto|pattern|patterns|design|designs|picture|pictures|map)$/;
    const PARTS = /^(?:handle|hilt|grip|pommel|guard|crossguard|blade|edge|point|tip|shaft|haft|head|sheath|scabbard|gems?|jewels?|stones?|crystal|lid|lock|clasp|buckle|strap|chain|pendant|cover|spine|pages?|binding|band|setting|hinge|latch|cork|stopper|label|bottom|base|back|inside|lining|pocket|pouch|string|feather|fletching)$/;
    const own = new Set(name.split(/[\s-]+/));
    const details: { cmd: string; text: string }[] = [];
    const asked = new Set<string>();
    const chase = async (text: string, depth: number) => {
      // nouns in a comparison ("like in a forest", "as a farmer would") aren't about it
      const about = text.replace(/\b(?:like|as|than|such as|resembling|similar to|suited for|suitable for|used for|meant for|made for)\b[^.]*\./gi, '.');
      for (const noun of nounsIn(about).filter(x => !own.has(x) && (MARKS.test(x) || PARTS.test(x))).slice(0, 4)) {
        if (asked.has(noun) || asked.size >= 8) continue;
        asked.add(noun);
        const mark = MARKS.test(noun);
        let cmd = `exa ${noun}`, reply = await q(cmd);
        if (USELESS.test(reply.trim()) && mark) { cmd = `exa ${noun} on ${word}`; reply = await q(cmd); }
        if (USELESS.test(reply.trim())) continue;
        details.push({ cmd, text: reply.trim() });
        if (mark || /\b(?:carv|inscri|rune|writ|letter|engrav|etch|words?\b|script|symbol|glyph)/i.test(reply)) {
          const r2 = await q(`read ${noun}`);
          if (!USELESS.test(r2.trim())) details.push({ cmd: `read ${noun}`, text: r2.trim() });
        }
        if (depth < 1) await chase(reply, depth + 1);
      }
    };
    await chase(e.reply, 0);
    // appraised (unless it already is): what files it
    const known = equipment!.find(name);
    if (e.fresh || !known?.readings.length) {
      // the word the player used first (the game took it), then the Codex's
      const ap = await new Promise<string>(res => { let done = false; const t = window.setTimeout(() => { if (!done) { done = true; res(''); } }, 20_000); appraiseObject(name, r => { if (!done) { done = true; window.clearTimeout(t); res(r); } }); });
      if (USELESS.test(ap.trim())) tell(`Codex maintenance: the game wouldn't appraise the ${name}. It's filed from its examine for now.`);
      else { const it = equipment!.appraised(name, ap); supplies?.keepFromText(it?.name ?? name, ap); }
    }
    const it = equipment!.described(name, e.reply, details);
    if (ownsSpare(it)) compareWithMine(it); // (one of his own, not on him: better than what he has on?)
    tell(`Codex maintenance: the ${it.name} is filed in the Codex · Objects${details.length ? ` with ${details.length} more thing${details.length === 1 ? '' : 's'} found on it` : ''}.`);
    await describeFollowPicture(it.name, e.reply, details);
    renderHere(); renderInventory();
  })()])).catch(err => { console.warn('codex maintenance', err); tell(`Codex maintenance stopped on the ${name}: ${err instanceof Error ? err.message : String(err)}`); }).finally(() => { window.clearTimeout(limit); describingCount = Math.max(0, describingCount - 1); });
}
let describingCount = 0;
/** A player's picture key: by their Players entry (stays the same once they give their name). */
const playerPicKey = (p: Person) => (p.id === SELF ? `${portraitKey()}:card` : `player:${p.id}`);
/** Scar himself, as his card's portrait is painted: as his Character panel knows him, in what he wears and wields now. */
const selfCard = (): Person | null => (character?.data.name ? selfPerson(character.data, wornGear()) : null);
/** His card's portrait: his face is that of his first portrait (the Character panel's keeps to it too); with none, features of his own, kept. */
async function selfPicture(p: Person): Promise<{ prompt: string; refs?: string[] }> {
  p = selfCard() ?? p; // (in what he wears now, not when the card was drawn)
  for (const k of [`${portraitKey()}:base`, portraitKey()]) if (await herePic(k)) return { prompt: portraitPrompt(p, undefined, true), refs: [k] };
  const at = `selfFace:${portraitKey()}`, kept = localStorage.getItem(at);
  const face: Face = kept ? JSON.parse(kept) as Face : newFace(portraitKey(), players.all.flatMap(x => (x.face ? [x.face] : [])));
  if (!kept) localStorage.setItem(at, JSON.stringify(face));
  return { prompt: portraitPrompt(p, face) };
}
const playerPainting = new Set<string>();
/**
 * Codex maintenance: a player just examined, or in the Who panel, with no picture yet: painted once (playerpicture.ts).
 * Never painted again by itself (Gemini costs money).
 */
async function codexPlayerPortrait(p: Person) {
  if (!described(p) || await herePic(playerPicKey(p))) return;
  if (!(await mud.geminiHasKey().catch(() => false))) return;
  await paintPlayer(p, 'Codex maintenance: painting');
}
/** Paint them now, over any picture they have (kept if this fails): the player's say-so, or codex maintenance's first. */
async function paintPlayer(p: Person, saying = 'Painting'): Promise<string | null> {
  const key = playerPicKey(p), who = p.name ?? p.descs[0] ?? 'this adventurer';
  if (playerPainting.has(key) || REPLAY) return null;
  playerPainting.add(key);
  try {
    if (!(await mud.geminiHasKey().catch(() => false))) { tell('No Gemini key, so no portrait. Add one in Settings → Pictures.'); return null; }
    tell(`${saying} ${who}…`);
    const { prompt, refs } = p.id === SELF ? await selfPicture(p) : { prompt: portraitPrompt(p, players.faceOf(p, newFace)), refs: undefined };
    const res = await mud.imageGenerate(key, prompt, settings.pictures?.model ?? '', '1:1', refs);
    if (!res.ok) { tell(`Couldn't paint ${who} (${res.error}).`); return null; }
    herePics.delete(key); tell(`The portrait of ${who} is ready.`); renderHere(); whoView?.render();
    return res.dataUrl;
  } catch (e) { tell(`Couldn't paint ${who} (${e instanceof Error ? e.message : String(e)}).`); return null; }
  finally { playerPainting.delete(key); playersView?.render(); if (cardOpen('player')) playerCard?.render(); }
}
/** Right-click on a card in the Who panel: their portrait painted, or painted again. */
async function whoMenu(ev: MouseEvent, p: Person) {
  ev.preventDefault();
  const has = !!(await herePic(playerPicKey(p))), busy = playerPainting.has(playerPicKey(p));
  document.getElementById('inv-menu')?.remove();
  const m = document.createElement('div'); m.id = 'inv-menu'; m.className = 'inv-menu';
  const b = document.createElement('button'); b.type = 'button'; b.disabled = busy;
  b.textContent = busy ? 'Painting…' : has ? '↻ Repaint portrait' : '🖌 Paint portrait';
  b.onclick = () => { m.remove(); void paintPlayer(p); };
  m.append(b);
  m.style.left = `${Math.min(ev.clientX, window.innerWidth - 170)}px`; m.style.top = `${Math.min(ev.clientY, window.innerHeight - 60)}px`;
  document.body.append(m);
  const away = (e: Event) => { if (!m.contains(e.target as Node)) { m.remove(); window.removeEventListener('mousedown', away, true); } };
  window.addEventListener('mousedown', away, true);
}
/** A description the Players list takes for a player (or a likely one): never filed on an NPC, never painted as one. */
function playerDesc(desc: string | undefined): boolean { const st = desc ? players?.find(desc)?.status : undefined; return st === 'player' || st === 'likely'; }
/** Codex maintenance: an NPC or mob just examined (and filed) with no picture of it yet: painted, once (by its description). */
function codexPortrait(reply: string, target?: string) {
  if (!npcs) return;
  const said = examinedDesc(reply);
  // (an examine that opens in prose, "The eyes of this elf tell tales…", as a captain's or a shopkeeper's does,
  // names no short description: the NPC it was just filed on, else the one here the typed word fits)
  if (!said) { window.setTimeout(() => { const n = lastExamined && Date.now() - lastExamined.at < 5000 ? npcs!.get(lastExamined.id) : target ? npcHere(target, mapper.current?.id) : undefined; const d = n?.descs[0] ?? n?.called; if (n && d) paintNpcFor(n, d); }, 400); return; }
  const n = npcHere(said, mapper.current?.id) ?? npcs.find(said);
  if (n) paintNpcFor(n, said);
}
function paintNpcFor(n: import('./npcs').Npc, desc: string) {
  if (!npcs || playerDesc(desc)) return;
  // one of a template's many: the template's one picture, never one for each of them
  const t = npcs.template(n);
  if (t) { void paintTemplate(t, 'Codex maintenance'); return; }
  void mud.imageLoad(`mob:${desc}`).catch(() => null).then(pic => {
    if (pic) return;
    tell(`Codex maintenance: painting ${npcs!.label(n)}…`);
    void foePicture({ desc, since: Date.now() } as Foe).then(() => { if (foePics.get(`mob:${desc}`)) { herePics.delete(`mob:${desc}`); tell(`Codex maintenance: a picture of ${npcs!.label(n)} is ready.`); renderHere(); } else if (foeErrors.get(`mob:${desc}`)) tell(`Codex maintenance: couldn't paint ${npcs!.label(n)} (${foeErrors.get(`mob:${desc}`)}).`); });
  });
}
/** Where a room is, for naming a template: its area, else its zone. */
function placeName(roomId: string | undefined): string | undefined {
  const r = roomId ? mapper.data.rooms[roomId] : undefined;
  if (!r) return undefined;
  // its area; else the place its own text names ("the central courtyard of Fort Sybarus"); else its zone
  const named = (t: string | undefined) => {
    for (const m of (t ?? '').matchAll(/\b(?:of|in|at|to|near|outside|inside)\s+((?:[A-Z][a-z'-]+\s){0,2}[A-Z][a-z'-]+)/g)) {
      const p = m[1].replace(/^(?:The|A|An)\s+/, '');
      if (p.split(' ').length >= 1 && !/^(?:The|A|An|You|Your|He|She|It|They|This|That|North|South|East|West)$/.test(p) && p.length > 3) return p;
    }
    return undefined;
  };
  return mapper.areaOf(r)?.name ?? named(r.short) ?? named(r.name) ?? named(r.desc) ?? (r.zone ? mapper.zoneTitle(r.zone) : undefined);
}
/**
 * A template's one picture (painted once, from what its members share: none of one guard's own beard or eyes).
 * Never painted again by itself once it has one.
 */
const templatePainting = new Set<string>();
async function paintTemplate(t: import('./npcs').NpcTemplate, who = 'Codex', repaint = false): Promise<string | null> {
  const key = `tpl:${t.id}`;
  if (!repaint) { const have = await herePic(key); if (have) return have; }
  if (templatePainting.has(key) || !(await mud.geminiHasKey().catch(() => false))) return null;
  templatePainting.add(key);
  tell(`${who}: painting the ${t.name} (one picture for every one of them)…`);
  const prompt = [
    'A painterly fantasy illustration of a typical member of this kind of creature: its whole figure in natural light against a plain muted background, neither cute nor horrifying. A square picture, the figure centred in it. No text, no lettering, no frames, no other figures.',
    `Who: a ${t.gender ? `${t.gender} ` : ''}${t.kind}${t.role ? `, a ${t.role}` : ''}${t.place ? ` of ${t.place}` : ''}.`,
    `What every one of them is like: ${t.lines.join(' ').replace(/\s+/g, ' ').slice(0, 700)}`,
    'Give it an ordinary face and build for its kind, nothing that marks out one individual.',
  ].join('\n\n');
  try {
    if (repaint) await mud.imageDelete(key).catch(() => undefined);
    const res = await mud.imageGenerate(key, prompt, settings.pictures?.model ?? '', '1:1').catch(err => ({ ok: false as const, error: String(err) }));
    herePics.delete(key);
    if (res.ok) { tell(`${who}: the ${t.name}'s picture is ready.`); renderHere(); encounterView?.render(); return res.dataUrl; }
    tell(`${who}: couldn't paint the ${t.name} (${res.error}).`);
    return null;
  } finally { templatePainting.delete(key); }
}

/** What Claude examined (that Scar holds) while it worked, for codex maintenance once it's done. */
const codexLater: { cmd: string; reply: string; roomId: string; by: string }[] = [];
function codexCatchUp() {
  if (claudePanel?.running) return;
  const todo = codexLater.splice(0);
  if (todo.length) tell(`Codex maintenance: following up ${todo.length} thing${todo.length === 1 ? '' : 's'} Claude examined.`);
  for (const e of todo) describeFollow(e);
}
/**
 * Codex maintenance, on Claude's own examine (while it works): what to do next, for the command's result
 * (Claude sends it itself, so nothing crosses). Someone living never sized up: compare stats.
 */
function codexCompare(cmd: string, reply: string): string | undefined {
  if (!connected) return undefined;
  const m = /^(?:exa|examine|x|look at|l at)\s+(.+)$/i.exec(cmd.trim());
  if (!m || !reply.trim() || USELESS.test(reply.trim()) || !looksLiving(reply)) return undefined;
  const target = m[1].trim();
  const n = npcs ? npcHere(target, mapper.current?.id ?? '') : undefined;
  if (n?.appraisals?.length || comparedThisSession.has(n?.id ?? target.toLowerCase())) return undefined;
  if (players?.find(target)?.status === 'player') return undefined;
  if (n) comparedThisSession.add(n.id);
  return target;
}

/** Paint an object's picture again (the player asked: the Objects codex's ↻, or by name): the old one goes first. */
async function repaintObject(name: string): Promise<boolean> {
  const it = equipment?.find(name);
  if (!it) return false;
  const key = `obj:${it.name}`;
  await mud.imageDelete(key).catch(() => undefined);
  herePics.delete(key);
  try { await describeFollowPicture(it.name, it.desc ?? it.readings.at(-1)?.text ?? it.name); }
  finally { equipmentView?.render(); itemCard?.render(); } // (both: the Codex window and the item card, either may be the one open)
  return !!(await mud.imageLoad(key).catch(() => null));
}

/** Codex maintenance's last step: a small picture of the object (cheaper: objects are shown small), unless it has one. */
async function describeFollowPicture(name: string, look: string, details: { cmd: string; text: string }[] = equipment?.find(name)?.details ?? []) {
  const it = equipment?.find(name);
  if (!it) return;
  {
    const e = { reply: look };
    const key = `obj:${it.name}`;
    if (!(await mud.imageLoad(key).catch(() => null)) && await mud.geminiHasKey().catch(() => false)) {
      const s = { ...DEFAULT_PICTURES, ...(settings.pictures ?? {}) };
      const prompt = [
        `A painterly fantasy illustration of a single object, centred, filling most of a square picture, brightly and evenly lit, on a plain light background (warm pale parchment or soft cream), so it stands out clearly at a small size. A soft shadow under it. No text, no lettering, no hands, no people, no frame, no dark backdrop.`,
        `Object: ${it.name}.`,
        `What it looks like: ${e.reply.replace(/\s+/g, ' ').trim().slice(0, 600)}`,
        details.length ? `Details: ${details.map(d => d.text.replace(/\s+/g, ' ')).join(' ').slice(0, 600)}` : '',
      ].filter(Boolean).join('\n\n');
      const res = await mud.imageGenerate(key, prompt, s.model, '1:1', undefined, '512').catch(err => ({ ok: false as const, error: String(err) }));
      if (res.ok) { herePics.delete(key); tell(`Codex maintenance: a picture of the ${it.name} is ready.`); }
      else tell(`Codex maintenance: couldn't paint the ${it.name} (${res.error}).`);
    }
    renderHere(); renderInventory();
  }
}

/**
 * A heading that folds what's under it (a click), remembered: "In this room", "My inventory", each container.
 * `body` is everything it hides; returns whether it's folded now.
 */
function foldable(head: HTMLElement, key: string, body: () => HTMLElement[]): boolean {
  const folded = localStorage.getItem(`fold:${key}`) === '1';
  const label = head.textContent ?? '';
  head.textContent = `${folded ? '▸' : '▾'} ${label}`;
  head.classList.add('here-fold');
  head.title = folded ? 'Show' : 'Hide';
  head.onclick = () => {
    const now = localStorage.getItem(`fold:${key}`) !== '1';
    localStorage.setItem(`fold:${key}`, now ? '1' : '0');
    head.textContent = `${now ? '▸' : '▾'} ${label}`;
    head.title = now ? 'Show' : 'Hide';
    for (const el of body()) el.hidden = now;
  };
  return folded;
}

/** An empty slot's shadow: a plain silhouette of what goes there (24×24). */
const SLOT_SHAPES: Record<Slot, string> = {
  head: 'M4 15c0-5 3.5-9 8-9s8 4 8 9v1H4zM3 17h18v2H3z',
  face: 'M12 3c4.4 0 8 3.6 8 8.5S16.4 21 12 21s-8-5-8-9.5S7.6 3 12 3zM8 10h3v2H8zm5 0h3v2h-3zm-4 5h6v1.5H9z',
  shoulders: 'M2 14c0-3 2.5-5 6-5h8c3.5 0 6 2 6 5v2h-5v-3H7v3H2z',
  wrists: 'M7 4h10v4H7zm0 6h10v4H7zm2 6h6v4H9z',
  hips: 'M3 8h18v3l-3 2v6h-4l-2-5-2 5H6v-6l-3-2zm11 2h4v4h-4z',
  ankles: 'M8 2h4v12h-4zm-2 13h8l6 3v3H6z',
  ears: 'M9 4a3 3 0 0 1 0 6 3 3 0 0 1 0-6zm0 7l-1.5 5h3zM16 4a3 3 0 0 1 0 6 3 3 0 0 1 0-6zm0 7l-1.5 5h3z',
  neck: 'M5 3c0 6 3 10 7 10s7-4 7-10h-2c0 5-2 8-5 8S7 8 7 3zM12 14l3 3.5-3 3.5-3-3.5z',
  cloak: 'M9 3h6l1 2c2 5 4 11 4 16H4c0-5 2-11 4-16z',
  chest: 'M8 3l-5 3 2 5 2-1v11h10V10l2 1 2-5-5-3c-1 1.5-2 2-4 2s-3-.5-4-2z',
  back: 'M8 4h8a3 3 0 0 1 3 3v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a3 3 0 0 1 3-3zm1 9h6v4H9z',
  arms: 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z',
  hands: 'M7 21v-8L5 9.5a1.2 1.2 0 0 1 2-1.2L8 10V4a1.2 1.2 0 0 1 2.4 0v5h.6V3a1.2 1.2 0 0 1 2.4 0v6h.6V4a1.2 1.2 0 0 1 2.4 0v6h.6V6a1.2 1.2 0 0 1 2.4 0v9l-2 6z',
  finger: 'M12 6a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM9 2h6l-1.5 3h-3z',
  waist: 'M2 10h20v4H2zm8-1.5h4v7h-4zm1.2 1.7v3.6h1.6v-3.6z',
  legs: 'M6 3h12l-1 18h-4l-1-11-1 11H7z',
  feet: 'M6 3h5v11l8 3v4H6z',
  rhand: 'M17 2l3 1-1 3-9.5 9.5 1.5 1.5-1.5 1.5-1.5-1.5-3 3-2-2 3-3-1.5-1.5L6 12l1.5 1.5z',
  lhand: 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z',
};

/**
 * The equipment row, in the Inventory panel above its bars: one square per place on Scar the game has
 * (head, neck, body, hands, each hand…). A thing worn or wielded there shows its Codex picture (or its
 * initial); an empty place, a faint silhouette of what goes there. Several things in one place (a pin
 * under a vest): the last put on shows, the tooltip lists them all.
 */
/** Marked to keep in the game ("keep <item>": the shops won't buy it): a little lock on its card, slot or panel. */
/**
 * keep / unkeep one of his things, from a right-click (the game's keep: no shop takes it, lib/shop.c). Only what's in
 * his hands or worn: keep doesn't reach into a pack. The reply ("Keep protecting …", "Removed keep protection from …")
 * is what marks it (Supplies.keepLine).
 */
async function toggleKeep(raw: string) {
  if (!connected || !supplies) { tell('Scar has to be in the game to keep or unkeep something.'); return; }
  const name = oneOfItem(raw.replace(/\s*\(.*?\)\s*$/, ''));
  const kept = isKeptItem(raw), verb = kept ? 'unkeep' : 'keep';
  const r = await itemCmd(act, w => `${verb} ${w}`, name);
  if (NOT_UNDERSTOOD.test(r) || !r.trim()) tell(`Couldn't ${verb} the ${name}${r.trim() ? `: "${r.trim().split('\n')[0]}"` : ''}.`);
  renderInventory();
}
/** A one-line menu at the pointer: Keep or Unkeep. */
function keepMenu(ev: MouseEvent, raw: string) {
  ev.preventDefault();
  document.getElementById('inv-menu')?.remove();
  const m = document.createElement('div'); m.id = 'inv-menu'; m.className = 'inv-menu';
  const b = document.createElement('button'); b.type = 'button'; b.textContent = isKeptItem(raw) ? 'Unkeep' : 'Keep';
  b.onclick = () => { m.remove(); void toggleKeep(raw); };
  m.append(b);
  m.style.left = `${Math.min(ev.clientX, window.innerWidth - 170)}px`; m.style.top = `${Math.min(ev.clientY, window.innerHeight - 60)}px`;
  document.body.append(m);
  const away = (e: Event) => { if (!m.contains(e.target as Node)) { m.remove(); window.removeEventListener('mousedown', away, true); } };
  window.addEventListener('mousedown', away, true);
}
/** How many of a thing the room holds, as a badge on its card's picture (none for one). */
function hereCount(card: HTMLElement, n: number, atLeast = false) {
  if (n <= 1 && !atLeast) return;
  const b = document.createElement('span'); b.className = 'here-count'; b.textContent = `×${n}${atLeast ? '+' : ''}`;
  // (right after the picture, once the card is built: CSS lays it over the picture's bottom-right corner; a picture
  // that arrives later takes the placeholder's place, so the badge stays beside it)
  queueMicrotask(() => { const t = card.querySelector('.here-thumb'); if (t) t.after(b); else card.append(b); });
}
function isKeptItem(raw: string): boolean {
  if (!supplies) return false;
  const n = oneOfItem(raw.replace(/\s*\(.*?\)\s*$/, '')).toLowerCase();
  const bare = n.replace(/^(?:open|closed)\s+/, '');
  return [n, bare, `open ${bare}`, `closed ${bare}`].some(x => supplies!.isKept(x));
}
const LOCK_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5A1.5 1.5 0 0 1 11.5 15h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2z" fill="currentColor"/></svg>';
function keepLock(): HTMLElement { const l = document.createElement('span'); l.className = 'keep-lock'; l.title = 'Kept: the shops won\'t buy it'; l.innerHTML = LOCK_SVG; return l; }
/**
 * The paper doll, as in an MMO: his figure, front on, with the places his armour and weapons go set on it where they
 * are on him (x, y in the figure's 140 × 200 box; his right hand is on the viewer's left), and the odd places (ears,
 * face, back, hips, wrists, a finger, ankles) and his bottle in a row under it.
 */
const DOLL_ON_BODY: Partial<Record<Slot, [number, number]>> = {
  head: [70, 15], neck: [70, 45], chest: [70, 75], waist: [70, 105], legs: [70, 141], feet: [70, 182],
  shoulders: [40, 50], cloak: [100, 50], arms: [30, 84], hands: [110, 84], rhand: [16, 120], lhand: [124, 120],
};
const DOLL_LEFT: Slot[] = ['ears', 'face', 'back', 'hips'];
const DOLL_RIGHT: Slot[] = ['wrists', 'finger', 'ankles']; // (and the bottle under them)
const DOLL_FIGURE = '<svg class="doll-figure" viewBox="0 0 140 200" preserveAspectRatio="none" aria-hidden="true"><g fill="currentColor" stroke="rgba(255,255,255,0.16)" stroke-width="0.8" stroke-linejoin="round">'
  + '<ellipse cx="70" cy="15" rx="10" ry="12"/>'
  + '<path d="M65 25h10l1 10h-12z"/>'
  + '<path d="M45 35h50q7 2 5 12l-8 45 2 12H46l2-12-8-45q-2-10 5-12z"/>'
  + '<path d="M45 36l-9 3-14 68-8 10 6 7 10-12 14-52z"/>'
  + '<path d="M95 36l9 3 14 68 8 10-6 7-10-12-14-52z"/>'
  + '<path d="M47 102h22l-1 38-4 42H54l-4-42z"/>'
  + '<path d="M93 102H71l1 38 4 42h10l4-42z"/>'
  + '<path d="M50 180h16v12H46zM90 180H74v12h20z"/>'
  + '</g></svg>';
/** The worn and wielded, dragged off the doll (moveItem: unwield or remove first). */
const WORN = '\u0000worn';
/**
 * The paper doll, beside his portrait: one square per place on Scar the game has (head, neck, body, hands, each
 * hand…), laid out down a figure. A thing worn or wielded there shows its Codex picture (or its initial); an empty
 * place, a faint silhouette of what goes there. Several things in one place (a pin under a vest): the last put on
 * shows, the tooltip lists them all. Drag a thing from the inventory or a pack onto the doll to put it on
 * (equipSwap); drag one off the doll onto the inventory or a pack to take it off.
 */
function renderSlots() {
  const box = document.getElementById('paper-doll');
  if (!box || !supplies) return;
  const raw = supplies.data.slots ?? {};
  // a shield is worn on the arm, but it's held up like a weapon: shown in a hand (the left, unless that's taken)
  const SHIELD = /\b(?:shield|buckler|targe|pavise)\b/i;
  // each worn thing in every place its own text says it covers ("made to be worn on the chest and on the back"), which
  // the wear message often doesn't say; what has no such text stays where the message (or its name) put it
  const slots: Partial<Record<Slot, string[]>> = {};
  for (const [sl, items] of Object.entries(raw) as [Slot, string[]][]) for (const item of items ?? []) {
    const cover = sl === 'rhand' || sl === 'lhand' ? null : supplies.slotGuess?.(item);
    for (const x of cover ?? [sl]) { const l = (slots[x] ??= []); if (!l.includes(item)) l.push(item); }
  }
  const shields = (raw.arms ?? []).filter(x => SHIELD.test(x));
  if (shields.length) {
    slots.arms = (raw.arms ?? []).filter(x => !SHIELD.test(x));
    const hand: Slot = (raw.lhand ?? []).length && !(raw.rhand ?? []).length ? 'rhand' : 'lhand';
    slots[hand] = [...(raw[hand] ?? []), ...shields];
    // (two of the same shield worn: one on each arm, with both hands free of weapons)
    const two = shields.find(x => (supplies!.data.wornCount?.[x] ?? 1) > 1);
    if (two && hand === 'lhand' && !(raw.rhand ?? []).length) slots.rhand = [two];
  }
  // (the stage: the side columns and the figure between them, sized to the room it's given)
  const stage = document.createElement('div'); stage.className = 'doll-stage';
  const figure = document.createElement('div'); figure.className = 'doll-body'; figure.innerHTML = DOLL_FIGURE;
  // (the odd places, and the bottle, in a row under the figure)
  const extras = document.createElement('div'); extras.className = 'doll-extras';
  const left = extras, right = extras;
  stage.append(figure, extras);
  box.replaceChildren(stage);
  if (!box.dataset.dropWired) {
    box.dataset.dropWired = '1';
    box.addEventListener('dragover', e => { if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; box.classList.add('drop-ok'); });
    box.addEventListener('dragleave', e => { if (!box.contains(e.relatedTarget as Node | null)) box.classList.remove('drop-ok'); });
    box.addEventListener('drop', e => {
      box.classList.remove('drop-ok');
      let d: { name: string; from: string | null } | null = null;
      try { d = JSON.parse(e.dataTransfer?.getData(DRAG_TYPE) || 'null'); } catch { /* not ours */ }
      if (!d || d.from === WORN) return;
      e.preventDefault();
      const name = oneOfItem(d.name.replace(/\s*\(.*?\)\s*$/, ''));
      if (!canEquip(name)) { tell(`The ${name} isn't something he can wear or wield.`); return; }
      void equipSwap(d.name, d.from ?? undefined);
    });
  }
  const ORDER: Slot[] = ['rhand', 'head', 'lhand', 'ears', 'face', 'neck', 'shoulders', 'chest', 'back', 'arms', 'cloak', 'hands', 'wrists', 'waist', 'finger', 'hips', 'legs', 'ankles', 'feet'];
  for (const sl of ORDER) {
    const items = slots[sl] ?? [];
    const top = items.at(-1);
    const cell = document.createElement('div');
    cell.className = `slot${top ? ' filled' : ''}${rarityClass(top)}`;
    cell.dataset.slot = sl;
    const at = DOLL_ON_BODY[sl];
    if (at) { cell.classList.add('on-body'); cell.style.left = `${(at[0] / 140) * 100}%`; cell.style.top = `${(at[1] / 200) * 100}%`; }
    // a two-handed weapon shows in both hands: the left one dims
    const twoHanded = !SHIELD.test(top ?? "") && (sl === 'lhand' && top && (slots.rhand ?? []).includes(top));
    if (twoHanded) cell.classList.add('both');
    const obj = top ? equipment?.find(top) : undefined;
    cell.title = top ? `${SLOT_LABEL[sl]}: ${items.slice().reverse().join(', ')}${twoHanded ? ' (in both hands)' : ''}${obj ? '\nClick: its Codex entry.' : ''}\nDrag it onto the inventory or a pack to take it off; double-click to take it off.` : `${SLOT_LABEL[sl]}: empty. Drag something here to put it on.`;
    if (top) {
      const t = document.createElement('div'); t.className = 'slot-letter'; t.textContent = (top.replace(/^pair of /, '')[0] ?? '?').toUpperCase();
      cell.append(t);
      if (items.length > 1) { const b = document.createElement('span'); b.className = 'slot-more'; b.textContent = `+${items.length - 1}`; cell.append(b); }
      if (isKeptItem(top)) { cell.append(keepLock()); cell.title += '\nKept (marked with keep).'; }
      let clickT: number | undefined;
      if (obj) { cell.classList.add('clickable'); cell.onclick = () => { window.clearTimeout(clickT); clickT = window.setTimeout(() => showItem(obj.id), 260); }; }
      cell.ondblclick = ev => { ev.preventDefault(); window.clearTimeout(clickT); void moveItem(top, WORN, null); };
      cell.oncontextmenu = ev => keepMenu(ev, top);
      cell.draggable = true;
      cell.addEventListener('dragstart', e => { e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify({ name: top, from: WORN })); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; cell.classList.add('dragging'); });
      cell.addEventListener('dragend', () => cell.classList.remove('dragging'));
      const key = `obj:${obj?.name ?? top}`;
      void herePic(key).then(url => { if (url) { const img = document.createElement('img'); img.src = url; img.alt = ''; img.draggable = false; t.replaceWith(img); } });
    } else {
      cell.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SLOT_SHAPES[sl]}" fill="currentColor" fill-rule="evenodd"/></svg>`;
    }
    (DOLL_ON_BODY[sl] ? figure : DOLL_LEFT.includes(sl) ? left : DOLL_RIGHT.includes(sl) ? right : left).append(cell);
  }
  right.append(bottleCell());
  renderCombatEstimate(slots);
}

/** Where blows land on him, and how often (std/combat/humunarmed.c: % of blows), with his armour's AC there added up. */
const HITLOCS = [['head', 'Head', 15], ['body', 'Body', 45], ['larm', 'L arm', 10], ['rarm', 'R arm', 10], ['legs', 'Legs', 20]] as const;
/** The game's name for each place blows land (as in "…, but your chainmail protects you"). */
const HITLOC_WORD: Record<string, string> = { head: 'head', body: 'body', larm: 'left arm', rarm: 'right arm', legs: 'legs' };
/** Blows landed at a spot before its AC is shown as the fights measured it, not as its appraisals allow. */
const MY_AC_BLOWS = 20;
type Hitloc = typeof HITLOCS[number][0];
/**
 * The hit locations a place he wears something protects (std/armour.c query_protects): the chest the body, a robe or
 * cloak the body and legs, arms both arms, a shield its arm. Ears, neck, hands, fingers, waist, feet and back protect
 * nothing (boots and gloves add no armour class).
 */
function protects(slot: Slot, item: string): Hitloc[] {
  if (/\b(?:shield|buckler|targe|pavise)\b/i.test(item)) return slot === 'rhand' ? ['rarm'] : ['larm'];
  switch (slot) {
    case 'head': return ['head'];
    case 'chest': return ['body'];
    case 'cloak': return ['body', 'legs'];
    case 'arms': return ['larm', 'rarm'];
    case 'legs': return ['legs'];
    // (std/armour.c query_protects: every other place, face, shoulders, back, wrists, hands, hips, feet…, protects nothing)
    default: return [];
  }
}
/**
 * Under the doll: his weapon's hit and pen, and his armour class at each place blows land, as estimated. A weapon's
 * hit × pen and an armour's class come from its worth (sys/formulas.h: worth is at least 20 + hit × pen, or 20 +
 * ac(ac + 21)/3: so these are at most), hit and pen split by his compares; pen as his fights measured it where they
 * have. ACs at one place add up (std/combat/ctool.c adjust_ac), at most 100.
 */
function renderCombatEstimate(slots: Partial<Record<Slot, string[]>>) {
  const host = document.getElementById('scar-body');
  if (!host || !supplies || !equipment) return;
  let el = document.getElementById('scar-combat');
  if (!el) { el = document.createElement('div'); el.id = 'scar-combat'; }
  if (el.parentElement !== host) host.append(el);
  const r1 = (x: number) => Math.round(x);
  const parts: HTMLElement[] = [];
  // the weapon(s)
  const wielded = [...new Set(supplies.data.wielded ?? [])];
  const titleCase = (t: string) => t.replace(/(^|[\s-])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  if (!wielded.length) { const w = document.createElement('div'); w.className = 'sc-row'; w.innerHTML = '<span class="sc-name">Bare Hands</span>'; parts.push(w); }
  for (const name of wielded) {
    const it = equipment.find(name);
    const row = document.createElement('div'); row.className = 'sc-row';
    const val = document.createElement('span'); val.className = 'sc-val';
    const cb = it ? equipment.combat(it) : null, known = it ? combatModel.weapon(it) : null;
    const hit = known ? known.hit.value : null, pen = known ? known.pen.value : null;
    // worn: the pen it hits with now (std/weapon.c query_modified_pen: dullness and corrosion off its pen, by its kind
    // of blow); its hit isn't touched
    const w = it?.wear?.at(-1);
    const loss = w ? penLoss(w.dull, w.corr, it!.damage) : 0;
    const wornPen = pen !== null && loss >= 0.5 ? Math.max(0, pen - loss) : null;
    if (hit === null || pen === null) { val.textContent = 'not appraised yet'; val.classList.add('sc-dim'); }
    else {
      // in boxes, like the AC's: Hit, then Pen (what it hits with now in parentheses; what fights measured under it)
      val.classList.add('sc-wbox');
      val.innerHTML = `<span class="sc-loc"><span class="sc-loc-name">Hit</span><span class="sc-loc-val">${r1(hit)}</span></span>`
        + `<span class="sc-loc"><span class="sc-loc-name">Pen</span><span class="sc-loc-val">${r1(pen)}${wornPen !== null ? `<span class="sc-worn"> (${r1(wornPen)})</span>` : ''}</span></span>`;
    }
    row.title = `${name}${cb ? `\nhit × pen about ${r1(cb.value)} (${r1(cb.lo)}–${r1(cb.hi)}) by its worth` : ''}${known ? `\nHit ±${r1(known.hit.sd)}, pen ±${r1(known.pen.sd)}: ${known.pen.source === 'measured' ? `with ${known.blows} of his blows` : 'from its worth and comparisons'}` : ''}.${wornPen !== null ? `\nWorn (dull ${w!.dull}${w!.corr ? `, corroded ${w!.corr}` : ''}): about ${r1(loss)} pen lost, so it hits at ${r1(wornPen)} now until a smith repairs it (std/weapon.c query_modified_pen).` : ''}`;
    const n = document.createElement('span'); n.className = 'sc-name'; n.textContent = titleCase(name);
    row.append(n, val);
    parts.push(row);
  }
  // armour class where blows land
  const ac: Record<Hitloc, number> = { head: 0, body: 0, larm: 0, rarm: 0, legs: 0 };
  // worn: each step of an armour's wear is a point of AC off it (std/armour.c query_ac: base - condition + repair)
  const acWorn: Record<Hitloc, number> = { head: 0, body: 0, larm: 0, rarm: 0, legs: 0 };
  const by: Record<Hitloc, string[]> = { head: [], body: [], larm: [], rarm: [], legs: [] };
  let unknown = false;
  const seen = new Set<string>();
  for (const [sl, items] of Object.entries(slots) as [Slot, string[]][]) for (const item of items ?? []) {
    const locs = protects(sl, item).filter(l => !seen.has(`${item}|${l}`));
    if (!locs.length) continue;
    const it = equipment.find(item), cb = it ? combatModel.armour(it) ?? equipment.combat(it) : null;
    for (const l of locs) {
      seen.add(`${item}|${l}`);
      if (!cb) { by[l].push(`${item}: not appraised`); unknown = true; continue; }
      const cond = it?.slot === 'armour' ? Math.round(it.wear?.at(-1)?.dull ?? 0) : 0;
      ac[l] += cb.value; acWorn[l] += Math.max(0, cb.value - cond);
      by[l].push(`${item}: ${r1(cb.value)}${cond ? ` (${r1(Math.max(0, cb.value - cond))} worn: ${cond} step${cond === 1 ? '' : 's'} of wear)` : ''}`);
    }
  }
  const acRow = document.createElement('div'); acRow.className = 'sc-ac';
  let avg = 0, avgWorn = 0, anyWorn = false;
  for (const [k, lab, pct] of HITLOCS) {
    const est = Math.min(100, ac[k]);
    const estWorn = Math.min(100, acWorn[k]);
    // as the fights measured it, wearing just what he wears there now (armourAt: as the combat log files a blow)
    const word = HITLOC_WORD[k];
    const meas = combatLog?.myAcAt(word, armourAt(word)) ?? null;
    const measured = !!meas && meas.blows >= MY_AC_BLOWS;
    const v = measured ? meas!.ac : est; avg += v * pct / 100;
    // (a measured figure is what the armour did as it was: wear's in it already)
    const worn = !measured && r1(estWorn) < r1(est);
    avgWorn += (worn ? estWorn : v) * pct / 100; if (worn) anyWorn = true;
    const c = document.createElement('div'); c.className = 'sc-loc';
    c.innerHTML = `<span class="sc-loc-name">${lab}</span><span class="sc-loc-val${measured ? ' sc-meas' : ''}">${r1(v)}${worn ? `<span class="sc-worn"> (${r1(estWorn)})</span>` : ''}</span>`;
    const fights = meas
      ? measured
        ? `Measured in fights: ${r1(meas.ac)} ± ${r1(meas.margin)} (${meas.stops} of ${meas.blows} blows landing here stopped outright; AC = 200 × stopped ÷ landed). Appraisals allow at most ${r1(est)}.`
        : `Fights so far: ${meas.stops} of ${meas.blows} blows stopped here (${r1(meas.ac)}); measured once ${MY_AC_BLOWS} have landed.`
      : `No blows have landed here in this armour yet; measured once ${MY_AC_BLOWS} have.`;
    c.title = `${lab}: ${pct}% of blows land here.\n${by[k].length ? by[k].join('\n') : 'Nothing worn here protects it.'}\n${fights}`;
    if (!v) c.classList.add('sc-dim');
    acRow.append(c);
  }
  const a = document.createElement('div'); a.className = 'sc-loc sc-avg';
  a.innerHTML = `<span class="sc-loc-name">Avg</span><span class="sc-loc-val">${r1(avg)}${anyWorn && r1(avgWorn) < r1(avg) ? `<span class="sc-worn"> (${r1(avgWorn)})</span>` : ''}</span>`;
  a.title = `His armour class, averaged over where blows land (head 15%, body 45%, arms 10% each, legs 20%).${unknown ? '\nSome of what he wears isn\'t appraised yet: it counts as nothing.' : ''}\nGreen: as fights measured it (${MY_AC_BLOWS}+ blows landed there in what he wears now). Otherwise each piece's AC is the most its worth allows (sys/formulas.h), so those are at most.\nIn parentheses: less its wear, a point of AC for each step (std/armour.c query_ac), until a smith repairs it.`;
  acRow.append(a);
  parts.push(acRow);
  el.replaceChildren(...parts);
}
/** How full the bottle is, from what the game says of it ("completely filled with…", "half full", "empty"): 0 to 1. */
function bottleFill(says: string): number {
  const s = says.toLowerCase();
  if (/\bempty\b/.test(s) && !/\bfilled\b/.test(s)) return /\b(?:almost|nearly)\b/.test(s) ? 0.12 : 0;
  if (/\b(?:completely|totally|entirely)\b|\bto the brim\b|^full\b|^filled\b/.test(s)) return 1;
  if (/\b(?:almost|nearly) (?:full|filled|completely)\b/.test(s)) return 0.85;
  if (/\bthree quarters\b/.test(s)) return 0.75; // ("about three quarters of Gontish grog")
  if (/\bhalf\b/.test(s)) return 0.5;
  if (/\bfew drops\b/.test(s)) return 0.08;
  if (/\b(?:quarters?|little|bit|some)\b/.test(s)) return 0.25;
  if (/^refilled$/.test(s)) return 0.75;
  return 0.6;
}
/** The intox meter on the bottle: 12 segments, lit to how drunk he is (the ladder's place). */
const VU_SEGS = 12;
function intoxMeter(now: number | null): HTMLElement {
  const m = document.createElement('div'); m.className = 'vu-meter';
  const top = INTOX_LADDER.length - 1;
  const lit = now === null ? 0 : Math.ceil((now / top) * VU_SEGS);
  for (let i = 0; i < VU_SEGS; i++) {
    const seg = document.createElement('i');
    seg.className = `vu-seg ${i >= VU_SEGS - 2 ? 'vu-red' : i >= VU_SEGS - 5 ? 'vu-amber' : 'vu-green'}${i < lit ? ' on' : ''}`;
    m.append(seg); // (first is the bottom: the column runs bottom to top)
  }
  return m;
}
const BOTTLE_PATH = 'M10 2h4v2h-.5v3.2c2.2.9 3.5 2.8 3.5 5.3V20a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-7.5c0-2.5 1.3-4.4 3.5-5.3V4H10z';
/**
 * The bottle, in the doll's lower right: how full it is (the game's last word on it), whether Scar keeps himself drunk
 * from it, the level kept and how long a tick takes. Click: a drink from it (his own, so it sets the level to keep);
 * right-click: keeping drunk on or off.
 */
function bottleCell(): HTMLElement {
  const cell = document.createElement('div');
  const name = bottleName();
  cell.className = `slot bottle-slot${name ? ' filled clickable' : ''}${bottleOn ? '' : ' bottle-off'}`;
  const f = name && bottleState ? bottleFill(bottleState.says) : 0;
  const y = 22 - 15 * f;
  cell.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="bottle-clip"><path d="${BOTTLE_PATH}"/></clipPath></defs><path d="${BOTTLE_PATH}" fill="currentColor" opacity="${name ? 0.28 : 1}"/>${name && f > 0 ? `<rect x="0" y="${y.toFixed(2)}" width="24" height="${(22 - y).toFixed(2)}" fill="#c98a2b" clip-path="url(#bottle-clip)"/>` : ''}</svg>`;
  if (!bottleOn && name) { const b = document.createElement('span'); b.className = 'slot-more'; b.textContent = 'off'; cell.append(b); }
  // how drunk he is: a VU meter up its right side (lit segments green, then amber, then red)
  const now = intoxNow();
  cell.append(intoxMeter(now));
  // not as drunk as the level kept (or no level to keep yet): a mark on the bottle
  const low = now !== null && (intoxTarget === null ? now < INTOX_LADDER.length - 1 : now < intoxTarget);
  if (name && low) { const b = document.createElement('span'); b.className = 'bottle-low'; b.textContent = '▼'; cell.append(b); cell.classList.add('bottle-under'); }
  const tk = intoxTick();
  cell.title = name
    ? [`Bottle: ${name}${bottleState ? `, ${bottleState.says}` : ' (not looked at yet)'}.`,
      bottleOn ? `Keeping Scar drunk from it: ${intoxTarget !== null ? `at "${INTOX_LADDER[intoxTarget]}" (where his own drinking last took him)` : 'from the level his next drink takes him to'}.` : 'Keeping drunk from it: off.',
      now !== null ? `Intox: ${INTOX_LADDER[now]} (the meter up its side).` : '',
      low ? `▼ Not fully drunk: he's "${INTOX_LADDER[now!]}"${intoxTarget !== null ? `, below "${INTOX_LADDER[intoxTarget]}"` : ', and no level to keep is set yet (drink once yourself to set it)'}.` : now !== null ? `At the level kept ("${INTOX_LADDER[now]}").` : '',
      tk ? `A tick (one intox word) takes about ${tk} seconds.` : '',
      'Click: drink from it. Right-click: Auto-drink on or off.'].filter(Boolean).join('\n')
    : 'Bottle: none carried. Buy one at a tavern ("For the road") to keep Scar drunk from it.';
  if (name) cell.onclick = () => void sipBottle();
  cell.oncontextmenu = ev => { ev.preventDefault(); toggleBottle(); };
  return cell;
}
/** A drink from the bottle the player asked for: his own drinking, so the level it takes him to is the one kept. */
async function sipBottle() {
  if (!connected) { tell('Not connected.'); return; }
  if (bottleState?.empty) { bottleAlert('it\'s empty: refill it at a tavern.'); return; }
  const fold = gagFold('Drank from bottle');
  const r = await new Promise<string>(res => quietly('drink from bottle', res, false, fold));
  if (/\b(?:empty|nothing (?:in|left))\b/i.test(r)) setBottle('empty', true);
  quietly('exa bottle', () => {}, false, fold);
}

/** A gem left at or taken from a bank: the gnomes' statement afterwards says what's in their care now. */
function gemBankCommand(cmd: string) {
  const c = cmd.trim().toLowerCase();
  const m = /^(deposit|retrieve)\s+(.+)$/.exec(c);
  if (!m || /^(?:coins|all coins|money|\d+\s+(?:platinum|gold|silver|copper)(?:\s+coins?)?|(?:platinum|gold|silver|copper)(?:\s+coins?)?)$/.test(m[2])) return;
  window.setTimeout(() => quietly('account', () => {}), 1500);
}
/**
 * Gems picked up are appraised at once, each in turn, quietly: what it's worth (Finances) and its Codex entry
 * (Objects) both come from the reply, as for anything appraised. A gem is due when its worth isn't known or the
 * Codex has no reading of it. Each is tried once a session (a gem the game won't appraise isn't asked again and
 * again); a fight puts it off until it's over.
 */
const gemAppraised = new Set<string>();
let gemAppraising = false, gemRetry = 0;
function appraiseGemsSoon() {
  if (!finances || gemAppraising || REPLAY) return;
  const due = Object.keys(finances.data.gems ?? {}).filter(n => !gemAppraised.has(n) && (!finances!.gemWorth(n) || !equipment?.find(n)?.readings.length));
  if (!due.length) return;
  if (!connected || encounter.active) { window.clearTimeout(gemRetry); gemRetry = window.setTimeout(appraiseGemsSoon, 5000); return; }
  gemAppraising = true;
  const next = (k: number) => {
    if (k >= due.length || !connected) { gemAppraising = false; renderFinances(); return; }
    if (encounter.active) { gemAppraising = false; window.clearTimeout(gemRetry); gemRetry = window.setTimeout(appraiseGemsSoon, 5000); return; }
    const g = due[k];
    gemAppraised.add(g);
    // (a quiet command isn't transcribed: its reply goes into the Codex here; Finances reads the worth off the line itself)
    appraiseObject(g, reply => { equipment?.appraised(g, reply); window.setTimeout(() => next(k + 1), 400); });
  };
  if (due.length > 1) tell(`Appraising ${due.length} gems for the Codex: ${due.join(', ')}.`);
  window.setTimeout(() => next(0), 800);
}

/**
 * Finances, above Inventory: the bank (the gnomes' last word, exact), what Scar carries (exact where the game
 * has counted it, else at least / about: see finances.ts), and the two together.
 */
function renderFinances() {
  const box = document.getElementById('finances-body');
  if (!box || !finances) return;
  renderSpells();
  const f = finances.data, h = f.held;
  const ago = (iso?: string) => { if (!iso) return ''; const m = Math.round((Date.now() - Date.parse(iso)) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const rows: [string, string, string, string, string?][] = [];
  const exact = finances.heldExact;
  if (f.bank) rows.push(['Bank', worthWords(worth(f.bank.coins)), coinsShort(f.bank.coins), `The gnomes' statement, ${ago(f.bank.at)}${f.bank.room ? ` (${f.bank.room})` : ''}. Exact.`]);
  else rows.push(['Bank', 'not known yet', '', 'Known once Scar deposits or asks for his account at a bank (account).']);
  rows.push(['Carried', `${exact ? '' : '≈ '}${worthWords(worth(h.coins))}`, coinsShort(h.coins, h.exact), exact ? 'Exact: every coin counted since the game last said.' : 'An estimate: the inventory says "many" past eleven of a kind, so those are followed from what he was paid, looted and spent since (≥: at least that many). Depositing all at a bank, or minimizing coins, makes it exact again.']);
  // gems: in the bank (each bank keeps its own) and carried, each at what it's worth where that's known
  const gt = finances.gemTotals();
  const titleCase = (t: string) => t.replace(/(^|[\s-])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
  const gemList = (g?: Record<string, number>) => Object.entries(g ?? {}).map(([n, k]) => `${k > 1 ? `${k} × ` : ''}${n}`).join(', ');
  const gemTip = (g?: Record<string, number>) => Object.entries(g ?? {}).map(([n, k]) => { const v = f.gemValue?.[n]; return `${k} × ${n}: ${v ? `${worthWords(v.cc)} each (${v.how === 'sold' ? 'what a shop paid' : "Scar's appraisal"})` : 'worth not known yet (appraised when he next can)'}`; }).join('\n');
  const banked = Object.entries(f.bankGems ?? {}).filter(([, g]) => Object.keys(g).length);
  if (banked.length) for (const [bank, g] of banked) rows.push(['Bank gems', gemList(g), '', `In the gnomes' care at ${bank} (gems stay at the bank they were left in).\n${gemTip(g)}`]);
  // (gems a spell takes are shown under the spell in Spell Components, not here)
  const myGems = Object.fromEntries(Object.entries(f.gems ?? {}).filter(([n]) => !isSpellComponent(n)));
  if (Object.keys(myGems).length) rows.push(['Gems', gemList(myGems), '', `Carried.\n${gemTip(myGems)}`]);
  // coins that aren't money: a sybarun coin (Sybarus's token of a deed done; opens its gates), arena coins
  for (const [n, k] of Object.entries(f.tokens ?? {})) rows.push([titleCase(n.replace(/ coin$/, '')), `${k} ${k === 1 ? 'coin' : 'coins'}`, '', n === 'sybarun coin' ? 'A token granted by Sybarus for a deed well done: it opens the restricted parts of Sybarus. Not money.' : 'A token, not money.']);
  void gt;
  // (in the panel under the who list: the bank and what he carries, each in platinum and gold, rounded up to
  // the gold; the full sums, his gems and tokens, in its tooltip)
  const short: [string, string][] = [['Bank', f.bank ? goldUp(worth(f.bank.coins)) : '?'], ['Carried', `${exact ? '' : '≈'}${goldUp(worth(h.coins))}`]];
  box.replaceChildren(...short.flatMap(([label, value]) => {
    const a = document.createElement('div'); a.className = 'fin-label'; a.textContent = label;
    const b = document.createElement('div'); b.className = 'fin-value'; b.textContent = value;
    return [a, b];
  }));
  const money = document.getElementById('money');
  if (money) money.title = rows.map(([label, value, , tip]) => `${label}: ${value}${tip ? `\n   ${tip.replace(/\n/g, '\n   ')}` : ''}`).join('\n');
}

/** Scar's portrait: one picture, painted only when the player asks (it costs), never again once it exists. */
const portraitKey = () => `char:${(character?.data.name ?? 'scar').toLowerCase()}`;
let portraitPainting = false;
async function paintPortrait() {
  if (!character || portraitPainting) return;
  const key = portraitKey();
  if (await herePic(key)) { renderCharacter(); return; } // (he has one: never painted again)
  if (!(await mud.geminiHasKey().catch(() => false))) { tell('Portrait: no Gemini key set (Settings → Pictures).'); return; }
  portraitPainting = true; renderCharacter();
  tell(`Painting ${character.data.name ?? 'Scar'}'s portrait (one picture)…`);
  try {
    const res = await mud.imageGenerate(key, character.portraitPrompt(), settings.pictures?.model ?? '', '1:1').catch(err => ({ ok: false as const, error: String(err) }));
    herePics.delete(key);
    tell(res.ok ? 'The portrait is ready.' : `Couldn't paint the portrait (${res.error}).`);
  } finally { portraitPainting = false; renderCharacter(); }
}

/** What he wears and wields now, each thing once, where it is (the doll's places) and as the game describes it (its Codex entry). */
function wornGear(): { place: string; name: string; desc?: string }[] {
  const raw = supplies?.data.slots ?? {};
  const seen = new Map<string, string[]>();
  for (const sl of Object.keys(SLOT_LABEL) as Slot[]) for (const item of raw[sl] ?? []) {
    const places = seen.get(item) ?? []; places.push(SLOT_LABEL[sl].replace(/\s*\(.*\)$/, '').toLowerCase()); seen.set(item, places);
  }
  // (its description shortened to its first two sentences: what it looks like, not every detail)
  const short = (t?: string) => t?.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 260) || undefined;
  return [...seen].map(([name, places]) => ({ place: places.join(', '), name, desc: short(equipment?.find(name)?.desc) }));
}
/** The text the geared portrait was last painted from: the same text again (nothing changed) isn't sent again. */
const gearPromptKey = () => `portraitGear:${portraitKey()}`;
/** Repaint his portrait in what he wears and wields now: one picture, his first (gear-free) portrait kept for his face. */
async function repaintPortraitInGear() {
  if (!character || portraitPainting) return;
  const key = portraitKey(), base = `${key}:base`;
  if (!(await herePic(key))) { void paintPortrait(); return; }
  const prompt = character.gearedPortraitPrompt(wornGear());
  if (localStorage.getItem(gearPromptKey()) === prompt) { tell('Portrait: he was last painted in exactly this gear, so there is nothing new to paint (no picture spent).'); return; }
  if (!(await mud.geminiHasKey().catch(() => false))) { tell('Portrait: no Gemini key set (Settings → Pictures).'); return; }
  portraitPainting = true; renderCharacter();
  tell(`Repainting ${character.data.name ?? 'Scar'} in what he's wearing now (one picture)…`);
  try {
    // (his first portrait, kept once under its own name, is the face every repaint starts from: no drift)
    if (!(await mud.imageLoad(base).catch(() => null))) await mud.imageShare(base, key).catch(() => null);
    const res = await mud.imageGenerate(key, prompt, settings.pictures?.model ?? '', '1:1', [base]).catch(err => ({ ok: false as const, error: String(err) }));
    herePics.delete(key);
    if (res.ok) localStorage.setItem(gearPromptKey(), prompt);
    tell(res.ok ? 'The new portrait is ready.' : `Couldn't repaint the portrait (${res.error}).`);
  } finally { portraitPainting = false; renderCharacter(); }
}

/** The Character panel: Scar's portrait and who he is (see character.ts). */
function renderCharacter() {
  const box = document.getElementById('scar-body');
  if (!box || !character) return;
  const d = character.data;
  const pic = document.createElement('div'); pic.className = 'scar-portrait';
  // his name is the panel's title; under his portrait, his titles (the mortal one now; guild titles join it as he gets them)
  // (the title bar: his name, then the rest of how the who list shows him, smaller: "the Apprentice Pupil of the Elemental Arts, wanderer")
  const head = document.getElementById('scar-head');
  if (head) {
    const nm = d.name ?? 'Scar';
    const rest = d.title && d.title.toLowerCase().startsWith(nm.toLowerCase()) ? d.title.slice(nm.length).trim() : '';
    const n = document.createElement('span'); n.className = 'scar-head-name'; n.textContent = nm;
    const r = document.createElement('span'); r.className = 'scar-head-rest'; r.textContent = rest;
    head.replaceChildren(n, ...(rest ? [r] : []));
    head.title = d.title ? `${d.title} (as the who list shows him)` : '';
  }
  // (his level and guild title aren't shown inside the portrait: the player asked; the title bar has his who-list title)
  const doll = document.createElement('div'); doll.id = 'paper-doll';
  // (the portrait and the doll share a row, so the doll is exactly the portrait's height)
  // (the experience and quest progress bars ride along the bottom of the portrait)
  const top = document.createElement('div'); top.className = 'scar-top'; top.append(pic);
  box.replaceChildren(top, doll);
  renderSlots();
  void herePic(portraitKey()).then(url => {
    // his portrait, once painted, is the whole panel's background (behind the doll and his titles), not a tile in it
    const card = document.getElementById('scar-card');
    // (and round, in the game panel's upper left corner, beside his bars)
    { const hp = document.getElementById('hud-portrait'); if (hp) { hp.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : ''; hp.textContent = url ? '' : 'S'; hudCropUrl(url ?? null); } }
    card?.classList.toggle('scar-has-bg', !!url);
    // (a portrait in his gear: his whole figure stands at the left of it, so the panel shows it from its left edge)
    card?.classList.toggle('scar-bg-full', !!url && !!localStorage.getItem(gearPromptKey()));
    if (url) card?.style.setProperty('--scar-bg', `url(${JSON.stringify(url)})`); else card?.style.removeProperty('--scar-bg');
    if (url) {
      if (!pic.isConnected) return; // (a later redraw replaced this portrait)
      pic.replaceChildren();
      // top right of the portrait: repaint him in what he wears now
      const rb = document.createElement('button'); rb.type = 'button'; rb.className = 'scar-repaint';
      rb.textContent = portraitPainting ? 'Painting…' : '🖌'; rb.disabled = portraitPainting;
      rb.title = 'Repaint him in what he\'s wearing and wielding now (costs one picture). If his gear hasn\'t changed since the last repaint, nothing is sent.';
      rb.onclick = e => { e.stopPropagation(); void repaintPortraitInGear(); };
      box.querySelector('.scar-repaint')?.remove();
      box.append(rb);
    } else {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'scar-paint';
      b.textContent = portraitPainting ? 'Painting…' : 'Paint portrait'; b.disabled = portraitPainting;
      b.title = 'Paints one portrait with Gemini (costs one picture), from his looks only, never his gear. Once painted it is kept.';
      b.onclick = () => void paintPortrait();
      if (!pic.isConnected) return;
      pic.replaceChildren(b);
    }
  });
}

/** The Quests panel: the ten quests in the domain Scar is in (the map zone's continent: Cadu is in
 *  Khalakhor) that are likeliest solved now, by how much of what a solve needs is known (the quest window's
 *  know-how), each a bar with its name in it. Solved and blocked quests aren't listed. */
let questPanelKey = '';
/** The quest book's domain for a land's name ("Khalakhor"). */
function questDomain(name: string): string | undefined {
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!name) return undefined;
  const ids = Object.keys(quests.data.zones);
  const exact = ids.find(k => slug(k) === slug(name) || slug(quests.data.zones[k].name) === slug(name));
  if (exact) return exact;
  // a domain named in it: "Last Town (Terel)" is Terel, "Gelan (Calia)" Calia
  const word = ids.find(k => new RegExp(`\\b${quests.data.zones[k].name.replace(/[^\w ]/g, '')}\\b`, 'i').test(name));
  if (word) return word;
  // the harbours whose names don't say (Genesis's own geography)
  const ALIAS: [RegExp, string][] = [[/\b(?:gont|roke|earthsea)\b/i, 'earthsea'], [/\b(?:grey havens|hobbiton|michel delving|bree|shire)\b/i, 'shire'], [/\b(?:pelargir|minas tirith|gondor)\b/i, 'gondor']];
  const a = ALIAS.find(([re]) => re.test(name))?.[1];
  return a && quests.data.zones[a] ? a : undefined;
}
/**
 * The quest domain a map zone is in: by its name first ("Last Town (Terel)": the whole of Terel, not just the
 * town), then its continent; failing both, the domain of the quests whose leads are in its rooms.
 */
function zoneQuestDomain(z: { id: string; name: string; continent?: string } | undefined): string | undefined {
  if (!z) return undefined;
  const byName = questDomain(z.name) ?? (z.continent ? questDomain(z.continent) : undefined);
  if (byName) return byName;
  const count = new Map<string, number>();
  for (const q of quests.all) for (const l of q.leads ?? []) if (l.roomId && mapper.data.rooms[l.roomId]?.zone === z.id && q.zone) count.set(q.zone, (count.get(q.zone) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}
/** A stat's bounds as the Stats panel has them (from its word, and meditation's fifth), or null when unknown. */
function statBounds(k: import('./stats').StatKey): { lo: number; hi: number } | null {
  const r = stats?.ranges().find(x => x.stat === k);
  return r ? { lo: r.lo, hi: r.hi } : null;
}
const span = (lo: number, hi: number, unit = '') => (Math.round(lo) === Math.round(hi) ? `${Math.round(lo)}${unit}` : `${Math.round(lo)}–${Math.round(hi)}${unit}`);

/** Scar's maximum hit points, the middle of what his constitution allows (F_MAX_HP, mechanics.ts): null until it's known. */
function scarMaxHp(): number | null { const con = statBounds('constitution'); return con ? (maxHp(con.lo) + maxHp(con.hi)) / 2 : null; }
/** What he heals, % of his maximum a second (F_HEAL_FORMULA every 20 s: hpPerTick, mechanics.ts): 0 until his constitution is known. */
function scarRegenPct(): number { const con = statBounds('constitution'); if (!con) return 0; const c = (con.lo + con.hi) / 2; return (hpPerTick(c) / maxHp(c)) * 100 / 20; }

/**
 * What the game's arithmetic makes of a vital's word, for its bar's tooltip (src/renderer/mechanics.ts): the load
 * in kilograms against what his strength lets him carry, and his coins' weight; hit points and mana; where panic
 * makes him flee; how long a rest takes on what's in his stomach.
 */
function vitalTip(key: string, word: string): string | undefined {
  const ladder = vitalLadder(key);
  const i = ladder.indexOf(word.trim().toLowerCase());
  const str = statBounds('strength'), con = statBounds('constitution'), int = statBounds('intelligence'), dis = statBounds('discipline');
  if (key === 'encumbrance') {
    const b = encBand(word);
    const lines: string[] = [];
    if (b && str) {
      const capLo = capacityKg(str.lo), capHi = capacityKg(str.hi);
      lines.push(`Carrying ${span(b[0] * capLo, b[1] * capHi, ' kg')} of the ${span(capLo, capHi, ' kg')} his strength lets him carry ((STR + 10) kg: std/living/inventory.c).`);
      if (b[0] < 0.75) lines.push(`Room for about ${span(Math.max(0, 0.75 * capLo - b[1] * capLo), 0.75 * capHi - b[0] * capHi, ' kg')} more before "over taxed".`);
    }
    const c = finances?.data.held.coins;
    if (c) { const g = Object.entries(COIN_GRAMS).reduce((s, [d, w]) => s + (c[d as keyof typeof c] ?? 0) * w, 0); if (g >= 100) lines.push(`His coins weigh ${(g / 1000).toFixed(1)} kg (sys/money.h): a bank deposit lightens him.`); }
    return lines.join('\n') || undefined;
  }
  if (key === 'health' && i >= 0 && con) {
    const n = ladder.length, a = maxHp(con.lo), z = maxHp(con.hi);
    return `About ${span((i / n) * a, ((i + 1) / n) * z, ' hp')} of ${span(a, z)} (F_MAX_HP from CON ${span(con.lo, con.hi)}); back ${span(hpPerTick(con.lo), hpPerTick(con.hi))} every 20 seconds.`;
  }
  if (key === 'mana' && i >= 0 && int) {
    const n = ladder.length, a = maxMana(int.lo), z = maxMana(int.hi);
    return `About ${span((i / n) * a, ((i + 1) / n) * z)} of ${span(a, z)} mana (F_MAX_MANA from INT ${span(int.lo, int.hi)}).`;
  }
  if (key === 'panic') return `Full means he flees: the words are steps up to a panic of 10 + 3 × DIS${dis ? ` (${span(fleeAt(dis.lo), fleeAt(dis.hi))})` : ''}. It eases every 20 seconds.`;
  if (key === 'fatigue' && i >= 0 && con) {
    const down = ladder.length - 1 - i;
    if (!down) return 'Fully rested.';
    const food = vitalWord('food'), fl = vitalLadder('food'), fi = food ? fl.indexOf(food) : -1;
    const full = fi >= 0 ? (fi + 0.5) / fl.length : 0.5;
    const mins = (s: number) => restMinutes(down, con.lo, s);
    return `Resting: about ${mins(full)} min to be fully rested on what's in his stomach${fi < fl.length - 1 ? ` (about ${mins(1)} min with a full one: a full stomach rests ten times as fast as an empty one)` : ''}. F_FATIGUE_FORMULA, max fatigue CON + 50.`;
  }
  return undefined;
}

/** What killing it gives Scar (exp_on_kill on its size and his), for a tooltip. Also: dying costs a quarter of his experience. */
function killXpText(n: import('./npcs').Npc): string | undefined {
  const f = mobFacts(n), xp = f.xp;
  if (xp?.measured) return `about ${Math.round(xp.measured.xp)} ±${Math.round(xp.measured.margin)} combat experience a kill, measured from the progress words over ${xp.measured.kills} kills (after his brutality${f.brute ? `, ${f.brute.word}` : ''}: the kill itself is worth about ${Math.round(xp.measured.raw)}).`;
  if (xp) return `about ${Math.round(xp.lo)}–${Math.round(xp.hi)} combat experience a kill, predicted from its size and his, after his brutality${f.brute ? ` (${f.brute.word})` : ''}: not measured yet.`;
  const sc = Object.fromEntries((stats?.ranges() ?? []).map(r => [r.stat, { lo: r.lo, hi: r.hi }]));
  const size = npcs?.size(n);
  const vals = Object.values(sc);
  if (!size || vals.length < 6) return undefined;
  const ka = { lo: vals.reduce((s, x) => s + x.lo, 0) / 6, hi: vals.reduce((s, x) => s + x.hi, 0) / 6 };
  const a = expOnKill(Math.round(ka.hi), Math.round(size.lo)), b = expOnKill(Math.round(ka.lo), Math.round(size.hi));
  return `about ${Math.min(a, b)}–${Math.max(a, b)} combat experience (its stats average ${Math.round(size.lo)}–${Math.round(size.hi)}, his ${Math.round(ka.lo)}–${Math.round(ka.hi)}).`;
}

/** The quests in a domain (default: where Scar is, as the panel last saw it) not solved or blocked, likeliest solved first. */
function questsHere(name = questPanelKey) {
  const zid = questDomain(name);
  const list = zid ? quests.all.filter(q => q.zone === zid && q.status !== 'solved' && !quests.isBlocked(q)) : [];
  return list.map(q => ({ q, k: questKnowhow(q, questExtras(q.id)) })).sort((a, b) => b.k.score - a.k.score);
}
function renderQuestPanel(force = false) {
  const box = document.getElementById('quests-body'), head = document.getElementById('quests-head');
  if (!box || !quests || !mapper) return;
  // the domain: the zone's continent (a building or a ship: the land it's in, or the last one)
  let z = mapper.zone(mapper.current?.zone);
  if (z?.kind === 'interior' && z.parent) z = mapper.zone(z.parent);
  // (by the quest domain it's in, so a town shows its whole domain's quests: Last Town is Terel)
  const dom = z?.kind === 'ship' ? undefined : zoneQuestDomain(z ?? undefined);
  const land = z?.kind === 'ship' ? null : dom ?? z?.continent ?? z?.name ?? null;
  const name = land ?? questPanelKey;
  if (!force && name === questPanelKey) return;
  questPanelKey = name;
  const zid = questDomain(name);
  if (head) head.firstChild!.textContent = zid ? `Quests · ${quests.data.zones[zid].name}` : 'Quests';
  const ranked = questsHere(name).slice(0, 10);
  if (!ranked.length) {
    const e = document.createElement('div'); e.className = 'quests-empty';
    e.textContent = !name ? 'Where Scar is isn\'t known yet.' : zid ? `Every known quest in ${quests.data.zones[zid].name} is solved or blocked.` : `No quests known for ${name} yet (its quest orb hasn't been read).`;
    box.replaceChildren(e);
    return;
  }
  box.replaceChildren(...ranked.map(({ q, k }) => {
    const bar = document.createElement('div'); bar.className = 'vital quest-bar clickable';
    const f = document.createElement('div'); f.className = 'vital-fill'; f.style.width = `${k.score}%`; f.style.background = '#c9a227';
    const l = document.createElement('div'); l.className = 'vital-label'; l.textContent = quests.title(q);
    bar.append(f, l);
    bar.title = `${quests.title(q)}: ${k.score}% of what a solve usually needs is known (${k.label}).\nClick: a hint for it, from where Scar is now. Right-click: open it.`;
    bar.onclick = () => requestHint(q.id);
    bar.oncontextmenu = e => { e.preventDefault(); openPop('quests', 'quests-dlg'); questView?.render(); questView?.reveal(q.id); };
    return bar;
  }));
}

/** Scar's six stats as bars (see stats.ts): each word is a step on a fixed scale, meditating narrows it to a
 *  fifth of the step. The bar runs to where "epic" begins; solid up to the least it can be, a lighter band
 *  over what it might be, faint ticks where each word starts. */
function renderStats() {
  const box = document.getElementById('stats-body');
  if (!box || !stats) return;
  const ago = (iso?: string) => { if (!iso) return ''; const m = Math.round((Date.now() - Date.parse(iso)) / 60_000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
  const ranges = STAT_KEYS.map(s => { const r = stats!.data.stats[s]; return r ? rangeOf(s, r) : null; });
  const scale = stats.scale;
  const SCALE_TEXT: Record<StatScale, [string, string]> = {
    epic: ['to epic', 'Bars run to where epic begins (165).'],
    impossible: ['to impossible', 'Bars run all the way to impossible (600).'],
    next: ['to next word', 'Each bar is the current step: from where this word begins to where the next one does.'],
  };
  const tog = document.getElementById('stats-scale');
  if (tog) { tog.textContent = SCALE_TEXT[scale][0]; tog.title = `${SCALE_TEXT[scale][1]} Click to cycle: to epic, to impossible, to next word.`; tog.onclick = () => stats?.cycleScale(); }
  const epicTop = Math.max(BAR_TOP, ...ranges.map(r => r ? (LEVELS[r.level + 1] ?? r.hi) : 0));
  box.replaceChildren(...STAT_KEYS.map((s, i) => {
    const r = ranges[i];
    const row = document.createElement('div'); row.className = 'stat-row';
    const name = document.createElement('span'); name.className = 'stat-name'; name.textContent = STAT_SHORT[s];
    const word = document.createElement('span'); word.className = 'stat-word'; word.textContent = r ? (scale === 'next' && r.next ? `${r.word} → ${r.next}` : r.word) : '?';
    const bar = document.createElement('div'); bar.className = 'stat-bar';
    // the span this bar covers, and its ticks (each word's start; in a single step, its fifths)
    const last = LEVELS.length - 1;
    const [base, top] = scale === 'next' ? (r && r.level < last ? [LEVELS[r.level], LEVELS[r.level + 1]] : [LEVELS[last] - 1, LEVELS[last]]) : [0, scale === 'impossible' ? LEVELS[last] : epicTop];
    const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - base) / (top - base)) * 100)).toFixed(2)}%`;
    const ticks = scale === 'next' ? [1, 2, 3, 4].map(k => base + (top - base) * k / 5) : LEVELS.filter(l => l > 1 && l < top && (scale !== 'impossible' || l >= BAR_TOP));
    for (const l of ticks) { const tk = document.createElement('i'); tk.className = 'stat-tick'; tk.style.left = pct(l); bar.append(tk); }
    if (r) {
      const fill = document.createElement('div'); fill.className = 'stat-fill'; fill.style.width = pct(r.lo);
      const band = document.createElement('div'); band.className = `stat-band${r.fifth === undefined ? ' stat-band-wide' : ''}`; band.style.left = pct(r.lo); band.style.width = `calc(${pct(r.hi + 1)} - ${pct(r.lo)})`;
      bar.append(fill, band);
      // a herb's raise for now: past what he has, sure part (1 a herb) solid, what it may be (up to 3) striped; no more
      // than the game allows in all (10 + a tenth of the stat: std/living/stats.c add_tmp_stat)
      const ups = statRaises.filter(x => x.stat === s && x.sign > 0), downs = statRaises.filter(x => x.stat === s && x.sign < 0);
      let raiseText = '';
      if (ups.length) {
        const sum = (f: (x: typeof ups[number]) => number) => ups.reduce((t, x) => t + f(x), 0);
        const cap = 10 + Math.floor(r.lo / 10), lo = Math.min(sum(x => x.lo ?? 1), cap), hi = Math.min(sum(x => x.hi ?? 3), cap);
        const sure = document.createElement('div'); sure.className = 'stat-raise'; sure.style.left = pct(r.hi + 1); sure.style.width = `calc(${pct(r.hi + 1 + lo)} - ${pct(r.hi + 1)})`;
        const may = document.createElement('div'); may.className = 'stat-raise stat-raise-may'; may.style.left = pct(r.hi + 1 + lo); may.style.width = `calc(${pct(r.hi + 1 + hi)} - ${pct(r.hi + 1 + lo)})`;
        bar.append(sure, may);
        raiseText += `\nRaised for now: +${lo}${hi > lo ? ` to +${hi}` : ''}, so ${r.lo + lo} to ${r.hi + hi}`;
      }
      if (downs.length) {
        const lo = downs.length, hi = 3 * downs.length;
        const cut = document.createElement('div'); cut.className = 'stat-lower'; cut.style.left = pct(r.lo - hi); cut.style.width = `calc(${pct(r.lo)} - ${pct(r.lo - hi)})`;
        bar.append(cut);
        raiseText += `\nLowered for now: −${lo} to −${hi}`;
      }
      // (past the longest this herb has been timed to last: probably over, drawn faint)
      const over = (x: typeof ups[number]) => { const l = x.herb ? herbLasts(x.herb) : null; return !!l && Date.now() - x.at > l.most * 1000; };
      if (ups.length && ups.every(over)) for (const el of bar.querySelectorAll<HTMLElement>('.stat-raise')) el.classList.add('stat-raise-past');
      for (const x of [...ups, ...downs]) raiseText += `\n  ${x.herb ? `the ${x.herb}` : 'something'}, ${Math.round((Date.now() - x.at) / 60_000)} min ago: ${x.sign > 0 ? '+' : '−'}${x.lo !== undefined ? `${x.lo}${x.hi! > x.lo ? ` to ${x.hi}` : ''} (measured by meditating)` : '1 to 3'}, over by ${new Date(x.at + 10 * 60_000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} at the latest${x.herb && herbLasts(x.herb) ? `; it has ${herbLasts(x.herb)!.text}${over(x) ? ', so probably over' : ''}` : ''}`;
      if (raiseText) raiseText += '\n(each herb\'s raise is a fresh 1–3, the same for every stat herb and at any stat: a test of one use doesn\'t change what the next gives)';
      const step = r.next ? `${r.word} (${LEVELS[r.level]}–${LEVELS[r.level + 1] - 1}), then ${r.next} at ${LEVELS[r.level + 1]}` : r.word;
      row.title = `${s[0].toUpperCase()}${s.slice(1)}: ${r.lo === r.hi ? r.lo : `${r.lo} to ${r.hi}`}\n${step}\n` + (r.fifth !== undefined
        ? `Meditating said ${['very far from', 'far from', 'halfway to', 'close to', 'very close to'][r.fifth]} ${r.next}, ${ago(r.at)} (it may have grown since).`
        : 'Only the word is known: meditate to narrow it to a fifth of the step.')
        // what the next word costs: a stat is its experience to the power 0.278 (sys/formulas.h F_EXP_TO_STAT)
        + raiseText
        + (r.next ? `\n${r.next} needs about ${span(statToExp(LEVELS[r.level + 1]) - statToExp(r.hi), statToExp(LEVELS[r.level + 1]) - statToExp(r.lo))} more experience in it (the step after costs more: experience grows as the stat to the power 3.6).` : '');
    } else row.title = `${s}: not known yet (it comes with login, "stats" or meditating)`;
    for (const el of [name, word, bar]) el.title = row.title;
    row.append(name, word, bar);
    return row;
  }));
}

/** One card for a lump of small things (coins, odds and ends), its tooltip listing them. */
function lumpCard(row: HTMLElement, glyph: string, label: string, items: string[]) {
  if (!items.length) return;
  const c = document.createElement('div'); c.className = 'here-card here-object here-lump';
  const t = document.createElement('div'); t.className = 'here-thumb'; t.textContent = glyph;
  const l = document.createElement('div'); l.className = 'here-label'; l.textContent = label;
  c.title = items.join('\n');
  c.append(t, l);
  row.append(c);
}
const lumpCount = (items: string[]) => items.reduce((a, x) => a + counted(x).n, 0);

/**
 * "My inventory": a card for each thing Scar carries (what he wields or wears marked), then what's in each
 * of his containers, matched to the Codex · Objects (its picture, when it has one; click to open it). From
 * the last inventory look (ScottMud's own, or yours).
 */
// ------------------------------------------------------------------ herbs: the cooldown
// std/herb.c: a herb taken starts a cooldown (LIVE_I_HERB_INTERVAL, else F_HERB_INTERVAL: 60 seconds); one taken
// sooner is refused, "The <herb> is too much for you." (as it is on a full stomach). Any herb command (a click in
// the panel, typed, or Claude's) counts once the game hasn't refused it; the countdown sits in the panel's header.
// Scar's own cooldown is shorter than the default (about 48 seconds, as the player timed it), and it's learnt from
// play: a herb that goes down sooner than thought shortens it, one refused after it ran out lengthens it.
let herbCooldownMs = Number(localStorage.getItem('herbCooldownMs') ?? 0) || 48_000;
let herbLastAt = Number(localStorage.getItem('herbLastAt') ?? 0) || 0;
let herbReadyAt = Number(localStorage.getItem('herbReadyAt') ?? 0) || 0;
function setHerbCooldown(ms: number, why: string) {
  ms = Math.round(Math.max(5_000, Math.min(180_000, ms)) / 1000) * 1000;
  if (ms === herbCooldownMs) return;
  herbCooldownMs = ms; localStorage.setItem('herbCooldownMs', String(ms));
  tell(`Herb cooldown: ${ms / 1000} seconds now (${why}).`);
}
/** The herb ScottMud is having him take, from the jar to its going down. */
let herbTaking: string | null = null;
/** When the game last said he could take another. */
let herbSaidReady = 0;
let herbPending: { at: number; timer: number } | null = null, herbCoolTimer: number | undefined;
// (singular: supplies.ts, as the game makes its plurals)
/** "eat berry", "apply salve": a herb verb on one of his herbs (not food: "eat fresh berries" isn't a herb). */
function isHerbCommand(cmd: string): boolean {
  const m = /^\s*(eat|apply|chew|smoke|inhale|drink)\s+(.+?)\s*$/i.exec(cmd);
  if (!m || !supplies) return false;
  const want = m[2].toLowerCase().replace(/^(?:a|an|the|one|1)\s+/, '').split(/\s+/).map(singular);
  // (by its look, "green rose", or by its true name, "pawnrose": an identified herb is used by that: herbWord)
  // (and the one being taken now: the last of its kind is off the jar's list once it's in his hand, 2026-12-31)
  const names = [...(herbStock()).map(h => h.name), ...supplies.looseHerbs().map(h => h.name), ...(herbTaking ? [herbTaking] : [])];
  const herbs = names.flatMap(n => [herbKey(n), bracketName(n)?.toLowerCase(), supplies!.data.herbInfo?.[herbKey(n)]?.trueName].filter((x): x is string => !!x)).map(n => n.split(/\s+/).map(singular));
  return herbs.some(ws => want[want.length - 1] === ws[ws.length - 1] && want.every(w => ws.includes(w)));
}
function herbCommand(cmd: string) {
  if (!isHerbCommand(cmd)) return;
  if (herbPending) window.clearTimeout(herbPending.timer);
  const at = Date.now();
  // (no refusal by then: it went down, and the cooldown runs from when it was sent)
  herbPending = { at, timer: window.setTimeout(() => {
    herbPending = null;
    // (went down while the timer still ran: the cooldown is no longer than the time since the last one)
    const since = at - herbLastAt;
    if (herbLastAt && at < herbReadyAt && since > 0) setHerbCooldown(Math.floor(since / 1000) * 1000, 'a herb went down sooner than the timer said');
    herbLastAt = at; localStorage.setItem('herbLastAt', String(at));
    setHerbReady(at + herbCooldownMs);
  }, 2500) };
}
function herbCooldownLine(t: string) {
  // the game's own word that the cooldown is over (std/player.c cooldown_expired_hook): ready now, and the cooldown is
  // the time since the last herb (when that's one this timer saw: not one from before a reload long ago)
  if (/^You feel ready to consume another herb\.$/.test(t)) {
    herbSaidReady = Date.now();
    const since = Date.now() - herbLastAt;
    if (herbLastAt && since > 5_000 && since < 180_000 && Math.abs(since - herbCooldownMs) >= 2_000) setHerbCooldown(since, 'the game said the cooldown was over');
    if (herbReadyAt > Date.now()) setHerbReady(Date.now());
    return;
  }
  if (!herbPending) return;
  if (/\bis too much for you\.$|^What\?$|^You find no\b|^(?:Eat|Apply|Chew|Smoke|Inhale|Drink) what\?$/i.test(t)) {
    window.clearTimeout(herbPending.timer);
    // refused after the timer ran out, soon enough after the last that it's the cooldown (not a full stomach): longer than that
    const since = herbPending.at - herbLastAt;
    if (/too much for you/i.test(t) && herbLastAt && herbSaidReady < herbLastAt && herbPending.at >= herbReadyAt && since < herbCooldownMs + 30_000) {
      setHerbCooldown(Math.ceil(since / 1000) * 1000 + 1000, 'a herb was refused after the timer had run out');
      setHerbReady(herbLastAt + herbCooldownMs);
    }
    herbPending = null;
  }
}
function setHerbReady(at: number) { herbReadyAt = at; localStorage.setItem('herbReadyAt', String(at)); renderHerbCooldown(); skillBar?.render(); }
/** The header's countdown: the time left, "0:42", while it runs, "ready" after (nothing until a herb has been taken). */
function renderHerbCooldown() {
  const el = document.getElementById('herbs-cool');
  if (!el) return;
  window.clearTimeout(herbCoolTimer);
  if (!herbReadyAt) { el.hidden = true; return; }
  const left = Math.ceil((herbReadyAt - Date.now()) / 1000);
  el.hidden = false;
  el.classList.toggle('cooling', left > 0); el.classList.toggle('ready', left <= 0);
  el.textContent = left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'ready';
  el.title = `Herb cooldown: ${herbCooldownMs / 1000} seconds after each herb (learnt from play). ${left > 0 ? `Next herb in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}; one taken before this runs out is refused ("…is too much for you").` : 'It has run out.'}`;
  if (left > 0) herbCoolTimer = window.setTimeout(renderHerbCooldown, 1000 - (Date.now() % 1000) + 5);
}
/** The ways a herb is taken (std/herb.c: "eat" unless the herb sets its own ingest verb), with the panel's icon for each. */
const HERB_VERBS: Record<string, string> = { eat: '🌿', apply: '🩹', chew: '🦷', smoke: '💨', inhale: '👃', drink: '💧' };
/** A herb's name as the game takes it: "[green onion] little green onion" is the little green onion. */
function herbKey(name: string): string { return name.replace(/^\[[^\]]*\]\s*/, '').trim().toLowerCase(); }
const herbVerb = (name: string) => supplies?.data.herbVerbProven?.[herbKey(name)] ?? supplies?.data.herbVerbs?.[herbKey(name)] ?? 'eat';
/**
 * The ways a herb can be taken, as far as the game has shown (std/herb.c): "eat" always goes down, and the herb's own
 * ingest verb if it has one; any other verb isn't the herb's at all ("What?"). So a verb the game took other than eat
 * is its own, and the only one that works (eaten, such a herb does nothing: ate_non_eat_herb); one it refused is out.
 */
function herbVerbsFor(name: string): string[] {
  const k = herbKey(name), proven = supplies?.data.herbVerbProven?.[k];
  if (proven) return [proven];
  const not = supplies?.data.herbVerbNot?.[k] ?? [];
  return Object.keys(HERB_VERBS).filter(v => !not.includes(v));
}
/** What the game made of taking a herb one way: taken ("You chew a grey bark."), or not a way it can be taken ("What?"). */
function herbVerbResult(name: string, verb: string, reply: string) {
  if (!supplies) return;
  const k = herbKey(name), d = supplies.data;
  const v = verb.toLowerCase();
  if (new RegExp(`^\\s*(?:>\\s*)*You ${v}\\b`, 'im').test(reply)) {
    if (v !== 'eat' && d.herbVerbProven?.[k] !== v) {
      (d.herbVerbProven ??= {})[k] = v; (d.herbVerbs ??= {})[k] = v;
      tell(`The ${k} is taken by ${v}ing (the game took "${v}"): the only way that works for it, so its menu is just that now.`);
      supplies.touch(); renderHerbs();
    }
    return;
  }
  if (NOT_UNDERSTOOD.test(reply) && v !== 'eat') {
    const not = ((d.herbVerbNot ??= {})[k] ??= []);
    if (!not.includes(v)) not.push(v);
    if (d.herbVerbs?.[k] === v) delete d.herbVerbs[k];
    tell(`The ${k} can't be taken by ${v}ing (the game didn't know "${v}" for it): taken off its menu.`);
    supplies.touch(); renderHerbs();
  }
}
/** A herb verb he typed, waiting on what the game makes of it. */
let herbTypedVerb: { name: string; verb: string; at: number; lines: string[] } | null = null;
function herbVerbLine(raw: string) {
  const p = herbTypedVerb;
  if (!p) return;
  if (Date.now() - p.at > 5000) { herbTypedVerb = null; return; }
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  if (!l) return;
  if (new RegExp(`^You ${p.verb}\\b`, 'i').test(l) || NOT_UNDERSTOOD.test(l)) { herbTypedVerb = null; herbVerbResult(p.name, p.verb, l); }
}
let herbBusy = false;
/**
 * A click on a herb in the Herbs panel: open the qarraba, take one out, close it, and eat it (or apply, smoke…: the
 * verb chosen for that herb). Refused (too soon after the last, or not understood): it goes back in.
 */
async function useHerb(rawName: string, loose: boolean): Promise<boolean | void> {
  // (measured: herbUseStart, just before it's taken)
  const sp = supplies;
  if (!sp || !connected) { tell('Not connected.'); return; }
  if (herbBusy) return;
  herbBusy = true; herbTaking = rawName; renderHerbs();
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  const name = herbKey(rawName), verb = herbVerb(rawName);
  const first = (r: string) => r.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean).slice(0, 3).join(' ');
  try {
    if (!loose) {
      await step(`open ${hbw()}`);
      const t = await takeHerbs(step, rawName), g = t.reply;
      await step(`close ${hbw()}`);
      if (!t.ok) { tell(`Couldn't take the ${name} out of the ${hbw()}: ${first(g) || 'no reply'}`); return; }
    }
    herbUseStart(rawName, verb);
    const r = await herbCmd(step, w => `${verb} ${w}`, rawName);
    for (const l of r.split('\n')) herbEffectLine(l); // (a quiet command's reply may not pass the line reader)
    herbVerbResult(name, verb, r);
    const refused = !r.trim() || NOT_UNDERSTOOD.test(r) || /\b(?:You can(?:no|')t|You are unable|unable to|You don't have|You have no|too soon|can't stomach|is too much for you)\b/i.test(r);
    tell(`${verb[0].toUpperCase()}${verb.slice(1)} ${name}: ${first(r) || 'no reply'}`);
    if (refused) {
      // (still in his hands: back into the qarraba)
      if (!loose) { await step(`open ${hbw()}`); await putHerbsIn(step, () => herbCmd(step, w => `put ${w} in ${hbw()}`, rawName)); await step(`close ${hbw()}`); }
      return false;
    }
    const none = sp.data.herbNoEffect ??= [];
    if (verb === 'eat' && /don't feel any effect/i.test(r)) {
      if (!none.includes(name)) none.push(name);
      tell(`The ${name} did nothing eaten: it may want another verb (right-click it in Herbs to choose one), or there was nothing for it to do.`);
    } else if (none.includes(name)) none.splice(none.indexOf(name), 1);
    sp.touch();
    return true;
  } finally {
    herbBusy = false; herbTaking = null;
    if (sp.herbBox()) await relist(step);
    renderHere();
  }
}
// ---- auto-herb (autoherb.ts): a toggle on the skill bar. While it's on, he takes a herb each time the cooldown runs out
/** When he last ate a skunk berry (kept over a reload). */
let lastingAt = Number(localStorage.getItem('lastingHerbAt') ?? 0) || 0;
let autoHerb = localStorage.getItem('autoHerb') === 'on', autoHerbWait = 0;
/** When he last pressed a key or clicked in ScottMud (a fight can go by on its buttons, nothing typed). */
let lastHandAt = 0;
for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => { lastHandAt = Date.now(); }, true);
const autoHerbRaised = new Map<string, number>();
/** The herb that would do him the most good now (autoherb.ts), or null when none he has would. */
function bestHerb(): HerbChoice | null {
  const now = Date.now();
  if (!supplies) return null;
  // (a raise lasts up to 10 min, std/living/stats.c; constitution's says only "You feel healthier.", so what this took is kept too)
  const raised = new Set([...statRaises.filter(r => r.sign > 0 && now - r.at < 10 * 60_000).map(r => r.stat.slice(0, 3)), ...[...autoHerbRaised].filter(([, at]) => now - at < 10 * 60_000).map(([t]) => t)]);
  const none = supplies.data.herbNoEffect ?? [];
  const herbs = herbStock().map(h => ({ name: h.name, count: h.count, jar: jarOf(h.name) }));
  const w = vitals.words();
  return pickHerb(herbs, { health: vitalFill('health', w.health ?? ''), mana: vitalFill('mana', w.mana ?? ''), fatigue: vitalFill('fatigue', w.fatigue ?? '') }, encounter.active, raised, new Set(herbs.map(h => h.name).filter(n => none.includes(herbKey(n)))), now - lastingAt < LASTING_MS);
}
function autoHerbDue() {
  if (!autoHerb || REPLAY || !supplies || !connected || !inGame || herbBusy || herbPending || castBusy || statTestSaid) return;
  const now = Date.now();
  if (now < herbReadyAt || now < autoHerbWait || now < replayingUntil) return;
  // (only while he's at the keys: in a fight, too, it's his doing that it goes on)
  if (now - Math.max(lastTypedAt, lastHandAt) > 10 * 60_000) return;
  // (out of a fight, not while something else is using the herb jar: a herb run, a sale)
  if (herbRun || herbSurveying) return;
  const pick = bestHerb();
  if (!pick) return;
  // (one that didn't go down, his stomach full or the herb not found: a while before the next try)
  autoHerbWait = now + 5_000;
  void eatPick(pick).then(ok => { if (!ok) autoHerbWait = Date.now() + 60_000; });
}
async function eatPick(pick: HerbChoice): Promise<boolean> {
  const ok = !!(await useHerb(pick.name, false));
  if (ok && pick.jar?.section === 'enhance') autoHerbRaised.set(pick.jar.type, Date.now());
  return ok;
}
/** The smart herb button: one taken now, the same as auto-herb would choose. */
function smartHerb(): Skill {
  const why = () => (!connected || !inGame ? 'Not connected.' : herbBusy || herbPending ? 'Taking one now.' : bestHerb() ? undefined : 'No herb he has would help now.');
  return { id: 'herb-smart', name: 'Smart herb', icon: SMARTHERB_ICON, group: 'Items', combat: 'help', foot: 'Click to take it; drag to move.',
    tip: () => { const p = connected ? bestHerb() : null; return `Takes the best herb he has for what he needs most now${p ? `: ${p.name}` : ''}.`; },
    state: () => { const no = why(); return { disabled: !!no, why: no, ...(herbReadyAt > Date.now() && herbCooldownMs > 0 ? { blocked: true, why: `Herb cooldown: ${Math.ceil((herbReadyAt - Date.now()) / 1000)} s.`, disabled: false, cooldown: { start: herbReadyAt - herbCooldownMs, total: herbCooldownMs } } : {}) }; },
    use: () => { const p = bestHerb(); if (p) void eatPick(p); } };
}
window.setInterval(autoHerbDue, 1_000);
/** The fight he was in is over (won, or left): auto-herb goes off with it. Turned on again out of a fight, it stays on until the end of the next. */
let autoHerbFight = false;
function autoHerbFights(on: boolean) {
  if (on) { autoHerbFight = true; return; }
  if (!autoHerbFight) return;
  autoHerbFight = false;
  if (autoHerb) setAutoHerb(false, 'Auto-herb is off: the fight is over.');
}
function setAutoHerb(on: boolean, say: string) { autoHerb = on; autoHerbWait = 0; localStorage.setItem('autoHerb', on ? 'on' : 'off'); tell(say); skillBar?.render(); }
/** Its own picture: a mortar with a pestle, berries and a leaf in it. */
const AUTOHERB_ICON = '<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" style="display:block"><rect width="36" height="36" rx="3" fill="#241a2e"/><path d="M22.5 15 29 4.6a1.9 1.9 0 0 1 3.2 2L26 17z" fill="#d9b98a" stroke="#6d5430" stroke-width=".8"/><path d="M9 15C6 10 8 5.500 13.500 4c2 5 .5 9-2.500 11.500z" fill="#6fbf4b" stroke="#2f6a22" stroke-width=".8"/><path d="M10.300 14.500 12.800 6.500" stroke="#2f6a22" stroke-width=".8"/><circle cx="15.500" cy="13.500" r="3.200" fill="#8e54c9" stroke="#4a2376" stroke-width=".7"/><circle cx="20.500" cy="13.800" r="2.900" fill="#a468de" stroke="#4a2376" stroke-width=".7"/><circle cx="14.700" cy="12.600" r=".8" fill="#e3cbf7"/><path d="M4.500 16h27c0 6-2.700 10-7.500 11.600L25.500 32h-15l1.500-4.400C7.200 26 4.500 22 4.500 16z" fill="#b9b2a6" stroke="#5e584e" stroke-width="1"/><path d="M4 14.800h28v2.800H4z" fill="#d8d1c4" stroke="#5e584e" stroke-width=".8"/></svg>';
/** The smart herb's: a sprig of leaves. */
const SMARTHERB_ICON = '<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" style="display:block"><rect width="36" height="36" rx="3" fill="#15261a"/><path d="M18 32C18 24 18 16 18.500 9" fill="none" stroke="#2f6a22" stroke-width="2" stroke-linecap="round"/><path d="M18.500 13C14.500 10 15 5.500 18.500 3c3.500 2.500 4 7 0 10z" fill="#8fd968" stroke="#2f6a22" stroke-width=".8"/><path d="M18 20C12 20.500 8 17.500 7 12.500c6-.5 10 2 11 7.500z" fill="#6fbf4b" stroke="#2f6a22" stroke-width=".8"/><path d="M18 24c6 .500 10-2.500 11-7.500-6-.5-10 2-11 7.500z" fill="#7fcf58" stroke="#2f6a22" stroke-width=".8"/></svg>';
/** Right-click on a herb: how it's taken. */
function herbMenu(ev: MouseEvent, rawName: string) {
  ev.preventDefault();
  document.getElementById('inv-menu')?.remove();
  const m = document.createElement('div'); m.id = 'inv-menu'; m.className = 'inv-menu';
  const name = herbKey(rawName), cur = herbVerb(rawName);
  // (where someone names herbs shown to them: that first)
  const who = textOf(mapper.current, 'herbNamer');
  if (who) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = `🔎 Identify (show to the ${who})`;
    b.onclick = () => { m.remove(); void identifyHerb(rawName, !(herbStock()).some(h => h.name === rawName)); };
    m.append(b);
    const unid = unidentifiedHerbs();
    if (unid.length > 1) { const all = document.createElement('button'); all.type = 'button'; all.textContent = `🔎 Identify all ${unid.length} unidentified`; all.onclick = () => { m.remove(); void identifyAllHerbs(); }; m.append(all); }
  }
  if (canMeditate(mapper.current) && statHerb(rawName)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = `🧪 Test effect (meditate, ${herbVerb(rawName)} it, meditate)`;
    b.onclick = () => { m.remove(); void testHerbStat(rawName, !(herbStock()).some(h => h.name === rawName)); };
    m.append(b);
  }
  {
    const b = document.createElement('button'); b.type = 'button';
    b.textContent = isSellable(rawName) ? '✓ 💰 Sellable (click to unmark)' : '💰 Mark sellable';
    b.onclick = () => { m.remove(); toggleSellable(rawName); };
    m.append(b);
  }
  // (where herbs are bought: the whole stack, or every one marked sellable)
  if (herbBuyerHere() && sellableStacks().length) {
    const b = document.createElement('button'); b.type = 'button';
    b.textContent = `💰 Sell all sellable (${sellableStacks().length} stack${sellableStacks().length === 1 ? '' : 's'})`;
    b.onclick = () => { m.remove(); void sellHerbStacks(sellableStacks()); };
    m.append(b);
  }
  if (herbBuyerHere()) {
    const b = document.createElement('button'); b.type = 'button';
    const have = herbStack(rawName);
    b.textContent = `💰 Sell ${have.count > 1 ? `all ${have.count}` : 'it'}`;
    b.onclick = () => { m.remove(); void sellHerbs(rawName); };
    m.append(b);
  }
  const ways = herbVerbsFor(rawName);
  for (const [v, icon] of Object.entries(HERB_VERBS).filter(([v]) => ways.includes(v))) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = `${v === cur ? '✓ ' : ''}${icon} ${v[0].toUpperCase()}${v.slice(1)}`;
    b.onclick = () => {
      m.remove();
      const vs = supplies!.data.herbVerbs ??= {};
      if (v === 'eat') delete vs[name]; else vs[name] = v;
      supplies!.touch(); renderHerbs();
      tell(`A click on the ${name} will ${v} it now.`);
    };
    m.append(b);
  }
  // Move to ▸ a category of the panel, whatever its description or uses say (kept as the player's word on it)
  {
    const sep = document.createElement('div'); sep.className = 'inv-menu-sep'; m.append(sep);
    const told = herbToldOf(rawName);
    const mv = document.createElement('button'); mv.type = 'button'; mv.className = 'inv-menu-sub'; mv.textContent = '📂 Move to ▸';
    const sub = document.createElement('div'); sub.className = 'inv-menu inv-submenu'; sub.hidden = true;
    const item = (label: string, on: boolean, run: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = `${on ? '✓ ' : ''}${label}`; b.onclick = () => { m.remove(); run(); supplies?.touch(); renderHerbs(); }; sub.append(b); };
    for (const g of HERB_GROUPS) {
      if (g.use === 'unknown') continue;
      item(g.label, !isSellable(rawName) && told?.use === g.use, () => {
        if (isSellable(rawName)) toggleSellable(rawName);
        const k = herbInfoKey(rawName), was = herbToldOf(rawName);
        (supplies!.data.herbTold ??= {})[k] = { use: g.use, text: was?.text ?? '', at: new Date().toISOString() };
        tell(`The ${name} is under ${g.label} now (your word on it).`);
      });
    }
    item('Sellable', isSellable(rawName), () => { if (!isSellable(rawName)) toggleSellable(rawName); });
    if (told || isSellable(rawName)) {
      const s2 = document.createElement('div'); s2.className = 'inv-menu-sep'; sub.append(s2);
      item('↺ Where ScottMud would put it', false, () => {
        if (isSellable(rawName)) toggleSellable(rawName);
        const t = supplies!.data.herbTold;
        if (t) { delete t[herbInfoKey(rawName)]; delete t[herbKey(rawName)]; }
        tell(`The ${name}: back where its description and uses put it.`);
      });
    }
    const show = () => {
      sub.hidden = false;
      const r = mv.getBoundingClientRect(), w = sub.offsetWidth || 170;
      sub.style.left = `${r.right + w > window.innerWidth ? r.left - w - 2 : r.right + 2}px`;
      sub.style.top = `${Math.min(r.top - 3, window.innerHeight - sub.offsetHeight - 8)}px`;
    };
    mv.onmouseenter = show; mv.onclick = show;
    for (const b of [...m.querySelectorAll('button')]) if (b !== mv) b.addEventListener('mouseenter', () => { sub.hidden = true; });
    m.append(mv);
    m.append(sub);
  }
  m.style.left = `${Math.min(ev.clientX, window.innerWidth - 170)}px`; m.style.top = `${Math.min(ev.clientY, window.innerHeight - 260)}px`;
  document.body.append(m);
  const away = (e: Event) => { if (!m.contains(e.target as Node)) { m.remove(); window.removeEventListener('mousedown', away, true); } };
  window.addEventListener('mousedown', away, true);
}
/** The player's word on which category a herb goes in (or what it does): by the herb, else by how it looks. */
/** A herb kept for a quest (the Herbs panel's Quest items): the player put it there, or an open quest asks for it. */
function herbForQuest(name: string): boolean { const t = herbToldOf(name); return t ? t.use === 'quest' : questWants(name); }
function herbToldOf(name: string) { const t = supplies?.data.herbTold; return t?.[herbInfoKey(name)] ?? t?.[herbKey(name)]; }
/**
 * The Herbs panel, under the inventory: what's in the qarraba (from its "qlist") and any herbs carried loose, a line
 * each with its count. Each line is a button: a click takes one and eats it (or its chosen verb); right-click chooses the verb.
 */
/**
 * Each use of an herb, measured (herbeffects.ts): opened as it's taken, from the panel or typed; the effect lines
 * lib/herb_support.c prints in the next few seconds are collected, and the vital words then are set against those
 * just before. A use with no effect line (refused, too soon) is dropped. A resistance's end ("You feel less
 * resistant.") goes on the oldest use whose resistance hasn't ended, for how long it lasted.
 */
// (ate: the game's "You eat the …" seen; closed: the prompt after it came. lib/herb_support.c's effects are said while
// the eat itself runs, std/herb.c remove_food → do_herb_effects, so all of them come before that prompt: what follows is
// the next command's reply ("You sacrifice a human tooth and a frosty red berry.", a cast; "You study the dark elf tooth
// carefully.", an appraisal: both once filed as skunk berries' effect, 2026-12-25/26))
let herbUsePending: { name: string; key: string; verb: string; at: number; fight?: boolean; moved?: boolean; ate?: boolean; closed?: boolean; before: Record<string, string>; lines: string[]; effects: { kind: EffectKind; detail?: string }[]; timer: number } | null = null;
function herbUseStart(name: string, verb: string) {
  if (REPLAY || !supplies) return;
  const key = herbKey(name);
  if (herbUsePending?.key === key && Date.now() - herbUsePending.at < 1500) return; // (the panel's, seen again as a command)
  if (herbUsePending) { window.clearTimeout(herbUsePending.timer); herbUseEnd(); }
  herbUsePending = { name, key, verb, at: Date.now(), fight: encounter.active, before: vitals.words(), lines: [], effects: [], timer: window.setTimeout(herbUseEnd, 3000) };
}
function herbEffectLine(raw: string) {
  if (REPLAY || !supplies) return;
  const line = raw.replace(/^(?:>\s*)+/, '').trim();
  // (a skunk berry, whoever had him eat it: its effect is on from now)
  if (LASTING_EATEN.test(line)) { lastingAt = Date.now(); localStorage.setItem('lastingHerbAt', String(lastingAt)); }
  if (herbUsePending && !herbUsePending.closed && /^You (?:eat|apply|chew|smoke|inhale|drink|rub|swallow)\b/.test(line)) herbUsePending.ate = true;
  const e = effectOf(line);
  // (anything else said to him right after he took it, not a blow: the herb's own effect, kept in its words)
  if (!e) {
    const p = herbUsePending;
    if (p && !p.moved && !p.closed && Date.now() - p.at < 3000 && herbOwnLine(line) && !combatLog?.lastKind && !p.lines.includes(line)) { p.effects.push({ kind: 'other', detail: line }); p.lines.push(line); }
    return;
  }
  if (e.kind === 'resist-end') {
    const open = Object.values(supplies.data.herbUses ?? {}).flat().filter(u => !u.resistEnded && u.effects.some(x => x.kind === 'resist') && Date.now() - Date.parse(u.at) < 30 * 60_000).sort((a, b) => a.at.localeCompare(b.at))[0];
    if (open) { open.resistEnded = new Date().toISOString(); supplies.touch(); renderHerbs(); renderMapHealth(); }
    return;
  }
  // (a stat raised for now, up to 10 min (do_tmp_stat; F_TMP_STAT_MAX_TIME 30 × 20 s): meditation's readings meanwhile
  // aren't his stats)
  // (the same line can come twice: a herb's use reads its own reply, and the line passes the reader too)
  if ((e.kind === 'stat' || e.kind === 'stat-loss') && !(statLineSeen && statLineSeen.line === line && Date.now() - statLineSeen.at < 3000)) {
    statLineSeen = { line, at: Date.now() };
    statRaisedUntil = Date.now() + 10 * 60_000; localStorage.setItem('statRaisedUntil', String(statRaisedUntil)); statTestSaid?.push(line);
    if (STAT_KEYS.includes(e.detail as StatKey)) { statRaises.push({ stat: e.detail as StatKey, at: Date.now(), sign: e.kind === 'stat' ? 1 : -1, ...(herbUsePending ? { herb: herbUsePending.key } : {}) }); keepStatRaises(); }
  }
  // (each effect line once a use: lib/herb_support.c add_effect_message never repeats one)
  if (herbUsePending && !herbUsePending.closed && Date.now() - herbUsePending.at < 4000 && !herbUsePending.lines.includes(line)) { herbUsePending.effects.push(e); herbUsePending.lines.push(line); }
}
function herbUseEnd() {
  const p = herbUsePending;
  herbUsePending = null;
  if (!p || !supplies || !p.effects.length) return;
  const int = statBounds('intelligence');
  const tn = (bracketName(p.name) ?? supplies.data.herbInfo?.[herbInfoKey(p.name)]?.trueName)?.toLowerCase();
  const use = { at: new Date(p.at).toISOString(), ...(tn ? { trueName: tn } : {}), verb: p.verb, effects: p.effects, lines: p.lines, before: p.before, after: vitals.words(), ...(encounter.active || p.fight ? { fight: true } : {}), maxHp: scarMaxHp() ?? undefined, maxMana: int ? (maxMana(int.lo) + maxMana(int.hi)) / 2 : undefined };
  const list = ((supplies.data.herbUses ??= {})[p.key] ??= []);
  list.push(use);
  if (list.length > 40) list.shift();
  supplies.touch();
  const m = measured(list, herbLadders());
  if (m?.short) tell(`Herb ${p.key}: ${m.short}.`);
  renderHerbs();
  if (use.effects.some(e => e.kind === 'resist')) renderMapHealth(); // (its icon under his bars)
}
const herbLadders = () => ({ health: vitalLadder('health'), mana: vitalLadder('mana'), fatigue: vitalLadder('fatigue') });
/** An herb taken by a typed command ("eat leaf"): measured too, when the word fits one herb in his hands. */
function herbTyped(cmd: string) {
  const m = /^\s*(eat|apply|chew|smoke|inhale|drink|rub|swallow)\s+(.+?)\s*$/i.exec(cmd);
  if (!m || !supplies) return;
  const words = m[2].toLowerCase().split(/\s+/).filter(w => !/^(?:the|a|an|my|\d+)$/.test(w));
  const fits = supplies.looseHerbs().map(h => h.name).filter(h => { const k = herbKey(h).split(/[\s-]+/), b = (bracketName(h) ?? '').toLowerCase().split(/\s+/); return words.every(w => k.includes(w) || b.includes(w) || k.some(x => x === `${w}s` || `${x}s` === w)); });
  if (fits.length === 1) { herbUseStart(fits[0], m[1].toLowerCase()); herbTypedVerb = { name: fits[0], verb: m[1].toLowerCase(), at: Date.now(), lines: [] }; }
}

/** An examine of an herb he holds (his own or the re-check's): what it said, read for what it's for (herbs.ts). */
/** Returns which herb it is, as the listing writes it ("[tyelka] brown broad-headed mushroom"), when it said. */
function herbFromExamine(cmd: string, reply: string, known?: string): string | undefined {
  if (!supplies || !reply.trim() || NOT_UNDERSTOOD.test(reply) || /^You find no\b/i.test(reply.trim())) return;
  const m = /^(?:exa|examine|x|look at|l at)\s+(.+)$/i.exec(cmd.trim());
  if (!m && !known) return;
  const held = [...(herbStock()), ...supplies.looseHerbs()].map(h => h.name);
  let name = known;
  if (!name) {
    const words = m![1].toLowerCase().replace(/\s+(?:in|from)\s+.*$/, '').split(/\s+/).filter(w => !/^(?:the|a|an|my|first|second|third)$/.test(w));
    const fit = (h: string) => { const k = herbKey(h).split(/[\s-]+/), b = (bracketName(h) ?? '').toLowerCase().split(/\s+/); return words.every(w => k.includes(w) || b.includes(w) || k.some(x => x === `${w}s` || `${x}s` === w)); };
    // (what's in his hands answers first: the game doesn't reach into the closed qarraba)
    const inHand = supplies.looseHerbs().map(h => h.name).filter(fit), fits = inHand.length ? inHand : held.filter(fit);
    if (fits.length !== 1) return; // (two herbs the word fits: which one answered isn't known)
    name = fits[0];
  }
  const text = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '')).filter(l => l.trim() && !/^You (?:study|appraise|consider)\b/.test(l.trim()) && !/^You see .+ inside the (?:open |closed )?[\w -]+\.$/.test(l.trim())).join('\n').trim();
  if (!text) return;
  // (only a description of it: "This is a garlic bulb…", or one naming what it is. A reply that went astray, "You start
  // to search." or a smell in the room, isn't saved as what the herb is)
  // (its own bracket first: two look-alikes share a short name, each with its own)
  // (known only by its look: the description says which of the herbs that look so it is. It was taken for the first
  // of them in the jar, so a Tyelka's description was held to be another herb's and thrown away, 2026-12-29)
  const look = herbKey(name), names = herbNamesFor(name), own = bracketName(name) ?? whichHerb(look, text, names);
  // (none of the herbs known by this look: one more that looks so, if it says as much; else some other thing answered)
  if (!own && names.length && !text.toLowerCase().replace(/\s+/g, ' ').includes(look.replace(/^\w+ of /, ''))) return;
  { const head = look.split(/\s+/).pop()!, br = bracketName(name)?.toLowerCase();
    const low = text.toLowerCase();
    if (BUSY.test(text) || /^You (?:start to search|search everywhere|find)\b/.test(text) || !(/^(?:This|These|It)\b/.test(text) || low.includes(head) || (br && low.includes(br)))) return;
    // (one he can identify is described by its true name: a description naming none of it is another herb's, which
    // the word sent also fitted)
    if (br && !low.includes(br) && !low.includes(br.split(/\s+/).pop()!)) return; }
  const boxed = (herbStock()).some(h => herbKey(h.name) === herbKey(name!));
  const r = readHerb(text, own, { listed: boxed && !names.length, short: look });
  const which = r.trueName && (own || names.length) ? `[${r.trueName}] ${look}` : name;
  if (!known && supplies.looseHerbs().some(h => herbKey(h.name) === look && h.count === 1)) herbInHand.set(look, which);
  const key = herbInfoKey(which, r.trueName), was = supplies.data.herbInfo?.[key];
  if (was?.told && !r.identified) return which; // (what someone who knows told him outranks his own "you don't know")
  (supplies.data.herbInfo ??= {})[key] = { ...r, rev: supplies.data.herbalismRev ?? 0, at: new Date().toISOString() };
  supplies.touch();
  if (r.identified && was && !was.identified) tell(`Herbalism: the ${key} is ${r.trueName ? `${/^[aeiou]/.test(r.trueName) ? 'an' : 'a'} ${r.trueName}` : 'known now'}${r.why ? `: "${r.why}"` : ''}.`);
  renderHerbs();
  return which;
}
// ---- spells and their components (spells.ts). "spells" lists each with its components; its help scroll says whether
// it's cast at an enemy. What a known spell takes is kept out of the Herbs and Finances panels and shown under its
// spell in Spell Components; in a fight, the map's bar has a button for each combat spell, greyed out while a
// component is missing.
type SpellStock = { name: string; where: string; count: number; box?: string };
const COIN_COMP = /^(platinum|gold|silver|copper) coins?$/;
/** Where he has a component: carried loose, in a container (the qarraba, his pack), among his gems, or his coins. */
function spellStock(comp: string): SpellStock[] {
  if (!supplies) return [];
  const tn = herbTrueName;
  const out: SpellStock[] = [];
  for (const c of supplies.data.carried ?? []) if (!/^(?:worn|wielded)$/i.test(c.category) && isComponent(comp, c.name, tn(c.name))) out.push({ name: c.name, where: 'carried', count: c.count });
  for (const [box, b] of Object.entries(supplies.data.containers ?? {})) for (const c of b.contents) if (isComponent(comp, c.name, tn(c.name))) out.push({ name: c.name, where: box, count: c.count, box });
  for (const [g, k] of Object.entries(finances?.data.gems ?? {})) if (isComponent(comp, g)) out.push({ name: g, where: 'gems', count: k });
  for (const [t, k] of Object.entries(finances?.data.tokens ?? {})) if (isComponent(comp, t)) out.push({ name: t, where: 'coins', count: k });
  const coin = COIN_COMP.exec(comp);
  if (coin) { const k = finances?.data.held.coins[coin[1] as Denom] ?? 0; if (k) out.push({ name: `${coin[1]} coin`, where: 'purse', count: k }); }
  return out;
}
/** How many times he could cast it with what he has (Infinity when it takes nothing). */
function spellCasts(s: Spell): number { return Math.min(Infinity, ...s.components.map(c => spellStock(c).reduce((t, x) => t + x.count, 0))); }
/** Whether a thing is a component of one of his spells (then it's shown under the spell, not with herbs or gems). Coins stay money. */
function isSpellComponent(name: string): boolean {
  const sp = supplies?.data.spells;
  if (!sp) return false;
  const tn = herbInfoOf(name)?.trueName ?? bracketName(name);
  return Object.values(sp).some(s => s.components.some(c => !COIN_COMP.test(c) && isComponent(c, name, tn)));
}
/** What the game said to "spells" or to a spell's help, typed or ScottMud's own. */
function spellsFromReply(cmd: string, reply: string) {
  if (!supplies) return;
  spellbookReply(cmd, reply);
  songbookReply(cmd, reply);
  const c = cmd.trim().toLowerCase();
  if (c === 'spells') {
    const list = parseSpellList(reply);
    if (!list) return;
    const was = supplies.data.spells ?? {};
    supplies.data.spells = Object.fromEntries(list.map(s => [s.name, { ...was[s.name], ...s }]));
    // (what each of his book's does, kept for when it's not memorised and so not listed)
    { const b = supplies.data.spellbook; if (b) for (const s of list) if (b.chapters.some(c => c.spells.some(x => x.name === s.name))) (b.about ??= {})[s.name] = s.desc; }
    supplies.touch(); renderSpells(); spellHelpSoon(); spellbookView?.render();
    return;
  }
  const h = /^help\s+(.+)$/.exec(c);
  const sp = supplies.data.spells;
  // (the scroll of a spell in his book: kept, for the spellbook panel and the bar)
  { const n = h?.[1].split(/\s+/).pop(), b = supplies.data.spellbook; if (n && b?.chapters.some(x => x.spells.some(s => s.name === n)) && parseSpellHelp(reply)) { (b.help ??= {})[n] = reply.trim(); supplies.touch(); } }
  if (h && sp) {
    const name = h[1].split(/\s+/).pop()!;
    const info = parseSpellHelp(reply);
    if (sp[name] && info) { sp[name] = { ...sp[name], ...info, help: h[1] }; supplies.touch(); renderSpells(); }
  }
}
// ---- the spellbook (spellbook.ts, spellbookview.ts)
let spellbookView: SpellbookView | undefined;
function initSpellbook() {
  const body = document.getElementById('spellbook-body');
  if (!body || spellbookView) return;
  spellbookView = new SpellbookView(body, {
    book: () => supplies?.data.spellbook,
    castable: () => supplies?.data.spells ?? {},
    send: cmd => { sendCommand(cmd); },
    ask: (cmd, done) => quietly(cmd, r => { spellsFromReply(cmd, r); done(r); }),
    connected: () => connected,
    // (its details' "Target:" line: the School's help read like the Academy's scrolls, spells.ts parseSpellHelp)
    targetOf: name => supplies?.data.spells?.[name]?.target ?? (supplies?.data.spellbook?.help?.[name] ? parseSpellHelp(supplies.data.spellbook.help[name])?.target : undefined),
    castAt: (spell, item) => withHeld(oneOfItem(item), w => sendCommand(`cast ${spell} ${w}`)),
    items: () => {
      const all = (supplies?.data.carried ?? []).filter(c => !isCoins(c.name));
      return all.map(c => ({ name: c.name, count: c.count, slot: equipment?.find(c.name)?.slot, category: c.category }));
    },
  });
  spellbookView.render();
  // (opened by its button: the panels say only that something changed, so the card itself is watched)
  const card = document.getElementById('spellbook-card');
  let was = card?.classList.contains('open') ?? false;
  if (card) new MutationObserver(() => { const now = card.classList.contains('open'); if (now && !was) spellbookOpened(card); was = now; }).observe(card, { attributes: true, attributeFilter: ['class'] });
}
/** Opened: drawn, and read again if it hasn't been in ten minutes (or ever). */
function spellbookOpened(card: HTMLElement) {
  initSpellbook();
  if (!card.classList.contains('open')) return;
  const at = supplies?.data.spellbook?.at;
  if (connected && (!at || Date.now() - Date.parse(at) > 10 * 60_000)) spellbookView?.refresh(); else spellbookView?.render();
}
/** What the game said to a spellbook command, typed or sent from the panel. */
function spellbookReply(cmd: string, reply: string) {
  if (!supplies) return;
  const c = cmd.trim().toLowerCase().replace(/\s+/g, ' ');
  const was = supplies.data.spellbook;
  const first = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).find(Boolean) ?? '';
  if (/^read spellbook\b/.test(c)) {
    const b = parseSpellbook(reply);
    if (!b) return;
    // (a chapter read alone, "read spellbook cantrip spells": only it replaced)
    const chapters = c === 'read spellbook' || !was ? b.chapters : was.chapters.map(x => b.chapters.find(y => y.name === x.name) ?? x);
    supplies.data.spellbook = { ...was, ...b, chapters };
    supplies.touch(); spellbookView?.render();
    return;
  }
  const mem = /^(un)?memori[sz]e\s+(.+)$/.exec(c);
  if (mem) {
    const name = spellWord(mem[2]);
    const done = memorisedLine(reply);
    if (!mem[1] && done && was) {
      was.lastMemorised = new Date().toISOString();
      for (const ch of was.chapters) for (const s of ch.spells) if (s.name === done) s.memorised = true;
      spellbookView?.say(`Memorised ${done}.`);
    } else if (!mem[1]) spellbookView?.say(memoriseRefusal(reply) ?? first);
    else {
      // (unmemorising's own words aren't in the logs yet: the list read again says whether it went)
      spellbookView?.say(first);
      if (was && !/\b(?:not|n't|no)\b/i.test(first)) for (const ch of was.chapters) for (const s of ch.spells) if (s.name === name) s.memorised = false;
    }
    supplies.touch();
    quietly('spells', r => spellsFromReply('spells', r));
    quietly('read spellbook', r => spellbookReply('read spellbook', r));
    return;
  }
  const cast = /^cast\s+(\w+)/.exec(c);
  if (cast && /What do you wish to target\?/i.test(reply)) { spellbookView?.needsTarget(cast[1]); supplies.touch(); }
  else if (cast && /^Cast what\?/i.test(first)) spellbookView?.say(`${cast[1]} isn't memorised (cmd/live/magic.c: "Cast what?").`);
}
// ---- the Minstrels: the songbook (minstrel.ts, songbookview.ts)
let songbookView: SongbookView | undefined;
const minstrel = (): MinstrelData => (supplies ? (supplies.data.minstrel ??= {}) : {});
const songWay = () => minstrel().way ?? 'perform';
/** Every song he can do. */
const songsKnown = () => { const b = supplies?.data.minstrel?.book; return b ? [...b.power, ...b.mundane, ...b.ballads] : []; };
const isPower = (song: string) => !!supplies?.data.minstrel?.book?.power.includes(song);
/** A Song of Power now: performed, sung or played by the state of his voice and instrument, and why it can't be, if it can't. */
function powerNow(song: string) {
  const d = minstrel(), carried = supplies?.data.carried ?? [];
  // (his instrument looked for only where the inventory has been read)
  const name = d.instrument?.name, has = !name || !carried.length || carried.some(c => c.name.toLowerCase().includes(name.toLowerCase()));
  const cant = !connected ? 'Not connected.' : songForCombat(d, song)?.combat && !encounter.active ? 'For combat: Scar has no foe now.' : null;
  return { ...powerWay(d, has), cant };
}
/** A song done: a Song of Power in the way his state calls for, any other in the way picked in the panel. */
function doSong(song: string) {
  if (!isPower(song)) { sendCommand(`${songWay()} ${song}`); return; }
  if (powerNow(song).cant) return;
  // (a cast going on: it waits for that to land)
  if (encounter.active && (castingNow() || castBusy)) { songOnce = song; return; }
  performSong(song);
}
/**
 * What the game says of his Songs of Power, asked where it isn't known: his book when none is in it yet, "songs", and each
 * song's "songnotes". Out of a fight, and folded away in the Claude window.
 */
let songsAskedLink = -1;
function learnSongs(again = false) {
  if (!supplies || !connected || REPLAY || !inGame || encounter.active || !isMinstrel()) return;
  if (!again && songsAskedLink === steedLinkAt) return; // (once a login)
  songsAskedLink = steedLinkAt;
  const fold = gagFold('Reading his Songs of Power'), ask = (cmd: string, then: (r: string) => void) => quietly(cmd, then, false, fold);
  const each = () => {
    const d = minstrel(), power = d.book?.power ?? [];
    if (power.some(s => !d.about?.[s])) ask('songs', r => { d.about = { ...d.about, ...songsAbout(r, power) }; supplies?.touch(); songbookView?.render(); });
    for (const s of power) if (!songNote(d, s) && !songForCombat(d, s)) ask(`songnotes ${s.toLowerCase()}`, r => { if (r.trim()) { (d.notes ??= {})[s] = r.trim(); supplies?.touch(); songbookView?.render(); } });
  };
  if (minstrel().book?.power.length) each(); else ask('read songbook', r => { songbookReply('read songbook', r); each(); });
}
window.setInterval(() => { if (Date.now() - steedLinkAt > 20_000) learnSongs(); }, 5_000);
/** Tuning takes a tuning fork ("help minstrels commands"). */
const cantTune = () => ((supplies?.data.carried ?? []).some(c => /\btuning fork\b/i.test(c.name)) ? null : 'Scar carries no tuning fork.');
/** His being a Minstrel shows in what he has: the songbook read, or carried. */
const isMinstrel = () => !!supplies?.data.minstrel?.book || (supplies?.data.carried ?? []).some(c => /minstrel's songbook/i.test(c.name));
function initSongbook() {
  const body = document.getElementById('songbook-body'), card = document.getElementById('songbook-card');
  if (!body || !card || songbookView) return;
  songbookView = new SongbookView(body, {
    data: minstrel, titles: () => character?.data.title, connected: () => connected,
    send: cmd => { sendCommand(cmd); },
    ask: (cmd, done) => quietly(cmd, r => { spellsFromReply(cmd, r); done(r); }),
    setWay: w => { minstrel().way = w; supplies?.touch(); },
    perform: doSong, power: powerNow,
    onBar: song => !!skillBar?.has(`song:${song}`),
    toBar: song => skillBar?.place(`song:${song}`),
    cantTune,
  });
  songbookView.render();
  // (opened: read again if it hasn't been in ten minutes, as the spellbook is)
  let was = card.classList.contains('open');
  const opened = () => { const at = supplies?.data.minstrel?.book?.at; if (connected && (!at || Date.now() - Date.parse(at) > 10 * 60_000)) songbookView?.refresh(); else songbookView?.render(); };
  new MutationObserver(() => { const now = card.classList.contains('open'); if (now && !was) opened(); was = now; }).observe(card, { attributes: true, attributeFilter: ['class'] });
}
/** A game line: his instrument, voice, reputation or music skills; or his joining, when the book is read for the first time. */
function minstrelSaid(raw: string) {
  if (!supplies) return;
  if (joinedMinstrels(raw)) { quietly('read songbook', r => songbookReply('read songbook', r)); return; }
  const copied = copiedSong(raw);
  if (copied) {
    const b = minstrel().book;
    if (b && !b.power.some(x => x.toLowerCase() === copied.toLowerCase())) b.power.push(copied.toLowerCase()); // (on the bar at once; the book has them in small letters)
    supplies.touch(); songbookView?.render(); skillBar?.render();
    window.setTimeout(() => learnSongs(true), 1500);
  }
  const d = supplies.data.minstrel ?? {};
  if (minstrelLine(raw, d)) { supplies.data.minstrel = d; supplies.touch(); songbookView?.render(); }
}
let voiceLookedAt = 0;
/** What the game said to a songbook command, typed or sent from the panel. */
function songbookReply(cmd: string, reply: string) {
  if (!supplies) return;
  const c = cmd.trim().toLowerCase(), first = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean);
  if (c === 'read songbook') { const b = parseSongbook(reply); if (b) minstrel().book = b; }
  else if (c === 'skills') { if (!isMinstrel() || !minstrelSkills(reply, minstrel())) return; }
  else {
    const s = songCommand(cmd, supplies.data.minstrel?.book);
    if (!s) return;
    const done = (minstrel().done ??= {});
    done[s.song] = { times: (done[s.song]?.times ?? 0) + 1, said: first.slice(0, 4).join('\n').slice(0, 400) };
    if (isPower(s.song)) {
      if (!encounter.active && wantsFoe(reply)) (minstrel().foeless ??= {})[s.song] = first.slice(0, 2).join(' ').slice(0, 200);
      songAnswered(s.song, reply);
      // ("songnotes" tells of a song in effect: asked again the first time it's done, out of a fight)
      if (done[s.song].times === 1 && !encounter.active) quietly(`songnotes ${s.song.toLowerCase()}`, x => { if (x.trim()) { (minstrel().notes ??= {})[s.song] = x.trim(); supplies?.touch(); songbookView?.render(); } }, false, gagFold(`Reading the notes of ${s.song}`));
      // (a Song of Power strains his voice and instrument: how they are now decides how the next is done. Looked at once a minute at most, a fight having one every few seconds)
      if (Date.now() - voiceLookedAt > 60_000) { voiceLookedAt = Date.now(); infoKnown.delete('exa me'); quietly('exa me', () => {}, false, gagFold('Checking his voice and instrument')); }
    }
  }
  supplies.touch(); songbookView?.render(); skillBar?.render();
}
/** What a toggle that goes by itself in a fight says of itself. */
const autoTip = (on: boolean) => `A toggle, ${on ? 'on: in a fight it goes as often as it can, taking turns with the others that are on' : 'off'}.`;
/** His songs and the guild's doings, for the bar. */
function songSkills(): Skill[] {
  if (!isMinstrel()) return [];
  const d = minstrel(), powers = new Set(d.book?.power ?? []), off = () => ({ blocked: !connected, why: connected ? undefined : 'Not connected.' });
  const out: Skill[] = [
    { id: 'minstrel:offer', name: 'Offer to perform', icon: '🎤', group: 'Songs', tip: () => 'Offers to perform for the patrons here, for coin and reputation (offer to perform). Taverns and inns take performers.', state: off, use: () => sendCommand('offer to perform') },
    { id: 'minstrel:tune', name: 'Tune instrument', icon: '🎻', group: 'Songs', tip: () => `Tunes or repairs his ${d.instrument?.name ?? 'instrument'} with a tuning fork.${d.instrument ? ` It's ${d.instrument.state}.` : ''}`,
      state: () => { const no = cantTune(); return no ? { disabled: true, why: no } : off(); }, use: () => sendCommand(`tune ${d.instrument?.name ?? 'instrument'}`) },
  ];
  // (his Songs of Power, and whatever other song he has put on the bar: the slot menu isn't filled with 92 ballads)
  for (const s of songsKnown()) {
    const power = powers.has(s);
    if (!power && !skillBar?.has(`song:${s}`)) continue;
    const said = () => { const x = d.done?.[s]; return x ? `Done ${x.times} time${x.times === 1 ? '' : 's'}. The game last said:\n${x.said}` : ''; };
    if (!power) { out.push({ id: `song:${s}`, name: s, icon: '🎵', group: 'Songs', kind: 'Song', tip: () => [`${songWay()} ${s}`, said()].filter(Boolean).join('\n'), state: off, use: () => doSong(s) }); continue; }
    const mark = (v: boolean) => { (d.forCombat ??= {})[s] = v; supplies?.touch(); songbookView?.render(); skillBar?.render(); };
    const id = `song:${s}`, combat = !!songForCombat(d, s)?.combat, on = combat && autoCast.on(id);
    out.push({ id, name: s[0].toUpperCase() + s.slice(1), icon: '🎶', group: 'Songs', kind: 'Song of Power', good: isHealing(d, s), combat: !combat ? undefined : /\b(?:harm|damag|blast|wound|hurt|attack)/i.test(d.about?.[s] ?? '') ? 'harm' : 'help', ...(isHealing(d, s) ? { icon: SOOTHE_ICON } : /^vibrato$/i.test(s) ? { icon: VIBRATO_ICON } : {}), foot: `Click to ${combat ? `turn it ${on ? 'off' : 'on'}` : 'do it'}; right-click for more; drag to move.`,
      tip: () => { const n = powerNow(s), c = songForCombat(d, s); return [`${n.way} ${s.toLowerCase()}: ${n.why}`, c ? (c.combat ? autoTip(on) : 'Any time.') : 'Whether it\'s for combat isn\'t known yet.', (d.about?.[s] ?? '').replace(/^\|\s*|\s*\|$/g, ''), songNote(d, s), said()].filter(Boolean).join('\n'); },
      state: () => {
        const cast = casting?.spell === s.toLowerCase() ? { start: casting.at, total: typicalMs(castTimes, s.toLowerCase(), 6000) } : undefined;
        // (for combat: a toggle, set whenever he likes; it goes only with a foe)
        if (combat) return { active: on, auto: on, casting: cast, queued: songOnce === s };
        const n = powerNow(s); return { disabled: !!n.cant, why: n.cant ?? undefined, casting: cast, queued: songOnce === s, ...(cast && !encounter.active ? { blocked: true, why: 'Under way.' } : {}) };
      },
      use: () => { if (combat) flipAuto(id); else doSong(s); },
      menu: () => [...(combat && !powerNow(s).cant ? [{ label: 'Once, now', run: () => doSong(s) }] : []), ...(combat || isHealing(d, s) ? [] : [{ label: 'For combat: only with a foe', run: () => mark(true) }]), ...(songForCombat(d, s)?.combat === false ? [] : [{ label: 'Any time', run: () => mark(false) }])] });
  }
  return out;
}
/**
 * What a spell of his book does, noted as it's cast out of a fight: the game's lines to him while it takes effect (a
 * blow in a fight is measured by the combat log). Another command ends it: what follows is that one's.
 */
let watching: { spell: string; until: number; first: boolean } | null = null;
function seenCommand(cmd: string) {
  const m = /^\s*cast\s+(\w+)/i.exec(cmd), name = m?.[1].toLowerCase(), b = supplies?.data.spellbook;
  watching = name && !encounter.active && b?.chapters.some(c => c.spells.some(s => s.name === name && s.memorised))
    ? { spell: name, until: Date.now() + ((scrollOf(name)?.castS ?? 4) + 4) * 1000, first: true } : null;
}
function seenLine(raw: string) {
  const w = watching, b = supplies?.data.spellbook;
  if (!w || !b) return;
  if (Date.now() > w.until || encounter.active) { watching = null; return; }
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  if (!l) return;
  const s = () => ((b.seen ??= {})[w.spell] ??= { casts: 0, lines: {} });
  // (its first line is the cast beginning, or a refusal: then nothing was cast)
  if (w.first) {
    w.first = false;
    if (/^(?:What|Cast what)\b|^You (?:are too busy|do(?:n't| not)|need|have to)\b|^In order to cast/i.test(l)) { watching = null; return; }
    s().casts++; supplies!.touch(); return;
  }
  const e = spellEffectOf(l);
  if (!e) return;
  const lines = s().lines;
  if (!(e in lines) && Object.keys(lines).length >= 8) return;
  lines[e] = (lines[e] ?? 0) + 1; supplies!.touch();
}
/** "You have learned the hydrokine spell. See <help academic hydrokine> …": the list again, and its scroll. */
function spellLine(raw: string) {
  castRefusalLine(raw);
  seenLine(raw);
  minstrelSaid(raw);
  // (the game's number challenge, "we don't want unattended bots to roam the lands", 2026-12-17: his to answer, never ScottMud's)
  if (looting && /\bunattended bots\b|\bNUMBER CHALLENGE\b/i.test(raw)) { stopLooting('the game asks for a number, to see that you\'re there: answer it yourself'); alarm(); }
  // (a spell copied into his book: what its runes said of it, and the book read again so it's there)
  const cp = copiedLine(raw);
  if (cp && supplies?.data.spellbook) {
    if (cp.what) (supplies.data.spellbook.about ??= {})[cp.name] = cp.what;
    supplies.touch();
    quietly('read spellbook', r => { spellbookReply('read spellbook', r); spellHelpSoon(); });
  }
  const l = learnedLine(raw);
  if (!l || !supplies) return;
  const sp = (supplies.data.spells ??= {});
  if (l.help && sp[l.name]) sp[l.name].help = l.help;
  spellsAsked = false; spellsCheckSoon(l.help ? { [l.name]: l.help } : undefined);
}
// ---- special spells: an at-will spell aimed at an enemy (cheiropoto: "Recasting the spell does, however, take longer
// than other spells") is a special attack. Cast as a fight starts and again whenever the game says it's ready
// (spells.ts specialLine has each guild's words for it). Guild code, not mudlib: as Scar's logs have them.
const isSpecialSpell = (s: Spell) => isCombatSpell(s) && /\bat will\b/i.test(s.type ?? '');
const specialReady = new Map<string, boolean>(); // (not known: taken as ready)
// (each special and combat song is a toggle of its own, as he left it. One he hasn't touched: a special goes by itself, as
// all did under the one switch there was before; a song doesn't)
const autoCast = new Toggles(localStorage, 'autoCast', id => id.startsWith('heal:') || id.startsWith('spell:') && localStorage.getItem('specialsAuto') !== 'off');
function flipAuto(id: string) { if (autoCast.flip(id)) autoSpecials(); renderSpellBar(); skillBar?.render(); }
let castWatch: { spell: Spell; at: number; retried: boolean } | null = null;
/**
 * One cast at a time: from "cast X" until its blow lands, any other is "You are too busy casting a spell to
 * hydrokine." (Scar's log, 2026-12-20). So casting is queued, one deep, as LOTRO's skills were: a click while one is
 * being cast queues that spell (another click replaces it; a click on the queued one takes it off), and it goes the
 * moment the cast lands. The special is queued by itself whenever nothing else is: it fires each time it's ready and
 * nothing is being cast.
 */
let casting: { spell: string; at: number } | null = null;
let queued: Spell | null = null;
const CAST_MAX_MS = 15_000; // (a cast whose landing wasn't seen: over by then)
function castingNow(): boolean { if (casting && Date.now() - casting.at > CAST_MAX_MS) casting = null; return !!casting; }
/** A spell's button pressed: cast now, or queued behind the cast going on. */
function requestCast(s: Spell) {
  // (a special still recovering is queued too: it goes the moment it's ready)
  if (castingNow() || castBusy || specialCooling(s)) {
    queued = queued?.name === s.name ? null : s;
    renderSpellBar();
    return;
  }
  queued = null;
  void castSpell(s);
}
/** The cast is over (its blow landed, or it was refused): the queued one goes, else the special if it's ready. */
function castDone() {
  casting = null; healFrom = null;
  const q = queued;
  if (q && connected && !specialCooling(q)) { queued = null; window.setTimeout(() => { if (!castingNow()) void castSpell(q); else queued = q; renderSpellBar(); }, 300); }
  else window.setTimeout(autoSpecials, 300);
  renderSpellBar();
}
window.setInterval(() => { if (casting && Date.now() - casting.at > CAST_MAX_MS) castDone(); }, 2000);
/**
 * How long each special takes to be ready again: from the cast to "…feel ready again to invoke the powers of X.",
 * learnt from play (the last twelve, their middle). The guild's code isn't in the mudlib.
 */
const specialCastAt = new Map<string, number>();
/** When each was marked as recovering. */
const specialSince = new Map<string, number>();
/** When a special's cast was over, by when it began: its cooldown is counted from the cast, but its tile's sweep starts here. */
const specialFired = new Map<string, { at: number; fired: number }>();
function firedAt(name: string, at: number): number {
  const f = specialFired.get(name);
  if (f?.at === at) return f.fired;
  const fired = Date.now(); specialFired.set(name, { at, fired });
  return fired;
}
const specialCooling = (s: Spell) => isSpecialSpell(s) && specialReady.get(s.name) === false;
/** A special cast (or found not ready): recovering until the game says otherwise. */
function specialRecovers(name: string, castAt?: number) {
  specialReady.set(name, false); specialSince.set(name, castAt ?? Date.now());
  if (castAt) specialCastAt.set(name, castAt); else specialCastAt.delete(name);
}
/** A special ready again: what he queued goes, else it's cast by itself. */
function specialIsReady(name: string) {
  specialReady.set(name, true); specialSince.delete(name);
  if (casting?.spell === name) casting = null; // (its landing wasn't seen: it's over all the same)
  renderSpellBar();
  window.setTimeout(() => { if (queued && !castingNow() && !castBusy) castDone(); else autoSpecials(); }, 300);
}
/**
 * One whose "ready again" never came (a cast that led nowhere, words not known): taken as ready once it's well past the
 * time it takes, by what it has taken before or its scroll, or a minute and a half where neither is known.
 */
function specialsOverdue() {
  for (const [name, at] of specialSince) {
    if (specialReady.get(name) !== false) { specialSince.delete(name); continue; }
    const cd = specialCooldown(name) ?? (scrollOf(name)?.coolS ?? 0) * 1000;
    if (Date.now() - at > (cd ? cd * 1.5 + 5000 : 90_000)) specialIsReady(name);
  }
}
const specialCooldowns: Record<string, number[]> = (() => { try { return JSON.parse(localStorage.getItem('specialCooldowns') ?? '{}'); } catch { return {}; } })();
function specialCooldown(name: string): number | null {
  const v = [...(specialCooldowns[name] ?? [])].sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length / 2)] : null;
}
/** Seconds until a cooling special is ready, by what it has taken before; null when not known. */
function specialLeft(name: string): number | null {
  const at = specialCastAt.get(name), cd = specialCooldown(name);
  if (specialReady.get(name) !== false || !at || cd === null) return null;
  return Math.max(0, Math.ceil((at + cd - Date.now()) / 1000));
}
// (the badge counts down: redrawn each second while one is cooling)
window.setInterval(() => { if ([...specialReady.values()].includes(false)) { specialsOverdue(); renderSpellBar(); } }, 1000);
/** When each skill that goes by itself last went, a song asked for once by hand, and the songs the game refused in this fight. */
const autoLast = new Map<string, number>();
let songOnce: string | null = null;
const songRefused = new Map<string, { n: number; until: number }>();
/** His Songs of Power that are for combat: toggles. */
const combatSongs = () => (supplies?.data.minstrel?.book?.power ?? []).filter(s => songForCombat(minstrel(), s)?.combat);
/** A Song of Power begun: it holds up any cast until its blow lands, as a spell does. */
function performSong(song: string) {
  autoLast.set(`song:${song}`, Date.now());
  casting = { spell: song.toLowerCase(), at: Date.now() };
  // (a healing song lands on him: no blow is awaited)
  if (isHealing(minstrel(), song)) { healFrom = { at: Date.now(), word: scarHealth.wordIndex }; combatLog?.specialCast(null); }
  else if (encounter.active) combatLog?.specialCast(song, Date.now(), SONG_LANDS);
  renderSpellBar();
  sendCommand(`${powerNow(song).way} ${song.toLowerCase()}`);
}
// ---- healing in a fight: a turn for Soothe, or for the attack (healing.ts), by what the fight has shown so far
const healRates = new HealRates((() => { try { return JSON.parse(localStorage.getItem('healLearnt') ?? '{}'); } catch { return {}; } })(), () => localStorage.setItem('healLearnt', JSON.stringify(healRates.data)));
/** The heal under way: when it began and his health word then. */
let healFrom: { at: number; word: number } | null = null;
let losingSaid = false;
interface FightTally { secs: number; attackS: number; took: number; lost: number }
let tally = { at: 0, health: -1, mana: -1, manaLost: 0, heals: 0, secs: 0, kinds: new Map<string, FightTally>(), foes: new Map<object, { kind: string; desc: string; left: number }>() };
/** The healing song a fight may use, when its toggle is on and the game hasn't just refused it. */
function healSong(): string | null {
  const s = (supplies?.data.minstrel?.book?.power ?? []).find(x => isHealing(minstrel(), x));
  return s && autoCast.on(`heal:${s}`) && Date.now() >= (songRefused.get(s)?.until ?? 0) ? s : null;
}
/** His mana, 0 to 1: the middle of its word. */
function manaFill(): number { const f = vitalFill('mana', vitalWord('mana') ?? ''); return f === null || f >= 1 ? 1 : (f * 10 + 0.5) / 11; }
/** A foe's kind, for what's learnt of it: by its words, not its Codex id (a rebuild gives those out afresh). */
function healKind(desc: string): string {
  const n = npcs ? npcHere(desc, mapper.current?.id) : undefined;
  if (!n) return lastWord(desc);
  const key = callsItself(n.looks.at(-1)?.text ?? '')?.title ?? n.descs[0] ?? lastWord(desc);
  // (never met since this was learnt: how long the Codex's fights with it took)
  const won = n.fights.filter(f => f.outcome === 'won' && (f.ms ?? 0) > 5000).slice(-6);
  if (won.length && !healRates.data.kinds?.[key]) { const s = won.reduce((t, f) => t + f.ms!, 0) / 1000; (healRates.data.kinds ??= {})[key] = { s, took: won.length, hs: 0, lost: 0 }; }
  return key;
}
const foeLeft = (f: { gauge?: { est: number }; health?: number }) => Math.max(0.03, f.gauge?.est ?? f.health ?? 1);
/** Each second of a fight: who took what. */
function healTick() {
  if (REPLAY) return;
  const now = Date.now(), dt = Math.min(3, (now - tally.at) / 1000), first = !tally.secs && !tally.foes.size;
  tally.at = now;
  if (!encounter.active) {
    if (tally.secs) for (const [kind, t] of tally.kinds) { countDead(); healRates.add(kind, t); }
    if (tally.secs || tally.foes.size) tally = { at: now, health: -1, mana: -1, manaLost: 0, heals: 0, secs: 0, kinds: new Map(), foes: new Map() };
    losingSaid = false;
    return;
  }
  const hp = scarHealth.wordIndex, mp = Math.round((vitalFill('mana', vitalWord('mana') ?? '') ?? 1) * 10);
  for (const f of encounter.list) if (!tally.foes.has(f)) tally.foes.set(f, { kind: healKind(f.desc), desc: f.desc, left: foeLeft(f) });
  countDead();
  const healing = !!casting && isHealing(minstrel(), casting.spell), lost = tally.health >= 0 ? Math.max(0, tally.health - hp) / 15 : 0;
  if (!first) {
    tally.secs += dt;
    if (tally.mana >= 0) tally.manaLost += Math.max(0, tally.mana - mp) / 11;
    encounter.list.forEach((f, i) => {
      const k = tally.foes.get(f)!, t = tallyOf(k.kind), left = foeLeft(f);
      t.secs += dt; t.lost += lost / encounter.list.length;
      if (!i && !healing) t.attackS += dt;
      t.took += Math.max(0, k.left - left); k.left = left;
    });
  }
  tally.health = hp; tally.mana = mp;
}
const tallyOf = (kind: string) => { let t = tally.kinds.get(kind); if (!t) tally.kinds.set(kind, t = { secs: 0, attackS: 0, took: 0, lost: 0 }); return t; };
/** Foes gone from the fight: one that died lost what health it had left. */
function countDead() {
  for (const [f, k] of tally.foes) if (!encounter.list.includes(f as never)) {
    if (fallen.some(x => x.desc === k.desc && Date.now() - x.at < 5000)) tallyOf(k.kind).took += k.left;
    tally.foes.delete(f);
  }
}
window.setInterval(healTick, 1000);
/** Heal now, or attack. */
function healNow(): HealChoice {
  const foes = encounter.list.map(f => { const kind = tally.foes.get(f)?.kind ?? healKind(f.desc); return { left: foeLeft(f), ...healRates.of(kind, tally.kinds.get(kind)) }; });
  const heal = healRates.heal, drained = Math.max(0, tally.manaLost - tally.heals * heal.mana);
  const spray = Object.values(supplies?.data.spells ?? {}).find(x => isSpecialSpell(x) && autoCast.on(`spell:${x.name}`) && specialReady.get(x.name) !== false);
  const song = combatSongs().find(x => autoCast.on(`song:${x}`)), id = spray?.name ?? song?.toLowerCase();
  return chooseHeal({ health: scarHealth.bar.est, mana: manaFill(), foes, heal, attackS: id ? typicalMs(castTimes, id, 5500) / 1000 : 2, drain: tally.secs > 20 ? drained / tally.secs : 0 });
}
/** The song's healing done: what it gave (his health word a second later, against the one it began on) and how long it took. */
function healLanded() {
  const from = healFrom, name = casting?.spell; healFrom = null;
  if (from) {
    const secs = (Date.now() - from.at) / 1000, before = encounter.active ? Math.min(from.word, tally.health < 0 ? 99 : tally.health) : from.word, fight = encounter.active;
    if (fight) tally.heals++;
    if (name) learnTime(castTimes, name, Date.now() - from.at, 'castTimes');
    // (one that filled him up may have had more to give: not counted)
    window.setTimeout(() => { const after = scarHealth.wordIndex; if (after < 14) healRates.healed(Math.max(0, after - before) / 15, secs); }, 1200);
  }
  castDone();
}
/** The healing song's button in the combat panel: whether the fight may use it. (Its own tile on the bar plays it at once.) */
function healSkills(): Skill[] {
  if (!isMinstrel()) return [];
  return (minstrel().book?.power ?? []).filter(s => isHealing(minstrel(), s)).map((s): Skill => {
    const id = `heal:${s}`, on = autoCast.on(id), name = s[0].toUpperCase() + s.slice(1);
    return { id, name, icon: SOOTHE_ICON, group: 'Songs', kind: 'Healing song', combat: 'help', good: true, panelOnly: true, foot: `Click to turn it ${on ? 'off' : 'on'}; right-click to play it once.`,
      tip: () => `A toggle, ${on ? 'on: played when a turn is better spent healing than attacking.' : 'off.'}${on && encounter.active ? `\n${healNow().why}` : ''}`,
      state: () => ({ active: on, auto: on, casting: casting?.spell === s.toLowerCase() ? { start: casting.at, total: typicalMs(castTimes, s.toLowerCase(), 7000) } : undefined, queued: songOnce === s }),
      use: () => flipAuto(id), menu: () => [{ label: 'Once, now', run: () => doSong(s) }] };
  });
}
/** Vibrato: an eighth note, and over it the wavy line that marks a wide vibrato. */
const VIBRATO_ICON = '<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" style="display:block"><rect width="36" height="36" rx="3" fill="#2a1a33"/><g transform="translate(18 18) scale(0.58) translate(-18 -18.500)"><path d="M6 8.500q2-6 4 0t4 0t4 0t4 0t4 0t4 0" fill="none" stroke="#ffcf5e" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><ellipse cx="15" cy="29" rx="4.600" ry="3.400" transform="rotate(-20 15 29)" fill="#fff3d6"/><path d="M19 28.200V16.500" stroke="#fff3d6" stroke-width="1.800" stroke-linecap="round"/><path d="M18.200 16c.8 4.500 7.300 5 5.600 11.500-.2-4-2.800-5.300-5.600-6z" fill="#fff3d6"/></g></svg>';
const SOOTHE_ICON = '<svg viewBox="0 0 36 36" width="100%" height="100%" aria-hidden="true" style="display:block"><rect width="36" height="36" rx="3" fill="#10262b"/><path d="M18 30C8 23 5 18 5 13.500 5 9.500 8 7 11.500 7c2.700 0 5 1.400 6.500 4 1.500-2.600 3.800-4 6.500-4C28 7 31 9.500 31 13.500 31 18 28 23 18 30z" fill="#4fb3a0" stroke="#bff0e2" stroke-width="1"/><path d="M15.500 22.500v-9l8-2v8.500" fill="none" stroke="#0c2320" stroke-width="1.800" stroke-linejoin="round"/><ellipse cx="13.700" cy="22.500" rx="2.300" ry="1.800" fill="#0c2320"/><ellipse cx="21.700" cy="20" rx="2.300" ry="1.800" fill="#0c2320"/></svg>';
/** In a fight, with nothing being cast: what he asked for by hand, else the next of the toggles that are on (autocast.ts). */
function autoSpecials() {
  if (REPLAY || !supplies || !connected || !encounter.active || castBusy) return;
  // (one at a time: not while a cast or a song is going on, and what's queued by hand goes first)
  if (castingNow()) return;
  if (queued && !specialCooling(queued)) { castDone(); return; }
  if (songOnce) { const s = songOnce; songOnce = null; performSong(s); return; }
  // (healing or the attack: healing.ts)
  const heal = healSong(), choice = heal ? healNow() : null;
  // (said once, when healing can't turn it: too much harm, or no mana left; and not on a fight's first blows)
  if (heal && choice?.losing && !choice.heal && tally.secs > 15 && !losingSaid) { losingSaid = true; tell(`Scar may not win this fight. ${choice.why}`); }
  if (heal && choice?.heal) { performSong(heal); return; }
  const book = new Map(barSpells().map(b => [b.sp.name, b.memorised]));
  const specials = Object.values(supplies.data.spells ?? {}).filter(x => isSpecialSpell(x) && autoCast.on(`spell:${x.name}`));
  const next = nextAuto([
    ...specials.map((x): AutoSkill => ({ id: x.name, kind: 'spell', last: autoLast.get(`spell:${x.name}`) ?? 0,
      ready: specialReady.get(x.name) !== false && !(x.prep === 'afocus' && focus === 'off') && book.get(x.name) !== false && spellCasts(x) > 0 })),
    ...combatSongs().filter(x => autoCast.on(`song:${x}`)).map((x): AutoSkill => ({ id: x, kind: 'song', last: autoLast.get(`song:${x}`) ?? 0, ready: Date.now() >= (songRefused.get(x)?.until ?? 0) })),
  ]);
  if (!next) return;
  if (next.kind === 'song') { performSong(next.id); return; }
  const s = specials.find(x => x.name === next.id)!;
  autoLast.set(`spell:${s.name}`, Date.now());
  specialRecovers(s.name); // (until the game says it's ready again)
  renderSpellBar();
  void castSpell(s);
}
// (a song that was refused, or a turn missed: looked at again)
window.setInterval(autoSpecials, 2000);
/** What the game answered to a Song of Power: begun, held up by a cast, or refused; a refused one is left a while. */
function songAnswered(song: string, reply: string) {
  if (reply.split('\n').some(l => songBegun(l) === song.toLowerCase())) { songRefused.delete(song); return; }
  if (!reply.trim() || /\btoo busy casting\b/i.test(reply)) return;
  const n = (songRefused.get(song)?.n ?? 0) + 1;
  songRefused.set(song, { n, until: Date.now() + songRestMs(n) });
  if (casting?.spell === song.toLowerCase()) { combatLog?.specialCast(null); castDone(); }
}
function castRefusalLine(raw: string) {
  const t = raw.replace(/^(?:>\s*)+/, '').trim();
  shatterGemLine(t);
  // (another cast still going: this one waits in the queue, unless he's queued something else since)
  const busy = /^You are too busy casting a spell to (\w+)/i.exec(t);
  if (busy) {
    const sp = supplies?.data.spells?.[busy[1].toLowerCase()];
    // (the one going on is an earlier one; the blow awaited is no longer the refused one's, but one that's known to be under way keeps its own)
    if (casting?.spell === busy[1].toLowerCase()) { casting = { spell: '?', at: castWatch?.at ?? Date.now() }; combatLog?.specialCast(null); }
    else casting ??= { spell: '?', at: Date.now() };
    if (sp && isSpecialSpell(sp)) { specialReady.set(sp.name, true); specialCastAt.delete(sp.name); }
    else if (sp && !queued) queued = sp;
    renderSpellBar();
    return;
  }
  // (a song begun, whoever sent it)
  const sung = songBegun(t);
  if (sung) { casting = { spell: sung, at: Date.now() }; if (isHealing(minstrel(), sung)) healFrom ??= { at: Date.now(), word: scarHealth.wordIndex }; else if (encounter.active) combatLog?.specialCast(sung, Date.now(), SONG_LANDS); renderSpellBar(); return; }
  if (songHealed(t)) { healLanded(); return; }
  // (a song that failed; a cast or a song he walked, or ran, out of)
  if (songFailed(t) || /^You have lost concentration while moving!$/.test(t)) { combatLog?.specialCast(null); castDone(); return; }
  // (refused outright: no cast is going on)
  if (/^In order to cast \w+, you have to be|^You need both\b.*\bto utilize the power of/i.test(t) && casting) casting = null;
  const about = specialLine(t, Object.values(supplies?.data.spells ?? {})), of = about && supplies?.data.spells?.[about.name];
  if (about && of && about.is === 'begun') {
    // (a cast under way, whoever sent it: typed by him, it wasn't known of, so neither was its recovering)
    if (casting?.spell !== of.name && encounter.active && isCombatSpell(of)) combatLog?.specialCast(of.name); // (typed: its blow awaited too, so the next goes when it lands)
    casting = { spell: of.name, at: Date.now() };
    if (isSpecialSpell(of)) specialRecovers(of.name, Date.now());
    renderSpellBar(); return;
  }
  if (about?.is === 'ready') {
    const name = about.name, at = specialCastAt.get(name);
    if (at) { const dt = Date.now() - at; if (dt > 3000 && dt < 180_000) { (specialCooldowns[name] ??= []).push(dt); if (specialCooldowns[name].length > 12) specialCooldowns[name].shift(); localStorage.setItem('specialCooldowns', JSON.stringify(specialCooldowns)); } specialCastAt.delete(name); }
    specialIsReady(name); return;
  }
  if (about?.is === 'notyet') {
    if (casting?.spell === about.name) casting = null; // (refused: no cast is going on)
    specialRecovers(about.name); combatLog?.specialCast(null); renderSpellBar(); return;
  }
  focusLine(t);
}
// ---- elemental focus (cheiropoto needs it: "In order to cast cheiropoto, you have to be elementally focused.").
// afocus: "…prepare to focus yourself elementally." … "You find yourself fully elementally focused." It wears off
// ("You can sense yourself losing your elemental focus." then "…your elemental focus dissipates.") and can't be
// renewed in a fight ("You are in the middle of combat! It would be unwise to try to focus while in combat."). So
// it's renewed between fights: when it fades, and when a fight ends without it. Guild code: Scar's log of 2026-12-20.
type FocusState = 'on' | 'fading' | 'off' | 'unknown';
let focus = 'unknown' as FocusState;
// (kept over a reload, ⌘R while he stays connected: the game says nothing of it again until it fades. Not past a
// new login, nor once it has been longer than his focus has ever lasted)
{ try {
  const st = JSON.parse(localStorage.getItem('focusState') ?? 'null') as { f: FocusState; at: number; onAt: number } | null;
  const lasted = (() => { try { return JSON.parse(localStorage.getItem('focusLasted') ?? '[]') as number[]; } catch { return []; } })();
  const most = (lasted.length ? Math.max(...lasted) : 3600) * 1000 * 1.2;
  if (st && (st.f === 'on' || st.f === 'fading' || st.f === 'off') && Date.now() - (st.f === 'off' ? st.at : st.onAt || st.at) < (st.f === 'off' ? 3600_000 : most)) focus = st.f;
} catch { /* */ } }
// (his primary element: "You choose to focus your studies upon the element of Water." Water as Scar chose it on
// 2026-12-20, before ScottMud read the line)
const primaryElement = () => (localStorage.getItem('primaryElement') ?? 'water') as 'water' | 'fire' | 'earth' | 'air';
// (focus is an effect too, effects.ts: its icon under his bars, fights recording it; one already on when it became one, taken as on)
if ((focus === 'on' || focus === 'fading') && !effects.on.has('afocus')) effects.assume('afocus');
let focusing = 0, focusOnAt = (() => { try { return (JSON.parse(localStorage.getItem('focusState') ?? 'null') as { onAt?: number } | null)?.onAt ?? 0; } catch { return 0; } })();
const focusLasted: number[] = (() => { try { return JSON.parse(localStorage.getItem('focusLasted') ?? '[]') as number[]; } catch { return []; } })();
/** Whether any spell he knows needs focus (learnt from a refusal, or read from its scroll). */
const needsFocus = () => Object.values(supplies?.data.spells ?? {}).some(x => x.prep === 'afocus');
function focusLine(t: string) {
  const need = /^In order to cast (\w+), you have to be elementally focused/i.exec(t);
  if (need) {
    const sp = supplies?.data.spells?.[need[1].toLowerCase()];
    if (sp && sp.prep !== 'afocus' && supplies) { sp.prep = 'afocus'; supplies.touch(); }
    if (sp) specialReady.set(sp.name, true);
    combatLog?.specialCast(null);
    setFocus('off');
    return;
  }
  const el = /focus your studies upon the element of (\w+)|your primary element is (?:the element of )?(\w+)/i.exec(t);
  if (el) { localStorage.setItem('primaryElement', (el[1] ?? el[2]).toLowerCase()); renderSpellBar(); return; }
  if (/You calm yourself and prepare to focus yourself elementally/i.test(t)) { focusPrepAt = Date.now(); return; }
  if (/You find yourself fully elementally focused/i.test(t)) { if (focusPrepAt) learnTime(castTimes, 'afocus', Date.now() - focusPrepAt, 'castTimes'); focusPrepAt = 0; focusing = 0; focusOnAt = Date.now(); setFocus('on'); if (grind.active) window.setTimeout(attackNext, 1500); return; }
  if (/You can sense yourself losing your elemental focus/i.test(t)) { setFocus('fading'); window.setTimeout(refocus, 500); return; }
  if (/your elemental focus dissipates/i.test(t)) {
    if (focusOnAt) { focusLasted.push(Math.round((Date.now() - focusOnAt) / 1000)); if (focusLasted.length > 20) focusLasted.shift(); localStorage.setItem('focusLasted', JSON.stringify(focusLasted)); focusOnAt = 0; }
    setFocus('off'); window.setTimeout(refocus, 500); return;
  }
  if (/It would be unwise to try to focus while in combat/i.test(t)) { focusing = 0; focusPrepAt = 0; return; }
  // (afocus while focused: whatever the game says to it, "already … focused", he is)
  if (/\balready\b[^.]*\bfocused\b/i.test(t)) { focusing = 0; setFocus('on'); return; }
}
function setFocus(f: typeof focus) { localStorage.setItem('focusState', JSON.stringify({ f, at: Date.now(), onAt: f === 'off' || f === 'unknown' ? 0 : focusOnAt })); if (focus === f) return; focus = f; renderSpellBar(); }
/** Out of a fight, focus not on: afocus (once at a time; given 30 s to take). */
function refocus(manual = false) {
  if (!manual && !grind.active) return; // (kept up by itself only in grind mode)
  if (!connected || !needsFocus() || focus === 'on' || encounter.active || Date.now() - focusing < 30_000) return;
  focusing = Date.now();
  if (!manual) tell(focus === 'fading' ? 'Elemental focus fading: renewing it (afocus).' : 'Not elementally focused: focusing (afocus) before the next fight.');
  sendCommand('afocus');
}
let spellsAsked = false, spellsT = 0;
const spellHelpTopic = new Map<string, string>();
/** Once a session (and whenever he learns one): "spells", then the help scroll of each spell not read yet. Quiet. */
function spellsCheckSoon(topics?: Record<string, string>) {
  for (const [k, v] of Object.entries(topics ?? {})) spellHelpTopic.set(k, v);
  if (spellsAsked || REPLAY) return;
  window.clearTimeout(spellsT);
  spellsT = window.setTimeout(() => {
    if (!supplies || !connected) return;
    if (encounter.active || walk.active || herbBusy || claudePanel?.running) { spellsCheckSoon(); return; }
    spellsAsked = true;
    quietly('spells', r => spellsFromReply('spells', r));
  }, 4000);
}
function spellHelpSoon() {
  const sp = supplies?.data.spells ?? {};
  // (the guild's help topic, as one spell's "See <help academic hydrokine>" gave it: the same for its others)
  const prefix = [...Object.values(sp).map(s => s.help), ...spellHelpTopic.values()].find(Boolean)?.split(/\s+/).slice(0, -1).join(' ');
  // (his book's not memorised, whose scroll was never read: once each, for what the bar says of them)
  const book = supplies?.data.spellbook, unread = (book?.chapters.flatMap(c => c.spells) ?? []).filter(b => !sp[b.name] && !book?.help?.[b.name]).map(b => ({ name: b.name, desc: b.desc, components: [], help: `sohm ${b.name}` } as Spell));
  for (const s of [...Object.values(sp), ...unread]) {
    if (s.target) continue;
    const topic = spellHelpTopic.get(s.name) ?? s.help ?? (prefix ? `${prefix} ${s.name}` : s.name);
    // (a topic the guild has no scroll on, "help academic strength" for the egg's strength spell: never asked again,
    // where it was asked at every login)
    const none = new Set<string>(JSON.parse(localStorage.getItem('spellHelpNone') ?? '[]'));
    if (none.has(topic) || /^(?:\w+ )?strength$/i.test(topic)) continue;
    quietly(`help ${topic}`, r => {
      if (/can't seem to find any scrolls|no help (?:available|on)|^\s*(?:>\s*)*No help\b/im.test(r)) { none.add(topic); localStorage.setItem('spellHelpNone', JSON.stringify([...none])); }
      spellsFromReply(`help ${topic}`, r);
    });
  }
}
/**
 * Components he carries loose (a herb, or another thing a spell takes) go into the qarraba, which holds body parts as
 * well as herbs, as soon as he's free: open it, put each in, close it. One that won't go in isn't tried again this session.
 */
let componentStashT = 0;
const componentStashTried = new Set<string>();
/** Spell components he carries loose (not tried yet this session). */
function looseComponents() {
  return (supplies?.data.carried ?? []).filter(c => !/^(?:worn|wielded)$/i.test(c.category) && !HERB_BOX.test(c.name) && !isShard(c.name) && !componentStashTried.has(c.name) && isSpellComponent(c.name)
    && (!!supplies?.herbBoxHoldsParts() || /^herbs?$/i.test(c.category))); // (the herb jar: herbs only, never a tooth)
}
function stashComponentsSoon() {
  window.clearTimeout(componentStashT);
  componentStashT = window.setTimeout(async () => {
    if (!supplies || !connected || REPLAY || !supplies.herbBox() || inHerbShop()) return;
    const loose = looseComponents();
    if (!loose.length) return;
    if (supplies.looseHerbs().length) return; // (herbs to put away too: stashHerbs takes both in one opening)
    if (herbBusy || castBusy || castingNow() || sellingNow || encounter.active || walk.active || sizingUp || claudePanel?.running || Date.now() < searchingUntil) { stashComponentsSoon(); return; }
    herbBusy = true;
    const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
    try {
      await step(`open ${hbw()}`);
      if (supplies.herbBoxKind() === 'jar') { for (const c of loose) componentStashTried.add(c.name); await step(`put herbs in ${hbw()}`); }
      else for (const c of loose) {
        componentStashTried.add(c.name);
        const r = await itemCmdAll(step, w => `put ${w} in ${hbw()}`, oneOfItem(c.name), c.count);
        if (!/^\s*(?:>\s*)*You put\b/im.test(r)) tell(`Couldn't put the ${oneOfItem(c.name)} in the ${hbw()}: ${r.split('\n')[0].replace(/^(?:>\s*)+/, '') || 'no reply'}`);
      }
      await step(`close ${hbw()}`);
    } finally {
      herbBusy = false;
      await relist(step);
      recountSoon();
      renderSpells();
      for (const c of loose) flashHerb(c.name);
    }
  }, 3000);
}
// ---- gem shards (spells.ts): kept in his purse, and made by shattering whole gems with petifrago.
const capSpell = (x: string) => x[0].toUpperCase() + x.slice(1);
/** "seven black onyx shards": how many (supplies.ts oneOf). */
const oneOfShards = (t: string) => oneOfSupply(t);
/** His purse (the container that holds shards), when he carries one. */
function shardBox(): string | undefined { return (supplies?.data.carried ?? []).find(c => SHARD_BOX.test(c.name))?.name; }
/** Shards he carries loose: the inventory's Value line lists them with the gems; just picked up, among his things. */
function looseShards(): { name: string; count: number }[] {
  const out = new Map<string, number>();
  for (const [g, k] of Object.entries(finances?.data.gems ?? {})) if (isShard(g)) out.set(g, k);
  for (const c of supplies?.data.carried ?? []) if (isShard(c.name) && !out.has(c.name)) out.set(c.name, c.count);
  return [...out].map(([name, count]) => ({ name, count }));
}
/**
 * Loose shards go into the purse as soon as he's free ("open purse", "put shards in purse", "close purse": as the
 * player did on 2026-12-22, the purse closed, "attach purse to belt"). Not while a cast holds one it took out. One
 * refusal and it isn't tried again this session.
 */
let shardStashT = 0, shardStashOff = false;
function stashShardsSoon(delay = 2500) {
  window.clearTimeout(shardStashT);
  shardStashT = window.setTimeout(async () => {
    const box = shardBox();
    if (!supplies || !connected || REPLAY || !box || shardStashOff || !looseShards().length) return;
    if (herbBusy || castBusy || castingNow() || shatterRun || sellingNow || encounter.active || walk.active || sizingUp || claudePanel?.running || Date.now() < searchingUntil) { stashShardsSoon(4000); return; }
    herbBusy = true;
    const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
    const word = box.split(/\s+/).pop()!;
    try {
      await step(`open ${word}`);
      const r = await step(`put shards in ${word}`);
      await step(`close ${word}`);
      if (!/^\s*(?:>\s*)*You put\b/im.test(r)) { shardStashOff = true; tell(`Shards: couldn't put them in the ${box}: ${r.split('\n')[0].replace(/^(?:>\s*)+/, '') || 'no reply'}`); }
    } finally {
      herbBusy = false;
      recountSoon();
      renderSpells();
    }
  }, delay);
}
/** Whole gems he carries that shatter into a shard one of his spells takes. */
function shatterable(): { name: string; count: number; comp: string }[] {
  const comps = Object.values(supplies?.data.spells ?? {}).flatMap(s => s.components.filter(isShard));
  return Object.entries(finances?.data.gems ?? {}).flatMap(([g, k]) => { const c = comps.find(c2 => gemMakes(g, c2)); return c && k > 0 ? [{ name: g, count: k, comp: c }] : []; });
}
/**
 * Petifrago, one gem a cast (one onyx made seven shards, five at once ten in all: Scar's log of 2026-12-20): loose
 * shards into the purse first (else "drop onyx" can drop a shard: it did), the gem dropped, the spell cast; its shards
 * picked up and put away. Nothing shattered, or no word in time: the gem is picked up again.
 */
let shatterRun: { gem: string; word: string; spell: string; at: number; timer: number } | null = null;
async function shatterGem(s: Spell) {
  if (castBusy || shatterRun || !connected || !supplies) return;
  const g = shatterable().sort((a, b) => b.count - a.count)[0];
  if (!g) { tell(`${capSpell(s.name)}: no whole gem to shatter (${[...new Set(Object.values(supplies.data.spells ?? {}).flatMap(x => x.components.filter(isShard)))].join(', ') || 'no spell takes shards'}).`); return; }
  castBusy = true; renderSpellBar();
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  try {
    if (looseShards().length) {
      const box = shardBox();
      if (!box) { tell(`${capSpell(s.name)}: he has loose shards and no purse to put them in; dropping a gem could drop a shard instead. Not shattering.`); return; }
      const w = box.split(/\s+/).pop()!;
      await step(`open ${w}`); await step(`put shards in ${w}`); await step(`close ${w}`);
    }
    const one = oneOfItem(g.name);
    let word = '';
    const r = await itemCmd(step, w => { word = w; return `drop ${w}`; }, one);
    const dropped = /^\s*(?:>\s*)*You drop (?:an?|one) (.+?)\.\s*$/im.exec(r)?.[1];
    if (!dropped) { tell(`${capSpell(s.name)}: couldn't drop the ${one}: ${r.split('\n')[0].replace(/^(?:>\s*)+/, '') || 'no reply'}`); return; }
    if (isShard(dropped)) { await step(`get ${word}`); tell(`${capSpell(s.name)}: "drop ${word}" dropped a shard, not the gem: picked up again, not shattering.`); return; }
    const timer = window.setTimeout(() => { if (shatterRun) { const w2 = shatterRun.word; shatterRun = null; quietly(`get ${w2}`, () => { recountSoon(); renderSpells(); }); } }, 30_000);
    shatterRun = { gem: one, word, spell: s.name, at: Date.now(), timer };
    castWatch = { spell: s, at: Date.now(), retried: false };
    casting = { spell: s.name, at: Date.now() };
    sendCommand(`cast ${s.name}`);
  } finally {
    castBusy = false;
    renderSpells();
  }
}
/** Petifrago's outcome: the shards picked up and put away (and how many a gem made, kept), or the gem picked up again. */
function shatterGemLine(t: string) {
  const run = shatterRun;
  if (!run) return;
  const made = shatterLine(t);
  if (made) {
    window.clearTimeout(run.timer); shatterRun = null;
    if (casting?.spell === run.spell) castDone();
    const n = oneOfShards(made);
    const yields: Record<string, number[]> = (() => { try { return JSON.parse(localStorage.getItem('shardYields') ?? '{}'); } catch { return {}; } })();
    (yields[run.gem] ??= []).push(n.count);
    localStorage.setItem('shardYields', JSON.stringify(yields));
    quietly('take shards', () => { recountSoon(); stashShardsSoon(1500); });
    tell(`${capSpell(run.spell)}: the ${run.gem} made ${n.count} shard${n.count === 1 ? '' : 's'} (${yields[run.gem].join(', ')} so far).`);
  } else if (nothingToShatter(t) || /^You (?:fail|lose your concentration|are too busy)\b/i.test(t)) {
    window.clearTimeout(run.timer); shatterRun = null;
    if (casting?.spell === run.spell) castDone();
    quietly(`get ${run.word}`, () => { recountSoon(); renderSpells(); });
  }
}
/** The Spell Components panel: each spell with components, what it takes, and where he has each. */
/** The spells' state drawn (the spell bar); the herb panel redrawn after, unless it's the herb panel asking (`herbs`
 *  false: each redrawing the other on the next tick had them redraw forever, a 0 ms loop that hung the replay). */
function renderSpells(herbs = true) {
  stashComponentsSoon();
  renderSpellBar();
  const box = document.getElementById('spells-body'), card = document.getElementById('spells-card');
  if (!box || !card || !supplies) return;
  spellsCheckSoon();
  card.hidden = true; // (its spells are categories at the top of the Herbs/Components panel now: spellComponentRows)
  box.replaceChildren();
  // (on the next tick, not now: panels render while this file is still loading, and the herb panel reads state
  // declared further down; read before its line, that throws and stops the rest of startup)
  if (herbs && !herbsFromSpells) herbsFromSpells = window.setTimeout(() => { herbsFromSpells = 0; renderHerbs(); }, 0);
}
/**
 * The Herbs/Components panel's top: one "Spell Components" category holding everything his spells take, each drawn
 * as the herbs below are (true name, description, effect, menu and all), with which spells it's for. Only what he
 * has (what he lacks is named in the heading's tooltip). A component that's also an herb with a benefit is listed
 * here only: the spell trumps; one marked sellable goes to the Sellable category instead.
 */
function spellComponentRows(herbRow: (name: string, count: number, note: string | undefined, usable: boolean) => HTMLElement): HTMLElement[] {
  if (!supplies) return [];
  const spells = Object.values(supplies.data.spells ?? {}).filter(s => s.components.length).sort((a, b) => Number(isCombatSpell(b)) - Number(isCombatSpell(a)) || a.name.localeCompare(b.name));
  if (!spells.length) return [];
  const key = 'spells', shut = herbShut(key);
  const herbs = new Set([...(herbStock()).filter(h => !h.type || /^herbs?$/i.test(h.type)).map(h => h.name), ...supplies.looseHerbs().map(h => h.name)]);
  // (each thing he has once, however many spells take it; and each component he has none of once)
  const have = new Map<string, { x: SpellStock; for: Set<string> }>();
  const none = new Set<string>();
  // (a body part the spell takes, whatever it came from ("tooth": orc, kroug…; the spell's own word for it, "leftover"):
  // all of them one row, its kinds in the tooltip)
  const parts = new Map<string, { comp: string; for: Set<string>; stock: SpellStock[] }>();
  for (const s of spells) for (const c of s.components) {
    const stock = spellStock(c);
    const kind = s.kinds && Object.entries(s.kinds).find(([k]) => c === k || c.endsWith(` ${k}`))?.[1];
    if (kind === 'leftover' && stock.length) {
      const g = parts.get(c) ?? parts.set(c, { comp: c, for: new Set(), stock }).get(c)!;
      g.for.add(s.name);
      continue;
    }
    for (const [j, x] of stock.entries()) { const k = `${x.where}|${x.name}|${stock.slice(0, j).filter(y => y.where === x.where && y.name === x.name).length}`; (have.get(k) ?? have.set(k, { x, for: new Set() }).get(k)!).for.add(s.name); }
    if (!stock.length) none.add(c);
  }
  const forText = (f: Set<string>) => [...f].map(n => `${n[0].toUpperCase()}${n.slice(1)}`).join(', ');
  // (only what he has; one marked sellable is in the Sellable category at the bottom)
  const rows: { sort: string; el: HTMLElement; count: number }[] = [];
  for (const { x, for: f } of have.values()) {
    if (isSellable(x.name)) continue;
    const inJar = x.where === HERB_KEY, held = x.where === 'carried';
    const note = inJar ? undefined : held ? 'loose' : x.where === 'gems' ? 'gems' : x.where === 'purse' ? 'purse' : x.where === 'coins' ? 'coins' : `in ${x.where}`;
    const el = herbRow(x.name, x.count, note, (inJar || held) && herbs.has(x.name));
    el.title = `For ${forText(f)}.\n\n${el.title}`;
    rows.push({ sort: el.querySelector('.herb-name')?.firstChild?.textContent ?? x.name, el, count: x.count });
  }
  for (const g of parts.values()) {
    const total = g.stock.reduce((a, x) => a + x.count, 0);
    const label = pluralName(g.comp);
    const el = herbRow(label, total, undefined, false);
    el.title = `${label[0].toUpperCase()}${label.slice(1)}: ${total} in all, for ${forText(g.for)}. Any kind does.\n\n${g.stock.map(x => `${x.count} × ${x.name} — ${x.where === 'carried' ? 'loose (going into the ${hbw()})' : `in the ${x.where}`}`).join('\n')}`;
    rows.push({ sort: label, el, count: total });
  }
  if (!rows.length) return [];
  const h = document.createElement('div'); h.className = `herb-group spell-group${shut ? ' shut' : ''}`; h.dataset.group = key;
  h.textContent = `${shut ? '▸' : '▾'} Spell Components · ${rows.reduce((t, x) => t + x.count, 0)}`; // (how many in all, not how many kinds)
  h.title = spells.map(s => { const n = spellCasts(s); return `${s.name}: takes ${s.components.join(' and ')} — ${n > 0 ? `ready${n === Infinity ? '' : ` ×${n}`}` : 'missing a component'}${s.components.some(c => none.has(c)) ? ` (none of: ${s.components.filter(c => none.has(c)).join(', ')})` : ''}`; }).join('\n') + `\n\nClick to ${shut ? 'show' : 'hide'} these.`;
  rows.sort((a, b) => a.sort.localeCompare(b.sort));
  // (folded: only one just put away shows, for its flash)
  const shown = shut ? rows.filter(x => Date.now() - (herbFlashAt.get(x.el.dataset.which ?? '') ?? 0) < HERB_FLASH_MS + 3000) : rows;
  return [h, ...shown.map(x => x.el)];
}
let castBusy = false;
/** The map's bar in a fight: a button for each combat spell, greyed out while one of its components is missing. */
/** A spell's button face, from what it does (its line in "spells"). */
function spellIcon(s: Spell): string {
  const d = s.desc.toLowerCase();
  const by: [RegExp, string][] = [[/\b(?:prismatic|multicolou?red|rainbow)/, '🌈'], [/\b(?:curse|hex)/, '👻'], [/\b(?:runes?|read magic)/, '📜'], [/\bstrength/, '💪'], [/\b(?:ice|icicles?|frost|freez|cold|snow)/, '❄️'], [/\b(?:elements|strike)\b/, '☄️'], [/\b(?:fire|flames?|burn|blaze|scorch)/, '🔥'], [/\b(?:lightning|thunder|shock|spark)/, '⚡'], [/\b(?:water|wave|drown)/, '💧'], [/\b(?:stone|rock|earth|quake)/, '🪨'], [/\b(?:wind|air|gust|storm)/, '🌪️'], [/\b(?:illuminat|light|glow|shine)/, '💡'], [/\b(?:communicat|message|tell|speak|talk)/, '💬'], [/\b(?:shatter|break|smash)/, '💥'], [/\b(?:heal|cure|mend)/, '✚'], [/\b(?:poison|venom)/, '☠️'], [/\b(?:shield|protect|ward|armou?r)/, '🛡️'], [/\b(?:see|vision|detect|reveal|identify)/, '👁️'], [/\b(?:teleport|travel|summon)/, '🌀']];
  return by.find(([re]) => re.test(d))?.[1] ?? '✨';
}
// ------------------------------------------------------------------ the skill grid (skillbar.ts)
// 15 by 2 slots above the prompt, in place of the spell panels and the Claude bar's buttons. Each skill here is
// something already in ScottMud, drawn as LOTRO drew its quickslots.
/** How long a cast takes, by spell (from "cast X" to its blow landing), and afocus (from "You calm yourself…" to "fully
 *  focused"): the last few, their middle. What a cast's shade draws back by. */
const castTimes: Record<string, number[]> = (() => { try { return JSON.parse(localStorage.getItem('castTimes') ?? '{}'); } catch { return {}; } })();
function learnTime(store: Record<string, number[]>, k: string, ms: number, key: string) {
  if (!(ms > 300 && ms < 60_000)) return;
  (store[k] ??= []).push(ms); if (store[k].length > 9) store[k].shift();
  localStorage.setItem(key, JSON.stringify(store));
}
const typicalMs = (store: Record<string, number[]>, k: string, dflt: number) => { const v = [...(store[k] ?? [])].sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : dflt; };
let focusPrepAt = 0;
/** Macros: a name, an icon and the lines it sends, as if typed (a slash command too: "/sell"). */
interface Macro { id: string; name: string; icon: string; cmds: string[] }
const macros: Macro[] = (() => { try { const m = JSON.parse(localStorage.getItem('skillMacros') ?? 'null'); if (Array.isArray(m)) return m; } catch { /* none */ } return [{ id: 'macro:sell', name: 'Sell', icon: '💰', cmds: ['/sell'] }]; })();
const saveMacros = () => localStorage.setItem('skillMacros', JSON.stringify(macros));
async function runMacro(m: Macro) {
  for (const c of m.cmds) { if (!c.trim()) continue; handleInput(c.trim()); await new Promise(r => window.setTimeout(r, 400)); }
}
/** A small form for a macro: its name, an icon (an emoji) and its lines, one command a line. */
function editMacro(m?: Macro, slot?: number) {
  document.querySelector('.macro-form')?.remove();
  const f = document.createElement('div'); f.className = 'macro-form';
  const name = Object.assign(document.createElement('input'), { placeholder: 'Name', value: m?.name ?? '' });
  const icon = Object.assign(document.createElement('input'), { placeholder: 'Icon (an emoji)', value: m?.icon ?? '⚙️', maxLength: 4 });
  const cmds = Object.assign(document.createElement('textarea'), { placeholder: 'One command a line, as typed ("/sell", "get all from corpse")', value: m?.cmds.join('\n') ?? '' });
  const ok = Object.assign(document.createElement('button'), { type: 'button', textContent: m ? 'Save' : 'Make it', className: 'primary' });
  const no = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Cancel' });
  const t = document.createElement('div'); t.className = 'macro-title'; t.textContent = m ? `Macro: ${m.name}` : 'A new macro';
  const row = document.createElement('div'); row.className = 'macro-row'; row.append(icon, name);
  const btns = document.createElement('div'); btns.className = 'macro-row'; btns.append(no, ok);
  f.append(t, row, cmds, btns);
  no.onclick = () => f.remove();
  ok.onclick = () => {
    const lines = cmds.value.split('\n').map(x => x.trim()).filter(Boolean);
    if (!name.value.trim() || !lines.length) return;
    if (m) { m.name = name.value.trim(); m.icon = icon.value.trim() || '⚙️'; m.cmds = lines; }
    else { const nm: Macro = { id: `macro:${Date.now().toString(36)}`, name: name.value.trim(), icon: icon.value.trim() || '⚙️', cmds: lines }; macros.push(nm); skillBar?.place(nm.id, slot); }
    saveMacros(); f.remove(); skillBar?.render();
  };
  document.body.append(f);
  name.focus();
}
/** A lantern, drawn: its glass aglow with a flame when lit, dark when not. */
function lanternIcon(lit: boolean): string {
  const glass = lit ? 'url(#lg)' : '#2a3038', bars = lit ? '#6b4a1c' : '#4a4f57', metal = lit ? '#c9a15a' : '#7d8189';
  return `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <defs><radialGradient id="lg" cx="50%" cy="58%" r="60%"><stop offset="0" stop-color="#fff6c8"/><stop offset="0.45" stop-color="#ffc94a"/><stop offset="1" stop-color="#d9731c"/></radialGradient><radialGradient id="lglow"><stop offset="0" stop-color="#ffc560" stop-opacity="0.6"/><stop offset="1" stop-color="#ffc560" stop-opacity="0"/></radialGradient></defs>
    ${lit ? '<circle cx="12" cy="12.5" r="11.5" fill="url(#lglow)"/>' : ''}
    <path d="M9 4.2a3 3 0 0 1 6 0" fill="none" stroke="${metal}" stroke-width="1.3"/>
    <path d="M7.2 7h9.6l-1.2-2.1H8.4z" fill="${metal}"/>
    <rect x="7.6" y="7" width="8.8" height="11" rx="1.2" fill="${glass}" stroke="${metal}" stroke-width="1"/>
    <path d="M10.5 7v11M13.5 7v11" stroke="${bars}" stroke-width="0.8"/>
    ${lit ? '<path d="M12 10.2c1.4 1.6 1.6 2.9 0 4.6c-1.6-1.7-1.4-3 0-4.6z" fill="#fffbe6"/>' : '<path d="M12 12.6v2" stroke="#55595f" stroke-width="0.9"/>'}
    <path d="M6.8 18h10.4l-0.9 2H7.7z" fill="${metal}"/>
  </svg>`;
}
/** Every skill there is now. */
/** A spell's scroll, read (kept while its text is the same: the bar asks several times a second). */
const scrolls = new Map<string, { text: string; is: Scroll | null }>();
function scrollOf(name: string): Scroll | null {
  const text = supplies?.data.spellbook?.help?.[name];
  if (!text) return null;
  const was = scrolls.get(name);
  if (was?.text === text) return was.is;
  const is = readScroll(text);
  scrolls.set(name, { text, is });
  return is;
}
/** His spells for the bar: his book's, memorised or not, in its order, then any he has otherwise (memorised: undefined). */
function barSpells(): { sp: Spell; memorised?: boolean }[] {
  const known = supplies?.data.spells ?? {}, book = supplies?.data.spellbook;
  const out: { sp: Spell; memorised?: boolean }[] = [], inBook = new Set<string>();
  for (const b of book?.chapters.flatMap(c => c.spells) ?? []) {
    if (inBook.has(b.name)) continue;
    inBook.add(b.name);
    // (one not memorised isn't in the "spells" list: what it was there before, its scroll, or its name in the book)
    const s = scrollOf(b.name);
    out.push({ sp: known[b.name] ?? { name: b.name, desc: book?.about?.[b.name] ?? b.desc, components: s?.components ?? [], type: s?.type, target: s?.target }, memorised: b.memorised });
  }
  for (const sp of Object.values(known)) if (!inBook.has(sp.name)) out.push({ sp });
  return out;
}
/** What the mouse over a spell on the bar says. */
function spellInfo(sp: Spell): string {
  const book = supplies?.data.spellbook, hits = combatLog?.data.hits ?? {};
  const blows = Object.keys(hits).filter(k => k.startsWith(`${sp.name}: `)).map(k => ({ element: k.slice(sp.name.length + 2), n: hits[k].n, dmg: combatLog!.learntDamage(k) }));
  return spellTip({ desc: book?.chapters.flatMap(c => c.spells).find(s => s.name === sp.name)?.desc ?? '', what: book?.about?.[sp.name], scroll: scrollOf(sp.name), spell: sp, blows, seen: book?.seen?.[sp.name], cooldownMs: specialCooldown(sp.name) });
}
function allSkills(): Skill[] {
  const out: Skill[] = [];
  const fighting = encounter.active;
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  // spells
  for (const { sp, memorised } of barSpells()) {
    const special = isSpecialSpell(sp), scroll = scrollOf(sp.name);
    out.push({
      id: `spell:${sp.name}`, name: cap(sp.name), icon: spellDrawing(sp.desc) ?? spellIcon(sp), group: 'Spells', kind: special ? 'Special attack' : undefined, combat: memorised !== false && (special || isCombatSpell(sp)) ? 'harm' : undefined, good: !special && !isCombatSpell(sp),
      foot: `${memorised === false ? 'Right-click to memorise it' : special ? `Click to turn it ${autoCast.on(`spell:${sp.name}`) ? 'off' : 'on'}; right-click for more` : memorised ? 'Click to cast; right-click for more' : 'Not from his spellbook. Click to cast'}; drag to move.`,
      tip: () => spellInfo(sp) + (special ? `\n\n${autoTip(autoCast.on(`spell:${sp.name}`))}` : ''),
      state: () => {
        // (memorised: lit; not: dark. What only holds for the moment, a spell for a fight out of one, leaves its look be)
        if (memorised === false) return { disabled: true, why: 'Not memorised.' };
        const n = isShatterSpell(sp) ? shatterable().reduce((t, g) => t + g.count, 0) : spellCasts(sp), missing = sp.components.filter(c => !spellStock(c).length);
        const st: SkillState = { active: !!memorised };
        if (isShatterSpell(sp) && !n) missing.push('a gem to shatter');
        // (one aimed at an enemy only in a fight; the rest, on himself or anyone, whenever: lithodermu's stone skin is
        // most wanted in one)
        st.why = !connected ? 'Not connected.' : missing.length ? `Missing ${missing.join(' and ')}.` : isCombatSpell(sp) && !fighting ? 'Ready for a fight.' : sp.prep === 'afocus' && focus === 'off' ? 'Needs elemental focus first.' : undefined;
        st.blocked = !!st.why && !special; // (a special is a toggle: set whenever he likes)
        if (n !== Infinity) st.badge = `${n}`;
        if (casting?.spell === sp.name) st.casting = { start: casting.at, total: typicalMs(castTimes, sp.name, (scroll?.castS ?? 4) * 1000) };
        if (queued?.name === sp.name) st.queued = true;
        if (special) {
          st.active = st.auto = autoCast.on(`spell:${sp.name}`);
          const at = specialCastAt.get(sp.name);
          // (not while what it takes is being got out, before the cast: it hasn't gone yet)
          if (specialReady.get(sp.name) === false && casting?.spell !== sp.name && !(castBusy && !at)) {
            const all = at ? specialCooldown(sp.name) ?? (scroll?.coolS ? scroll.coolS * 1000 : null) : null, from = at ? firedAt(sp.name, at) : specialSince.get(sp.name) ?? 0;
            st.cooldown = { start: from, total: at && all !== null ? Math.max(500, at + all - from) : null };
          }
        }
        return st;
      },
      use: () => { if (special) flipAuto(`spell:${sp.name}`); else requestCast(sp); },
      menu: () => [
        ...(memorised === undefined || !connected ? [] : [{ label: memorised ? 'Unmemorise' : 'Memorise', run: () => sendCommand(`${memorised ? 'unmemorise' : 'memorise'} ${sp.name}`) }]),
        ...(special && fighting && memorised !== false ? [{ label: 'Once, now', run: () => requestCast(sp) }] : []),
      ],
    });
  }
  // the Academy's stance: elemental focus, a toggle
  if (needsFocus()) out.push({
    id: 'stance:afocus', name: 'Elemental focus', icon: '🧘', group: 'Stances', good: true,
    tip: () => { const avg = focusLasted.length ? Math.round(focusLasted.reduce((a, x) => a + x, 0) / focusLasted.length / 60) : null; return `Elemental focus (afocus): ${focus === 'on' ? 'on' : focus === 'fading' ? 'fading' : focus === 'off' ? 'off' : 'not known yet'}.${avg !== null ? ` It lasts about ${avg} min.` : ''}\nA stance: lit while it's held. It can't be taken up in a fight.${grind.active ? '\nGrind mode keeps it up.' : ''}`; },
    state: () => ({ active: focus === 'on' || focus === 'fading', fading: focus === 'fading', disabled: !connected || fighting, ...(focusPrepAt ? { casting: { start: focusPrepAt, total: typicalMs(castTimes, 'afocus', 6000) } } : {}) }),
    use: () => { if (focus === 'on') return; focusing = 0; refocus(true); },
  });
  out.push(...songSkills());
  // his light
  { const it = (supplies?.data.carried ?? []).find(c => /\b(?:lamp|lantern|torch)\b/i.test(c.name)); const lit = !!supplies?.data.lit;
    out.push({ id: 'item:lamp', name: 'Lamp', icon: lanternIcon(lit), group: 'Items',
      tip: () => (it ? `${cap(it.name)}: ${lit ? 'lit' : supplies?.data.low ? 'out of oil' : 'out'}. A toggle: a click ${lit ? 'puts it out' : 'lights it'}.` : 'No lamp, lantern or torch in hand.'),
      state: () => ({ active: lit, disabled: !connected || !it || (!lit && !!supplies?.data.low) }),
      use: () => { if (it) void useItem(it.name, lit ? 'extinguish' : 'light'); } }); }
  // Claude's modes and jobs (the Claude bar's buttons)
  if (claudePanel) {
    const job = claudePanel.running ? claudePanel.job : null;
    const ICON: Record<string, string> = { explore: '🧭', grind: '⚔️', loot: sellStage !== 'none' ? '💰' : '🎒' };
    for (const m of claudeModeList(job)) out.push({ id: `mode:${m.key}`, name: m.label, icon: ICON[m.key] ?? '•', group: 'Modes', tip: () => m.tip, state: () => ({ active: m.on }), use: m.toggle });
    const click = (id: string) => (document.getElementById(id) as HTMLButtonElement | null)?.click();
    out.push({ id: 'job:hint', name: 'Hint', icon: '💡', group: 'Claude', tip: () => (document.getElementById('cc-hint')?.title ?? 'A hint'), state: () => ({ casting: job === 'hint' ? { start: 0, total: null } : undefined, disabled: job === 'hint' }), use: () => click('cc-hint') });
    out.push({ id: 'job:maintain', name: 'Maintain', icon: '🔧', group: 'Claude', tip: () => (document.getElementById('cc-maintain')?.title || 'Maintenance: offline only'), state: () => ({ disabled: connected || (!!job && job !== 'maintain'), active: job === 'maintain' }), use: () => click('cc-maintain') });
  }
  // the loot run: one of Claude's modes, lit while it goes
  out.push({ id: 'job:lootrun', name: 'Loot run', icon: '🐎', group: 'Modes',
    tip: () => (looting ? `Loot run of ${looting.area}: ${looting.p ? `${looting.p.things} things gathered, ${looting.p.trips} trip${looting.p.trips === 1 ? '' : 's'} sold, ${looting.p.cc ? ccToWords(looting.p.cc) : 'nothing'} made so far` : 'starting'}. A click stops it.`
      : `Loot run: gather what lies in the lower levels of ${LOOT_AREAS[0].name} into the saddlebag (then his pack), walk to the Minas Tirith Arms Shoppe, sell, bank the coins, and go back, until nothing is left. Never fights, and leaves a room alone while another player is in it. Stay at the keyboard: it stops when you're away.${lootingBlocked() ? `\n${lootingBlocked()}` : ''}`),
    state: () => ({ active: !!looting, disabled: !looting && !!lootingBlocked() }),
    use: () => void startLootRun() });
  // the herb run (a skill to put on the bar if he wants it: no button of its own)
  { const r = mapper.current; const spots = r ? Object.values(mapper.data.rooms).filter(x => x.zone === r.zone && x.herbs?.spot === 'spot').length : 0;
    out.push({ id: 'job:herbrun', name: 'Herb run', icon: '🌱', group: 'Modes',
      tip: () => (herbRun ? 'Herb run: going. A click stops it.' : `Herb run: walk the herb spots of this area worth searching (${spots} known here), always the nearest next, search each while the odds hold, and stop when none is left, for a fight, or a step that fails.${spots < 2 ? '\nFewer than two herb spots known in this area.' : ''}`),
      state: () => ({ active: !!herbRun, disabled: !connected || !!herbSurveying || (!herbRun && spots < 2) }),
      use: () => void startHerbRun() });
    // making one: the rooms here never searched for herbs, searched once each
    const sel = surveyPicked(), left = r ? Object.values(mapper.data.rooms).filter(x => x.zone === r.zone && (!sel || sel.has(x.id)) && needsHerbCheck(x)).length : 0;
    out.push({ id: 'job:herbsurvey', name: 'Create herb run', icon: '🔎', group: 'Modes',
      tip: () => (herbSurveying ? `Create herb run: going, ${herbSurveying.checked} room${herbSurveying.checked === 1 ? '' : 's'} checked, ${herbSurveying.spots} herb spot${herbSurveying.spots === 1 ? '' : 's'}. A click stops it.`
        : `Create herb run: walk the rooms ${sel ? 'you selected' : 'of this map'} never checked for herbs (${left}), nearest first, search each once, and mark whether herbs grow there. A herb run then walks the spots found.${sel ? '' : '\nSelect rooms on the map first to check only those.'}`),
      state: () => ({ active: !!herbSurveying, disabled: !connected || !!herbRun || (!herbSurveying && !left) }),
      use: () => void startHerbSurvey() }); }
  // eating by himself, a toggle (off for a quest whose food he has to deliver)
  out.push({ id: 'mode:autoeat', name: 'Auto-eat', icon: '🍗', group: 'Modes',
    tip: () => (autoEat ? 'Auto-eat: on. Scar eats from what he carries when he\'s hungry, and before a rest. A click turns it off, so food for a quest is left alone.'
      : 'Auto-eat: off. ScottMud eats nothing Scar carries, however hungry he gets. A click turns it on.'),
    state: () => ({ active: autoEat }),
    use: () => { autoEat = !autoEat; localStorage.setItem('autoEat', autoEat ? 'on' : 'off'); tell(autoEat ? 'Auto-eat is on: Scar eats when he\'s hungry.' : 'Auto-eat is off: Scar\'s food is left alone until you turn it on again.'); if (autoEat) eatIfHungry(); } });
  out.push({ id: 'mode:autoherb', name: 'Auto-herb', icon: AUTOHERB_ICON, group: 'Modes',
    tip: () => (autoHerb ? 'Auto-herb: on. Each time the herb cooldown ends, Scar takes a skunk berry if the last one has worn off, else the herb that restores what he\'s lowest on. Badly hurt, one that heals at once comes first. It turns off when the fight ends. A click turns it off.'
      : 'Auto-herb: off. Scar takes herbs only when you do. A click turns it on.'),
    // (between herbs: greyed, the colour sweeping back, as on the herbs' own shortcuts)
    state: () => ({ active: autoHerb, ...(herbReadyAt > Date.now() && herbCooldownMs > 0 ? { cooldown: { start: herbReadyAt - herbCooldownMs, total: herbCooldownMs } } : {}) }),
    use: () => setAutoHerb(!autoHerb, autoHerb ? 'Auto-herb is off.' : 'Auto-herb is on: Scar takes a herb each time he can and it would help.') });
  // drinking by himself, likewise: the bottle's own switch
  out.push({ id: 'mode:autodrink', name: 'Auto-drink', icon: '🍺', group: 'Modes',
    tip: () => (bottleOn ? `Auto-drink: on. Scar drinks from his bottle when he sobers below ${intoxTarget !== null ? `"${INTOX_LADDER[intoxTarget]}", the level` : 'the level'} his own drinking last took him to.${bottleName() ? '' : ' He carries no bottle now.'} A click turns it off.`
      : 'Auto-drink: off. Scar leaves his bottle alone, however sober he gets. A click turns it on.'),
    state: () => ({ active: bottleOn }),
    use: toggleBottle });
  // herbs: shortcuts dragged in from the Herbs panel
  out.push(...healSkills());
  out.push(smartHerb());
  out.push(...herbSkills());
  // macros
  for (const m of macros) out.push({ id: m.id, name: m.name, icon: m.icon, group: 'Macros', tip: () => `${m.name} (a macro): ${m.cmds.join(' ; ')}`, state: () => ({ disabled: !connected && m.cmds.some(c => !c.startsWith('/')) }), use: () => void runMacro(m),
    menu: () => [{ label: 'Edit this macro…', run: () => editMacro(m) }, { label: 'Delete this macro', run: () => { const i = macros.indexOf(m); if (i >= 0) { macros.splice(i, 1); saveMacros(); } } }] });
  return out;
}
let skillBar: SkillBar | null = null;
function startSkillBar() {
  // (Stop Claude is no skill now: a button at the right of Claude's bar, while he works. Taken off the bar it was on)
  try { const sl = JSON.parse(localStorage.getItem('skillSlots') ?? 'null') as (string | null)[] | null; if (Array.isArray(sl) && sl.includes('job:stop')) localStorage.setItem('skillSlots', JSON.stringify(sl.map(x => (x === 'job:stop' ? null : x)))); } catch { /* */ } 
  const box = document.getElementById('skill-grid');
  if (!box || skillBar || REPLAY) return;
  skillBar = new SkillBar(box, allSkills, slot => [{ label: '➕ New macro…', run: () => editMacro(undefined, slot) }],
    () => {
      // (the top row: his spells, his stance, his lamp; the bottom: modes, Claude's jobs, the Sell macro)
      const top = allSkills().filter(x => x.group === 'Spells' || x.group === 'Stances' || x.group === 'Items').map(x => x.id).slice(0, COLS);
      return [...top, ...Array(COLS - top.length).fill(''), 'mode:grind', 'mode:loot', 'mode:explore', 'job:hint', 'macro:sell', 'job:maintain', 'job:repaint'].map(x => x || null) as string[];
    },
    // (each spell put on once, then his to move or take off: spelltips.ts)
    slots => {
      const was = localStorage.getItem('spellsPlaced');
      const r = spellSlots(slots, COLS, [...barSpells().map(x => `spell:${x.sp.name}`), ...(supplies?.data.minstrel?.book?.power ?? []).map(s => `song:${s}`)], id => (id === 'stance:afocus' && needsFocus()) || (id.startsWith('song:') && (!supplies?.data.minstrel?.book || songsKnown().includes(id.slice(5)))), was ? JSON.parse(was) as string[] : null);
      if (r.placed) { const now = JSON.stringify(r.placed); if (now !== was) localStorage.setItem('spellsPlaced', now); }
      return r.slots;
    });
  skillBar.external = { type: HERB_DRAG, toId: k => { if (!k) return null; void paintHerb(k); return `herb:${k}`; } };
  // (the loot run put on once, then his to move or take off)
  if (localStorage.getItem('lootRunPlaced') !== 'yes') { if (!skillBar.has('job:lootrun')) skillBar.place('job:lootrun'); if (skillBar.has('job:lootrun')) localStorage.setItem('lootRunPlaced', 'yes'); }
  // (shortcuts put on before herbs had pictures: painted too)
  window.setTimeout(() => { for (const id of skillBar?.placed() ?? []) if (id.startsWith('herb:')) void paintHerb(id.slice(5)); }, 15_000);
  skillBar.clicked = skillClicked; skillBar.pressed = isPressed; skillBar.render();
  window.setInterval(() => { skillBar?.render(); renderAttack(); renderCombatPanel(); }, 250);
  { const b = $('attack-btn');
    b.onmousedown = e => e.preventDefault(); // (the input keeps the keyboard)
    b.onclick = () => void attackFirst();
    for (const side of document.querySelectorAll<HTMLElement>('.combat-side')) side.onmousedown = e => e.preventDefault();
    new ResizeObserver(() => requestAnimationFrame(() => { if (box.offsetHeight) $('attack-panel').style.setProperty('--attack-size', `${Math.round(box.offsetHeight * 0.92)}px`); })).observe(box); }
  window.setInterval(() => { renderLootAll(); renderSellBtn(); }, 1000);
  // (Stop, at the right of Claude's bar: there while Claude works)
  { const row = document.getElementById('claude-input-row');
    if (row && !document.getElementById('claude-stop-inline')) {
      const b = document.createElement('button'); b.id = 'claude-stop-inline'; b.type = 'button'; b.textContent = '⏹ Stop'; b.title = 'Stop Claude.'; b.hidden = true;
      // (as ⌥-click: a paused Claude is stopped, not resumed)
      b.onclick = () => document.getElementById('claude-stop')?.dispatchEvent(new MouseEvent('click', { altKey: true, bubbles: true }));
      row.append(b);
      window.setInterval(() => { b.hidden = !claudePanel?.running; if (!b.hidden) row.append(b); }, 300);
    } } // (Loot all: lit again when a fight ends, gone when the room's emptied)
}

/**
 * The spell panels, above Claude's and as tall: Anyone's (his light, anything not a guild's) filling the row, then one
 * per guild (by its help topic's first word: "academic cheiropoto" is the Academy's), as small as it can be, at the
 * right, each with what fits now (in a fight, what's aimed at an enemy). The Academy's border is his elemental focus.
 */
const guildOf = (s: Spell) => s.help?.split(/\s+/)[0]?.toLowerCase() ?? 'general';
function renderSpellBar() {
  skillBar?.render();
  const bar = document.getElementById('spell-bar');
  if (!bar || !supplies) return;
  const fighting = encounter.active;
  const all = Object.values(supplies.data.spells ?? {});
  const fits = all.filter(s => isCombatSpell(s) === fighting).sort((a, b) => a.name.localeCompare(b.name));
  const guilds = [...new Set(all.map(guildOf))].filter(g => g !== 'general').sort();
  // (Anyone, always there and filling what's left: his light, and anything not a guild's; then each guild's, as small
  // as it can be, to the right)
  const anyone = document.createElement('div'); anyone.className = 'spell-col spell-col-general';
  const lamp = lampButton();
  anyone.append(...(lamp ? [lamp] : []), ...fits.filter(s => guildOf(s) === 'general').map(spellButton));
  const cols: HTMLElement[] = [anyone];
  for (const g of guilds) {
    const mine = fits.filter(s => guildOf(s) === g);
    const academy = g === 'academic' && needsFocus();
    if (!mine.length && !academy) continue;
    const col = document.createElement('div'); col.className = `spell-col spell-col-${g}`;
    if (academy) {
      // (its border is his element's, lit while focused, unlit when not; a click on it focuses him)
      col.classList.add(`el-${primaryElement() ?? 'none'}`, `focus-${focus}`);
      const avg = focusLasted.length ? Math.round(focusLasted.reduce((a, x) => a + x, 0) / focusLasted.length / 60) : null;
      col.title = `Elemental focus${primaryElement() ? ` (${primaryElement()})` : ''}: ${focus === 'on' ? 'on' : focus === 'fading' ? 'fading' : focus === 'off' ? 'off' : 'not known yet'}.${avg !== null ? ` It has lasted about ${avg} min (${focusLasted.length} timed).` : ''}\n${grind.active ? 'Grind mode keeps him focused: renewed out of a fight, and no fight started without it.' : 'Kept up only in grind mode.'} It can't be renewed in a fight.\nClick: focus now.`;
      const enter = () => { if (encounter.active || !connected) return; focusing = 0; if (focus === 'on') focus = 'unknown'; refocus(true); };
      col.onclick = ev => { if ((ev.target as Element).closest('.spell-btn')) return; enter(); };
      // (the focus itself, as a button the size of the spells': lit while focused)
      const fb = document.createElement('button'); fb.type = 'button'; fb.className = `spell-btn focus-btn focus-${focus}`;
      fb.textContent = '🧘';
      fb.title = col.title;
      fb.disabled = !connected || encounter.active;
      fb.onclick = ev => { ev.stopPropagation(); enter(); };
      col.append(fb);
    }
    col.append(...mine.map(spellButton));
    cols.push(col);
  }
  replaceIfChanged(bar, cols);
}
/**
 * His light source, as a push button: a lamp, lantern or torch he carries (not packed away) that still has something
 * to burn (not "low" and out: burnt out or out of oil, supplies.ts). Lit, it glows; a push lights it or puts it out.
 */
function lampButton(): HTMLElement | null {
  const sp = supplies;
  if (!sp) return null;
  const it = (sp.data.carried ?? []).find(c => /\b(?:lamp|lantern|torch)\b/i.test(c.name));
  if (!it) return null;
  const lit = !!sp.data.lit;
  if (!lit && sp.data.low) return null; // (burnt out, or out of oil: nothing to light until it's filled)
  const b = document.createElement('button'); b.type = 'button'; b.className = `spell-btn lamp-btn${lit ? ' lit' : ''}`;
  b.textContent = '🏮';
  b.title = `${it.name[0].toUpperCase()}${it.name.slice(1)}: ${lit ? 'lit' : 'out'}.\nClick: ${lit ? 'put it out' : 'light it'}.`;
  b.disabled = !connected;
  b.onclick = () => void useItem(it.name, lit ? 'extinguish' : 'light');
  return b;
}
/** A spell's button: its icon, a badge with the casts his components allow, and (a special) its state. */
function spellButton(s: Spell): HTMLElement {
    const n = spellCasts(s), missing = s.components.filter(c => !spellStock(c).length);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'spell-btn';
    b.disabled = !!missing.length || !connected; // (busy casting: a click queues it)
    // (one that needs focus waits for it: the others in the panel can still be cast)
    if (s.prep === 'afocus' && focus === 'off') b.disabled = true;
    b.textContent = spellIcon(s);
    // (how many casts his components allow, as a badge; none for a spell that takes nothing)
    if (n !== Infinity) { const k = document.createElement('span'); k.className = `spell-n${n === 0 ? ' spell-n-none' : ''}`; k.textContent = `${n}`; b.append(k); }
    b.title = `${s.name[0].toUpperCase()}${s.name.slice(1)}: ${s.desc}${s.components.length ? `\nTakes ${s.components.join(' and ')}.` : ''}${missing.length ? `\nMissing: ${missing.join(', ')}.` : n !== Infinity ? `\nEnough for ${n} cast${n === 1 ? '' : 's'}.` : ''}${s.prep ? `\nNeeds ${s.prep} first: sent for him when the game asks.` : ''}`;
    b.onclick = () => requestCast(s);
    // (the one being cast, and the one queued after it: as LOTRO showed them)
    if (casting?.spell === s.name) b.classList.add('casting');
    if (queued?.name === s.name) { b.classList.add('queued'); b.title += '\n\nQueued: cast the moment the current cast lands. Click again to take it off.'; }
    else if (castingNow()) b.title += '\n\nA cast is going on: a click queues this one after it (one deep: another click replaces it).';
    // (what its blows have been learnt to do, by element: from the foe's health before and after)
    const learnt = Object.keys(combatLog?.data.hits ?? {}).filter(k => k.startsWith(`${s.name}: `)).map(k => { const d = combatLog!.learntDamage(k), n = combatLog!.blowSamples(k); return `${k.slice(s.name.length + 2)}: ${d === null ? 'not learnt yet' : `about ${Math.round(d)}% of a foe's health`} (${n} reading${n === 1 ? '' : 's'})`; });
    if (learnt.length) b.title += `\n\nIts blows, learnt from fights:\n${learnt.join('\n')}`;
    if (isSpecialSpell(s)) {
      const cooling = specialReady.get(s.name) === false;
      b.classList.add('spell-special'); const auto = autoCast.on(`spell:${s.name}`); if (auto) b.classList.add('auto'); if (cooling) b.classList.add('cooling');
      const unfocused = s.prep === 'afocus' && (focus === 'off' || focus === 'fading');
      if (unfocused) b.classList.add(focus === 'off' ? 'unfocused' : 'fading');
      if (s.prep === 'afocus') { const avg = focusLasted.length ? Math.round(focusLasted.reduce((a, x) => a + x, 0) / focusLasted.length / 60) : null; b.title += `\nElemental focus: ${focus === 'on' ? 'on' : focus === 'fading' ? 'fading (renewed out of a fight)' : focus === 'off' ? 'off: it can\'t be renewed in a fight, so ScottMud focuses him when the fight ends' : 'not known yet'}${avg !== null ? `; it has lasted about ${avg} min (${focusLasted.length} timed)` : ''}.`; }
      b.disabled ||= cooling;
      // (its countdown, as a badge: seconds till it's ready, by how long it has taken before)
      const left = cooling ? specialLeft(s.name) : null;
      if (cooling) { const k = document.createElement('span'); k.className = 'spell-n spell-cd'; k.textContent = left === null ? '…' : `${left}`; b.append(k); }
      b.title += `\n\nA special: ${auto ? 'cast by itself in a fight as often as it can be' : 'automatic casting is off'}. ${cooling ? 'Not ready yet.' : 'Ready.'}\nRight-click: turn automatic casting ${auto ? 'off' : 'on'}.`;
      b.oncontextmenu = ev => { ev.preventDefault(); flipAuto(`spell:${s.name}`); };
    }
    return b;
  }
/**
 * Casts a spell at the foe he's fighting (the spell's own command; with no target named the game takes his enemy).
 * A component he has only in a container is taken out first, the qarraba opened and closed around it, since the
 * spell may not reach into a closed one.
 */
async function castSpell(s: Spell) {
  if (castBusy || !supplies || !connected) return;
  if (isShatterSpell(s)) { void shatterGem(s); return; }
  castBusy = true; renderSpellBar();
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  try {
    for (const c of s.components) {
      const stock = spellStock(c);
      if (!stock.length || stock.some(x => !x.box)) continue;
      const x = stock[0], box = x.box === HERB_KEY ? hbw() : x.box!.split(/\s+/).pop()!;
      const shut = x.box === HERB_KEY || HERB_BOX.test(x.box!) || SHARD_BOX.test(x.box!); // (both kept closed between uses)
      if (shut) await step(`open ${box}`);
      if (x.box === HERB_KEY) await takeHerbs(step, x.name); else await itemCmd(step, w => `get ${w} from ${box}`, oneOfItem(x.name), { box: x.box! });
      if (shut) await step(`close ${box}`);
    }
    castWatch = { spell: s, at: Date.now(), retried: false };
    casting = { spell: s.name, at: Date.now() };
    if (isSpecialSpell(s)) specialRecovers(s.name, Date.now());
    if (isCombatSpell(s)) combatLog?.specialCast(s.name); // (its blow, learnt: combatlog.ts)
    sendCommand(`cast ${s.name}`); // ("hydrokine" alone is "What?": cast <spell>, as in Scar's logs)
  } finally {
    castBusy = false;
    // (what the cast used up, counted: only for a spell that takes components. Cheiropoto takes none, and its every cast
    // in a fight was followed by an "i" for nothing, 2026-12-25)
    if (s.components.length) recountSoon();
    if (supplies.herbBox() && supplies.herbBoxKind() !== 'jar' && s.components.some(c => spellStock(c).some(x => x.box === HERB_KEY))) window.setTimeout(() => quietly(hbList(), () => renderSpells()), 1500);
    renderSpells();
  }
}
// ---- searching for herbs (std/room/description.c search_for_herbs; std/object.c search): three replies.
// "You search everywhere, but find no herbs." the room grows herbs, none found this time (each failed search there makes
// the next harder until the room resets: searched² × 5 against him); "Your search reveals nothing special." the room has
// no herb search at all; "You find a frosty red berry!" (or "…, but are unable to carry it with you!", left on the
// ground). Confirmed in Scar's logs. The room is marked on the map, the herb examined and put in the qarraba.
/** The herb in his hands, by its look, as its examine named it: until it's in the jar, whose listing names it. */
const herbInHand = new Map<string, string>();
let herbSearch: { cmd: string; roomId?: string; at: number; herb: boolean } | null = null;
const HERBY = /\b(?:berry|berries|leaf|leaves|mushroom|moss|bark|stalk|root|flower|seeds?|bean|weed|rose|onion|herb|petal|clove|bulb|lichen|fern|grass|nut|fruit|blossom|sprig|needles?|cone|stem|tuber|fungus|thistle|bud)\b/i;
function herbSearchCommand(cmd: string) {
  const c = cmd.trim().toLowerCase();
  const alias = (supplies?.data.herbSearchAliases ?? []).includes(c);
  // ("search here for frosty raspberry": a search for one herb, when it's one he knows)
  const one = /^search\s+(?:here\s+)?for\s+(.+)$/.exec(c)?.[1];
  const known = !!one && Object.entries(supplies?.data.herbInfo ?? {}).some(([k, v]) => k === one || v.trueName?.toLowerCase() === one);
  if (alias || /^search\b/.test(c)) herbSearch = { cmd: c, roomId: mapper.current?.id, at: Date.now(), herb: alias || /\bherbs?\b/.test(c) || known };
}
function herbSearchLine(raw: string) {
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  const al = /^Alias "([^"]+)" added to "([^"]+)"/.exec(l);
  if (al && /^search\b.*\bherbs?\b/i.test(al[2])) learnHerbAlias(al[1]);
  const p = herbSearch;
  if (!p || Date.now() - p.at > 30_000) { herbSearch = null; return; }
  if (!p.roomId) return;
  if (/^You search everywhere, but find no herbs\.$/.test(l)) {
    herbSearch = null; learnHerbAlias(p.cmd);
    mapper.herbSearched(p.roomId, true); mapView?.draw(); renderPad();
    return;
  }
  if (/^Your search reveals nothing special\.$/.test(l)) {
    herbSearch = null;
    // (only a search for herbs, any of them, says the room has none: "search here" looks for hidden things)
    if (searchesAllHerbs(p.cmd, supplies?.data.herbSearchAliases)) { mapper.herbSearched(p.roomId, false); mapView?.draw(); renderPad(); }
    return;
  }
  const f = /^You find (?:an?|some|the) (.+?)(, but are unable to carry it with you)?!$/.exec(l);
  if (f && !/\band pick (?:it|them) up\b|\binside\b/.test(f[1]) && (p.herb || HERBY.test(f[1]))) {
    herbSearch = null; learnHerbAlias(p.cmd);
    const name = f[1].toLowerCase();
    mapper.herbSearched(p.roomId, true, name); mapView?.draw(); renderPad();
    // (what comes of it, the herb examined and put in the qarraba, up to the qarraba closed, folded under this line)
    if (f[2]) tell(`Herb spot: ${name} found here (too much to carry: left on the ground).`);
    else stashFoundHerb(name, p.roomId, 0, gagFold(herbSpotCaption(name)));
  }
}
// ---- a herb run: ScottMud walks the herb spots of this zone worth searching, the one he stands in first, then always
// the nearest from where he is (in steps), searches each while the odds hold, and goes on until none is left. Stops for a fight,
// a refused step, or a click on its button.
/** Worth searching now: a herb spot not searched out (a middling herb at least a 1-in-4 chance), not dangerous. */
function herbRunWorth(r: Room): boolean { if (r.herbs?.spot !== 'spot' || yes(r, 'dangerous')) return false; const o = herbOdds(r); return o ? o.at(5) >= 0.25 : mapper.herbState(r).state !== 'spent'; }
/** Waits for something, checking every 300 ms: whether it came before the time ran out. */
const waitFor = (cond: () => boolean, ms: number) => new Promise<boolean>(res => { const t0 = Date.now(); const iv = window.setInterval(() => { if (cond() || Date.now() - t0 > ms) { window.clearInterval(iv); res(cond()); } }, 300); });
async function startHerbRun() {
  if (herbRun) { herbRun.stop = true; walk.stop(); tell('Herb run: stopping.'); return; }
  if (!connected || !mapper.current || herbSurveying) return;
  const run = herbRun = { zone: mapper.current.zone, visited: new Set<string>(), stop: false, found: 0, searched: 0 };
  tell('Herb run: walking the herb spots here worth searching, nearest first. Click the button again to stop.');
  renderPad();
  const halt = () => run.stop || !connected || encounter.active;
  try {
    while (!halt()) {
      const ok = (r: Room) => r.zone === run.zone && !run.visited.has(r.id) && herbRunWorth(r);
      // (nearest first, from wherever the last spot left him: no detours for a wanted herb, which made it skip around)
      const cur: Room | null | undefined = mapper.current;
      const near: { room: Room; path: string[] } | undefined = cur && ok(cur) ? { room: cur, path: [] } : mapper.nearest(ok, 1, true)[0];
      if (!near || near.path.length > 40) { tell(`Herb run: no more herb spots worth searching nearby.`); break; }
      run.visited.add(near.room.id);
      if (near.path.length) {
        travelTo(near.room, true);
        // (until the walk is over: there, or stopped by a refused step)
        await waitFor(() => halt() || !walk.active, 180_000);
        if (halt()) break;
        if (mapper.current?.id !== near.room.id) { tell(`Herb run: couldn't reach ${roomTitle(near.room)}; stopping.`); break; }
      }
      // (searched while it's worth it: a find adds 2 to the room's count, a miss 1)
      for (let i = 0; i < 3 && !halt() && herbRunWorth(near.room); i++) {
        const before = Object.values(near.room.herbs?.found ?? {}).reduce((t, f) => t + f.n, 0);
        handleInput('search here for herbs');
        run.searched++;
        await waitFor(() => halt() || herbSearch === null, 25_000);
        await new Promise(r => setTimeout(r, 1500)); // (the find examined and put away)
        const after = Object.values(near.room.herbs?.found ?? {}).reduce((t, f) => t + f.n, 0);
        if (after > before) run.found++; else break;
      }
    }
    if (encounter.active) tell('Herb run: a fight; stopping.');
  } finally {
    tell(`Herb run over: ${run.searched} search${run.searched === 1 ? '' : 'es'}, ${run.found} herb${run.found === 1 ? '' : 's'} found.`);
    herbRun = null; renderPad();
  }
}
// ---- a loot run (lootrun.ts): what lies in an area, gathered onto his horse, sold, banked, and back for more
const lootedAt = new Map<string, number>();
function stopLooting(why: string) { if (looting && !looting.stop) { looting.stop = why; if (walk.active || walk.queue.length) walk.stop(); } }
/** Why a loot run can't start now, or null. */
function lootingBlocked(): string | null {
  if (!connected || !mapper.current) return 'Not connected.';
  if (!(steedHere() && supplies?.steedCommands()) && !supplies?.packCommands()) return supplies?.data.steed ? 'The horse isn\'t with Scar: click its card to walk to it.' : 'Scar has no horse with a saddlebag, and no pack. Fetch the horse first.';
  if (grind.active) return 'Grind mode is on: end it first.';
  if (herbRun || herbSurveying) return 'A herb run is going: stop it first.';
  if (claudeBusy()) return 'Claude is busy: stop it first.';
  if (sellingNow) return 'A sale is under way.';
  if (encounter.active) return 'Scar is in a fight.';
  return null;
}
async function startLootRun() {
  if (looting) { stopLooting('you stopped it'); return; }
  const no = lootingBlocked();
  if (no) { tell(`Loot run: ${no}`); return; }
  const area = LOOT_AREAS[0], sp = supplies!, R = mapper.data.rooms;
  const inArea = (r: Room) => area.rooms.test(r.name) && !yes(r, 'dangerous');
  const due = (r: Room) => inArea(r) && Date.now() - (lootedAt.get(r.id) ?? 0) >= REFILL_MS;
  const near = (want: (r: Room) => boolean) => { const c = mapper.current; return c && want(c) ? c : mapper.nearest(want, 1, true)[0]?.room; };
  const shop = Object.values(R).find(r => area.shop.test(r.name));
  if (!shop || !near(inArea) || !mapper.pathTo(shop.id, true)) { tell(`Loot run: no way on foot is known from here to ${area.name} and its shop. Take Scar nearer, then start it.`); return; }
  if (!near(due)) { const wait = Math.ceil((REFILL_MS - (Date.now() - Math.min(...Object.values(R).filter(inArea).map(r => lootedAt.get(r.id) ?? 0)))) / 60_000); tell(`Loot run: every room of ${area.name} was gathered bare just now. Try again in about ${wait} minute${wait === 1 ? '' : 's'}.`); return; }
  const run: { area: string; stop: string | null; p?: LootProgress } = { area: area.name, stop: null };
  looting = run;
  const horse = steedHere() ? sp.steedCommands() : null;
  const halt = (): string | null => {
    if (run.stop) return run.stop;
    if (!connected) return 'not connected';
    if (encounter.active) return 'a fight';
    if (horse && steedWatch.behind && !steedHere()) return 'the horse was left behind';
    if (claudeBusy()) return 'Claude was given something else to do';
    // (automation only while he's at the keyboard: the game's rule. Claude's own limit, or ten minutes where that's off)
    const mins = settings.agent.presenceMinutes || 10;
    if ((agent?.idleMs ?? 0) > mins * 60_000) return `nothing touched in ScottMud for ${mins} minutes, and Genesis doesn't allow automation to run unattended`;
    return null;
  };
  const go = async (id: string): Promise<boolean> => {
    if (mapper.current?.id === id) return true;
    if (!R[id] || !mapper.pathTo(id, true)) return false;
    travelTo(R[id], true);
    await waitFor(() => !!halt() || !walk.active || travelDest !== id, 20 * 60_000);
    if (walk.active && travelDest !== id) { run.stop ??= 'you sent Scar somewhere else'; return false; }
    if (halt()) { if (walk.active) walk.stop(); return false; }
    return waitFor(() => mapper.current?.id === id, 1800); // (a refusal may turn out to have worked: a moment more)
  };
  // (a reply that never comes, the link dropped mid-command, isn't waited for)
  const ask = (cmd: string) => Promise.race([act(cmd), new Promise<string>(res => window.setTimeout(() => res(''), 20_000))]);
  tell(`Loot run: gathering at ${area.name}, selling at ${roomTitle(shop)}, and back until nothing is left. Stop, Esc or any command of yours ends it.`);
  renderPad(); renderClaudeControl();
  let ended = 'it broke off', p: LootProgress | undefined;
  try {
    // his own things kept first: filling the saddlebag takes whatever isn't (his steel knife went in, 2026-12-29)
    if (sp.herbBox() && sp.looseHerbs().length) await stashHerbs(true);
    await checkInventory();
    const mine = (sp.data.carried ?? []).filter(c => /^(?:other|clothes)$/i.test(c.category) && !sp.isKept(c.name)).map(c => c.name);
    const loose: string[] = [];
    for (const n of mine) {
      if (halt()) break;
      const r = await itemCmd(ask, w => `keep ${w}`, oneOfItem(n));
      if (/\bSet keep protection on\b|\bAlready kept\b/i.test(r)) sp.setKept([n], true); else loose.push(n);
    }
    if (loose.length) tell(`Loot run: the game wouldn't keep ${loose.join(', ')}, so it may go into the saddlebag with the loot.`);
    const r = await lootRun({
      next: () => near(due)?.id ?? null, go, act: ask, halt,
      look: async () => {
        const id = mapper.current?.id;
        if (!id) return null;
        await waitFor(() => !!halt() || (roomSeen.id === id && roomSeen.read), 3000);
        const c = lastContents.get(id);
        const living = c?.living ?? [];
        if (!c || living.some(maybePlayer)) return null;
        const lies = c.parts.filter(x => { const d = counted(x).desc; return !living.includes(d) && !isSteed(d) && !isFixed(id, x) && !isLeftover(d); });
        return { corpses: lies.filter(x => /\bcorpses?\b/i.test(x)).reduce((n, x) => n + counted(x).n, 0), any: lies.length > 0 };
      },
      fill: horse?.fill ?? null, pack: sp.packCommands()?.fill ?? null,
      dropTorches: !(sp.data.carried ?? []).some(c => /\btorch/i.test(c.name)),
      done: id => { lootedAt.set(id, Date.now()); },
      loaded: () => !!(horse && sp.data.steedBag?.contents.some(c => !sp.isKept(c.name))),
      sell: async () => {
        if (!await go(shop.id)) return { cc: 0, stop: halt() ?? `couldn't get to ${roomTitle(shop)}` };
        const s = await sellHere(), cc = s.totalCc;
        if (s.packLeft || !s.ok) return { cc, stop: s.note ?? 'the sale didn\'t go through' };
        // (his coins banked each trip, as he does: their weight is loot he can't lift)
        const bank = cc ? nearestBank(shop.id) : null;
        if (bank) {
          if (!await go(bank.id)) return { cc, stop: halt() ?? 'couldn\'t get to the bank' };
          if (!/\bYou deposited\b/i.test(await ask('deposit coins'))) tell('Loot run: the bank didn\'t take his coins, so Scar carries them on.');
        }
        return { cc };
      },
      progress: x => { run.p = x; renderPad(); renderClaudeControl(); },
    });
    ended = r.ended; p = r;
  } catch (e) { ended = e instanceof Error ? e.message : String(e); p = run.p; }
  finally {
    looting = null; renderPad(); renderClaudeControl(); mapView?.draw();
    tell(`Loot run over: ${ended}. ${p ? `${p.things} thing${p.things === 1 ? '' : 's'} gathered, ${p.trips} trip${p.trips === 1 ? '' : 's'} to the shop, ${p.cc ? ccToWords(p.cc) : 'nothing'} made.` : ''}${sp.data.steedBag?.contents.length ? ' There\'s still loot in the saddlebag.' : ''}`);
  }
}
/** The rooms selected on the map, when there's more than one: a herb survey keeps to them. */
function surveyPicked(): Set<string> | null { return mapView && mapView.multi.size > 1 ? new Set(mapView.multi) : null; }
/** Create herb run (herbsurvey.ts): every room here never searched for herbs, searched once and marked. */
async function startHerbSurvey() {
  if (herbSurveying) { herbSurveying.stop = true; walk.stop(); tell('Create herb run: stopping.'); return; }
  if (!connected || !mapper.current || herbRun) return;
  if (claudePanel?.running && claudePanel.job) { tell('Create herb run: Claude is at work. Stop it first, or wait until it\'s done.'); return; }
  const run = herbSurveying = { stop: false, checked: 0, spots: 0 };
  const picked = surveyPicked();
  tell(`Create herb run: checking ${picked ? 'the rooms you selected' : 'the rooms here never searched'} for herbs, nearest first. Click it again to stop.`);
  renderPad();
  const halt = () => (run.stop ? 'you stopped it' : !connected ? 'not connected' : encounter.active ? 'a fight' : null);
  try {
    const r = await herbSurvey({
      nearest: want => { const cur = mapper.current; return cur && want(cur) ? { room: cur, path: [] } : mapper.nearest(want, 1, true)[0]; },
      walk: async to => {
        walk.start(to.path, '', false, true); // (no word for each room: the map shows where he's going)
        travelDest = to.room.id; mapView?.draw();
        await waitFor(() => !!halt() || !walk.active, 180_000);
        return mapper.current?.id === to.room.id ? 'there' : walk.stoppedOn >= 0 ? 'refused' : 'taken over';
      },
      search: async room => {
        handleInput('search here for herbs');
        await waitFor(() => !!halt() || herbSearch === null, 25_000);
        if (room.herbs?.spot === 'spot') await new Promise(res => setTimeout(res, 1500)); // (a find examined and put away)
      },
      halt, hereId: () => mapper.current?.id,
    }, mapper.current.zone, picked, x => { run.checked = x.checked; run.spots = x.spots.length; renderPad(); });
    tell(`Create herb run over (${r.ended}): ${r.checked} room${r.checked === 1 ? '' : 's'} checked, ${r.spots.length} herb spot${r.spots.length === 1 ? '' : 's'} found${r.possible.length ? `, ${r.possible.length} possible (nothing found yet)` : ''}${r.skipped.length ? `, ${r.skipped.length} passed over` : ''}.`);
  } finally { herbSurveying = null; renderPad(); }
}
/** The nearest herb spot for a component, from where he stands (the map's search walks every room): a few seconds. */
/** A spell's component counts as short while he has fewer than this many of it. */
/** The herbs he's short of for a spell, by what a find calls them ("frosty red berry"): herb → the spells. Kept a
 *  couple of seconds (the map asks for every room it draws). */
function wantedHerbs(): Map<string, string[]> {
  if (wantedCache && Date.now() - wantedCache.at < 2000) return wantedCache.map;
  const out = new Map<string, string[]>();
  if (supplies) {
    const info = supplies.data.herbInfo ?? {};
    const names = new Set<string>(Object.keys(info));
    for (const r of Object.values(mapper.data.rooms)) for (const n of Object.keys(r.herbs?.found ?? {})) names.add(n);
    for (const sp of Object.values(supplies.data.spells ?? {})) for (const c of sp.components) {
      if (spellStock(c).reduce((t, x) => t + x.count, 0) >= COMPONENT_LOW) continue;
      for (const n of names) if (isComponent(c, n, n.includes('#') ? n.split('#')[1] : herbTrueName(n))) { const l = out.get(n) ?? []; if (!l.includes(sp.name)) l.push(sp.name); out.set(n, l); }
    }
  }
  wantedCache = { at: Date.now(), map: out };
  return out;
}
/** Herbs found in this room that he's short of for a spell. */
function wantedHere(r: Room): string[] { return Object.keys(r.herbs?.found ?? {}).filter(n => wantedHerbs().has(n)); }
/**
 * His chance of finding a herb here with the next search (herbFindChance, mechanics.ts): his herbalism, his wisdom
 * and intelligence (the middle of what's known), and the room's count of searches since it last reset (none after
 * the reset wait). By the herb's difficulty, which isn't known: the room's herbs are picked at random.
 */
function herbOdds(r: Room): { count: number; at: (difficulty: number) => number } | null {
  const skill = skillLevel(supplies?.data.herbalismRank);
  if (skill === null || !supplies?.data.herbalismRank) return null;
  const mid = (b: { lo: number; hi: number } | null) => b && Number.isFinite(b.hi) ? (b.lo + b.hi) / 2 : b ? b.lo : 50;
  const wis = mid(statBounds('wisdom')), int = mid(statBounds('intelligence'));
  const h = r.herbs, fresh = !h?.lastAt || Date.now() - Date.parse(h.lastAt) >= mapper.herbWait();
  const count = fresh ? 0 : h?.count ?? 0;
  return { count, at: d => herbFindChance({ skill, wis, int, searched: count, difficulty: d }) };
}
/** The name to search for one herb by: its true name once identified, else what it looks like. */
function herbSearchName(found: string): string { return (herbTrueName(found) ?? found).toLowerCase(); }
/** A one-word command that turned out to search for herbs (the game's alias for it): known from then on. */
function learnHerbAlias(cmd: string) {
  const c = cmd.trim().toLowerCase();
  if (!supplies || /\s/.test(c) || c === 'search') return;
  const a = (supplies.data.herbSearchAliases ??= []);
  if (!a.includes(c)) { a.push(c); supplies.touch(); }
}
/** A herb just found: examined (for the Herbs panel), then into the qarraba if he has one. */
/**
 * A herb spot's line: the herb found, by its name once known, with its use in brackets and a coin when it's marked
 * sellable.
 */
function herbSpotCaption(name: string): string {
  // ("Herb spot: Attanar (Health)": its name, and its use as the Herbs panel groups it; an enhancing one by its stat)
  // (one of several that look so, not examined yet: only its look can be said)
  if (herbUnsure(name)) return `Herb spot: ${name[0].toUpperCase()}${name.slice(1)}`;
  const hi = herbInfoOf(name), told = herbToldOf(name), jar = jarOf(name);
  const known = hi?.identified ? hi : undefined;
  // (as the Herbs panel has it: what he said, then what using it showed, then what its description says)
  const k = measured(supplies?.data.herbUses?.[herbKey(name)] ?? [], herbLadders())?.kinds ?? [];
  const use = told?.use ?? (jar ? jarEffect(jar)?.use : undefined) ?? (k.some(x => x === 'poisoned' || x === 'harm' || x === 'mana-loss' || x === 'tire' || x === 'stat-loss') ? 'poison'
    : k.includes('heal') ? 'healing' : k.includes('rest') ? 'fatigue' : k.includes('mana') ? 'mana' : k.some(x => x === 'stat' || x === 'resist') ? 'enhancing' : known?.use);
  const stat = use === 'enhancing' ? herbStat(`${known?.why ?? ''} ${known?.text ?? ''}`) : null;
  const effect = stat ? stat[0].toUpperCase() + stat.slice(1) : use && use !== 'other' && use !== 'unknown' ? HERB_GROUPS.find(g => g.use === use)?.label : undefined;
  const label = known?.trueName ?? bracketName(name) ?? name;
  return `Herb spot: ${label[0].toUpperCase()}${label.slice(1)}${effect ? ` (${effect})` : ''}${isSellable(name) ? ' 💰' : ''}`;
}
function stashFoundHerb(name: string, roomId: string, tries = 0, fold?: ReturnType<Output['fold']>) {
  window.setTimeout(async () => {
    if (!supplies || !connected || REPLAY) return;
    if (herbBusy || encounter.active || walk.active || sizingUp) { if (tries < 20) stashFoundHerb(name, roomId, tries + 1, fold); return; }
    herbBusy = true; renderHerbs();
    const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res, false, fold));
    let which = name; // (which of the herbs that look so, once the examine has said)
    try {
      which = herbFromExamine('', await itemCmd(step, w => `exa ${w}`, name), name) ?? name;
      // (the spot remembers the herb, not just the look: "Tyelka", not whichever mushroom was known first)
      if (which !== name && herbUnsure(name, which)) { herbInHand.set(name, which); mapper.herbNamed(roomId, name, which); mapView?.draw(); renderPad(); }
      fold?.title(herbSpotCaption(herbUnsure(name) ? which : name)); // (what the examine said of it, now)
      if (supplies.herbBox() && !inHerbShop()) {
        await step(`open ${hbw()}`);
        const put = await putHerbsIn(step, () => itemCmd(step, w => `put ${w} in ${hbw()}`, name));
        await step(`close ${hbw()}`);
        if (!/^\s*(?:>\s*)*You put\b/im.test(put)) tell(`Couldn't put the ${name} in the ${hbw()}: ${put.split('\n')[0].replace(/^(?:>\s*)+/, '')}`);
      }
    } finally {
      herbBusy = false;
      if (supplies.herbBox()) await relist(step); // (in the herb spot's fold too, not a Checking Qarraba of its own)
      herbInHand.delete(name);
      renderHerbs();
      flashHerb(which);
    }
  }, tries ? 5000 : 800);
}
/**
 * A panel's rows put in, unless they're the same as what's there: rebuilt rows lose the pointer's hover, so a
 * tooltip waiting to open never would (the Herbs panel was drawn again every few seconds in play).
 */
function replaceIfChanged(box: HTMLElement, rows: HTMLElement[]) {
  tipsFrom(rows);
  const now = [...box.children] as HTMLElement[];
  if (now.length === rows.length && now.every((e, i) => e.outerHTML === rows[i].outerHTML)) return;
  box.replaceChildren(...rows);
  if (!panelTip.hidden) tipShow(); // (the row under the pointer was drawn again: its tooltip stays, from the new one)
}
// ---- the Herbs and Spell Components panels' own tooltip. The browser's (a title) belongs to the element under the
// pointer and closes when that element is drawn again, which these panels are as his things change, and doesn't open
// on a row disabled while a herb is being used; this one follows whatever row is under the pointer.
const TIP_AREA = '#herbs-body [data-tip], #spells-body [data-tip], #spell-bar [data-tip], #skill-grid [data-tip], #attack-panel [data-tip], #panel-buttons [data-tip]';
const panelTip = (() => { const d = document.createElement('div'); d.id = 'panel-tip'; d.hidden = true; document.body.append(d); return d; })();
let tipAt = { x: 0, y: 0 }, tipT = 0;
/** A row's title (and its parts') moved into data-tip, for the panels' own tooltip. */
function tipsFrom(rows: HTMLElement[]) {
  for (const r of rows) for (const e of [r, ...r.querySelectorAll<HTMLElement>('[title]')]) if (e.title) { e.dataset.tip = e.title; e.removeAttribute('title'); }
}
function tipShow() {
  const e = document.elementFromPoint(tipAt.x, tipAt.y)?.closest<HTMLElement>(TIP_AREA);
  if (!e?.dataset.tip) { panelTip.hidden = true; return; }
  if (panelTip.textContent !== e.dataset.tip) panelTip.textContent = e.dataset.tip;
  panelTip.hidden = false;
  const w = panelTip.offsetWidth, h = panelTip.offsetHeight;
  panelTip.style.left = `${Math.max(8, Math.min(tipAt.x + 14, window.innerWidth - w - 8))}px`;
  panelTip.style.top = `${tipAt.y + 18 + h > window.innerHeight - 8 ? Math.max(8, tipAt.y - h - 10) : tipAt.y + 18}px`;
}
document.addEventListener('mousemove', ev => {
  tipAt = { x: ev.clientX, y: ev.clientY };
  const e = (ev.target as Element | null)?.closest?.(TIP_AREA);
  window.clearTimeout(tipT);
  if (!e) { panelTip.hidden = true; return; }
  if (!panelTip.hidden) tipShow(); else tipT = window.setTimeout(tipShow, 450);
});
document.addEventListener('wheel', () => { panelTip.hidden = true; }, { passive: true, capture: true });
document.addEventListener('mousedown', () => { window.clearTimeout(tipT); panelTip.hidden = true; }, true);
/**
 * A herb just put away: its row (in Herbs, or under its spell in Spell Components) scrolled into view if it's out
 * of sight, and lit yellow, fading over a second.
 */
// (the panels are drawn afresh whenever his things change, often right after: the flash's start is kept here, and a row
// drawn again carries on with it from where it had got to)
const herbFlashAt = new Map<string, number>();
const HERB_FLASH_MS = 3000;
/** On a freshly drawn row: the flash, if its herb's is still going. */
function herbFlashOn(row: HTMLElement, keys: string[]) {
  const at = Math.max(...keys.map(k => herbFlashAt.get(k) ?? 0)), gone = Date.now() - at;
  if (gone < 0 || gone >= HERB_FLASH_MS) return;
  // (one marked sellable flashes gold, with its coin: something to sell just came in)
  const cls = keys.some(isSellable) ? 'herb-flash-sell' : 'herb-flash';
  row.classList.add(cls); row.style.animationDelay = `-${gone}ms`;
  row.addEventListener('animationend', () => { row.classList.remove(cls); row.style.animationDelay = ''; }, { once: true });
}
function flashHerb(name: string) {
  // (the one herb: of several that look alike, the row of the one it is. All of them only when nothing says which)
  const key = herbKey(name), full = name.trim().toLowerCase();
  const stock = [...new Set([...herbStock(), ...(supplies?.looseHerbs() ?? [])].map(h => h.name.trim().toLowerCase()).filter(n => herbKey(n) === key))];
  const which = stock.includes(full) ? [full] : stock.length ? stock : [full];
  // (a sellable one is said so on its herb spot line: no line of its own)
  const finds = () => [...document.querySelectorAll<HTMLElement>('#herbs-body .herb-row')].filter(e => which.includes(e.dataset.which ?? ''));
  const find = () => finds()[0];
  // (marked as just put away first, and drawn again: a folded category shows only such a row, so it wasn't there yet)
  for (const w of which) herbFlashAt.set(w, Date.now());
  renderHerbs();
  // (the card folded shut: its header flashes instead, gold for a sellable herb; it stays folded, as he left it)
  const card = document.getElementById('herbs-card'), head = document.getElementById('herbs-head');
  if (card?.classList.contains('folded') && head) {
    const cls = isSellable(name) ? 'herb-flash-sell' : 'herb-flash';
    head.classList.remove('herb-flash', 'herb-flash-sell'); void head.offsetWidth; head.classList.add(cls);
    head.addEventListener('animationend', () => head.classList.remove(cls), { once: true });
    return;
  }
  const row = find();
  if (!row) return;
  // (out of sight in its panel, or the panel out of sight in the column: scrolled to first, the flash once it's there)
  const r = row.getBoundingClientRect();
  let hidden = false;
  for (let p = row.parentElement; p; p = p.parentElement) {
    if (p.scrollHeight <= p.clientHeight + 1) continue;
    const b = p.getBoundingClientRect();
    if (r.top < b.top || r.bottom > b.bottom) hidden = true;
  }
  if (hidden) row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  window.setTimeout(() => {
    for (const w of which) herbFlashAt.set(w, Date.now());
    for (const r of finds()) { r.classList.remove('herb-flash'); void r.offsetWidth; herbFlashOn(r, [r.dataset.which!]); } // (it may have been drawn again while scrolling)
  }, hidden ? 450 : 0);
}
// ---- someone who names herbs shown to them (a herb store's keeper: "If you wish assistance with an herb, you can
// show it to me." … "says: Ahhh yes, I know of this... it is known as yarrow", then its description). Not mudlib: as
// seen in Scar's logs (2026-12-19). The room is remembered; there, a herb's menu has Identify.
let herbShown: { who: string; key?: string; at: number; name?: string; text?: string; speaker?: string; done?: (r: { name?: string; text?: string; said: string[] }) => void; said: string[] } | null = null;
/** "show <herb> to <who>" / "give <herb> to <who>", typed or ScottMud's: who it was, for knowing the room has them. */
function herbShowCommand(cmd: string) {
  const m = /^\s*(?:show|give)\s+(.+?)\s+to\s+(\w+)\s*$/i.exec(cmd);
  if (m && (!herbShown || !herbShown.done)) herbShown = { who: m[2].toLowerCase(), at: Date.now(), said: [] };
}
function herbIdentifyLine(raw: string) {
  const p = herbShown;
  if (!p || Date.now() - p.at > 8000) { if (p?.done) { const d = p.done; herbShown = null; d({ name: p.name, text: p.text, said: p.said }); } else herbShown = null; return; }
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  const say = /^(.+?) says: (.+)$/.exec(l);
  if (!say) return;
  const room = mapper.current;
  if (/If you wish assistance with an herb, you can show it to me/i.test(say[2]) || /I know of this/i.test(say[2])) {
    if (room && mapper.learn(room, 'herbNamer', p.who, 'Named a herb shown there')) tell(`Herbs can be identified here: show one to the ${p.who} (right-click a herb in Herbs: Identify).`);
  }
  if (p.speaker && say[1] !== p.speaker) return;
  p.said.push(say[2]);
  const known = /I know of this\W*(?:it is|it's) known as (?:an? |the )?(.+?)\W*$/i.exec(say[2]);
  if (known) { p.speaker = say[1]; p.name = known[1].toLowerCase(); return; }
  // (the other herbalist's way: its name and its description in one breath, "Oh! That is known as nightshade. This
  // is a small looking mushroom. … poisonous in the extreme.")
  const oneLine = /\bThat is known as (?:an? |the )?([^.!]+?)[.!]\s*(.*)$/i.exec(say[2]);
  if (oneLine) {
    p.speaker = say[1]; p.name = oneLine[1].trim().toLowerCase();
    if (oneLine[2].trim()) { p.text = oneLine[2].replace(/\\n/g, ' ').trim(); if (p.done) { const d = p.done; herbShown = null; d({ name: p.name, text: p.text, said: p.said }); } }
    return;
  }
  if (p.name && !p.text) { p.text = say[2]; if (p.done) { const d = p.done; herbShown = null; d({ name: p.name, text: p.text, said: p.said }); } }
}
/**
 * Identify: out of the qarraba (if it's in it), shown to whoever here names herbs, what they say kept as the herb's
 * true name and description, and back into the qarraba.
 */
/** Whether herbs can be sold here: a room known for it (its herbalist listed his wares, or one was sold), or one where
 *  someone names herbs, or someone here called a herbalist. */
function herbBuyerHere(): boolean {
  const r = mapper.current;
  if (!r) return false;
  const k = known(r, 'herbs'); if (k !== undefined) return k;
  return !!(textOf(r, 'herbNamer') || /\bherb/i.test(r.name ?? '') || (lastContents.get(r.id)?.living ?? []).some(c => /\bherbalist\b/i.test(c)));
}
/** The room is a herb shop: its keeper lists herbs for sale. */
function herbShopLine(raw: string) {
  const l = raw.replace(/^(?:>\s*)+/, '').trim();
  if (!/^The herbalist says: I have:/i.test(l)) return;
  const r = mapper.current;
  if (mapper.learn(r, 'herbs', true, l)) refreshPlaces();
}
/** How many he has of an herb, and where: the qarraba's stack, else the loose ones. */
function herbStack(rawName: string): { count: number; loose: boolean } {
  const inBox = (herbStock()).find(h => h.name === rawName);
  if (inBox) return { count: inBox.count, loose: false };
  const l = supplies?.looseHerbs().find(h => h.name === rawName);
  return { count: l?.count ?? 1, loose: true };
}
/**
 * Sell a whole stack of an herb to the herbalist here: out of the qarraba (lib/shop.c sells only what's in his own
 * inventory, FIND_STR_IN_OBJECT), "sell <all of them>", and whatever wasn't bought back into the qarraba. Herb shops
 * are domain code, not in the mudlib: their answer is shown as it comes.
 */
/** A count as the game words it ("four", "12"), or undefined. */
async function sellHerbs(rawName: string) { await sellHerbStacks([rawName]); }
/** The Herbs/Components header: where someone names herbs, one click shows them every unidentified herb. */
function renderIdentifyButton() {
  shopView?.sellState(); // (the shop's Sell all: herbs marked, sold or being sold)
  const head = document.getElementById('herbs-head');
  if (!head) return;
  let idb = document.getElementById('herbs-identify') as HTMLButtonElement | null;
  if (!idb) { idb = document.createElement('button'); idb.id = 'herbs-identify'; idb.type = 'button'; idb.className = 'herbs-sell herbs-identify can-sell'; idb.onclick = ev => { ev.stopPropagation(); void identifyAllHerbs(); }; head.append(idb); }
  const unid = unidentifiedHerbs(), who = textOf(mapper.current, 'herbNamer');
  idb.hidden = !who || !unid.length;
  idb.textContent = `🔎 Identify ${unid.length}`;
  idb.disabled = herbBusy || !connected;
  idb.title = `Show the ${who ?? 'herbalist'} every unidentified herb, one after another: ${unid.map(h => herbKey(h.name)).join(', ')}.`;
}
/** The herbs he holds that aren't identified: not named by the qarraba (its brackets) nor by an herbalist. */
function unidentifiedHerbs(): { name: string; loose: boolean }[] {
  const sp = supplies;
  if (!sp) return [];
  const info = sp.data.herbInfo ?? {};
  const not = (n: string) => !bracketName(n) && !info[herbInfoKey(n)]?.identified;
  const inBox = (herbStock()).filter(h => (!h.type || /^herbs?$/i.test(h.type)) && not(h.name)).map(h => ({ name: h.name, loose: false }));
  return [...inBox, ...sp.looseHerbs().filter(h => not(h.name)).map(h => ({ name: h.name, loose: true }))];
}
/** Every unidentified herb shown to whoever names herbs here, one after another. */
async function identifyAllHerbs() {
  const todo = unidentifiedHerbs();
  if (!todo.length || !textOf(mapper.current, 'herbNamer')) return;
  tell(`Identifying ${todo.length} herb${todo.length === 1 ? '' : 's'}: ${todo.map(h => herbKey(h.name)).join(', ')}.`);
  for (const h of todo) {
    if (!connected || !textOf(mapper.current, 'herbNamer')) break;
    await identifyHerb(h.name, h.loose);
  }
  renderIdentifyButton();
}
/** An herb's price, short: "4g 2s", "11c". */
function priceShort(cc: number): string {
  const out: string[] = [];
  let left = Math.round(cc);
  for (const [v, u] of [[1728, 'p'], [144, 'g'], [12, 's'], [1, 'c']] as const) { const k = Math.floor(left / v); left -= k * v; if (k) out.push(`${k}${u}`); if (out.length === 2) break; }
  return out.join(' ') || '<1c';
}
/** What an herb fetched last at an herbalist, for one, or undefined. */
function herbPrice(name: string) {
  const all = supplies?.data.herbPrices, key = herbKey(name);
  if (!all || all[key]) return all?.[key];
  // (the herb jar's table cuts a name off at 32 letters, "handful of small dark green leav": the one herb it begins)
  if (key.length < 31 || key.length > 32) return undefined;
  const whole = Object.keys(all).filter(k => k.length > key.length && k.startsWith(key));
  return whole.length === 1 ? all[whole[0]] : undefined;
}
/** Whether he marked this herb sellable. */
function isSellable(name: string): boolean { return !!supplies?.data.herbSellable?.includes(herbKey(name)); }
/** The herbs he marked sellable that he has now, in the qarraba or loose. */
function sellableStacks(): string[] {
  const sp = supplies;
  if (!sp) return [];
  const inBox = (herbStock()).filter(h => (!h.type || /^herbs?$/i.test(h.type)) && isSellable(h.name)).map(h => h.name);
  return [...new Set([...inBox, ...sp.looseHerbs().filter(h => isSellable(h.name)).map(h => h.name)])];
}
/** Mark an herb sellable, or not. */
function toggleSellable(rawName: string) {
  const sp = supplies;
  if (!sp) return;
  const key = herbKey(rawName), list = sp.data.herbSellable ??= [];
  if (list.includes(key)) sp.data.herbSellable = list.filter(k => k !== key); else list.push(key);
  sp.touch(); renderHerbs();
  tell(isSellable(rawName) ? `The ${key} is marked sellable: sold with the rest where herbs are bought.` : `The ${key} is no longer marked sellable.`);
}
/** Sell these stacks, one after another, in one go (the qarraba opened once, listed once at the end). */
async function sellHerbStacks(names: string[]) {
  const sp = supplies;
  if (!sp || !connected) { tell('Not connected.'); return; }
  if (herbBusy || !names.length) return;
  herbBusy = true; renderHerbs();
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  let opened = false;
  try {
    for (const n of names) { const o = await sellOneStack(step, n, opened); opened ||= o; }
    if (opened) { await step(`close ${hbw()}`); window.clearTimeout(qlistTimer); await relist(step); }
  } finally {
    herbBusy = false; renderHerbs();
  }
}
/** One stack sold: taken out of the qarraba (opened if it isn't yet), sold, the rest put back. Returns whether the
 *  qarraba is open now. */
async function sellOneStack(step: (cmd: string) => Promise<string>, rawName: string, open: boolean): Promise<boolean> {
  const sp = supplies!;
  const { count, loose } = herbStack(rawName);
  const key = herbKey(rawName);
  const first = (t: string) => t.split('\n').map(x => x.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean).slice(0, 3).join(' ');
  {
    let n = count;
    if (!loose) {
      if (!open) { await step(`open ${hbw()}`); open = true; }
      const t = await takeHerbs(step, rawName, count);
      if (!t.ok) { tell(`Couldn't take the ${key} out of the ${hbw()}: ${first(t.reply) || 'no reply'}`); return open; }
      n = t.n;
    }
    // (only this herb is sold: by its true name, else its noun if nothing else in his hands answers to it, else by ordinal)
    const r = await herbCmd(step, w => `sell ${w}`, rawName, n);
    const sale = readHerbSale(r, count), sold = sale.sold, k = sale.count, soldAll = sale.all;
    tell(sold ? `Sold the ${key}: ${first(r)}` : `The ${key} didn't sell: ${first(r) || 'no reply'}`);
    if (sold && mapper.learn(mapper.current, 'herbs', true, 'Scar sold herbs here')) refreshPlaces();
    // (what wasn't bought goes back; when the shop took them all ("You sold four bits of strange moss.") there is
    // nothing to put back, and trying each wording of it only draws "Put what?")
    // (what one fetched: "You got 16 gold and 8 silver coins." for "four bits of strange moss")
    if (sold && sale.cc && k) { (sp.data.herbPrices ??= {})[key] = { each: sale.cc / k, n: k, at: new Date().toISOString() }; sp.touch(); }
    // (gone from the panel as soon as the shop says so, not when the qarraba is next listed)
    if (soldAll) {
      const box = sp.data.containers?.[HERB_KEY];
      if (!loose && box) box.contents = box.contents.filter(h => h.name !== rawName);
      if (loose) sp.data.carried = (sp.data.carried ?? []).filter(c => c.name !== rawName);
      sp.touch(); renderHerbs(); // (still busy: the qarraba is closed and listed at the end)
    }
    if (!loose && !soldAll) await putHerbsIn(step, () => herbCmd(step, w => `put ${w} in ${hbw()}`, rawName, Math.max(1, n - (k ?? 0))));
  }
  return open;
}
async function identifyHerb(rawName: string, loose: boolean) {
  const sp = supplies, who = textOf(mapper.current, 'herbNamer');
  if (!sp || !connected || !who) { tell(connected ? 'No one here names herbs.' : 'Not connected.'); return; }
  if (herbBusy) return;
  herbBusy = true; renderHerbs();
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  let key = herbKey(rawName);
  // (what the game handed over, by its reply: a shorter word can take another herb ("root": the red flameroot for the
  // tiny black root, Scar's identify of 2026-12-20, filed under the wrong herb); what's said is kept for that one)
  const gotKey = (reply: string, re: RegExp) => { const m = re.exec(reply.replace(/\s*\n\s*/g, ' ')); return m ? herbKey(m[1].replace(/^(?:an?|the|your)\s+/i, '')) : undefined; };
  try {
    if (!loose) {
      await step(`open ${hbw()}`);
      const t = await takeHerbs(step, rawName), g = t.reply;
      await step(`close ${hbw()}`);
      if (!t.ok) { tell(`Couldn't take the ${key} out of the ${hbw()}: ${g.split('\n')[0].replace(/^(?:>\s*)+/, '') || 'no reply'}`); return; }
    }
    // (what they say comes as lines after the show's own reply: waited for, up to a few seconds)
    const told = new Promise<{ name?: string; text?: string; said: string[] }>(res => { herbShown = { who, at: Date.now(), said: [], done: res }; window.setTimeout(() => { if (herbShown?.done === res) { const p = herbShown; herbShown = null; res({ name: p.name, text: p.text, said: p.said }); } }, 8000); });
    const shown = await herbCmd(step, w => `show ${w} to ${who}`, rawName);
    { const k = gotKey(shown, /You show (.+?) to\b/i); if (k && k !== key) { tell(`(it was the ${k} that was shown, not the ${key})`); key = k; } }
    const r = await told;
    if (r.name) {
      const text = r.text ?? '';
      const read = readHerb(text || `This is ${r.name}.`, r.name);
      const ik = herbInfoKey(key, r.name), was = sp.data.herbInfo?.[ik];
      (sp.data.herbInfo ??= {})[ik] = { ...read, text: text || was?.text || '', identified: true, trueName: r.name, rev: sp.data.herbalismRev ?? 0, at: new Date().toISOString(), told: who };
      sp.touch();
      tell(`Identified: the ${key} is ${/^[aeiou]/.test(r.name) ? 'an' : 'a'} ${r.name}${read.why ? ` — "${read.why}"` : ''}.`);
      herbFlashAt.set(rawName.trim().toLowerCase(), Date.now());
    } else tell(`The ${who} didn't name the ${key}${r.said.length ? `: "${r.said.join(' ')}"` : '.'}`);
  } finally {
    if (!loose) { await step(`open ${hbw()}`); await putHerbsIn(step, () => herbCmd(step, w => `put ${w} in ${hbw()}`, rawName)); await step(`close ${hbw()}`); }
    herbBusy = false;
    if (sp.herbBox()) await relist(step);
    renderHerbs();
  }
}
// ---- testing a stat herb: meditate (lib/guild_support.c prints each stat's step and fifth from query_stat, which
// counts a herb's raise: std/living/stats.c), use the herb, meditate again, compare.
// (kept over a reload: a meditation just after one mustn't be taken for his stats either)
let statRaisedUntil = Number(localStorage.getItem('statRaisedUntil') ?? 0);
/**
 * Stats raised (or lowered) for now by a herb: each 1–3 points, its own (lib/herb_support.c do_tmp_stat: random(3)+1,
 * whatever the herb or his stat), ending at most 10 minutes on (F_TMP_STAT_MAX_TIME 30 × 20 s), maybe sooner: the game
 * doesn't say when. Drawn on the Stats panel's bars past what he has. Kept over a reload.
 */
let statRaises: { stat: StatKey; at: number; sign: 1 | -1; herb?: string; lo?: number; hi?: number; crossed?: number }[] = (() => { try { return (JSON.parse(localStorage.getItem('statRaises') ?? '[]') as typeof statRaises).filter(x => Date.now() - x.at < 10 * 60_000); } catch { return []; } })();
/**
 * GMCP's stat words with a herb's raise taken out (Char.Status gives query_stat's word: std/player/getmsg_sec.c). A
 * raise that lifts a stat into the next word isn't growth: his own word is kept, and the raise marked; the word
 * falling back is that raise ending, which the game doesn't otherwise say (std/living/stats.c expire_tmp_stat).
 */
function ownStatus(data: unknown): unknown {
  if (!data || typeof data !== 'object' || !stats) return data;
  const d = { ...(data as Record<string, unknown>) };
  for (const s of STAT_KEYS) {
    const w = d[s], own = stats.data.stats[s];
    if (typeof w !== 'string' || !own) continue;
    const lvl = LADDERS[s].indexOf(w.trim().toLowerCase().replace(/[-\s]+/g, ' '));
    if (lvl < 0) continue;
    const ups = statRaises.filter(x => x.stat === s && x.sign > 0);
    if (lvl > own.level && ups.length) { for (const x of ups) x.crossed ??= own.level; d[s] = LADDERS[s][own.level]; keepStatRaises(); continue; }
    const crossed = ups.filter(x => x.crossed !== undefined);
    if (lvl <= own.level && crossed.length) {
      // (the word fell back: the oldest raise that lifted it is over; timed if it was the only one on)
      const x = crossed.sort((a, b) => a.at - b.at)[0];
      if (x.herb && ups.length === 1 && supplies) { const t = Math.round((Date.now() - x.at) / 1000); ((supplies.data.herbDurations ??= {})[x.herb] ??= []).push({ at: new Date().toISOString(), lo: t - 1, hi: t + 1, how: 'word' }); supplies.touch(); tell(`The ${x.herb}'s raise of ${s} ended (its word fell back), after ${Math.floor(t / 60)} min ${t % 60} s.`); }
      statRaises.splice(statRaises.indexOf(x), 1); keepStatRaises();
    }
  }
  return d;
}
/** How long a herb's raises have lasted, in a line: from its timings. */
function herbLasts(key: string): { text: string; most: number } | null {
  const ds = supplies?.data.herbDurations?.[key];
  if (!ds?.length) return null;
  const mm = (t: number) => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, '0')}`;
  const lo = Math.min(...ds.map(d => d.lo)), hi = Math.max(...ds.map(d => d.hi));
  return { text: `lasted ${mm(lo)} to ${mm(hi)} (min:s), ${ds.length} timed`, most: hi };
}
// ---- herbs' effects on him now, as icons beside the spells' under his bars (effectIcons).
// A stat raise: 1–3 points for (strength/2 + random(strength)) intervals of 20 s, at most 30 (lib/herb_support.c
// do_tmp_stat; sys/formulas.h F_TMP_STAT_MAX_TIME, F_INTERVAL_BETWEEN_HP_HEALING): 10 min at the very most, and the game
// says nothing when it ends (its stat word falling back shows it, where it had crossed one: ownStatus).
// A resistance: 5 × (40 − strength/2) + 5 × random(strength) s, strength at most 40 (lib/herb_support.c
// add_resistance): 100 to 295 s, ended by "You feel less resistant." (std/resistance.c stop_res).
const STAT_RAISE_MAX_MS = 30 * 20_000, RESIST_MAX_MS = 295_000;
const STAT_ICON: Record<string, string> = { strength: '💪', dexterity: '🤸', constitution: '❤️', intelligence: '🧠', wisdom: '🦉', discipline: '🎖️' };
const RESIST_ICON: Record<string, string> = { acid: '🧪', air: '🌬️', cold: '❄️', death: '💀', earth: '⛰️', electricity: '⚡', fire: '🔥', illusion: '🎭', life: '🌱', magic: '✨', poison: '☠️', water: '💧', something: '🛡️' };
/** Herb resistances on now: each use that gave one, not ended, within the longest one can last. */
function herbResists(): { herb: string; type: string; at: number }[] {
  const out: { herb: string; type: string; at: number }[] = [];
  for (const [herb, uses] of Object.entries(supplies?.data.herbUses ?? {})) for (const u of uses) {
    const at = Date.parse(u.at);
    if (u.resistEnded || Date.now() - at > RESIST_MAX_MS) continue;
    for (const e of u.effects) if (e.kind === 'resist') out.push({ herb, type: e.detail ?? 'something', at });
  }
  return out.sort((a, b) => a.at - b.at);
}
/** Whether any herb's effect is on (the icons are redrawn while one is). */
function herbEffectsOn(): boolean { try { return statRaises.some(x => Date.now() - x.at < STAT_RAISE_MAX_MS) || herbResists().length > 0 || herbHeals().length > 0; } catch { return false; } }
// A heal over time from a herb (skunk berries: what the player was told on 2026-12-20, filed in herbTold as "heals over
// time"). A domain's herb, not the mudlib's (lib/herb_support.c heals at once): how long it lasts is from the logs. Its
// side effects ("How rude, farting!", "Excuse yourself! You burp rudely.") came for 4.4–4.6 and 4.0–5.6 min after he ate
// them (2026-12-20, 19:40 and 19:57: the last of them between two room changes the GMCP log timed), and then stopped.
// So it's shown for 5 min, held on while its side effects keep coming.
const HOT_MS = 5 * 60_000, HOT_SIGN = /^(?:How rude, farting!|Excuse yourself! You burp rudely\.)/;
let hotSignAt = 0;
function hotSignLine(raw: string) {
  if (!HOT_SIGN.test(raw.replace(/^(?:>\s*)+/, '').trim())) return;
  hotSignAt = Date.now();
  if (herbHeals().length) renderMapHealth();
}
/** The herbs whose healing over time is on now: each eaten within HOT_MS (or with its side effects still coming). */
function herbHeals(): { herb: string; at: number; until: number }[] {
  const out: { herb: string; at: number; until: number }[] = [];
  for (const [herb, told] of Object.entries(supplies?.data.herbTold ?? {})) {
    if (told.use !== 'healing' || !/over time/i.test(told.text ?? '')) continue;
    const u = (supplies?.data.herbUses?.[herb] ?? []).at(-1);
    if (!u) continue;
    const at = Date.parse(u.at);
    const until = Math.max(at + HOT_MS, hotSignAt > at ? hotSignAt + 60_000 : 0);
    if (Date.now() < until) out.push({ herb, at, until });
  }
  return out;
}
/** The icons: a stat raised (or lowered) for now, a resistance; the ring is the most it can have left. */
function herbEffectIcons(): HTMLElement[] {
  const out: HTMLElement[] = [];
  const mins = (ms: number) => (ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);
  const herbName = (k: string) => { const t = supplies?.data.herbInfo?.[k]?.trueName; return t && t.toLowerCase() !== k ? `${t} (${k})` : k; };
  const icon = (glyph: string, left: number, cls: string, tip: string) => {
    const el = document.createElement('div'); el.className = `effect-icon herb-effect ${cls}`;
    el.style.setProperty('--left', String(Math.max(0, Math.min(1, left))));
    const ic = document.createElement('span'); ic.textContent = glyph; el.append(ic);
    el.title = tip;
    return el;
  };
  for (const x of statRaises) {
    const age = Date.now() - x.at;
    if (age >= STAT_RAISE_MAX_MS) continue;
    const by = x.lo !== undefined ? (x.hi !== undefined && x.hi > x.lo ? `${x.lo}–${x.hi}` : `${x.lo}`) : '1–3';
    out.push(icon(STAT_ICON[x.stat] ?? '🌿', 1 - age / STAT_RAISE_MAX_MS, x.sign > 0 ? 'up' : 'down', [
      `${x.stat[0].toUpperCase()}${x.stat.slice(1)} ${x.sign > 0 ? 'raised' : 'lowered'} by ${by} point${by === '1' ? '' : 's'}${x.herb ? `: ${herbName(x.herb)}` : ''}`,
      `Taken ${mins(age)} ago. It lasts as long as the herb's strength makes it, at most 10 min (lib/herb_support.c do_tmp_stat); the game doesn't say when it ends: at most ${mins(STAT_RAISE_MAX_MS - age)} left.`,
      x.lo !== undefined ? 'By how much: measured by meditating before and after.' : 'By how much isn\'t known: the game raises it 1 to 3.',
    ].join('\n')));
  }
  for (const h of herbHeals()) {
    const age = Date.now() - h.at, left = h.until - Date.now();
    out.push(icon('❤️‍🩹', left / HOT_MS, 'heal', [
      `Healing over time: ${herbName(h.herb)}`,
      `Eaten ${mins(age)} ago. Its side effects (farting, burping) have lasted about 4 to 5½ min after eating, timed twice: about ${mins(left)} left${hotSignAt > h.at ? `, the last of them ${mins(Date.now() - hotSignAt)} ago` : ''}.`,
    ].join('\n')));
  }
  for (const r of herbResists()) {
    const age = Date.now() - r.at;
    out.push(icon(RESIST_ICON[r.type] ?? '🛡️', 1 - age / RESIST_MAX_MS, 'resist', [
      `Resisting ${r.type === 'something' ? 'something (the game didn\'t say what)' : r.type}: ${herbName(r.herb)}`,
      `Taken ${mins(age)} ago. A herb's resistance lasts 100 s to just under 5 min by its strength (lib/herb_support.c add_resistance): at most ${mins(RESIST_MAX_MS - age)} left. "You feel less resistant." ends it.`,
    ].join('\n')));
  }
  return out;
}
function keepStatRaises() { statRaises = statRaises.filter(x => Date.now() - x.at < 10 * 60_000); localStorage.setItem('statRaises', JSON.stringify(statRaises)); renderStats(); renderMapHealth(); }
window.setInterval(() => { if (statRaises.length) keepStatRaises(); }, 20_000);
let statTestSaid: string[] | null = null;
let statLineSeen: { line: string; at: number } | null = null;
/** Meditating works here: "meditate"'s reply (lib/guild_support.c gs_meditate) seen in this room. */
function meditateLine(raw: string) {
  const r = mapper.current;
  if (r && !yes(r, 'meditate') && /You find yourself able to <set> your different preferences/.test(raw)) mapper.learn(r, 'meditate', true, '"meditate" worked here');
}
/** Learnt, else guessed from the room's name (an adventurers' guild): a guess that's wrong is unlearnt by the test. */
const canMeditate = (r: Room | null | undefined) => !!r && (known(r, 'meditate') ?? /\badventurers?'?s? guild\b/i.test(r.name));
/** The stat a herb raises: as seen when he used it, else as its description says. */
function statHerb(rawName: string): string | null {
  const key = herbKey(rawName);
  const seen = (supplies?.data.herbUses?.[key] ?? []).flatMap(u => u.effects).find(e => e.kind === 'stat' || e.kind === 'stat-loss');
  if (seen) return seen.detail ?? 'a stat';
  const i = herbInfoOf(rawName);
  return i?.identified ? herbStat(i.text) : null;
}
const readingWords = (s: StatKey, r: { level: number; fifth?: number }) => r.fifth === undefined ? LADDERS[s][r.level] : `${ADVANCE[r.fifth]} ${LADDERS[s][r.level + 1]}`;
/** A herb's stat tests, in a line: what showed. */
function statTestsText(key: string): string | null {
  const ts = supplies?.data.herbStatTests?.[key];
  if (!ts?.length) return null;
  return ts.slice(-4).map(t => `${t.at.slice(0, 10)}: ${t.moved.length ? t.moved.map(m => `${m.stat} ${m.lo === m.hi ? `+${m.lo}` : `+${Math.max(m.lo, 0)} to +${m.hi}`} (${m.from} → ${m.to})`).join(', ') : `nothing moved a fifth${t.said.length ? ` (it said "${t.said.join(' ')}")` : ''}`}`).join('\n');
}
/**
 * How long a raise lasts: meditate every 20 s (a raise ends on a 20 s beat: F_INTERVAL_BETWEEN_HP_HEALING) until the
 * stat reads as it did before the herb, at most 11 min. Stops if he leaves the room, or another raise of it comes.
 */
let statWatching = false;
async function timeStatRaise(key: string, stat: StatKey, own: { level: number; fifth?: number }) {
  const room = mapper.current?.id, raise = [...statRaises].reverse().find(x => x.stat === stat && x.sign > 0);
  if (!raise || statWatching) return;
  statWatching = true;
  tell(`Timing the ${key}'s raise: meditating every 20 s until ${stat} reads as before (moving away stops it).`);
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  let last = Date.now();
  try {
    while (Date.now() - raise.at < 11 * 60_000) {
      await new Promise(r => window.setTimeout(r, 20_000));
      if (!connected || mapper.current?.id !== room) { tell(`Stopped timing the ${key} (${connected ? 'he left the room' : 'disconnected'}).`); return; }
      if (!statRaises.includes(raise)) return; // (ended by its word falling back: timed there)
      if (statRaises.some(x => x.stat === stat && x.sign > 0 && x !== raise)) { tell(`Stopped timing the ${key}: another raise of ${stat} came.`); return; }
      const r = await step('meditate'), now = Date.now(), read = readMeditation(r)[stat];
      if (read) await step('rise');
      else { tell(`Stopped timing the ${key}: couldn't meditate.`); return; }
      if (read.level < own.level || (read.level === own.level && (read.fifth ?? 0) <= (own.fifth ?? 0))) {
        const lo = Math.round((last - raise.at) / 1000), hi = Math.round((now - raise.at) / 1000);
        ((supplies!.data.herbDurations ??= {})[key] ??= []).push({ at: new Date().toISOString(), lo, hi, how: 'meditating' });
        supplies!.touch();
        const i = statRaises.indexOf(raise); if (i >= 0) { statRaises.splice(i, 1); keepStatRaises(); }
        const mm = (t: number) => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
        tell(`The ${key}'s raise of ${stat} lasted ${mm(lo)} to ${mm(hi)} (min:s).`);
        renderHerbs();
        return;
      }
      last = now;
    }
    tell(`The ${key}'s raise outlasted 11 minutes of timing: not timed.`);
  } finally { statWatching = false; }
}
async function testHerbStat(rawName: string, loose: boolean) {
  const sp = supplies, room = mapper.current;
  if (!sp || !connected) { tell('Not connected.'); return; }
  if (herbBusy) return;
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  const key = herbKey(rawName);
  let beforeText = '';
  const meditate = async () => { const r = await step('meditate'); beforeText ||= r; const read = readMeditation(r); if (Object.keys(read).length) await step('rise'); return read; };
  herbBusy = true; renderHerbs();
  const before = await meditate();
  herbBusy = false;
  if (!Object.keys(before).length) {
    mapper.learn(room, 'meditate', false, '"meditate" did not work here');
    tell("Couldn't meditate here, so no test: it needs an adventurers' guild's meditation room.");
    renderHerbs();
    return;
  }
  if (Date.now() < statRaisedUntil) tell('(A stat was raised by a herb in the last 10 minutes: the first reading may already include it.)');
  statTestSaid = [];
  await useHerb(rawName, loose);
  const said = statTestSaid; statTestSaid = null;
  herbBusy = true; renderHerbs();
  try {
    const after = await meditate();
    const moved: { stat: string; from: string; to: string; lo: number; hi: number }[] = [];
    for (const s of STAT_KEYS) {
      const a = before[s], b = after[s];
      if (!a || !b || (a.level === b.level && a.fifth === b.fifth)) continue;
      const c = statChange(s, a, b);
      // (a herb raises 1–3: lib/herb_support.c; the readings' ranges narrow it to that where they can)
      moved.push({ stat: s, from: readingWords(s, a), to: readingWords(s, b), lo: Math.max(c.lo, said.length ? 1 : c.lo), hi: said.length ? Math.min(c.hi, 3) : c.hi });
    }
    ((sp.data.herbStatTests ??= {})[key] ??= []).push({ at: new Date().toISOString(), said, moved });
    // (his own stats are the first reading's; the second's raise is drawn as such, measured where it showed)
    for (const l of beforeText.split('\n')) if (isMeditationLine(l)) stats?.line(l);
    for (const m of moved) {
      const x = [...statRaises].reverse().find(y => y.stat === m.stat && y.sign > 0 && Date.now() - y.at < 120_000);
      if (x) { x.lo = Math.max(1, Math.min(3, m.lo)); x.hi = Math.max(x.lo, Math.min(3, m.hi)); }
    }
    keepStatRaises();
    sp.touch();
    const watch = moved.find(m => statRaises.filter(x => x.stat === m.stat && x.sign > 0).length === 1);
    if (watch) void timeStatRaise(key, watch.stat as StatKey, before[watch.stat as StatKey]!);
    tell(`Test of the ${key}: ${moved.length ? moved.map(m => `${m.stat} ${m.from} → ${m.to} (+${Math.max(m.lo, 0)}${m.hi > m.lo ? ` to +${m.hi}` : ''})`).join('; ') : 'no stat moved a fifth'}.${said.length ? ` It said: "${said.join(' ')}"` : ''}${!moved.length && said.length ? ' The game raises a stat 1 to 3 points, often less than a fifth of its step, so this shows it was raised but not by how much.' : ''}`);
  } finally { herbBusy = false; renderHerbs(); }
}
/** His herbalism improved: every herb not identified yet is due another look. */
function herbalismImproved() {
  if (!supplies) return;
  supplies.data.herbalismRev = (supplies.data.herbalismRev ?? 0) + 1;
  supplies.touch();
}
/**
 * Where what's known of a herb is kept (Supplies herbInfo): by how it looks, its short name; but two herbs can look
 * the same, "little black berry" being both [black raspberry] and [blackberry] in the qarraba (std/herb.c: different
 * herbs, never one stack). The one the short name's entry isn't (its true name another's) is kept as
 * "<short>#<true name>". `trueName`: the name it's known by, when the listing's brackets don't give it.
 */
function herbInfoKey(name: string, trueName?: string): string {
  const key = herbKey(name), br = (trueName ?? bracketName(name))?.toLowerCase();
  const all = supplies?.data.herbInfo ?? {};
  if (!br) return key;
  if (all[`${key}#${br}`]) return `${key}#${br}`;
  const base = all[key];
  return !base || !base.trueName || base.trueName.toLowerCase() === br ? key : `${key}#${br}`;
}
/** The names known for the way a herb looks: the jar's listing, now and before. More than one: herbs that look alike. */
function herbNamesFor(name: string): string[] {
  return namesForLook(name, [...Object.keys(supplies?.data.herbJar ?? {}), ...herbStock().map(h => h.name)]);
}
/** Known only by a look that several herbs share (with `other`, one just told apart), so which it is can't be said. */
function herbUnsure(name: string, other?: string): boolean {
  if (bracketName(name)) return false;
  const names = herbNamesFor(name), o = other && bracketName(other)?.toLowerCase();
  return names.length + (o && !names.includes(o) ? 1 : 0) > 1;
}
/** A herb's true name: its listing's, else what's known of the only herb that looks so. */
function herbTrueName(name: string): string | undefined { return bracketName(name)?.toLowerCase() ?? (herbUnsure(name) ? undefined : herbInfoOf(name)?.trueName); }
/** What's known of this herb, the one its listing names (herbInfoKey). */
function herbInfoOf(name: string) { return supplies?.data.herbInfo?.[herbInfoKey(name)]; }
// (herbs aren't examined of ScottMud's own accord to identify them any more: the player's wish, 2026-12-25)
/**
 * The Herbs panel: grouped by what each is for (herbs.ts: healing, curing, enhancing, other, poisonous, not
 * identified), each with its true name once known and the sentence its use was read from.
 */
/**
 * A row for one of two (or more) qarraba stacks of one name: herbs of different makers that look the same. The game
 * keeps them apart; which of them the herbalist named, or a use measured, isn't known (taking one by name takes the
 * first the game finds): said on the row, and its name marked as unconfirmed.
 */
function lookAlike(el: HTMLElement, key: string, n: number) {
  el.classList.add('herb-lookalike');
  const nm = el.querySelector('.herb-name');
  if (nm && supplies?.data.herbInfo?.[key]?.identified) nm.setAttribute('data-unsure', '?');
  el.title = `⚠ ${n} stacks of "${key}" in the ${hbw()} that the game won't put together: herbs from ${n} different makers that look the same (std/herb.c: a stack merges only with one from the same herb file). One may not be what the other is${key === 'brown broad-headed mushroom' ? ' (its own description: "often confused with other similar brown mushrooms")' : ''}.\n\nWhat's known of "${key}" (its name, what using it did) was learnt from one of them, which one isn't known: taking one by name takes the first the game finds.\n\n${el.title}`;
}
// ---- herb shortcuts on the skill grid: a herb dragged there from the Herbs panel, used with a click as it is there;
// taken off once the last of it is gone
const HERB_DRAG = 'text/x-scottmud-herb';
/** His herbs by key: the stack to use (the qarraba's first, then one carried loose) and how many he has in all. */
function herbStacks(): Map<string, { raw: string; loose: boolean; count: number }> {
  const out = new Map<string, { raw: string; loose: boolean; count: number }>();
  if (!supplies) return out;
  const add = (name: string, count: number, loose: boolean) => { const k = herbKey(name), was = out.get(k); if (was) was.count += count; else out.set(k, { raw: name, loose, count }); };
  for (const h of herbStock()) if (!h.type || /^herbs?$/i.test(h.type)) add(h.name, h.count, false);
  for (const h of supplies.looseHerbs()) add(h.name, h.count, true);
  return out;
}
/** The herbs counted when the Herbs panel was last drawn (this session): a shortcut goes when its count falls to none. */
const herbHad = new Map<string, number>();
function herbShortcutsPrune(now: Map<string, { count: number }>) {
  if (!skillBar) return;
  for (const id of skillBar.placed()) {
    if (!id.startsWith('herb:')) continue;
    const k = id.slice(5);
    // (still none a few seconds on: not a listing caught half-read)
    if ((herbHad.get(k) ?? 0) > 0 && !(now.get(k)?.count)) window.setTimeout(() => { if (!herbStacks().get(k)?.count && skillBar?.has(id)) { skillBar.remove(id); tell(`The last ${k} is gone: its shortcut is off the skill grid.`); } }, 3000);
  }
  herbHad.clear();
  for (const [k, v] of now) herbHad.set(k, v.count);
}
/**
 * What a herb was seen to do, on average, in the ticks of the vital it restores: health and mana every 20 s
 * (F_HEAL_FORMULA hpPerTick from his CON; F_MANA_HEAL_FORMULA manaPerTick from WIS and spellcraft), fatigue every
 * minute (F_FATIGUE_FORMULA, by how full his stomach is now: 5 to 50 points). A resistance: how long it lasted. Null
 * when no use shows it.
 */
function herbTicks(key: string, name: string): { short: string; long: string; value?: number } | null {
  // (uses are kept by description, which look-alikes share: only this herb's (by true name, where the use knows it),
  // and only what the jar says it does, so attanar's healing isn't the blueberry's)
  const tn = (bracketName(name) ?? supplies?.data.herbInfo?.[herbInfoKey(name)]?.trueName)?.toLowerCase();
  const uses = (supplies?.data.herbUses?.[key] ?? []).filter(u => !u.trueName || !tn || u.trueName === tn);
  if (!uses.length) return null;
  const jt = jarOf(name)?.type, only = jt === 'health' ? 'heal' : jt === 'mana' ? 'mana' : jt === 'fatigue' ? 'rest' : undefined;
  const L = herbLadders();
  const of = (k: EffectKind) => uses.filter(u => u.effects.some(e => e.kind === k));
  const mid = (b: { lo: number; hi: number } | null) => b ? (b.lo + b.hi) / 2 : null;
  const tick = (avg: number, per: number, unit: string, every: string, n: number, how: string) => {
    const t = avg / per;
    return { value: t, short: `${t < 0.1 ? '<0.1' : t < 10 ? t.toFixed(1).replace(/\.0$/, '') : Math.round(t)} ${unit}`, long: `Seen to restore about ${Math.round(avg)} ${unit.replace(/ ticks?$/, '')} on average over ${n} use${n === 1 ? '' : 's'}: ≈ ${t.toFixed(1)} of his ${every} ticks (${Math.round(per)} each, ${how}).` };
  };
  const con = mid(statBounds('constitution')), wis = mid(statBounds('wisdom'));
  const want = (k: EffectKind) => !only || only === k;
  const heal = !want('heal') ? null : observedAverage(of('heal'), 'health', L.health, u => u.maxHp);
  if (heal?.points && con) return tick(heal.avg, hpPerTick(con), 'hp ticks', '20-second', heal.uses, `F_HEAL_FORMULA from CON ${Math.round(con)}`);
  const mana = !want('mana') ? null : observedAverage(of('mana'), 'mana', L.mana, u => u.maxMana);
  const sc = skillLevel(equipment?.data.skills?.spellcraft) ?? 0;
  if (mana?.points && wis) return tick(mana.avg, manaPerTick(wis, sc), 'mana ticks', '20-second', mana.uses, `F_MANA_HEAL_FORMULA from WIS ${Math.round(wis)} and spellcraft ${sc}`);
  const rest = !want('rest') ? null : observedAverage(of('rest'), 'fatigue', L.fatigue);
  if (rest && con) {
    const food = STOMACH.indexOf(vitals.words().food ?? ''), stuffed = food < 0 ? 0.5 : food / (STOMACH.length - 1);
    return tick(rest.avg * maxFatigue(con), fatiguePerMinute(stuffed), 'rest ticks', 'one-minute', rest.uses, `F_FATIGUE_FORMULA at ${food < 0 ? 'a half-full stomach' : `his stomach now ("can ${STOMACH[food]}")`}; max fatigue ${maxFatigue(con)}`);
  }
  const timed = uses.filter(u => u.resistEnded).map(u => Date.parse(u.resistEnded!) - Date.parse(u.at));
  if (timed.length) { const a = timed.reduce((x, y) => x + y, 0) / timed.length, m = `${Math.floor(a / 60000)}:${String(Math.round(a / 1000) % 60).padStart(2, '0')}`; return { value: a / 60000, short: `${m} min`, long: `Its resistance lasted ${m} (min:s) on average over ${timed.length} use${timed.length === 1 ? '' : 's'}.` }; }
  const lasts = herbLasts(key);
  if (lasts) return { short: lasts.text.replace(/^lasted (.+?) \(min:s\).*/, '$1'), long: `Its raise ${lasts.text}.` };
  return null;
}
/** Herbs with no picture yet: painted one after another (a Gemini picture each, once), the Herbs panel redrawn as each comes. */
const herbPaintQueue: string[] = [];
let herbPaintBusy = false, herbPaintSaid = false;
function paintHerbsSoon(k: string) {
  if (REPLAY || herbPainting.has(k) || herbPaintQueue.includes(k)) return;
  herbPaintQueue.push(k);
  if (!herbPaintBusy) window.setTimeout(() => void paintHerbQueue(), 1500);
}
async function paintHerbQueue() {
  if (herbPaintBusy) return;
  herbPaintBusy = true;
  try {
    if (!(await mud.geminiHasKey().catch(() => false))) { herbPaintQueue.length = 0; return; }
    if (!herbPaintSaid && herbPaintQueue.length > 1) { herbPaintSaid = true; tell(`Painting icons for ${herbPaintQueue.length} herbs, one at a time…`); }
    while (herbPaintQueue.length) { const k = herbPaintQueue.shift()!; if (!(await mud.imageLoad(`herb:${k}`).catch(() => null))) await paintHerb(k, true); }
  } finally { herbPaintBusy = false; }
}
/** Each herb's own picture for its shortcut (painted by Gemini when it's first put on the grid), by key: null, none yet. */
const herbPics = new Map<string, string | null>();
const herbPainting = new Set<string>();
function herbPic(k: string): string | null {
  if (herbPics.has(k)) return herbPics.get(k) ?? null;
  herbPics.set(k, null);
  void mud.imageLoad(`herb:${k}`).catch(() => null).then(url => { herbPics.set(k, url); if (url) { skillBar?.render(); renderHerbs(); } });
  return null;
}
/** A herb put on the skill grid: a picture of it painted, once, from its description (unless it has one). */
async function paintHerb(k: string, quiet = false) {
  if (herbPainting.has(k) || REPLAY) return;
  const key = `herb:${k}`;
  if (await mud.imageLoad(key).catch(() => null)) return;
  if (!(await mud.geminiHasKey().catch(() => false))) { tell(`No Gemini key: the ${k}'s shortcut keeps its plain icon.`); return; }
  const st = herbStacks().get(k);
  const hi = st ? supplies?.data.herbInfo?.[herbInfoKey(st.raw)] : undefined;
  const trueName = st ? bracketName(st.raw)?.toLowerCase() ?? hi?.trueName : undefined;
  herbPainting.add(k);
  if (!quiet) tell(`Painting an icon for the ${trueName ?? k}…`);
  const prompt = [
    'A painterly fantasy illustration of a single herb or plant part, as a small game icon: centred, filling most of a square picture, brightly and evenly lit, on a plain light background (warm pale parchment), so it reads clearly at a very small size. A soft shadow under it. No text, no lettering, no hands, no people, no frame, no pot, no dark backdrop.',
    `Herb: ${k}${trueName ? ` (${trueName})` : ''}.`,
    hi?.text ? `What it looks like: ${hi.text.replace(/^You see .+? inside the [\w -]+\.\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 600)}` : '',
  ].filter(Boolean).join('\n\n');
  try {
    const res = await mud.imageGenerate(key, prompt, settings.pictures?.model ?? '', '1:1', undefined, '512').catch(err => ({ ok: false as const, error: String(err) }));
    if (res.ok) { herbPics.delete(k); herbPic(k); if (!quiet) tell(`The ${trueName ?? k}'s icon is ready.`); }
    else tell(`Couldn't paint an icon for the ${trueName ?? k} (${res.error}).`);
  } finally { herbPainting.delete(k); }
}
function herbSkills(): Skill[] {
  const stacks = herbStacks(), out: Skill[] = [];
  const on = new Set(skillBar?.placed() ?? []);
  // (the ones he has, and any on the bar he has none of just now: shown greyed until there's one again)
  const keys = new Set([...stacks.keys(), ...[...on].filter(x => x.startsWith('herb:')).map(x => x.slice(5))]);
  for (const k of keys) {
    const st = stacks.get(k);
    const trueName = st ? bracketName(st.raw)?.toLowerCase() ?? supplies?.data.herbInfo?.[herbInfoKey(st.raw)]?.trueName : undefined;
    const label = trueName ?? k, verb = herbVerb(st?.raw ?? k);
    out.push({
      id: `herb:${k}`, name: label[0].toUpperCase() + label.slice(1), icon: (on.has(`herb:${k}`) ? herbPic(k) : null) ?? HERB_VERBS[verb] ?? '🌿', group: 'Herbs',
      tip: () => `${trueName ? `${trueName} (${k})` : k}: a click takes one ${st?.loose ? 'from his hands' : `out of the ${hbw()}`} and ${verb}s it, as in the Herbs panel.\n${st ? `${st.count} left.` : 'None left.'}${st && herbToldOf(st.raw)?.text ? `\nYou said: ${herbToldOf(st.raw)!.text}.` : ''}`,
      state: () => {
        // (between herbs: greyed, the colour sweeping back as the cooldown runs out)
        const cool = herbReadyAt > Date.now() && herbCooldownMs > 0;
        return { disabled: !connected || herbBusy || !st, badge: st ? `${st.count}` : undefined, ...(cool ? { cooldown: { start: herbReadyAt - herbCooldownMs, total: herbCooldownMs } } : {}) };
      },
      use: () => {
        if (!st) return;
        if (herbReadyAt > Date.now()) { tell(`Herbs are cooling down: the next in ${Math.ceil((herbReadyAt - Date.now()) / 1000)} s.`); return; }
        void useHerb(st.raw, st.loose);
      },
    });
  }
  return out;
}
/**
 * The Herbs panel's search: rows whose true name, description, the jar's or his words on it, or tooltip hold every word
 * typed ("mana", "blue berry", "attanar"), the rest hidden, and a heading with none left under it. Applied after each
 * redraw (the panel is drawn afresh often), so it holds while the herbs change. Escape clears it.
 */
/** A Herbs panel group folded: never while searching, so what's in it can be found (herbFilter). */
function herbShut(group: string): boolean { return herbGroupsShut.has(group) && !(document.getElementById('herbs-q') as HTMLInputElement | null)?.value.trim(); }
function herbFilter() {
  const box = document.getElementById('herbs-body'), q = document.getElementById('herbs-q') as HTMLInputElement | null;
  if (!box || !q) return;
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (el: HTMLElement) => { const t = `${el.textContent ?? ''} ${el.title} ${el.dataset.herb ?? ''}`.toLowerCase(); return words.every(w => t.includes(w)); };
  let shown = 0;
  for (const r of box.querySelectorAll<HTMLElement>('.herb-row')) { const ok = !words.length || fits(r); r.hidden = !ok; if (ok) shown++; }
  // (a heading: hidden when no row it heads is shown; one holding its rows, when none inside is)
  let head: HTMLElement | null = null, any = false;
  const close = () => { if (head) head.hidden = !!words.length && !any; };
  for (const el of [...box.children] as HTMLElement[]) {
    if (el.classList.contains('herb-search-none')) continue;
    if (el.classList.contains('herb-row')) { if (!el.hidden) any = true; continue; }
    const inner = el.querySelectorAll('.herb-row');
    if (inner.length) { el.hidden = !!words.length && ![...inner].some(r => !(r as HTMLElement).hidden); if (!el.hidden) any = true; continue; }
    close(); head = el; any = false;
  }
  close();
  let none = box.querySelector<HTMLElement>('.herb-search-none');
  if (words.length && !shown) { if (!none) { none = document.createElement('div'); none.className = 'herb-search-none'; box.prepend(none); } none.textContent = `No herb matches “${q.value.trim()}”.`; }
  else none?.remove();
}
{
  const q = document.getElementById('herbs-q') as HTMLInputElement | null;
  // (a search begun or cleared: drawn again, folded groups open while it lasts; then the rows filtered, at the top)
  let was = '';
  q?.addEventListener('input', () => {
    const now = q.value.trim();
    if (!!now !== !!was) renderHerbs();
    was = now;
    herbFilter();
    const box = document.getElementById('herbs-body'); if (box) box.scrollTop = 0;
  });
  q?.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') { q.value = ''; q.dispatchEvent(new Event('input')); q.blur(); } });
  const box = document.getElementById('herbs-body');
  if (box) new MutationObserver(() => { if (q?.value.trim()) herbFilter(); }).observe(box, { childList: true });
}
/**
 * The Herbs panel's herbs, and how each is drawn: one card for that panel and for the room panel's Herbs tab (roomHerbs).
 * What a known spell takes is under its spell, not among the herbs: the spell trumps.
 */
function herbCards() {
  // (the qarraba holds body parts for spells too: only its herbs here, by its listing's Type)
  // (a component marked sellable is shown with the sellable ones, at the bottom, not among the spell components)
  const inBox = (herbStock()).filter(h => (!h.type || /^herbs?$/i.test(h.type)) && (!isSpellComponent(h.name) || isSellable(h.name)));
  const loose = supplies!.looseHerbs().filter(h => !isSpellComponent(h.name) || isSellable(h.name));
  // (one in the qarraba listed without a bracketed true name isn't identified: the listing is the game's own word on it,
  // and outranks a reading of its description that took "This is a very large berry" for a name)
  const stored = supplies!.data.herbInfo ?? {};
  const boxedUnid = new Set(inBox.filter(h => !bracketName(h.name)).map(h => herbKey(h.name)));
  // (each identified one read again by the rules as they are now: a name or use misread when it was filed is put right;
  // a name the herbalist gave, or the qarraba's brackets, stands)
  // (the listing's name for an entry: "<short>#<true name>" is that one; a short name the listing gives one bracket
  // for, that one; with two (look-alikes) the entry keeps its own)
  const brackets = new Map<string, Set<string>>();
  for (const h of inBox) { const b = bracketName(h.name)?.toLowerCase(); if (b) (brackets.get(herbKey(h.name)) ?? brackets.set(herbKey(h.name), new Set()).get(herbKey(h.name))!).add(b); }
  const listedName = (k: string) => k.includes('#') ? k.split('#')[1] : brackets.get(k)?.size === 1 ? [...brackets.get(k)!][0] : undefined;
  const reread = (k: string, v: (typeof stored)[string]): (typeof stored)[string] => {
    if (!v.identified || !v.text) return v;
    const re = readHerb(v.text, v.told ? v.trueName : listedName(k));
    return { ...v, use: re.use === 'unknown' ? v.use : re.use, why: re.why ?? v.why, trueName: v.told ? v.trueName : listedName(k) ?? re.trueName ?? v.trueName };
  };
  const info: typeof stored = Object.fromEntries(Object.entries(stored).map(([k, v]) => [k, boxedUnid.has(k) && v.identified && !v.told ? { ...v, identified: false, trueName: undefined, use: 'unknown' as HerbUse, why: undefined } : reread(k, v)]));
  const ladders = herbLadders();
  const meas = (name: string) => measured(supplies!.data.herbUses?.[herbKey(name)] ?? [], ladders);
  /** What the herb jar's table says it does (kept by its description once it's out of the jar). */
  const jarSays = (name: string) => { const j = jarOf(name); return j ? jarEffect(j) : null; };
  // (what he said it does first; then the herb jar's own word, the game's; then what using it showed, which
  // outranks what its description's words suggest)
  /**
   * How strong it is, to sort each group by, strongest first: the herb jar's strength (maj 3, norm 2, min 1), else the
   * grade measured from his uses (high 3, moderate 2, minor 1; a range its middle, "or more" half a grade up), else
   * the grade in what he said of it; 0 when nothing says. The two scales differ (the jar's is the game's own label;
   * the measured one his share of his maximum), the best there is for herbs the jar gives no strength for.
   */
  const strengthOf = (name: string): number => {
    const j = jarOf(name);
    const js = j ? ({ maj: 3, norm: 2, min: 1 } as Record<string, number>)[j.str] : undefined;
    if (js) return js;
    const grade = (t?: string) => {
      const g = [...(t ?? '').matchAll(/\b(high|major|moderate|normal|minor)\b/g)].map(m => ({ high: 3, major: 3, moderate: 2, normal: 2, minor: 1 } as Record<string, number>)[m[1]]);
      return g.length ? g.reduce((a, b) => a + b, 0) / g.length + (/\bor more\b/.test(t!) ? 0.5 : 0) : 0;
    };
    return grade(meas(name)?.short) || grade(herbToldOf(name)?.text);
  };
  const useOf = (name: string): HerbUse => {
    const told = herbToldOf(name);
    if (told) return told.use;
    if (questWants(name)) return 'quest'; // (an open quest asks for it: kept for that)
    const je = jarSays(name);
    if (je) return je.use;
    const k = meas(name)?.kinds ?? [];
    if (k.some(x => x === 'poisoned' || x === 'harm' || x === 'mana-loss' || x === 'tire' || x === 'stat-loss')) return 'poison';
    if (k.includes('heal')) return 'healing';
    if (k.includes('rest')) return 'fatigue';
    if (k.includes('mana')) return 'mana';
    if (k.some(x => x === 'stat' || x === 'resist')) return 'enhancing';
    // (read again from its description: entries filed before healing was split say only "healing")
    const i = herbUnsure(name) ? undefined : info[herbInfoKey(name)];
    if (i?.identified) return i.use;
    return i ? i.use : bracketName(name) ? 'other' : 'unknown';
  };
  /** One in his hands that the examine has named goes by that name (its commands still by its look). */
  const asKnown = (name: string) => bracketName(name) ? name : herbInHand.get(herbKey(name)) ?? name;
  /** (inRoom: a find of the room's, the count how many times: shown only, never taken for the one in his hands, and not painted for it) */
  const row = (name: string, count: number, note?: string, usable = true, inRoom = false) => {
    const r = document.createElement('button'); r.type = 'button'; r.className = 'herb-row'; r.disabled = herbBusy || !connected; r.dataset.herb = herbKey(name); r.dataset.which = name.trim().toLowerCase(); herbFlashOn(r, [r.dataset.which]);
    const verb = herbVerb(name), key = herbKey(name), loose = note === 'loose', as = inRoom ? name : asKnown(name), hi = herbUnsure(as) ? undefined : info[herbInfoKey(as)];
    // (the listing's bracket is the game's own word on which herb this is: before anything filed)
    const trueName = bracketName(as)?.toLowerCase() ?? hi?.trueName;
    const flag = supplies!.data.herbNoEffect?.includes(key) ? '\n\nLast time it was eaten, it did nothing.' : '';
    r.title = `${trueName ? `${trueName[0].toUpperCase()}${trueName.slice(1)} (${key})` : key}${hi?.told ? `: named by the ${hi.told}` : ''}\n\n${hi ? unwrapGame(hi.text.replace(/^You see .+? inside the [\w -]+\.\s*/, '')) : 'Not examined yet.'}${flag}`;
    if (usable) {
      r.onclick = () => void useHerb(name, loose); r.oncontextmenu = ev => herbMenu(ev, name);
      // (dragged onto the skill grid: a shortcut that uses it, as a click here does)
      r.draggable = true;
      r.addEventListener('dragstart', e => { e.dataTransfer?.setData(HERB_DRAG, key); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy'; document.getElementById('skill-grid')?.classList.add('arranging'); });
      r.addEventListener('dragend', () => document.getElementById('skill-grid')?.classList.remove('arranging'));
    }
    else { r.classList.add('herb-shown'); r.title = r.title.replace(/\n\nLast time it was eaten, it did nothing\.$/, ''); }
    // (its own picture, painted once if it has none (paintHerbsSoon); the count as a badge on it)
    const i = document.createElement('span'); i.className = 'herb-icon';
    const pic = herbPic(key);
    if (pic) { const im = document.createElement('img'); im.src = pic; im.alt = ''; i.append(im); i.classList.add('has-pic'); } else { i.textContent = HERB_VERBS[verb] ?? '🌿'; if (!inRoom) paintHerbsSoon(key); }
    const badge = document.createElement('span'); badge.className = 'herb-badge'; badge.textContent = `${count}`; i.append(badge);
    const mid = document.createElement('span'); mid.className = 'herb-mid';
    const n = document.createElement('span'); n.className = 'herb-name'; n.textContent = trueName ?? key;
    if (trueName) { const sh = document.createElement('span'); sh.className = 'herb-short'; sh.textContent = ` ${key}`; n.append(sh); }
    mid.append(n);
    if (hi?.why) r.title += `\n\n${unwrapGame(hi.why)}`; // (its description: in the tooltip, not on the card)
    // (what he said it does: before what was measured)
    // (the green line: the herb jar's words whenever it has spoken; else what he said of it; else what was measured)
    const je = jarSays(as);
    { const told = herbToldOf(name); if (told?.text) { if (!je) { const w = document.createElement('span'); w.className = 'herb-meas herb-told'; w.textContent = told.text; mid.append(w); } r.title += `\n\nYou said: ${told.text}.`; } }
    const ms = meas(name);
    const st = statTestsText(key);
    if (st) r.title += `\n\nStat tests (meditating before and after):\n${st}`;
    const lasts = herbLasts(key);
    if (lasts) r.title += `\nIts raise ${lasts.text}.`;
    if (je) { const w = document.createElement('span'); w.className = 'herb-meas herb-jar'; w.textContent = je.text; mid.append(w); r.title += `\n\nThe herb jar says: ${je.text}.`; }
    if (ms?.short && je) r.title += `\n\nMeasured from his uses of it:\n${ms.long.join('\n')}`;
    else if (ms?.short && !herbToldOf(name)?.text) { const w = document.createElement('span'); w.className = 'herb-meas'; w.textContent = herbLasts(key) ? ms.short.replace(/for up to 10 min/, `for ${herbLasts(key)!.text.replace(/^lasted (.+?) \(min:s\).*/, '$1 min')}`) : ms.short; mid.append(w); r.title += `\n\nMeasured from his uses of it:\n${ms.long.join('\n')}`; }
    const v = document.createElement('span'); v.className = 'herb-verb'; v.textContent = verb;
    // (on the right: what it was seen to do, on average, in the vital's own ticks: herbTicks)
    const tk = herbTicks(key, name);
    const c = document.createElement('span'); c.className = 'herb-ticks'; c.textContent = tk?.short ?? '';
    if (tk) r.title += `\n\n${tk.long}`;
    { const pr = herbPrice(name); if (pr) r.title += `\n\nSells for about ${ccToWords(pr.each)} each (${pr.n} sold ${new Date(pr.at).toLocaleDateString()})${inRoom ? '' : `; this stack ≈ ${ccToWords(pr.each * count)}`}.`; }
    if (isSellable(name) && !inRoom) { r.classList.add('sellable'); r.title += '\n\n💰 Marked sellable: sold with the rest where herbs are bought (right-click to unmark).'; }
    r.append(i, mid, ...(note ? [Object.assign(document.createElement('span'), { className: 'herb-note', textContent: note })] : []), v, c);
    return { el: r, use: useOf(as), sort: (trueName ?? key), strength: strengthOf(as), shown: tk?.value, sellable: isSellable(name), count, each: herbPrice(name)?.each };
  };
  return { inBox, loose, row };
}
/** The herbs found in a room, the Herbs panel's cards with how many times each was found, most often first. */
function roomHerbs(r: Room): HTMLElement[] {
  if (!supplies) return [];
  const { row } = herbCards(), by = new Map<string, { name: string; n: number; last: string }>();
  // (one herb, found before it was named and after, is one card: by the name and the look the card shows)
  for (const [name, f] of Object.entries(r.herbs?.found ?? {})) {
    const k = `${row(name, f.n, undefined, false, true).sort}|${herbKey(name)}`, had = by.get(k);
    if (!had) by.set(k, { name, n: f.n, last: f.last });
    else { had.n += f.n; if (f.last > had.last) had.last = f.last; if (bracketName(name)) had.name = name; }
  }
  return [...by.values()].map(x => ({ ...x, card: row(x.name, x.n, undefined, false, true) })).sort((a, b) => b.n - a.n || a.card.sort.localeCompare(b.card.sort)).map(x => {
    const e = x.card.el; e.disabled = false; e.tabIndex = -1;
    e.title = `Found here ${x.n === 1 ? 'once' : `${x.n} times`}, last on ${new Date(x.last).toLocaleDateString()}.\n\n${e.title}`;
    return e;
  });
}
function renderHerbs() {
  renderHerbCooldown();
  try { herbShortcutsPrune(herbStacks()); } catch { /* (the skill grid not up yet) */ }
  const box = document.getElementById('herbs-body'), card = document.getElementById('herbs-card');
  if (!box || !card || !supplies) return;
  if (!herbBusy) for (const k of herbInHand.keys()) if (!supplies.looseHerbs().some(h => herbKey(h.name) === k)) herbInHand.delete(k); // (put away or used: the next that looks so may be another)
  const jar = supplies.herbBox();
  card.hidden = false; // (hidden while there was nothing to list, its button did nothing: it opens, and says so)
  renderIdentifyButton();
  renderSpells(false);
  const { inBox, loose, row } = herbCards();
  const comps = spellComponentRows((name, count, note, usable) => row(name, count, note, usable).el);
  // (two stacks of one name in the qarraba: herbs of two makers that look alike (std/herb.c: a heap merges only with
  // one of the same file and herb name, MASTER + "_" + herb_name). Each kept apart, lettered in the listing's order)
  const sameName = new Map<string, number>();
  // (stacks the listing names apart, [black raspberry] and [blackberry] little black berry, are simply two herbs)
  const lk = (n: string) => `${herbKey(n)}|${bracketName(n)?.toLowerCase() ?? ''}`;
  for (const h of inBox) sameName.set(lk(h.name), (sameName.get(lk(h.name)) ?? 0) + 1);
  const seenName = new Map<string, number>();
  const boxRow = (h: { name: string; count: number }) => {
    const k = herbKey(h.name), n = sameName.get(lk(h.name)) ?? 1;
    if (n < 2) return row(h.name, h.count);
    const i = seenName.get(lk(h.name)) ?? 0; seenName.set(lk(h.name), i + 1);
    const x = row(h.name, h.count, `look-alike ${String.fromCharCode(65 + i)}`);
    lookAlike(x.el, k, n);
    return x;
  };
  const rows = [...inBox.map(boxRow), ...loose.map(h => row(h.name, h.count, 'loose'))];
  if (!rows.length) { const e = document.createElement('div'); e.className = 'herbs-empty'; e.textContent = jar ? `No herbs in the ${hbw()}.` : 'No herbs, and no herb jar or qarraba in his last inventory.'; replaceIfChanged(box, [...comps, e]); return; }
  const out: HTMLElement[] = [...comps];
  for (const g of HERB_GROUPS) {
    // (what it was seen to do first, most first (herbTicks: one group's herbs restore the same vital, so the same
    // ticks); then those never seen, by what the jar says (strengthOf); then by name)
    const of = rows.filter(x => x.use === g.use && !x.sellable).sort((a, b) => (a.shown === undefined ? 1 : 0) - (b.shown === undefined ? 1 : 0) || (b.shown ?? 0) - (a.shown ?? 0) || b.strength - a.strength || a.sort.localeCompare(b.sort));
    if (!of.length) continue;
    const shut = herbShut(g.use);
    const h = document.createElement('div'); h.className = `herb-group herb-group-${g.use}${shut ? ' shut' : ''}`; h.dataset.group = g.use;
    h.textContent = `${shut ? '▸' : '▾'} ${g.label} · ${of.reduce((t, x) => t + x.count, 0)}`; // (how many herbs in all, not how many kinds)
    h.title = `${of.reduce((t, x) => t + x.count, 0)} herbs of ${of.length} kind${of.length === 1 ? '' : 's'}.\n\n${g.about}\n\nRead from the words of each herb's identified description (the game doesn't state an herb's effect): hover an herb for its whole description.\n\nClick to ${shut ? 'show' : 'hide'} these herbs.`;
    // (folded: only a herb just put away shows, for its flash)
    out.push(h, ...(shut ? of.filter(x => Date.now() - (herbFlashAt.get(x.el.dataset.which ?? '') ?? 0) < HERB_FLASH_MS + 3000) : of).map(x => x.el));
  }
  // (the ones marked sellable: their own category, last)
  {
    const of = rows.filter(x => x.sellable).sort((a, b) => a.sort.localeCompare(b.sort));
    if (of.length) {
      const shut = herbShut('sellable');
      const h = document.createElement('div'); h.className = `herb-group herb-group-sellable${shut ? ' shut' : ''}`; h.dataset.group = 'sellable';
      // (what they'd fetch, at what each last sold for; "+" when some have never been sold, so aren't in it)
      const worth = of.reduce((t, x) => t + (x.each ?? 0) * x.count, 0), unsold = of.filter(x => x.each === undefined).map(x => x.sort);
      h.textContent = `${shut ? '▸' : '▾'} Sellable · ${of.reduce((t, x) => t + x.count, 0)}`;
      if (worth) h.append(Object.assign(document.createElement('span'), { className: 'herb-group-worth', textContent: ` (${priceShort(worth)}${unsold.length ? '+' : ''})` }));
      h.title = `${worth ? `Worth about ${ccToWords(worth)}, at what each last sold for.` : 'None of these has been sold yet, so there\'s no estimate.'}${worth && unsold.length ? ` Not counted, never sold: ${unsold.join(', ')}.` : ''}\n\nHerbs marked sellable (right-click one to unmark): sold together where herbs are bought.\n\nClick to ${shut ? 'show' : 'hide'} these herbs.`;
      out.push(h, ...(shut ? of.filter(x => Date.now() - (herbFlashAt.get(x.el.dataset.which ?? '') ?? 0) < HERB_FLASH_MS + 3000) : of).map(x => x.el));
    }
  }
  replaceIfChanged(box, out);
}
// (Herbs panel groups folded away by a click on their heading: kept between sessions)
// (herbGroupsShut: declared near the top, since panels render while the file is still loading)
document.getElementById('herbs-body')?.addEventListener('click', ev => {
  const h = (ev.target as Element).closest<HTMLElement>('.herb-group[data-group]');
  if (!h) return;
  const g = h.dataset.group!;
  if (herbGroupsShut.has(g)) herbGroupsShut.delete(g); else herbGroupsShut.add(g);
  localStorage.setItem('herbGroupsShut', JSON.stringify([...herbGroupsShut]));
  renderHerbs();
});
/** Something Scar could put on: a weapon or armour in the Codex, or a name that says where it's worn (boots, a cloak…). */
function canEquip(name: string): boolean {
  const it = equipment?.find(name);
  if (it?.slot === 'weapon' || it?.slot === 'armour') return true;
  if (PACK.test(name) || HERB_BOX.test(name)) return false;
  return slotsFromName(name).length > 0;
}
/**
 * Double-click on a thing carried (or in a container): it goes on. Out of the container first if it's in one; what it
 * replaces comes off (the weapon he wields, or what he wears where it goes) and into his pack if he has one; then it's
 * wielded or worn. Each step by its full name, so two swords aren't mistaken for each other.
 */
async function equipSwap(rawName: string, fromBox?: string) {
  const sp = supplies;
  // (the player's own doing: shown as ScottMud's, not Claude's)
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  if (!sp || !connected) { tell('Not connected.'); return; }
  const name = oneOfItem(rawName.replace(/\s*\(.*?\)\s*$/, ''));
  const it = equipment?.find(name);
  const weapon = it?.slot === 'weapon' || (!it && /\b(?:sword|axe|club|mace|dagger|knife|spear|polearm|staff|hammer|maul|morningstar|glaive|halberd|scimitar|cutlass|rapier|whip|flail)\b/i.test(name));
  const ok = (r: string) => !/\b(?:What\?|You don't|You can't|can not|cannot|isn't|You have no|not possible|too heavy|You are already|You fail)\b/i.test(r);
  const packName = sp.data.pack?.name;
  const packNoun = packName ? packName.split(' ').pop()! : null;
  const hasPack = !!packName && (sp.data.carried ?? []).some(c => c.name === packName || c.name.startsWith(`${packName} `));
  tell(`Putting on the ${name}…`);
  // out of the container
  if (fromBox) {
    const r = await itemCmd(step, n_ => `get ${n_} from ${fromBox.split(' ').pop()}`, name, { box: fromBox });
    if (!/^You (?:get|take)\b/im.test(r)) { tell(`Couldn't take the ${name} out of the ${fromBox}: ${r.split('\n')[0]}`); return; }
  }
  // what it replaces: the weapon(s) he wields, or what he wears where it goes
  const slots = weapon ? [] : (sp.slotGuess?.(name) ?? slotsFromName(name));
  const old = weapon ? [...(sp.data.wielded ?? [])] : [...new Set(slots.flatMap(sl => sp.data.slots?.[sl] ?? []))].filter(x => x !== name);
  for (const o of old) {
    const r = await itemCmd(step, n_ => `${weapon ? 'unwield' : 'remove'} ${n_}`, o);
    if (!ok(r)) { tell(`Couldn't take off the ${o}: ${r.split('\n')[0]}`); return; }
  }
  // on with it
  const r = await itemCmd(step, n_ => `${weapon ? 'wield' : 'wear'} ${n_}`, name);
  if (!ok(r)) {
    tell(`Couldn't ${weapon ? 'wield' : 'wear'} the ${name}: ${r.split('\n')[0]}${old.length ? ` (putting the ${old.join(', ')} back on)` : ''}`);
    for (const o of old) await itemCmd(step, n_ => `${weapon ? 'wield' : 'wear'} ${n_}`, o);
    if (fromBox && hasPack) await itemCmd(step, n_ => `put ${n_} in ${fromBox.split(' ').pop()}`, name);
    await step('i');
    return;
  }
  // the old one into the pack
  const stored: string[] = [];
  if (hasPack && packNoun) for (const o of old) { const p = await itemCmd(step, n_ => `put ${n_} in ${packNoun}`, o); if (/^You (?:put|store)\b/im.test(p)) stored.push(o); }
  await step('i');
  if (hasPack) await step(`look in ${packNoun}`);
  tell(`${weapon ? 'Wielding' : 'Wearing'} the ${name}${old.length ? `; the ${old.join(', ')} ${stored.length === old.length && stored.length ? `went into his ${packNoun}` : 'stayed in hand'}` : ''}.`);
}
/**
 * Drag and drop between the inventory and a container panel (or one container and another): "get … from …" and/or
 * "put … in …", by the item's full name so two swords aren't mistaken for each other. A closed container is opened
 * for it and closed again. One at a time (a stack: the top one). Then "i" and "look in" to see where things are.
 */
// ("Drop what?", "What?", "You find no plate of spiced potatoes." to an exa, "What do you mean by put of?" to a drop)
const NOT_UNDERSTOOD = /^\s*(?:>\s*)*(?:[A-Z][a-z]+ what(?: (?:in|into|from|on|with) what)?\?|What\?|You find no .+\.|What do you mean by .+\?)\s*$/m;
/** Commands about his things and herbs, each named by its noun or an ordinal (thingcmds.ts has all of it). */
const quietStep = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
const things = thingCommands({
  carried: () => (supplies?.data.carried ?? []).filter(c => !isCoins(c.name)),
  inBox: box => supplies?.data.containers?.[box]?.contents ?? [],
  onGround: () => (lastContents.get(mapper.current?.id ?? '')?.parts ?? []).map(p => { const c = counted(p); return { name: c.desc, count: c.n }; }),
  wares: () => shopView?.wares() ?? [],
  oneOf: oneOfItem,
  count: words => counted(words).n,
  nouns: name => { const known = itemWordsLearnt.names[name], all = equipment?.nounsFor(name) ?? itemNouns(name); return known && all.includes(known) ? [known, ...all.filter(w => w !== known)] : all; },
  words: name => equipment?.find(name)?.words,
  learn: (key, failed, worked) => { if (learnWords(key, failed, worked, itemWordsLearnt)) localStorage.setItem('itemWordsLearnt', JSON.stringify(itemWordsLearnt)); },
  unknown: reply => NOT_UNDERSTOOD.test(reply),
  listed: reply => { const l = parseShopList(reply).wares; return l.length === 1 && l[0].count === 1 ? l[0].name : null; },
  quiet: quietStep,
  tell: text => tell(text),
  jarWord: () => hbw(),
  jar: () => herbStock(),
  herbKey, herbTrue: name => bracketName(name)?.toLowerCase() ?? herbInfoOf(name)?.trueName?.toLowerCase(),
  herbText: name => herbInfoOf(name)?.text,
  putHerbs: (step, one) => putHerbsIn(step, one),
});
const { itemCmd, itemCmdAll, withHeld, findHeld, aloneWord, compareHeld, nounsOf, wareWord, herbCmd, takeHerbs } = things;
/** What the game turned out to call his things (see itemwords.ts), kept between sessions. */
const itemWordsLearnt: ItemWordsLearnt = (() => { try { return { ...emptyLearnt(), ...JSON.parse(localStorage.getItem('itemWordsLearnt') ?? '{}') }; } catch { return emptyLearnt(); } })();
/**
 * A click on one of his things the Codex doesn't have yet: examined (in its container if it's in one), its
 * description filed as a new entry, and the entry opened. (Appraising waits until it's in his hands: the game
 * won't appraise what's in a pack.)
 */
async function examineAndShow(rawName: string, box?: string) {
  if (!connected || !equipment) { tell(`The ${rawName} isn't in the Codex yet, and Scar has to be in the game to examine it.`); return; }
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  // (in a container with others that answer to its noun, its place can't be checked by an examine: out, looked at, and back)
  const noun = nounsOf(rawName)[0], one = oneOfItem(rawName);
  const shared = !!box && (supplies?.data.containers?.[box]?.contents ?? []).some(c => !sameThing(oneOfItem(c.name), one) && mayAnswer(c.name, noun));
  let reply: string;
  if (box && shared) {
    const g = await itemCmd(step, w => `get ${w} from ${box.split(' ').pop()}`, one, { box });
    if (!gotten(g)) { tell(`Couldn't take the ${one} out of the ${box} to examine it: ${g.split('\n')[0]}`); return; }
    reply = await itemCmd(step, w => `exa ${w}`, one);
    await itemCmd(step, w => `put ${w} in ${box.split(' ').pop()}`, one);
  } else reply = await itemCmd(step, w => (box ? `exa ${w} in ${box.split(' ').pop()}` : `exa ${w}`), one, box ? { box } : {});
  const look = reply.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean).join('\n');
  if (!look || NOT_UNDERSTOOD.test(reply) || USELESS.test(look)) { tell(`Couldn't examine the ${rawName}: ${look || 'no answer'}`); return; }
  const name = oneOfItem(rawName.replace(/\s*\(.*?\)\s*$/, ''));
  const it = equipment.described(name, look, []);
  equipmentChanged();
  renderCharacter();
  showItem((equipment.find(name) ?? it).id);
}
/** Food by its name (things in a container have no inventory category): what the supplies count as food. */
function isFoodName(name: string): boolean { return !!supplies && (supplies.data.food?.some(f => f.name === name) || !!supplies.data.foods?.[name]); }
/** Double-click: eat, drink, light or put out one of his things (out of its container first, back in after). */
async function useItem(rawName: string, verb: 'eat' | 'drink' | 'light' | 'extinguish', box?: string) {
  if (!connected) { tell('Not connected.'); return; }
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  const full = oneOfItem(rawName.replace(/\s*\(.*?\)\s*$/, '')).replace(/^(?:an?|the)\s+/i, '').toLowerCase();
  if (box) { const r = await itemCmd(step, n_ => `get ${n_} from ${box.split(' ').pop()}`, full, { box }); if (!/You (?:get|take)\b/i.test(r)) { tell(`Couldn't take the ${full} out of the ${box}: ${r.split('\n').find(l => l.trim()) ?? ''}`); return; } }
  { const r = await itemCmd(step, n_ => `${verb} ${n_}`, full); const said = (r: string) => r.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean).slice(0, 3).join(' '); if (said(r)) tell(said(r)); }
  if (box && (verb === 'light' || verb === 'extinguish')) await itemCmd(step, n_ => `put ${n_} in ${box.split(' ').pop()}`, full);
}
/** Right-click, Drop: out of its container first if it's in one. */
async function dropItem(rawName: string, box?: string) {
  if (!connected) { tell('Not connected.'); return; }
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  const full = oneOfItem(rawName.replace(/\s*\(.*?\)\s*$/, '')).replace(/^(?:an?|the)\s+/i, '').toLowerCase();
  if (box) { const r = await itemCmd(step, n_ => `get ${n_} from ${box.split(' ').pop()}`, full, { box }); if (!/You (?:get|take)\b/i.test(r)) { tell(`Couldn't take the ${full} out of the ${box}: ${r.split('\n').find(l => l.trim()) ?? ''}`); return; } }
  { const r = await itemCmd(step, n_ => `drop ${n_}`, full); const said = (r: string) => r.split('\n').map(l => l.replace(/^(?:>\s*)+/, '').trim()).filter(Boolean).slice(0, 3).join(' '); if (said(r)) tell(said(r)); }
  if (box) await step(`look in ${box.split(' ').pop()}`);
}
const DRAG_TYPE = 'application/x-scottmud-item';
/** The ground of the room he's in, as a place things are dragged from or to. */
const GROUND = '\u0000ground';
async function moveItem(rawName: string, from: string | null, to: string | null) {
  if (from === to) return;
  if (!connected) { tell('Not connected.'); return; }
  const step = (cmd: string) => new Promise<string>(res => quietly(cmd, res));
  const name = oneOfItem(rawName.replace(/\s*\(.*?\)\s*$/, ''));
  const full = name.replace(/^(?:an?|the)\s+/i, '').toLowerCase();
  const noun = (box: string) => box.split(' ').pop()!;
  const closed = (r: string) => /\bis closed\b|\bin a closed container\b/i.test(r); // ("Five orc teeth can't be put in a closed container.")
  // (a closed container: open, do it, close again)
  const inBox = async (box: string, make: (w: string) => string, done: RegExp) => {
    const where = /^get /.test(make('x')) ? { box } : {}; // (taken out of it; put in, the thing is in his hands)
    let r = await itemCmd(step, make, full, where);
    if (closed(r)) { await step(`open ${noun(box)}`); r = await itemCmd(step, make, full, where); await step(`close ${noun(box)}`); }
    if (!done.test(r)) { tell(`Couldn't: ${make(full)} (${r.split('\n').find(l => l.trim()) ?? 'no answer'})`); return false; }
    return true;
  };
  if (from === WORN) {
    // off him: unwielded (a weapon or shield held) or removed
    const wielded = (supplies?.data.wielded ?? []).some(w => oneOfItem(w).toLowerCase() === full);
    const r = await itemCmd(step, n_ => `${wielded ? 'unwield' : 'remove'} ${n_}`, full);
    if (!/^\s*(?:>\s*)*You (?:stop wielding|remove|take off|release|unwield)\b/im.test(r)) { tell(`Couldn't take off the ${name}: ${r.split('\n').find(l => l.trim()) ?? 'no answer'}`); return; }
    from = null;
    if (!to) { await step('i'); return; }
  }
  // off the ground: picked up (then on into a container, if that's where it was dragged)
  if (from === GROUND) {
    const r = await itemCmd(step, w => `get ${w}`, full, { ground: true });
    if (!/^\s*(?:>\s*)*You (?:get|take|pick up)\b/im.test(r)) { tell(`Couldn't pick up the ${name}: ${r.split('\n').find(l => l.trim()) ?? 'no answer'}`); return; }
    from = null;
    if (!to) { await step('i'); return; }
  }
  if (from && !(await inBox(from, w => `get ${w} from ${noun(from)}`, /^\s*(?:>\s*)*You (?:get|take)\b/im))) return;
  // onto the ground: dropped (out of its container first, above)
  if (to === GROUND) {
    const r = await itemCmd(step, w => `drop ${w}`, full);
    if (!/^\s*(?:>\s*)*You drop\b/im.test(r)) tell(`Couldn't drop the ${name}: ${r.split('\n').find(l => l.trim()) ?? 'no answer'}`);
    await step('i');
    if (from) await step(`look in ${noun(from)}`);
    return;
  }
  if (to && !(await inBox(to, w => `put ${w} in ${noun(to)}`, /^\s*(?:>\s*)*You (?:put|store|place)\b/im))) {
    if (from) await inBox(from, w => `put ${w} in ${noun(from)}`, /You (?:put|store|place)\b/i); // (back where it was)
    await step('i');
    return;
  }
  await step('i');
  for (const b of new Set([from, to].filter((x): x is string => !!x))) await step(`look in ${noun(b)}`);
}
/** A drop target: things dragged from elsewhere go into (or out to) `box` (null: the inventory itself). */
function dropTarget(el: HTMLElement, box: string | null, accept: (target: Element) => boolean = () => true) {
  const read = (e: DragEvent) => { try { return JSON.parse(e.dataTransfer?.getData(DRAG_TYPE) || 'null') as { name: string; from: string | null; bound?: boolean } | null; } catch { return null; } };
  el.addEventListener('dragover', e => {
    if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
    if (!accept(e.target as Element)) { el.classList.remove('drop-ok'); return; }
    e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drop-ok');
  });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove('drop-ok'); });
  el.addEventListener('drop', e => {
    el.classList.remove('drop-ok');
    if (e.defaultPrevented || !accept(e.target as Element)) return; // (a target inside this one took it, or not here)
    const d = read(e);
    if (!d) return;
    e.preventDefault();
    if (box === GROUND && d.bound) { tell(`The ${oneOfItem(d.name)} is bound to Scar (permanent or a quest item): it isn't dropped.`); return; }
    if (box === GROUND && isImbued(d.name) && !window.confirm(`The ${oneOfItem(d.name)} is imbued. Drop it on the ground here?`)) return;
    if (d.from !== box) void moveItem(d.name, d.from, box);
  });
}
/**
 * How full an open container says it is when appraised (std/container.c appraise_object): "The stout black haversack
 * (open) appears to be about empty." Seven words, each a seventh of what it holds (sys/state_desc.h SD_CONTAINER_FILLED,
 * get_num_desc), by weight or volume, whichever is fuller. What's in it by weight is then at most the top of that band:
 * what it holds is at least kg ÷ top; and (its weight being what fills it, as with gear) at most kg ÷ bottom.
 */
const CONTAINER_FILLED = ['about empty', 'relatively empty', 'nearly half full', 'half full', 'moderately full', 'quite full', 'very full'];
function packFillLine(t: string) {
  const m = /^The (.+?) \(open\) appears to be ([a-z ]+)\.$/.exec(t);
  if (!m || !supplies) return;
  const band = CONTAINER_FILLED.indexOf(m[2]);
  const cn = Object.keys(supplies.data.containers ?? {}).find(k => k === m[1] || m[1].endsWith(` ${k}`) || k.endsWith(` ${m[1]}`));
  if (band < 0 || !cn) return;
  const kg = packLoad(cn).kg;
  (supplies.data.packFill ??= {})[cn] = { band, kg, at: new Date().toISOString() };
  if (kg > 0) {
    const caps = (supplies.data.packCaps ??= {});
    const was = caps[cn];
    const lo = Math.max(was?.lo ?? 0, kg / ((band + 1) / 7));
    const hiNew = band > 0 ? kg / (band / 7) : Infinity;
    let hi = Math.min(was?.hi ?? Infinity, hiNew);
    if (hi < lo) hi = Math.max(lo, hiNew); // (the two disagree, volume filling it first: this reading wins)
    caps[cn] = { lo, hi, at: new Date().toISOString() };
  }
  supplies.touch();
}
/** A container's load not well known (no upper bound on what it holds, or much put in or taken out since it was read): appraised, quietly. */
function packFillDue(cn: string) {
  if (!supplies || !connected || encounter.active || quiet || quietQueue.length || claudeBusy()) return;
  if (!(supplies.data.carried ?? []).some(c => c.name === cn || c.name.endsWith(` ${cn}`))) return;
  const load = packLoad(cn), f = supplies.data.packFill?.[cn], cap = supplies.data.packCaps?.[cn];
  if (!load.kg) return;
  const changed = !f || Math.abs(load.kg - f.kg) > Math.max(1, f.kg * 0.3);
  const loose = !cap || !Number.isFinite(cap.hi) || cap.hi > cap.lo * 1.6;
  if (!changed || !loose) return;
  const key = `packFillAsked:${cn}`;
  if (Date.now() - Number(sessionStorage.getItem(key) ?? 0) < 10 * 60_000) return;
  sessionStorage.setItem(key, String(Date.now()));
  // (closed, it says no fill: not tried again for an hour)
  quietly(`appraise ${cn.split(' ').pop()}`, reply => { if (/\bIt is closed\b/i.test(reply) && !/appears to be/i.test(reply)) sessionStorage.setItem(key, String(Date.now() + 50 * 60_000)); renderInventory(); });
}
/** What's in a container by weight: the Codex's weights of what's in it (things not weighed yet left out, and counted), and what it holds if learnt. */
/** What everything he carries weighs, by the Codex (packs' contents and coins with it), and how many things were never weighed. */
function carriedKg(): { kg: number; unweighed: number } | null {
  if (!supplies) return null;
  let kg = 0, unweighed = 0;
  for (const c of supplies.data.carried ?? []) {
    const it = equipment?.find(oneOfItem(c.name.replace(/^(?:open|closed)\s+/, '')));
    const w = it ? equipment!.weight(it) : null;
    if (w) kg += w.kg * c.count; else unweighed += c.count;
  }
  for (const cn of Object.keys(supplies.data.containers ?? {})) { const l = packLoad(cn); kg += l.kg; unweighed += l.unweighed; }
  const coins = finances?.data.held.coins;
  if (coins) kg += Object.entries(COIN_GRAMS).reduce((g, [d, w]) => g + (coins[d as keyof typeof coins] ?? 0) * w, 0) / 1000;
  return { kg, unweighed };
}
/**
 * What Scar carries in kg and what he can carry, for the load bar. Carried: everything on him by the Codex's weights
 * (worn and wielded things are in the inventory's list too), what's in each container, and his coins (sys/money.h).
 * That's checked against the game's word, which puts it in an eighth of his capacity (SD_ENC_WEIGHT): if the Codex's
 * sum falls outside it (things not weighed yet, a stale inventory), the word's range is shown instead, as "~".
 * Capacity: (STR + 10) kg (std/living/inventory.c), STR from the stats words.
 */
function scarLoad(word: string): { text: string; tip: string } | null {
  const str = statBounds('strength');
  if (!str || !supplies) return null;
  const cap = (capacityKg(str.lo) + capacityKg(str.hi)) / 2;
  const { kg, unweighed } = carriedKg()!;
  const b = encBand(word);
  const lo = b ? b[0] * capacityKg(str.lo) : null, hi = b ? b[1] * capacityKg(str.hi) : null;
  const fits = lo === null || hi === null || (kg >= lo - 0.5 && kg <= hi + 0.5);
  const shown = fits ? kg : (lo! + hi!) / 2;
  const capText = str.lo === str.hi ? `${cap.toFixed(0)}` : `${capacityKg(str.lo)}–${capacityKg(str.hi)}`;
  return {
    text: `${fits ? '' : '~'}${shown.toFixed(shown < 10 ? 1 : 0)} / ${capText} kg`,
    tip: `${fits ? `Carrying ${kg.toFixed(1)} kg by the Codex's weights` : `Carrying about ${lo!.toFixed(0)}–${hi!.toFixed(0)} kg by the game's word (the Codex's weights add up to ${kg.toFixed(1)} kg, outside it)`}${unweighed ? `; ${unweighed} thing${unweighed === 1 ? '' : 's'} not weighed yet left out` : ''}. He can carry ${capText} kg ((STR + 10) kg, std/living/inventory.c). The game says: ${word}.`,
  };
}
function packLoad(cn: string): { kg: number; unweighed: number; capKg: number | null } {
  let kg = 0, unweighed = 0;
  const sb = supplies?.data.steedBag;
  for (const c of (sb && sb.bag === cn ? sb.contents : supplies?.data.containers?.[cn]?.contents) ?? []) {
    const it = equipment?.find(c.name.replace(/\s*\(.*?\)\s*$/, ''));
    const w = it ? equipment!.weight(it) : null;
    if (w) kg += w.kg * c.count; else unweighed += c.count;
  }
  const cap = supplies?.data.packCaps?.[cn];
  return { kg, unweighed, capKg: cap && Number.isFinite(cap.hi) && cap.hi > 0 ? (cap.lo + cap.hi) / 2 : null };
}
/**
 * A container refusing something while Scar fills it ("The patchwork fur is too heavy." just after "fill backpack" or
 * "put … in backpack": cmd/live/things.c move_err_short, its weight or volume full): what it holds is about what's in
 * it now, and less than that plus the refused thing.
 */
let packPutAt = 0, packPutBox = '';
function packCapacityLine(line: string) {
  const t = line.replace(/^(?:>\s*)+/, '').trim();
  const m = /^The (.+?) (?:is|are) too (?:heavy|big)\.$/.exec(t);
  if (!m || Date.now() - packPutAt > 4000 || !packPutBox || !supplies) return;
  const it = equipment?.find(m[1]);
  const extra = it ? equipment!.weight(it)?.kg ?? 1 : 1;
  // (the saddlebag: what it holds now is known once it's listed again, a moment later)
  if (supplies.data.steedBag && packPutBox === supplies.data.steedBag.bag) { steedRefused = { extra, at: Date.now() }; steedBagSoon(); return; }
  const load = packLoad(packPutBox);
  if (!load.kg) return;
  const caps = (supplies.data.packCaps ??= {});
  const was = caps[packPutBox];
  caps[packPutBox] = { lo: Math.max(was?.lo ?? 0, load.kg), hi: Math.max(load.kg, Math.min(was?.hi ?? Infinity, load.kg + extra)), at: new Date().toISOString() };
  supplies.touch();
}
function packPutCommand(cmd: string) {
  const c = cmd.trim().toLowerCase();
  const pack = supplies?.data.pack?.name;
  const fill = supplies?.packCommands()?.fill;
  const sfill = supplies?.steedCommands()?.fill;
  if (sfill && c === sfill) { packPutAt = Date.now(); packPutBox = supplies?.data.steedBag?.bag ?? 'leather saddlebag'; return; }
  if ((fill && c === fill) || /^fillpack\b/.test(c)) { packPutAt = Date.now(); packPutBox = pack ?? ''; return; }
  const m = /^(?:put|store)\s+.+?\s+(?:in|into)\s+(?:the\s+|my\s+)?(.+)$/.exec(c);
  if (m) { const box = Object.keys(supplies?.data.containers ?? {}).find(k => k === m[1] || k.endsWith(` ${m[1]}`)); if (box) { packPutAt = Date.now(); packPutBox = box; } }
}
// ---- the fare: ships charge for a ticket, so a deposit that leaves him with no coins gets a word, and a refused fare
// says where the money went
function fareLine(t: string) {
  const held = finances?.data.held.coins, bank = finances?.data.bank;
  const none = !!held && Object.values(held).every(v => !v);
  const banked = bank ? worthWords(worth(bank.coins)) : null;
  if (/^You (?:cannot|can'?t) afford the ticket\b/i.test(t)) {
    tell(`Fare refused: Scar has ${none ? 'no coins on him' : 'too little on him'}${banked && banked !== 'nothing' ? ` (the bank holds ${banked})` : ''}. Withdraw some at a bank, then buy the ticket.`);
    return;
  }
  // (after a deposit: the purse is read a moment later)
  if (/^The gnome says: You deposited\b/i.test(t)) window.setTimeout(() => {
    const h = finances?.data.held.coins;
    if (h && Object.values(h).every(v => !v)) tell('Scar has no coins on him now: a ship\'s ticket needs a fare. Keep a few gold back ("withdraw 5 gold") before sailing.');
  }, 800);
}

// ---- the "!" by Inventory: something left loose, not something passing through
// A thing loose in his main inventory (not permanent, a quest item, or anything with a panel of its own) is "unsorted".
// It's only flagged once it has stayed loose while nothing was going on: no command that moves things in the last 15
// seconds, no line saying something moved, no background step, sale, fight or Claude errand under way. So loot on its
// way into the pack, or things out of it to be sold, never set it off; what's still there afterwards does.
const UNSORTED_SETTLE_MS = 15_000;
const unsortedSince = new Map<string, number>();
let possessionsAt = 0;
function noteUnsorted(names: string[]) {
  const now = Date.now(), set = new Set(names);
  for (const n of [...unsortedSince.keys()]) if (!set.has(n)) unsortedSince.delete(n);
  for (const n of set) if (!unsortedSince.has(n)) unsortedSince.set(n, now);
  renderUnsortedMark();
}
function renderUnsortedMark() {
  const mark = document.getElementById('inv-unsorted');
  if (!mark) return;
  const now = Date.now();
  const busy = !!quiet || quietQueue.length > 0 || sellingNow || encounter.active || claudeBusy() || now - possessionsAt < UNSORTED_SETTLE_MS;
  // (busy: what's shown stays as it was; a "!" already up doesn't flicker off and on mid-errand)
  if (busy) { if (unsortedSince.size === 0) mark.hidden = true; return; }
  const left = [...unsortedSince].filter(([, t]) => now - t >= UNSORTED_SETTLE_MS).map(([n]) => n);
  mark.hidden = !left.length;
  mark.title = left.length ? `Left loose in his inventory, not sorted anywhere:\n${left.map(n => `• ${n}`).join('\n')}\n\nPut it in a container, or right-click it (Inventory panel) and mark it Permanent if it belongs here.` : '';
}
window.setInterval(renderUnsortedMark, 3000);

// (the grabbing hand: only while a drag is under way, from its start to its end)
document.addEventListener('dragstart', () => document.body.classList.add('is-dragging'), true);
for (const ev of ['dragend', 'drop']) document.addEventListener(ev, () => document.body.classList.remove('is-dragging'), true);
// ---- the game panel's windows (panels.ts): each of these panels opens from its button on the control bar, onto the
// room's picture, where the player moves and sizes it; open panels, their places and sizes are remembered.
const PANEL_GROUPS: PanelGroup[] = [
  { key: 'character', label: 'Character', icon: '🧍', tip: 'Character: what Scar wears and wields, his weapon and armour, his stats', owns: c => c.id === 'scar-card', noButton: true }, // (opened by his portrait, top left)
  { key: 'inventory', label: 'Inventory', icon: '🎒', tip: 'Inventory\nWhat Scar carries: permanent things, quest items, food and drink, and anything unsorted.\nClick to open or close.', owns: c => c.id === 'inventory-card' },
  { key: 'backpack', label: 'Backpack', icon: '👝', tip: 'Backpack\nWhat is in the containers Scar carries, a panel for each.\nClick to open or close.', owns: c => c.classList.contains('pack-card') },
  { key: 'herbs', label: 'Herbs', icon: '🌿', tip: 'Herbs\nHis herbs, and the spell components he has.\nClick to open or close.', owns: c => c.id === 'herbs-card' || c.id === 'spells-card' },
  { key: 'quests', label: 'Quests', icon: '📜', tip: 'Quests\nThe quests of the area he is in.\nClick to open or close.', owns: c => c.id === 'quests-card' },
  { key: 'shop', label: 'Shop', icon: '🏪', tip: 'Shop', owns: c => c.id === 'shop-card', noButton: true }, // (opens by itself in a shop)
  { key: 'map', label: 'Map', icon: '🗺️', tip: 'Map\nThe map around him (its corner button: the whole map, with its tools).\nClick to open or close.', owns: c => c.id === 'mini' },
  { key: 'room', label: 'Room', icon: '🚪', tip: 'Room\nEverything known about the room Scar is in, and it goes with him (right-click a room on the map to see another).\nClick to open or close.', owns: c => c.id === 'room-details' },
  { key: 'spellbook', label: 'Spellbook', icon: '📖', tip: 'Spellbook\nThe spells scribed in his book: memorise, unmemorise, cast, read their details; what he maintains, to dispel.\nClick to open or close.', owns: c => c.id === 'spellbook-card' },
  { key: 'songbook', label: 'Songbook', icon: '🎼', tip: 'Songbook\nHis songs, to perform or put on the skill bar; his standing with the Minstrels, his instrument and voice.\nClick to open or close.', owns: c => c.id === 'songbook-card' },
];
let gamePanels: GamePanels | null = null;
function initPanelFolding() {
  const layer = document.getElementById('character'), bar = document.getElementById('panel-buttons');
  if (!layer || !bar) return;
  if (!gamePanels) {
    gamePanels = new GamePanels(layer, bar, PANEL_GROUPS);
    gamePanels.onChange = card => { if (!card || card.id === 'scar-card') window.requestAnimationFrame(layoutScarCard); mapView?.draw(); if (!card) roomDetails?.refresh(); };
    document.getElementById('hud-portrait')?.addEventListener('click', () => { if (hudDragged) { hudDragged = false; return; } gamePanels?.toggle('character'); });
    initHudCrop();
    gamePanels.setButton('inventory', knapsackIcon());
    gamePanels.setButton('songbook', dulcimerIcon());
    // (the map became a panel: open, as it always was, until the player closes it)
    if (!localStorage.getItem('mapPanel')) { localStorage.setItem('mapPanel', '1'); gamePanels.toggle('map', true); }
  } else gamePanels.adoptAll();
  void packButton();
}
/** The Songbook button's dulcimer: a drawing (a trapezoid of pale ash, two bridges, its strings, the two hammers). */
function dulcimerIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32'); svg.setAttribute('width', '34'); svg.setAttribute('height', '34'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M9 9h14l6.500 15h-27z" fill="#c9965a" stroke="#4a2e16" stroke-width="1.400" stroke-linejoin="round"/><path d="M10.200 11h11.600l4.700 11h-21z" fill="#e2bd84"/>'
    + '<path d="M9.500 12.700h13M8.500 15h15M7.500 17.300h17M6.500 19.600h19" stroke="#fff6df" stroke-width=".9"/><path d="M13 11l-2.500 11M19 11l2.500 11" stroke="#7a4a22" stroke-width="1.500"/>'
    + '<path d="M5 4.500l12 9.500M27 4.500l-9.500 12" stroke="#8a5428" stroke-width="1.700" stroke-linecap="round"/><circle cx="17" cy="14" r="1.700" fill="#e0b050"/><circle cx="17.500" cy="16.700" r="1.700" fill="#e0b050"/>';
  return svg;
}
/** The Inventory button's knapsack: a drawing (brown leather, its flap and buckles, a pocket, the straps). */
function knapsackIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32'); svg.setAttribute('width', '34'); svg.setAttribute('height', '34'); svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = '<path d="M11 6.5c0-2.2 2.2-3.5 5-3.5s5 1.3 5 3.5" fill="none" stroke="#5a3a1e" stroke-width="2" stroke-linecap="round"/>'
    + '<path d="M7 13c0-4.5 3.8-7.5 9-7.5s9 3 9 7.5v13.5c0 1.4-1.1 2.5-2.5 2.5h-13C8.1 29 7 27.9 7 26.5z" fill="#9a6232" stroke="#4a2e16" stroke-width="1.2"/>'
    + '<path d="M7.4 11.5C8.6 8 12 6 16 6s7.4 2 8.6 5.5L24 16.5c-2.4 1.2-5 1.7-8 1.7s-5.6-.5-8-1.7z" fill="#b87a40" stroke="#4a2e16" stroke-width="1.2"/>'
    + '<rect x="11.2" y="15.4" width="2.4" height="5" rx=".6" fill="#6b4320"/><rect x="18.4" y="15.4" width="2.4" height="5" rx=".6" fill="#6b4320"/>'
    + '<rect x="11" y="19" width="2.8" height="2.2" rx=".4" fill="none" stroke="#e0b050" stroke-width=".9"/><rect x="18.2" y="19" width="2.8" height="2.2" rx=".4" fill="none" stroke="#e0b050" stroke-width=".9"/>'
    + '<rect x="10" y="22.5" width="12" height="5" rx="1.4" fill="#8a5428" stroke="#4a2e16" stroke-width="1"/>';
  return svg;
}
/** The Backpack button shows his main pack's own picture (its Codex · Objects one), and names it in its tooltip. */
let packButtonFor = '';
async function packButton() {
  const name = supplies?.data.pack?.name;
  if (!gamePanels || !name || name === packButtonFor) return;
  packButtonFor = name;
  const obj = equipment?.find(name);
  gamePanels.setButton('backpack', undefined, `Backpack: the ${obj?.name ?? name}\nWhat is in the containers Scar carries, a panel for each.\nClick to open or close.`);
  const url = await herePic(`obj:${obj?.name ?? name}`);
  if (!url || packButtonFor !== name) return;
  const img = document.createElement('img'); img.className = 'panel-btn-pic'; img.src = url; img.alt = '';
  gamePanels.setButton('backpack', img);
}
window.setTimeout(initPanelFolding, 0); // (at start too: the inventory may have nothing to draw yet)
window.setTimeout(initSpellbook, 0);
window.setTimeout(initSongbook, 0);
/**
 * The Character panel lays itself out by the room it has. The doll always comes first: as big as the panel's width
 * allows, and only once it has that does the picture get room, richest first: the portrait full width over his titles
 * ("large"), a small portrait beside them ("normal"), his titles alone ("compact"), nothing but the doll and the
 * weapon and AC boxes ("mini"), where the doll shrinks to what's left. Never sized by hand, it's as tall as "normal".
 */
const SCAR_MODES = ['large', 'normal', 'compact', 'mini'] as const;
type ScarMode = typeof SCAR_MODES[number];
/** The doll's width for its height (the figure 140:200, a slot column either side), and its smallest height. */
const DOLL_ASPECT = 0.7, DOLL_MIN = 150, DOLL_MAX = 250;
let scarLayoutBusy = false;
function setScarMode(body: HTMLElement, mode: ScarMode) {
  for (const m of SCAR_MODES) body.classList.toggle(`scar-${m}`, m === mode);
}
function layoutScarCard() {
  if (scarLayoutBusy) return;
  const card = document.getElementById('scar-card'), body = document.getElementById('scar-body'), doll = document.getElementById('paper-doll');
  if (!card || !body || !doll || !card.classList.contains('open')) return;
  scarLayoutBusy = true;
  try {
    const head = (card.firstElementChild as HTMLElement).getBoundingClientRect().height;
    const sized = card.classList.contains('sized');
    // (less his stats at the foot: the doll gives way to them)
    const room = card.clientHeight - head - (document.getElementById('scar-stats')?.offsetHeight ?? 0);
    const cs = getComputedStyle(body);
    const w = body.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const full = Math.round(Math.min(w / DOLL_ASPECT, DOLL_MAX)); // (the doll at its biggest, and never wider than the panel)
    const was = SCAR_MODES.find(m => body.classList.contains(`scar-${m}`));
    body.style.setProperty('--doll-h', `${full}px`);
    let pick: ScarMode = sized ? 'mini' : 'normal';
    if (sized) for (const m of SCAR_MODES) {
      setScarMode(body, m);
      if (m === 'mini' || body.scrollHeight <= room + (m === was ? 6 : -6)) { pick = m; break; }
    }
    setScarMode(body, pick);
    if (sized && pick === 'mini') {
      const over = body.scrollHeight - room;
      body.style.setProperty('--doll-h', `${Math.max(DOLL_MIN, full - Math.max(0, over))}px`);
    }
  } finally { scarLayoutBusy = false; }
}
let inventoryTimer = 0;
let loadLabelShown = '';
let questTextCache: { rev: number; at: number; texts: { quest: string; text: string }[] } | null = null;
function renderInventory() {
  renderSlots();
  renderHerbs();
  // the load bar's kilograms follow what he carries (it redraws by itself only when the game's word changes)
  { const w = vitals.words().encumbrance; const t = w ? scarLoad(w)?.text ?? '' : ''; if (t !== loadLabelShown) { loadLabelShown = t; vitals.refresh(); } }
  const box = document.getElementById('my-inventory');
  if (!box || !supplies) return;
  const carried = supplies.data.carried ?? [];
  box.replaceChildren();
  if (!carried.length) { box.hidden = true; return; }
  box.hidden = false;
  // first, what he has for good (the bone flute, the magic map: see permanent.ts), worn or not
  const perm = (supplies.data.permanent ??= emptyPermanent());
  const acquired = (name: string) => (equipment?.find(name)?.sources ?? []).some(x => /^(?:bought|looted|ground|container)$/.test(x.how));
  const whyOf = (name: string, category: string) => permanentWhy(perm, name, category, acquired(name));
  const permanentNames = new Set(carried.filter(c => whyOf(c.name, c.category)).map(c => c.name));
  const WHY: Record<string, string> = { yours: 'you marked it permanent', refused: 'the game won\'t let him part with it', 'every login': 'it has come back with him at every login, and he never bought, looted or picked it up' };
  // quest items (the iron ring the fortune teller gave, Carlsan's checklist): see permanent.ts
  // (kept until the quest book changes, or ten seconds: built from every open quest's text, it was redone at each room)
  if (!questTextCache || questTextCache.rev !== questsRev || Date.now() - questTextCache.at > 10_000) questTextCache = { rev: questsRev, at: Date.now(), texts: quests ? quests.all.filter(q => q.status !== 'solved').map(q => ({ quest: q.name ?? q.alias ?? `quest ${q.number ?? q.id}`,
    text: [q.summary ?? '', ...q.leads.flatMap(l => [l.text, l.evidence ?? '']), ...(q.blocked ?? []).map(b => `${b.what ?? ''} ${b.reason ?? ''}`)].join(' \n ') })) : [] };
  const questTexts = questTextCache.texts;
  const questSeen = new Map<string, ReturnType<typeof questWhy>>();
  const questOf = (name: string, category: string) => {
    const k = `${name}\u0000${category}`;
    if (questSeen.has(k)) return questSeen.get(k)!;
    const v = questOfNow(name, category);
    questSeen.set(k, v);
    return v;
  };
  const questOfNow = (name: string, category: string) => {
    if (permanentNames.has(name)) return null;
    const srcs = equipment?.find(name)?.sources ?? [];
    const givenBy = /^(?:food|drinks?)$/i.test(category) ? [] : srcs.filter(x => x.how === 'given' && x.from && players?.find(x.from)?.status !== 'player').map(x => x.from!);
    return questWhy(perm, name, givenBy, srcs.some(x => x.how === 'bought'), questTexts);
  };
  const questNames = new Set(carried.filter(c => questOf(c.name, c.category)).map(c => c.name));
  /** Right-click: what it is (permanent, a quest item, or neither: the signs decide), as a little menu. */
  const itemMenu = (ev: MouseEvent, name: string, category: string, box?: string) => {
    ev.preventDefault();
    document.getElementById('inv-menu')?.remove();
    const m = document.createElement('div'); m.id = 'inv-menu'; m.className = 'inv-menu';
    const isPerm = !!whyOf(name, category), isQuest = !!questOf(name, category);
    const opt = (label: string, on: boolean, act: () => void) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = `${on ? '✓ ' : ''}${label}`; b.onclick = () => { m.remove(); act(); supplies!.touch(); }; m.append(b); };
    if (!box) opt('Permanent', isPerm, () => { markPermanent(perm, name, !isPerm); if (!isPerm) markQuest(perm, name, false); tell(isPerm ? `"${name}" is no longer counted as permanent.` : `"${name}" is counted as permanent now.`); });
    if (!box) opt('Quest item', isQuest, () => { markQuest(perm, name, !isQuest); if (!isQuest && isPerm) markPermanent(perm, name, false); tell(isQuest ? `"${name}" is no longer counted as a quest item.` : `"${name}" is counted as a quest item now.`); });
    if (!box) opt('Let ScottMud decide', false, () => { markPermanent(perm, name, null); markQuest(perm, name, null); tell(`"${name}": back to what the signs say.`); });
    // keep / unkeep (in his hands only: keep doesn't reach into a pack)
    if (!box) {
      const sep = document.createElement('div'); sep.className = 'inv-menu-sep'; m.append(sep);
      const b = document.createElement('button'); b.type = 'button'; b.textContent = isKeptItem(name) ? 'Unkeep' : 'Keep';
      b.onclick = () => { m.remove(); void toggleKeep(name); };
      m.append(b);
    }
    // drop it (not something bound to him: permanent or a quest item); out of its container first
    if (!isPerm && !isQuest) {
      const sep = document.createElement('div'); sep.className = 'inv-menu-sep'; m.append(sep);
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Drop';
      b.onclick = () => { m.remove(); void dropItem(name, box); };
      m.append(b);
    }
    m.style.left = `${Math.min(ev.clientX, window.innerWidth - 170)}px`; m.style.top = `${Math.min(ev.clientY, window.innerHeight - 100)}px`;
    document.body.append(m);
    const away = (e: Event) => { if (!m.contains(e.target as Node)) { m.remove(); window.removeEventListener('mousedown', away, true); } };
    window.addEventListener('mousedown', away, true);
  };
  let permRow: HTMLElement | null = null;
  const permHead = document.createElement('div'); permHead.className = 'here-head'; permHead.textContent = 'Permanent';
  if (permanentNames.size) {
    permRow = document.createElement('div'); permRow.className = 'here-row here-permanent-row';
    box.append(permHead, permRow);
    const pr = permRow;
    if (foldable(permHead, 'permanent', () => [pr])) pr.hidden = true;
  }
  let questRow: HTMLElement | null = null;
  if (questNames.size) {
    const qh = document.createElement('div'); qh.className = 'here-head'; qh.textContent = 'Quest items';
    questRow = document.createElement('div'); questRow.className = 'here-row here-quest-row';
    box.append(qh, questRow);
    const qr = questRow;
    if (foldable(qh, 'questitems', () => [qr])) qr.hidden = true;
  }
  // his food and drink (what the inventory lists under Food and Drinks: mead, ale…) in a section of their own here;
  // food in his containers stays in that container's panel
  const isFood = (c: { name: string; category: string }) => /^(?:food|drinks?)$/i.test(c.category) && !permanentNames.has(c.name) && !questNames.has(c.name);
  const foodHead = document.createElement('div'); foodHead.className = 'here-head'; foodHead.textContent = 'Food';
  const stuffed = vitals.words().food;
  foodHead.title = `${stuffed ? `Stuffed: he can ${stuffed}. ` : ''}His food and drink. Double-click one to eat or drink it. Click to fold.`;
  const foodRow = document.createElement('div'); foodRow.className = 'here-row here-food-row';
  if (carried.some(isFood) || stuffed) {
    box.append(foodHead, foodRow);
    if (!carried.some(isFood)) { const e = document.createElement('div'); e.className = 'pack-empty'; e.textContent = 'No food.'; foodRow.append(e); }
    if (foldable(foodHead, 'food', () => [foodRow])) foodRow.hidden = true;
    foodHead.append(foodBar); // (after foldable, which rewrites the heading's text)
  }
  // then his herbs (what the inventory lists under Herbs), apart from everything else
  const isHerb = (c: { name: string; category: string }) => /^herbs?$/i.test(c.category) && !permanentNames.has(c.name) && !questNames.has(c.name);
  let herbRow: HTMLElement | null = null;
  // (herbs have their own panel, under this one: renderHerbs)
  if (false as boolean) {
    const herbHead = document.createElement('div'); herbHead.className = 'here-head'; herbHead.textContent = 'Herbs';
    herbRow = document.createElement('div'); herbRow.className = 'here-row here-herb-row';
    box.append(herbHead, herbRow);
    const hr = herbRow;
    if (foldable(herbHead, 'herbs', () => [hr])) hr.hidden = true;
  }
  // what's left loose: nothing should be (all of it has a panel: permanent things here, the rest in containers, the
  // Herbs panel, the doll; food has its own section above); anything that stays loose gets a "!" by the panel's title (renderUnsortedMark)
  const head = document.createElement('div'); head.className = 'here-head'; head.textContent = 'Unsorted';
  let row = document.createElement('div'); row.className = 'here-row';
  box.append(head, row);
  // folding "My inventory" hides everything under it, containers too; each container folds on its own as well
  const under: HTMLElement[] = [row];
  const invFolded = foldable(head, 'unsorted', () => under.filter(x => !x.dataset.folded || x.classList.contains('here-subhead')));
  const using = new Set([...(supplies.data.wielded ?? []), ...(supplies.data.worn ?? [])].map(x => oneOfItem(x)));
  let coins: string[] = [], litter: string[] = [];
  const card = (rawName: string, count: number, note?: string, category = '', into?: HTMLElement, atLeast = false) => {
    const name = oneOfItem(rawName.replace(/\s*\(.*?\)\s*$/, ''));
    if (isCoins(name)) { coins.push(`${count > 1 ? `${count} × ` : ''}${rawName}`); return; }
    if (junk(name) && !using.has(name)) { litter.push(`${count > 1 ? `${count} × ` : ''}${rawName}`); return; }
    const obj = equipment?.find(name);
    const c = document.createElement('div');
    c.className = `here-card here-object${using.has(name) ? ' here-using' : ''}${rarityClass(rawName)}`;
    const thumb = document.createElement('div'); thumb.className = 'here-thumb'; thumb.textContent = (name[0] ?? '?').toUpperCase();
    // (how many: a badge on its picture, as the room panel's, not in its name)
    const label = document.createElement('div'); label.className = 'here-label'; label.textContent = obj?.name ?? name;
    const why = note ? null : whyOf(rawName, category);
    const qw = note || why ? null : questOf(rawName, category);
    const QWHY = { yours: 'you marked it one', given: `${qw?.quest ?? 'an NPC'} gave it to him`, named: `${qw?.quest ?? 'a quest'} (not solved yet) is about it` };
    c.title = `${rawName}${using.has(name) ? ' (in use: wielded or worn)' : ''}${note ? ` (in his ${note})` : ''}${obj ? ': Codex · Objects (click to open)' : ': not in the Codex yet (click to examine it and open its entry)'}${why ? `\nPermanent: ${WHY[why]}.` : ''}${qw ? `\nQuest item: ${QWHY[qw.why]}.` : ''}${note ? '' : '\nRight-click: permanent, quest item, or neither'}`;
    // a click opens its Codex entry; a double-click on something he can wear or wield puts it on (equipSwap)
    const wearable = !using.has(name) && canEquip(name);
    let clickT: number | undefined;
    // (not in the Codex yet: the click examines it first, which files it, then opens it)
    const open = () => (obj ? showItem(obj.id) : void examineAndShow(rawName, note));
    const dbl = wearable || /^(?:food|drinks?)$/i.test(category) || (!!note && isFoodName(name)) || /\blamp\b|\blantern\b|\btorch\b/i.test(name);
    c.classList.add('clickable');
    c.onclick = () => { window.clearTimeout(clickT); clickT = window.setTimeout(open, dbl ? 260 : 0); };
    if (wearable) { c.ondblclick = ev => { ev.preventDefault(); window.clearTimeout(clickT); void equipSwap(rawName, note); }; c.title += '\nDouble-click: wear or wield it (what it replaces goes into his pack).'; }
    // food: eaten (drink: drunk); a lamp: lit, or put out if it's burning
    else if (/^(?:food|drinks?)$/i.test(category) || (note && isFoodName(name))) {
      const drink = /^drinks?$/i.test(category);
      c.ondblclick = ev => { ev.preventDefault(); window.clearTimeout(clickT); void useItem(rawName, drink ? 'drink' : 'eat', note); };
      c.title += `\nDouble-click: ${drink ? 'drink' : 'eat'} one.`;
    } else if (/\blamp\b|\blantern\b|\btorch\b/i.test(name)) {
      const lit = /\((?:lit|burning)\)/i.test(rawName) || (!!supplies?.data.lit && !note);
      c.ondblclick = ev => { ev.preventDefault(); window.clearTimeout(clickT); void useItem(rawName, lit ? 'extinguish' : 'light', note); };
      c.title += `\nDouble-click: ${lit ? 'put it out' : 'light it'}.`;
    }
    c.oncontextmenu = ev => itemMenu(ev, rawName, category, note);
    // drag it to a container's panel (or out of one, onto the inventory): moveItem
    if (!using.has(name)) {
      c.draggable = true;
      const bound = !!whyOf(rawName, category) || !!questOf(rawName, category);
      c.addEventListener('dragstart', e => { e.dataTransfer?.setData(DRAG_TYPE, JSON.stringify({ name: rawName, from: note ?? null, bound })); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; c.classList.add('dragging'); });
      c.addEventListener('dragend', () => c.classList.remove('dragging'));
      c.title += note ? '\nDrag onto the inventory (or another container) to take it out.' : '\nDrag onto a container\'s panel to put it in.';
    }
    c.append(thumb, label);
    hereCount(c, count, atLeast);
    if (isKeptItem(rawName)) { c.append(keepLock()); c.title += '\nKept (marked with keep): the shops won\'t buy it.'; }
    (into ?? row).append(c);
    if (obj) void herePic(`obj:${obj.name}`).then(url => { if (url) { const img = document.createElement('img'); img.className = 'here-thumb'; img.src = url; img.alt = ''; thumb.replaceWith(img); } });
  };
  // what he wields and wears: a stack of its own above ("Equipped"), not repeated here
  // what he carries (the stack: newest first), then coins and odds and ends
  { const done = new Set<string>(); for (const it of carried) if (permanentNames.has(it.name) && !done.has(it.name)) { done.add(it.name); card(it.name, it.count, undefined, it.category, permRow!); } }
  { const done = new Set<string>(); for (const it of carried) if (questNames.has(it.name) && !done.has(it.name)) { done.add(it.name); card(it.name, it.count, undefined, it.category, questRow!); } }
  // (food the game called "many" of: at least that many, followed exactly when it can be)
  for (const it of carried) if (isFood(it)) card(it.name, it.count, undefined, it.category, foodRow, !!supplies.data.food?.find(f => f.name === it.name)?.atLeast);
  void herbRow;
  // (a container with a panel of its own, below (the qarraba: the Herbs panel): not shown here as well)
  // (and his bottle: it has its own place on the doll)
  const paneled = (n: string) => { const base = oneOfItem(n.replace(/\s*\(.*?\)\s*$/, '')); return HERB_BOX.test(base) || n === bottleName() || Object.keys(supplies!.data.containers ?? {}).some(cn => base === cn || base.endsWith(` ${cn}`)); };
  const loose = carried.filter(it => !permanentNames.has(it.name) && !questNames.has(it.name) && !isHerb(it) && !isFood(it) && !paneled(it.name) && !using.has(oneOfItem(it.name.replace(/\s*\(.*?\)\s*$/, ''))));
  for (const it of loose) card(it.name, it.count, undefined, it.category);
  lumpCard(row, '🦴', `odds and ends ×${lumpCount(litter)}`, litter);
  // (coins aren't loose: the Finances panel has them)
  noteUnsorted(loose.map(it => oneOfItem(it.name.replace(/\s*\(.*?\)\s*$/, ''))).filter(n => !isCoins(n)));
  if (!row.childElementCount) { head.hidden = true; row.hidden = true; under.length = 0; }
  // each container (but the qarraba: the Herbs panel) in a panel of its own under this one, its load as a bar in its
  // title: what's in it by the Codex's weights, against what it holds (learnt the first time it refused something)
  document.querySelectorAll('.pack-card').forEach(e => e.remove());
  let after: Element | null = document.getElementById('inventory-card');
  { const inv = after as HTMLElement | null; if (inv && !inv.dataset.dropWired) { inv.dataset.dropWired = '1'; dropTarget(inv, null); } }
  for (const [cn, b] of Object.entries(supplies.data.containers ?? {})) {
    if (!(carried.some(c => c.name === cn || c.name.endsWith(` ${cn}`)))) continue; // (a container he no longer has; "closed qarraba" is the qarraba)
    if (HERB_BOX.test(cn)) continue;
    const load = packLoad(cn);
    const sec = document.createElement('section'); sec.className = 'side-card pack-card'; sec.dataset.panel = `pack:${cn}`;
    const head = document.createElement('div'); head.className = 'panel-head pack-head';
    const fill = document.createElement('div'); fill.className = 'pack-fill';
    const name = document.createElement('span'); name.className = 'pack-name'; name.textContent = cn;
    const amt = document.createElement('span'); amt.className = 'pack-amt';
    if (load.capKg) {
      const f = Math.max(0, Math.min(1, load.kg / load.capKg));
      fill.style.width = `${Math.round(f * 100)}%`;
      fill.style.background = `hsl(${Math.round(120 * (1 - f))}, 55%, 32%)`;
      amt.textContent = `${load.kg.toFixed(1)} / ${load.capKg.toFixed(0)} kg`;
      const capInfo = supplies.data.packCaps?.[cn];
      head.title = `About ${load.kg.toFixed(1)} kg in it (the Codex's weights${load.unweighed ? `; ${load.unweighed} thing${load.unweighed === 1 ? '' : 's'} not weighed yet left out` : ''}), of about ${load.capKg.toFixed(0)} kg it holds${capInfo ? ` (${capInfo.lo.toFixed(0)}–${capInfo.hi.toFixed(0)} kg)` : ''}: from how full appraising it says it is, and when it last refused something as too heavy. Click to fold.`;
    } else if (supplies.data.packFill?.[cn]) {
      // only a fill word so far (no upper bound on what it holds): the word's band, scaled by what's gone in or out since
      const pf = supplies.data.packFill[cn], cap = supplies.data.packCaps?.[cn];
      const f = Math.max(0, Math.min(1, ((pf.band + 0.5) / 7) * (pf.kg > 0 ? load.kg / pf.kg : 1)));
      fill.style.width = `${Math.round(f * 100)}%`;
      fill.style.background = `hsl(${Math.round(120 * (1 - f))}, 55%, 32%)`;
      amt.textContent = `${load.kg.toFixed(1)} kg · ~${Math.round(f * 100)}%`;
      head.title = `About ${load.kg.toFixed(1)} kg in it. Appraised, it said it was "${CONTAINER_FILLED[pf.band]}" (with ${pf.kg.toFixed(1)} kg in it): about ${Math.round(f * 100)}% full now.${cap && cap.lo > 0 ? ` It holds at least ${cap.lo.toFixed(0)} kg.` : ''} It's appraised again once more is in it, to pin down what it holds. Click to fold.`;
    } else {
      fill.style.width = '0';
      amt.textContent = `${load.kg.toFixed(1)} kg · holds ?`;
      head.title = `About ${load.kg.toFixed(1)} kg in it (the Codex's weights${load.unweighed ? `; ${load.unweighed} not weighed yet` : ''}). How much it holds is learnt from appraising it open (it says how full it is) and when it refuses something ("…is too heavy."). Click to fold.`;
    }
    { const c = cn; window.setTimeout(() => packFillDue(c), 2000); }
    if (isKeptItem(cn)) name.append(keepLock());
    head.append(fill, name, amt);
    const body = document.createElement('div'); body.className = 'pack-body here-row here-inside-row';
    sec.append(head, body);
    dropTarget(sec, cn);
    after?.after(sec); after = sec;
    if (!b.contents.length) { const e = document.createElement('div'); e.className = 'pack-empty'; e.textContent = 'Empty.'; body.append(e); continue; }
    row = body;
    coins = []; litter = [];
    for (const it of b.contents) card(it.name, it.count, cn, '', undefined, !!it.atLeast);
    lumpCard(row, '🦴', `odds and ends ×${lumpCount(litter)}`, litter);
  }
  initPanelFolding();
  if (invFolded) for (const el of under) el.hidden = true;
}

/**
 * Claude Control, at the bottom of the room panel: what Claude (or ScottMud for it) is doing, the Stop /
 * Resume button, a toggle for each mode, and Claude's question when it asks one, as buttons.
 */
const JOB_NAMES: Record<string, string> = { explore: 'exploring', describe: 'describing the room', maintain: 'doing maintenance', shoprun: 'on a shop run', grind: 'grinding', guide: 'guiding you through a quest', hint: 'working out a hint', quests: 'reading the quest orb', library: 'reading books', connections: 'settling connections', plain: 'answering', pickquests: 'choosing quests' };
let ccShown = '';
/** The Claude bar's modes (Explore, Grind, Loot or Sell): lit while on, a click turns one on or off. Also the skill grid's. */
function claudeModeList(job: string | null) {
  const m: { key: string; label: string; on: boolean; tip: string; toggle: () => void; cls?: string }[] = [
    { key: 'explore', label: claudePanel.armedJob === 'explore' ? 'Explore…' : 'Explore', on: job === 'explore' || claudePanel.armedJob === 'explore', tip: 'Claude explores this zone: describes every room and tests every exit. A click asks first for anything Claude should know (Enter to start, an empty Enter just starts; Esc cancels). Click again while it runs to stop after the room it\'s in.', toggle: () => { if (job === 'explore') $('claude-stop').click(); else if (claudePanel.armedJob === 'explore') claudePanel.disarm(); else if (!claudeBusy()) claudePanel.arm('explore', BUILTIN_PROMPTS.explore, 'exploring'); else tell('Claude is busy: stop it first.'); } },
    { key: 'grind', label: 'Grind', on: grind.active, tip: 'Grind mode here: after each kill, attack the next mob in the room, and, with Loot on, turn the Loot button into Sell when he\'s over taxed (looting is the Loot toggle\'s)', toggle: () => (grind.active ? grindStop() : grindAsk('')) },
    sellStage !== 'none'
      ? { key: 'loot', label: { due: 'Sell', waiting: 'Waiting…', selling: 'Selling…', back: 'Resume Grind', none: '' }[sellStage], on: sellStage === 'waiting' || sellStage === 'selling', cls: sellStage === 'due' ? 'due' : sellStage === 'back' ? 'back' : '',
        tip: { due: 'Scar is loaded: sell. Waits for the fight (and Claude) to finish, then Claude walks him to the shop and sells.', waiting: 'Waiting for the fight (or Claude) to finish before the shop run: click to call it off', selling: 'Claude is walking to the shop and selling (Stop ends it)', back: 'Walk him back to the room he left from, and grind on', none: '' }[sellStage], toggle: () => sellButton() }
      : { key: 'loot', label: 'Loot', on: lootMode, tip: 'Loot: every kill\'s corpse is looted ("get all from corpse", then into his pack), whatever else is on. Off: corpses are left alone, except that anything imbued (unusual, peculiar or exotic) is still taken. Remembered.', toggle: () => setLootMode(!lootMode) },
  ];
  return m;
}
function renderClaudeControl() {
  if (REPLAY) return; // (a replay draws nothing: REPLAY.md)
  const status = document.getElementById('cc-status'), modes = document.getElementById('cc-modes'), q = document.getElementById('cc-question');
  if (!status || !modes || !q || !claudePanel) return;
  const job = claudePanel.running ? claudePanel.job : null;
  const st = agent?.status;
  status.textContent = job ? `Claude is ${JOB_NAMES[job] ?? job}…` : st?.state === 'paused' ? `Claude is paused: ${st.reason ?? ''}` : claudeControl() ? `Claude is ${claudeControl()}` : '';
  status.hidden = !status.textContent; // (nothing said while Claude is idle)
  status.classList.toggle('cc-busy', !!job || !!claudeControl());
  // the modes: lit while on; a click turns one on or off
  const m = claudeModeList(job);
  const sig = m.map(x => `${x.key}:${x.on}:${x.label}:${x.cls ?? ''}`).join(',');
  if (sig !== ccShown) {
    ccShown = sig;
    modes.replaceChildren(...m.map(x => { const b = document.createElement('button'); b.type = 'button'; b.className = `cc-mode${x.on ? ' on' : ''}${x.cls ? ` ${x.cls}` : ''}`; b.textContent = x.label; b.title = x.tip; b.onclick = () => { x.toggle(); window.setTimeout(renderClaudeControl, 50); }; return b; }));
  }
  // Claude's question, as buttons (the keyboard still works in the window too)
  const ask = claudePanel.question;
  q.hidden = !ask;
  if (ask && q.dataset.sig !== `${ask.title}|${ask.items.length}`) {
    q.dataset.sig = `${ask.title}|${ask.items.length}`;
    const t = document.createElement('div'); t.className = 'cc-q-title'; t.textContent = ask.title;
    const row = document.createElement('div'); row.className = 'cc-q-row';
    ask.items.forEach((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = `cc-q-opt${i === 0 ? ' primary' : ''}`; b.textContent = c.title; if (c.detail) b.title = c.detail; b.onclick = () => claudePanel.choose(i); row.append(b); });
    const x = document.createElement('button'); x.type = 'button'; x.className = 'cc-q-dismiss'; x.textContent = '✕'; x.title = 'Set it aside'; x.onclick = () => claudePanel.dismissQuestion();
    row.append(x);
    q.replaceChildren(t, row);
  }
  if (!ask) delete q.dataset.sig;
  // the game's input says where its typing goes (logged off: to Claude, but for walking the map)
  const gi = document.getElementById('input') as HTMLInputElement | null;
  if (gi) { const ph = connected ? 'Game  ·  Tab: Claude' : 'Offline: to Claude (directions and look walk the map)  ·  Tab: Claude'; if (gi.placeholder !== ph) gi.placeholder = ph; }
  // Maintain: an action, run and done (Stop stops it); while it runs it says so
  // Hint: a push-button (one answer, then done)
  const hb = document.getElementById('cc-hint') as HTMLButtonElement | null;
  if (hb) { const h = job === 'hint'; hb.textContent = h ? '💡 Thinking…' : '💡 Hint'; hb.disabled = h; }
  const mb = document.getElementById('cc-maintain') as HTMLButtonElement | null;
  if (mb) {
    mb.hidden = connected; // (maintenance is for offline: it starts by itself when Scar leaves the game)
    const running = job === 'maintain';
    mb.textContent = running ? '🔧 Maintaining…' : '🔧 Maintain';
    mb.disabled = running || (!!job && !running);
    mb.title = running ? 'Claude is doing maintenance: Stop ends it' : job ? 'Claude is busy: Maintain when it\'s done' : 'Upkeep from what\'s saved: connections, questions, quests, areas, style guides (never paints). Runs until done; Stop ends it early';
  }
}

/** The people last seen in each room's contents (this session). */
const roomPeople = new Map<string, string[]>();
/** How many of each living thing are in a room, from its contents, then kept up between looks: one fewer
 *  when one dies or leaves, one more when one arrives (so a bare "kill" moves on to the next). */
const livingCount = new Map<string, Map<string, number>>();
function livingMoved(line: string, roomId: string) {
  shipLine(line, roomId);
  const mv = movedLine(line);
  const m = mv ? ([line, mv.who.replace(/^(?:The |An? )/, ''), mv.dir === 'in' ? 'arrives' : 'leaves'] as unknown as RegExpExecArray) : /^(?:The |An? )?(.+?) (died|leaves\b.*|arrives\b.*|flees\b.*|panics and flees\b.*)\.?$/i.exec(line);
  if (!m || /^You\b/.test(line)) return;
  const desc = counted(m[1]).desc;
  const n = livingCount.get(roomId) ?? new Map<string, number>();
  const people = roomPeople.get(roomId) ?? [];
  if (/^arrives/i.test(m[2])) { n.set(desc, (n.get(desc) ?? 0) + 1); if (!people.includes(desc)) roomPeople.set(roomId, [...people, desc]); }
  else if (people.includes(desc)) n.set(desc, Math.max(0, (n.get(desc) ?? 1) - 1));
  else return;
  livingCount.set(roomId, n);
}
/** The things lying in each room's contents, last seen (this session). */
const roomItems = new Map<string, string[]>();

/**
 * An object examined (by you or Claude): appraised too, out of sight, so it's filed in the Codex · Objects
 * (an appraise is what files it). Only something Scar carries or that lies in the room he's in: examining
 * a wall or the sky sends nothing. Not again once it's been appraised at his skill now.
 */
const appraisingNow = new Set<string>();
/**
 * Which object an examine meant: one Scar carries or that lies in the room, whose name every word of the
 * command fits the way the game's own matching does ("pack" fits "leather backpack", "vest" fits "crude
 * leather vest"); where several fit, the one the reply's first line names.
 */
function examinedObject(target: string, reply: string, roomId: string, heldOnly = false): string | undefined {
  const words = target.toLowerCase().replace(/\s+(?:in|on|from)\s+.*$/, '').split(/\s+/).filter(w => !/^(?:the|a|an|my|\d+|first|second|third)$/.test(w));
  if (!words.length) return undefined;
  // (the game only appraises what Scar holds: with heldOnly, nothing in a container or on the floor)
  // (what he wears and wields is his too: putting it on takes it off the carried list, and the game appraises it)
  const carried = [...(supplies?.data.carried ?? []).map(c => c.name), ...(supplies?.data.worn ?? []), ...(supplies?.data.wielded ?? []), ...(heldOnly ? [] : Object.values(supplies?.data.containers ?? {}).flatMap(b => b.contents.map(c => c.name)))];
  const names = [...new Set([...carried, ...(heldOnly ? [] : roomItems.get(roomId) ?? [])].map(n => oneOfItem(n)))];
  const fits = (n: string) => words.every(w => n.split(/[\s-]+/).some(x => x === w || x.endsWith(w) || x.startsWith(w) || x === `${w}s` || `${x}s` === w));
  const found = names.filter(fits);
  if (found.length <= 1) return found[0];
  const first = reply.split('\n')[0].toLowerCase();
  return found.find(n => first.includes(n.split(' ').pop()!)) ?? found[0];
}
function objectFromExamine(e: { cmd: string; reply: string; roomId: string; by?: string }) {
  herbFromExamine(e.cmd, e.reply);
  if (!equipment || !connected) return;
  const m = /^(?:exa|examine|x|look at|l at)\s+(.+)$/i.exec(e.cmd.trim());
  if (!m || !e.reply.trim() || looksLiving(e.reply) || USELESS.test(e.reply.trim())) return;
  const name = examinedObject(m[1], e.reply, e.roomId, true);
  if (!name || (junk(name) && !/\bis made to be worn\b|\bcan be wielded\b/i.test(e.reply))) return; // (gear by its examine: describeFollow)
  equipment.learnWords(name, splitOrdinal(m[1])?.rest ?? m[1], true); // (the game took it: the examine worked)
  if (appraisingNow.has(name)) return;
  const known = equipment.find(name);
  if (known?.readings.length) { if (ownsSpare(known)) compareWithMine(known); return; }
  if (e.by === 'player') return; // (codex maintenance appraises it itself, after its hints)
  appraisingNow.add(name);
  appraiseObject(name, reply => { appraisingNow.delete(name); const it = equipment!.appraised(name, reply); supplies?.keepFromText(it?.name ?? name, reply); if (it && ownsSpare(it)) compareWithMine(it); });
}
/** Why a described room is due another look (empty: it isn't). */
function roomStale(r: Room): string[] { return staleWhy(r, s => growth?.trained(s) ?? 0); }

/** The way Scar walked into the room he's in ("north", "enter gate"): which view of it to show. */
const entry: { roomId: string | null; facing?: string; prev: string | null } = { roomId: null, prev: null };
window.setInterval(() => {
  if (!mapper) return; // (still starting: the map isn't loaded yet)
  const cur = mapper.current?.id ?? null;
  if (cur === entry.roomId) return;
  const from = entry.roomId ? mapper.data.rooms[entry.roomId] : undefined;
  const exit = from ? Object.entries(from.exits).find(([, to]) => to === cur)?.[0] : undefined;
  entry.prev = entry.roomId; entry.roomId = cur; entry.facing = exit ? normalizeDir(exit) : undefined;
  if (entry.facing && !mapper.lead.ahead && planarAngle(entry.facing) !== null) { walkMode.heading = entry.facing; if (walkMode.on) applyHeading(); }
  if (pictures && cur && shownRoom()?.id === cur) pictures.show(shownRoom());
}, 250);
/** Claude's style guide for an art group: saved, then its rooms without a picture painted to it (never one that has a picture). */
async function setArtStyle(zone: string, guide: string, anchor?: string) {
  const name = artGroupName(zone);
  if (zone.startsWith('area:') ? !mapper.area(zone.slice(5)) : zone.startsWith('stretch:') ? !stretchFor(zone) : !mapper.zone(zone)) throw new Error(`No area "${zone}".`);
  if (anchor && (!mapper.data.rooms[anchor] || artGroup(mapper.data.rooms[anchor]) !== zone)) throw new Error(`Room ${anchor} isn't in ${name}.`);
  artStyles.zones[zone] = { guide: guide.trim(), anchor: anchor || artStyles.zones[zone]?.anchor, at: new Date().toISOString() };
  saveArtStyles();
  return { saved: true, area: name, note: 'Saved. Nothing is painted now: an area\'s picture is painted when its last room is described (or by the player); a room\'s, only when the player asks.' };
}

function shownRoom(): Room | null {
  const sel = mapView?.selected ? mapper.data.rooms[mapView.selected] : null;
  return sel ?? mapper.current;
}

/**
 * The Hint button: one hint for the quest Scar is most likely on, from what just happened. What he typed and
 * what the game said lately (a quest just given, something just found), where he is, and the quests touched
 * lately go with it; Claude works out which quest that is, looks up what we know, and answers in a few words.
 * It reads only: no game commands. questId: a hint for that quest (from its page or the Quests panel).
 */
function requestHint(questId?: string) {
  if (!claudePanel || !quests) return;
  const room = mapper.current;
  const lines = agent?.recentLines(80) ?? [];
  const since = Date.now() - 45 * 60_000;
  const open = quests.all.filter(q => q.status !== 'solved');
  const fmt = (q: Quest) => `${q.id}: ${quests.label(q)} (${q.status}${q.summary ? `; ${q.summary.length > 140 ? `${q.summary.slice(0, 137)}…` : q.summary}` : ''})`;
  const touched = open.filter(q => Date.parse(q.updated) > since).sort((a, b) => b.updated.localeCompare(a.updated)).slice(0, 6);
  const here = room ? open.filter(q => q.leads.some(l => l.roomId === room.id) || q.orbRoomId === room.id).slice(0, 6) : [];
  const going = open.filter(q => q.status === 'in_progress').slice(0, 6);
  const named = questId ? quests.get(questId) : undefined;
  const section = (title: string, qs: Quest[]) => (qs.length ? `${title}:\n${qs.map(q => `- ${fmt(q)}`).join('\n')}` : '');
  const prompt = [
    named
      ? `Hint, please, for "${quests.label(named)}" (quest_id ${named.id}).`
      : 'Hint, please. I just pressed the Hint button: most likely I was just given a quest, or found or was told something for one. Work out from the game text below which quest I\'m on right now (what just happened matters most; if it\'s a quest the library doesn\'t have yet, save it, with the game\'s exact words).',
    'Quietly look up what we know (get_quest, find_connections, get_transcript of its rooms, locate_clue with the game\'s exact words, search_map, get_room), then give me the ONE most useful hint to make progress from exactly where I am: the next thing to do, made concrete (where to go, who to ask about what, what to examine, give or say). Our map, transcripts and books are Scar\'s own memory, so use them freely; where nobody knows the answer yet, the likeliest discovery step. Record anything new the game told me (add_quest_lead with the evidence). Send no game commands and don\'t move Scar.',
    'Answer in two or three short lines: first the quest\'s name, then the hint. No walkthrough, no list of options.',
    `Where I am: ${room ? `${(room.short || room.name).replace(/\.$/, '')} (room ${room.id})` : 'unknown'}.`,
    section('Quests touched in the last 45 minutes', touched),
    section('Quests with leads in this room', here.filter(q => !touched.includes(q))),
    section('Quests in progress', going.filter(q => !touched.includes(q) && !here.includes(q))),
    lines.length ? `The last of the game ("> " is what I typed):\n${lines.join('\n')}` : 'No game text yet this session.',
  ].filter(Boolean).join('\n\n');
  if (claudePanel.running && claudePanel.job === 'hint') return;
  if (claudeBusy()) tell(`Hint: Claude is ${JOB_NAMES[claudePanel.job ?? ''] ?? 'busy'}; the hint comes once it's done.`);
  whenIdle(() => claudePanel.ask(prompt, 'hint'));
}

/** What Connections know about a quest: confirmed book passages (a guide when they're a hint or an answer), rooms, open questions. */
function questExtras(questId: string): QuestExtras {
  const ref = `quest:${questId}`;
  const x: QuestExtras = { guides: 0, readings: 0, places: 0, openQuestions: 0, giverKnown: false };
  if (!links) return x;
  for (const l of links.forRef(ref)) {
    if (l.status !== 'confirmed') continue;
    const other = l.a === ref ? l.b : l.a;
    const k = other.slice(0, other.indexOf(':'));
    if (k === 'passage' || k === 'book') { if (l.kind === 'hint_for' || l.kind === 'answers') x.guides++; else x.readings++; }
    else if (k === 'room') x.places++;
    if (l.kind === 'gives_quest') x.giverKnown = true;
  }
  x.openQuestions = links.questions.filter(q => q.status === 'open' && q.about.includes(ref)).length;
  return x;
}

/** The room panel's exit buttons are gone (the compass rose went, and its special-exit buttons with it): exits are on the map. */
function renderExits(_r: Room | null) {
  $('room-other-exits').replaceChildren();
  $('room-nav').hidden = true;
}

/** Map toolbar buttons that act on the selected room are only active when one is selected. */
function updateMapButtons() {
  // Merge needs exactly two rooms picked (click one, Shift+click the other): the first goes into the second.
  const merge = $<HTMLButtonElement>('map-merge');
  const pair = mergePair();
  merge.hidden = !pair;
  if (pair) merge.title = `Merge "${roomTitle(pair[0])}" into "${roomTitle(pair[1])}" (the second room keeps its place on the map)`;
}

/** The two rooms picked for Merge, in the order they were clicked: [merged away, kept]. */
function mergePair(): [Room, Room] | null {
  if (mapView?.multi.size !== 2) return null;
  const [a, b] = [...mapView.multi].map(id => mapper.data.rooms[id]);
  return a && b ? [a, b] : null;
}

/**
 * The direction pad beside the room panel, laid out like a number keypad: the eight directions around, up and down in
 * the middle. A direction is lit when it's an exit where Scar is (as the map knows it); a click goes that way, as if
 * typed.
 */
const PAD: [string, string, string][] = [['northwest', 'nw', '↖'], ['north', 'n', '↑'], ['northeast', 'ne', '↗'], ['west', 'w', '←'], ['', '', ''], ['east', 'e', '→'], ['southwest', 'sw', '↙'], ['south', 's', '↓'], ['southeast', 'se', '↘']];
function renderPad() {
  const box = document.getElementById('room-pad');
  if (!box) return;
  const r = mapper.current;
  const exits = new Set(Object.keys(r?.exits ?? {}).map(e => e.toLowerCase()));
  const btn = (dir: string, short: string, glyph: string, cls = '') => {
    const b = document.createElement('button'); b.type = 'button'; b.className = `pad-btn ${cls}`; b.textContent = glyph;
    const lit = exits.has(dir);
    b.classList.toggle('lit', lit);
    const to = lit && r?.exits[dir] ? mapper.data.rooms[r.exits[dir]!] : undefined;
    b.title = lit ? `${dir}${to ? `: ${roomTitle(to)}` : ' (not explored yet)'}` : `${dir} (no exit known here: tries it anyway)`;
    b.onclick = () => { handleInput(short); focusGame(); };
    return b;
  };
  box.replaceChildren(...PAD.map(([dir, short, glyph]) => {
    if (dir) return btn(dir, short, glyph);
    const mid = document.createElement('div'); mid.className = 'pad-mid';
    mid.append(btn('up', 'u', '▲', 'half'), btn('down', 'd', '▼', 'half'));
    return mid;
  }));  // (a room known to grow herbs: a search for them, under the pad, as if typed (herbSearchCommand reads it))
  const hs = document.getElementById('room-herb-search') as HTMLButtonElement | null;
  if (hs) {
    const h = r?.herbs;
    hs.hidden = h?.spot !== 'spot';
    if (!hs.hidden && h && r) {
      const found = Object.entries(h.found ?? {}).sort((a, b) => b[1].n - a[1].n);
      const ago = h.lastAt ? Math.round((Date.now() - Date.parse(h.lastAt)) / 60_000) : null;
      const odds = herbOdds(r), pct = (x: number) => `${Math.round(x * 100)}%`;
      // (searched out: even a herb of middling difficulty has next to no chance until the room resets)
      const spent = odds ? odds.at(5) < 0.03 : mapper.herbState(r).state === 'spent';
      const back = h.lastAt ? new Date(Date.parse(h.lastAt) + mapper.herbWait()).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
      const want = wantedHere(r);
      hs.classList.toggle('spent', spent);
      hs.classList.toggle('wanted', want.length > 0);
      hs.textContent = spent ? `🌿 Searched out${back ? ` · back ~${back}` : ''}` : `${want.length ? '🎯' : '🌿'} Search for herbs${odds ? ` · ${pct(odds.at(5))}` : ''}`;
      hs.title = [
        'Search here for herbs. Right-click: search for one herb found here.',
        found.length ? `Found here: ${found.map(([n, f]) => `${herbLabel(n)} (${f.n}×)`).join(', ')}.` : herbsOnlyPossible(r) ? 'Herbs may grow here: none found yet, and a room without any gives the same answer.' : 'Herbs grow here (none found yet).',
        ...want.map(n => `🎯 ${herbLabel(n)}: short of it for ${wantedHerbs().get(n)!.join(', ')}.`),
        odds ? `Next search, by the herb's difficulty (not known: the room picks one at random): easy ${pct(odds.at(2))}, middling ${pct(odds.at(5))}, hard ${pct(odds.at(8))}.` : 'His herbalism isn\'t known yet (type "skills"): no odds.',
        odds ? `Searched ${odds.count} (a miss counts 1, a find 2; each costs searched² × 5 against him, std/room/description.c) since the room last reset.` : '',
        ago !== null ? `Last searched ${ago < 1 ? 'just now' : `${ago} min ago`}${spent && back ? `; worth trying again about ${back}` : ''}.` : '',
      ].filter(Boolean).join('\n');
      hs.disabled = !connected;
      hs.onclick = () => { handleInput('search here for herbs'); focusGame(); };
      // (one herb: found here before, by its true name once identified; the game finds it only if he can identify it)
      hs.oncontextmenu = ev => {
        ev.preventDefault();
        if (!found.length) return;
        document.getElementById('inv-menu')?.remove();
        const m = document.createElement('div'); m.id = 'inv-menu'; m.className = 'inv-menu';
        for (const [n] of found.sort((a, b) => Number(wantedHerbs().has(b[0])) - Number(wantedHerbs().has(a[0])))) {
          const b = document.createElement('button'); b.type = 'button';
          const w = wantedHerbs().get(n);
          b.textContent = `${w ? '🎯' : '🌿'} Search for ${herbSearchName(n)}${w ? ` (for ${w.join(', ')})` : ''}`;
          b.onclick = () => { m.remove(); handleInput(`search here for ${herbSearchName(n)}`); focusGame(); };
          m.append(b);
        }
        document.body.append(m);
        m.style.left = `${Math.min(ev.clientX, window.innerWidth - m.offsetWidth - 8)}px`; m.style.top = `${Math.min(ev.clientY, window.innerHeight - m.offsetHeight - 8)}px`;
        const close = (e: MouseEvent) => { if (!m.contains(e.target as Node)) { m.remove(); document.removeEventListener('mousedown', close, true); } };
        document.addEventListener('mousedown', close, true);
      };
    }
  }
}
/** The minimap's bar: "<domain>: <area>" of the room shown (a building's: its door's), the domain alone outside any area. */
function renderMiniTitle(r: Room | null) {
  const el = document.getElementById('mini-title');
  if (!el) return;
  let z = r ? mapper.zone(r.zone) : undefined;
  for (let i = 0; z?.kind === 'interior' && z.parent && i < 6; i++) z = mapper.zone(z.parent);
  const domain = z ? z.continent ?? z.name : '';
  const area = r ? (mapper.area(r.areaId) ?? mapper.submapArea(r.zone))?.name : undefined;
  el.textContent = area && domain ? `${domain}: ${area}` : area ?? domain;
  el.title = el.textContent;
}
/**
 * Redraw the room panel and what hangs off it (inventory, exits, the pad): once a frame, however many things ask for it
 * in one go. A step asked several times over (the map changing, the room's contents, the prompt), and each redrew the
 * inventory too (profiled live 2026-12-23).
 */
let roomFrame = 0;
/** This long after his last step he's taken to have stopped. */
const STILL_MS = 250;
/** How long (ms) until he has stood still for `ms`: 0 when he has. Steps the game hasn't answered are still walking. */
function stillIn(ms: number): number {
  return mapper.lead.ahead ? 100 : Math.max(0, ms - (Date.now() - lastStepAt));
}
function renderRoom() {
  if (REPLAY || roomFrame) return;
  // (walking: the panels take 25 ms and more to redraw, frames the map needs to move smoothly. They wait until he has
  // stopped for a moment, and show the room he stopped in)
  const go = () => {
    const still = stillIn(STILL_MS);
    if (still > 0) { roomFrame = window.setTimeout(go, still); return; }
    roomFrame = requestAnimationFrame(() => { roomFrame = 0; renderRoomNow(); });
  };
  go();
}
function renderRoomNow() {
  renderPad();
  updateMapButtons();
  renderShipBar();
  shopWatch();
  renderIdentifyButton(); // (someone here who names herbs or not)
  const r = shownRoom();
  renderMiniTitle(r);
  pictures?.show(r);
  roomDetails?.refresh();
  // The magnifying glass on the map describes the room you're in; while Claude describes, it pulses and clicking stops it.
  const describe = $<HTMLButtonElement>('map-describe');
  const describing = !!claudePanel?.running && claudePanel.job === 'describe';
  describe.classList.toggle('describing', describing);
  if (describing) {
    describe.hidden = false;
    describe.disabled = false;
    describe.title = 'Claude is describing the room. Click to stop it.';
  } else {
    const st = r ? exploreStatus(r) : 'none';
    // (a room already fully described, or with nothing to describe, has no button: there's nothing left to do)
    describe.hidden = !r || r !== mapper.current || !claudePanel || st === 'described' || st === 'nothing';
    describe.disabled = claudeBusy();
    describe.title = st === 'partial' ? 'Finish describing this room'
      : 'Describe this room: Claude examines everything here, talks to NPCs, reads any books, tests for hidden exits and writes it up';
  }
  // Genesis rooms often have no short name: the "name" is the first paragraph of the description.
  // Then the heading is its first sentence, and the full description follows (never cut, never twice).
  const flat = (t: string) => t.replace(/\s+/g, ' ').trim();
  const name = r ? flat(r.name) : '';
  const desc = r ? r.desc : '';
  const longName = name.length > 80;
  const heading = longName ? (name.match(/^.{20,}?[.!?](?=\s|$)/)?.[0] ?? name.slice(0, 80) + '…') : name;
  $('room-name').textContent = r ? (r.short || heading) : '—';
  $('room-name').title = r ? name : '';
  renderLandTime();
  // the room's name: the Room panel's title (the map no longer carries it)
  $('map-roomname').hidden = true;
  const roomHead = $('room-head');
  roomHead.textContent = r ? (r.short || heading).replace(/\.$/, '') : 'Room';
  roomHead.title = r ? name : '';
  $('room-desc').textContent = longName && !flat(desc).startsWith(name) ? `${r!.name}\n\n${desc}`.trim() : desc;
  renderHere();
  renderInventory();
  renderExits(r);
}

// ------------------------------------------------------------------ input & keys
const history: string[] = [];
/** A bare step (n, northwest, u, out…): not kept in the command history, so ↑ brings back commands worth repeating. */
const STEP_CMD = /^\s*(?:n|s|e|w|ne|nw|se|sw|u|d|north|south|east|west|northeast|northwest|southeast|southwest|up|down|in|out)\s*$/i;
let histIdx = -1;

const NUMPAD: Record<string, string> = {
  Numpad8: 'n', Numpad2: 's', Numpad4: 'w', Numpad6: 'e', Numpad7: 'nw', Numpad9: 'ne', Numpad1: 'sw', Numpad3: 'se',
  Numpad5: 'look', NumpadAdd: 'u', NumpadSubtract: 'd',
};

function setupInput() {
  const input = $<HTMLInputElement>('input');
  input.addEventListener('keydown', e => {
    if (NUMPAD[e.code] && !serverEchoes && !editor.open) { e.preventDefault(); sendTyped(NUMPAD[e.code]); return; }
    // Tab: over to the Claude input (Tab there comes back)
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey) { e.preventDefault(); $<HTMLInputElement>('claude-input').focus(); return; }
    // "/" on an empty game prompt: commands live in the Claude input now (it shows the list)
    const allSelected = input.selectionStart === 0 && input.selectionEnd === input.value.length; // the kept last command
    if (e.key === '/' && (!input.value || allSelected) && !serverEchoes && !editor.open && !PASSWORD_RE.test(lastLine) && claudePanel) { e.preventDefault(); claudePanel.startSlash(); return; }
    if (e.key === 'Enter') {
      e.preventDefault();
      const line = input.value;
      const secret = serverEchoes || PASSWORD_RE.test(lastLine), writing = editor.open;
      handleInput(line);
      if (document.activeElement?.id === 'claude-input') { input.value = ''; histIdx = -1; return; } // (it went to Claude)
      if (!secret && line.trim() && !STEP_CMD.test(line) && history[history.length - 1] !== line) history.push(line);
      if (history.length > 500) history.shift();
      histIdx = -1;
      if (settings.keepInput && !secret && !writing) input.select(); else input.value = '';
      output.scrollToBottom();
    } else if (walkMode.on && !editor.open && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && /^Arrow(?:Up|Down|Left|Right)$/.test(e.key) && (e.key === 'ArrowUp' || e.key === 'ArrowDown' || input.selectionStart === input.selectionEnd && input.value === '' || input.selectionStart === 0 && input.selectionEnd === input.value.length)) {
      // walk mode: the arrows walk (←/→ still move the caret while you're typing a command)
      e.preventDefault();
      walkKey(e.key);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!history.length) return;
      histIdx = histIdx < 0 ? history.length - 1 : Math.max(0, histIdx - 1);
      input.value = history[histIdx];
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx < 0) return;
      histIdx++;
      if (histIdx >= history.length) { histIdx = -1; input.value = ''; } else input.value = history[histIdx];
    } else if (e.key === 'PageUp') { e.preventDefault(); output.page(-1); }
    else if (e.key === 'PageDown') { e.preventDefault(); output.page(1); }
    else if (e.key === 'Escape') { stopLooting('you pressed Esc'); if (walk.active || walk.queue.length || voyage) walk.stop(); output.scrollToBottom(); }
    else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && input.value === '') {
      e.preventDefault(); tell(undoMap());
    }
  });
  // Typing anywhere focuses the input (except in other fields / dialogs).
  document.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    if (t.closest('input, textarea, select, dialog')) return;
    if (walkMode.on && !editor.open && !e.altKey && !e.metaKey && !e.ctrlKey && /^Arrow(?:Up|Down|Left|Right)$/.test(e.key)) { e.preventDefault(); walkKey(e.key); return; }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key.length === 1 || NUMPAD[e.code]) input.focus();
  });
  input.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); } });
  // Don't steal focus while selecting text to copy. (A click in the game window goes back to whichever input is in use.)
  $('output').addEventListener('mouseup', () => { if (!window.getSelection()?.toString()) activeInput().focus(); });
  // A click on free space anywhere else (the panels' text, the gaps between, a heading): back to the input in use,
  // the game's or Claude's (no switching), with what's in it selected. Not on anything that does something (a
  // button, a card, a link, the map, a divider, an open window), nor while selecting text.
  document.addEventListener('mouseup', e => {
    if (e.button !== 0 || window.getSelection()?.toString()) return;
    const t = e.target as HTMLElement | null;
    if (!t || !(t instanceof HTMLElement)) return;
    if (t.closest('#output-wrap, #map-wrap, dialog, .ctx-menu, input, textarea, select, button, a, summary, label, [contenteditable], [tabindex], [onclick], .pane-split, #stack-size, #divider, #divider2, .clickable, .here-fold, .here-fixed-toggle, #cc-question')) return;
    for (let el: HTMLElement | null = t; el; el = el.parentElement) { if (el.onclick || el.oncontextmenu || getComputedStyle(el).cursor === 'pointer') return; }
    const inp = activeInput();
    inp.focus(); inp.select();
  });
}

/** The input in use: Claude's after Tab (until Tab again or the game's is clicked), else the game's. */
function activeInput(): HTMLInputElement {
  return $<HTMLInputElement>(document.getElementById('input-row')?.classList.contains('claude-active') ? 'claude-input' : 'input');
}

function openSearch() {
  const bar = $('search-bar'), inp = $<HTMLInputElement>('search-input');
  bar.hidden = false; inp.focus(); inp.select();
}

function setupSearch() {
  const bar = $('search-bar'), inp = $<HTMLInputElement>('search-input'), count = $('search-count');
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') { const n = output.search(inp.value, !e.shiftKey); count.textContent = n ? `${n} matches` : 'No matches'; }
    if (e.key === 'Escape') { bar.hidden = true; output.clearSearch(); count.textContent = ''; output.scrollToBottom(); $('input').focus(); }
  });
}

// ------------------------------------------------------------------ layout bits
function setupLayout() {
  if (navigator.platform.toLowerCase().includes('mac')) document.body.classList.add('mac');
  // Quests, Library, Players and Connections each open in a window of their own.
  for (const [btn, name] of [['btn-quests', 'quests'], ['btn-library', 'library'], ['btn-players', 'players'], ['btn-npcs', 'npcs'], ['btn-equipment', 'equipment'], ['btn-numbers', 'numbers'], ['btn-guilds', 'guilds']] as const) {
    $(btn).onclick = () => {
      openPop(name, `${name}-dlg`);
      if (name === 'players') playersView?.render();
      if (name === 'npcs') npcsView?.render();
      if (name === 'equipment') equipmentView?.full();
      if (name === 'numbers') numbersView?.render();
      if (name === 'guilds') guildsView?.render();
      if (name === 'quests') questView?.render();
    };
  }
  latencyView = new LatencyView($<HTMLButtonElement>('btn-latency'), $<HTMLDialogElement>('latency-dlg'));
  const leftCol = $('left');
  fitColumns = () => {
    // the game output: exactly the 80 columns Genesis lays its text out for (help pages, the who list, tables;
    // genesis-mudlib's help is written to 80), and no wider. The game panel takes all the rest.
    // (and the panel round the output: its padding and hairline)
    leftMin = output.widthFor(GAME_COLUMNS) + $('output-wrap').offsetWidth - $('output').offsetWidth;
    leftCol.style.width = `${leftMin}px`;
  };
  fitColumns();
  // the minimap: its corner button opens the whole map, with its tools, over the picture (and shrinks it back)
  { const mini = $('mini'), btn = $('mini-expand');
    const icon = (on: boolean) => on
      ? '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M13.5 6.5h-4v-4M9.5 6.5 14 2M2.5 9.5h4v4M6.5 9.5 2 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
      : '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const set = (on: boolean) => { mini.classList.toggle('expanded', on); btn.innerHTML = icon(on); btn.setAttribute('aria-label', on ? 'Restore' : 'Maximize'); btn.title = on ? 'Restore: back to the mini-map' : 'Maximize: the whole map, with its tools'; localStorage.setItem('miniExpanded', on ? '1' : '0'); window.requestAnimationFrame(() => mapView?.draw()); };
    btn.onclick = e => { e.stopPropagation(); set(!mini.classList.contains('expanded')); };
    if (localStorage.getItem('miniExpanded') === '1') set(true);
    // while he's fighting, "exa me" is asked afresh (never the cached answer) once no blow has landed for 5s, again
    // every 10s until it says he's not fighting (the foes' list can't be trusted to empty with several on him)
    let fighting = false, askedAt = 0, asking = false;
    miniCombat = on => {
      if (on === fighting) return;
      fighting = on;
      // (the map stays up in a fight (fightPanels), as the mini-map: the whole map would cover the mobs' column)
      if (on && mini.classList.contains('expanded')) set(false);
    };
    window.setInterval(() => {
      if (!fighting || asking || !connected || REPLAY || Date.now() - encounter.lastAt < 5000 || Date.now() - askedAt < 10_000) return;
      asking = true; askedAt = Date.now();
      infoKnown.delete('exa me'); // (the answer now, not one from before the fight)
      quietly('exa me', reply => { asking = false; if (reply) miniCombat?.(fightingInSelfLook(reply)); }, false, postBattleFold());
    }, 1000);
  }
  // the third column: its width dragged by the gap beside it, and kept
  { const stack = $('stack'), split = $('stack-size'), w = localStorage.getItem('stackW');
    if (w) stack.style.setProperty('--stack-w', w);
    split.addEventListener('mousedown', ev => {
      ev.preventDefault();
      // (the game panel keeps its least)
      const x0 = ev.clientX, was = stack.getBoundingClientRect().width, most = was + $('right-col').getBoundingClientRect().width - 800;
      split.classList.add('dragging');
      const move = (e: MouseEvent) => stack.style.setProperty('--stack-w', `${Math.round(Math.max(170, Math.min(Math.max(170, most), was + x0 - e.clientX)))}px`);
      const up = () => { split.classList.remove('dragging'); document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); localStorage.setItem('stackW', stack.style.getPropertyValue('--stack-w')); };
      document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
    });
  }
  let resizeTimer: number | undefined;
  window.addEventListener('resize', () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(() => { fitColumns(); sendSize(); }, 200); });
}

function sendSize() { const { cols, rows } = output.measure(); mud.resize(cols, rows); }

function applySettings(s: Settings) {
  // Fill in anything missing (older settings files, hand-edited JSON).
  // (saved prompts were retired: drop them from older settings files)
  const old = s as Settings & { prompts?: unknown; promptsAdded?: unknown };
  const hadPrompts = 'prompts' in old || 'promptsAdded' in old;
  delete old.prompts; delete old.promptsAdded;
  s = { ...DEFAULT_SETTINGS, ...s, mapper: { ...DEFAULT_SETTINGS.mapper, ...(s.mapper ?? {}), enabled: true /* mapping is always on */ }, agent: migrateAgent({ ...DEFAULT_SETTINGS.agent, ...(s.agent ?? {}) }) };
  if (hadPrompts) void mud.saveSettings(s);
  settings = s;
  document.documentElement.style.setProperty('--font-size', `${s.fontSize}px`);
  fitColumns(); // (a bigger font, a wider least for the output)
  output.maxLines = s.scrollbackLines;
  if (automation) { automation.setAliases(s.aliases); automation.setTriggers(s.triggers); automation.setSeparator(s.commandSeparator); }
  else automation = new Automation(s.aliases, s.triggers, s.commandSeparator);
  vitals.setRegexes(s.vitals);
  agent?.reconfigure();
  pictures?.keyChanged();
  if (mapper) renderRoom();
  if (mapper) mapper.configure(s.mapper);
}

// ------------------------------------------------------------------ boot
async function main() {
  applySettings(await mud.loadSettings());
  const saved = (await mud.loadMap()) as MapData | null;
  mapper = new Mapper(saved && saved.version === 1 ? saved : emptyMap(), settings.mapper, mapChanged);
  mapper.onLead = () => mapView?.moved(); // (the blue dot stepped, or the game caught up some of the way)
  // (a find at a count where even the easiest herb (difficulty 1) had under a 1-in-200 chance: the room reset since)
  mapper.herbImpossible = count => { const o = herbOdds({ herbs: { spot: 'spot', count, lastAt: new Date().toISOString() } } as Room); return !!o && o.at(1) < 0.005; };
  if (REPLAY) mapper.noUndo = true;
  mapper.inFight = () => { try { return encounter.active; } catch { return false; } };
  // (a fight's command once taken for a way somewhere, when he fled just after: gone)
  { const n = mapper.fixGridLinks(); if (n) tell(`Map: ${n} link${n === 1 ? '' : 's'} filed under the wrong way out (commands sent faster than the game answered) put right by the game's grid.`); }
  // (the game's own map sections: read back from the logs once, then the rooms in no area put in their section's)
  if (!mapper.data.sectionsV1) { const n = mapper.backfillSections(await mud.sectionsFromLogs().catch(() => ({ rooms: {}, titles: {} }))); if (n) tell(`Map: ${n} rooms placed on the game's own map sections, read back from your session logs.`); }
  { const before = Object.values(mapper.data.areas ?? {}).filter(a => a.provisional).length; const n = mapper.areasFromSections(); const made = Object.values(mapper.data.areas ?? {}).filter(a => a.provisional).length - before;
    if (n) tell(`Map: ${n} rooms put in areas by the game's own map sections${made ? `, ${made} of them new areas named as best ScottMud could (Claude names them properly as it explores; rename any yourself)` : ''}.`); }
  { const n = mapper.dropFalsePortals(); if (n) tell(`Map: ${n} exit${n === 1 ? '' : 's'} learnt from a command that never moves him (a cast, a kill…: he fled just after) removed.`); }
  transcriber = new Transcriber(() => settings.mapper.promptRegex, e => { if (!e.minor && e.by === 'player') { const h = hereNow(e.roomId); if (h) e.here = h; } mud.appendTranscript(e); }, e => { search.invalidate(); renderRoom(); dossierFromReply(e); });
  transcriber.load(await mud.loadTranscripts().catch(() => []));
  { const f = await mud.loadStore('roomfixed').catch(() => null) as typeof roomFixed | null; if (f && typeof f === 'object') roomFixed = f; else backfillSightings(transcriber.entries); }
  search = new MapSearch(() => mapper.data, () => transcriber.evidence);
  quests = new QuestBook(await mud.loadStore('quests').catch(() => null), questsChanged);
  window.setTimeout(() => renderQuestPanel(true), 0); // (once the map and links are loaded too)
  // Stand-in names for quests whose real name isn't known yet (quest-aliases.json, written once from the hints)
  const aliases = await mud.loadStore('quest-aliases').catch(() => null) as { aliases?: Record<string, string> } | null;
  if (aliases?.aliases) { const n = quests.applyAliases(aliases.aliases); if (n) tell(`Gave ${n} quests a short stand-in name (until their real names are revealed).`); }
  const lookAgain = (why: string, qs: Quest[]) => {
    tell(`${why}: ${qs.length === 1 ? 'a blocked quest' : `${qs.length} blocked quests`} may be possible now (${qs.slice(0, 4).map(q => quests.label(q)).join('; ')}${qs.length > 4 ? '…' : ''}). ${qs.length === 1 ? 'It\'s' : 'They\'re'} marked ⟳ in Quests.`);
    questView?.render();
  };
  quests.onRecheck = lookAgain;
  growth = new GrowthWatch(() => quests, lookAgain, s => { window.clearTimeout(growthSaveTimer); growthSaveTimer = window.setTimeout(() => mud.saveStore('charstatus', s), 1000); });
  { const a = await mud.loadStore('metime').catch(() => null) as Anchor | null; if (Number.isFinite(a?.lo) && Number.isFinite(a?.hi)) meClock.anchor = { lo: a!.lo, hi: a!.hi }; }
  kaladClock.restore(await mud.loadStore('kaladtime').catch(() => null) as KaladKept | null);
  window.setInterval(renderLandTime, 1000);
  growth.restore(await mud.loadStore('charstatus').catch(() => null));
  finances = new Finances(await mud.loadStore('finances').catch(() => null), () => { window.clearTimeout(financesSaveTimer); financesSaveTimer = window.setTimeout(() => mud.saveStore('finances', finances!.data), 1000); renderFinances(); });
  gameVerbs = new GameVerbs(await mud.loadStore('verbs').catch(() => null), () => { window.clearTimeout(gameVerbsSaveTimer); gameVerbsSaveTimer = window.setTimeout(() => mud.saveStore('verbs', gameVerbs!.data), 3000); });
  combatLog = new CombatLog(await mud.loadStore('fights').catch(() => null), () => { window.clearTimeout(combatSaveTimer); combatSaveTimer = window.setTimeout(() => { mud.saveStore('fights', combatLog!.data); renderSlots(); }, 2000); equipment?.recalc(); mobFactsDirty(); if (equipmentView && isOpen('equipment')) equipmentView.render(); });
  combatLog.onSpellLanded = sp => { if (casting && casting.spell === sp) learnTime(castTimes, sp, Date.now() - casting.at, 'castTimes'); castDone(); }; // (a cast is over when its blow lands: the queued one goes)
  if (combatLog.rolled) void mud.saveStore('fights', combatLog.data); // (older fights rolled together by day: combatlog.ts rollUp)
  // a weapon's own blow message seen for the first time: learnt by its name, its damage fitted from the foe's health
  combatLog.onNewHit = (gear, phrase) => tell(`New blow of the ${gear}: "${phrase}". Its damage will be learnt from the foe's health readings.`);
  { let saveT: number | undefined;
    const raw = await mud.loadStore('xp').catch(() => null) as { rebuiltAt?: string } | null;
    // his guild (guild.json): when he joined, and its tax if he gave it ("/guildtax"); the meter measures it otherwise
    guildInfo = await mud.loadStore('guild').catch(() => null) as XpGuild | null;
    xpMeter = new XpMeter(raw, () => { xpChanges++; window.clearTimeout(saveT); saveT = window.setTimeout(() => mud.saveStore('xp', xpMeter!.data), 3000); },
      undefined, () => guildInfo, (name, layman) => { guildInfo = guildJoined(guildInfo, name, layman, new Date().toISOString()); void mud.saveStore('guild', guildInfo); xpChanges++; renderCharacter(); tell(`Joined ${name}: from now on his guild takes its tax off every kill's experience. ScottMud measures the rate from his next kills (or "/guildtax <percent>" if you know it).`); }); }
  character = new Character(await mud.loadStore('character').catch(() => null), () => { window.clearTimeout(characterSaveTimer); characterSaveTimer = window.setTimeout(() => mud.saveStore('character', character!.data), 1000); renderCharacter(); players?.own(character!.data); });
  if (growth) character.status(growth.status);
  gameVerbs.self = (character.data.name ?? 'scar').toLowerCase();
  renderCharacter();
  stats = new Stats(await mud.loadStore('stats').catch(() => null), () => { window.clearTimeout(statsSaveTimer); statsSaveTimer = window.setTimeout(() => mud.saveStore('stats', stats!.data), 1000); renderStats(); });
  if (growth) stats.status(growth.status); // (the words last seen, until GMCP says them again)
  renderStats();
  renderFinances();
  supplies = new Supplies(await mud.loadStore('supplies').catch(() => null), () => { window.clearTimeout(suppliesSaveTimer); suppliesSaveTimer = window.setTimeout(() => mud.saveStore('supplies', supplies!.data), 1000); window.clearTimeout(inventoryTimer); inventoryTimer = window.setTimeout(() => { renderInventory(); renderSpellBar(); }, 300); },
    () => ({ stomach: vitalWord('food'), con: growth?.status.constitution, fatigue: vitalWord('fatigue') }));
  // (a reading taken while a tested herb's raise was on, before ScottMud knew not to keep one: the test's first reading
  // is his own stat)
  for (const t of Object.values(supplies?.data.herbStatTests ?? {}).flat()) for (const m of t.moved) {
    const r = stats!.data.stats[m.stat as StatKey], at = Date.parse(t.at);
    if (!r?.at || Date.parse(r.at) < at - 120_000 || Date.parse(r.at) > at + 10 * 60_000 || readingWords(m.stat as StatKey, r) !== m.to) continue;
    const adv = ADVANCE.find(a => m.from.startsWith(`${a} `));
    if (adv) stats!.line(`You are ${adv} rising to ${m.from.slice(adv.length + 1)}.`);
  }
  // (the herb store where a human names herbs shown to her, as Scar's log of 2026-12-19 has it ("Herb store", GMCP id
  // aJuZ1.): known before ScottMud learnt to notice it)
  { const hs = mapper.data.rooms['gaJuZ1.']; if (hs && !hs.facts?.herbNamer && /^Herb store$/i.test(hs.name)) mapper.learn(hs, 'herbNamer', 'human'); }
  // (the two herb sales in the log of 2026-12-20, before prices were kept: "You got 16 gold and 8 silver coins. You
  // sold four bits of strange moss." and "You got 7 silver and 11 copper coins. You sold five bunch of leaves.")
  if (supplies && !supplies.data.herbPrices) {
    supplies.data.herbPrices = {
      'bit of strange moss': { each: (16 * 144 + 8 * 12) / 4, n: 4, at: '2026-12-20T06:30:00.000Z' },
      'bunch of leaves': { each: (7 * 12 + 11) / 5, n: 5, at: '2026-12-20T06:31:00.000Z' },
    };
    supplies.touch();
  }
  // (lines filed as an herb's own effect before herbOwnLine knew them for something else: the herb cooldown's end, a blow
  // in a fight, a step, his panic wearing off: taken out of the uses kept)
  { const sp = supplies; let n = 0;
    for (const u of Object.values(sp?.data.herbUses ?? {}).flat()) {
      const stray = new Set(u.effects.filter(x => x.kind === 'other' && x.detail && !herbOwnLine(x.detail.trim())).map(x => x.detail!));
      const e = u.effects.filter(x => !(x.kind === 'other' && x.detail && stray.has(x.detail)));
      const l = u.lines.filter(x => !stray.has(x) && !COOLDOWN_READY.test(x.trim()));
      if (e.length !== u.effects.length || l.length !== u.lines.length) { n++; u.effects = e; u.lines = l; }
    }
    if (sp && n) sp.touch(); }
  // (the glowshroom Scar ate on 2026-12-20, before its own effect lines were kept: "Your skin starts to glow a bright
  // white color!", from the session log of 07:10; the log gives no exact time)
  { const sp = supplies, key = herbKey('glowing yellow mushroom'), uses = sp?.data.herbUses?.[key];
    if (sp && !uses?.some(u => u.effects.some(e => e.kind === 'other'))) {
      ((sp.data.herbUses ??= {})[key] ??= []).push({ at: '2026-12-20T07:40:00.000Z', verb: 'eat', effects: [{ kind: 'other', detail: 'Your skin starts to glow a bright white color!' }], lines: ['Your skin starts to glow a bright white color!'], before: {}, after: {} });
      sp.touch();
    } }
  // (skunk berries: a heal over time, as the player told it on 2026-12-20; eating them the game says only "You gag." and
  // "Your stomach feels a bit queasy.", the healing comes after)
  { const sp = supplies, key = herbKey('handful of small purple berries');
    if (sp && !sp.data.herbTold?.[key]) { (sp.data.herbTold ??= {})[key] = { use: 'healing', text: 'heals over time', at: '2026-12-20T20:00:00.000Z' }; sp.touch(); } }
  // (the tiny black root was filed with what the herbalist said of the red flameroot, on 2026-12-20: Identify had taken
  // "root" out of the qarraba and got the red one. Forgotten, so it's identified again)
  { const sp = supplies, i = sp?.data.herbInfo?.['tiny black root'];
    if (sp && i && /bright red in color/i.test(i.text)) { delete sp.data.herbInfo!['tiny black root']; sp.touch(); } }
  // (the herbalist named the black green-spotted mushroom three times, on 2026-12-19 and 12-20, in a wording ScottMud
  // didn't read then: filed from her words, once)
  { const sp = supplies, key = herbKey('black green-spotted mushroom');
    if (sp && !sp.data.herbInfo?.[key]?.identified) {
      const text = 'This is a small looking mushroom. It has a short, stubby stem, but a large and pointed head. It is black, except for its head which has many green spots. You recognize this as one of the most lethal herbs known. It is nightshade, poisonous in the extreme.';
      (sp.data.herbInfo ??= {})[key] = { ...readHerb(text, 'nightshade'), text, identified: true, trueName: 'nightshade', rev: sp.data.herbalismRev ?? 0, at: '2026-12-20T06:22:17.150Z', told: 'mysterious dark-eyed female human' };
      sp.touch();
    } }
  // herb spots found in the old session logs (scripts/backfill-herb-spots.ts): merged into the map once, then marked applied
  { const hb = await mud.loadStore('herb-backfill').catch(() => null) as { applied?: boolean; aliases?: string[]; rooms?: Record<string, { spot: 'spot' | 'none'; found: Record<string, { n: number; last: string }> }> } | null;
    if (hb?.rooms && !hb.applied && !REPLAY) {
      let n = 0;
      for (const [id, b] of Object.entries(hb.rooms)) {
        const r = mapper.data.rooms[id];
        if (!r) continue;
        const h = (r.herbs ??= { spot: b.spot });
        if (b.spot === 'spot') h.spot = 'spot';
        for (const [name, f] of Object.entries(b.found)) { const x = ((h.found ??= {})[name] ??= { n: 0, last: '' }); x.n = Math.max(x.n, f.n); if (f.last > x.last) x.last = f.last; }
        n++;
      }
      for (const a of hb.aliases ?? []) if (!(supplies.data.herbSearchAliases ??= []).includes(a)) supplies.data.herbSearchAliases.push(a);
      supplies.touch(); mapChanged();
      await mud.saveStore('herb-backfill', { ...hb, applied: true });
      tell(`Herb spots from the old session logs: ${n} rooms put on the map.`);
    } }
  // finds told apart since (scripts/backfill-herb-names.py): each had been kept by its look, shown as whichever herb of
  // that look was known first. The session logs have what the examine said of each: put right once, then marked applied
  { const hn = await mud.loadStore('herb-names-backfill').catch(() => null) as { applied?: boolean; finds?: { room: string; look: string; name: string; at: string }[] } | null;
    if (hn?.finds && !hn.applied && !REPLAY) {
      let n = 0;
      for (const f of hn.finds) if (mapper.herbNamed(f.room, f.look, f.name, f.at)) n++;
      mapChanged();
      await mud.saveStore('herb-names-backfill', { ...hn, applied: true });
      tell(`Herb spots: ${n} finds of herbs that look alike now say which herb each was.`);
    } }
  // what his spells did and what was said of them, from the session logs before ScottMud kept it (scripts/backfill-spell-seen.py)
  { const ss = await mud.loadStore('spell-seen-backfill').catch(() => null) as { applied?: boolean; seen?: Record<string, import('./spelltips').Seen>; about?: Record<string, string>; help?: Record<string, string> } | null;
    const b = supplies.data.spellbook;
    if (ss?.seen && !ss.applied && b && !REPLAY) {
      b.seen = { ...ss.seen, ...b.seen }; b.about = { ...ss.about, ...b.about }; b.help = { ...ss.help, ...b.help };
      supplies.touch();
      await mud.saveStore('spell-seen-backfill', { ...ss, applied: true });
    } }
  // where a thing is worn, when the game didn't say as he put it on: its Codex text ("made to be worn on the chest…")
  supplies.slotGuess = name => {
    const it = equipment?.find(name);
    const text = it ? [it.desc ?? '', ...it.readings.map(r => r.text), ...(it.details ?? []).map(d => d.text)].join(' ') : '';
    const s = slotsFromText(text);
    return s.length ? s : undefined;
  };
  library = new Library(await mud.loadStore('library').catch(() => null), libraryChanged);
  guides = new Guides(await mud.loadStore('guides').catch(() => null));
  { const w = await mud.loadStore('vitals').catch(() => null) as Record<string, string> | null; if (typeof w?.health === 'string') scarHealth.confirm(w.health); vitals.restore(w); }
  let vitalsSaveTimer = 0;
  vitals.onChange = w => { clearTimeout(vitalsSaveTimer); vitalsSaveTimer = window.setTimeout(() => mud.saveStore('vitals', w), 1000); eatIfHungry(); if (tooTired()) eatToRest(); if (encounter.active) encounterView?.render(); };
  links = new Links(await mud.loadStore('links').catch(() => null), linksChanged);
  players = new Players(await mud.loadStore('players').catch(() => null), playersChanged);
  guilds = new Guilds(await mud.loadStore('guilds').catch(() => null), guildsChanged);
  players.onTitle = p => guilds?.saw(p.name!, p.title!, p.titleAt);
  for (const p of players.all) if (p.name && p.status === 'player') {
    // (the titles they had before, from their notes)
    for (const n of p.notes) { const was = /^Title changed: was "(.+?)", now "/.exec(n.text)?.[1]; if (was) guilds.saw(p.name, was, n.at); }
    if (p.title) guilds.saw(p.name, p.title, p.titleAt);
  }
  const convChanged = () => { window.clearTimeout(convSaveTimer); convSaveTimer = window.setTimeout(() => { if (conversations) void mud.saveStore('conversations', conversations.data); }, 2000); };
  conversations = new Conversations(await mud.loadStore('conversations').catch(() => null), convChanged);
  lore = new Lore(await mud.loadStore('lore').catch(() => null), () => { if (lore) void mud.saveStore('lore', lore.data); });
  conversations.self = () => players.self() ?? 'Scar';
  conversations.person = who => {
    const w = who.trim();
    if (!w || w.toLowerCase() === (players.self() ?? '').toLowerCase()) return null;
    const p = players.find(w) ?? players.find(descKey(w));
    if (p) return p.status === 'npc' ? null : { label: players.label(p), id: p.id };
    if (/^[A-Z][a-z']+$/.test(w)) return npcs?.all.some(n => n.name?.toLowerCase() === w.toLowerCase()) ? null : { label: w };
    const k = descKey(w);
    return playerLike(k) && !npcs?.find(k) ? { label: k } : null;
  };
  window.setInterval(() => conversations?.tick(), 30_000);
  npcs = new Npcs(await mud.loadStore('npc-codex').catch(() => null), npcsChanged);
  // a sub-map counts as the map it's in: an NPC's area is the land (or ship) map its rooms are on
  npcs.zoneOf = id => { let z = mapper.zone(mapper.data.rooms[id]?.zone); for (let i = 0; z?.kind === 'interior' && z.parent && i < 20; i++) z = mapper.zone(z.parent); return z?.id; };
  npcs.hereNow = () => mapper.current?.id;
  // a room's territory: its area, else its stretch of road, else the game's map section, else its map (what a class of
  // mob belongs to and is named after: "Orc, Bree orc camp"). Kept until the map next changes
  npcs.territoryOf = id => {
    if (territories.has(id)) return territories.get(id);
    const r = mapper.data.rooms[id];
    let t: { key: string; name: string; sec?: string } | undefined;
    if (r) {
      const a = mapper.areaOf(r), st = a ? undefined : mapper.stretchOf(r.id);
      t = a ? { key: `area:${a.id}`, name: a.name, sec: r.sec }
        : st ? { key: `stretch:${st.id}`, name: mapper.stretchName(st), sec: r.sec }
        : r.sec ? { key: `sec:${r.sec}`, name: mapper.data.sections?.[r.sec]?.title ?? mapper.zoneTitle(r.zone ?? ''), sec: r.sec }
        : r.zone ? { key: `zone:${r.zone}`, name: mapper.zoneTitle(r.zone) } : undefined;
    }
    territories.set(id, t);
    return t;
  };
  npcs.sectionsTouch = (a, b) => mapper.sectionsTouch(a, b);
  npcs.unmix();
  // where a room is: its land (or ship) map and its tile there; a sub-map's rooms stand at the sub-map's tile
  npcs.posOf = id => {
    const r = mapper.data.rooms[id];
    if (!r) return undefined;
    let z = mapper.zone(r.zone), at = { x: r.x, y: r.y, z: r.z };
    for (let i = 0; z?.kind === 'interior' && z.parent && i < 20; i++) { const t = mapper.subTile(z.id); if (t) at = t; z = mapper.zone(z.parent); }
    return z ? { zone: z.id, ...at } : undefined;
  };
  // an NPC put with its template: its fights go with the kind
  npcs.onKindChanged = (from, to) => { combatLog?.rekey(from, to); mobFactsDirty(); };
  // what its special moves take off Scar a fight (learnt from his health readings, combatlog.ts), for its Danger
  npcs.scarStats = scarStatsNow;
  npcs.specialToll = n => {
    const t = combatLog?.specialToll(npcs!.kindKey(n));
    if (!t) return null;
    const fights = Math.max(1, n.fights.filter(f => f.outcome !== 'started').length);
    // (only the uses whose word is learnt are in t.pct: spread over the fights in the same share)
    const share = t.uses / (t.uses + t.unlearnt);
    return { perFight: t.pct / (fights * share), sd: t.sd / (fights * share), uses: t.uses, fights };
  };
  // (new information corrects how NPCs are filed: merged entries take their fights with them; fights filed under a
  // bare description go to the entry it has now; then every entry looked at once more, duplicates merged, mixes split)
  npcs.onMerged = (from, into) => { const k = combatLog?.rekey(from, into) ?? 0; tell(`NPC Codex: ${npcs!.get(into) ? npcs!.label(npcs!.get(into)!) : into}: two entries were one NPC, merged${k ? ` (${k} fight${k === 1 ? '' : 's'} moved with it)` : ''}.`); };
  npcs.onSplit = (from, to) => tell(`NPC Codex: ${npcs!.label(npcs!.get(to)!)} was filed with another NPC that only looks like it; it has an entry of its own now.`);
  npcs.reconcile();
  combatLog?.resolveFoes(desc => { const n = npcs!.find(desc); return n ? npcs!.kindKey(n) : undefined; });
  // every NPC examined before templates: with its template (from its latest examine), named after where it was met
  for (const n of npcs.all) if (!n.template && n.looks.length) { const rid = n.looks.at(-1)!.roomId ?? n.places.at(-1)?.roomId; npcs.assignTemplate(n, placeName(rid), rid ? npcs.territoryOf?.(rid)?.key : undefined); }
  // (a template ScottMud named after a whole zone, "Avenir Dwarf Guard", where its rooms name a place, "Fort Sybarus": renamed. Never one you named.)
  for (const t of Object.values(npcs.templates)) {
    if (t.named || !t.place) continue;
    const m = npcs.members(t)[0];
    const p = m ? placeName(m.looks.at(-1)?.roomId ?? m.places.at(-1)?.roomId) : undefined;
    if (p && p !== t.place && t.name.startsWith(`${t.place} `)) { t.name = `${p}${t.name.slice(t.place.length)}`; t.place = p; npcsChanged(); }
  }
  { const c = await mud.loadStore('roomcontents').catch(() => null) as Record<string, { at: string; parts: string[]; living?: string[] }> | null; if (c && typeof c === 'object') lastContents = new Map(Object.entries(c)); }
  window.setTimeout(() => { backfillContents(); renderHere(); }, 1500);
  if (npcs.dropped) { void mud.saveStore('npc-codex', npcs.data); tell(`Codex · NPCs: ${npcs.dropped} NPC${npcs.dropped === 1 ? '' : 's'} never examined removed (only examined NPCs are kept; write-ups and introductions join them once examined).`); }
  // (a player's creature examined before ScottMud knew the sign: "He is Yanvar's Minion, Moly the Skinwalker.")
  { let k = 0; for (const n of npcs.all) if (!n.owner) { const o = n.looks.length ? ownerIn(n.looks.at(-1)!.text) : null; if (o) { n.owner = o.owner; n.name ??= o.name; n.title ??= o.title; k++; } } if (k) npcsChanged(); }
  equipment = new Equipment(await mud.loadStore('equipment').catch(() => null), equipmentChanged);
  // (once: old readings and quotes relabelled with the skills Scar really had then, from skill-history.json)
  { const n = equipment.relabel(await mud.loadStore('skill-history').catch(() => null)); if (n) console.info(`Codex: ${n} readings and quotes relabelled with Scar's skills at the time.`); }
  equipment.combatOf = it => weaponFights(it);
  equipment.armourBlowsOf = it => combatLog?.blowsTakenIn(it.name) ?? 0;
  equipment.weaponHitsOf = it => combatLog?.hitsWith(it.name) ?? 0;
  equipment.onImbued = it => {
    celebrate();
    tell(`✦ Imbued: the ${it.name} carries ${describeImbuements(it.imbuements ?? [])}. It's kept, and will never be sold.`);
    const carried = (supplies?.data.carried ?? []).find(c => oneOfItem(c.name) === it.name || equipment!.find(oneOfItem(c.name)) === it);
    if (carried && !supplies!.isKept(carried.name)) withHeld(oneOfItem(carried.name), w => claudeSend(`keep ${w}`));
  };
  window.setTimeout(() => { const gone = equipment?.removeWhere(it => junk(it.name)) ?? 0; if (gone) tell(`Codex · Objects: ${gone} entr${gone === 1 ? 'y' : 'ies'} of odds and ends (bones, rocks, broken leavings) taken out.`); }, 2500);
  players.npcIntroduced = (desc, title, roomId) => !playerDesc(descKey(desc)) && !!npcs?.introduced(desc, title, roomId);
  growth!.onTrained = what => { if (/^herbalism$/i.test(what.trim())) herbalismImproved();
    if (/^trad(?:e|ing)$/i.test(what.trim()) && equipment) { equipment.setTrading(tradingNext ?? 'improved'); tradingNext = null; tell(`Scar's trading improved (${equipment.trading}): shop quotes from before are due again.`); return; } if (/appraise\s+object/i.test(what) && equipment) { equipment.setSkill(objectNext ?? `improved`); objectNext = null; tell(`Scar's appraise object improved (${equipment.skill}): readings from now on count for more.`); return; } if (/appraise\s+enemy|^appraise$/i.test(what) && npcs) { npcs.appraiseImproved(appraiseNext ?? undefined); appraiseNext = null; tell(`Scar's appraise enemy improved${npcs.appraise.level ? ` (${npcs.appraise.level})` : ''}: NPCs sized up before are due another "compare stats".`); } };
  players.isKnownNpc = desc => !!npcs?.find(desc) || Object.values(mapper.data.rooms).some(r => (r.findings ?? []).some(f => f.kind === 'npc' && descKey(`${f.item} ${f.description}`).includes(desc)));
  players.self = () => { const l = gmcpLatest.get('char.login') as { name?: string } | undefined; return l?.name; };
  players.onSeen = (p, how) => maybeExamine(p, how);
  // newly named: boards and books read earlier may mention them
  players.onNamed = () => {
    for (const e of transcriber.evidence) if (/^(?:exa|examine|x|read|mread|browse|study)\s|^(?:look|l) at\s/i.test(e.cmd.trim())) {
      const r = mapper.data.rooms[e.roomId];
      players.mentionsIn(e.reply, `"${e.cmd.trim()}" in ${r ? r.name : e.roomName}`, e.roomId);
    }
  };
  // people an older Codex or an old log knew more of: put back once, then marked applied
  { const pb = await mud.loadStore('players-backfill').catch(() => null) as { applied?: boolean; people?: (Pick<Person, 'descs' | 'looks' | 'notes'> & { name: string })[] } | null;
    if (pb?.people && !pb.applied && !REPLAY) {
      for (const x of pb.people) players.restore(x.name, x);
      await mud.saveStore('players-backfill', { ...pb, applied: true });
      tell(`Codex: put back what was on file of ${pb.people.map(x => x.name).join(', ')}.`);
    } }
  if (character) players.own(character.data); // (your own entry, from what's known of you already)
  playerWatcher = new PlayerWatcher(() => players, () => mapper.current?.id);
  correlator = new Correlator({ map: () => mapper.data, quests: () => quests, library: () => library, links: () => links,
    heard: () => { const m = new Map<string, string[]>(); for (const e of transcriber.evidence) if (e.cmd === '(overheard)') { const l = m.get(e.roomId); if (l) l.push(e.reply); else m.set(e.roomId, [e.reply]); } return m; } });
  connView = new ConnectionsView({ links: () => links, cor: () => correlator, open: openRef,
    scanAll: () => scanAllAsync(correlator, links, { map: mapper.data, quests, library }), resolveNow: () => settleConnections(true) });
  links.syncLeads(quests.all); // quest leads that point at a room are links too
  const cx = { connections: (ref: string) => connView?.block(ref) ?? null, connectionCount: (ref: string) => connView?.count(ref) ?? 0 };
  const playerDeps: PlayersViewDeps = { players: () => players, guilds, openGuild: showGuild,
    roomName: id => { const r = mapper.data.rooms[id]; return r ? roomTitle(r) : undefined; }, showRoom: showRoomOnMap,
    picture: p => herePic(playerPicKey(p)), paint: p => paintPlayer(p), painting: p => playerPainting.has(playerPicKey(p)) };
  playersView = new PlayersView($('players-dlg-body'), playerDeps);
  playerCard = new PlayersView($('player-dlg-body'), playerDeps); playerCard.card = true;
  const guildDeps: GuildsViewDeps = { guilds: () => guilds!, players: () => players.all.filter(p => p.name && p.status === 'player'), online: p => !!whoNow?.online.has(p.id), book: g => guildBook(g, library),
    openBook: id => { openPop('library', 'library-dlg'); libraryView?.reveal(id); }, openPlayer: showPlayer };
  guildsView = new GuildsView($('guilds-dlg-body'), guildDeps);
  guildCard = new GuildsView($('guild-dlg-body'), guildDeps); guildCard.card = true;
  for (const k of ['player', 'guild'] as const) { const dlg = cardDlg(k)!;
    dlg.querySelector<HTMLButtonElement>('.item-close')!.onclick = () => dlg.close();
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); }
  whoView = new WhoView($('who-body'), { menu: (ev, p) => void whoMenu(ev, p), players: () => players, now: () => whoNow, filter: () => whoFilter, picture: p => herePic(playerPicKey(p)),
    open: p => showPlayer(p.id) });
  whoView.render();
  const npcDeps: import('./npcsview').NpcsViewDeps = { npcs: () => npcs!, facts: n => mobFacts(n), numbers: n => npcFigures(npcs!, n, mobFacts(n), scarHpEstimate()), rankFacts: n => mobRankFacts(n), copyStats: d => foeRank.get(d)?.stats ?? null,
    unexamined: () => players.all.filter(p => p.status !== 'player' && p.status !== 'npc' && !p.looks.length).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen)),
    roomName: id => { const r = mapper.data.rooms[id]; return r ? roomTitle(r) : undefined; }, showRoom: showRoomOnMap,
    showPerson: id => showPlayer(id),
    domainOf: id => domainOfRoom(id),
    areaOf: id => { const r = mapper.data.rooms[id]; return r ? (mapper.area(r.areaId) ?? mapper.submapArea(r.zone))?.name : undefined; },
    hereArea: () => { const r = mapper.current; return r ? (mapper.area(r.areaId) ?? mapper.submapArea(r.zone))?.name : undefined; },
    sellValue: item => equipment?.sellValue(item) ?? null,
    estimate: item => equipment?.estimatedSellValue(item) ?? null,
    picture: async desc => foePics.get(`mob:${desc}`) ?? mud.imageLoad(`mob:${desc}`).catch(() => null),
    repaint: desc => repaintFoe(desc),
    hereDomain: () => (mapper.current ? domainOfRoom(mapper.current.id) : undefined) };
  npcsView = new NpcsView($('npcs-dlg-body'), npcDeps);
  numbersView = new NumbersView($('numbers-dlg-body'), { scar: scarNumbers, open: (tab, id) => { if (tab === 'npcs') showNpc(id); else showItem(id); },
    rows: tab => tab === 'npcs'
      ? npcs!.all.map(n => ({ id: n.id, name: npcs!.label(n), figs: npcFigures(npcs!, n, mobRankFacts(n), scarHpEstimate()) }))
      : equipment!.all.filter(it => it.slot === (tab === 'weapons' ? 'weapon' : 'armour')).map(it => ({ id: it.id, name: it.name, figs: itemNumbers(it) })) });
  // one NPC's entry in a card over the main window (clicking one anywhere), like an item's
  npcCard = new NpcsView($('npc-dlg-body'), npcDeps);
  npcCard.card = true;
  { const dlg = $<HTMLDialogElement>('npc-dlg');
    dlg.querySelector<HTMLButtonElement>('.item-close')!.onclick = () => dlg.close();
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); }
  backfillNpcs();
  if (equipment && !equipment.all.length) for (const e of transcriber.evidence) if (/^(?:appraise|compare)\s/i.test(e.cmd.trim())) equipFromReply(e.cmd, e.reply);
  // where things were found, read once from the transcripts of everything before
  if (equipment && !equipment.data.sourcesBackfilled) {
    for (const e of transcriber.entries) for (const l of e.reply.split('\n')) itemSources(l, { roomId: e.roomId || undefined, room: e.roomName || undefined, at: e.at });
    lastPaid = null;
    equipment.data.sourcesBackfilled = true;
    equipmentChanged();
  }
  // shop quotes asked for before this was kept ("value shortsword")
  // shop quotes in the recorded game text ("value vest"), so none is asked for twice (one already kept isn't added again)
  if (equipment) for (const e of transcriber.evidence) if (/^value\s/i.test(e.cmd.trim())) for (const l of e.reply.split('\n')) { const o = OFFER.exec(l.trim()); const cc = o ? coinsToCc(o[1]) : undefined; if (o && cc !== undefined) equipment.quoted(o[2].toLowerCase(), cc, e.roomId, e.at); }
  equipmentView = new EquipmentView($('equipment-dlg-body'), { equipment: () => equipment!, wielded: () => [...(supplies?.data.wielded ?? []), ...(supplies?.data.worn ?? [])], picture: name => herePic(`obj:${name}`), repaint: name => repaintObject(name), combat: () => combatLog, foeLabel, scarStat: k => statBounds(k), weapon: it => combatModel.weapon(it), armour: it => combatModel.armour(it), numbers: itemNumbers,
    // (looted: whether the creature had it on, from what its examine showed it wielding or wearing)
    carriedBy: (item, from) => { const n = npcs?.find(from.replace(/^(?:the|an?)\s+/i, '')); if (!n) return undefined; const words = item.toLowerCase().split(' '); const noun = words[words.length - 1]; for (const l of [...n.looks].reverse()) for (const p of l.possessions) { if (!p.toLowerCase().includes(noun)) continue; return /\bwield/i.test(p) ? 'wielded' : /\bwear/i.test(p) ? 'wore' : /\bhold/i.test(p) ? 'held' : 'carried'; } return undefined; } });
  // (an object's own card: its window, and the Shop panel's right-hand pane)
  itemCardDeps = { autoPaint: true, equipment: () => equipment!, wielded: () => [...(supplies?.data.wielded ?? []), ...(supplies?.data.worn ?? [])], picture: name => herePic(`obj:${name}`), repaint: name => repaintObject(name), combat: () => combatLog, foeLabel, scarStat: k => statBounds(k), weapon: it => combatModel.weapon(it), armour: it => combatModel.armour(it), numbers: itemNumbers,
    // (looted: whether the creature had it on, from what its examine showed it wielding or wearing)
    carriedBy: (item, from) => { const n = npcs?.find(from.replace(/^(?:the|an?)\s+/i, '')); if (!n) return undefined; const words = item.toLowerCase().split(' '); const noun = words[words.length - 1]; for (const l of [...n.looks].reverse()) for (const p of l.possessions) { if (!p.toLowerCase().includes(noun)) continue; return /\bwield/i.test(p) ? 'wielded' : /\bwear/i.test(p) ? 'wore' : /\bhold/i.test(p) ? 'held' : 'carried'; } return undefined; } };
  itemCard = new EquipmentView($('item-dlg-body'), itemCardDeps);
  itemCard.reveal('', true);
  { const dlg = $<HTMLDialogElement>('item-dlg');
    dlg.querySelector<HTMLButtonElement>('.item-close')!.onclick = () => dlg.close();
    // (a click outside the card, on the backdrop, closes it)
    dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); }
  const autoExa = $<HTMLInputElement>('players-autoexa');
  autoExa.checked = localStorage.getItem('autoExaminePlayers') !== 'off';
  autoExa.onchange = () => localStorage.setItem('autoExaminePlayers', autoExa.checked ? 'on' : 'off');
  libraryView = new LibraryView({ ...cx, library: () => library, showRoom: showRoomOnMap, roomExists: id => !!mapper.data.rooms[id],
    showTab: () => { openPop('library', 'library-dlg'); } });
  libraryView.render();
  { const a = await mud.loadStore('artstyles').catch(() => null) as { zones?: Record<string, ArtStyle> } | null; if (a?.zones) artStyles = { zones: a.zones }; }
  pictures = new RoomPictures({ mud, release: picUrlDone, settings: () => settings.pictures, shown: shownRoom, notice: t => tell(t), rooms: () => Object.values(mapper.data.rooms),
    // (the room's picture fills the game panel, behind everything on it: the map, small in its corner, isn't drawn over it)
    background: () => { mapView?.draw(); },
    areaName: id => mapper.area(id)?.name ?? null,
    // a map area's own guide, else its zone's (its anchor only from its own)
    // inside a building of an area (a sub-map), the area's guide stands in when the building has none of its own
    area: r => {
      const g = artGroup(r); const own = g ? artStyles.zones[g] : undefined; const sub = mapper.submapArea(r.zone);
      const door = !own && !sub ? doorRoom(r.zone) : undefined; // (a building off a road: the road's look)
      const st = own ?? (r.zone ? artStyles.zones[r.zone] : undefined) ?? (sub ? artStyles.zones[`area:${sub.id}`] : undefined) ?? (door ? artStyles.zones[artGroup(door) ?? ''] : undefined);
      return g && st ? { zone: g, guide: st.guide, anchor: own?.anchor } : undefined;
    },
  });
  // (an area's one picture: painted once the last of its rooms is described)
  mapper.onExplored = r => { if (r.areaId && pictures && !REPLAY) void pictures.areaDescribed(r.areaId); };
  roomDetails = new RoomDetails({
    isOpen: () => !!gamePanels?.isOpen('room'), setOpen: () => gamePanels?.toggle('room', true),
    mapper: () => mapper, places: () => places, domain: domainChoice, setDomain, deleteExit, meditates: r => canMeditate(r),
    changed: roomChanged, ticked: saleTicked, commands: commandsOf, has: roomHas, met: metIn, objects: objectNames, herbs: roomHerbs, holds: (r, c) => holds(c.when, roomState(r)),
    listing: (r, id) => listingDlg.open(r.id, id),
    transcript: id => transcriber.forRoom(id, true),
    showRoom: id => { mapView.reveal(id); renderRoom(); },
  });
  questView = new QuestView({ ...cx, book: () => quests, showRoom: showRoomOnMap, roomExists: id => !!mapper.data.rooms[id], extras: questExtras, guide: requestHint, baseline: (kind, what) => growth?.baseline(kind, what) });
  renderConnections();
  mapView = new MapView($<HTMLCanvasElement>('map'), mapper, $('map-tooltip'));
  mapView.onPicture = true; // (the minimap, on the room's picture)
  mapView.onSelect = () => renderRoom();
  mapView.staleWhy = r => roomStale(r);
  // what each room is, for the map's icons (looked over now and then: menus and write-ups come in as you explore)
  mapView.placeRooms = id => places.rooms(id);
  mapView.steedRoom = () => (supplies?.data.steed && !steedHere() ? steedWatch.roomId ?? null : null);
  window.setTimeout(() => { refreshPlaces(); roomDetails?.refresh(); }, 1500); // (left open when ScottMud was closed: filled now, not at his next step)
  window.setInterval(refreshPlaces, 60_000);
  mapView.marker = r => {
    if (!quests) return null;
    const orb = quests.zoneAtOrb(r.id);
    const rel = quests.forRoom(r.id);
    const why: string[] = [];
    if (textOf(r, 'interest')) why.push(`Of interest: ${textOf(r, 'interest')}`);
    if (orb) why.push(`${orb.name} quest orb`);
    if (rel.length) why.push(`Quest tie-in: ${rel.map(x => quests.label(x.quest)).slice(0, 3).join('; ')}${rel.length > 3 ? ` (+${rel.length - 3})` : ''}`);
    return why.length ? why.join('\n◆ ') : null;
  };
  mapView.onTravel = r => { travelMode = null; travelTo(r); };
  mapView.wantedHerbs = r => wantedHere(r).map(n => `${herbLabel(n)} (short of it for ${wantedHerbs().get(n)!.join(', ')})`);
  mapView.scarMarker = scarMarker;
  // (pictures for the team rows, loaded once each: Scar's portrait, a teammate's, the foe a teammate fights)
  const teamPics = new Map<string, string | null>();
  const teamPic = (key: string): string | null => {
    if (teamPics.has(key)) return teamPics.get(key)!;
    teamPics.set(key, null);
    void herePic(key).then(url => { if (url) { teamPics.set(key, url); encounterView?.render(); } });
    return null;
  };
  encounterView = new EncounterView($('hud-fight'), encounter, {
    team: () => team.mates.map(m => {
      const p = players?.find(m.name);
      const foe = team.fighting().includes(m) ? m.target! : null;
      const mine = !!foe && encounter.focus?.desc === foe;
      const fk = `mob:${foe}`;
      return { name: m.name, leader: m.leader, portrait: p ? teamPic(playerPicKey(p)) : null, word: m.word, fill: m.fill,
        foe: foe ? { label: npcHere(foe, mapper.current?.id)?.name ?? foe, picture: foePics.get(fk) ?? teamPic(fk), mine } : null };
    }),
    assist: i => { const m = team.mates[i]; if (m) assistMate(m, true); },
    autoAssist: () => team.active ? { on: autoAssist, toggle: () => { autoAssist = !autoAssist; localStorage.setItem('autoAssist', autoAssist ? 'on' : 'off'); tell(`Team: auto-assist ${autoAssist ? 'on: Scar joins a teammate\'s fight by himself when idle' : 'off: click a teammate\'s foe to join them'}.`); encounterView?.render(); } } : null,
    picture: f => foePics.get(foeKey(f)) ?? null,
    roster: fightRoster,
    strike: strikeMob,
    label: f => foeNpc(f)?.name ?? f.desc,
    painting: f => foePainting.has(foeKey(f)),
    repaint: f => { void repaintFoe(f.desc); },
    error: f => foeErrors.get(foeKey(f)),
    kills: f => { const n = foeNpc(f); return n ? n.fights.filter(x => x.outcome === 'won').length : null; },
    killTime: f => { const n = foeNpc(f); const t = n && npcs ? npcs.killTime(n) : null; return t ? t.ms : null; },
    worth: f => {
      const n = foeNpc(f);
      const per = n && npcs ? npcs.lootPerCorpse(n, i => equipment?.sellValue(i) ?? null, i => equipment?.estimatedSellValue(i) ?? null) : null;
      return per ? { cc: per.cc, partial: per.unvalued > 0, estimated: per.estimated > 0 } : null;
    },
    // (the map's toolbar stays, at its size, with nothing in it yet: the map's tools don't apply to the fight)
    shown: visible => { autoHerbFights(visible); if (!visible) { casting = null; queued = null; songOnce = null; songRefused.clear(); } renderSpellBar(); if (visible) window.setTimeout(autoSpecials, 500); else { window.setTimeout(refocus, 1500); } if (!visible) for (const k of specialReady.keys()) if (specialReady.get(k) === false && !castWatch) specialReady.delete(k); },
  }, $('hud-team'));
  // the marker follows what Claude is doing: redraw when it changes
  let lastMarker = '';
  window.setInterval(() => {
    const k = JSON.stringify([scarMarker(), claudeControl()]); if (k !== lastMarker) { lastMarker = k; mapView?.draw(); claudePanel?.refreshButton(); }
  }, 400);
  mapView.onNotice = t => tell(t);
  // (a searched-out herb spot turns green again when its wait is over: the map looks again each minute)
  window.setInterval(() => { if (Object.values(mapper.data.rooms).some(r => r.herbs?.lastAt && Date.now() - Date.parse(r.herbs.lastAt) < mapper.herbWait() + 120_000)) mapView?.draw(); }, 60_000);
  mapper.ev = {
    responded: (id, cmd, outcome, message) => {
      const from = playerSent.get(id);
      playerSent.delete(id);
      if (playerSent.size > 200) playerSent.clear();
      // a move of yours (or the walker's) refused where the map knows another way through ("knock" at
      // Bree's gate by night): do that instead, and carry on as if the move had worked
      const here = outcome === 'refused' && from !== undefined && mapper.current?.id === from ? mapper.current : null;
      // (a gate shut or open, not as thought: over it, or through it. Once: what was sent instead isn't swapped back)
      const door = fallbackSent.has(id) ? null : mapper.doorInstead(here, cmd, message);
      const fb = door ? [door] : mapper.fallbackFor(here, cmd);
      if (fb.length) {
        tell(`("${cmd}" was refused here: trying "${fb.join('", "')}", which gets you through)`);
        let last = -1;
        for (const c of fb) last = sendCommand(c);
        if (last >= 0) { fallbackSent.add(last); if (walk.waiting === id) walk.waiting = last; }
        const done = responders.get(id);
        if (done) { responders.delete(id); if (last >= 0) responders.set(last, done); else done(message); }
        return;
      }
      if (fallbackSent.delete(id) && outcome === 'not-a-move') outcome = 'refused'; // the fallback didn't get you through either
      const done = responders.get(id);
      if (done) { responders.delete(id); done(message); }
      if (outcome === 'refused' && !walk.active && walk.stoppedOn < 0 && id !== walk.stoppedOn) {
        // Manual move refused: say so quietly, with the game's reason. "Marked" only when the map did mark the exit
        // refused (red): not for a passing reason like "You are too tired to move in that direction.", nor an answer
        // that wasn't the game turning him back (mapper.ts isRefusal). It said "marked" for every one (2026-12-28).
        const d = normalizeDir(cmd), marked = !!mapper.current?.blocked?.[d] && mapper.current.blocked[d] === message;
        const why = message && message !== '(no response)' ? `: ${message.length > 90 ? message.slice(0, 90) + '…' : message}` : '';
        tell(`(map: "${cmd}" didn't move you${why}${marked ? ' (marked as refused on the map)' : ''})`);
      }
      walk.onResponse(id, cmd, outcome, message);
    },
    closed: id => { agent.onClosed(id); transcriber.closed(id); },
    recovered: id => { if (id !== walk.stoppedOn) tell('(map: that move worked after all — map corrected)'); walk.onRecovered(id); },
    notice: text => tell(text),
  };

  $('map-up').onclick = () => mapView.changeLevel(1);
  $('map-down').onclick = () => mapView.changeLevel(-1);
  // Right-click a room (or one of a picked group): Raise, Lower, Delete.
  const menu = $('map-menu');
  // (out to the page itself: inside the mini-map, whose blur makes it the box a fixed menu is placed in and cut to, it
  // opened in the wrong place and out of sight)
  document.body.append(menu);
  const closeMenu = () => { menu.hidden = true; if (mapView.hotLink) { mapView.hotLink = null; mapView.draw(); } };
  window.addEventListener('mousedown', e => { if (!menu.hidden && !menu.contains(e.target as Node)) closeMenu(); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);
  // up or down a level: rooms (with the sub-maps picked with them), or a sub-map's tile alone
  const shiftLevel = (rooms: Room[], dz: number, tiles: string[] = rooms.length > 1 || mapView.multi.has(rooms[0]?.id) ? [...mapView.multiTiles] : []) => {
    const ids = [...new Set(rooms.flatMap(r => mapper.lockMates(r.id)))]; // a locked block moves whole
    const what = ids.length > 1 || tiles.length > 1 || (ids.length && tiles.length) ? 'those' : ids.length ? 'that room' : 'that sub-map';
    if (!mapper.moveRooms(ids, 0, 0, dz, tiles)) { tell(`Can't move ${what} ${dz > 0 ? 'up' : 'down'}: something is already in the way on that level. Move it aside first.`); return; }
    mapView.showLevel(ids.length ? mapper.data.rooms[ids[0]].z : mapper.subTile(tiles[0])!.z);
  };
  const deleteRooms = (rooms: Room[]) => {
    const what = rooms.length > 1 ? `these ${rooms.length} rooms` : `room "${roomTitle(rooms[0])}"`;
    if (!confirm(`Delete ${what} from the map? (Undo brings ${rooms.length > 1 ? 'them' : 'it'} back.)`)) return;
    for (const r of rooms) { quests.remapRoom(r.id, null); library.remapRoom(r.id, null); links.remapRoom(r.id, null); players.remapRoom(r.id, null); }
    mapView.selected = null;
    mapView.multi.clear(); mapView.multiTiles.clear();
    mapper.deleteRooms(rooms.map(r => r.id));
  };
  mapView.onContextMenu = (rooms, x, y) => {
    const n = rooms.length;
    const item = (label: string, act: () => void, cls?: string) => {
      const b = document.createElement('button');
      b.textContent = label;
      if (cls) b.className = cls;
      b.onclick = () => { closeMenu(); act(); };
      return b;
    };
    const title = document.createElement('div');
    title.className = 'ctx-title';
    title.textContent = `${n} rooms`; // (one room: no heading, the map shows which)
    // a berth or a ship's gangway: where it has taken you (each one's map)
    const transits = n === 1 ? Object.entries(rooms[0].transit ?? {}).flatMap(([ex, tr]) => tr.dests.filter(d => mapper.data.rooms[d]).map(d => {
      const z = mapper.zoneOf(d);
      return item(`⚓ "${ex}" → ${roomTitle(mapper.data.rooms[d])}${z ? ` (${z.name})` : ''}`, () => { mapView.reveal(d); renderRoom(); });
    })) : [];
    // a door into (or out of) a building's sub-map: show that map
    const doors = n === 1 ? Object.entries(rooms[0].exits).flatMap(([ex, to]) => {
      const t = to ? mapper.data.rooms[to] : undefined;
      if (!t || rooms[0].transit?.[ex] || t.zone === rooms[0].zone) return [];
      const z = mapper.zone(t.zone);
      if (z?.kind !== 'interior' && mapper.zone(rooms[0].zone)?.kind !== 'interior') return [];
      return [item(`${z?.kind === 'interior' ? '▦' : '↩'} "${ex}" → ${z?.name ?? roomTitle(t)}`, () => { mapView.reveal(t.id); renderRoom(); })];
    }) : [];
    // a portal that's really a way you walk ("open door" into the next room): drawn as one, with a line
    const unportal = n === 1 ? (rooms[0].portals ?? []).map(c => item(`Draw "${c}" as an ordinary way, not a portal`, () => {
      if (mapper.unmarkPortal(rooms[0].id, c)) tell(`"${c}" from ${roomTitle(rooms[0])} is an ordinary way now, drawn with a line. Undo makes it a portal again.`);
      mapView.draw(); renderRoom();
    })) : [];
    const here = mapper.zone(rooms[0].zone);
    const interior = here?.kind !== 'ship' ? item(n > 1 ? `Fold these ${n} rooms into a sub-map` : 'Fold into a sub-map (with the floors above and below)', () => {
      const r = mapper.makeInterior(rooms.map(x => x.id), undefined, [...mapView.multiTiles]);
      if ('problem' in r) { tell(`Couldn't make a sub-map: ${r.problem}`); return; }
      mapView.multi.clear(); mapView.multiTiles.clear();
      tell(`"${r.zone.name}" is now a sub-map of ${here?.name ?? 'this zone'} (${r.rooms} room${r.rooms === 1 ? '' : 's'}, floors above and below included${r.subMaps ? `, with ${r.subMaps} sub-map${r.subMaps === 1 ? '' : 's'} inside it` : ''}), shown there as one tile. Double-click the tile to open it; right-click it to rename it or unfold it; Undo puts it back.`);
      mapView.draw(); renderRoom(); return;
    }) : null;
    const allDangerous = rooms.every(r => yes(r, 'dangerous'));
    const danger = item(allDangerous ? (n > 1 ? `Not dangerous (${n} rooms)` : 'Not dangerous') : (n > 1 ? `Mark these ${n} rooms dangerous` : 'Mark dangerous'), () => {
      mapper.setDangerous(rooms.map(r => r.id), !allDangerous);
      tell(allDangerous ? `${n > 1 ? `${n} rooms are` : `"${roomTitle(rooms[0])}" is`} no longer marked dangerous.` : `${n > 1 ? `${n} rooms are` : `"${roomTitle(rooms[0])}" is`} marked dangerous: Claude will never go in (its routes go around), and if it ever stumbles in by an unknown way it's paused at once.`);
      mapView.draw(); renderRoom();
    }, allDangerous ? undefined : 'danger');
    // rooms on a sub-map that are really outdoors: back onto the map it's part of
    const sub = mapper.zone(rooms[0].zone);
    const outer = sub?.kind === 'interior' && rooms.every(r => r.zone === sub.id) ? item(`Move ${n > 1 ? `these ${n} rooms` : 'this room'} to the outer map (${(mapper.zoneTitle(sub.parent) || 'outside')})`, () => {
      const r = mapper.moveToOuterMap(rooms.map(x => x.id));
      if ('problem' in r) { tell(`Couldn't move ${n > 1 ? 'them' : 'it'}: ${r.problem}`); return; }
      mapView.multi.clear(); mapView.multiTiles.clear();
      tell(`${r.moved} room${r.moved === 1 ? '' : 's'} moved from "${sub!.name}" to ${r.to.name}. Undo puts ${r.moved === 1 ? 'it' : 'them'} back.`);
      mapView.reveal(rooms[0].id); renderRoom();
    }) : null;
    // rooms beside a building's sub-map (a way into or out of its rooms) that are really part of it
    const intoSub = mapper.bordersSubMaps(rooms.map(x => x.id)).map(z => item(`Add ${n > 1 ? `these ${n} rooms` : 'this room'} to the sub-map "${z.name}"`, () => {
      const r = mapper.moveIntoSubMap(rooms.map(x => x.id), z.id);
      if ('problem' in r) { tell(`Couldn't add ${n > 1 ? 'them' : 'it'}: ${r.problem}`); return; }
      mapView.multi.clear(); mapView.multiTiles.clear();
      tell(`${r.moved} room${r.moved === 1 ? '' : 's'} added to "${z.name}". Undo puts ${r.moved === 1 ? 'it' : 'them'} back.`);
      mapView.draw(); renderRoom();
    }));
    // areas: a room in none next to one (or more) can join it; a room of an area on its edge can leave it
    const areaItems: HTMLElement[] = [];
    {
      const sel = new Set(rooms.map(r => r.id));
      const touching = (r: Room) => {
        const ids = new Set<string>(Object.values(r.exits).filter((x): x is string => !!x));
        for (const o of Object.values(mapper.data.rooms)) if (Object.values(o.exits).includes(r.id)) ids.add(o.id);
        return [...ids].map(id => mapper.data.rooms[id]).filter((o): o is Room => !!o && !sel.has(o.id) && o.zone === r.zone);
      };
      if (rooms.every(r => !r.areaId)) {
        const near = new Map<string, number>();
        for (const r of rooms) for (const o of touching(r)) if (o.areaId) near.set(o.areaId, (near.get(o.areaId) ?? 0) + 1);
        for (const id of [...near.keys()].sort((a, b) => near.get(b)! - near.get(a)!)) {
          const a = mapper.area(id);
          if (!a || rooms.some(r => r.zone !== a.zone)) continue;
          areaItems.push(item(`Add ${n > 1 ? `these ${n} rooms` : 'to'} ${n > 1 ? 'to ' : ''}${a.name}`, () => {
            const k = mapper.assignArea(rooms.map(r => r.id), a.id);
            tell(`${k} room${k === 1 ? '' : 's'} added to ${a.name}.`);
            mapView.draw(); renderRoom();
          }));
        }
      }
      // a stretch (rooms between areas): split it at a room with exactly two exits, or join it again
      const r0 = rooms[0];
      if (n === 1 && !r0.areaId && mapper.stretchOf(r0.id)) {
        if (r0.stretchCut) areaItems.push(item(`Join the stretch here again (${r0.stretchCut})`, () => { mapper.setStretchCut(r0.id, null); tell(`The stretch is joined again at "${roomTitle(r0)}".`); mapView.draw(); renderRoom(); }));
        else if (Object.keys(r0.exits).length === 2) for (const [ex, to] of Object.entries(r0.exits)) {
          const t = to ? mapper.data.rooms[to] : undefined;
          if (!t || t.areaId) continue;
          areaItems.push(item(`Split the stretch here, cutting ${ex}${t ? ` (toward ${roomTitle(t)})` : ''}`, () => {
            mapper.setStretchCut(r0.id, ex);
            const a = mapper.stretchOf(r0.id), b = mapper.stretchOf(t.id);
            tell(`Stretch split at "${roomTitle(r0)}": ${a ? `${mapper.stretchName(a)} (${a.rooms.length} rooms)` : '?'} and ${b && b !== a ? `${mapper.stretchName(b)} (${b.rooms.length} rooms)` : 'the rest (still joined another way round)'}. ⌘Z undoes it.`);
            mapView.draw(); renderRoom();
          }));
        }
      }
      const inArea = rooms[0].areaId ? mapper.area(rooms[0].areaId) : undefined;
      // an area of just this one room: the choice is to remove the area itself
      if (inArea && n === 1 && mapper.areaRooms(inArea.id).length === 1) {
        areaItems.push(item(`Remove area ${inArea.name}`, () => {
          const name = inArea.name;
          mapper.deleteArea(inArea.id);
          mapper.leaveOutOfAreas([rooms[0].id]); // (your call: /maintain won't make an area of it again)
          tell(`Area ${name} removed; its room is in no area now (and stays out: /maintain won't regroup it).`);
          mapView.draw(); renderRoom();
        }, 'danger'));
      } else if (inArea && rooms.every(r => r.areaId === inArea.id) && rooms.some(r => touching(r).some(o => o.areaId !== inArea.id))) {
        areaItems.push(item(`Remove ${n > 1 ? `these ${n} rooms ` : ''}from ${inArea.name}`, () => {
          const k = mapper.leaveOutOfAreas(rooms.map(r => r.id));
          tell(`${k} room${k === 1 ? '' : 's'} taken out of ${inArea.name} (left out of areas: /maintain won't put ${k === 1 ? 'it' : 'them'} back).`);
          mapView.draw(); renderRoom();
        }));
      }
    }
    menu.replaceChildren(...(n > 1 ? [title] : []),
      ...(n === 1 ? [item('Room details…', () => roomDetails?.open(rooms[0].id)), document.createElement('hr')] : []),
      ...(areaItems.length ? [...areaItems, document.createElement('hr')] : []),
      ...(outer ? [outer] : []), ...intoSub,
      ...(transits.length || doors.length || unportal.length ? [...transits, ...doors, ...unportal, document.createElement('hr')] : []),
      ...(interior ? [interior] : []),
      ...(n > 1 ? [item(`Lock these ${n} rooms together (Arrange keeps their layout)`, () => { if (mapper.lockRooms(rooms.map(r => r.id))) tell(`Locked ${n} rooms together: Arrange keeps how they're laid out (it moves them only as one block), and dragging one moves them all. Right-click one to unlock.`); mapView.draw(); })] : []),
      ...(rooms.some(r => r.lock) ? [item('Unlock', () => { const k = mapper.unlockRooms(rooms.map(r => r.id)); tell(`Unlocked ${k} rooms: Arrange lays them out freely again.`); mapView.draw(); })] : []),
      item(n > 1 ? 'Raise these rooms one level' : 'Raise one level', () => shiftLevel(rooms, 1)),
      item(n > 1 ? 'Lower these rooms one level' : 'Lower one level', () => shiftLevel(rooms, -1)),
      document.createElement('hr'),
      danger,
      item(n > 1 ? `Delete ${n} rooms…` : 'Delete room…', () => deleteRooms(rooms), 'danger'));
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.min(x, window.innerWidth - w - 4)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - h - 4)}px`;
  };
  // Name a sub-map: a small box (prompt() doesn't exist in Electron)
  const renameSubMap = (zoneId: string, x: number, y: number) => {
    const z = mapper.zone(zoneId);
    if (!z) return;
    const box = document.createElement('input'); box.type = 'text'; box.value = z.name; box.className = 'ctx-input';
    const t2 = document.createElement('div'); t2.className = 'ctx-title'; t2.textContent = 'Name this sub-map (Enter saves, Esc cancels)';
    menu.replaceChildren(t2, box); menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.max(4, Math.min(x - w / 2, window.innerWidth - w - 4))}px`;
    menu.style.top = `${Math.min(y + 12, window.innerHeight - h - 4)}px`;
    box.focus(); box.select();
    box.onkeydown = e => { if (e.key === 'Enter') { if (mapper.renameZone(z.id, box.value)) tell(`Sub-map renamed: ${box.value.trim()}.`); closeMenu(); mapView.draw(); } else if (e.key === 'Escape') closeMenu(); e.stopPropagation(); };
  };
  // A sub-map's tile: open it, rename it, unfold it
  mapView.onSubMapMenu = (zoneId, x, y) => {
    const z = mapper.zone(zoneId);
    if (!z) return;
    const parent = mapper.zone(z.parent);
    const btn = (label: string, act: () => void, cls?: string) => { const b = document.createElement('button'); b.textContent = label; if (cls) b.className = cls; b.onclick = () => { closeMenu(); act(); }; return b; };
    const title = document.createElement('div'); title.className = 'ctx-title'; title.textContent = `▦ ${z.name}`;
    const ways = mapper.doorsOf(z.id).filter(d => d.inward).map(d => btn(`Go in: "${d.exit}" from ${roomTitle(mapper.data.rooms[d.outside])}`, () => { travelMode = null; travelTo(mapper.data.rooms[d.inside]); }));
    const rename = btn('Rename…', () => renameSubMap(z.id, x, y));
    const group = mapView.multiTiles.has(z.id) && (mapView.multi.size > 0 || mapView.multiTiles.size > 1);
    const sel = group ? [...mapView.multi].map(id => mapper.data.rooms[id]).filter(Boolean) : [];
    const tiles = group ? [...mapView.multiTiles] : [z.id];
    const lvl = (dz: number) => btn(`${dz > 0 ? 'Raise' : 'Lower'} ${group ? 'the selection' : 'it'} one level`, () => shiftLevel(sel, dz, tiles));
    menu.replaceChildren(title, btn('Open its map', () => { mapView.openSubMap(z.id); renderRoom(); }), ...ways, document.createElement('hr'), rename, lvl(1), lvl(-1),
      btn(`Unfold it back into ${parent?.name ?? 'this map'}`, () => { if (mapper.dissolveInterior(z.id)) tell(`"${z.name}" is part of ${parent?.name ?? 'the map'} again. Undo folds it up again.`); mapView.draw(); }, 'danger'));
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.min(x, window.innerWidth - w - 4)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - h - 4)}px`;
  };
  // A link or exit stub: delete a false exit (and the way back from the room it led to).
  mapView.onLinkMenu = (room, dir, x, y) => {
    const to = room.exits[dir];
    const t = to ? mapper.data.rooms[to] : undefined;
    const title = document.createElement('div');
    title.className = 'ctx-title';
    title.textContent = `${dir}: ${roomTitle(room)}${t ? ` → ${roomTitle(t)}` : ' (unexplored)'}`;
    const del = document.createElement('button');
    del.className = 'danger';
    del.textContent = t ? 'Delete this link (both ways)' : `Delete the "${dir}" exit`;
    del.onclick = () => {
      closeMenu();
      deleteExit(room, dir);
    };
    // an exit that opens only after an action: shown, and can be cleared
    const pre = room.prereq?.[dir];
    const preItems: HTMLElement[] = [];
    const fb = room.fallback?.[dir];
    if (fb?.length) {
      const note = document.createElement('div'); note.className = 'ctx-title'; note.textContent = `If refused: ${fb.join(', ')}`;
      const clear = document.createElement('button'); clear.textContent = 'Forget what to do when refused';
      clear.onclick = () => { closeMenu(); mapper.setFallback(room.id, dir, []); tell(`A refused "${dir}" from ${roomTitle(room)} is just refused now (Undo brings back "${fb.join(', ')}").`); };
      preItems.push(note, clear, document.createElement('hr'));
    }
    if (pre?.length) {
      const note = document.createElement('div'); note.className = 'ctx-title'; note.textContent = `Opens after: ${pre.join(', ')}`;
      const clear = document.createElement('button'); clear.textContent = 'Forget that it needs this first';
      clear.onclick = () => { closeMenu(); mapper.setPrereq(room.id, dir, []); tell(`"${dir}" from ${roomTitle(room)} is used as it is now (Undo brings back "${pre.join(', ')}").`); };
      preItems.push(note, clear, document.createElement('hr'));
    }
    menu.replaceChildren(title, ...preItems, del);
    menu.hidden = false;
    const w = menu.offsetWidth, h = menu.offsetHeight;
    menu.style.left = `${Math.min(x, window.innerWidth - w - 4)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - h - 4)}px`;
  };
  $('map-locate').onclick = () => locateMe();
  // back to where you are: in the toolbar, only while the map shows somewhere else (panned, another level or map)
  $('map-recenter').onclick = () => mapView.center();
  mapView.onOffCenter = off => { $('map-recenter').hidden = !off; };
  localStorage.removeItem('mapFade'); // (the distance fade is gone)
  $('map-merge').onclick = () => {
    const pair = mergePair();
    if (!pair) { tell('To merge: click the duplicate room, then Shift+click the room to keep, then click Merge.'); return; }
    const [from, into] = pair;
    if (!confirm(`Merge "${roomTitle(from)}" into "${roomTitle(into)}"?\n\nThe first room's exits, findings and links move to the second, which keeps its place on the map.`)) return;
    quests.remapRoom(from.id, into.id, into.name);
    players.remapRoom(from.id, into.id);
    links.remapRoom(from.id, into.id);
    library.remapRoom(from.id, into.id, into.name);
    mapper.merge(from.id, into.id);
    mapView.multi.clear(); mapView.multiTiles.clear();
    mapView.selected = into.id;
    mapView.draw();
    renderRoom();
  };
  $('map-arrange').onclick = () => arrangeMap();
  $('map-describe').onclick = () => {
    if (claudePanel.running && claudePanel.job === 'describe') { askResolve?.('skip'); claudePanel.stop(); return; }
    claudePanel.ask(BUILTIN_PROMPTS.describe, 'describe', { focus: false });
  };
  mud.onClaudeEvent(() => setTimeout(renderRoom, 0)); // keep the Describe button in step with Claude
  $('map-undo').onclick = () => tell(undoMap());

  agent = new Agent({
    conversations: () => conversations!,
    lore: () => lore!,
    gameVerbs: () => gameVerbs!,
    codexCompare: (cmd, reply) => codexCompare(cmd, reply),
    forgetItems: names => { const set = new Set(names.map(n => n.toLowerCase())); const k = equipment?.removeWhere(it => set.has(it.name.toLowerCase())) ?? 0; renderHere(); renderInventory(); return k; },
    paintNpcs: async descs => {
      const out: Record<string, string> = {};
      for (const desc of descs) {
        if (await mud.imageLoad(`mob:${desc}`).catch(() => null)) { out[desc] = 'has a picture already: left alone'; continue; }
        await foePicture({ desc, since: Date.now() } as Foe);
        out[desc] = foePics.get(`mob:${desc}`) ? 'painted' : `not painted: ${foeErrors.get(`mob:${desc}`) ?? 'unknown'}`;
        if (foePics.get(`mob:${desc}`)) herePics.delete(`mob:${desc}`);
      }
      renderHere();
      return out;
    },
    config: () => settings.agent,
    promptRegex: () => settings.mapper.promptRegex,
    connected: () => connected,
    passwordMode: () => serverEchoes || PASSWORD_RE.test(lastLine),
    mapper: () => mapper,
    search: (q, limit) => search.search(q, limit),
    keyTerms: (t, limit, except) => search.keyTerms(t, limit, except),
    transcript: roomId => transcriber.forRoom(roomId),
    metIn: r => metIn(r), objectNamed: n => equipment?.named(n)?.name, resultChoices: r => resultChoices(r, roomHas(r)),
    commandsOf: r => commandsOf(r).map(c => ({ command: c.cmd, ...(c.lists?.length ? { lists: c.lists } : {}), ...(c.when || c.unsettled ? { depends_on: whenText(c), ...(mapper.current?.id === r.id && c.when ? { holds_now: holds(c.when, roomState(r)) ?? 'cannot tell' } : {}) } : {}), ...(c.result ? { expected_result: resultText(c.result, roomHas(r), c.lists) } : {}), ...(c.forms ? { seen_as: c.forms.slice(0, 5) } : {}), ...(c.worked ? { worked: c.worked } : {}), ...(c.failed ? { unknown_at_times: c.failed } : {}) })),
    placesOf: r => places.of(r).map(id => placeDef(id).name ?? placeDef(id).label.toLowerCase()),
    quests: () => quests,
    blockerBaseline: (kind, what) => growth?.baseline(kind, what),
    library: () => library,
    guides: () => guides,
    postGuide: g => claudePanel.postGuide(`${g.title} · ${g.section ?? g.zones.join(' and ')}`, g.text),
    players: () => players,
    guilds: () => guilds,
    endRun: () => claudePanel?.stop(),
    takeMeTo,
    links: () => links,
    correlator: () => correlator,
    send: cmd => {
      if (!connected || REPLAY) return -1;
      if (editor.open && !pagerOpen) throw new Error('Scar is writing in the game\'s text editor (a bug report, a note or a mail): a command sent now would be written into the text. Nothing was sent. What the player types at the game prompt goes into the text as typed; ** on a line of its own finishes it, ~q cancels it.');
      if (promptWaiting()) onPrompt();
      const id = mapper.noteCommand(cmd);
      transcriber.sent(id, cmd, 'claude', mapper.current, Object.keys(mapper.current?.exits ?? {}));
      echoCmd(cmd ? `[Claude] ${cmd}` : '[Claude] (next page)');
      notePlay({ cmd });
      mud.send(cmd, false);
      return id;
    },
    ask: askPlayer,
    artAreas, artArea, setArtStyle,
    repaintObjects: async names => { const out: Record<string, boolean> = {}; for (const n of names) out[n] = await repaintObject(n); return out; },
    stale: r => roomStale(r),
    peopleHere: id => roomPeople.get(id) ?? [],
    // not to be questioned: mobs, creatures that said nothing to help, quest and task, and a beast or monster
    // with no name, nothing for sale and no part to play (examined, never asked)
    mobsAmong: (id, people) => people.filter(d => {
      const n = npcs ? npcs.find(d) ?? npcHere(d, id) : undefined;
      if (!n) return false;
      if (n.mute || n.owner) return true;
      const c = npcs!.classify(n);
      return c.cls === 'mob' || (c.cls !== 'npc' && c.why.includes('a beast or a monster'));
    }),
    gatesRechecked: id => { const r = mapper.data.rooms[id]; if (r?.skillGates) { for (const g of r.skillGates) g.rev = growth?.trained(g.skill) ?? g.rev; mapView?.draw(); } },
    daytime: () => daytime,
    soldAt: () => [...new Set(transcriber.evidence.filter(e => e.roomId && /^sell\b/i.test(e.cmd.trim()) && /\bYou (?:sold|got) /.test(e.reply)).map(e => e.roomId!))],
    handOver: () => window.setTimeout(focusGame, 300),
    onWalking: () => mapView?.draw(),
    pace: paceStep,
    shipIn: () => shipWatch.shipIn,
    announceDisembark: (port?: string) => announceDisembark(port),
    supplies: () => supplies!,
    npcs: () => npcs!,
    steedAt: () => { const r = steedWatch.roomId ? mapper.data.rooms[steedWatch.roomId] : undefined; return steedHere() ? { with_scar: true } : { with_scar: false, ...(r ? { left_in: { room_id: r.id, room: roomTitle(r) }, note_where: 'It stands where it was left: walk_to that room to fetch it. The game never says where it is.' } : { left_in: 'not known' }) }; },
    carry: () => vitalTip('encumbrance', vitalWord('encumbrance') ?? ''),
    specials: id => combatLog?.specialsOf(id) ?? [],
    scarStats: () => Object.fromEntries((stats?.ranges() ?? []).map(r => [r.stat, { lo: r.lo, hi: r.hi }])),
    killXp: n => killXpText(n),
    sellValue: (item: string) => equipment?.sellValue(item) ?? null,
    grind: () => ({ active: grind.active, home: grind.home, returnTo: grind.returnTo, awaitingReturn: grind.awaitingReturn, load: vitalWord('encumbrance'), fatigue: vitalWord('fatigue') }),
    grindStart,
    checkInventory,
    // (a call of Claude's can't wait for a long sale with a bank trip: it's told to ask again, and gets the same sale's end)
    sellHere: async () => {
      // (one that ended between two calls is told at the next, if that comes soon; later, it's a new sale)
      if (saleRun?.ended && Date.now() - saleRun.ended > 180_000) saleRun = null;
      if (!saleRun) { const r: SaleRun = { done: sellHere() }; r.done.then(() => { r.ended = Date.now(); }, () => { r.ended = 1; }); saleRun = r; }
      const run = saleRun;
      const r = await Promise.race([run.done, new Promise<null>(res => window.setTimeout(() => res(null), 140_000))]);
      if (!r) return { ok: true, still_selling: true, note: 'The sale is still going, by itself (it may be walking Scar to a bank with his coins and back). Send nothing; call sell_here again to wait for the end of it.' };
      if (saleRun === run) saleRun = null;
      return r;
    },
    herbs: () => herbStatus(),
    takeHerb: (name: string, count?: number) => takeHerb(name, count),
    afterSearch: (since: number) => afterSearch(since),
    stashHerbs: () => stashHerbs(true),
    sayToPlayer: text => claudePanel.say(text),
    spokeSinceWatch: () => claudePanel.spokeSinceMark,
    startedWatching: () => { claudePanel.spokeSinceMark = false; },
    offerQuests: list => claudePanel.choices('The quests we\'re best placed to solve. Pick one for a hint where to start:',
      list.map(q => ({ id: q.quest_id, title: q.title })), // just the names: Claude says why in its message
      c => requestHint(c.id)),
    offerChatShortcut: async (pattern, example) => {
      const list = settings.agent.chatPassthrough ?? DEFAULT_CHAT_PASSTHROUGH;
      if (list.some(x => x.toLowerCase() === pattern) || isChatPassthrough(example, list)) return 'already';
      askTone();
      const ok = await claudePanel.offer(`Add "${pattern}" to the commands sent straight to the game when typed in this chat?`, `Add "${pattern}"`, 'No thanks');
      if (!ok) return 'declined';
      settings.agent.chatPassthrough = [...list, pattern];
      mud.saveSettings(settings);
      return 'added';
    },
    rememberAllow: verb => {
      const list = settings.agent.alwaysAllow ?? [];
      if (list.includes(verb)) return;
      settings.agent.alwaysAllow = [...list, verb];
      mud.saveSettings(settings);
      tell(`"${verb}" is now always allowed for Claude (Settings → Claude to change).`);
    },
    onState: showAgentState,
    notice: t => tell(t),
  });
  // Presence: any keyboard or mouse activity in the window (throttled).
  let lastPresence = 0;
  const present = () => { const t = Date.now(); if (t - lastPresence > 2000) { lastPresence = t; agent.playerPresent(); } };
  for (const ev of ['mousemove', 'mousedown', 'keydown', 'wheel']) window.addEventListener(ev, present, { passive: true });
  mud.onAgentRequest(req => {
    agent.handle(req.method, req.params).then(
      result => mud.agentRespond({ id: req.id, result }),
      (e: unknown) => mud.agentRespond({ id: req.id, error: e instanceof Error ? e.message : String(e) }));
  });
  $('agent-ask-once').onclick = () => askResolve?.('once');
  $('agent-ask-always').onclick = () => askResolve?.('always');
  $('agent-ask-skip').onclick = () => askResolve?.('skip');
  claudePanel = new ClaudePanel({
    afterSubmit: () => { if (connected) $<HTMLInputElement>('input').focus(); },
    armedChanged: () => { ccShown = ''; renderClaudeControl(); },
    mud,
    control: {
      state: () => ({ state: agent.status.state, reason: agent.status.reason ?? '' }),
      resume: () => agent.resume(),
      pause: () => { askResolve?.('skip'); agent.pause('you clicked Stop.'); },
      settings: () => dlg.open(settings, 'claude'),
      inControl: claudeControl,
      stopControl: stopClaudeControl,
    },
    show: () => { /* the Claude pane is always visible */ },
    onBusy: busy => { renderRoom(); if (!busy) { agent.setGuiding(false); agent.setHinting(false); agent.setExploring(false); } },
    onFinished: job => { claudeRunEnded(job); if (job === 'listing') listingHunted(); window.setTimeout(codexCatchUp, 1500); },
    // Stop ends what Claude was doing (a shop run, exploring); grind mode stays on (its banner ends it)
    onStopped: () => { exploreGrind.explore = false; exploreGrind.resume = false; },
    onInterrupted: () => chime(),
    commands: [
      { name: '/quests', desc: 'The five quests we\'re best placed to solve: pick one and Claude walks you there and guides you through it' },
      { name: '/describe', desc: 'Claude fully describes the room you\'re in' },
      { name: '/explore', desc: 'Claude works through the whole zone: describes every room not done yet and tests every unlinked exit (asks first for anything it should know; Enter to start)' },
      { name: '/discover', desc: 'At a quest orb: Claude records every quest and hint there, then looks for leads' },
      { name: '/room repaint', desc: 'Paint the room you\'re in (or the one selected) its own picture, shown once Scar has stood there a while' },
      { name: '/autologin', desc: 'Log in by itself at each connection: /autologin on, then log in by hand once and it\'s kept (encrypted in the macOS keychain); /autologin off forgets it; /autologin alone says what\'s set' },
      { name: '/checks', desc: 'What ScottMud has asked the game for by itself this session (inventory, containers, qlist…), and how many questions it answered from what it already knew' },
      { name: '/catchup', desc: 'Bring the Codex up to Scar\'s skills now: everything he carries, wields or wears is appraised again (if it hasn\'t been at his skill now), and his weapons and armour are compared with others of their kind. A couple of minutes, anywhere' },
      { name: '/sell', desc: 'Sell what Scar carries, grind mode or not: what isn\'t valued gets a shop quote, and everything is appraised and compared with his own gear before it goes; Scar stays in the shop' },
      { name: '/grind', desc: 'Grind mode, right here: you fight, Claude attacks the next mob after each kill and, with Loot on, turns the Loot button into Sell when he\'s over taxed (then Waiting, Selling, and Resume Grind to walk back) (looting is the Loot toggle\'s). /grind again ends it; /grind <place> goes there first' },
      { name: '/assess_supplies', desc: 'Check Scar now: lamp and oil, food on hand that he can eat, hunger and fatigue; says what is short' },
      { name: '/maintain', desc: 'Upkeep, offline only (it also starts by itself when you disconnect or Scar quits): Claude settles every suggested connection, answers open questions, rechecks blocked quests, adds new leads, groups rooms into areas and writes their art style guides (nothing is painted: /area repaint missing does that)' },
    ],
    command: name => {
      if (name === '/quests') claudePanel.ask(BUILTIN_PROMPTS.pickquests, 'pickquests');
      else if (name === '/describe') claudePanel.ask(BUILTIN_PROMPTS.describe, 'describe', { focus: false });
      else if (name === '/maintain') void maintain();
      else if (name === '/assess_supplies') startAssessment();
      else if (name === '/grind') grindAsk();
      else if (name === '/sell') void sellRun();
      else if (name === '/catchup') void catchUp();
      else if (name === '/checks') tell(`Checks this session: ${[...infoAsked].map(([k, n]) => `${k.replace(/^in:/, 'look in ')} ×${n}`).join(', ') || 'none asked'}; ${infoSaved} more answered from what was already known.`);
      else if (name === '/autologin') clientCommand('autologin');
      else if (/^\/(?:area|room) /.test(name)) clientCommand(name.slice(1));
      // (asks first for anything Claude should know, as the Explore toggle does: an empty Enter just starts)
      else if (name === '/explore') { if (claudeBusy()) tell('Claude is busy: stop it first.'); else window.setTimeout(() => claudePanel.arm('explore', BUILTIN_PROMPTS.explore, 'exploring'), 0); }
      else if (name === '/discover') claudePanel.ask(BUILTIN_PROMPTS.quests, 'quests');
    },
    clientCommand: line => { const ok = clientCommand(line.slice(1)); if (ok) $<HTMLInputElement>('input').focus(); return ok; },
    guideMessage: text => agent.playerMessage(text),
    guideAsked: () => agent.playerAsked(),
    currentRoomId: () => mapper.current?.id,
    roomName: id => { const r = mapper.data.rooms[id]; return r ? (r.short || r.name).replace(/\.$/, '') : undefined; },
    passthrough: text => {
      if (!isChatPassthrough(text, settings.agent.chatPassthrough ?? DEFAULT_CHAT_PASSTHROUGH)) return false;
      agent.playerCommand(text);
      // same as typing it in the game: control comes back to you (unless it only looks: then its reply is yours, and Claude carries on)
      if (!LOOK_ONLY.test(text.trim())) agent.playerTyped(text);
      const sentId = sendCommand(text);
      if (LOOK_ONLY.test(text.trim())) agent.playerTyped(text, sentId);
      const game = $<HTMLInputElement>('input');
      if (!STEP_CMD.test(text) && history[history.length - 1] !== text) history.push(text); // ↑ in the game input brings it back
      game.value = settings.keepInput ? text : ''; // as if typed there: kept and selected, Enter repeats it
      game.focus(); game.select();
      return true;
    },
    cleared: () => agent.newConversation(),
    stopAfterRoom: (on, ended) => agent.setStopAfterRoom(on, ended),
    redirect: text => {
      if (!isChatPassthroughSoFar(text, settings.agent.chatPassthrough ?? DEFAULT_CHAT_PASSTHROUGH)) return false;
      const game = $<HTMLInputElement>('input');
      game.value = text;
      game.focus();
      game.setSelectionRange(text.length, text.length); // keep typing where you were
      return true;
    },
    prepare: job => {
      const st = agent.status.state;
      if (job === 'explore' && !connected) return 'Connect to the game first: Claude has to walk around.';
      if (job === 'quests' || job === 'library') {
        if (!connected) return job === 'quests' ? 'Connect to the game first: quest discovery reads the orb.' : 'Connect to the game first: Claude has to read the books.';
        if (!mapper.current) return 'Your location is unknown. Type look first.';
      }
      if (st === 'off') return 'Claude control is turned off. Turn it on in Settings → Claude, then try again.';
      if (job === 'shoprun') agent.setJobAllowed(SHOPRUN_VERBS, SHOPRUN_OVERRIDE);
      else agent.setJobAllowed(job === 'explore' || job === 'describe' ? ['introduce', 'compare'] : []);
      agent.setBackground(job === 'connections' || job === 'maintain');
      agent.setHinting(job === 'hint'); // (a hint reads and answers: it doesn't play)
      if (job === 'connections' || job === 'maintain') return null; // reads and links only: leaves pause, exploring and guiding as they are
      if (st === 'paused') agent.resume(); // asking Claude is the player's go-ahead
      agent.setExploring(job === 'explore'); // sub-maps are made only while exploring
      if (job === 'explore' && grind.active) exploreGrind.explore = true; // exploring while grinding: fights pause it, it carries on after
      if (job !== 'explore' && job !== 'shoprun') exploreGrind.resume = false; // (asked Claude something else: that comes first, no picking up later)
      agent.setDeferLinks(job === 'explore' || job === 'describe'); // connections wait for /maintain
      if (!connected) tell('Note: not connected to the game, so Claude can only look things up on the map.');
      return null;
    },
  });
  for (const t of toldEarly.splice(0)) tell(t);
  $('idle-resume').onclick = () => resumeAfterIdle();
  $('grind-banner').onclick = () => grindStop();
  // the input row shows one input: whichever was last in use (Tab switches)
  $('claude-input').addEventListener('focus', () => $('input-row').classList.add('claude-active'));
  $('input').addEventListener('focus', () => $('input-row').classList.remove('claude-active'));
  // Claude Control: kept current; Claude's command approvals (Allow / Always / Skip) live in it too
  $('claude-control').append($('agent-ask'));
  claudePanel.onQuestion = () => renderClaudeControl();
  songbookView?.render(); // (left open over a reload: drawn before his data was read)
  startSkillBar(); songbookView?.render(); /* (which songs are on the bar) */ // (the skill grid: its skills need the Claude panel and his supplies)
  // (his things dragged onto the game panel, anywhere on its picture: dropped here; not onto the control bar, his or a
  // foe's frame, the mini-map or an open panel)
  dropTarget($('right'), GROUND, t => !t.closest('#control-bar, #hud, #hud-fight, #mini, #character .side-card, #game-bar'));
  $('cc-hint').onclick = () => { requestHint(); window.setTimeout(renderClaudeControl, 50); };
  $('cc-maintain').onclick = () => { void maintain(); window.setTimeout(renderClaudeControl, 50); };
  window.setInterval(renderClaudeControl, 500);
  renderClaudeControl();
  // Claude's messages in full or one line each (shown in full by default)
  localStorage.removeItem('claudeCollapsed'); // (the collapse toggle is gone: Claude's messages always in full)
  $('map-walk').onclick = () => setWalkMode(!walkMode.on);
  applyHeading();
  const areasBtn = $('map-areas');
  const areasState = () => areasBtn.classList.toggle('active', !!mapView?.showAreas);
  areasBtn.onclick = () => { if (!mapView) return; mapView.showAreas = !mapView.showAreas; localStorage.setItem('mapAreas', mapView.showAreas ? 'on' : 'off'); areasState(); mapView.draw(); };
  areasState();
  $('idle-stay').onclick = () => $<HTMLDialogElement>('idle-dlg').close();

  const dlg = new SettingsDialog(s => { applySettings(s); mud.saveSettings(s); tell('Settings saved.'); });
  $('btn-settings').onclick = () => dlg.open(settings);
  $('btn-connect').onclick = () => { if (connected) { quitting(); mud.disconnect(); } else connect(); };

  setupLayout();
  setupInput();
  setupSearch();
  mud.onEvent(onEvent);
  if (REPLAY) void runReplay();
  else mud.replaySession(); // after ⌘R the game connection is still up: pick it back up
  window.addEventListener('beforeunload', e => {
    mud.saveMap(mapper.data); mud.saveStore('quests', quests.data);
  });
  questView.render();
  mapView.draw();
  renderRoom();
  sendSize();
  output.system(`ScottMud ready. Click Connect to reach ${settings.host}:${settings.port}, or type /help.`);
  $('input').focus();
}

main();
// (for timing things from the control script)
(window as unknown as { __scott: unknown }).__scott = { walk: (cmd: string) => offlineWalk(cmd), mapView: () => mapView, herbs: { fromExamine: herbFromExamine, caption: herbSpotCaption, flash: flashHerb, searchName: herbSearchName }, pictures: () => pictures, quietly: (cmd: string) => new Promise<string>(res => quietly(cmd, res)), mapper: () => mapper, npcCard: () => npcCard, showNpc: (id: string) => showNpc(id), npcs: () => npcs, mobFacts: (id: string) => { const n = npcs?.get(id); return n ? mobFacts(n) : null; }, xpFits: () => xpFits(), xpFitsNow: () => xpFitsNow(), mobFactsDirty: () => mobFactsDirty(), bumpXp: () => { xpChanges++; }, shopShow: (id: string, lists: SavedLists['lists']) => showWares(id, lists), numbers: () => numbersView, showItem: (id: string) => showItem(id) };
