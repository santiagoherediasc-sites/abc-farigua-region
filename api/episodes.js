/* Proof You Can: lee el canal de YouTube y devuelve solo los episodios completos ("... Ep. N").
   Corre en Vercel sin claves. Si YouTube falla, la página usa la lista de episodios.js. */
const CANAL = "UCPrenffXvnBha2Bviv8HJxg";
const limpiar = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
const segundos = (t) => t.split(":").reduce((a, b) => a * 60 + +b, 0);

const leer = (xml) => xml.split("<entry>").slice(1).map((e) => {
  const campo = (re) => limpiar((e.match(re) || [])[1] || "");
  const titulo = campo(/<title>([\s\S]*?)<\/title>/), n = titulo.match(/Ep\.?\s*(\d+)/i);
  if (!n) return null; // clips y shorts
  const texto = campo(/<media:description>([\s\S]*?)<\/media:description>/);
  return {
    id: campo(/<yt:videoId>(.*?)</), n: +n[1], titulo: titulo.split(" | ")[0], data: campo(/<published>(.{10})/), duracao: "",
    convidado: ((texto.match(/Guest:\n(.+)/) || [])[1] || "").trim(),
    resumo: texto.split("Hosts:")[0].split("\n\n").map((p) => p.trim().replace(/\n/g, " ")).filter(Boolean).slice(0, 2),
    capitulos: [...texto.matchAll(/^((?:\d+:)?\d+:\d\d) (.+)$/gm)].map((m) => [segundos(m[1]), m[2].trim()]),
  };
}).filter(Boolean);

module.exports = async (req, res) => {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch("https://www.youtube.com/feeds/videos.xml?channel_id=" + CANAL);
      if (!r.ok) throw new Error("YouTube " + r.status);
      const lista = leer(await r.text());
      if (!lista.length) throw new Error("sin episodios");
      res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=604800");
      return res.status(200).json(lista);
    } catch (e) { if (i === 2) { res.setHeader("Cache-Control", "no-store"); return res.status(502).json([]); } }
  }
};
