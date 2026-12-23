import type { AchievementIcon } from '@/components/trophies/achievement-icons';
import { tx } from '@/i18n';

import type { AchievementContext } from './insights';

export type { AchievementContext } from './insights';

export type CollectionId = 'paper' | 'time' | 'streak' | 'shelf' | 'explorer' | 'clock' | 'calendar' | 'guild' | 'mastery' | 'secret';

/** Rarity, named after how a book is bound. */
export type Tier = 1 | 2 | 3 | 4;

export type Achievement = {
  id: string;
  collection: CollectionId;
  tier: Tier;
  icon: AchievementIcon;
  title: string;
  desc: string;
  /** Shown instead of the description while a secret is locked. */
  hint?: string;
  xp: number;
  metric: (c: AchievementContext) => number;
  target: number;
  unit?: 'hours' | 'minutes';
};

export const TIER_NAMES: Record<Tier, string> = {
  1: tx('Rústica', 'Paperback'),
  2: tx('Tapa dura', 'Hardcover'),
  3: tx('Edición de lujo', 'Deluxe edition'),
  4: tx('Incunable', 'Incunabulum'),
};

export const COLLECTIONS: { id: CollectionId; name: string; icon: AchievementIcon }[] = [
  { id: 'paper', name: tx('Montaña de papel', 'Paper mountain'), icon: 'mountain' },
  { id: 'time', name: tx('Reloj de arena', 'Hourglass'), icon: 'hourglass' },
  { id: 'streak', name: tx('Fuego lento', 'Slow burn'), icon: 'flame' },
  { id: 'shelf', name: tx('La estantería', 'The bookshelf'), icon: 'library' },
  { id: 'explorer', name: tx('Cartografía', 'Cartography'), icon: 'compass' },
  { id: 'clock', name: tx('A todas horas', 'Around the clock'), icon: 'moonStar' },
  { id: 'calendar', name: tx('Días señalados', 'Red-letter days'), icon: 'calendarHeart' },
  { id: 'guild', name: tx('Gremio de misiones', 'Quest guild'), icon: 'swords' },
  { id: 'mastery', name: tx('Maestría', 'Mastery'), icon: 'crown' },
  { id: 'secret', name: tx('Pasadizos secretos', 'Secret passages'), icon: 'key' },
];

type Text = [title: string, desc: string, hint?: string];
type Metric = (c: AchievementContext) => number;

const tierFor = (xp: number): Tier => (xp >= 2000 ? 4 : xp >= 700 ? 3 : xp >= 200 ? 2 : 1);

const collection =
  (id: CollectionId) =>
  (key: string, icon: AchievementIcon, xp: number, target: number, metric: Metric, es: Text, en: Text, unit?: Achievement['unit']): Achievement => ({
    id: key,
    collection: id,
    tier: tierFor(xp),
    icon,
    title: tx(es[0], en[0]),
    desc: tx(es[1], en[1]),
    hint: es[2] && en[2] ? tx(es[2], en[2]) : undefined,
    xp,
    target,
    metric,
    unit,
  });

const HOUR = 3600;
const flag = (read: (c: AchievementContext) => boolean): Metric => (c) => (read(c) ? 1 : 0);
const onDate = (...dates: string[]): Metric => (c) => (dates.some((d) => c.dates.has(d)) ? 1 : 0);

const pages: Metric = (c) => c.totalPages;
const seconds: Metric = (c) => c.totalSec;
const session: Metric = (c) => c.longestSession;
const streak: Metric = (c) => c.bestStreak;
const goals: Metric = (c) => c.goalsMet;
const finished: Metric = (c) => c.finished;
const shelf: Metric = (c) => c.librarySize;
const quests: Metric = (c) => c.questsDone;
const level: Metric = (c) => c.level;

const paper = collection('paper');
const time = collection('time');
const fire = collection('streak');
const books = collection('shelf');
const explorer = collection('explorer');
const clock = collection('clock');
const calendar = collection('calendar');
const guild = collection('guild');
const mastery = collection('mastery');
const secret = collection('secret');

