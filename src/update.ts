/**
 * Automatic updates.
 *
 * GitHub Pages lets phones keep a saved copy of the page for up to 10
 * minutes, so a fresh deploy doesn't show up right away. On launch and
 * whenever the app comes back to the foreground, we fetch version.json
 * (bypassing every cache) and compare it with the id baked into this build.
 * If they differ, the page reloads at a new address so the phone can't
 * reuse its old copy.
 */
const RELOAD_KEY = 'pb.reloadedFor';

/** Resolves to the newer build id if one is published, otherwise null. */
export async function checkForUpdate(): Promise<string | null> {
  try {
    const res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return null; // e.g. local dev server, which has no version.json
    const { id } = (await res.json()) as { id?: string };
    if (!id || id === __BUILD_ID__) return null;
    // Never reload twice for the same version, so a stubborn cache can't cause a loop.
    if (sessionGet(RELOAD_KEY) === id) return null;
    return id;
  } catch {
    return null; // offline: keep playing the version we have
  }
}

export function reloadInto(id: string): void {
  sessionSet(RELOAD_KEY, id);
  const url = new URL(location.href);
  url.searchParams.set('v', id);
  location.replace(url.toString());
}

function sessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function sessionSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}
