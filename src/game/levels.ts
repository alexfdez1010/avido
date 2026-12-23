import { isEs, tx } from '@/i18n';

export const LEVEL_TITLES = isEs
  ? ['Curioso', 'Hojeador', 'Aprendiz de tinta', 'Lector constante', 'Devoralibros', 'Ratón de biblioteca', 'Bibliófilo', 'Erudito', 'Sabio de papel', 'Guardián del canon', 'Leyenda de tinta']
  : ['Curious', 'Page-flipper', 'Ink apprentice', 'Steady reader', 'Book devourer', 'Bookworm', 'Bibliophile', 'Scholar', 'Paper sage', 'Keeper of the canon', 'Ink legend'];

/** Titles past the regular ladder, for readers who have been at it for months or years. */
const VETERAN_TITLES: [from: number, title: string][] = [
  [40, tx('Cartógrafo de mundos', 'Cartographer of worlds')],
  [50, tx('Alquimista de historias', 'Alchemist of stories')],
  [60, tx('Arquitecto de Babel', 'Architect of Babel')],
  [75, tx('Bibliotecario de Alejandría', 'Librarian of Alexandria')],
  [90, tx('Domador de infolios', 'Tamer of folios')],
  [110, tx('Cronista de la tribu', 'Chronicler of the tribe')],
  [130, tx('Memoria de elefante', 'Memory of an elephant')],
  [160, tx('Oráculo de tinta', 'Oracle of ink')],
  [200, tx('Lector infinito', 'Infinite reader')],
];

export function xpForLevel(level: number): number {
  if (level <= 1) return 0;
  return Math.round(80 * Math.pow(level - 1, 1.7));
}

export function levelFromXp(xp: number): number {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level++;
  return level;
}

export function levelTitle(level: number): string {
  const veteran = VETERAN_TITLES.filter(([from]) => level >= from).pop();
  if (veteran) return veteran[1];
  return LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((level - 1) / 3))];
}

export function levelProgress(xp: number) {
  const level = levelFromXp(xp);
  const floor = xpForLevel(level);
  const next = xpForLevel(level + 1);
  return { level, current: xp - floor, needed: next - floor, ratio: (xp - floor) / (next - floor), toNext: next - xp };
}

export function streakMultiplier(streak: number): number {
  return 1 + Math.min(streak, 25) * 0.02;
}
