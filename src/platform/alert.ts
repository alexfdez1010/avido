import { Alert } from 'react-native';

/** Alert.alert does nothing on web, where alert.web.ts replaces this file. */
export const showAlert: typeof Alert.alert = (...args) => Alert.alert(...args);
