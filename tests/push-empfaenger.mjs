// Kopie aus Bibliothek module/mitteilungen, Stand 29.12.2026
// Modul „mitteilungen“ – übernommen aus „Wer ist dran?“ (Mietshaus Manager/app/tests/push-empfaenger.mjs, 17.11.2026), unverändert bis auf Kommentare.
// Nachgestellter Push-Dienst für Tests (statt Apple/Google): nimmt Mitteilungen an, prüft die VAPID-Unterschrift und entschlüsselt sie.
// Unabhängig vom Sende-Code geschrieben: nur node:crypto (createECDH, hkdfSync, aes-128-gcm, verify), nicht WebCrypto.
// geraet(name) erzeugt ein Abo wie PushSubscription.toJSON(); Adresse http://127.0.0.1:<port>/geraet/<name>.
// Status je Gerät einstellbar (z. B. 410 = Gerät abgemeldet). Alle angenommenen Mitteilungen stehen in .eingang.
import http from "node:http";
import crypto from "node:crypto";

const b64u = (b) => Buffer.from(b).toString("base64url");

export function entschluesseln(rumpf, { privat, oeffentlich, auth }) {
  const salt = rumpf.subarray(0, 16);
  const rs = rumpf.readUInt32BE(16);
  const idlen = rumpf[20];
  const asOeffentlich = rumpf.subarray(21, 21 + idlen);
  const geheim = rumpf.subarray(21 + idlen);
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.setPrivateKey(privat);
  const gemeinsam = ecdh.computeSecret(asOeffentlich);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), oeffentlich, asOeffentlich]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", gemeinsam, auth, info, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(geheim.subarray(geheim.length - 16));
  const klar = Buffer.concat([d.update(geheim.subarray(0, geheim.length - 16)), d.final()]);
  let ende = klar.length - 1;
  while (ende >= 0 && klar[ende] === 0) ende--;
  if (klar[ende] !== 2) throw new Error("Trennzeichen 0x02 fehlt (nur ein Datensatz erwartet)");
  return { text: klar.subarray(0, ende).toString("utf8"), rs, idlen };
}

// "vapid t=<jwt>, k=<schlüssel>" prüfen → { ok, grund, claims }
export function vapidPruefen(kopf, erwarteteHerkunft, erwarteterSchluessel) {
  const m = /^vapid t=([^,\s]+),\s*k=([A-Za-z0-9_-]+)$/.exec(kopf || "");
  if (!m) return { ok: false, grund: "Kopfzeile nicht im Format vapid t=…, k=…" };
  const [kopfTeil, nutz, sig] = m[1].split(".");
  const k = Buffer.from(m[2], "base64url");
  if (erwarteterSchluessel && m[2] !== erwarteterSchluessel) return { ok: false, grund: "k ist nicht der erwartete öffentliche Schlüssel" };
  const schluessel = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: b64u(k.subarray(1, 33)), y: b64u(k.subarray(33, 65)) }, format: "jwk" });
  const echt = crypto.verify("sha256", Buffer.from(`${kopfTeil}.${nutz}`), { key: schluessel, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  if (!echt) return { ok: false, grund: "Unterschrift falsch" };
  const header = JSON.parse(Buffer.from(kopfTeil, "base64url"));
  const claims = JSON.parse(Buffer.from(nutz, "base64url"));
  if (header.alg !== "ES256") return { ok: false, grund: "alg nicht ES256" };
  if (claims.aud !== erwarteteHerkunft) return { ok: false, grund: `aud ${claims.aud} statt ${erwarteteHerkunft}` };
  const jetzt = Date.now() / 1000;
  if (!(claims.exp > jetzt && claims.exp <= jetzt + 24 * 3600)) return { ok: false, grund: "exp nicht in den nächsten 24 Stunden" };
  if (!/^(https:|mailto:)/.test(claims.sub || "")) return { ok: false, grund: "sub ist keine https- oder mailto-Adresse" };
  return { ok: true, claims };
}

export async function starteEmpfaenger(port, { vapidOeffentlich } = {}) {
  const geraete = new Map();
  const eingang = [];
  const fehler = [];
  const server = http.createServer((req, res) => {
    const teile = [];
    req.on("data", (t) => teile.push(t));
    req.on("end", () => {
      const name = decodeURIComponent((req.url.match(/^\/geraet\/([^/?]+)/) || [])[1] || "");
      const g = geraete.get(name);
      if (req.method !== "POST" || !g) { res.writeHead(404); return res.end("unbekannt"); }
      if (g.status !== 201) { res.writeHead(g.status); return res.end("so eingestellt"); }
      try {
        const herkunft = `http://127.0.0.1:${port}`;
        const v = vapidPruefen(req.headers.authorization, herkunft, vapidOeffentlich);
        if (!v.ok) throw new Error("VAPID: " + v.grund);
        if (req.headers["content-encoding"] !== "aes128gcm") throw new Error("content-encoding " + req.headers["content-encoding"]);
        if (!(Number(req.headers.ttl) > 0)) throw new Error("ttl fehlt");
        if (req.headers.topic) throw new Error("Topic-Kopfzeile gesendet (Apple lehnt sie teils ab)");
        const { text } = entschluesseln(Buffer.concat(teile), g.schluessel);
        eingang.push({ geraet: name, nutzlast: JSON.parse(text), ttl: Number(req.headers.ttl), urgency: req.headers.urgency, am: Date.now() });
        res.writeHead(201); res.end();
      } catch (e) {
        fehler.push(`${name}: ${e.message}`);
        res.writeHead(400); res.end(e.message);
      }
    });
  });
  await new Promise((ok) => server.listen(port, "127.0.0.1", ok));
  return {
    eingang, fehler,
    geraet(name, status = 201) {
      if (!geraete.has(name)) {
        const ecdh = crypto.createECDH("prime256v1");
        const oeffentlich = ecdh.generateKeys();
        const auth = crypto.randomBytes(16);
        geraete.set(name, { status, schluessel: { privat: ecdh.getPrivateKey(), oeffentlich, auth } });
      }
      const g = geraete.get(name);
      g.status = status;
      return { endpoint: `http://127.0.0.1:${port}/geraet/${encodeURIComponent(name)}`, keys: { p256dh: b64u(g.schluessel.oeffentlich), auth: b64u(g.schluessel.auth) } };
    },
    an: (name) => eingang.filter((e) => e.geraet === name),
    schluessel: (name) => geraete.get(name).schluessel,
    stopp: () => new Promise((ok) => server.close(ok)),
  };
}

// Test-Schlüsselpaar für VAPID (nur für Tests, nur zur Laufzeit; das echte erzeugt werkzeuge/vapid-erzeugen.mjs)
export function testVapid() {
  const ecdh = crypto.createECDH("prime256v1");
  const oeffentlich = ecdh.generateKeys();
  const d = ecdh.getPrivateKey();
  return { publicKey: b64u(oeffentlich), privateKey: b64u(Buffer.concat([Buffer.alloc(32 - d.length), d])) };
}
