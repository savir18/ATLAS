/** Browser build: works without a connection after the first visit, and can be put on the home screen. */
interface InstallEvent extends Event {
  prompt(): Promise<void>;
}
let offer: InstallEvent | null = null;

export function setUp(onUpdated: () => void): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // Settings has the button
    offer = e as InstallEvent;
    dispatchEvent(new Event('atlas-install'));
  });
  addEventListener('appinstalled', () => {
    offer = null;
    dispatchEvent(new Event('atlas-install'));
  });
  // A page left open while the site was replaced asks for program files that are gone.
  addEventListener('vite:preloadError', (e) => {
    e.preventDefault();
    onUpdated();
  });
  // iPhones zoom the page in when a small field is tapped. This stops that; zooming with two fingers still works there.
  if (isApple()) document.querySelector('meta[name=viewport]')?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover, maximum-scale=1');
  if (import.meta.env.PROD && 'serviceWorker' in navigator) void navigator.serviceWorker.register('sw.js').catch(() => {});
}

export const installed = (): boolean => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
export const canOffer = (): boolean => offer !== null;
export const isApple = (): boolean => /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export async function install(): Promise<void> {
  await offer?.prompt();
}
/** True once the page is looked after by the offline worker. */
export const worksOffline = (): boolean => !!navigator.serviceWorker?.controller;