/** IDs are persisted in progress and backups. Never rename or reuse them. */
const CATALOG: Achievement[] = [
  // Pages. Sheet thickness comparisons assume 0.1 mm paper printed on both sides.
  paper('pages100', 'footprints', 100, 100, pages, ['Campamento base', 'Lee 100 páginas'], ['Base camp', 'Read 100 pages']),
  paper('pages451', 'flame', 250, 451, pages, ['Fahrenheit 451', 'Lee 451 páginas sin quemar ninguna'], ['Fahrenheit 451', 'Read 451 pages without burning any']),
  paper('pages1000', 'mountain', 600, 1000, pages, ['Mil páginas', 'Lee 1.000 páginas'], ['Thousand pages', 'Read 1,000 pages']),
  paper('pages1984', 'eye', 700, 1984, pages, ['El Gran Hermano te lee', 'Lee 1.984 páginas'], ['Big Brother is reading', 'Read 1,984 pages']),
  paper('pages4000', 'words', 1200, 4000, pages, ['Un millón de palabras', 'Lee 4.000 páginas, cerca de un millón de palabras'], ['A million words', 'Read 4,000 pages, about a million words']),
  paper('pages5000', 'ruler', 2000, 5000, pages, ['Un palmo de papel', 'Lee 5.000 páginas, unos 25 cm de grosor'], ['Ten inches of paper', 'Read 5,000 pages, a stack about 10 inches thick']),
  paper('pages10000', 'snowPeak', 2500, 10000, pages, ['Ochomil literario', 'Lee 10.000 páginas'], ['Literary eight-thousander', 'Read 10,000 pages']),
  paper('pages20000', 'ship', 3500, 20000, pages, ['Veinte mil páginas de viaje', 'Lee 20.000 páginas'], ['Twenty thousand pages', 'Read 20,000 pages']),
  paper('pages35000', 'users', 5000, 35000, pages, ['Tu altura en papel', 'Lee 35.000 páginas, una torre de 1,75 m'], ['Your height in paper', 'Read 35,000 pages, a tower 1.75 m tall']),
  paper('pages60000', 'tower', 7000, 60000, pages, ['Torre de Babel', 'Lee 60.000 páginas, tres metros de papel'], ['Tower of Babel', 'Read 60,000 pages, three metres of paper']),
  paper('pages100000', 'rocket', 10000, 100000, pages, ['A la altura de una jirafa', 'Lee 100.000 páginas, cinco metros de papel'], ['As tall as a giraffe', 'Read 100,000 pages, five metres of paper']),
  paper('day50', 'zap', 200, 50, (c) => c.maxDayPages, ['Del tirón', 'Lee 50 páginas en un día'], ['In one go', 'Read 50 pages in one day']),
  paper('day100', 'wand', 600, 100, (c) => c.maxDayPages, ['No podía parar', 'Lee 100 páginas en un día'], ['Page-turner', 'Read 100 pages in one day']),
  paper('chapters10', 'scroll', 100, 10, (c) => c.chapters, ['Y entonces…', 'Termina 10 capítulos'], ['And then…', 'Finish 10 chapters']),
  paper('chapters100', 'files', 400, 100, (c) => c.chapters, ['Solo uno más', 'Termina 100 capítulos'], ['Just one more', 'Finish 100 chapters']),
  paper('chapters500', 'clapper', 1200, 500, (c) => c.chapters, ['Continuará', 'Termina 500 capítulos'], ['To be continued', 'Finish 500 chapters']),
  paper('chapters1001', 'lamp', 2500, 1001, (c) => c.chapters, ['Sherezade', 'Termina 1.001 capítulos'], ['Scheherazade', 'Finish 1,001 chapters']),

  // Reading time.
  time('hour1', 'timer', 80, HOUR, seconds, ['Primera hora', 'Suma 1 hora de lectura'], ['First hour', '1 hour of total reading'], 'hours'),
  time('hour10', 'coffee', 300, 10 * HOUR, seconds, ['Se enfría el café', 'Suma 10 horas de lectura'], ['Cold coffee', '10 hours of total reading'], 'hours'),
  time('hour24', 'sun', 500, 24 * HOUR, seconds, ['Un día entero', 'Suma 24 horas de lectura'], ['A whole day', '24 hours of total reading'], 'hours'),
  time('hour50', 'sofa', 1000, 50 * HOUR, seconds, ['El sofá te conoce', 'Suma 50 horas de lectura'], ['The sofa knows you', '50 hours of total reading'], 'hours'),
  time('hour100', 'hourglass', 2000, 100 * HOUR, seconds, ['Cien horas de soledad', 'Suma 100 horas de lectura'], ['Hundred hours of solitude', '100 hours of total reading'], 'hours'),
  time('hour168', 'calendar', 2000, 168 * HOUR, seconds, ['Semana sin dormir', 'Suma 168 horas de lectura, siete días completos'], ['A week awake', '168 hours of total reading, seven full days'], 'hours'),
  time('hour300', 'sailboat', 2500, 300 * HOUR, seconds, ['Rumbo a Ítaca', 'Suma 300 horas de lectura'], ['Bound for Ithaca', '300 hours of total reading'], 'hours'),
  time('hour500', 'cake', 4000, 500 * HOUR, seconds, ['En busca del tiempo leído', 'Suma 500 horas de lectura'], ['In search of read time', '500 hours of total reading'], 'hours'),
  time('hour720', 'moon', 5000, 720 * HOUR, seconds, ['Un mes en otro mundo', 'Suma 720 horas de lectura, treinta días completos'], ['A month elsewhere', '720 hours of total reading, thirty full days'], 'hours'),
  time('hour1000', 'infinity', 7000, 1000 * HOUR, seconds, ['La historia interminable', 'Suma 1.000 horas de lectura'], ['The neverending story', '1,000 hours of total reading'], 'hours'),
  time('hour2000', 'orbit', 10000, 2000 * HOUR, seconds, ['Dilatación temporal', 'Suma 2.000 horas de lectura'], ['Time dilation', '2,000 hours of total reading'], 'hours'),
  time('session30', 'waves', 120, 1800, session, ['Inmersión', 'Una sesión de 30 minutos'], ['Immersion', 'A 30-minute session'], 'minutes'),
  time('session60', 'dumbbell', 250, 3600, session, ['Maratón', 'Una sesión de 60 minutos'], ['Marathon', 'A 60-minute session'], 'minutes'),
  time('session90', 'clapper', 400, 5400, session, ['Mejor que la película', 'Una sesión de 90 minutos'], ['Better than the film', 'A 90-minute session'], 'minutes'),
  time('session120', 'fish', 700, 7200, session, ['A pulmón', 'Una sesión de 2 horas'], ['Free diver', 'A 2-hour session'], 'minutes'),
  time('oneBook10', 'bookHeart', 300, 10 * HOUR, (c) => c.longestBookSec, ['Relación estable', 'Dedica 10 horas a un mismo libro'], ['Going steady', 'Spend 10 hours with one book'], 'hours'),
  time('oneBook30', 'rose', 1000, 30 * HOUR, (c) => c.longestBookSec, ['Amor en los tiempos del papel', 'Dedica 30 horas a un mismo libro'], ['Love in the time of paper', 'Spend 30 hours with one book'], 'hours'),

  // Streaks and days on target.
  fire('streak3', 'zap', 60, 3, streak, ['Chispa', 'Racha de 3 días'], ['Spark', '3-day streak']),
  fire('streak7', 'flame', 150, 7, streak, ['Semana de fuego', 'Racha de 7 días'], ['Week on fire', '7-day streak']),
  fire('streak14', 'kindling', 300, 14, streak, ['Hábito', 'Racha de 14 días'], ['Habit', '14-day streak']),
  fire('streak30', 'tent', 700, 30, streak, ['Imparable', 'Racha de 30 días'], ['Unstoppable', '30-day streak']),
  fire('streak50', 'lightbulb', 1000, 50, streak, ['Faro encendido', 'Racha de 50 días'], ['Lighthouse', '50-day streak']),
  fire('streak80', 'globe', 1500, 80, streak, ['La vuelta al mundo', 'Racha de 80 días'], ['Around the world', '80-day streak']),
  fire('streak100', 'shield', 2500, 100, streak, ['Centenario', 'Racha de 100 días'], ['Centurion', '100-day streak']),
  fire('streak200', 'gem', 3000, 200, streak, ['Diamante pulido', 'Racha de 200 días'], ['Polished diamond', '200-day streak']),
  fire('streak365', 'earth', 5000, 365, streak, ['Una vuelta al Sol', 'Racha de 365 días'], ['Once around the Sun', '365-day streak']),
  fire('streak500', 'satellite', 6000, 500, streak, ['Houston, aquí sigo', 'Racha de 500 días'], ['Houston, still here', '500-day streak']),
  fire('streak730', 'telescope', 8000, 730, streak, ['Y otra vuelta más', 'Racha de 730 días'], ['And round again', '730-day streak']),
  fire('streak1000', 'star', 10000, 1000, streak, ['Estrella fija', 'Racha de 1.000 días'], ['Fixed star', '1,000-day streak']),
  fire('goal7', 'calendarCheck', 150, 7, goals, ['Cumplidor', 'Cumple tu meta 7 días'], ['Reliable', 'Hit your goal on 7 days']),
  fire('goal30', 'milestone', 600, 30, goals, ['Disciplina', 'Cumple tu meta 30 días'], ['Discipline', 'Hit your goal on 30 days']),
  fire('goal100', 'bricks', 1200, 100, goals, ['Ladrillo a ladrillo', 'Cumple tu meta 100 días'], ['Brick by brick', 'Hit your goal on 100 days']),
  fire('goal365', 'tree', 3000, 365, goals, ['Raíces', 'Cumple tu meta 365 días'], ['Roots', 'Hit your goal on 365 days']),
  fire('goal1000', 'trees', 8000, 1000, goals, ['Bosque de papel', 'Cumple tu meta 1.000 días'], ['Paper forest', 'Hit your goal on 1,000 days']),
  fire('month1', 'calendar', 400, 1, (c) => c.steadyMonths, ['Mes redondo', 'Cumple tu meta 20 días en un mismo mes'], ['A solid month', 'Hit your goal on 20 days in one month']),
  fire('month6', 'leaf', 1200, 6, (c) => c.steadyMonths, ['Medio año en forma', 'Cumple tu meta al menos 20 días en 6 meses distintos'], ['Half a year strong', 'Hit your goal on 20 days a month, 6 months in all']),
  fire('month12', 'castle', 3000, 12, (c) => c.steadyMonths, ['Fortaleza', 'Cumple tu meta al menos 20 días en 12 meses distintos'], ['Fortress', 'Hit your goal on 20 days a month, 12 months in all']),
  fire('month36', 'landmark', 8000, 36, (c) => c.steadyMonths, ['Patrimonio de la humanidad', 'Cumple tu meta al menos 20 días en 36 meses distintos'], ['World heritage', 'Hit your goal on 20 days a month, 36 months in all']),
  fire('freeze1', 'snowflake', 80, 1, (c) => c.freezesUsed, ['Bajo cero', 'Salva una racha con un protector'], ['Below zero', 'Save a streak with a freeze']),
  fire('back7', 'refresh', 150, 7, (c) => c.longestBreak, ['Donde lo dejamos', 'Vuelve a leer tras una semana de descanso'], ['Where were we', 'Come back to reading after a week off']),

  // Finished books and shelf size.
  books('open1', 'bookOpen', 50, 1, (c) => c.booksOpened, ['Primera página', 'Abre tu primer libro'], ['First page', 'Open your first book']),
  books('fin1', 'bookCheck', 300, 1, finished, ['Fin', 'Termina tu primer libro'], ['The end', 'Finish your first book']),
  books('fin3', 'users', 350, 3, finished, ['Los tres mosqueteros', 'Termina 3 libros'], ['The three musketeers', 'Finish 3 books']),
  books('fin5', 'bookCopy', 500, 5, finished, ['Coleccionista', 'Termina 5 libros'], ['Collector', 'Finish 5 books']),
  books('fin12', 'calendarCheck', 900, 12, finished, ['Uno al mes', 'Termina 12 libros'], ['One a month', 'Finish 12 books']),
  books('fin25', 'soup', 1500, 25, finished, ['Devorador', 'Termina 25 libros'], ['Devourer', 'Finish 25 books']),
  books('fin50', 'library', 3000, 50, finished, ['Biblioteca andante', 'Termina 50 libros'], ['Walking library', 'Finish 50 books']),
  books('fin75', 'door', 3500, 75, finished, ['Puerta a otros mundos', 'Termina 75 libros'], ['Door to other worlds', 'Finish 75 books']),
  books('fin100', 'award', 5000, 100, finished, ['Cien vidas', 'Termina 100 libros'], ['A hundred lives', 'Finish 100 books']),
  books('fin200', 'castle', 7000, 200, finished, ['El nombre de la rosa', 'Termina 200 libros'], ['The name of the rose', 'Finish 200 books']),
  books('fin365', 'landmark', 10000, 365, finished, ['Biblioteca de Alejandría', 'Termina 365 libros'], ['Library of Alexandria', 'Finish 365 books']),
  books('month3', 'rabbit', 600, 3, (c) => c.bestMonthFinishes, ['Racha de finales', 'Termina 3 libros en un mes'], ['Run of endings', 'Finish 3 books in one month']),
  books('month5', 'party', 1500, 5, (c) => c.bestMonthFinishes, ['Mes desatado', 'Termina 5 libros en un mes'], ['Wild month', 'Finish 5 books in one month']),
  books('year12', 'medal', 1000, 12, (c) => c.bestYearFinishes, ['Buena cosecha', 'Termina 12 libros en un año natural'], ['Good vintage', 'Finish 12 books in a calendar year']),
  books('year24', 'wine', 2000, 24, (c) => c.bestYearFinishes, ['Gran reserva', 'Termina 24 libros en un año natural'], ['Grand reserve', 'Finish 24 books in a calendar year']),
  books('year52', 'trophy', 5000, 52, (c) => c.bestYearFinishes, ['Un libro por semana', 'Termina 52 libros en un año natural'], ['A book a week', 'Finish 52 books in a calendar year']),
  books('thick500', 'bricks', 500, 500, (c) => c.thickest, ['Sujetapuertas', 'Termina un libro de 500 páginas'], ['Doorstop', 'Finish a 500-page book']),
  books('thick1000', 'swords', 1500, 1000, (c) => c.thickest, ['Guerra y paz', 'Termina un libro de 1.000 páginas'], ['War and peace', 'Finish a 1,000-page book']),
  books('lib10', 'files', 80, 10, shelf, ['Estantería', 'Reúne 10 libros en tu biblioteca'], ['Bookshelf', 'Have 10 books in your library']),
  books('lib50', 'library', 250, 50, shelf, ['Se comba la balda', 'Reúne 50 libros en tu biblioteca'], ['Sagging shelf', 'Have 50 books in your library']),
  books('lib200', 'libraryBig', 700, 200, shelf, ['Tsundoku', 'Reúne 200 libros en tu biblioteca'], ['Tsundoku', 'Have 200 books in your library']),

  // Variety.
  explorer('author3', 'handshake', 200, 3, (c) => c.authors, ['Encantado de leerte', 'Termina libros de 3 autores distintos'], ['Pleased to read you', 'Finish books by 3 different authors']),
  explorer('author10', 'users', 600, 10, (c) => c.authors, ['Tertulia', 'Termina libros de 10 autores distintos'], ['Literary salon', 'Finish books by 10 different authors']),
  explorer('author25', 'theater', 1500, 25, (c) => c.authors, ['Reparto coral', 'Termina libros de 25 autores distintos'], ['Ensemble cast', 'Finish books by 25 different authors']),
  explorer('author60', 'door', 4000, 60, (c) => c.authors, ['Aforo completo', 'Termina libros de 60 autores distintos'], ['Full house', 'Finish books by 60 different authors']),
  explorer('same3', 'quote', 300, 3, (c) => c.sameAuthor, ['Club de fans', 'Termina 3 libros del mismo autor'], ['Fan club', 'Finish 3 books by the same author']),
  explorer('same7', 'pen', 1000, 7, (c) => c.sameAuthor, ['Obras completas', 'Termina 7 libros del mismo autor'], ['Complete works', 'Finish 7 books by the same author']),
  explorer('format2', 'shapes', 200, 2, (c) => c.formats, ['Bilingüe', 'Termina libros en 2 formatos distintos'], ['Bilingual', 'Finish books in 2 different formats']),
  explorer('format3', 'puzzle', 500, 3, (c) => c.formats, ['Piedra Rosetta', 'Termina libros en 3 formatos distintos'], ['Rosetta stone', 'Finish books in 3 different formats']),
  explorer('abc5', 'type', 250, 5, (c) => c.initials, ['Sopa de letras', 'Termina libros cuyo título empiece por 5 letras distintas'], ['Alphabet soup', 'Finish titles starting with 5 different letters']),
  explorer('abc13', 'languages', 900, 13, (c) => c.initials, ['Medio abecedario', 'Termina libros cuyo título empiece por 13 letras distintas'], ['Half the alphabet', 'Finish titles starting with 13 different letters']),
  explorer('abc22', 'scroll', 4000, 22, (c) => c.initials, ['De la A a casi la Z', 'Termina libros cuyo título empiece por 22 letras distintas'], ['From A to nearly Z', 'Finish titles starting with 22 different letters']),
  explorer('open3', 'route', 100, 3, (c) => c.openBooks, ['Tres frentes', 'Lleva 3 libros a la vez'], ['Three fronts', 'Have 3 books on the go']),
  explorer('open6', 'map', 300, 6, (c) => c.openBooks, ['Rayuela', 'Lleva 6 libros a la vez'], ['Hopscotch', 'Have 6 books on the go']),
  explorer('speed', 'rabbit', 400, 1, flag((c) => c.speedReader), ['Velocista', 'Termina un libro en menos de 7 días'], ['Speed reader', 'Finish a book in under 7 days']),
  explorer('speed10', 'zap', 1500, 10, (c) => c.fastBooks, ['Se leen solos', 'Termina 10 libros en menos de 7 días cada uno'], ['They read themselves', 'Finish 10 books in under 7 days each']),
  explorer('slow60', 'snail', 400, 60, (c) => c.slowest, ['Sin prisa', 'Termina un libro 60 días después de empezarlo'], ['No rush', 'Finish a book 60 days after starting it']),
  explorer('mark1', 'bookmark', 50, 1, (c) => c.bookmarks, ['Esquina doblada', 'Guarda tu primer marcador'], ['Dog-ear', 'Save your first bookmark']),
  explorer('mark25', 'bookmarkCheck', 300, 25, (c) => c.bookmarks, ['Migas de pan', 'Guarda 25 marcadores'], ['Breadcrumbs', 'Save 25 bookmarks']),
  explorer('mark100', 'feather', 1000, 100, (c) => c.bookmarks, ['Antología personal', 'Guarda 100 marcadores'], ['Personal anthology', 'Save 100 bookmarks']),

  // Times of day.
  clock('owl', 'moon', 80, 1, flag((c) => c.nightOwl), ['Búho', 'Lee pasada la medianoche'], ['Night owl', 'Read past midnight']),
  clock('lark', 'sunrise', 80, 1, flag((c) => c.earlyBird), ['Alondra', 'Lee antes de las 7:00'], ['Early bird', 'Read before 7:00']),
  clock('dawn10', 'croissant', 400, 10, (c) => c.dawnDays, ['Desayuno con diamantes', 'Lee antes de las 7:00 en 10 días'], ["Breakfast at Tiffany's", 'Read before 7:00 on 10 days']),
  clock('dawn50', 'bird', 1500, 50, (c) => c.dawnDays, ['Antes de poner las calles', 'Lee antes de las 7:00 en 50 días'], ['Before the birds', 'Read before 7:00 on 50 days']),
  clock('lunch10', 'soup', 200, 10, (c) => c.lunchDays, ['De sobremesa', 'Lee entre las 13:00 y las 16:00 en 10 días'], ['Lunch break', 'Read between 13:00 and 16:00 on 10 days']),
  clock('lunch100', 'sofa', 1200, 100, (c) => c.lunchDays, ['Siesta con libro', 'Lee entre las 13:00 y las 16:00 en 100 días'], ['Book nap', 'Read between 13:00 and 16:00 on 100 days']),
  clock('late10', 'bed', 200, 10, (c) => c.lateDays, ['Una página y apago', 'Lee después de las 22:00 en 10 días'], ['One page and lights out', 'Read after 22:00 on 10 days']),
  clock('late100', 'lamp', 1200, 100, (c) => c.lateDays, ['Lámpara de noche', 'Lee después de las 22:00 en 100 días'], ['Bedside lamp', 'Read after 22:00 on 100 days']),
  clock('late365', 'moonStar', 3500, 365, (c) => c.lateDays, ['Guardián de la noche', 'Lee después de las 22:00 en 365 días'], ['Night watch', 'Read after 22:00 on 365 days']),
  clock('hours12', 'clock', 400, 12, (c) => c.hoursSeen, ['Media esfera', 'Lee en 12 horas distintas del reloj'], ['Half the dial', 'Read in 12 different hours of the day']),
  clock('hours24', 'orbit', 2500, 24, (c) => c.hoursSeen, ['Las veinticuatro', 'Lee en las 24 horas del reloj, sumando todos tus días'], ['Full dial', 'Read in all 24 hours of the day, over as many days as you like']),
  clock('sips4', 'citrus', 250, 4, (c) => c.maxHoursInDay, ['A sorbos', 'Lee en 4 horas distintas de un mismo día'], ['In sips', 'Read in 4 different hours of one day']),
  clock('weekend', 'umbrella', 100, 1, flag((c) => c.weekend), ['Fin de semana lector', 'Cumple tu meta un sábado y el domingo siguiente'], ['Weekend reader', 'Hit your goal on a Saturday and the Sunday after']),
  clock('weekend10', 'tent', 500, 10, (c) => c.weekends, ['Escapada', 'Lee sábado y domingo en 10 fines de semana'], ['Getaway', 'Read on both days of 10 weekends']),
  clock('weekend52', 'sailboat', 2000, 52, (c) => c.weekends, ['Domador de domingos', 'Lee sábado y domingo en 52 fines de semana'], ['Sunday tamer', 'Read on both days of 52 weekends']),
  clock('monday10', 'alarm', 300, 10, (c) => c.mondays, ['Lunes con argumento', 'Lee 10 lunes'], ['Monday with a plot', 'Read on 10 Mondays']),
  clock('monday52', 'cat', 1500, 52, (c) => c.mondays, ['Me gustan los lunes', 'Lee 52 lunes'], ['I like Mondays', 'Read on 52 Mondays']),

  // Dates.
  calendar('dateNewYear', 'party', 150, 1, onDate('01-01'), ['Propósito cumplido', 'Lee el 1 de enero'], ['Resolution kept', 'Read on 1 January']),
  calendar('dateKings', 'crown', 150, 1, onDate('01-06'), ['Cuarto Rey Mago', 'Lee el 6 de enero, día de Reyes'], ['Fourth wise man', 'Read on 6 January, Epiphany']),
  calendar('dateValentine', 'bookHeart', 150, 1, onDate('02-14'), ['Cita a ciegas', 'Lee el 14 de febrero'], ['Blind date', 'Read on 14 February']),
  calendar('datePoetry', 'feather', 150, 1, onDate('03-21'), ['Verso libre', 'Lee el 21 de marzo, Día Mundial de la Poesía'], ['Free verse', 'Read on 21 March, World Poetry Day']),
  calendar('dateBook', 'rose', 250, 1, onDate('04-23'), ['Un libro y una rosa', 'Lee el 23 de abril, Día del Libro'], ['A book and a rose', 'Read on 23 April, World Book Day']),
  calendar('dateTowel', 'rocket', 150, 1, onDate('05-25'), ['No olvides la toalla', 'Lee el 25 de mayo, Día de la Toalla'], ["Don't forget your towel", 'Read on 25 May, Towel Day']),
  calendar('dateBloom', 'glasses', 150, 1, onDate('06-16'), ['Paseo por Dublín', 'Lee el 16 de junio, el día en que transcurre Ulises'], ['A stroll in Dublin', 'Read on 16 June, the day Ulysses takes place']),
  calendar('dateMidsummer', 'wand', 150, 1, onDate('06-23', '06-24'), ['Sueño de una noche de verano', 'Lee el 23 o el 24 de junio'], ["A midsummer night's dream", 'Read on 23 or 24 June']),
  calendar('dateLibrary', 'library', 150, 1, onDate('10-24'), ['Silencio, por favor', 'Lee el 24 de octubre, Día de la Biblioteca en España'], ['Quiet, please', "Read on 24 October, Spain's Library Day"]),
  calendar('dateHalloween', 'ghost', 150, 1, onDate('10-31'), ['Otra vuelta de tuerca', 'Lee el 31 de octubre'], ['The turn of the screw', 'Read on 31 October']),
  calendar('dateChristmas', 'pine', 200, 1, onDate('12-24', '12-25'), ['Cuento de Navidad', 'Lee el 24 o el 25 de diciembre'], ['A Christmas carol', 'Read on 24 or 25 December']),
  calendar('newYearsEve', 'sparkles', 400, 1, flag((c) => c.newYearsEve), ['De campanada a campanada', 'Lee el 31 de diciembre y el 1 de enero siguiente'], ['Over the threshold', 'Read on 31 December and the following 1 January']),
  calendar('dateLeap', 'rabbit', 1000, 1, onDate('02-29'), ['Página bisiesta', 'Lee un 29 de febrero'], ['Leap page', 'Read on a 29 February']),
  calendar('unlucky13', 'clover', 150, 1, flag((c) => c.unluckyDay), ['Contra la mala suerte', 'Lee un martes o un viernes 13'], ['Against the odds', 'Read on a Tuesday or Friday the 13th']),
  calendar('seasons4', 'rainbow', 500, 4, (c) => c.seasons, ['Las cuatro estaciones', 'Lee en primavera, verano, otoño e invierno'], ['The four seasons', 'Read in spring, summer, autumn and winter']),
  calendar('festive8', 'gift', 1500, 8, (c) => ['01-01', '01-06', '02-14', '03-21', '04-23', '05-25', '06-16', '10-24', '10-31', '12-25'].filter((d) => c.dates.has(d)).length, ['Calendario literario', 'Lee en 8 fechas señaladas distintas'], ['Literary calendar', 'Read on 8 different red-letter days']),

  // Quests.
  guild('quest10', 'map', 150, 10, quests, ['Aventurero', 'Completa 10 misiones'], ['Adventurer', 'Complete 10 quests']),
  guild('quest50', 'swords', 600, 50, quests, ['Mercenario de tinta', 'Completa 50 misiones'], ['Ink mercenary', 'Complete 50 quests']),
  guild('quest150', 'shield', 1200, 150, quests, ['Caballero andante', 'Completa 150 misiones'], ['Knight errant', 'Complete 150 quests']),
  guild('quest400', 'axe', 2000, 400, quests, ['Azote de molinos', 'Completa 400 misiones'], ['Windmill slayer', 'Complete 400 quests']),
  guild('quest1000', 'castle', 4000, 1000, quests, ['Señor del castillo', 'Completa 1.000 misiones'], ['Lord of the castle', 'Complete 1,000 quests']),
  guild('quest2500', 'crown', 8000, 2500, quests, ['Leyenda del gremio', 'Completa 2.500 misiones'], ['Guild legend', 'Complete 2,500 quests']),
  guild('perfect1', 'checks', 100, 1, (c) => c.perfectDays, ['Pleno', 'Completa las tres misiones de un día'], ['Clean sweep', 'Complete all three quests in a day']),
  guild('perfect10', 'star', 500, 10, (c) => c.perfectDays, ['Diez de diez', 'Completa las tres misiones en 10 días'], ['Ten out of ten', 'Complete all three quests on 10 days']),
  guild('perfect50', 'gem', 1500, 50, (c) => c.perfectDays, ['Pulso de relojero', 'Completa las tres misiones en 50 días'], ["Watchmaker's hand", 'Complete all three quests on 50 days']),
  guild('perfect200', 'trophy', 4000, 200, (c) => c.perfectDays, ['Perfeccionista', 'Completa las tres misiones en 200 días'], ['Perfectionist', 'Complete all three quests on 200 days']),
  guild('perfect500', 'telescope', 8000, 500, (c) => c.perfectDays, ['Fuera de concurso', 'Completa las tres misiones en 500 días'], ['Beyond compare', 'Complete all three quests on 500 days']),

  // Levels, long-term reading and the collection itself.
  mastery('level5', 'sprout', 100, 5, level, ['Brote', 'Alcanza el nivel 5'], ['Seedling', 'Reach level 5']),
  mastery('level10', 'pencil', 300, 10, level, ['Dedos manchados', 'Alcanza el nivel 10'], ['Inky fingers', 'Reach level 10']),
  mastery('level20', 'glasses', 800, 20, level, ['Gafas de lejos', 'Alcanza el nivel 20'], ['Reading glasses', 'Reach level 20']),
  mastery('level40', 'brain', 1500, 40, level, ['Palacio de la memoria', 'Alcanza el nivel 40'], ['Memory palace', 'Reach level 40']),
  mastery('level70', 'gem', 3000, 70, level, ['Talla fina', 'Alcanza el nivel 70'], ['Fine cut', 'Reach level 70']),
  mastery('level100', 'crown', 5000, 100, level, ['Nivel de tres cifras', 'Alcanza el nivel 100'], ['Triple digits', 'Reach level 100']),
  mastery('level150', 'orbit', 7000, 150, level, ['Gravedad propia', 'Alcanza el nivel 150'], ['Own gravity', 'Reach level 150']),
  mastery('level200', 'sparkles', 10000, 200, level, ['Constelación', 'Alcanza el nivel 200'], ['Constellation', 'Reach level 200']),
  mastery('active50', 'footprints', 500, 50, (c) => c.activeDays, ['Caminante', 'Lee en 50 días'], ['Wayfarer', 'Read on 50 days']),
  mastery('active250', 'route', 1500, 250, (c) => c.activeDays, ['Se hace camino al leer', 'Lee en 250 días'], ['The road is made by reading', 'Read on 250 days']),
  mastery('active1001', 'moonStar', 6000, 1001, (c) => c.activeDays, ['Las mil y una noches', 'Lee en 1.001 días'], ['One thousand and one nights', 'Read on 1,001 days']),
  mastery('year1', 'cake', 1000, 365, (c) => c.tenureDays, ['Primer aniversario', 'Sigue leyendo un año después de tu primer día'], ['First anniversary', 'Still reading a year after your first day']),
  mastery('year2', 'tree', 2000, 730, (c) => c.tenureDays, ['Dos anillos de tronco', 'Sigue leyendo dos años después de tu primer día'], ['Two tree rings', 'Still reading two years after your first day']),
  mastery('year3', 'anchor', 3500, 1096, (c) => c.tenureDays, ['Lobo de mar', 'Sigue leyendo tres años después de tu primer día'], ['Old salt', 'Still reading three years after your first day']),
  mastery('year5', 'landmark', 6000, 1826, (c) => c.tenureDays, ['Lustro de lectura', 'Sigue leyendo cinco años después de tu primer día'], ['Five-year reader', 'Still reading five years after your first day']),
  mastery('trophies25', 'award', 500, 25, (c) => c.unlocked, ['Vitrina con llave', 'Consigue 25 logros'], ['Locked cabinet', 'Unlock 25 achievements']),
  mastery('trophies75', 'medal', 1500, 75, (c) => c.unlocked, ['Sala de trofeos', 'Consigue 75 logros'], ['Trophy room', 'Unlock 75 achievements']),
  mastery('trophies125', 'trophy', 4000, 125, (c) => c.unlocked, ['Ala del museo', 'Consigue 125 logros'], ['Museum wing', 'Unlock 125 achievements']),

  // Hidden until unlocked. The hint is all the reader sees.
  secret('page42', 'rocket', 300, 1, flag((c) => c.page42), ['La respuesta', 'Cierra un día con exactamente 42 páginas', 'La vida, el universo y todo lo demás caben en un día'], ['The answer', 'End a day on exactly 42 pages', 'Life, the universe and everything fit in one day']),
  secret('phoenix', 'flame', 500, 30, (c) => c.longestBreak, ['Ave fénix', 'Vuelve a leer tras un mes sin abrir un libro', 'Hay fuegos que solo parecen apagados'], ['Phoenix', 'Come back to reading after a month away', 'Some fires only look like they went out']),
  secret('double', 'bookCopy', 700, 2, (c) => c.bestDayFinishes, ['Doble final', 'Termina 2 libros el mismo día', 'Un mismo día, dos despedidas'], ['Double ending', 'Finish 2 books on the same day', 'One day, two farewells']),
  secret('relay', 'refresh', 250, 1, flag((c) => c.relay), ['El rey ha muerto', 'Empieza un libro el mismo día que terminas otro', '¡Viva el rey!'], ['The king is dead', 'Start a book on the day you finish another', 'Long live the king!']),
  secret('midnight', 'clock', 300, 1, flag((c) => c.crossedMidnight), ['Cenicienta', 'Lee desde antes de medianoche hasta después de las doce', 'La carroza ya es calabaza y tú sigues ahí'], ['Cinderella', 'Read from before midnight until after twelve', 'The coach is a pumpkin and you are still here']),
  secret('nightFinish', 'ghost', 400, 1, flag((c) => c.nightFinish), ['Final de madrugada', 'Termina un libro entre las 0:00 y las 5:00', 'Algunos finales no esperan a que amanezca'], ['Endings after dark', 'Finish a book between 0:00 and 5:00', "Some endings won't wait for sunrise"]),
  secret('longTitle', 'ruler', 250, 1, flag((c) => c.longTitle), ['No cabe en el lomo', 'Termina un libro con un título de 40 caracteres o más', 'Hay títulos que se leen cogiendo aire'], ["Won't fit on the spine", 'Finish a book with a title of 40 characters or more', 'Some titles need a deep breath']),
  secret('shortTitle', 'type', 250, 1, flag((c) => c.shortTitle), ['Al grano', 'Termina un libro con un título de 4 letras o menos', 'Lo breve, si breve'], ['Straight to the point', 'Finish a book with a title of 4 letters or fewer', 'Brevity is the soul of wit']),
  secret('shortBook', 'star', 250, 1, flag((c) => c.shortBook), ['El principito', 'Termina un libro de 100 páginas o menos', 'Lo esencial ocupa poco'], ['The little prince', 'Finish a book of 100 pages or fewer', 'What is essential takes little space']),
  secret('slow365', 'turtle', 1500, 365, (c) => c.slowest, ['Esperando a Godot', 'Termina un libro un año después de empezarlo', 'Al final, sí que vino'], ['Waiting for Godot', 'Finish a book a year after starting it', 'He did show up in the end']),
  secret('sips7', 'coffee', 600, 7, (c) => c.maxHoursInDay, ['Libro de bolsillo', 'Lee en 7 horas distintas de un mismo día', 'En cada hueco del día cabe una página'], ['Pocket book', 'Read in 7 different hours of one day', 'Every gap in the day fits a page']),
  secret('frost5', 'snowflake', 700, 5, (c) => c.freezesUsed, ['En las montañas de la locura', 'Usa 5 protectores de racha', 'Hace frío, pero la llama aguanta'], ['At the mountains of madness', 'Use 5 streak freezes', 'It is cold, yet the flame holds']),
];

