// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – Speicher-Variante (a): Durable Object (ctx.storage) oder jeder Schlüssel-Wert-Speicher mit
// get(key) / put(key, wert) / delete(key) / list({ prefix }) → Map. Bibliothek Web Apps, Stand 18.11.2026; Muster „Wer ist dran?“ (M214).
//
// Einmal je Durable Object anlegen (im constructor): this.mitteilungen = speicherObjekt(ctx.storage).
// Alle Änderungen laufen nacheinander (eigene Warteschlange) – „genau einmal“ und Fehlerzähler sind dadurch auch bei
// gleichzeitigen Aufrufen sicher, ohne sich auf die Eingangs-Sperre des Durable Objects verlassen zu müssen.
//
// Gleiche Schnittstelle wie speicher-d1.js:
//   aboSpeichern(abo, { gruppe, start, jetzt }) → "neu" | "geaendert" | "fremd" (gleiches Gerät, anderer auth) | "voll"
//   aboHolen(endpoint) → Eintrag | null          aboLoeschen(endpoint)          abosVon(gruppe | null) → [Einträge]
//   ergebnisMerken(abo, "ok" | "fehler" | "loeschen")   – nur, wenn der Eintrag noch dasselbe auth hat
//   einmal(schluessel, jetzt) → true nur beim ersten Mal    einmalFreigeben(schluessel)    einmalAufraeumen(aelterAlsMs, jetzt)
// Eintrag: { endpoint, p256dh, auth, gruppe, start, fehler, seit, zuletztOk }

const ABO = "mt-abo:";        // je Gerät ein Schlüssel (Wert höchstens ~1,5 KB)
const EINMAL = "mt-einmal:";  // je „genau einmal“-Merker ein Schlüssel, Wert = Zeitpunkt (ms)

export function speicherObjekt(storage, { maxAbos = 40 } = {}) {
  let kette = Promise.resolve();
  // Arbeit hinten anstellen; ein Fehler bricht nur diese Arbeit ab, nicht die Warteschlange
  const nacheinander = (arbeit) => {
    const p = kette.then(arbeit);
    kette = p.catch(() => {});
    return p;
  };

  return {
    art: "objekt",

    aboSpeichern(abo, { gruppe, start, jetzt = Date.now() }) {
      return nacheinander(async () => {
        const alt = await storage.get(ABO + abo.endpoint);
        // Gleicher endpoint = dasselbe Gerät; ändern nur mit dem gespeicherten auth (der Browser behält es für denselben endpoint)
        if (alt && alt.auth !== abo.auth) return "fremd";
        if (!alt && (await storage.list({ prefix: ABO })).size >= maxAbos) return "voll";
        await storage.put(ABO + abo.endpoint, {
          endpoint: abo.endpoint, p256dh: abo.p256dh, auth: abo.auth, gruppe, start,
          fehler: 0, seit: alt ? alt.seit : jetzt, zuletztOk: alt ? alt.zuletztOk || null : null,
        });
        return alt ? "geaendert" : "neu";
      });
    },

    async aboHolen(endpoint) {
      return (await storage.get(ABO + endpoint)) || null;
    },

    aboLoeschen(endpoint) {
      return nacheinander(() => storage.delete(ABO + endpoint));
    },

    async abosVon(gruppe = null) {
      const alle = [...(await storage.list({ prefix: ABO })).values()];
      return gruppe == null ? alle : alle.filter((a) => a.gruppe === gruppe);
    },

    ergebnisMerken(abo, was, jetzt = Date.now()) {
      return nacheinander(async () => {
        // Nach dem Senden den aktuellen Eintrag nehmen: er kann inzwischen umgehängt oder gelöscht sein
        const e = await storage.get(ABO + abo.endpoint);
        if (!e || e.auth !== abo.auth) return;
        if (was === "loeschen") return storage.delete(ABO + abo.endpoint);
        if (was === "ok") { e.fehler = 0; e.zuletztOk = jetzt; }
        else if (was === "fehler") e.fehler = (e.fehler || 0) + 1;
        else return;
        await storage.put(ABO + abo.endpoint, e);
      });
    },

    einmal(schluessel, jetzt = Date.now()) {
      return nacheinander(async () => {
        if ((await storage.get(EINMAL + schluessel)) != null) return false;
        await storage.put(EINMAL + schluessel, jetzt);
        return true;
      });
    },

    einmalFreigeben(schluessel) {
      return nacheinander(() => storage.delete(EINMAL + schluessel));
    },

    einmalAufraeumen(aelterAlsMs, jetzt = Date.now()) {
      return nacheinander(async () => {
        let n = 0;
        for (const [k, am] of await storage.list({ prefix: EINMAL })) {
          if (am < jetzt - aelterAlsMs) { await storage.delete(k); n++; }
        }
        return n;
      });
    },
  };
}
