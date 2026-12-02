/**
 * Su iPhone WebKit può chiudere la connessione a IndexedDB a metà di una transazione (memoria sotto
 * pressione, app in secondo piano) e solleva errori come «Attempt to … without an in-progress
 * transaction». La transazione è annullata per intero, quindi i dati precedenti restano intatti e
 * Dexie riapre la connessione alla prima operazione successiva: un nuovo tentativo di solito riesce.
 */
const TRANSIENT = /without an in-progress transaction|TransactionInactiveError|DatabaseClosedError|InvalidStateError|UnknownError/i;

export function isTransientStorageError(error: unknown): boolean {
  return TRANSIENT.test(error instanceof Error ? `${error.name} ${error.message}` : String(error));
}

/** Esegue l'operazione e, solo per errori transitori di archiviazione, la ripete una volta dopo una breve pausa. */
export async function retryStorage<T>(operation: () => Promise<T>, delayMs = 300): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (!isTransientStorageError(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return operation();
  }
}

export const STORAGE_INTERRUPTED_MESSAGE =
  'Il telefono ha chiuso per un momento l’archivio locale. I dati già salvati sono al sicuro: riprova.';
