/**
 * Erreurs console du fond de carte externe (smoke, « aucune erreur console ») : les requêtes de
 * sprites, polices et tuiles vers `tiles.openfreemap.org` échouent parfois (réseau, CORS d'une
 * réponse d'erreur) sans que la démo y soit pour rien. Une erreur dont l'adresse visée est sur ce
 * seul hôte est dite sur une ligne NOTE, non comptée ; toute autre erreur console compte. Le
 * rapprochement est étroit : le nom d'hôte exact, lu dans l'adresse visée par le message, jamais
 * un simple « contient ».
 */

/** Hôte du fond de carte (style, sprites, polices, tuiles : `STYLE_URL` de scene/basemap.ts). */
export const BASEMAP_HOST = "tiles.openfreemap.org";

const hostOf = (u: string): string | null => {
  try {
    return new URL(u).hostname;
  } catch {
    return null;
  }
};

/**
 * Adresse visée par une erreur console : celle d'un refus CORS (« Access to fetch at '<url>' from
 * origin … »), d'une AJAXError de MapLibre (« … Failed to fetch (0): <url> ») ou de l'objet erreur
 * passé à la console (`url` de l'AJAXError) ; à défaut, l'adresse de la ressource ou du script
 * qui l'a émise (`location`, celle d'un « Failed to load resource »).
 */
export function errorTarget(text: string, location: string, argUrl: string | null): string {
  const cors = /^Access to fetch at '([^']+)' from origin /.exec(text);
  if (cors) return cors[1];
  const ajax = /AJAXError: .*?\(\d+\): (\S+)/.exec(text);
  if (ajax) return ajax[1];
  if (argUrl) return argUrl;
  return location;
}

/** L'erreur ne vise que le fond de carte externe (non comptée, ligne NOTE). */
export function basemapOnly(text: string, location: string, argUrl: string | null = null): boolean {
  return hostOf(errorTarget(text, location, argUrl)) === BASEMAP_HOST;
}
