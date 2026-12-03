// Petites différences de texte entre le site web (navigateur, iPad) et le logiciel de bureau.
const bridge = (window as unknown as { atelierDesktop?: { platform: string } }).atelierDesktop;

export const isDesktopApp = !!bridge;
export const desktopPlatform = bridge?.platform ?? '';

/** « dans ce navigateur » ou « sur cet ordinateur ». */
export const storedHere = isDesktopApp ? 'sur cet ordinateur' : 'dans ce navigateur';

/** Que faire quand le micro est refusé. */
export function micHelp() {
  if (desktopPlatform === 'darwin') return "Impossible d'accéder au micro. Réglages Système → Confidentialité et sécurité → Microphone → active Atelier.";
  if (desktopPlatform === 'win32') return "Impossible d'accéder au micro. Paramètres Windows → Confidentialité → Microphone → autorise les applications de bureau.";
  if (isDesktopApp) return "Impossible d'accéder au micro. Vérifie qu'un micro est branché et autorisé.";
  return "Impossible d'accéder au micro. Vérifie l'autorisation dans ton navigateur.";
}
