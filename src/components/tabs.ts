import { BookOpen, ChartColumn, Flame, Trophy, UserRound } from 'lucide-react-native';

import { tx } from '@/i18n';

/** The main screens, in the order of the tab bar and of the sidebar. */
export const TABS = [
  { name: 'index', href: '/', label: tx('Hoy', 'Today'), Icon: Flame },
  { name: 'library', href: '/library', label: tx('Biblioteca', 'Library'), Icon: BookOpen },
  { name: 'stats', href: '/stats', label: tx('Datos', 'Stats'), Icon: ChartColumn },
  { name: 'trophies', href: '/trophies', label: tx('Logros', 'Trophies'), Icon: Trophy },
  { name: 'profile', href: '/profile', label: tx('Tú', 'You'), Icon: UserRound },
] as const;

export type TabName = (typeof TABS)[number]['name'];
