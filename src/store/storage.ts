import storage from '@/platform/storage';
import { createJSONStorage } from 'zustand/middleware';

export const jsonStorage = createJSONStorage(() => storage);
