/*  Seven divisions: la sección de la home (ciudades) y la de Locations (Meet your office) salen de esta lista.
    nome - ciudad, oficina (igual que en el formulario de Apply), texto, mentor (líder de la división) y su cargo.
    Foto del líder: assets/img/mentores/nombre-apellido.webp; si el nombre no está en FOTOS salen sus iniciales.
    foto: assets/img/ciudades/<foto>.webp (+ -1100.webp). pos: encuadre. credito: solo si la licencia lo exige. */
(() => {
  "use strict";
  const DIVISIONES = [
    { nome: "DTX", cidade: "Dallas", oficina: "Dallas, TX", estado: "Texas", foto: "dallas", pos: "66% 60%", mentor: "Dixie Layton", cargo: "Satellite Sales Leader",
      texto: "Dallas-based. Hands-on training for experienced agents and newcomers alike." },
    { nome: "Lions", cidade: "Fort Worth", oficina: "Fort Worth, TX", estado: "Texas", foto: "fort-worth", pos: "62% 50%", mentor: "Derrick Berry", cargo: "Division Sales Leader",
      texto: "Side-by-side training and daily support for agents across the Fort Worth area." },
    { nome: "NTO", cidade: "Frisco", oficina: "Frisco, TX", estado: "Texas", foto: "frisco", pos: "76% 20%", mentor: "Michael Gibson", cargo: "Division Sales Leader",
      texto: "Lively, self-driven people with a culture built on genuine connection." },
    { nome: "ETX", cidade: "Tyler", oficina: "Tyler, TX", estado: "Texas", foto: "tyler", pos: "55% 60%", mentor: "Steven Empier", cargo: "Division Sales Leader",
      credito: ["Photo: Michael Barera, CC BY-SA 4.0 (color edited)", "https://commons.wikimedia.org/wiki/File:Tyler_May_2016_42_(People%27s_Petroleum_Building_and_Plaza_Tower).jpg"],
      texto: "Benefits and business services for the self-employed, small businesses and families." },
    { nome: "SLC Beehive", cidade: "Sandy", oficina: "Sandy, UT", estado: "Utah", foto: "sandy", pos: "68% 60%", mentor: "Brandon Dente", cargo: "Satellite Sales Leader",
      texto: "Eighteen years of helping agents and clients get started in health insurance." },
    { nome: "The Summit", cidade: "Orem", oficina: "Orem, UT", estado: "Utah", foto: "orem", pos: "50% 0%", mentor: "Andrew Jones", cargo: "Division Sales Leader",
      texto: "Utah, under Mount Timpanogos: hands-on tools, mentorship and a decade of experience." },
    { nome: "Wolfpack", cidade: "Oklahoma City", oficina: "Oklahoma City, OK", estado: "Oklahoma", foto: "oklahoma-city", pos: "46% 0%", mentor: "Christopher Downham", cargo: "Division Sales Leader",
      texto: "A nationwide agency serving individuals, families and self-employed professionals." },
  ];
  const V = "?v=1", N = DIVISIONES.length, DUR = 6500;
  const FOTOS = ["Brandon Dente"];   // líderes con foto (y ficha en About)
  const retrato = (m) => `assets/img/mentores/${m.toLowerCase().replace(/\s+/g, "-")}.webp?v=5`;
  const avatar = (m, t) => FOTOS.includes(m) ? `<img alt="" src="${retrato(m)}" width="${t}" height="${t}" loading="lazy"/>` : `<span class="lider-ini" aria-hidden="true">${m.split(/\s+/).map((w) => w[0]).join("")}</span>`;
  const lider = (d, cls, t) => { const tag = FOTOS.includes(d.mentor) ? `a href="about.html#mentors"` : "span", fim = tag === "span" ? "span" : "a";
    return `<${tag} class="${cls}">${avatar(d.mentor, t)}<span><strong>${d.mentor}</strong><small>${d.cargo}</small></span></${fim}>`; };
  const reduzir = matchMedia("(prefers-reduced-motion: reduce)").matches;

  document.querySelectorAll("[data-divisiones]").forEach((raiz) => {
    const secao = raiz.closest("section");
    secao.classList.add("ciudades");
    raiz.innerHTML = `
<div class="ciu-fondo" aria-hidden="true">${DIVISIONES.map((d) => `<div class="ciu-foto"><img alt="" style="object-position:${d.pos}" decoding="async" sizes="(max-width: 860px) 100vw, 82vw" data-srcset="assets/img/ciudades/${d.foto}-1100.webp${V} 1100w, assets/img/ciudades/${d.foto}.webp${V} 2560w"/></div>`).join("")}</div>
<div class="ciu-lista" role="tablist" aria-label="Divisions">${DIVISIONES.map((d, i) => `<button class="ciu-nome" type="button" role="tab" id="ciu-${i}" aria-controls="ciu-info-${i}"><span><b>${d.nome}</b> - ${d.cidade}</span></button>`).join("")}</div>
<div class="ciu-infos">${DIVISIONES.map((d, i) => `<div class="ciu-info" role="tabpanel" id="ciu-info-${i}" aria-labelledby="ciu-${i}">
<span class="ciu-estado">${d.estado}</span><h3>${d.nome} - ${d.cidade}</h3><p>${d.texto}</p>
<div class="ciu-pie"><a class="botao botao--menor" href="apply.html?office=${encodeURIComponent(d.oficina)}">Apply in ${d.cidade}</a>${d.mentor ? lider(d, "ciu-mentor", 48) : ""}</div>
${d.credito ? `<a class="ciu-credito" href="${d.credito[1]}" target="_blank" rel="noopener">${d.credito[0]}</a>` : ""}</div>`).join("")}</div>`;

    const nomes = [...raiz.querySelectorAll(".ciu-nome")], infos = [...raiz.querySelectorAll(".ciu-info")], fotos = [...raiz.querySelectorAll(".ciu-foto")];
    const fondo = raiz.querySelector(".ciu-fondo");
    let atual = -1, solo = !reduzir, visivel = false, corre = false, tempo = 0, antes = 0, espera = 0, capa = 1, pedido = 0;
    const cargar = (i) => { const im = fotos[i].firstChild; if (im.dataset.srcset) { im.srcset = im.dataset.srcset; delete im.dataset.srcset; } return im.decode().catch(() => {}); };

    const abrir = (k) => {
      const i = (k % N + N) % N, primera = atual < 0, meu = ++pedido; atual = i; tempo = 0;
      nomes.forEach((b, j) => { const on = j === i; b.classList.toggle("ativo", on); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; b.style.setProperty("--t", 0); });
      infos.forEach((p, j) => { p.classList.toggle("ativo", j === i); p.inert = j !== i; });
      // la ciudad nueva entra encima de la anterior, barriendo de derecha a izquierda
      cargar(i).then(() => {
        if (meu !== pedido) return;
        const f = fotos[i]; f.style.zIndex = ++capa; fotos.forEach((x) => x.classList.toggle("ativo", x === f));
        if (!primera && !reduzir) f.animate([{ clipPath: "inset(0 0 0 100%)" }, { clipPath: "inset(0 0 0 0)" }], { duration: 1100, easing: "cubic-bezier(.7, 0, .15, 1)" });
        if (!reduzir) f.firstChild.animate([{ transform: "scale(1.14)" }, { transform: "scale(1.02)" }], { duration: 9000, easing: "cubic-bezier(.15, .6, .3, 1)", fill: "forwards" });
      });
    };
    const escolher = (k) => { solo = false; raiz.classList.add("manual"); if ((k + N) % N !== atual) abrir(k); };
    nomes.forEach((b, i) => {
      b.addEventListener("click", () => escolher(i));
      b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") { clearTimeout(espera); espera = setTimeout(() => escolher(i), 130); } });
      b.addEventListener("pointerleave", () => clearTimeout(espera));
      b.addEventListener("keydown", (e) => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); escolher(atual + d); nomes[atual].focus({ preventScroll: true }); } });
    });
    let x0 = null, y0 = 0;
    secao.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    secao.addEventListener("touchend", (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; x0 = null; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.6) escolher(atual + (dx < 0 ? 1 : -1)); }, { passive: true });

    const cuadro = (t) => {
      if (!visivel || !solo) { corre = false; return; }
      tempo += Math.min(64, t - (antes || t)); antes = t;
      if (raiz.contains(document.activeElement) && raiz.querySelector(":focus-visible")) tempo = 0;
      if (tempo >= DUR) abrir(atual + 1);
      nomes[atual].style.setProperty("--t", (tempo / DUR).toFixed(3));
      requestAnimationFrame(cuadro);
    };
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); cargar(0).then(() => fotos.forEach((_, i) => cargar(i))); } }, { rootMargin: "700px" }).observe(secao);
    new IntersectionObserver(([e]) => { visivel = e.isIntersecting; if (visivel && !corre) { corre = true; antes = 0; requestAnimationFrame(cuadro); } }, { threshold: .35 }).observe(secao);
    secao.prepend(fondo);
    // en celular la foto empieza justo debajo del encabezado
    const cab = secao.querySelector(".cabeca");
    new ResizeObserver(() => secao.style.setProperty("--topo", Math.round(cab.offsetTop + cab.offsetParent.offsetTop + cab.offsetHeight + 4) + "px")).observe(cab);
    // solo el estado inicial; la foto 1 se pide cuando la sección se acerca
    nomes.forEach((b, j) => { b.classList.toggle("ativo", !j); b.setAttribute("aria-selected", !j); b.tabIndex = j ? -1 : 0; });
    infos.forEach((p, j) => { p.classList.toggle("ativo", !j); p.inert = !!j; }); fotos[0].classList.add("ativo"); atual = 0;
  });

  /*  ════ Locations: un agente de cada sede en video, con la división, el mentor y la dirección ════
      La dirección se lee de las fichas del mapa, para no tenerla escrita dos veces. */
  document.querySelectorAll("[data-oficinas]").forEach((raiz) => {
    const ficha = (d) => document.querySelector(`.escritorio[data-nome="${d.oficina}"]`);
    const seta = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;
    raiz.innerHTML = `
<div class="meet">
<div class="meet-aura" aria-hidden="true"><img alt=""/><img alt=""/></div>
<figure class="meet-video">
<video playsinline muted loop preload="none"></video>
<button class="meet-toque" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-play" d="M8 5.5v13l10.500-6.500z"/><path class="i-pausa" d="M7.500 5.500h3v13h-3zM13.500 5.500h3v13h-3z"/></svg><span></span></button>
<div class="meet-barra" aria-hidden="true"><i></i></div>
</figure>
<div class="meet-lado">
<div class="meet-infos">${DIVISIONES.map((d, i) => { const f = ficha(d), dir = f && f.querySelector(".escritorio-mais p"), mapa = f && f.querySelector('a[href*="google.com/maps"]'); return `<div class="meet-info" role="tabpanel" id="meet-info-${i}" aria-labelledby="meet-${i}">
<span class="ciu-estado">${d.estado}</span><h3>${d.nome} - ${d.cidade}</h3><p class="meet-texto">${d.texto}</p>
<dl>${d.mentor ? `<div><dt>Your leader</dt><dd>${lider(d, "meet-mentor", 56)}</dd></div>` : ""}${dir ? `<div><dt>Address</dt><dd>${dir.textContent.trim().replace(/, ([^,]+, [A-Z]{2} \d{5})$/, ",<br>$1")}</dd></div>` : ""}</dl>
<div class="meet-acoes"><a class="botao" href="apply.html?office=${encodeURIComponent(d.oficina)}">Apply in ${d.cidade}</a>${mapa ? `<a class="link-seta" href="${mapa.href}" target="_blank" rel="noopener">Get directions ${seta}</a>` : ""}</div></div>`; }).join("")}</div>
<div class="meet-tira" role="tablist" aria-label="Offices">${DIVISIONES.map((d, i) => `<button class="meet-mini" type="button" role="tab" id="meet-${i}" aria-controls="meet-info-${i}"><img alt="" src="assets/video/poster-sede-${d.foto}.webp?v=2" loading="lazy" width="720" height="1280"/><span><b>${d.nome}</b> - ${d.cidade}</span></button>`).join("")}</div>
</div>
</div>`;
    const $ = (q) => raiz.querySelector(q), secao = raiz.closest("section");
    const video = $("video"), caja = $(".meet-video"), toque = $(".meet-toque"), rotulo = $(".meet-toque span"), barra = $(".meet-barra i"), tira = $(".meet-tira"), auras = [...raiz.querySelectorAll(".meet-aura img")];
    const minis = [...raiz.querySelectorAll(".meet-mini")], infos = [...raiz.querySelectorAll(".meet-info")];
    const ahorro = reduzir || (navigator.connection && navigator.connection.saveData);
    let atual = -1, visivel = false, sonido = false, aura = 0;

    const pintar = () => {
      const suena = sonido && !video.paused; caja.classList.toggle("sonando", suena);
      rotulo.textContent = suena ? "Pause" : sonido && video.currentTime > .2 && !video.ended ? "Resume" : "Play with sound";
      toque.setAttribute("aria-label", `${rotulo.textContent}: ${DIVISIONES[atual].cidade} agent story`);
    };
    // vista previa: un clip corto y mudo del agente (previa-*.mp4); el video completo solo se carga al pedirlo con sonido
    const muestra = () => { if (!visivel || sonido || ahorro) return; video.muted = true; video.play().catch(() => {}); };
    const cargar = (completo) => { sonido = completo; video.loop = !completo; video.muted = !completo; video.src = `assets/video/${completo ? "sede" : "previa"}-${DIVISIONES[atual].foto}.mp4?v=2`; caja.classList.toggle("completo", completo); };
    const abrir = (k, foco) => {
      const i = (k % N + N) % N; if (i === atual) return; const primera = atual < 0; atual = i; const d = DIVISIONES[i];
      minis.forEach((b, j) => { const on = j === i; b.classList.toggle("ativo", on); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; });
      infos.forEach((p, j) => { p.classList.toggle("ativo", j === i); p.inert = j !== i; });
      const p = `assets/video/poster-sede-${d.foto}.webp?v=2`;
      aura ^= 1; auras[aura].src = `assets/video/aura-${d.foto}.webp?v=2`; auras.forEach((a, j) => a.classList.toggle("ativo", j === aura));
      video.poster = p; cargar(false); barra.style.width = 0; pintar(); muestra();
      if (!primera && !reduzir) caja.animate([{ clipPath: "inset(0 0 100% 0 round 18px)", transform: "scale(1.03)" }, { clipPath: "inset(0 0 0 0 round 18px)", transform: "none" }], { duration: 850, easing: "cubic-bezier(.7, 0, .15, 1)" });
      const b = minis[i]; tira.scrollTo({ left: b.offsetLeft - (tira.clientWidth - b.offsetWidth) / 2, behavior: primera || reduzir ? "auto" : "smooth" });
      if (foco) b.focus({ preventScroll: true });
    };
    caja.addEventListener("click", () => {
      if (sonido && !video.paused) video.pause();
      else { if (!sonido) cargar(true); video.play().catch(() => {}); }
      pintar();
    });
    ["play", "pause", "ended"].forEach((e) => video.addEventListener(e, () => { if (e === "ended") { cargar(false); muestra(); } pintar(); }));
    video.addEventListener("timeupdate", () => { if (sonido) barra.style.width = (video.duration ? video.currentTime / video.duration * 100 : 0) + "%"; });
    minis.forEach((b, i) => {
      b.addEventListener("click", () => abrir(i));
      b.addEventListener("keydown", (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); abrir(atual + d, true); } });
    });
    new IntersectionObserver(([e]) => { visivel = e.isIntersecting; if (visivel) muestra(); else if (!video.paused) video.pause(); }, { threshold: .35 }).observe(caja);

    // desde el mapa: la oficina que se abre queda elegida aquí, y cada ficha enlaza a su video
    DIVISIONES.forEach((d, i) => {
      const f = ficha(d); if (!f) return;
      const nome = f.querySelector(".escritorio-nome"), acoes = f.querySelector(".escritorio-acoes");
      new MutationObserver(() => { if (nome.getAttribute("aria-expanded") === "true" && !visivel) abrir(i); }).observe(nome, { attributes: true, attributeFilter: ["aria-expanded"] });
      const a = document.createElement("a"); a.className = "link-seta"; a.href = "#divisions"; a.innerHTML = `Meet this office ${seta}`;
      a.addEventListener("click", (e) => { e.preventDefault(); abrir(i); secao.scrollIntoView({ behavior: reduzir ? "auto" : "smooth" }); });
      acoes.append(a);
    });
    abrir(0);
  });
})();
