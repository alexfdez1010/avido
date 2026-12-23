import { Platform } from 'react-native';

/** The web app keeps its library on the server, so it cannot run without one. */
export const SERVER_REQUIRED = Platform.OS === 'web';
