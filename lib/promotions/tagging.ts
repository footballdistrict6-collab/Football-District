/**
 * Suggests product attributes from titles ("Real Madrid Home Jersey 2026/27",
 * "Arsenal 26/27 Tracksuit") for the admin bulk tagger. Suggestions are only
 * proposals: the admin reviews them before anything is saved, and fields that
 * already have a value are never touched.
 */

/** Canonical club / national-team name → title aliases (lower-case, matched as whole words). */
export const KNOWN_TEAMS: Record<string, string[]> = {
  'Real Madrid': ['real madrid'],
  Barcelona: ['fc barcelona', 'barcelona', 'barca', 'barça'],
  'Atletico Madrid': ['atletico madrid', 'atlético madrid', 'atletico de madrid'],
  'Manchester United': ['manchester united', 'man united', 'man utd'],
  'Manchester City': ['manchester city', 'man city'],
  Arsenal: ['arsenal'],
  Chelsea: ['chelsea'],
  Liverpool: ['liverpool'],
  Tottenham: ['tottenham', 'spurs'],
  'Newcastle United': ['newcastle united', 'newcastle'],
  'Aston Villa': ['aston villa'],
  'Bayern Munich': ['bayern munich', 'bayern münchen', 'bayern'],
  'Borussia Dortmund': ['borussia dortmund', 'dortmund', 'bvb'],
  Juventus: ['juventus', 'juve'],
  'AC Milan': ['ac milan'],
  'Inter Milan': ['inter milan', 'inter'],
  Napoli: ['napoli'],
  'AS Roma': ['as roma', 'roma'],
  PSG: ['paris saint-germain', 'paris saint germain', 'psg'],
  Marseille: ['marseille', 'olympique de marseille'],
  'Al Nassr': ['al nassr', 'al-nassr'],
  'Al Hilal': ['al hilal', 'al-hilal'],
  'Inter Miami': ['inter miami'],
  Ajax: ['ajax'],
  Benfica: ['benfica'],
  Porto: ['fc porto', 'porto'],
  Celtic: ['celtic'],
  Argentina: ['argentina'],
  Brazil: ['brazil', 'brasil'],
  France: ['france'],
  Germany: ['germany'],
  Italy: ['italy'],
  Spain: ['spain'],
  Portugal: ['portugal'],
  England: ['england'],
  Netherlands: ['netherlands', 'holland'],
  Belgium: ['belgium'],
  Croatia: ['croatia'],
  Morocco: ['morocco'],
  Japan: ['japan'],
  Mexico: ['mexico'],
  USA: ['usa', 'united states'],
  Lebanon: ['lebanon'],
  'Saudi Arabia': ['saudi arabia'],
};

const BRAND_HINTS: [RegExp, string][] = [
  [/\bnike\b|\bphantom\b|\bmercurial\b|\bvapor\b|\bsuperfly\b|\btiempo\b/i, 'Nike'],
  [/\badidas\b|\bpredator\b|\bx crazyfast\b|\bf50\b/i, 'Adidas'],
  [/\bpuma\b/i, 'Puma'],
  [/\bnew balance\b/i, 'New Balance'],
];

const TAG_HINTS: [RegExp, string][] = [
  [/\bsocks?\b/i, 'socks'],
  [/\bshorts?\b/i, 'shorts'],
  [/\bshin ?pads?\b|\bshinguards?\b/i, 'shinpads'],
  [/\bgloves?\b/i, 'gloves'],
  [/\bplayer version\b/i, 'player-version'],
  [/\bfan version\b/i, 'fan-version'],
  [/\bretro\b/i, 'retro'],
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Longest alias first, so "inter miami" beats "inter". */
const TEAM_PATTERNS: { name: string; re: RegExp; len: number }[] = Object.entries(KNOWN_TEAMS)
  .flatMap(([name, aliases]) => aliases.map((a) => ({ name, re: new RegExp(`(^|[^\\p{L}])${escape(a)}($|[^\\p{L}])`, 'iu'), len: a.length })))
  .sort((a, b) => b.len - a.len);

export function guessTeam(title: string, clubNames: string[] = []): string | null {
  // existing clubs first (admin-created names win)
  const own = [...clubNames].sort((a, b) => b.length - a.length).find((n) => new RegExp(`(^|[^\\p{L}])${escape(n)}($|[^\\p{L}])`, 'iu').test(title));
  if (own) return own;
  return TEAM_PATTERNS.find((t) => t.re.test(title))?.name ?? null;
}

/** "26/27", "2026/27", "2026-2027" → "2026-2027". Single retro years ("2006") are not seasons. */
export function guessSeason(title: string): string | null {
  const m = title.match(/(?<!\d)(?:20)?(\d{2})\s*[/-]\s*(?:20)?(\d{2})(?!\d)/);
  if (!m) return null;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (b !== (a + 1) % 100) return null;
  return `20${m[1]}-20${m[2]}`;
}

export function guessBrand(title: string): string | null {
  return BRAND_HINTS.find(([re]) => re.test(title))?.[1] ?? null;
}

export function guessTags(title: string): string[] {
  return TAG_HINTS.filter(([re]) => re.test(title)).map(([, t]) => t);
}

export interface TagSuggestion {
  club?: string;
  season?: string;
  brand?: string;
  addTags?: string[];
}

/** Proposals for the empty fields of one product. */
export function suggestAttributes(
  p: { title: string; club_id?: string | null; season?: string | null; brand?: string | null; tags?: string[] | null },
  clubNames: string[] = [],
): TagSuggestion {
  const s: TagSuggestion = {};
  if (!p.club_id) {
    const club = guessTeam(p.title, clubNames);
    if (club) s.club = club;
  }
  if (!p.season) {
    const season = guessSeason(p.title);
    if (season) s.season = season;
  }
  if (!p.brand) {
    const brand = guessBrand(p.title);
    if (brand) s.brand = brand;
  }
  const have = new Set((p.tags ?? []).map((t) => t.toLowerCase()));
  const add = guessTags(p.title).filter((t) => !have.has(t));
  if (add.length) s.addTags = add;
  return s;
}
