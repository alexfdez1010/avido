import { tx } from '@/i18n';
import type { ServerErrorCode } from '@/lib/server/types';

/** What went wrong with the server, in words the reader can act on. */
export function serverMessage(code: ServerErrorCode | undefined): string {
  switch (code) {
    case 'unauthorized':
      return tx('El token no es correcto.', 'The token is not correct.');
    case 'not_avido':
      return tx('En esa dirección no hay un servidor de Ávido.', 'There is no Ávido server at that address.');
    case 'offline':
    case 'upstream':
      return tx('No se ha podido conectar. Revisa la dirección y tu conexión.', 'Could not connect. Check the address and your connection.');
    case 'not_configured':
      return tx('Al servidor le falta TOKEN_HASH. Configúralo y vuelve a intentarlo.', 'The server is missing TOKEN_HASH. Set it and try again.');
    case 'insecure_url':
      return tx('La dirección tiene que empezar por https://', 'The address must start with https://');
    case 'invalid_url':
      return tx('La dirección no es válida.', 'The address is not valid.');
    case 'newer_version':
      return tx('Otro dispositivo usa una versión más nueva. Actualiza Ávido para sincronizar.', 'Another device uses a newer version. Update Ávido to sync.');
    case 'bad_document':
      return tx('Los datos del servidor están dañados. No se han tocado los de este dispositivo.', 'The data on the server is damaged. The data on this device was left as it is.');
    case 'unsafe_write':
      return tx('Se ha parado la sincronización para no perder progreso.', 'Syncing stopped to avoid losing progress.');
    case 'not_found':
      return tx('El libro ya no está en el servidor.', 'The book is no longer on the server.');
    case 'too_large':
      return tx('El servidor no admite un archivo tan grande.', 'The server does not accept a file this large.');
    default:
      return tx('El servidor ha respondido con un error. Inténtalo más tarde.', 'The server answered with an error. Try again later.');
  }
}
