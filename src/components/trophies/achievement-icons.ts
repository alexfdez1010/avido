import {
  AlarmClock, Anchor, Award, Axe, BedDouble, Bird, BookCheck, BookCopy, BookHeart, BookOpen, Bookmark, BookmarkCheck, Brain, BrickWall, CakeSlice, CalendarCheck,
  CalendarDays, CalendarHeart, Castle, Cat, CheckCheck, Citrus, Clapperboard, Clock, Clover, Coffee, Compass, Croissant, Crown, DoorOpen, Dumbbell, Earth, Eye, Feather, Files,
  Fish, Flag, Flame, FlameKindling, Flower2, Footprints, Gem, Ghost, Gift, Glasses, Globe, HeartHandshake, Hourglass, Infinity as InfinityIcon, KeyRound, Lamp, Landmark,
  Languages, Leaf, Library, LibraryBig, Lightbulb, Map as MapIcon, Medal, Milestone, Moon, MoonStar, Mountain, MountainSnow, Orbit, PartyPopper, PenLine, Pencil, Puzzle, Pyramid, Quote,
  Rabbit, Rainbow, RefreshCw, Rocket, Rose, Route, Ruler, Sailboat, Satellite, ScrollText, Shapes, Shield, Ship, Snail, Snowflake, Sofa, Soup, Sparkles, Sprout, Star, Sun,
  Sunrise, Swords, Telescope, Tent, Theater, Timer, TreeDeciduous, TreePine, Trees, Trophy, Turtle, Type, Umbrella, Users, WandSparkles, WavesLadder, WholeWord, Wine, Zap,
  type LucideIcon,
} from 'lucide-react-native';

export const ACHIEVEMENT_ICONS = {
  alarm: AlarmClock, anchor: Anchor, award: Award, axe: Axe, bed: BedDouble, bird: Bird, bookCheck: BookCheck, bookCopy: BookCopy, bookHeart: BookHeart, bookOpen: BookOpen,
  bookmark: Bookmark, bookmarkCheck: BookmarkCheck, brain: Brain, bricks: BrickWall, cake: CakeSlice, calendarCheck: CalendarCheck, calendar: CalendarDays,
  calendarHeart: CalendarHeart, castle: Castle, cat: Cat, checks: CheckCheck, citrus: Citrus, clapper: Clapperboard, clock: Clock, clover: Clover, coffee: Coffee, compass: Compass,
  croissant: Croissant, crown: Crown, door: DoorOpen, dumbbell: Dumbbell, earth: Earth, eye: Eye, feather: Feather, files: Files, fish: Fish, flag: Flag, flame: Flame,
  kindling: FlameKindling, flower: Flower2, footprints: Footprints, gem: Gem, ghost: Ghost, gift: Gift, glasses: Glasses, globe: Globe, handshake: HeartHandshake,
  hourglass: Hourglass, infinity: InfinityIcon, key: KeyRound, lamp: Lamp, landmark: Landmark, languages: Languages, leaf: Leaf, library: Library, libraryBig: LibraryBig,
  lightbulb: Lightbulb, map: MapIcon, medal: Medal, milestone: Milestone, moon: Moon, moonStar: MoonStar, mountain: Mountain, snowPeak: MountainSnow, orbit: Orbit,
  party: PartyPopper, pen: PenLine, pencil: Pencil, puzzle: Puzzle, quote: Quote, rabbit: Rabbit, rainbow: Rainbow, refresh: RefreshCw, rocket: Rocket, rose: Rose,
  route: Route, ruler: Ruler, sailboat: Sailboat, satellite: Satellite, scroll: ScrollText, shapes: Shapes, shield: Shield, ship: Ship, snail: Snail, snowflake: Snowflake,
  sofa: Sofa, soup: Soup, sparkles: Sparkles, sprout: Sprout, star: Star, sun: Sun, sunrise: Sunrise, swords: Swords, telescope: Telescope, tent: Tent, theater: Theater,
  timer: Timer, tower: Pyramid, tree: TreeDeciduous, pine: TreePine, trees: Trees, trophy: Trophy, turtle: Turtle, type: Type, umbrella: Umbrella, users: Users,
  wand: WandSparkles, waves: WavesLadder, words: WholeWord, wine: Wine, zap: Zap,
} satisfies Record<string, LucideIcon>;

export type AchievementIcon = keyof typeof ACHIEVEMENT_ICONS;
