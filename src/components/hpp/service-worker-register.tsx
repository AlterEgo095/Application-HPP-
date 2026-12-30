"use client";

/**
 * 8K-B1 (P0-1) — enregistrement global du Service Worker `/sw.js`.
 * Monté une seule fois dans le layout racine : le SW devient actif sur TOUTES les
 * routes (`/`, `/login`, `/gestion/*`, `/portail/*`, `/app`) et non plus uniquement
 * sur `/app` (limite P0-1 de l'audit 8K : `registrations = 0` partout ailleurs,
 * donc ni installable Chrome, ni offline, ni push pour l'utilisateur courant).
 *
 * Sécurité inchangée (SW v4 = v3 + precache résilient + fallback /offline) :
 * aucune page privée (/gestion, /portail, /api/gestion) n'est jamais mise en cache,
 * purge totale des caches au logout. Production uniquement — en dev, aucun SW
 * (évite de servir des chunks périmés pendant le développement).
 */
import { useEffect } from "react";

export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    const id = window.setTimeout(() => {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  return null;
}
