(() => {
  const S = window.SITE || {};
  const reduzir = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const celular = matchMedia("(max-width: 760px)").matches;

  /*  ── Logo e imágenes de las secciones: reintentar si el alojamiento falla ── */
  const reintentar = (img) => {
    const n = +(img.dataset.intentos || 0) + 1;
    if (n > 4) return;
    img.dataset.intentos = n;
    const base = img.getAttribute("src").split("?")[0];
    setTimeout(() => { img.src = base + "?r=" + n; }, 400 * n);
  };
  document.querySelectorAll("img").forEach((img) => {
    img.addEventListener("error", () => reintentar(img));
    if (img.getAttribute("src") && img.complete && !img.naturalWidth) reintentar(img);
  });


  /*  ── Desplazamiento que reproduce el video ───────────────────────────────────────────  */
  const cine = document.querySelector(".cine");
  const canvas = cine && cine.querySelector(".cine-canvas");
  if (cine && canvas && S.frames && S.frames.total) {
    const ctx = canvas.getContext("2d");
    const total = S.frames.total;
    const hd = !celular && S.frames.desktopHD && (window.devicePixelRatio || 1) > 1.3 && innerWidth > 1000;
    const padrao = celular ? S.frames.mobile : hd ? S.frames.desktopHD : S.frames.desktop;
    const src = (i) => padrao.replace("{n}", String(i + 1).padStart(4, "0"));
    const quadros = new Array(total);
    const momentos = [...cine.querySelectorAll(".momento")];
    let alvo = 0, atual = 0, desenhado = -1, alvoX = 0, atualX = 0;

    let enCurso = 0, cargarSiguientes = () => {};
    const carregar = (i) => {
      if (quadros[i]) return quadros[i];
      const img = new Image();
      img.decoding = "async";
      let intentos = 0;
      const terminar = () => { enCurso--; cargarSiguientes(); };
      img.onload = () => { if (Math.round(atual) === i || desenhado === -1) desenhar(i, true); terminar(); };
      // El alojamiento puede rechazar un cuadro suelto (503): se vuelve a pedir
      img.onerror = () => {
        if (++intentos > 4) return terminar();
        setTimeout(() => { img.src = src(i) + "?r=" + intentos; }, 400 * intentos);
      };
      enCurso++;
      img.src = src(i);
      return (quadros[i] = img);
    };

    // Carga en pasadas (1 cada 8, luego 1 cada 4…) para cubrir toda la película temprano
    carregar(0);
    if (!reduzir) {
      const fila = [];
      for (const passo of [8, 4, 2, 1]) for (let i = 0; i < total; i += passo) if (!fila.includes(i)) fila.push(i);
      let k = 0;
      // Como máximo 12 a la vez: el siguiente se pide cuando termina uno
      cargarSiguientes = () => { while (enCurso < 12 && k < fila.length) carregar(fila[k++]); };
      cargarSiguientes();
    }

    const pronto = (i) => quadros[i] && quadros[i].complete && quadros[i].naturalWidth;
    const maisProximo = (i) => {
      for (let d = 0; d < total; d++) {
        if (pronto(i - d)) return i - d;
        if (pronto(i + d)) return i + d;
      }
      return -1;
    };

    const ajustar = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
      desenhado = -1;
      desenhar(Math.round(atual), true);
    };

    function desenhar(i, forcar) {
      const j = maisProximo(i);
      if (j < 0 || (j === desenhado && !forcar)) return;
      const img = quadros[j];
      const cw = canvas.width, ch = canvas.height;
      const escala = Math.max(cw / img.naturalWidth, ch / img.naturalHeight); // "cubierta"
      const w = img.naturalWidth * escala, h = img.naturalHeight * escala;
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h);
      desenhado = j;
    }

    // El recorrido se divide en: película (cuadros) + tramo final (data-extra, en vh)
    const extraVh = parseFloat(cine.dataset.extra || 0);
    const progresso = () => {
      const r = cine.getBoundingClientRect();
      const extra = (extraVh * innerHeight) / 100;
      const curso = cine.offsetHeight - innerHeight - extra;
      return Math.min(1, Math.max(0, -r.top / (curso || 1)));
    };
    const progressoExtra = () => {
      const extra = (extraVh * innerHeight) / 100;
      if (!extra) return 0;
      const r = cine.getBoundingClientRect();
      const curso = cine.offsetHeight - innerHeight - extra;
      return Math.min(1, Math.max(0, (-r.top - curso) / extra));
    };
    const revelar = criarRevela();


    /*  Tramo final: la escena se aleja y resulta estar en la pantalla de una laptop; la pantalla pasa al video
        y la cámara vuelve a acercarse hasta dejarla como reproductor. */
    function criarRevela() {
      const rv = cine.querySelector(".revela");
      if (!rv) return null;
      const note = rv.querySelector(".note"), cena = rv.querySelector(".note-cena"),
        previa = rv.querySelector(".note-previa"), filme = rv.querySelector(".note-video"),
        cabeca = cine.querySelector(".revela-cabeca"), ui = cine.querySelector(".revela-ui"),
        play = cine.querySelector(".revela-play"), vinheta = cine.querySelector(".cine-vinheta");
      const clamp = (x) => Math.min(1, Math.max(0, x));
      const suave = (t) => t * t * (3 - 2 * t);
      const faixa = (p, a, b) => suave(clamp((p - a) / (b - a)));
      // Último cuadro de la película, en la mejor resolución disponible (en el celular se necesita el cuadro completo, no el recorte)
      const ultimo = (S.frames.desktopHD && innerWidth > 1000 ? S.frames.desktopHD : S.frames.desktop).replace("{n}", String(total).padStart(4, "0"));
      let pedida = false, ws = 0, hs = 0, ultimoP = -1, emVideo = false;

      function medir() {
        const vw = innerWidth, vh = innerHeight;
        ws = Math.max(vw, (vh * 16) / 9); hs = (ws * 9) / 16;   // pantalla que cubre la vista, igual que el lienzo
        note.style.setProperty("--u", ws / 100 + "px");
        ultimoP = -1;
      }
      // Rectángulos (centro y ancho de la pantalla) en cada etapa
      function etapas() {
        const vw = innerWidth, vh = innerHeight, cel = vw <= 640;
        const sw1 = cel ? vw * 0.82 : Math.min(vw * 0.6, ((vh * 0.5) * 16) / 9);
        const sw2 = cel ? vw * 0.92 : Math.min(vw * 0.88, ((vh - 150) * 16) / 9);
        return {
          a: { w: ws, x: vw / 2, y: vh / 2 },
          b: { w: sw1, x: vw / 2, y: vh * (cel ? 0.46 : 0.56) },
          c: { w: sw2, x: vw / 2, y: vh * (cel ? 0.44 : 0.535) },
        };
      }
      const mistura = (A, B, t) => ({ w: A.w * Math.pow(B.w / A.w, t), x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t });

      function aplicarRet(R) {
        const k = R.w / ws;
        note.style.transform = `translate(${(R.x - (ws * k) / 2).toFixed(2)}px, ${(R.y - (hs * k) / 2).toFixed(2)}px) scale(${k.toFixed(5)})`;
        return k;
      }

      function estadoVideo(on) {
        if (on === emVideo) return;
        emVideo = on;
        rv.classList.toggle("video", on);
        if (on) {
          if (previa.preload === "none") { previa.preload = "auto"; previa.load(); }
          previa.play().catch(() => {});
        } else {
          previa.pause();
          if (rv.classList.contains("tocando")) parar();
        }
      }
      function parar() {
        filme.pause();
        filme.controls = false;
        rv.classList.remove("tocando");
      }

      play.addEventListener("click", () => {
        rv.classList.add("tocando");
        previa.pause();
        filme.preload = "auto";
        filme.controls = true;
        filme.play().catch(() => {});
      });
      filme.addEventListener("ended", () => { parar(); filme.currentTime = 0; previa.play().catch(() => {}); });
      // Si se sale de la apertura hacia abajo con el video sonando, se pausa
      new IntersectionObserver(([e]) => { if (!e.isIntersecting && !filme.paused) parar(); }, { threshold: 0.3 }).observe(cine.querySelector(".cine-palco"));

      addEventListener("resize", medir);
      medir();

      return (p, fimFilme) => {
        if (p > 0 && !pedida) { pedida = true; cena.src = ultimo; }
        if (!pedida && fimFilme) { pedida = true; cena.src = ultimo; }
        const pronta = cena.complete && cena.naturalWidth;
        const ativo = p > 0.0005 && pronta;
        rv.classList.toggle("on", !!ativo);
        if (!ativo) {
          if (vinheta) vinheta.style.opacity = "";
          cabeca.style.opacity = 0; ui.classList.remove("pronta"); estadoVideo(false);
          return;
        }
        if (Math.abs(p - ultimoP) < 0.00005) return;
        ultimoP = p;
        const E = etapas();
        // 0.00–0.40 se aleja (todo era una pantalla) · 0.40–0.60 quieta, pasa al video · 0.60–0.88 se acerca · 0.88–1 reproductor
        const t1 = faixa(p, 0, 0.4), t2 = faixa(p, 0.6, 0.88);
        const R = t2 > 0 ? mistura(E.b, E.c, t2) : mistura(E.a, E.b, t1);
        aplicarRet(R);
        note.style.setProperty("--r", clamp(t1 * 3).toFixed(3));
        if (vinheta) vinheta.style.opacity = (1 - clamp(t1 * 2.5)).toFixed(3);
        estadoVideo(p >= 0.44);
        note.style.setProperty("--luz", emVideo ? 1 : 0);
        cabeca.style.opacity = (faixa(p, 0.34, 0.44) * (1 - faixa(p, 0.6, 0.68))).toFixed(3);
        cabeca.style.transform = `translateY(${(-24 * faixa(p, 0.6, 0.68)).toFixed(1)}px)`;
        // Capa de texto y botón alineada con la pantalla final
        const k = E.c.w / ws, w = E.c.w, h = (w * 9) / 16;
        Object.assign(ui.style, { left: E.c.x - w / 2 + "px", top: E.c.y - h / 2 + "px", width: w + "px", height: h + "px", borderRadius: 0.45 * k * (ws / 100) + "px" });
        ui.classList.toggle("pronta", p >= 0.9);
      };
    }

    const atualizarMomentos = (p) => {
      for (const m of momentos) {
        const de = parseFloat(m.dataset.de || 0), ate = parseFloat(m.dataset.ate || 1);
        m.classList.toggle("ativo", p >= de && (p < ate || (ate >= 1 && p >= 1)));
      }
      cine.style.setProperty("--giro", (p * 3600).toFixed(1) + "deg"); // contorno que gira con el desplazamiento
      const andou = p > 0.02;
      cine.classList.toggle("andou", andou);
    };

    const quadro = () => {
      alvo = progresso() * (total - 1);
      atual += (alvo - atual) * 0.18; // suaviza: sensación de película, no de diapositiva
      if (Math.abs(alvo - atual) < 0.05) atual = alvo;
      desenhar(Math.round(atual));
      atualizarMomentos(atual / (total - 1));
      if (revelar) {
        alvoX = progressoExtra();
        atualX += (alvoX - atualX) * 0.16;
        if (Math.abs(alvoX - atualX) < 0.0004) atualX = alvoX;
        revelar(atualX, Math.round(atual) >= total - 2);
        cine.classList.toggle("revelando", atualX > 0.004);
        if (atualX > 0.004) momentos.forEach((m) => m.classList.remove("ativo"));
      }
      requestAnimationFrame(quadro);
    };

    addEventListener("resize", ajustar);
    ajustar();
    if (reduzir && revelar) { const r0 = () => revelar(progressoExtra(), true); addEventListener("scroll", r0, { passive: true }); r0(); }
    if (reduzir) atualizarMomentos(0);
    else requestAnimationFrame(quadro);
  }

  /*  ── Parallax leve en las artes ────────────────────────────────────────────  */
  const artes = reduzir ? [] : [...document.querySelectorAll(".arte")];
  if (artes.length) {
    const mover = () => {
      for (const a of artes) {
        const r = a.parentElement.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) continue;
        const c = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
        a.style.transform = `translate3d(0, ${(c * -60).toFixed(1)}px, 0) scale(1.08)`;
      }
    };
    addEventListener("scroll", () => requestAnimationFrame(mover), { passive: true });
    mover();
  }

  /*  ── Topo, revelar y año ────────────────────────────────────────────────  */
  const topo = document.querySelector(".topo");
  const whats = document.querySelector(".whats");
  let formNaTela = false; // el botón flotante se retrae para no cubrir el "Enviar"
  const aoRolar = () => {
    topo && topo.classList.toggle("rolou", scrollY > 40);
    whats && whats.classList.toggle("visivel", scrollY > innerHeight * 0.6 && !formNaTela);
  };
  const formEl = document.querySelector(".form");
  if (formEl) new IntersectionObserver(([e]) => { formNaTela = e.isIntersecting; aoRolar(); }).observe(formEl);
  addEventListener("scroll", aoRolar, { passive: true });
  aoRolar();

  /*  ── Títulos palabra por palabra ──────────────────────────────────────  */
  document.querySelectorAll("[data-split]").forEach((t) => {
    let i = 0;
    const partir = (no) => {
      [...no.childNodes].forEach((n) => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach((w) => {
            if (!w) return;
            if (/^\s+$/.test(w)) return frag.append(" ");
            const p = document.createElement("span"); p.className = "palavra";
            const d = document.createElement("span"); d.textContent = w; d.style.setProperty("--i", i++);
            p.append(d); frag.append(p);
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) partir(n);
      });
    };
    t.setAttribute("aria-label", t.textContent.replace(/\s+/g, " ").trim());
    partir(t);
  });

  /*  ── Cascada: cada hijo de [data-stagger] entra un poco después ─────────  */
  document.querySelectorAll("[data-stagger]").forEach((g) => {
    [...g.querySelectorAll(":scope > .surgir")].forEach((el, k) => el.style.setProperty("--i", k));
  });

  /*  ── Contadores ────────────────────────────────────────────────────────  */
  const contar = (el) => {
    const fim = parseFloat(el.dataset.contar), pre = el.dataset.prefixo || "", suf = el.dataset.sufixo || "";
    if (reduzir) return (el.textContent = pre + fim.toLocaleString("en-US") + suf);
    const t0 = performance.now(), dur = 1800;
    const passo = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(2, -10 * k);
      el.textContent = pre + Math.round(fim * (k === 1 ? 1 : e)).toLocaleString("en-US") + suf;
      if (k < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  };

  /*  ── Revelar al entrar en pantalla ─────────────────────────────────────  */
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const el = e.target;
    el.classList.add("visto");
    el.querySelectorAll("[data-contar]").forEach(contar);
    if (el.classList.contains("surgir")) setTimeout(() => el.classList.add("feito"), 1600);
    io.unobserve(el);
  }), { threshold: 0.16, rootMargin: "0px 0px -6% 0px" });
  document.querySelectorAll(".revelar, .surgir, .titulo, .etiqueta, .marco").forEach((el) => io.observe(el));
  document.querySelectorAll("[data-ano]").forEach((el) => (el.textContent = new Date().getFullYear()));

  /*  ── Luz que sigue al cursor + leve inclinación en mentores ────────────  */
  if (matchMedia("(hover: hover)").matches) {
    document.querySelectorAll(".luz").forEach((c) => {
      const inclina = !reduzir && c.classList.contains("mentor");
      c.addEventListener("pointermove", (ev) => {
        const r = c.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
        c.style.setProperty("--mx", x + "px"); c.style.setProperty("--my", y + "px");
        if (inclina) c.style.transform = `translateY(-5px) rotateX(${((y / r.height) - .5) * -7}deg) rotateY(${((x / r.width) - .5) * 9}deg)`;
      });
      if (inclina) c.addEventListener("pointerleave", () => (c.style.transform = ""));
    });
  }

  /*  ── Progreso de lectura, menú activo y línea de tiempo ─────────────────  */
  const barra = document.createElement("div"); barra.className = "progresso-pagina"; document.body.append(barra);
  const linha = document.querySelector(".linha-tempo");
  const marcos = [...document.querySelectorAll(".marco")];
  const links = [...document.querySelectorAll(".menu a[href^='#']")];
  const alvos = links.map((a) => document.querySelector(a.getAttribute("href"))).filter(Boolean);
  let pedido = false;
  const aoMover = () => {
    pedido = false;
    const h = document.documentElement.scrollHeight - innerHeight;
    barra.style.setProperty("--p", (scrollY / (h || 1)).toFixed(4));
    if (linha) {
      const r = linha.getBoundingClientRect();
      const f = Math.min(1, Math.max(0, (innerHeight * 0.62 - r.top) / r.height));
      linha.style.setProperty("--fill", f.toFixed(4));
      const yLinha = r.top + f * r.height;
      marcos.forEach((m) => m.classList.toggle("ativo", m.getBoundingClientRect().top + 40 <= yLinha));
    }
    let atual = null;
    alvos.forEach((s) => { if (s.getBoundingClientRect().top < innerHeight * 0.4) atual = s.id; });
    links.forEach((a) => a.classList.toggle("atual", a.getAttribute("href") === "#" + atual));
  };
  addEventListener("scroll", () => { if (!pedido) { pedido = true; requestAnimationFrame(aoMover); } }, { passive: true });
  addEventListener("resize", aoMover);
  aoMover();

  /*  ── Simulador de ingresos (misma fórmula de la página de aplicaciones) ─  */
  const calc = document.getElementById("calculadora");
  if (calc) {
    const faixa = calc.querySelector("#calc-apolices");
    const barras = calc.querySelector(".calc-barras");
    for (let k = 1; k <= 20; k++) {
      const b = document.createElement("i");
      b.style.setProperty("--h", (14 + (k / 20) * 86).toFixed(1) + "%"); b.style.setProperty("--k", k);
      barras.append(b);
    }
    const dinheiro = (v) => "$" + Math.round(v).toLocaleString("en-US");
    const saidas = { ano: calc.querySelector("#calc-ano"), semana: calc.querySelector("#calc-semana"), mes: calc.querySelector("#calc-mes") };
    let mostrado = { ano: 125000, semana: 2500, mes: 125000 / 12 }, anim;
    const atualizar = () => {
      const n = +faixa.value, alvo = { semana: n * 500, ano: n * 500 * 50, mes: (n * 500 * 50) / 12 };
      calc.querySelector("#calc-n").textContent = n;
      faixa.style.setProperty("--p", ((n - 1) / 19 * 100).toFixed(1) + "%");
      [...barras.children].forEach((b, k) => b.classList.toggle("on", k < n));
      cancelAnimationFrame(anim);
      const de = { ...mostrado }, t0 = performance.now(), dur = reduzir ? 0 : 650;
      const passo = (t) => {
        const k = dur ? Math.min(1, (t - t0) / dur) : 1, e = 1 - Math.pow(1 - k, 3);
        for (const c in alvo) { mostrado[c] = de[c] + (alvo[c] - de[c]) * e; saidas[c].textContent = dinheiro(mostrado[c]); }
        if (k < 1) anim = requestAnimationFrame(passo);
      };
      anim = requestAnimationFrame(passo);
    };
    faixa.addEventListener("input", atualizar);
    atualizar();
  }

  /*  ── Filtros con pestañas (historias y oficinas) ───────────────────────  */
  const filtrar = (botoes, itens, chave, attr) => botoes.forEach((b) => b.addEventListener("click", () => {
    botoes.forEach((x) => { x.classList.toggle("ativa", x === b); x.setAttribute("aria-selected", x === b); });
    let j = 0;
    itens.forEach((it) => {
      const mostra = b.dataset[chave] === "all" || it.dataset[attr] === b.dataset[chave];
      it.classList.toggle("oculto", !mostra);
      it.classList.remove("filtrado");
      if (mostra) { void it.offsetWidth; it.style.setProperty("--j", j++); it.classList.add("filtrado", "visto", "feito"); }
    });
  }));
  filtrar([...document.querySelectorAll("[data-filtro]")], [...document.querySelectorAll(".historia")], "filtro", "tipo");
  filtrar([...document.querySelectorAll(".aba[data-estado]")], [...document.querySelectorAll(".escritorio")], "estado", "estado");

  /*  ── Carrusel de videos de agentes ──────────────────────────────────── */
  const vPalco = document.querySelector(".videos-palco");
  if (vPalco) {
    const cards = [...vPalco.querySelectorAll(".video-card")];
    const pontos = document.querySelector(".videos-pontos");
    const N = cards.length;
    let atualV = Math.max(0, cards.findIndex((c) => c.hasAttribute("data-inicial")));
    cards.forEach((c, k) => {
      const p = document.createElement("button");
      p.type = "button"; p.setAttribute("aria-label", `Show ${c.dataset.nome}'s story`);
      p.addEventListener("click", () => ir(k));
      pontos.append(p);
    });
    const pausarTodos = (exceto) => cards.forEach((c) => { const v = c.querySelector("video"); if (c !== exceto && !v.paused) v.pause(); });
    const posicionar = () => {
      cards.forEach((c, k) => {
        let d = k - atualV;
        if (d > N / 2) d -= N; if (d < -N / 2) d += N; // circular
        c.style.setProperty("--d", d); c.style.setProperty("--ad", Math.abs(d)); c.style.setProperty("--a", Math.min(1, Math.abs(d)));
        c.classList.toggle("centro", d === 0);
        c.classList.toggle("longe", Math.abs(d) > 1);
        c.setAttribute("aria-hidden", d !== 0);
      });
      [...pontos.children].forEach((p, k) => p.classList.toggle("ativo", k === atualV));
    };
    const ir = (k) => { atualV = (k + N) % N; pausarTodos(null); posicionar(); };
    document.querySelectorAll(".videos-seta").forEach((b) => b.addEventListener("click", () => ir(atualV + +b.dataset.dir)));
    cards.forEach((c, k) => {
      const v = c.querySelector("video"), barraV = c.querySelector(".video-barra i");
      const alternar = () => { if (v.paused) { pausarTodos(c); v.play().catch(() => {}); } else v.pause(); };
      c.addEventListener("click", (ev) => { if (arrastou) return; if (!c.classList.contains("centro")) return ir(k); alternar(); });
      v.addEventListener("play", () => c.classList.add("tocando", "iniciado"));
      v.addEventListener("pause", () => c.classList.remove("tocando"));
      v.addEventListener("ended", () => { c.classList.remove("tocando", "iniciado"); v.currentTime = 0; barraV.style.setProperty("--t", "0%"); ir(k + 1); });
      v.addEventListener("timeupdate", () => barraV.style.setProperty("--t", (v.currentTime / (v.duration || 1) * 100).toFixed(2) + "%"));
    });
    // Deslizar con el dedo o el mouse
    let x0 = null, arrastou = false;
    vPalco.addEventListener("pointerdown", (e) => { x0 = e.clientX; arrastou = false; });
    vPalco.addEventListener("pointermove", (e) => { if (x0 !== null && Math.abs(e.clientX - x0) > 12) arrastou = true; });
    addEventListener("pointerup", (e) => {
      if (x0 === null) return;
      const dx = e.clientX - x0; x0 = null;
      if (Math.abs(dx) > 50) ir(atualV + (dx < 0 ? 1 : -1));
      setTimeout(() => (arrastou = false), 0);
    });
    vPalco.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") ir(atualV + 1);
      if (e.key === "ArrowLeft") ir(atualV - 1);
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); cards[atualV].click(); }
    });
    // Si la sección sale de pantalla, el video se pausa
    new IntersectionObserver(([e]) => { if (!e.isIntersecting) pausarTodos(null); }, { threshold: 0.15 }).observe(vPalco);
    posicionar();
  }

  /*  ── Cinta de citas sin corte ───────────────────────────────────────────  */
  const trilho = document.querySelector(".faixa-trilho");
  if (trilho) [...trilho.children].forEach((p) => { const c = p.cloneNode(true); c.setAttribute("aria-hidden", "true"); trilho.append(c); });

  /*  ── "Apply for this location": elige la oficina en el formulario ──────  */
  document.querySelectorAll("[data-escritorio]").forEach((b) => b.addEventListener("click", () => {
    const sel = document.getElementById("f-local");
    if (sel) sel.value = b.dataset.escritorio;
    document.getElementById("contact").scrollIntoView({ behavior: reduzir ? "auto" : "smooth" });
    setTimeout(() => document.getElementById("f-nome")?.focus({ preventScroll: true }), 900);
  }));

  /*  ── Preguntas frecuentes ──────────────────────────────────────────────  */
  document.querySelectorAll(".faq-q").forEach((q) => q.addEventListener("click", () => {
    const item = q.closest(".faq-item"), abrir = !item.classList.contains("aberto");
    document.querySelectorAll(".faq-item.aberto").forEach((o) => { o.classList.remove("aberto"); o.querySelector(".faq-q").setAttribute("aria-expanded", "false"); });
    item.classList.toggle("aberto", abrir); q.setAttribute("aria-expanded", abrir);
  }));

  /*  ── Test "Are you a good fit?" (mismas preguntas y puntaje) ───────────  */
  const palco = document.getElementById("quiz-palco");
  if (palco) {
    const perguntas = [
      { q: "Which would you choose?", o: [["An income with no limit that grows with my results", 2], ["A fixed paycheck that stays the same no matter how hard I work", 0], ["I'd like to learn more about how commission works", 1]] },
      { q: "How much would you like to earn per month in commissions?", o: [["$4,000 – $7,000", 2], ["$7,000 – $10,000", 2], ["$10,000+", 2]] },
      { q: "How do you handle hearing “No” in sales?", o: [["It motivates me to find the next “Yes”", 2], ["It's part of the job, I move on quickly", 1], ["I'm still learning to handle it", 1]] },
      { q: "What's your ideal work environment?", o: [["Working from the office daily with a high-energy team", 2], ["A mix of office and field work with face-to-face interactions", 2], ["100% remote work from home", -10]] },
    ];
    const passoTxt = document.getElementById("quiz-passo"), pctTxt = document.getElementById("quiz-pct"), barraQ = document.getElementById("quiz-barra");
    const anexo = document.getElementById("quiz-anexo"), campo = document.querySelector("input[name=fit_assessment]");
    let i = 0, pontos = 0, respostas = [];
    const icone = (d) => `<span class="icone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></span>`;
    const trocar = (html) => {
      const velha = palco.querySelector(".quiz-tela");
      const nova = document.createElement("div"); nova.className = "quiz-tela"; nova.innerHTML = html;
      if (velha && !reduzir) { velha.classList.add("sai"); setTimeout(() => velha.remove(), 340); } else if (velha) velha.remove();
      palco.append(nova);
      return nova;
    };
    const progresso = () => {
      const p = Math.round((i / perguntas.length) * 100);
      passoTxt.textContent = i < perguntas.length ? `Question ${i + 1} of ${perguntas.length}` : "Assessment complete";
      pctTxt.textContent = `${p}% completed`; barraQ.style.setProperty("--p", p + "%");
    };
    const mostrar = () => {
      progresso();
      const P = perguntas[i];
      const tela = trocar(`<h3>${P.q}</h3><div class="quiz-opcoes">${P.o.map((o, k) => `<button class="quiz-op" type="button" data-k="${k}"><b>${"ABC"[k]}</b>${o[0]}</button>`).join("")}</div>`);
      tela.querySelectorAll(".quiz-op").forEach((b) => b.addEventListener("click", () => {
        if (tela.dataset.feito) return; tela.dataset.feito = 1;
        b.classList.add("escolhida");
        const o = P.o[+b.dataset.k]; pontos += o[1]; respostas.push(`${P.q} ${o[0]}`);
        setTimeout(() => { i++; i < perguntas.length ? mostrar() : resultado(); }, reduzir ? 0 : 420);
      }));
    };
    const resultado = () => {
      progresso();
      const r = pontos >= 4
        ? { t: "You're a perfect fit!", p: "Your mindset lines up with our top performers. We encourage you to send your application right now.", d: "M5 12.5l4.2 4.2L19 7" }
        : pontos < 0
        ? { t: "This isn't a remote position", p: "This role requires in-person collaboration and office presence every day. If you're looking for a 100% remote job, it isn't the right fit.", d: "M12 8v5M12 16.5v.5M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" }
        : { t: "Sales isn't for everyone", p: "Based on your answers, a commission-driven environment might be outside your comfort zone. If you're ready to grow and challenge yourself, we'd still love to talk.", d: "M4 19.5h16M6 16l4-4.5 3 3 5.5-6.5" };
      trocar(`<div class="quiz-resultado">${icone(r.d)}<h3>${r.t}</h3><p>${r.p}</p><div class="quiz-acoes">${pontos >= 0 ? '<a class="botao botao--brilho" href="#contact">Apply now</a>' : ""}<button class="link-seta" type="button" data-refazer>Retake the assessment</button></div></div>`)
        .querySelector("[data-refazer]").addEventListener("click", () => { i = 0; pontos = 0; respostas = []; if (campo) campo.value = ""; if (anexo) anexo.hidden = true; mostrar(); });
      if (campo) campo.value = `${r.t} (score ${pontos}) | ` + respostas.join(" | ");
      if (anexo && pontos >= 0) { anexo.hidden = false; anexo.textContent = "✓ Your fit assessment will be attached to this application."; }
    };
    mostrar();
  }

  /*  ── WhatsApp ───────────────────────────────────────────────────────────  */
  if (whats && S.whatsapp) {
    const num = String(S.whatsapp.numero || "").replace(/\D/g, "");
    whats.href = `https://wa.me/${num}?text=${encodeURIComponent(S.whatsapp.mensagem || "")}`;
  }

  /*  ── Formulario → correo electrónico ────────────────────────────────────────────────  */
  const form = document.querySelector(".form");
  if (form && S.contato) {
    const status = form.querySelector(".form-status");
    const botao = form.querySelector("button[type=submit]");
    const avisar = (txt, tipo) => { status.textContent = txt; status.className = `form-status campo--inteiro ${tipo || ""}`; };

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (form.elements._honey.value) return; // robot
      let valido = true;
      form.querySelectorAll("[required]").forEach((c) => {
        const ok = c.type === "email" ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.value) : c.value.trim().length > 1;
        c.closest(".campo").classList.toggle("erro", !ok);
        if (!ok) valido = false;
      });
      if (!valido) return avisar("Please check the highlighted fields.", "falha");

      const dados = Object.fromEntries(new FormData(form));
      delete dados._honey;
      if (!dados.fit_assessment) delete dados.fit_assessment;
      const assunto = S.contato.assunto || `New contact from the ${S.nome || ""} website`;
      let url, corpo;
      if (S.contato.web3formsChave) {
        url = "https://api.web3forms.com/submit";
        corpo = { access_key: S.contato.web3formsChave, subject: assunto, from_name: S.nome, ...dados };
      } else {
        url = `https://formsubmit.co/ajax/${encodeURIComponent(S.contato.email)}`;
        corpo = { _subject: assunto, _template: "table", _captcha: "false", ...dados };
      }

      botao.disabled = true;
      avisar("Sending…");
      try {
        const r = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(corpo),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.success === false || j.success === "false") throw new Error(j.message || r.status);
        form.reset();
        avisar("Thank you! We received your message and will be in touch soon.", "ok");
      } catch (e) {
        console.warn("Form submission failed:", e);
        avisar("We couldn't send it right now. Please reach us on WhatsApp or call 321-418-0000.", "falha");
      } finally {
        botao.disabled = false;
      }
    });
  }
})();
