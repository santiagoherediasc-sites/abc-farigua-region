/* Apply: correo automático a la persona que salió "perfect fit" ("someone will contact you soon").
   Corre en Vercel. Se envía con Resend (https://resend.com) y necesita, en Vercel > Settings > Environment Variables:
     RESEND_API_KEY      la clave de Resend
     CORREO_REMITENTE    p. ej. ABC Farigua Region <booking@hcmproductions.com> (el dominio debe estar verificado en Resend)
     CORREO_RESPUESTA    opcional: a dónde llegan las respuestas (por defecto booking@hcmproductions.com)
   Sin RESEND_API_KEY no envía nada y responde 503: la solicitud igual le llega al equipo por el formulario. */
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const OFICINAS = ["Dallas, TX", "Fort Worth, TX", "Frisco, TX", "Tyler, TX", "Sandy, UT", "Orem, UT", "Oklahoma City, OK"];
const vistos = new Map(); // límite simple por dirección IP mientras la función siga en memoria

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const origem = req.headers.origin || "";
  if (origem && !/^https:\/\/([a-z0-9-]+\.)*(vercel\.app|github\.io)$|^http:\/\/localhost(:\d+)?$/.test(origem) && origem !== process.env.SITIO_ORIGEN) return res.status(403).json({ ok: false });
  if (!process.env.RESEND_API_KEY || !process.env.CORREO_REMITENTE) return res.status(503).json({ ok: false, motivo: "sin configurar" });

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim(), agora = Date.now();
  const lista = (vistos.get(ip) || []).filter((t) => agora - t < 3600e3);
  if (lista.length >= 3) return res.status(429).json({ ok: false });
  vistos.set(ip, [...lista, agora]);

  const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  const nome = String(b.name || "").trim().slice(0, 80), email = String(b.email || "").trim().slice(0, 120);
  const oficina = OFICINAS.includes(b.office) ? b.office : "";
  if (!nome || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ ok: false });
  const primeiro = nome.split(/\s+/)[0];

  const texto = `Hi ${primeiro},

Congratulations, and thank you for applying to ABC Farigua Region${oficina ? ` (${oficina} office)` : ""}!

Based on your answers, you're a great fit for our team. Someone from our recruiting team will contact you soon, usually within 24 to 48 hours.

Have a question in the meantime? Just reply to this email.

The ABC Farigua Region team`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#1b2333;max-width:560px">
<p>Hi ${esc(primeiro)},</p>
<p><strong>Congratulations</strong>, and thank you for applying to ABC Farigua Region${oficina ? ` (${esc(oficina)} office)` : ""}!</p>
<p>Based on your answers, you're a great fit for our team. <strong>Someone from our recruiting team will contact you soon</strong>, usually within 24 to 48 hours.</p>
<p>Have a question in the meantime? Just reply to this email.</p>
<p>The ABC Farigua Region team</p></div>`;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.CORREO_REMITENTE, to: [email], reply_to: process.env.CORREO_RESPUESTA || "booking@hcmproductions.com",
        subject: "We received your application · ABC Farigua Region", text: texto, html,
      }),
    });
    if (!r.ok) throw new Error("Resend " + r.status + " " + (await r.text()).slice(0, 200));
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error(e);
    return res.status(502).json({ ok: false });
  }
};