export const ACHIEVEMENTS: Achievement[] = [
  ...CATALOG,
  // Closes the collection: everything else has to be unlocked first.
  mastery('trophiesAll', 'infinity', 12000, CATALOG.length, (c) => c.unlocked, ['El último lector', 'Consigue todos los demás logros'], ['The last reader', 'Unlock every other achievement']),
];

export const ACHIEVEMENTS_BY_ID: Record<string, Achievement> = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

export function achievementsIn(id: CollectionId): Achievement[] {
  return ACHIEVEMENTS.filter((a) => a.collection === id);
}

export function achievementRatio(a: Achievement, ctx: AchievementContext): number {
  return Math.min(1, a.metric(ctx) / a.target);
}

/** The closest achievements still to unlock, one per collection so the suggestions vary. Secrets stay secret. */
export function nextAchievements(ctx: AchievementContext, unlocked: Record<string, number>, count: number): Achievement[] {
  const seen = new Set<CollectionId>();
  return ACHIEVEMENTS.filter((a) => !unlocked[a.id] && !a.hint)
    .map((a) => ({ a, ratio: achievementRatio(a, ctx) }))
    .filter(({ ratio }) => ratio > 0)
    .sort((x, y) => y.ratio - x.ratio)
    .filter(({ a }) => !seen.has(a.collection) && seen.add(a.collection))
    .slice(0, count)
    .map(({ a }) => a);
}

/** Achievements earned by this context, including those that depend on level or on other achievements. */
export function earnedAchievements(ctx: AchievementContext, unlocked: Record<string, number>, xp: number, levelFromXp: (xp: number) => number) {
  const fresh: Achievement[] = [];
  const has = new Set(Object.keys(unlocked));
  for (;;) {
    const now = { ...ctx, level: levelFromXp(xp), unlocked: has.size };
    const batch = ACHIEVEMENTS.filter((a) => !has.has(a.id) && a.metric(now) >= a.target);
    if (!batch.length) return fresh;
    for (const a of batch) {
      has.add(a.id);
      xp += a.xp;
      fresh.push(a);
    }
  }
}
