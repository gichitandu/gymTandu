import { afterEach, describe, expect, it, vi } from 'vitest';
import { alertRestEnd } from '../src/app/services/rest-alert';

const detail = { title: 'Recupero finito', body: 'Panca piana · pronto per la prossima serie' };

function setup(visibility: 'visible' | 'hidden', permission: 'granted' | 'default') {
  const vibrate = vi.fn();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { vibrate, serviceWorker: { ready: Promise.resolve({ showNotification }) } });
  vi.stubGlobal('document', { visibilityState: visibility });
  vi.stubGlobal('Notification', { permission });
  return { vibrate, showNotification };
}

describe('segnale di fine recupero', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('con la pagina visibile vibra e non mostra notifiche', async () => {
    const { vibrate, showNotification } = setup('visible', 'granted');
    alertRestEnd(detail);
    await Promise.resolve();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(showNotification).not.toHaveBeenCalled();
  });

  it('in background con il permesso concesso mostra una notifica con tag stabile', async () => {
    const { showNotification } = setup('hidden', 'granted');
    alertRestEnd(detail);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification.mock.calls[0][0]).toBe('Recupero finito');
    expect(showNotification.mock.calls[0][1]).toMatchObject({ tag: 'gt-rest-end' });
  });

  it('senza permesso non mostra notifiche e non chiede nulla', async () => {
    const { showNotification } = setup('hidden', 'default');
    const request = vi.fn();
    (globalThis.Notification as unknown as { requestPermission: unknown }).requestPermission = request;
    alertRestEnd(detail);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(showNotification).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it('non fallisce se il dispositivo non supporta la vibrazione', () => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', { visibilityState: 'visible' });
    expect(() => alertRestEnd(detail)).not.toThrow();
  });
});
