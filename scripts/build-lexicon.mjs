#!/usr/bin/env node
/**
 * Builds the frozen, versioned offline lexicon artifact (server/data/lexicon.json.gz)
 * with exact (lemma, POS) morphological family IDs, WordNet definitions,
 * tagsense counts, lexicographer topic IDs, and metadata flags.
 *
 * Run via: node scripts/build-lexicon.mjs [--force]
 */

import { createRequire } from 'module';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { performance } from 'perf_hooks';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const serverRequire = createRequire(path.join(repoRoot, 'server/package.json'));

const wordsArray = serverRequire('an-array-of-english-words');
const wnPkgDir = path.dirname(serverRequire.resolve('wordnet/package.json'));
const wnDbDir = path.join(wnPkgDir, 'db');

const outDir = path.join(repoRoot, 'server/data');
const outFile = path.join(outDir, 'lexicon.json.gz');

// Bitmask flags stored per word in the frozen lexicon
export const LEXICON_FLAGS = {
  IN_BASE: 1 << 0,
  IN_WORDNET: 1 << 1,
  IN_MODERN: 1 << 2,
  CAP_ONLY: 1 << 3,
  HAS_DEF: 1 << 4,
  OFFENSIVE: 1 << 5,
  ABBREV_2: 1 << 6,
  BOT_SPEAKABLE: 1 << 7
};

// Curated modern English terms & common inflections missing from older Scrabble-based wordlists
const MODERN_ENGLISH_WORDS = [
  'selfie', 'selfies',
  'emoji', 'emojis',
  'wifi',
  'cryptocurrency', 'cryptocurrencies',
  'blockchain', 'blockchains',
  'hashtag', 'hashtags',
  'malware', 'ransomware', 'spyware',
  'deepfake', 'deepfakes',
  'chatbot', 'chatbots',
  'telehealth', 'telemedicine',
  'upcycle', 'upcycled', 'upcycles', 'upcycling',
  'crowdfund', 'crowdfunded', 'crowdfunds', 'crowdfunding',
  'staycation', 'staycations',
  'unfriend', 'unfriended', 'unfriends', 'unfriending',
  'photobomb', 'photobombed', 'photobombs', 'photobombing',
  'webinar', 'webinars',
  'vlog', 'vlogs', 'vlogged', 'vlogging', 'vlogger', 'vloggers',
  'esports',
  'cosplay', 'cosplayed', 'cosplays', 'cosplaying', 'cosplayer', 'cosplayers',
  'parkour',
  'speedrun', 'speedruns', 'speedrunning', 'speedrunner', 'speedrunners',
  'matcha', 'kombucha', 'sriracha', 'quinoa', 'tiramisu',
  'mindfulness',
  'cybersecurity',
  'biometrics',
  'neurodivergent', 'neurodiversity',
  'smartwatch', 'smartwatches',
  'earbud', 'earbuds',
  'livestream', 'livestreams', 'livestreamed', 'livestreaming',
  'microblog', 'microblogs', 'microblogging',
  'bingeable',
  'doomscroll', 'doomscrolling', 'doomscrolled', 'doomscrolls',
  'geocache', 'geocaching', 'geocached', 'geocaches',
  'locavore', 'locavores',
  'cryptography',
  'microservices',
  'metadata'
];

