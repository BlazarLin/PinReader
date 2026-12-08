import { protocol } from 'electron';
import type { WorkbenchDatabase } from '../db';

export const LOCAL_DOC_SCHEME = 'local-doc';

/**
 * Registers the privileged scheme metadata synchronously before app.whenReady().
 */
export function registerDocSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: LOCAL_DOC_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true
      }
    }
  ]);
}

/**
 * Registers the read-only local-doc:// protocol handler after app.whenReady().
 * Backend service stream will replace this stub with full docId lookup and path-traversal protection.
 */
export function registerDocProtocol(_db: WorkbenchDatabase): void {
  protocol.handle(LOCAL_DOC_SCHEME, () => {
    return new Response('Document protocol handler not initialized yet.', { status: 503 });
  });
}
