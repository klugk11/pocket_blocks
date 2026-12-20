/**
 * Firebase project settings. These are not secrets: Firebase web config is
 * meant to ship inside the app. Access is controlled by database.rules.json.
 *
 * Leave as null until the Firebase project exists; 2-player then shows
 * "online play is not set up yet".
 */
export const firebaseConfig: Record<string, string> | null = null;