// Canonical Roman numerals (1..3999)
const ROMAN_NUMERAL_RE = /^m{0,3}(cm|cd|d?c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/;

// Everyday acronyms/abbreviations that happen to match Roman numeral spellings and stay legal
const LEGAL_ROMAN_HOMOGRAPHS = new Set([
  'cc', 'cd', 'cm', 'cv', 'dc', 'dl', 'iv', 'md', 'ml', 'mc'
]);

// Common capitalized-only acronyms/terms that remain acceptable for bots to use
const BOT_ALLOWED_CAP_TERMS = new Set([
  'xmas', 'xanax', 'ok', 'tv', 'cd', 'dj', 'dna', 'rna', 'gps', 'cpu', 'gpu', 'ram', 'usb',
  'pdf', 'url', 'html', 'wifi', 'laser', 'radar', 'scuba', 'nasa', 'nato', 'ufo', 'vip',
  'faq', 'diy', 'fyi', 'atm', 'ceo', 'cfo', 'cto', 'phd', 'mba', 'usa', 'uk', 'eu', 'un'
]);

// Curated offensive/slur roots flagged OFFENSIVE (still legal for human play, excluded from botSpeakable)
const OFFENSIVE_ROOTS = new Set([
  'fuck', 'fucker', 'fucking', 'fucked', 'fucks', 'motherfucker', 'motherfucking',
  'shit', 'shitty', 'shitting', 'shitted', 'bullshit', 'horseshit', 'dipshit', 'apeshit',
  'bitch', 'bitches', 'bitching', 'bitched', 'bitchy',
  'bastard', 'bastards',
  'asshole', 'assholes', 'dumbass', 'jackass', 'smartass',
  'cunt', 'cunts',
  'dick', 'dicks', 'dickhead', 'dickheads',
  'cock', 'cocks', 'cocksucker', 'cocksuckers',
  'pussy', 'pussies',
  'whore', 'whores', 'whoring',
  'slut', 'sluts', 'slutty',
  'twat', 'twats',
  'wanker', 'wankers', 'wanking',
  'prick', 'pricks',
  'crap', 'crappy',
  'piss', 'pissed', 'pissing', 'pisses',
  'nigger', 'niggers', 'nigga', 'niggas',
  'faggot', 'faggots', 'fag', 'fags',
  'dyke', 'dykes',
  'kike', 'kikes',
  'chink', 'chinks',
  'spic', 'spics', 'spick', 'spicks',
  'wetback', 'wetbacks',
  'gook', 'gooks',
  'coon', 'coons',
  'darkie', 'darkies',
  'tranny', 'trannies',
  'retard', 'retards', 'retarded',
  'rape', 'raped', 'rapes', 'raping', 'rapist', 'rapists',
  'nazi', 'nazis', 'hitler',
  'jizz', 'cum', 'cumming', 'dildo', 'dildos', 'blowjob', 'blowjobs', 'handjob', 'handjobs',
  'porn', 'porno', 'pornography', 'pedophile', 'pedophiles', 'paedophile', 'paedophiles',
  'incest', 'bestiality', 'necrophilia', 'sodomy', 'sodomize', 'sodomized'
]);

// Comprehensive English irregular verb families: [root, ...forms]
// Note: homograph verbs (lie vs lay, wind vs wound, find vs found, bear vs bore,
// fall vs fell, see vs saw, grind vs ground, bind vs bound, leave vs leaf) are
// kept as SEPARATE (lemma, POS) families so bridges only fire on the bridge word itself.
const IRREGULAR_VERB_FAMILIES = [
  ['be', 'was', 'were', 'been', 'being', 'am', 'is', 'are'],
  ['have', 'had', 'has', 'having'],
  ['do', 'did', 'done', 'does', 'doing'],
  ['undo', 'undid', 'undone', 'undoes', 'undoing'],
  ['outdo', 'outdid', 'outdone', 'outdoes', 'outdoing'],
  ['overdo', 'overdid', 'overdone', 'overdoes', 'overdoing'],
  ['redo', 'redid', 'redone', 'redoes', 'redoing'],
  ['take', 'took', 'taken', 'takes', 'taking'],
  ['mistake', 'mistook', 'mistaken', 'mistakes', 'mistaking'],
  ['undertake', 'undertook', 'undertaken', 'undertakes', 'undertaking'],
  ['overtake', 'overtook', 'overtaken', 'overtakes', 'overtaking'],
  ['partake', 'partook', 'partaken', 'partakes', 'partaking'],
  ['retake', 'retook', 'retaken', 'retakes', 'retaking'],
  ['betake', 'betook', 'betaken', 'betakes', 'betaking'],
  ['go', 'went', 'gone', 'goes', 'going'],
  ['undergo', 'underwent', 'undergone', 'undergoes', 'undergoing'],
  ['forgo', 'forwent', 'forgone', 'forgoes', 'forgoing'],
  ['forego', 'forewent', 'foregone', 'foregoes', 'foregoing'],
  ['outgo', 'outwent', 'outgone', 'outgoes', 'outgoing'],
  ['come', 'came', 'come', 'comes', 'coming'],
  ['become', 'became', 'become', 'becomes', 'becoming'],
  ['overcome', 'overcame', 'overcome', 'overcomes', 'overcoming'],
  ['see', 'saw', 'seen', 'sees', 'seeing'],
  ['foresee', 'foresaw', 'foreseen', 'foresees', 'foreseeing'],
  ['oversee', 'oversaw', 'overseen', 'oversees', 'overseeing'],
  ['saw', 'sawed', 'sawn', 'saws', 'sawing'],
  ['run', 'ran', 'run', 'runs', 'running'],
  ['outrun', 'outran', 'outrun', 'outruns', 'outrunning'],
  ['overrun', 'overran', 'overrun', 'overruns', 'overrunning'],
  ['rerun', 'reran', 'rerun', 'reruns', 'rerunning'],
  ['give', 'gave', 'given', 'gives', 'giving'],
  ['forgive', 'forgave', 'forgiven', 'forgives', 'forgiving'],
  ['misgive', 'misgave', 'misgiven', 'misgives', 'misgiving'],
  ['get', 'got', 'gotten', 'gets', 'getting'],
  ['forget', 'forgot', 'forgotten', 'forgets', 'forgetting'],
  ['beget', 'begot', 'begat', 'begotten', 'begets', 'begetting'],
  ['make', 'made', 'makes', 'making'],
  ['remake', 'remade', 'remakes', 'remaking'],
  ['unmake', 'unmade', 'unmakes', 'unmaking'],
  ['know', 'knew', 'known', 'knows', 'knowing'],
  ['foreknow', 'foreknew', 'foreknown', 'foreknows', 'foreknowing'],
  ['think', 'thought', 'thinks', 'thinking'],
  ['rethink', 'rethought', 'rethinks', 'rethinking'],
  ['overthink', 'overthought', 'overthinks', 'overthinking'],
  ['say', 'said', 'says', 'saying'],
  ['gainsay', 'gainsaid', 'gainsays', 'gainsaying'],
  ['unsay', 'unsaid', 'unsays', 'unsaying'],
  ['tell', 'told', 'tells', 'telling'],
  ['foretell', 'foretold', 'foretells', 'foretelling'],
  ['retell', 'retold', 'retells', 'retelling'],
  ['find', 'found', 'finds', 'finding'],
  ['found', 'founded', 'founds', 'founding'],
  ['leave', 'left', 'leaves', 'leaving'],
  ['feel', 'felt', 'feels', 'feeling'],
  ['bring', 'brought', 'brings', 'bringing'],
  ['begin', 'began', 'begun', 'begins', 'beginning'],
  ['keep', 'kept', 'keeps', 'keeping'],
  ['hold', 'held', 'holds', 'holding'],
  ['behold', 'beheld', 'beholds', 'beholding'],
  ['uphold', 'upheld', 'upholds', 'upholding'],
  ['withhold', 'withheld', 'withholds', 'withholding'],
  ['write', 'wrote', 'written', 'writes', 'writing'],
  ['rewrite', 'rewrote', 'rewritten', 'rewrites', 'rewriting'],
  ['overwrite', 'overwrote', 'overwritten', 'overwrites', 'overwriting'],
  ['underwrite', 'underwrote', 'underwritten', 'underwrites', 'underwriting'],
  ['typewrite', 'typewrote', 'typewritten', 'typewrites', 'typewriting'],
  ['stand', 'stood', 'stands', 'standing'],
  ['understand', 'understood', 'understands', 'understanding'],
  ['misunderstand', 'misunderstood', 'misunderstands', 'misunderstanding'],
  ['withstand', 'withstood', 'withstands', 'withstanding'],
  ['hear', 'heard', 'hears', 'hearing'],
  ['overhear', 'overheard', 'overhears', 'overhearing'],
  ['rehear', 'reheard', 'rehears', 'rehearing'],
  ['let', 'lets', 'letting'],
  ['sublet', 'sublets', 'subletting'],
  ['mean', 'meant', 'means', 'meaning'],
  ['set', 'sets', 'setting'],
  ['reset', 'resets', 'resetting'],
  ['upset', 'upsets', 'upsetting'],
  ['beset', 'besets', 'besetting'],
  ['offset', 'offsets', 'offsetting'],
  ['preset', 'presets', 'presetting'],
  ['typeset', 'typesets', 'typesetting'],
  ['meet', 'met', 'meets', 'meeting'],
  ['pay', 'paid', 'pays', 'paying'],
  ['repay', 'repaid', 'repays', 'repaying'],
  ['overpay', 'overpaid', 'overpays', 'overpaying'],
  ['underpay', 'underpaid', 'underpays', 'underpaying'],
  ['prepay', 'prepaid', 'prepays', 'prepaying'],
  ['sit', 'sat', 'sits', 'sitting'],
  ['babysit', 'babysat', 'babysits', 'babysitting'],
  ['resit', 'resat', 'resits', 'resitting'],
  ['speak', 'spoke', 'spoken', 'speaks', 'speaking'],
  ['bespeak', 'bespoke', 'bespoken', 'bespeaks', 'bespeaking'],
  ['misspeak', 'misspoke', 'misspoken', 'misspeaks', 'misspeaking'],
  ['outspeak', 'outspoke', 'outspoken', 'outspeaks', 'outspeaking'],
  ['lie', 'lay', 'lain', 'lied', 'lies', 'lying'],
  ['overlie', 'overlay', 'overlain', 'overlies', 'overlying'],
  ['underlie', 'underlay', 'underlain', 'underlies', 'underlying'],
  ['lay', 'laid', 'lays', 'laying'],
  ['inlay', 'inlaid', 'inlays', 'inlaying'],
  ['mislay', 'mislaid', 'mislays', 'mislaying'],
  ['overlay', 'overlaid', 'overlays', 'overlaying'],
  ['waylay', 'waylaid', 'waylays', 'waylaying'],
  ['tie', 'tied', 'ties', 'tying'],
  ['untie', 'untied', 'unties', 'untying'],
  ['die', 'died', 'dies', 'dying'],
  ['lead', 'led', 'leads', 'leading'],
  ['mislead', 'misled', 'misleads', 'misleading'],
  ['read', 'reads', 'reading'],
  ['reread', 'rereads', 'rereading'],
  ['misread', 'misreads', 'misreading'],
  ['proofread', 'proofreads', 'proofreading'],
  ['grow', 'grew', 'grown', 'grows', 'growing'],
  ['outgrow', 'outgrew', 'outgrown', 'outgrows', 'outgrowing'],
  ['regrow', 'regrew', 'regrown', 'regrows', 'regrowing'],
  ['overgrow', 'overgrew', 'overgrown', 'overgrows', 'overgrowing'],
  ['lose', 'lost', 'loses', 'losing'],
  ['fall', 'fell', 'fallen', 'falls', 'falling'],
  ['befall', 'befell', 'befallen', 'befalls', 'befalling'],
  ['fell', 'felled', 'fells', 'felling'],
  ['send', 'sent', 'sends', 'sending'],
  ['resend', 'resent', 'resends', 'resending'],
  ['build', 'built', 'builds', 'building'],
  ['rebuild', 'rebuilt', 'rebuilds', 'rebuilding'],
  ['overbuild', 'overbuilt', 'overbuilds', 'overbuilding'],
  ['draw', 'drew', 'drawn', 'draws', 'drawing'],
  ['withdraw', 'withdrew', 'withdrawn', 'withdraws', 'withdrawing'],
  ['redraw', 'redrew', 'redrawn', 'redraws', 'redrawing'],
  ['overdraw', 'overdrew', 'overdrawn', 'overdraws', 'overdrawing'],
  ['outdraw', 'outdrew', 'outdrawn', 'outdraws', 'outdrawing'],
  ['break', 'broke', 'broken', 'breaks', 'breaking'],
  ['outbreak', 'outbroke', 'outbroken', 'outbreaks', 'outbreaking'],
  ['spend', 'spent', 'spends', 'spending'],
  ['overspend', 'overspent', 'overspends', 'overspending'],
  ['outspend', 'outspent', 'outspends', 'outspending'],
  ['misspend', 'misspent', 'misspends', 'misspending'],
  ['cut', 'cuts', 'cutting'],
  ['undercut', 'undercuts', 'undercutting'],
  ['rise', 'rose', 'risen', 'rises', 'rising'],
  ['arise', 'arose', 'arisen', 'arises', 'arising'],
  ['drive', 'drove', 'driven', 'drives', 'driving'],
  ['overdrive', 'overdrove', 'overdriven', 'overdrives', 'overdriving'],
  ['buy', 'bought', 'buys', 'buying'],
  ['wear', 'wore', 'worn', 'wears', 'wearing'],
  ['outwear', 'outwore', 'outworn', 'outwears', 'outwearing'],
  ['overwear', 'overwore', 'overworn', 'overwears', 'overwearing'],
  ['choose', 'chose', 'chosen', 'chooses', 'choosing'],
  ['seek', 'sought', 'seeks', 'seeking'],
  ['beseech', 'besought', 'beseeched', 'beseeches', 'beseeching'],
  ['throw', 'threw', 'thrown', 'throws', 'throwing'],
  ['overthrow', 'overthrew', 'overthrown', 'overthrows', 'overthrowing'],
  ['outthrow', 'outthrew', 'outthrown', 'outthrows', 'outthrowing'],
  ['catch', 'caught', 'catches', 'catching'],
  ['deal', 'dealt', 'deals', 'dealing'],
  ['misdeal', 'misdealt', 'misdeals', 'misdealing'],
  ['win', 'won', 'wins', 'winning'],
  ['rewin', 'rewon', 'rewins', 'rewinning'],
  ['forbid', 'forbade', 'forbad', 'forbidden', 'forbids', 'forbidding'],
  ['bid', 'bade', 'bad', 'bidden', 'bids', 'bidding'],
  ['outbid', 'outbids', 'outbidding'],
  ['overbid', 'overbids', 'overbidding'],
  ['underbid', 'underbids', 'underbidding'],
  ['sell', 'sold', 'sells', 'selling'],
  ['resell', 'resold', 'resells', 'reselling'],
  ['outsell', 'outsold', 'outsells', 'outselling'],
  ['oversell', 'oversold', 'oversells', 'overselling'],
  ['undersell', 'undersold', 'undersells', 'underselling'],
  ['fight', 'fought', 'fights', 'fighting'],
  ['outfight', 'outfought', 'outfights', 'outfighting'],
  ['bear', 'bore', 'borne', 'born', 'bears', 'bearing'],
  ['forbear', 'forbore', 'forborne', 'forbears', 'forbearing'],
  ['overbear', 'overbore', 'overborne', 'overbears', 'overbearing'],
  ['bore', 'bored', 'bores', 'boring'],
  ['teach', 'taught', 'teaches', 'teaching'],
  ['reteach', 'retaught', 'reteaches', 'reteaching'],
  ['eat', 'ate', 'eaten', 'eats', 'eating'],
  ['overeat', 'overate', 'overeaten', 'overeats', 'overeating'],
  ['sing', 'sang', 'sung', 'sings', 'singing'],
  ['swim', 'swam', 'swum', 'swims', 'swimming'],
  ['sleep', 'slept', 'sleeps', 'sleeping'],
  ['oversleep', 'overslept', 'oversleeps', 'oversleeping'],
  ['fly', 'flew', 'flown', 'flies', 'flying'],
  ['outfly', 'outflew', 'outflown', 'outflies', 'outflying'],
  ['overfly', 'overflew', 'overflown', 'overflies', 'overflying'],
  ['ride', 'rode', 'ridden', 'rides', 'riding'],
  ['override', 'overrode', 'overridden', 'overrides', 'overriding'],
  ['outride', 'outrode', 'outridden', 'outrides', 'outriding'],
  ['strike', 'struck', 'stricken', 'strikes', 'striking'],
  ['drink', 'drank', 'drunk', 'drunken', 'drinks', 'drinking'],
  ['hide', 'hid', 'hidden', 'hides', 'hiding'],
  ['shake', 'shook', 'shaken', 'shakes', 'shaking'],
  ['forsake', 'forsook', 'forsaken', 'forsakes', 'forsaking'],
  ['bite', 'bit', 'bitten', 'bites', 'biting'],
  ['blow', 'blew', 'blown', 'blows', 'blowing'],
  ['freeze', 'froze', 'frozen', 'freezes', 'freezing'],
  ['unfreeze', 'unfroze', 'unfrozen', 'unfreezes', 'unfreezing'],
  ['steal', 'stole', 'stolen', 'steals', 'stealing'],
  ['shine', 'shone', 'shined', 'shines', 'shining'],
  ['outshine', 'outshone', 'outshines', 'outshining'],
  ['ring', 'rang', 'rung', 'rings', 'ringing'],
  ['wake', 'woke', 'woken', 'waked', 'wakes', 'waking'],
  ['awake', 'awoke', 'awoken', 'awaked', 'awakes', 'awaking'],
  ['tear', 'tore', 'torn', 'tears', 'tearing'],
  ['swear', 'swore', 'sworn', 'swears', 'swearing'],
  ['forswear', 'forswore', 'forsworn', 'forswears', 'forswearing'],
  ['shoot', 'shot', 'shoots', 'shooting'],
  ['overshoot', 'overshot', 'overshoots', 'overshooting'],
  ['hang', 'hung', 'hanged', 'hangs', 'hanging'],
  ['overhang', 'overhung', 'overhangs', 'overhanging'],
  ['swing', 'swung', 'swings', 'swinging'],
  ['dig', 'dug', 'digs', 'digging'],
  ['spin', 'spun', 'spins', 'spinning'],
  ['sink', 'sank', 'sunk', 'sunken', 'sinks', 'sinking'],
  ['spring', 'sprang', 'sprung', 'springs', 'springing'],
  ['shrink', 'shrank', 'shrunk', 'shrunken', 'shrinks', 'shrinking'],
  ['stink', 'stank', 'stunk', 'stinks', 'stinking'],
  ['bleed', 'bled', 'bleeds', 'bleeding'],
  ['feed', 'fed', 'feeds', 'feeding'],
  ['overfeed', 'overfed', 'overfeeds', 'overfeeding'],
  ['breed', 'bred', 'breeds', 'breeding'],
  ['inbreed', 'inbred', 'inbreeds', 'inbreeding'],
  ['interbreed', 'interbred', 'interbreeds', 'interbreeding'],
  ['sweep', 'swept', 'sweeps', 'sweeping'],
  ['weep', 'wept', 'weeps', 'weeping'],
  ['creep', 'crept', 'creeps', 'creeping'],
  ['leap', 'leapt', 'leaped', 'leaps', 'leaping'],
  ['kneel', 'knelt', 'kneeled', 'kneels', 'kneeling'],
  ['bend', 'bent', 'bends', 'bending'],
  ['unbend', 'unbent', 'unbends', 'unbending'],
  ['lend', 'lent', 'lends', 'lending'],
  ['rend', 'rent', 'rends', 'rending'],
  ['bind', 'bound', 'binds', 'binding'],
  ['unbind', 'unbound', 'unbinds', 'unbinding'],
  ['rebind', 'rebound', 'rebinds', 'rebinding'],
  ['bound', 'bounded', 'bounds', 'bounding'],
  ['wind', 'wound', 'winds', 'winding'],
  ['rewind', 'rewound', 'rewinds', 'rewinding'],
  ['unwind', 'unwound', 'unwinds', 'unwinding'],
  ['overwind', 'overwound', 'overwinds', 'overwinding'],
  ['wound', 'wounded', 'wounds', 'wounding'],
  ['grind', 'ground', 'grinds', 'grinding'],
  ['ground', 'grounded', 'grounds', 'grounding'],
  ['stick', 'stuck', 'sticks', 'sticking'],
  ['unstick', 'unstuck', 'unsticks', 'unsticking'],
  ['sting', 'stung', 'stings', 'stinging'],
  ['cling', 'clung', 'clings', 'clinging'],
  ['fling', 'flung', 'flings', 'flinging'],
  ['sling', 'slung', 'slings', 'slinging'],
  ['wring', 'wrung', 'wrings', 'wringing'],
  ['string', 'strung', 'strings', 'stringing'],
  ['restring', 'restrung', 'restrings', 'restringing'],
  ['unstring', 'unstrung', 'unstrings', 'unstringing'],
  ['hamstring', 'hamstrung', 'hamstrings', 'hamstringing'],
  ['split', 'splits', 'splitting'],
  ['spread', 'spreads', 'spreading'],
  ['burst', 'bursts', 'bursting'],
  ['hurt', 'hurts', 'hurting'],
  ['cost', 'costs', 'costing'],
  ['hit', 'hits', 'hitting'],
  ['fit', 'fitted', 'fits', 'fitting'],
  ['shut', 'shuts', 'shutting'],
  ['put', 'puts', 'putting'],
  ['input', 'inputted', 'inputs', 'inputting'],
  ['output', 'outputted', 'outputs', 'outputting'],
  ['slit', 'slits', 'slitting'],
  ['spit', 'spat', 'spits', 'spitting'],
  ['slide', 'slid', 'slides', 'sliding'],
  ['backslide', 'backslid', 'backslidden', 'backslides', 'backsliding'],
  ['stride', 'strode', 'stridden', 'strides', 'striding'],
  ['bestride', 'bestrode', 'bestridden', 'bestrides', 'bestriding'],
  ['strive', 'strove', 'striven', 'strived', 'strives', 'striving'],
  ['thrive', 'throve', 'thriven', 'thrived', 'thrives', 'thriving'],
  ['weave', 'wove', 'woven', 'weaved', 'weaves', 'weaving'],
  ['interweave', 'interwove', 'interwoven', 'interweaves', 'interweaving'],
  ['reweave', 'rewove', 'rewoven', 'reweaves', 'reweaving'],
  ['unweave', 'unwove', 'unwoven', 'unweaves', 'unweaving'],
  ['tread', 'trod', 'trodden', 'treads', 'treading'],
  ['beat', 'beaten', 'beats', 'beating'],
  ['burn', 'burnt', 'burned', 'burns', 'burning'],
  ['sunburn', 'sunburnt', 'sunburned', 'sunburns', 'sunburning'],
  ['dream', 'dreamt', 'dreamed', 'dreams', 'dreaming'],
  ['learn', 'learnt', 'learned', 'learns', 'learning'],
  ['unlearn', 'unlearnt', 'unlearned', 'unlearns', 'unlearning'],
  ['smell', 'smelt', 'smelled', 'smells', 'smelling'],
  ['spell', 'spelt', 'spelled', 'spells', 'spelling'],
  ['misspell', 'misspelt', 'misspelled', 'misspells', 'misspelling'],
  ['spill', 'spilt', 'spilled', 'spills', 'spilling'],
  ['spoil', 'spoilt', 'spoiled', 'spoils', 'spoiling'],
  ['speed', 'sped', 'speeded', 'speeds', 'speeding'],
  ['cast', 'casts', 'casting'],
  ['broadcast', 'broadcasted', 'broadcasts', 'broadcasting'],
  ['forecast', 'forecasted', 'forecasts', 'forecasting'],
  ['recast', 'recasts', 'recasting'],
  ['typecast', 'typecasts', 'typecasting'],
  ['telecast', 'telecasted', 'telecasts', 'telecasting'],
  ['slay', 'slew', 'slain', 'slays', 'slaying'],
  ['swell', 'swelled', 'swollen', 'swells', 'swelling'],
  ['smite', 'smote', 'smitten', 'smites', 'smiting'],
  ['dwell', 'dwelt', 'dwelled', 'dwells', 'dwelling'],
  ['abide', 'abode', 'abided', 'abides', 'abiding'],
  ['plead', 'pled', 'pleaded', 'pleads', 'pleading'],
  ['shear', 'sheared', 'shorn', 'shears', 'shearing'],
  ['hew', 'hewed', 'hewn', 'hews', 'hewing'],
  ['strew', 'strewed', 'strewn', 'strews', 'strewing'],
  ['sew', 'sewed', 'sewn', 'sews', 'sewing'],
  ['show', 'showed', 'shown', 'shows', 'showing'],
  ['sow', 'sowed', 'sown', 'sows', 'sowing'],
  ['resow', 'resowed', 'resown', 'resows', 'resowing'],
  ['mow', 'mowed', 'mown', 'mows', 'mowing'],
  ['dive', 'dove', 'dived', 'dives', 'diving'],
  ['sneak', 'snuck', 'sneaked', 'sneaks', 'sneaking'],
  ['prove', 'proved', 'proven', 'proves', 'proving'],
  ['disprove', 'disproved', 'disproven', 'disproves', 'disproving'],
  ['light', 'lit', 'lighted', 'lights', 'lighting'],
  ['relight', 'relit', 'relighted', 'relights', 'relighting'],
  ['alight', 'alit', 'alighted', 'alights', 'alighting'],
  ['knit', 'knitted', 'knits', 'knitting'],
  ['wed', 'wedded', 'weds', 'wedding'],
  ['wet', 'wetted', 'wets', 'wetting'],
  ['bet', 'betted', 'bets', 'betting'],
  ['rid', 'ridded', 'rids', 'ridding'],
  ['shed', 'sheds', 'shedding'],
  ['shred', 'shredded', 'shreds', 'shredding'],
  ['cleave', 'clove', 'cleft', 'cleaved', 'cloven', 'cleaves', 'cleaving'],
  ['chide', 'chid', 'chided', 'chidden', 'chides', 'chiding'],
  ['gird', 'girt', 'girded', 'girds', 'girding'],
  ['wreak', 'wrought', 'wreaked', 'wreaks', 'wreaking'],
  ['clad', 'clads', 'cladding'],
  ['clothe', 'clothed', 'clad', 'clothes', 'clothing'],
  ['shoe', 'shod', 'shoed', 'shoes', 'shoeing'],
  ['flee', 'fled', 'flees', 'fleeing'],
  ['slay', 'slew', 'slain', 'slays', 'slaying'],
  ['heave', 'hove', 'heaved', 'heaves', 'heaving'],
  ['lean', 'leant', 'leaned', 'leans', 'leaning'],
  ['melt', 'melted', 'molten', 'melts', 'melting'],
  ['shave', 'shaved', 'shaven', 'shaves', 'shaving'],
  ['stave', 'stove', 'staved', 'staves', 'staving'],
  ['sweat', 'sweated', 'sweats', 'sweating'],
  ['thrust', 'thrusts', 'thrusting'],
  ['quit', 'quitted', 'quits', 'quitting'],
  ['slink', 'slunk', 'slinks', 'slinking'],
  ['strew', 'strewed', 'strewn', 'strews', 'strewing'],
  ['tread', 'trod', 'trodden', 'treads', 'treading'],
  ['bleed', 'bled', 'bleeds', 'bleeding'],
  ['creep', 'crept', 'creeps', 'creeping']
];

const IRREGULAR_NOUN_FAMILIES = [
  ['child', 'children'],
  ['man', 'men'],
  ['woman', 'women'],
  ['foot', 'feet'],
  ['tooth', 'teeth'],
  ['goose', 'geese'],
  ['mouse', 'mice'],
  ['louse', 'lice'],
  ['ox', 'oxen'],
  ['person', 'people', 'persons'],
  ['die', 'dice', 'dies'],
  ['penny', 'pence', 'pennies'],
  ['leaf', 'leaves'],
  ['knife', 'knives'],
  ['life', 'lives'],
  ['wife', 'wives'],
  ['wolf', 'wolves'],
  ['calf', 'calves'],
  ['half', 'halves'],
  ['loaf', 'loaves'],
  ['self', 'selves'],
  ['shelf', 'shelves'],
  ['thief', 'thieves'],
  ['elf', 'elves'],
  ['sheaf', 'sheaves'],
  ['scarf', 'scarves', 'scarfs'],
  ['hoof', 'hooves', 'hoofs'],
  ['wharf', 'wharves', 'wharfs'],
  ['dwarf', 'dwarves', 'dwarfs'],
  ['cactus', 'cacti', 'cactuses'],
  ['octopus', 'octopuses', 'octopi'],
  ['fungus', 'fungi', 'funguses'],
  ['focus', 'foci', 'focuses'],
  ['nucleus', 'nuclei'],
  ['radius', 'radii', 'radiuses'],
  ['syllabus', 'syllabi', 'syllabuses'],
  ['stimulus', 'stimuli'],
  ['alumnus', 'alumni'],
  ['alumna', 'alumnae'],
  ['analysis', 'analyses'],
  ['basis', 'bases'],
  ['crisis', 'crises'],
  ['diagnosis', 'diagnoses'],
  ['hypothesis', 'hypotheses'],
  ['oasis', 'oases'],
  ['parenthesis', 'parentheses'],
  ['synopsis', 'synopses'],
  ['synthesis', 'syntheses'],
  ['thesis', 'theses'],
  ['axis', 'axes'],
  ['ellipsis', 'ellipses'],
  ['nemesis', 'nemeses'],
  ['neurosis', 'neuroses'],
  ['psychosis', 'psychoses'],
  ['prognosis', 'prognoses'],
  ['phenomenon', 'phenomena'],
  ['criterion', 'criteria'],
  ['automaton', 'automata', 'automatons'],
  ['bacterium', 'bacteria'],
  ['curriculum', 'curricula', 'curriculums'],
  ['datum', 'data'],
  ['medium', 'media', 'mediums'],
  ['memorandum', 'memoranda', 'memorandums'],
  ['stratum', 'strata'],
  ['millennium', 'millennia', 'millenniums'],
  ['symposium', 'symposia', 'symposiums'],
  ['stadium', 'stadia', 'stadiums'],
  ['referendum', 'referenda', 'referendums'],
  ['addendum', 'addenda'],
  ['erratum', 'errata'],
  ['ovum', 'ova'],
  ['spectrum', 'spectra', 'spectrums'],
  ['appendix', 'appendices', 'appendixes'],
  ['index', 'indices', 'indexes'],
  ['matrix', 'matrices', 'matrixes'],
  ['vertex', 'vertices', 'vertexes'],
  ['vortex', 'vortices', 'vortexes'],
  ['codex', 'codices'],
  ['apex', 'apices', 'apexes'],
  ['formula', 'formulae', 'formulas'],
  ['antenna', 'antennae', 'antennas'],
  ['vertebra', 'vertebrae', 'vertebras'],
  ['larva', 'larvae'],
  ['alga', 'algae'],
  ['nebula', 'nebulae', 'nebulas'],
  ['amoeba', 'amoebae', 'amoebas'],
  ['pupa', 'pupae', 'pupas'],
  ['potato', 'potatoes'],
  ['tomato', 'tomatoes'],
  ['hero', 'heroes'],
  ['echo', 'echoes'],
  ['veto', 'vetoes'],
  ['cargo', 'cargoes', 'cargos'],
  ['torpedo', 'torpedoes'],
  ['mosquito', 'mosquitoes', 'mosquitos'],
  ['volcano', 'volcanoes', 'volcanos'],
  ['zero', 'zeroes', 'zeros'],
  ['buffalo', 'buffaloes', 'buffalos'],
  ['tornado', 'tornadoes', 'tornados'],
  ['domino', 'dominoes', 'dominos'],
  ['embargo', 'embargoes'],
  ['motto', 'mottoes', 'mottos'],
  ['quiz', 'quizzes'],
  ['fez', 'fezzes'],
  ['bus', 'buses', 'busses'],
  ['seraph', 'seraphim', 'seraphs'],
  ['cherub', 'cherubim', 'cherubs'],
  ['chateau', 'chateaux', 'chateaus'],
  ['bureau', 'bureaux', 'bureaus'],
  ['plateau', 'plateaux', 'plateaus'],
  ['tableau', 'tableaux', 'tableaus'],
  ['graffito', 'graffiti'],
  ['paparazzo', 'paparazzi'],
  ['virtuoso', 'virtuosi', 'virtuosos'],
  ['libretto', 'libretti', 'librettos'],
  ['corpus', 'corpora'],
  ['genus', 'genera'],
  ['opus', 'opera', 'opuses'],
  ['bacillus', 'bacilli'],
  ['hippopotamus', 'hippopotami', 'hippopotamuses'],
  ['terminus', 'termini', 'terminuses']
];

const IRREGULAR_ADJ_FAMILIES = [
  ['good', 'better', 'best'],
  ['well', 'better', 'best'],
  ['bad', 'worse', 'worst'],
  ['ill', 'worse', 'worst'],
  ['far', 'farther', 'farthest', 'further', 'furthest'],
  ['little', 'less', 'least'],
  ['many', 'more', 'most'],
  ['much', 'more', 'most'],
  ['old', 'older', 'oldest', 'elder', 'eldest']
];

const INVARIANT_S_WORDS = new Set([
  'news', 'lens', 'chaos', 'atlas', 'bonus', 'campus', 'circus', 'citrus', 'focus', 'fungus',
  'genus', 'lotus', 'status', 'virus', 'cactus', 'octopus', 'walrus', 'iris', 'ibis', 'tennis',
  'pelvis', 'marquis', 'chassis', 'debris', 'corps', 'series', 'species', 'crossroads',
  'headquarters', 'means', 'innings', 'billiards', 'darts', 'measles', 'rickets', 'physics',
  'economics', 'mathematics', 'linguistics', 'athletics', 'politics', 'ethics', 'acoustics',
  'aerobics', 'calisthenics', 'gymnastics', 'electronics', 'optics', 'statistics', 'genetics',
  'his', 'has', 'was', 'its', 'this', 'yes', 'gas', 'bus', 'thus', 'plus', 'less', 'alias',
  'bias', 'canvas', 'christmas', 'compass', 'ethos', 'pathos', 'logos', 'cosmos', 'hubris'
]);

const NON_GERUND_ING_WORDS = new Set([
  'morning', 'evening', 'ceiling', 'nothing', 'anything', 'something', 'everything',
  'sibling', 'pudding', 'sterling', 'darling', 'duckling', 'gosling', 'sapling',
  'seedling', 'yearling', 'foundling', 'earthling', 'hireling', 'underling', 'weakling',
  'during', 'shilling', 'herring', 'awning', 'lightning', 'king', 'ring', 'sing', 'wing',
  'bring', 'thing', 'sting', 'cling', 'fling', 'sling', 'swing', 'wring'
]);

const NON_VERB_ED_WORDS = new Set([
  'wicked', 'naked', 'sacred', 'hundred', 'kindred', 'hatred', 'beloved', 'ragged', 'rugged',
  'jagged', 'dogged', 'crooked', 'wretched', 'bed', 'red', 'fed', 'led', 'wed', 'shed', 'sled',
  'sped', 'bred', 'bled', 'fled', 'pled', 'shred', 'tread', 'bread', 'dread', 'thread', 'spread'
]);

function isVowel(ch) {
  return ch === 'a' || ch === 'e' || ch === 'i' || ch === 'o' || ch === 'u';
}

function endsWithCVC(stem) {
  if (stem.length < 3) return false;
  const c2 = stem[stem.length - 1];
  const v = stem[stem.length - 2];
  const c1 = stem[stem.length - 3];
  return !isVowel(c1) && isVowel(v) && !isVowel(c2) && c2 !== 'w' && c2 !== 'x' && c2 !== 'y';
}

function generateRegularVerbForms(root, legalSet) {
  const forms = new Set([root]);
  const cands = [];

  if (/(s|x|z|ch|sh|o)$/.test(root)) {
    cands.push(root + 'es');
  } else if (root.endsWith('y') && root.length > 2 && !isVowel(root[root.length - 2])) {
    cands.push(root.slice(0, -1) + 'ies');
  } else {
    cands.push(root + 's');
  }

  if (root.endsWith('e')) {
    cands.push(root + 'd');
  } else if (root.endsWith('y') && root.length > 2 && !isVowel(root[root.length - 2])) {
    cands.push(root.slice(0, -1) + 'ied');
  } else if (root.endsWith('c')) {
    cands.push(root + 'ked');
  } else {
    cands.push(root + 'ed');
    if (endsWithCVC(root)) {
      cands.push(root + root[root.length - 1] + 'ed');
    }
  }

  if (root.endsWith('ie')) {
    cands.push(root.slice(0, -2) + 'ying');
  } else if (root.endsWith('e') && !root.endsWith('ee') && !root.endsWith('ye') && !root.endsWith('oe')) {
    cands.push(root.slice(0, -1) + 'ing');
  } else if (root.endsWith('c')) {
    cands.push(root + 'king');
  } else {
    cands.push(root + 'ing');
    if (endsWithCVC(root)) {
      cands.push(root + root[root.length - 1] + 'ing');
    }
  }

  for (const c of cands) {
    if (!legalSet.has(c)) continue;
    if (c !== root && NON_GERUND_ING_WORDS.has(c)) continue;
    if (c !== root && NON_VERB_ED_WORDS.has(c)) continue;
    if (c !== root && INVARIANT_S_WORDS.has(c)) continue;
    forms.add(c);
  }
  return Array.from(forms);
}

function generateRegularPluralCandidates(singular) {
  const cands = [];
  if (/(s|ss|x|z|ch|sh)$/.test(singular)) {
    cands.push(singular + 'es');
    if (singular.endsWith('z') || singular.endsWith('s')) {
      cands.push(singular + singular[singular.length - 1] + 'es');
    }
  } else if (singular.endsWith('y') && singular.length > 2 && !isVowel(singular[singular.length - 2])) {
    cands.push(singular.slice(0, -1) + 'ies');
  } else if (singular.endsWith('fe')) {
    cands.push(singular.slice(0, -2) + 'ves');
  } else if (singular.endsWith('f') && !singular.endsWith('ff')) {
    cands.push(singular.slice(0, -1) + 'ves');
  } else if (singular.endsWith('o')) {
    cands.push(singular + 'es', singular + 's');
  } else if (singular.endsWith('man') && singular.length > 3) {
    cands.push(singular.slice(0, -3) + 'men');
  }
  cands.push(singular + 's');
  return cands;
}

function generateRegularAdjPair(base, legalSet) {
  const pairs = [];
  if (base.endsWith('e')) {
    pairs.push([base + 'r', base + 'st']);
  } else if (base.endsWith('y') && base.length > 2 && !isVowel(base[base.length - 2])) {
    pairs.push([base.slice(0, -1) + 'ier', base.slice(0, -1) + 'iest']);
  } else {
    pairs.push([base + 'er', base + 'est']);
    if (endsWithCVC(base)) {
      const d = base + base[base.length - 1];
      pairs.push([d + 'er', d + 'est']);
    }
  }
  const forms = new Set([base]);
  for (const [comp, sup] of pairs) {
    if (legalSet.has(comp) && legalSet.has(sup)) {
      forms.add(comp);
      forms.add(sup);
    }
  }
  return Array.from(forms);
}

function isPureRomanNumeralWordNetGloss(gloss) {
  return /\b(cardinal number|roman numeral|denoting a quantity|being (?:one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|one hundred|two hundred|three hundred|four hundred|five hundred|\d+) more than)\b/i.test(
    gloss
  );
}

function parseWordNet() {
  const posFiles = [
    { pos: 'noun', index: 'index.noun', data: 'data.noun' },
    { pos: 'verb', index: 'index.verb', data: 'data.verb' },
    { pos: 'adjective', index: 'index.adj', data: 'data.adj' },
    { pos: 'adverb', index: 'index.adv', data: 'data.adv' }
  ];

  // Parse data.* for definitions, case-sensitivity, and lex_filenum topic
  // synsetByOffset: Map<`${pos}:${offset}`, { gloss, lexFilenum }>
  const wnEntries = new Map(); // lowerWord -> { posSet, lowerSeen, capSeen, glosses: [{pos, gloss, lexFilenum}], tagsenseCount }

  const ensureEntry = (w) => {
    let e = wnEntries.get(w);
    if (!e) {
      e = {
        posSet: new Set(),
        lowerSeen: false,
        capSeen: false,
        glosses: [],
        tagsenseCount: 0
      };
      wnEntries.set(w, e);
    }
    return e;
  };

  for (const pf of posFiles) {
    const dataText = fs.readFileSync(path.join(wnDbDir, pf.data), 'utf8');
    const lines = dataText.split('\n');
    for (const line of lines) {
      if (!line || line.startsWith('  ')) continue;
      const barIdx = line.indexOf(' | ');
      const head = barIdx >= 0 ? line.slice(0, barIdx) : line;
      const gloss = barIdx >= 0 ? line.slice(barIdx + 3).trim() : '';
      const parts = head.split(' ');
      const lexFilenum = parseInt(parts[1], 10);
      const wCnt = parseInt(parts[3], 16);
      if (!Number.isFinite(wCnt)) continue;

      for (let i = 0; i < wCnt; i++) {
        const raw = parts[4 + i * 2];
        if (!raw || !/^[A-Za-z]{2,}$/.test(raw)) continue;
        const lower = raw.toLowerCase();
        const entry = ensureEntry(lower);
        entry.posSet.add(pf.pos);
        if (raw === lower) entry.lowerSeen = true;
        else entry.capSeen = true;
        if (entry.glosses.length < 6 && gloss) {
          entry.glosses.push({ pos: pf.pos, gloss, lexFilenum: Number.isFinite(lexFilenum) ? lexFilenum : -1 });
        }
      }
    }

    // Parse index.* for tagsense_cnt (SemCor tagged frequency)
    const idxText = fs.readFileSync(path.join(wnDbDir, pf.index), 'utf8');
    for (const line of idxText.split('\n')) {
      if (!line || line.startsWith('  ')) continue;
      const parts = line.split(' ');
      const lemma = parts[0];
      if (!lemma || !/^[a-z]{2,}$/.test(lemma)) continue;
      const pCnt = parseInt(parts[3], 10);
      const tagsenseCnt = parseInt(parts[4 + pCnt + 1], 10);
      const entry = ensureEntry(lemma);
      entry.posSet.add(pf.pos);
      if (Number.isFinite(tagsenseCnt) && tagsenseCnt > 0) {
        entry.tagsenseCount += tagsenseCnt;
      }
    }
  }

  return wnEntries;
}

function build() {
  const t0 = performance.now();
  const baseSet = new Set();
  for (const raw of wordsArray) {
    const clean = raw.toLowerCase().trim();
    if (/^[a-z]{2,}$/.test(clean)) baseSet.add(clean);
  }
  const modernSet = new Set(MODERN_ENGLISH_WORDS.map((w) => w.toLowerCase().trim()));
  const wnEntries = parseWordNet();

  // Build legal word set, removing pure WordNet-only Roman numerals
  const legalSet = new Set([...baseSet, ...modernSet]);
  let removedRomans = 0;

  for (const [word] of wnEntries.entries()) {
    if (legalSet.has(word)) continue;
    if (ROMAN_NUMERAL_RE.test(word) && !LEGAL_ROMAN_HOMOGRAPHS.has(word)) {
      removedRomans++;
      continue;
    }
    legalSet.add(word);
  }

  // Build exact (lemma, POS) morphological families
  // familyKey = `${kind}:${root}` -> { id, root, kind, forms: Set<string> }
  const familiesByKey = new Map();
  const families = []; // [{ root, kind, forms: string[] }]

  const registerFamily = (root, kind, rawForms) => {
    const cleanRoot = root.trim().toLowerCase();
    const key = `${kind}:${cleanRoot}`;
    const valid = new Set();
    for (const f of rawForms) {
      const cf = f.trim().toLowerCase();
      if (legalSet.has(cf)) valid.add(cf);
    }
    if (legalSet.has(cleanRoot)) valid.add(cleanRoot);
    if (valid.size < 2) return null;

    let fam = familiesByKey.get(key);
    if (!fam) {
      fam = { id: families.length, root: cleanRoot, kind, formsSet: new Set() };
      familiesByKey.set(key, fam);
      families.push(fam);
    }
    for (const v of valid) fam.formsSet.add(v);
    return fam;
  };

  // 1. Irregular verbs (separate families per root — homographs stay independent)
  const irregularVerbRoots = new Set();
  for (const group of IRREGULAR_VERB_FAMILIES) {
    const root = group[0].toLowerCase();
    irregularVerbRoots.add(root);
    registerFamily(root, 'verb', group);
  }

  // 2. Regular verbs from WordNet index.verb
  for (const [word, info] of wnEntries.entries()) {
    if (!legalSet.has(word) || !info.posSet.has('verb')) continue;
    if (irregularVerbRoots.has(word)) continue;
    const forms = generateRegularVerbForms(word, legalSet);
    registerFamily(word, 'verb', forms);
  }

  // 3. Regular verbs not in WordNet (modern terms + base wordlist verbs whose -ed AND -ing both exist)
  for (const word of legalSet) {
    if (word.length < 3) continue;
    if (familiesByKey.has(`verb:${word}`)) continue;
    if (word.endsWith('s') || word.endsWith('ed') || word.endsWith('ing') || word.endsWith('ly')) continue;
    const wn = wnEntries.get(word);
    // If WordNet knows this word strictly as non-verb (e.g., adj/adv 'new'), skip heuristic verb promotion
    if (wn && wn.posSet.size > 0 && !wn.posSet.has('verb')) continue;
    const forms = generateRegularVerbForms(word, legalSet);
    const hasPast = forms.some((f) => f !== word && (f.endsWith('ed') || f.endsWith('d')));
    const hasGerund = forms.some((f) => f !== word && f.endsWith('ing'));
    if (hasPast && hasGerund) {
      registerFamily(word, 'verb', forms);
    }
  }

  // 4. Irregular nouns
  const irregularNounRoots = new Set();
  for (const group of IRREGULAR_NOUN_FAMILIES) {
    const root = group[0].toLowerCase();
    irregularNounRoots.add(root);
    registerFamily(root, 'noun', group);
  }

  // 5. Regular nouns from WordNet index.noun
  const claimedPlurals = new Set();
  for (const fam of families) {
    if (fam.kind === 'noun') {
      for (const f of fam.formsSet) if (f !== fam.root) claimedPlurals.add(f);
    }
  }

  for (const [word, info] of wnEntries.entries()) {
    if (!legalSet.has(word) || !info.posSet.has('noun')) continue;
    if (irregularNounRoots.has(word) || INVARIANT_S_WORDS.has(word)) continue;
    // Skip words that are already purely a plural of an irregular noun (e.g. 'children', 'mice')
    if (claimedPlurals.has(word)) continue;
    const forms = [word];
    for (const p of generateRegularPluralCandidates(word)) {
      if (legalSet.has(p) && !INVARIANT_S_WORDS.has(p)) forms.push(p);
    }
    const fam = registerFamily(word, 'noun', forms);
    if (fam) {
      for (const f of fam.formsSet) if (f !== word) claimedPlurals.add(f);
    }
  }

  // 6. Regular nouns not in WordNet (e.g. modern terms like selfie/selfies, emoji/emojis, base nouns)
  for (const word of legalSet) {
    if (word.length < 3 || INVARIANT_S_WORDS.has(word)) continue;
    if (familiesByKey.has(`noun:${word}`) || claimedPlurals.has(word)) continue;
    const wn = wnEntries.get(word);
    // Don't treat strictly adj/adv/verb-only WordNet words as singular nouns (e.g., new -> news)
    if (wn && wn.posSet.size > 0 && !wn.posSet.has('noun')) continue;
    if (word.endsWith('ed') || word.endsWith('ing') || word.endsWith('ly')) continue;

    const forms = [word];
    for (const p of generateRegularPluralCandidates(word)) {
      if (legalSet.has(p) && !INVARIANT_S_WORDS.has(p) && !claimedPlurals.has(p)) {
        forms.push(p);
      }
    }
    const fam = registerFamily(word, 'noun', forms);
    if (fam) {
      for (const f of fam.formsSet) if (f !== word) claimedPlurals.add(f);
    }
  }

  // 7. Irregular adjectives
  const irregularAdjRoots = new Set();
  for (const group of IRREGULAR_ADJ_FAMILIES) {
    const root = group[0].toLowerCase();
    irregularAdjRoots.add(root);
    registerFamily(root, 'adjective', group);
  }

  // 8. Regular adjectives from WordNet index.adj (require BOTH -er and -est to eliminate agentive noun noise)
  for (const [word, info] of wnEntries.entries()) {
    if (!legalSet.has(word) || !info.posSet.has('adjective')) continue;
    if (irregularAdjRoots.has(word) || word.length < 3) continue;
    const forms = generateRegularAdjPair(word, legalSet);
    if (forms.length >= 3) {
      registerFamily(word, 'adjective', forms);
    }
  }

  // Build sorted word array and per-word familyIds mapping
  const sortedWords = Array.from(legalSet).sort();
  const wordToIndex = new Map();
  for (let i = 0; i < sortedWords.length; i++) {
    wordToIndex.set(sortedWords[i], i);
  }

  // Map wordIndex -> array of familyIds
  const wordFamilyIds = Array.from({ length: sortedWords.length }, () => []);
  const compactFamilies = []; // [root, kindCode, formsWordIndices...]
  const kindToCode = { verb: 0, noun: 1, adjective: 2 };

  for (let fId = 0; fId < families.length; fId++) {
    const fam = families[fId];
    const sortedForms = Array.from(fam.formsSet).sort();
    const formIndices = [];
    for (const form of sortedForms) {
      const idx = wordToIndex.get(form);
      if (idx !== undefined) {
        wordFamilyIds[idx].push(fId);
        formIndices.push(idx);
      }
    }
    compactFamilies.push([fam.root, kindToCode[fam.kind], formIndices]);
  }

  // Propagate offensive flag across families so inflections of slurs/profanities are also flagged
  const offensiveWordIndices = new Set();
  for (const off of OFFENSIVE_ROOTS) {
    const idx = wordToIndex.get(off);
    if (idx === undefined) continue;
    offensiveWordIndices.add(idx);
    for (const fId of wordFamilyIds[idx]) {
      for (const siblingIdx of compactFamilies[fId][2]) {
        offensiveWordIndices.add(siblingIdx);
      }
    }
  }

  // Build compact columnar arrays for every word
  const flagsArr = new Array(sortedWords.length);
  const tagsenseArr = new Array(sortedWords.length);
  const topicArr = new Array(sortedWords.length); // -1 if none, else WordNet lex_filenum (0..44)
  const definitions = {}; // sparse map: wordIndex -> [posCode, glossary]
  const posToCode = { noun: 0, verb: 1, adjective: 2, adverb: 3 };

  let speakableCount = 0;
  let defCount = 0;
  let capOnlyCount = 0;
  let offensiveCount = 0;

  for (let i = 0; i < sortedWords.length; i++) {
    const w = sortedWords[i];
    const inBase = baseSet.has(w);
    const inModern = modernSet.has(w);
    const wn = wnEntries.get(w);
    const inWn = Boolean(wn);
    const capOnly = inWn && !inBase && !inModern && wn.capSeen && !wn.lowerSeen;
    const abbrev2 = w.length === 2 && inWn && !inBase && !inModern;
    const isOffensive = offensiveWordIndices.has(i);

    let defEntry = wn?.glosses[0];
    // Inherit definition from family root if word has no direct WordNet definition
    if (!defEntry && wordFamilyIds[i].length > 0) {
      for (const fId of wordFamilyIds[i]) {
        const rootWord = compactFamilies[fId][0];
        const rootWn = wnEntries.get(rootWord);
        if (rootWn?.glosses[0]) {
          defEntry = rootWn.glosses[0];
          break;
        }
      }
    }

    const hasDef = Boolean(defEntry?.gloss);
    if (hasDef) {
      defCount++;
      // Only store direct definitions sparsely; inherited ones can be looked up via family root at runtime!
      if (wn?.glosses[0]) {
        definitions[i] = [posToCode[wn.glosses[0].pos] ?? 0, wn.glosses[0].gloss];
      }
    }

    let tagsense = wn?.tagsenseCount ?? 0;
    let topic = wn?.glosses[0]?.lexFilenum ?? -1;
    if (tagsense === 0 && wordFamilyIds[i].length > 0) {
      for (const fId of wordFamilyIds[i]) {
        const rootWn = wnEntries.get(compactFamilies[fId][0]);
        if (rootWn && rootWn.tagsenseCount > tagsense) {
          tagsense = rootWn.tagsenseCount;
        }
        if (topic === -1 && rootWn?.glosses[0] && rootWn.glosses[0].lexFilenum >= 0) {
          topic = rootWn.glosses[0].lexFilenum;
        }
      }
    }

    const isTaxonomicCap = capOnly && /(idae|aceae|ales|formes|phyta|mycota|zoa|phyla)$/.test(w);
    const botSpeakable =
      !isOffensive &&
      !isTaxonomicCap &&
      (!capOnly || BOT_ALLOWED_CAP_TERMS.has(w)) &&
      (!abbrev2 || BOT_ALLOWED_CAP_TERMS.has(w)) &&
      !(w.length >= 3 && ROMAN_NUMERAL_RE.test(w) && !inBase);

    let flags = 0;
    if (inBase) flags |= LEXICON_FLAGS.IN_BASE;
    if (inWn) flags |= LEXICON_FLAGS.IN_WORDNET;
    if (inModern) flags |= LEXICON_FLAGS.IN_MODERN;
    if (capOnly) {
      flags |= LEXICON_FLAGS.CAP_ONLY;
      capOnlyCount++;
    }
    if (hasDef) flags |= LEXICON_FLAGS.HAS_DEF;
    if (isOffensive) {
      flags |= LEXICON_FLAGS.OFFENSIVE;
      offensiveCount++;
    }
    if (abbrev2) flags |= LEXICON_FLAGS.ABBREV_2;
    if (botSpeakable) {
      flags |= LEXICON_FLAGS.BOT_SPEAKABLE;
      speakableCount++;
    }

    flagsArr[i] = flags;
    tagsenseArr[i] = tagsense;
    topicArr[i] = topic;
  }

  // Build deterministic content hash as lexiconVersion
  const hashInput = JSON.stringify({
    schema: 1,
    wordCount: sortedWords.length,
    familyCount: compactFamilies.length,
    removedRomans,
    firstWord: sortedWords[0],
    lastWord: sortedWords[sortedWords.length - 1],
    sampleHashes: [
      sortedWords.join('\n').length,
      compactFamilies.length,
      speakableCount,
      defCount
    ]
  });
  const fullHash = crypto
    .createHash('sha256')
    .update(sortedWords.join('\n'))
    .update('\n---\n')
    .update(JSON.stringify(compactFamilies))
    .update('\n---\n')
    .update(hashInput)
    .digest('hex')
    .slice(0, 12);

  const lexiconVersion = `lex-v1-${fullHash}`;

  const payload = {
    schemaVersion: 1,
    lexiconVersion,
    stats: {
      totalWords: sortedWords.length,
      totalFamilies: compactFamilies.length,
      botSpeakableWords: speakableCount,
      wordsWithDefinitions: defCount,
      directDefinitions: Object.keys(definitions).length,
      capitalizedOnlyWords: capOnlyCount,
      offensiveFlaggedWords: offensiveCount,
      removedPureRomanNumerals: removedRomans
    },
    words: sortedWords,
    flags: flagsArr,
    tagsense: tagsenseArr,
    topics: topicArr,
    wordFamilies: wordFamilyIds,
    families: compactFamilies,
    definitions
  };

  fs.mkdirSync(outDir, { recursive: true });
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzBuf = zlib.gzipSync(jsonBuf, { level: 9 });
  fs.writeFileSync(outFile, gzBuf);

  const elapsedMs = (performance.now() - t0).toFixed(0);
  console.log(`Built frozen lexicon ${lexiconVersion} in ${elapsedMs}ms`);
  console.log(`  Output: ${path.relative(repoRoot, outFile)} (${(gzBuf.length / (1024 * 1024)).toFixed(2)} MB gz / ${(jsonBuf.length / (1024 * 1024)).toFixed(2)} MB raw)`);
  console.log(`  Stats:`, payload.stats);
}

function isUpToDate() {
  if (process.argv.includes('--force') || !process.argv.includes('--if-missing')) return false;
  if (!fs.existsSync(outFile)) return false;
  const outStat = fs.statSync(outFile);
  const scriptStat = fs.statSync(__filename);
  return outStat.mtimeMs >= scriptStat.mtimeMs && outStat.size > 100_000;
}

if (isUpToDate()) {
  console.log(`Frozen lexicon artifact is up to date (${path.relative(repoRoot, outFile)}).`);
} else {
  build();
}
