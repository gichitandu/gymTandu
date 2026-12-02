/**
 * Segnale di fine recupero oltre al suono: vibrazione dove il dispositivo la supporta
 * (iPhone no) e, con la pagina in background e il permesso già concesso, una notifica
 * locale. Non chiede mai permessi: quello delle notifiche si dà dalle impostazioni.
 */
export interface RestAlertDetail {
  title: string;
  body: string;
}
const VIBRATION_MS = [160, 80, 160];

export function alertRestEnd(detail: RestAlertDetail): void {
  try {
    navigator.vibrate?.(VIBRATION_MS);
  } catch {
    /* alcuni browser rifiutano la vibrazione fuori da un gesto: nessun effetto */
  }
  if (typeof document === 'undefined' || document.visibilityState === 'visible') return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  void navigator.serviceWorker?.ready
    .then((registration) => registration.showNotification(detail.title, { body: detail.body, tag: 'gt-rest-end', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' }))
    .catch(() => undefined);
}
