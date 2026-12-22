(() => {
  const S = window.SITE || {};
  const reduzir = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const celular = matchMedia("(max-width: 760px)").matches;
  const SAFARI = !!window.CSS && CSS.supports("font", "-apple-system-body");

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

  /*  Fuente principal: la película comprimida, descomprimida por la tarjeta gráfica (WebCodecs).
      Solo se guardan en memoria los grupos de cuadros cercanos a la posición actual. */
  function criarPelicula(cfg, falhar, leve) {
    const url = celular ? cfg.mobile : leve ? cfg.leve : cfg.desktop;
    const grupos = [];          // cuadros comprimidos, de GOP en GOP
    const mapa = new Map();     // i → ImageBitmap listo para dibujar
    const prontos = new Set();
    let cab, dec, conf, ocupado = false, morto = false, lugar = 0, sentido = 1, vistos = 0, baixado = -1;
    const GOP = 8, adiante = celular ? 1 : 2;
    const corte = new AbortController(), tempos = []; // ms que tardó cada grupo en quedar listo

    const morrer = (e) => {
      if (morto) return;
      morto = true;
      try { dec && dec.state !== "closed" && dec.close(); } catch {}
      console.warn("Película no disponible, se usan los cuadros sueltos:", e && e.message || e);
      falhar();
    };
    const desejados = () => {
      const g = Math.floor(lugar / GOP), L = [g, g + sentido];
      if (adiante > 1) L.push(g + 2 * sentido);
      L.push(g - sentido);
      if (baixado >= 0 && g > baixado) L.push(baixado); // se adelantó a la descarga: se muestra lo último que haya llegado
      return L;
    };
    const limpar = () => {
      const D = desejados();
      for (const g of prontos) if (!D.includes(g)) {
        for (let i = g * GOP; i < (g + 1) * GOP; i++) { const b = mapa.get(i); if (b) { b.close(); mapa.delete(i); } }
        prontos.delete(g);
      }
    };
    const vaciar = () => { for (const b of mapa.values()) b.close(); mapa.clear(); prontos.clear(); };
    const abrir = () => {
      dec = new VideoDecoder({ output: (vf) => receber(vf), error: morrer });
      dec.configure(conf);
    };
    let receber = () => {};

    async function trabalhar() {
      if (ocupado || morto || !dec) return;
      const g = desejados().find((x) => grupos[x] && grupos[x].completo && !prontos.has(x));
      if (g === undefined) return;
      ocupado = true;
      const inicio = performance.now();
      const espera = [];
      receber = (vf) => {
        const i = Math.round(vf.timestamp / 40000);
        espera.push(createImageBitmap(vf).then((b) => {
          vistos++;
          if (mapa.has(i)) mapa.get(i).close();
          mapa.set(i, b);
        }).finally(() => vf.close()));
      };
      // Si el aparato acepta el video pero no entrega nada, se pasa a los cuadros sueltos
      const guardia = setTimeout(() => { if (!vistos) morrer("sin respuesta del decodificador"); }, 5000);
      try {
        for (const q of grupos[g]) dec.decode(new EncodedVideoChunk({ type: q.k ? "key" : "delta", timestamp: q.i * 40000, duration: 40000, data: q.d }));
        await dec.flush();
        await Promise.all(espera);
        prontos.add(g);
        tempos.push(performance.now() - inicio); if (tempos.length > 5) tempos.shift();
      } catch (e) { morrer(e); }
      clearTimeout(guardia);
      ocupado = false;
      if (morto) return vaciar();
      limpar();
      trabalhar();
    }

    (async () => {
      const r = await fetch(url, { signal: corte.signal });
      if (!r.ok || !r.body) throw new Error("HTTP " + r.status);
      const leitor = r.body.getReader();
      let pedacos = [], junto = 0;
      const ler = async (n) => {             // espera hasta tener n bytes y los entrega
        while (junto < n) {
          const { done, value } = await leitor.read();
          if (done) throw new Error("película incompleta");
          pedacos.push(value); junto += value.length;
        }
        const sai = new Uint8Array(n); let k = 0;
        while (k < n) {
          const p = pedacos[0], t = Math.min(p.length, n - k);
          sai.set(p.subarray(0, t), k); k += t;
          if (t === p.length) pedacos.shift(); else pedacos[0] = p.subarray(t);
        }
        junto -= n;
        return sai;
      };
      const n = await ler(4);
      cab = JSON.parse(new TextDecoder().decode(await ler(new DataView(n.buffer).getUint32(0))));
      conf = { codec: cab.codec, codedWidth: cab.w, codedHeight: cab.h, description: Uint8Array.from(atob(cab.desc), (c) => c.charCodeAt(0)) };
      if (!(await VideoDecoder.isConfigSupported(conf)).supported) throw new Error("códec no admitido");
      if (morto) return;
      abrir();
      for (let k = 0; k < cab.q.length && !morto; k++) {
        const [i, tam, chave] = cab.q[k], g = Math.floor(k / GOP);
        (grupos[g] = grupos[g] || []).push({ i, k: chave, d: await ler(tam) });
        if (morto) return void leitor.cancel().catch(() => {});
        if ((k + 1) % GOP === 0 || k === cab.q.length - 1) { grupos[g].completo = true; baixado = g; trabalhar(); }
      }
    })().catch(morrer);

    return {
      total: cfg.total,
      pegar: (i) => mapa.get(i),
      pedir(i, dir) { lugar = i; if (dir) sentido = dir; trabalhar(); },
      // Mediana por grupo de 8 cuadros; el primero no cuenta porque incluye encender el decodificador
      demora: () => (tempos.length < 3 ? 0 : [...tempos].sort((a, b) => a - b)[tempos.length >> 1]),
      fechar() { if (morto) return; morto = true; corte.abort(); try { dec && dec.state !== "closed" && dec.close(); } catch {} if (!ocupado) vaciar(); },
    };
  }

  /*  Respaldo: cuadros sueltos en WebP, para navegadores sin WebCodecs */
  function criarQuadros(frames) {
    const total = frames.total, padrao = celular ? frames.mobile : frames.desktop;
    const src = (i) => padrao.replace("{n}", String(i + 1).padStart(4, "0"));
    const quadros = new Array(total), fila = [];
    let enCurso = 0, k = 0;
    const seguir = () => { while (enCurso < 12 && k < fila.length) carregar(fila[k++]); };
    const carregar = (i) => {
      const img = quadros[i] = new Image();
      let intentos = 0;
      const terminar = () => { enCurso--; seguir(); };
      img.decoding = "async";
      img.onload = terminar;
      // El alojamiento puede rechazar un cuadro suelto (503): se vuelve a pedir
      img.onerror = () => {
        if (++intentos > 4) return terminar();
        setTimeout(() => { img.src = src(i) + "?r=" + intentos; }, 400 * intentos);
      };
      enCurso++;
      img.src = src(i);
    };
    // Carga en pasadas (1 cada 8, luego 1 cada 4…) para cubrir toda la película temprano
    const vistos = new Set();
    for (const passo of [8, 4, 2, 1]) for (let i = 0; i < total; i += passo) if (!vistos.has(i)) { vistos.add(i); fila.push(i); }
    seguir();
    return { total, pegar: (i) => quadros[i] && quadros[i].complete && quadros[i].naturalWidth ? quadros[i] : null, pedir() {} };
  }

  if (cine && canvas && S.frames && S.frames.total) {
    const ctx = canvas.getContext("2d", { alpha: false });
    const palco = cine.querySelector(".cine-palco");
    const momentos = [...cine.querySelectorAll(".momento")].map((el) => ({
      el, de: parseFloat(el.dataset.de || 0), ate: parseFloat(el.dataset.ate || 1), anel: el.querySelector(".anel"), ativo: el.classList.contains("ativo"),
    }));
    let atual = 0, atualX = 0;   // 0…1: película y tramo final
    let desenhado = null;

    // Primer cuadro: se ve de inmediato, mientras llega la película
    const capa = new Image();
    if (S.pelicula) { capa.onload = () => { if (!desenhado) desenhar(capa); }; capa.src = celular ? S.pelicula.capaMobile : S.pelicula.capa; }

    const temCodec = S.pelicula && "VideoDecoder" in window && "EncodedVideoChunk" in window && location.protocol !== "file:";
    let fonte = reduzir && S.pelicula ? { total: 1, pegar: () => null, pedir() {} }
      : temCodec ? criarPelicula(S.pelicula, () => { fonte = criarQuadros(S.frames); })
      : criarQuadros(S.frames);

    /*  Modo ligero: si la computadora no alcanza a descomprimir 1080p o a pintar a tiempo, pasa sola a la película
        de 1280 y apaga los efectos que obligan a recomponer la pantalla. Se puede forzar con ?ligero en la dirección. */
    let proxima = null, ligero = false, menor = false;
    const aligerar = () => {
      if (ligero || celular || reduzir) return;
      ligero = true;
      document.documentElement.classList.add("ligero");
      // Sin tarjeta gráfica, ampliar la película de 1280 cuesta más que descomprimir la de 1920: ahí solo se quitan los efectos
      let gl = null; try { gl = document.createElement("canvas").getContext("webgl", { failIfMajorPerformanceCaveat: true }); } catch {}
      if (!gl) return;
      const soltar = gl.getExtension("WEBGL_lose_context"); if (soltar) soltar.loseContext();
      if (!fonte.fechar || !S.pelicula.leve) return;
      menor = true;
      const nova = criarPelicula(S.pelicula, () => { if (proxima === nova) proxima = null; else if (fonte === nova) fonte = criarQuadros(S.frames); }, true);
      if (fonte.pegar(0)) proxima = nova;
      else { fonte.fechar(); fonte = nova; } // todavía no había bajado nada: no se descargan las dos
    };
    let lentos = 0, medidos = 0;
    const vigiar = (dt, andando) => {
      if (ligero) return;
      if (fonte.demora && fonte.demora() > 90) return aligerar(); // menos de ~90 cuadros por segundo: en un giro rápido no alcanza
      if (!andando || dt > 250) return;
      medidos++; if (dt > 25) lentos++;
      if (medidos >= 90) { if (lentos > (SAFARI ? 11 : 22)) aligerar(); medidos = lentos = 0; }
    };
    const red = navigator.connection; // con internet lento conviene empezar ya con la de 1280, que pesa la mitad
    if (/[?&]ligero\b/.test(location.search) || (red && (red.saveData || red.downlink < 3))) aligerar();

    const maisProximo = (i) => {
      for (let d = 0; d < fonte.total; d++) {
        const q = fonte.pegar(i - d) || fonte.pegar(i + d);
        if (q) return q;
      }
      return null;
    };

    function desenhar(img) {
      const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      const cw = canvas.width, ch = canvas.height;
      const escala = Math.max(cw / iw, ch / ih); // "cubierta"
      const w = iw * escala, h = ih * escala;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, (cw - w) / 2, (ch - h) / 2, w, h);
      desenhado = img;
    }

    // El recorrido se divide en: película + tramo final (data-extra, en vh).
    // Se mide una sola vez (y al cambiar de tamaño), no en cada cuadro.
    const extraVh = parseFloat(cine.dataset.extra || 0);
    const alturaVh = parseFloat(getComputedStyle(cine).getPropertyValue("--altura")) || 400;
    let topoCine = 0, curso = 1, extra = 0;
    const ajustar = () => {
      const H = cine.offsetHeight;
      topoCine = cine.getBoundingClientRect().top + scrollY;
      extra = (H * extraVh) / alturaVh;
      curso = H - palco.offsetHeight - extra;
      let dpr = Math.min(window.devicePixelRatio || 1, 2);
      // Con la película de 1280 el lienzo mide lo mismo que ella; la pantalla la amplía
      if (SAFARI && !celular) dpr = Math.min(dpr, 1920 / Math.max(canvas.clientWidth, (canvas.clientHeight * 16) / 9)); // un lienzo mayor que la película solo le suma trabajo
      if (menor) dpr = Math.min(dpr, 1280 / Math.max(canvas.clientWidth, (canvas.clientHeight * 16) / 9));
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (w === canvas.width && h === canvas.height) return; // la barra del navegador en el celular no obliga a redibujar
      canvas.width = w; canvas.height = h;
      const q = maisProximo(Math.round(atual * (fonte.total - 1))) || (capa.complete && capa.naturalWidth ? capa : null);
      if (q) desenhar(q);
    };
    /*  Ritmo de la película: [recorrido en vh, punto de la película]. Los tramos lentos (llegada a la ciudad y avance
        por la oficina) piden menos scroll. No frenar más la entrada por el vidrio (.34–.45): tiene pocos cuadros
        y con más recorrido se ve a saltos; si falta tiempo para leer, ampliar data-de / data-ate del texto.
        Si cambia el total (440), ajustar --altura en index.html: 100 + total + data-extra. */
    const RITMO = [[0, 0], [88, .24], [133, .34], [190, .45], [345, .84], [440, 1]];
    const curva = (() => { // interpolación cúbica monótona: cambia de velocidad sin escalones
      const n = RITMO.length, X = RITMO.map((r) => r[0] / RITMO[n - 1][0]), Y = RITMO.map((r) => r[1]);
      const d = X.slice(1).map((x, i) => (Y[i + 1] - Y[i]) / (x - X[i]));
      const t = X.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : 2 / (1 / d[i - 1] + 1 / d[i])));
      return (x) => {
        if (x <= 0) return 0; if (x >= 1) return 1;
        let i = 0; while (x > X[i + 1]) i++;
        const h = X[i + 1] - X[i], u = (x - X[i]) / h, v = 1 - u;
        return Y[i] * v * v * (1 + 2 * u) + Y[i + 1] * u * u * (3 - 2 * u) + h * u * v * (t[i] * v - t[i + 1] * u);
      };
    })();
    const progresso = (y) => curva((y - topoCine) / (curso || 1));
    const progressoExtra = (y = scrollY) => (extra ? Math.min(1, Math.max(0, (y - topoCine - curso) / extra)) : 0);
    const revelar = criarRevela();


    /*  Tramo final, en un solo movimiento: la escena se aleja, resulta estar en la pantalla de una laptop,
        y en ese mismo alejamiento la pantalla pasa al video y queda como reproductor. */
    function criarRevela() {
      const rv = cine.querySelector(".revela");
      if (!rv) return null;
      const note = rv.querySelector(".note"), cena = rv.querySelector(".note-cena"),
        vidro = rv.querySelector(".note-vidro"), previa = rv.querySelector(".note-previa"), filme = rv.querySelector(".note-video"),
        cabeca = cine.querySelector(".revela-cabeca"), ui = cine.querySelector(".revela-ui"),
        play = cine.querySelector(".revela-play"), vinheta = cine.querySelector(".cine-vinheta");
      const clamp = (x) => Math.min(1, Math.max(0, x));
      const suave = (t) => t * t * (3 - 2 * t);
      const faixa = (p, a, b) => suave(clamp((p - a) / (b - a)));
      // Último cuadro de la película, en la mejor resolución disponible (en el celular se necesita el cuadro completo, no el recorte)
      const ultimo = (S.frames.desktopHD && innerWidth > 1000 ? S.frames.desktopHD : S.frames.desktop).replace("{n}", String(S.frames.total).padStart(4, "0"));
      let pedida = false, ws = 0, hs = 0, ultimoP = -1, emVideo = false, altoCabeca = 0, topoCabeca = 0, E, cabe = false;

      function medir() {
        const vw = innerWidth, vh = palco.offsetHeight; // el alto de la escena no cambia cuando se esconde la barra del navegador
        ws = Math.max(vw, (vh * 16) / 9); hs = (ws * 9) / 16;   // pantalla que cubre la vista, igual que el lienzo
        note.style.setProperty("--u", ws / 100 + "px");
        altoCabeca = cabeca.offsetHeight; topoCabeca = cabeca.offsetTop;
        // Medidas fijas de la pantalla final: se calculan aquí y no en cada cuadro
        E = etapas();
        const w = E.c.w, h = (w * 9) / 16;
        Object.assign(ui.style, { left: E.c.x - w / 2 + "px", top: E.c.y - h / 2 + "px", width: w + "px", height: h + "px", borderRadius: (0.45 * w) / 100 + "px" });
        cabe = E.c.y - h / 2 - 14 > topoCabeca + altoCabeca; // el título va encima de la laptop solo si cabe (celular y tableta en vertical)
        ultimoP = -1;
      }
      // Rectángulos (centro y ancho de la pantalla) en cada etapa
      function etapas() {
        const vw = innerWidth, vh = palco.offsetHeight, cel = vw <= 640;
        const sw = cel ? vw * 0.92 : Math.min(vw * 0.8, ((vh - 240) * 16) / 9);
        return {
          a: { w: ws, x: vw / 2, y: vh / 2 },
          // Si en celular cambia .92 o .44, ajustar también el margen de #about en estilo.css
          c: { w: sw, x: vw / 2, y: vh * (cel ? 0.44 : 0.535) },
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
        note.style.setProperty("--luz", on ? 1 : 0);
        if (on) {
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
        if (pedida && previa.preload === "none") { previa.preload = "auto"; previa.load(); previa.play().catch(() => {}); } // ya en marcha antes del alejamiento: arrancarlo a mitad de camino lo frena
        const pronta = cena.complete && cena.naturalWidth;
        const ativo = p > 0.0005 && pronta;
        rv.classList.toggle("on", !!ativo);
        if (!ativo) {
          if (ultimoP === -2) return;
          ultimoP = -2;
          if (vinheta) vinheta.style.opacity = "";
          cabeca.style.opacity = 0; ui.classList.remove("pronta"); estadoVideo(false);
          return;
        }
        if (Math.abs(p - ultimoP) < 0.00005) return;
        ultimoP = p;
        // 0.00–0.64 se aleja (todo era una pantalla); a los 0.28 ya se ve el marco y entra el video · 0.64–1 reproductor quieto
        const t1 = faixa(p, 0, 0.64);
        aplicarRet(mistura(E.a, E.c, t1));
        vidro.style.opacity = clamp(t1 * 3).toFixed(3);
        if (vinheta) vinheta.style.opacity = (1 - clamp(t1 * 2.5)).toFixed(3);
        estadoVideo(p >= 0.28);
        ui.classList.toggle("pronta", p >= 0.6);
        cabeca.style.opacity = cabe ? faixa(p, 0.36, 0.58).toFixed(3) : 0;
      };
    }

    let ultimoM = -1, ocultos = false;
    const atualizarMomentos = (p, ocultar) => {
      if (p === ultimoM && ocultar === ocultos) return;
      ultimoM = p; ocultos = ocultar;
      for (const m of momentos) {
        const on = !ocultar && p >= m.de && (p < m.ate || (m.ate >= 1 && p >= 1));
        if (on !== m.ativo) { m.ativo = on; m.el.classList.toggle("ativo", on); }
        if (on && m.anel) m.anel.style.setProperty("--giro", (p * 1900).toFixed(1) + "deg"); // contorno que gira con el desplazamiento
      }
      cine.classList.toggle("andou", p > 0.02);
    };

    /*  La rueda de un mouse avanza a golpes de ~100 px con pausas entre giro y giro: con el suavizado del trackpad la
        película frenaba y arrancaba cada vez. Con rueda se filtra dos veces, para que la velocidad no tenga escalones. */
    let rueda = false;
    addEventListener("wheel", (e) => {
      const golpe = Math.abs(e.wheelDeltaY || 0);
      if (e.deltaMode === 1) rueda = true; // Firefox, por líneas
      else if (e.deltaY) rueda = golpe >= 120 && golpe % 120 === 0 && Math.abs(e.deltaY) >= 40 && golpe !== Math.abs(e.deltaY) * 3;
    }, { passive: true });

    let antes = 0, rodando = false, yMeio = 0, ySuave = 0; // posición del scroll ya suavizada; de ella salen la película y el tramo final

    /*  Con rueda de mouse clásica (Windows sobre todo) la apertura pedía unos 50 golpes de rueda hasta el video.
        Dentro de la apertura cada golpe avanza RUEDA_X veces más; trackpad, celular y teclado no cambian.
        El escuchador que frena el scroll nativo solo existe mientras la apertura está en pantalla (fuera de ella
        haría más lento el scroll de todo el sitio). */
    const RUEDA_X = 2.4, fimCine = () => topoCine + curso + extra;
    const acelerar = (e) => {
      if (!rueda || e.ctrlKey || e.deltaMode === 2 || !e.deltaY) return;
      const y = scrollY, fim = fimCine(), d = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      if (y < topoCine - 2 || y >= fim - 1) return; // ya fuera de la apertura: scroll normal
      e.preventDefault();
      scrollTo({ top: Math.max(0, Math.min(fim, y + d * RUEDA_X)), behavior: "instant" });
    };

    /*  "Skip intro": durante toda la apertura lleva de un salto al video (final de la apertura), con un fundido a negro. */
    const pular = cine.querySelector(".cine-pular"), negro = cine.querySelector(".cine-negro");
    if (pular) pular.addEventListener("click", () => {
      const ir = () => {
        const fim = fimCine(); scrollTo({ top: fim, behavior: "instant" }); yMeio = ySuave = fim;
        const play = cine.querySelector(".revela-play"); if (play) play.focus({ preventScroll: true });
      };
      if (reduzir || !negro) return ir();
      negro.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-in", fill: "forwards" }).finished.then(() => {
        ir(); setTimeout(() => negro.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 520, easing: "ease-out", fill: "forwards" }), 120);
      });
    });
    const quadro = (t) => {
      if (!rodando) return;
      // Suavizado según el tiempo real: se siente igual a 60, 120 o 30 imágenes por segundo
      const real = t - antes || 16.7, dt = Math.min(64, real); antes = t;
      const k = 1 - Math.exp(-dt / (rueda ? 150 : 110));
      yMeio = rueda ? yMeio + (scrollY - yMeio) * k : scrollY;
      const dif = yMeio - ySuave;
      ySuave = Math.abs(scrollY - ySuave) < 0.5 ? scrollY : ySuave + dif * k;
      atual = progresso(ySuave);
      const i = Math.round(atual * (fonte.total - 1));
      vigiar(real, Math.abs(dif) > 2);
      if (proxima) { // la ligera toma el relevo cuando ya tiene el cuadro de este momento
        proxima.pedir(i, Math.sign(dif));
        if (proxima.pegar(i)) { const vieja = fonte; fonte = proxima; proxima = null; vieja.fechar && vieja.fechar(); ajustar(); }
      }
      fonte.pedir(i, Math.sign(dif));
      const q = maisProximo(i);
      if (q && q !== desenhado) desenhar(q);
      if (revelar) {
        atualX = progressoExtra(ySuave);
        revelar(atualX, atual > 0.9);
        cine.classList.toggle("revelando", atualX > 0.004);
      }
      atualizarMomentos(atual, !!revelar && atualX > 0.004);
      requestAnimationFrame(quadro);
    };

    addEventListener("resize", ajustar);
    ajustar();
    if (reduzir) {
      atualizarMomentos(0, false);
      if (revelar) { const r0 = () => revelar(progressoExtra(), true); addEventListener("scroll", r0, { passive: true }); r0(); }
    } else {
      // El ciclo solo trabaja mientras la apertura está en pantalla
      new IntersectionObserver(([e]) => {
        cine.classList.toggle("a-la-vista", e.isIntersecting);
        document.documentElement.classList.toggle("en-apertura", e.isIntersecting);
        if (e.isIntersecting && !rodando) { rodando = true; antes = 0; requestAnimationFrame(quadro); }
        else if (!e.isIntersecting) rodando = false;
        if (e.isIntersecting) addEventListener("wheel", acelerar, { passive: false }); else removeEventListener("wheel", acelerar);
      }).observe(cine);
    }
  }

  /*  ── Parallax leve en las artes ────────────────────────────────────────────  */
  const artes = reduzir ? [] : [...document.querySelectorAll(".arte")];
  if (artes.length) {
    const mover = () => {
      for (const a of artes) {
        const r = a.parentElement.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) continue;
        let c = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
        // En una sección muy alta el desplazamiento sacaba el borde difuminado de la imagen y se veía un corte recto
        if (a.classList.contains("arte--historias")) c = Math.max(-1, Math.min(1, c));
        a.style.transform = `translate3d(0, ${(c * -60).toFixed(1)}px, 0) scale(1.08)`;
      }
    };
    let pedidoArte = false;
    addEventListener("scroll", () => { if (!pedidoArte) { pedidoArte = true; requestAnimationFrame(() => { pedidoArte = false; mover(); }); } }, { passive: true });
    mover();
  }

  /*  ── Fondo con parallax (90 days): la foto sube un 19 % de la pantalla mientras pasa toda la sección ── */
  if (!reduzir) document.querySelectorAll("[data-fondo]").forEach((f) => {
    const img = f.querySelector("img"); let vivo = false, pos = -1;
    const ciclo = () => {
      if (!vivo) return;
      const r = f.getBoundingClientRect(), p = Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight + r.height)));
      pos = pos < 0 ? p : pos + (p - pos) * .16; // suavizado: con rueda de mouse no avanza a golpes
      img.style.transform = `translate3d(0, ${(-pos * innerHeight * .19).toFixed(1)}px, 0) scale(${(1.1 - pos * .1).toFixed(4)})`;
      requestAnimationFrame(ciclo);
    };
    new IntersectionObserver(([e]) => { const v = e.isIntersecting; if (v && !vivo) { vivo = true; pos = -1; requestAnimationFrame(ciclo); } vivo = v; }).observe(f);
  });

  /*  ── Topo, revelar y año ────────────────────────────────────────────────  */
  const topo = document.querySelector(".topo");
  const aoRolar = () => {
    topo && topo.classList.toggle("rolou", scrollY > 40);
  };
  addEventListener("scroll", aoRolar, { passive: true });
  aoRolar();

  /*  ── Menú del celular ──────────────────────────────────────────────────  */
  const menuBotao = document.querySelector(".menu-botao");
  if (menuBotao) {
    const abrirMenu = (v) => { topo.classList.toggle("menu-aberto", v); menuBotao.setAttribute("aria-expanded", v); menuBotao.setAttribute("aria-label", v ? "Close menu" : "Open menu"); };
    menuBotao.addEventListener("click", () => abrirMenu(!topo.classList.contains("menu-aberto")));
    document.addEventListener("click", (e) => { if (!menuBotao.contains(e.target)) abrirMenu(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && topo.classList.contains("menu-aberto")) { abrirMenu(false); menuBotao.focus(); } });
  }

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
  // La entrada arranca cuando el elemento ya se asoma (12% de la pantalla), para que se vea completa
  const mostrar = (el) => {
    if (el.classList.contains("visto")) return;
    el.classList.add("visto");
    el.querySelectorAll("[data-contar]").forEach(contar);
    setTimeout(() => { if (el.matches(".surgir, .marco")) el.classList.add("feito"); (el.classList.contains("marco") ? el.firstElementChild : el).classList.remove("cerca"); }, 1700);
    io.unobserve(el);
  };
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) mostrar(e.target); }), { threshold: 0, rootMargin: "0px 0px -12% 0px" });
  // Al final de la página no queda más scroll: lo que siga asomado abajo entra igual
  const alFondo = () => {
    if (scrollY + innerHeight < document.documentElement.scrollHeight - 60) return;
    document.querySelectorAll(".surgir:not(.visto), .titulo:not(.visto), .etiqueta:not(.visto), .marco:not(.visto)").forEach((el) => { if (el.getBoundingClientRect().top < innerHeight + 60) mostrar(el); });
  };
  addEventListener("scroll", alFondo, { passive: true }); addEventListener("load", alFondo);
  // Un poco antes de entrar, el navegador ya lo deja dibujado en su propia capa
  const ioCerca = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    const el = e.target;
    if (!el.classList.contains("visto")) (el.classList.contains("marco") ? el.firstElementChild : el).classList.add("cerca");
    ioCerca.unobserve(el);
  }), { rootMargin: "0px 0px 60% 0px" });
  document.querySelectorAll(".revelar, .surgir, .titulo, .etiqueta, .marco").forEach((el) => { io.observe(el); if (!reduzir && !el.classList.contains("etiqueta")) ioCerca.observe(el); });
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

  /*  ── Dudas y respuestas: cada pregunta abre la historia de un agente ─────
      Avanza sola (la barra de la pregunta muestra cuánto falta). Se detiene al pasar el cursor
      y, en cuanto la persona elige una duda, deja de avanzar. */
  const duvidas = document.querySelector(".duvidas");
  if (duvidas) {
    const lista = duvidas.querySelector(".duvidas-lista"), palcoD = duvidas.querySelector(".duvidas-palco");
    const botoes = [...lista.children], telas = [...palcoD.children], DUR = 8000;
    let atualD = 0, tempo = 0, antes = 0, solo = !reduzir, dentro = false, visivel = false;
    const abrirD = (k) => {
      atualD = (k + botoes.length) % botoes.length; tempo = 0;
      botoes.forEach((b, n) => {
        const on = n === atualD;
        b.classList.toggle("ativa", on); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; b.style.setProperty("--t", 0);
        telas[n].classList.toggle("ativa", on);
      });
      const b = botoes[atualD]; // en el celular la lista es horizontal: se centra la elegida sin mover la página
      if (lista.scrollWidth > lista.clientWidth + 4) lista.scrollTo({ left: b.offsetLeft - (lista.clientWidth - b.offsetWidth) / 2, behavior: reduzir ? "auto" : "smooth" });
    };
    const escolher = (k) => { solo = false; duvidas.classList.add("manual"); abrirD(k); };
    botoes.forEach((b, k) => b.addEventListener("click", () => escolher(k)));
    lista.addEventListener("keydown", (e) => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (d) { e.preventDefault(); escolher(atualD + d); botoes[atualD].focus({ preventScroll: true }); }
    });
    duvidas.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") dentro = true; });
    duvidas.addEventListener("pointerleave", () => (dentro = false));
    let xd = null;
    palcoD.addEventListener("touchstart", (e) => { xd = e.touches[0].clientX; }, { passive: true });
    palcoD.addEventListener("touchend", (e) => { if (xd === null) return; const d = e.changedTouches[0].clientX - xd; xd = null; if (Math.abs(d) > 45) escolher(atualD + (d < 0 ? 1 : -1)); });
    const cicloD = (t) => {
      if (!visivel || !solo) return;
      const dt = Math.min(100, t - (antes || t)); antes = t;
      if (!dentro && !duvidas.querySelector(":focus-visible")) {
        tempo += dt;
        if (tempo >= DUR) abrirD(atualD + 1); else botoes[atualD].style.setProperty("--t", (tempo / DUR).toFixed(3));
      }
      requestAnimationFrame(cicloD);
    };
    new IntersectionObserver(([e]) => { const v = e.isIntersecting; if (v && !visivel) { visivel = true; antes = 0; requestAnimationFrame(cicloD); } visivel = v; }, { threshold: 0.25 }).observe(duvidas);
    duvidas.classList.add("pronto");
    abrirD(0);
  }

  /*  ── Carrusel de videos de agentes ──────────────────────────────────── */
  const vPalco = document.querySelector(".videos-palco");
  if (vPalco) {
    const cards = [...vPalco.querySelectorAll(".video-card")];
    const pontos = document.querySelector(".videos-pontos");
    const N = cards.length;
    let atualV = Math.max(0, cards.findIndex((c) => c.hasAttribute("data-inicial")));
    cards.forEach((c, k) => {
      const p = document.createElement("button");
      p.type = "button"; p.setAttribute("aria-label", `Show the ${c.dataset.nome} story`);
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
    /*  Pasa solo a la siguiente tarjeta cada 4 segundos. Nunca reproduce: eso lo decide la persona con el play.
        Solo espera mientras un video suena, la sección no se ve, hay un arrastre en curso o alguien lo maneja con el teclado. */
    const PAUSA = 4000;
    let relogio, retido = false, vVisivel = false, tecla = -1e9;
    const armar = (espera) => {
      clearTimeout(relogio);
      if (reduzir || retido || !vVisivel || document.hidden) return;
      relogio = setTimeout(() => { if (x0 !== null || performance.now() - tecla < 8000) return armar(); ir(atualV + 1); }, espera > 0 ? espera : PAUSA);
    };
    const ir = (k) => { atualV = (k + N) % N; retido = false; pausarTodos(null); posicionar(); armar(); };
    document.querySelectorAll(".videos-seta").forEach((b) => b.addEventListener("click", () => ir(atualV + +b.dataset.dir)));
    cards.forEach((c, k) => {
      const v = c.querySelector("video"), barraV = c.querySelector(".video-barra i");
      const alternar = () => { if (v.paused) { pausarTodos(c); v.play().catch(() => {}); } else v.pause(); };
      c.addEventListener("click", (ev) => { if (arrastou) return; if (!c.classList.contains("centro")) return ir(k); alternar(); });
      v.addEventListener("play", () => { c.classList.add("tocando", "iniciado"); retido = true; clearTimeout(relogio); });
      v.addEventListener("pause", () => { c.classList.remove("tocando"); retido = cards.some((o) => !o.querySelector("video").paused); armar(); });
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
    addEventListener("pointercancel", () => { x0 = null; arrastou = false; }); // en celular, bajar la página con el dedo encima termina así
    vPalco.closest(".videos").addEventListener("keydown", () => (tecla = performance.now()));
    vPalco.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight") ir(atualV + 1);
      if (e.key === "ArrowLeft") ir(atualV - 1);
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); cards[atualV].click(); }
    });
    // Si la sección sale de pantalla, el video se pausa
    new IntersectionObserver(([e]) => { vVisivel = e.isIntersecting; if (!vVisivel) pausarTodos(null); armar(1800); }, { threshold: 0.15 }).observe(vPalco);
    document.addEventListener("visibilitychange", () => armar());
    posicionar();
  }

  /*  ── Cinta de citas sin corte ───────────────────────────────────────────  */
  const trilho = document.querySelector(".faixa-trilho");
  if (trilho) [...trilho.children].forEach((p) => { const c = p.cloneNode(true); c.setAttribute("aria-hidden", "true"); trilho.append(c); });

  /*  ── Mapa de oficinas y buscador por código postal ─────────────────────
      Para agregar o quitar una oficina basta con editar su <article> en index.html y en locations.html (data-lat / data-lng). */
  const mapa = document.querySelector(".mapa");
  if (mapa) {
    const svg = mapa.querySelector(".mapa-svg"), g = svg.querySelector("g"), pinos = mapa.querySelector(".mapa-pinos");
    const volta = mapa.querySelector(".mapa-volta"), lista = document.querySelector(".escritorios");
    const form = document.querySelector(".cep"), campo = form.querySelector("input"), msg = form.querySelector(".cep-msg"), gps = form.querySelector(".cep-gps");
    const abas = [...document.querySelectorAll(".aba[data-estado]")];
    const carrossel = matchMedia("(max-width: 980px)");
    const NS = "http://www.w3.org/2000/svg";
    const NOMES = { TX: "Texas", UT: "Utah", OK: "Oklahoma" };
    const ROTULO = { TX: [30, -99.7], UT: [35.6, -111.6], OK: [37.3, -97.6] }; // dónde va el nombre de cada estado
    let rota, estado = "all", aberta = null, voce = null, mapaPronto = false;

    // Proyección Albers (la misma de los contornos)
    const rad = Math.PI / 180, s0 = Math.sin(29.5 * rad), n = (s0 + Math.sin(45.5 * rad)) / 2, c = 1 + s0 * (2 * n - s0), r0 = Math.sqrt(c) / n;
    const cru = (lng, lat) => { const r = Math.sqrt(c - 2 * n * Math.sin(lat * rad)) / n; return [r * Math.sin(n * lng * rad), r0 - r * Math.cos(n * lng * rad)]; };
    const centro = cru(-0.6, 38.7);
    const projetar = (lat, lng) => { const [x, y] = cru(lng + 96, lat); return [487.5 + 1300 * (x - centro[0]), 305 - 1300 * (y - centro[1])]; };
    const milhas = (a, b) => {
      const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
      return 7917.5 * Math.asin(Math.sqrt(h));
    };

    const criar = (classe, tag = "button") => { const e = document.createElement(tag); e.className = classe; if (tag === "button") e.type = "button"; pinos.append(e); return e; };
    const oficinas = [...lista.children].map((el) => {
      const o = { el, nome: el.dataset.nome, estado: el.dataset.estado, lat: +el.dataset.lat, lng: +el.dataset.lng, botao: el.querySelector(".escritorio-nome") };
      o.p = projetar(o.lat, o.lng);
      o.pino = criar("pino" + (el.dataset.lado === "alto" ? " pino--alto" : ""));
      o.pino.innerHTML = "<i></i><span></span>";
      o.pino.lastChild.textContent = o.nome.split(",")[0];
      o.pino.setAttribute("aria-label", o.nome);
      o.pino.addEventListener("click", () => abrir(o));
      o.botao.addEventListener("click", () => (aberta === o && !carrossel.matches ? fechar() : abrir(o)));
      const realcar = (v) => { o.pino.classList.toggle("realce", v); el.classList.toggle("realce", v); };
      for (const e of [el, o.pino]) { e.addEventListener("pointerenter", () => realcar(true)); e.addEventListener("pointerleave", () => realcar(false)); }
      return o;
    });
    const estados = Object.keys(NOMES).map((e) => {
      const qtd = oficinas.filter((o) => o.estado === e).length;
      const chip = criar("mapa-estado");
      chip.innerHTML = `<b>${NOMES[e]}</b><span>${qtd} ${qtd === 1 ? "office" : "offices"}</span>`;
      chip.hidden = !qtd;
      chip.addEventListener("click", () => filtrarEstado(e));
      return { e, chip, p: projetar(...ROTULO[e]) };
    });
    const eu = criar("pino-voce", "span"); eu.innerHTML = "<i></i><span>You</span>"; eu.hidden = true;

    /*  Cámara: x, y = centro; k = acercamiento */
    let W = 1, H = 1, kBase = 1, cam = { x: 487.5, y: 305, k: 1 }, anim;
    const pintar = () => {
      g.setAttribute("transform", `translate(${(W / 2 - cam.x * cam.k).toFixed(2)} ${(H / 2 - cam.y * cam.k).toFixed(2)}) scale(${cam.k.toFixed(4)})`);
      const por = (el, p) => { el.style.transform = `translate3d(${((p[0] - cam.x) * cam.k + W / 2).toFixed(1)}px, ${((p[1] - cam.y) * cam.k + H / 2).toFixed(1)}px, 0)`; };
      oficinas.forEach((o) => {
        por(o.pino, o.p);
        const x = (o.p[0] - cam.x) * cam.k + W / 2; // el nombre cambia de lado si se saldría del mapa
        o.pino.classList.toggle("pino--esq", x > W - o.larg || (o.el.dataset.lado === "esq" && x > o.larg));
      });
      estados.forEach((e) => por(e.chip, e.p)); if (voce && voce.p) por(eu, voce.p);
      const z = cam.k / kBase;
      mapa.classList.toggle("longe", z < 1.5);
      const perto = Math.min(1, Math.max(0, (z - 1.2) / 2.2));
      g.style.setProperty("--perto", perto.toFixed(3));
      if (rota) rota.setAttribute("stroke-width", (2.2 / cam.k).toFixed(4));
    };
    const enquadrar = (pontos, minimo, folga) => {
      const xs = pontos.map((p) => p[0]), ys = pontos.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const k = Math.min((W - 2 * Math.min(folga, W * .3)) / Math.max(x1 - x0, .01), (H - 2 * Math.min(folga, H * .24)) / Math.max(y1 - y0, .01), W / minimo);
      return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.max(k, kBase) };
    };
    const geral = () => ({ x: 487.5, y: 300, k: kBase });
    const destino = () => {
      if (voce && voce.p && aberta) return enquadrar([voce.p, aberta.p], 34, 120);
      if (aberta) return enquadrar([aberta.p], 46, 0);
      if (estado !== "all") return enquadrar(oficinas.filter((o) => o.estado === estado).map((o) => o.p), 70, 130);
      return geral();
    };
    // Vuelo suave: se aleja, viaja y se acerca (van Wijk y Nuij)
    const voar = () => {
      cancelAnimationFrame(anim);
      const A = { ...cam }, B = destino(); volta.hidden = B.k < kBase * 1.3;
      if (reduzir || !mapaPronto) { cam = B; return pintar(); }
      const w0 = W / A.k, w1 = W / B.k, dx = B.x - A.x, dy = B.y - A.y, d2 = dx * dx + dy * dy, d = Math.sqrt(d2), R = 1.3, R2 = R * R;
      let S, em;
      if (d < 1e-3) { S = Math.log(w1 / w0) / R; em = (s) => [0, w0 * Math.exp(R * s)]; }
      else {
        const b0 = (w1 * w1 - w0 * w0 + R2 * R2 * d2) / (2 * w0 * R2 * d), b1 = (w1 * w1 - w0 * w0 - R2 * R2 * d2) / (2 * w1 * R2 * d);
        const q0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), q1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
        S = (q1 - q0) / R;
        em = (s) => [(w0 / (R2 * d)) * (Math.cosh(q0) * Math.tanh(R * s + q0) - Math.sinh(q0)), (w0 * Math.cosh(q0)) / Math.cosh(R * s + q0)];
      }
      const dur = Math.min(1700, Math.max(500, Math.abs(S) * 620)); let t0;
      const passo = (t) => {
        t0 ??= t;
        const u = Math.min(1, (t - t0) / dur), e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        if (u === 1) cam = B; else { const [f, w] = em(e * S); cam = { x: A.x + dx * f, y: A.y + dy * f, k: W / w }; }
        pintar();
        if (u < 1) anim = requestAnimationFrame(passo);
      };
      anim = requestAnimationFrame(passo);
    };
    const medir = () => {
      const w = mapa.clientWidth, h = mapa.clientHeight;
      if (!w || (w === W && h === H)) return;
      oficinas.forEach((o) => (o.larg = o.pino.lastChild.offsetWidth + 22)); // lo que ocupa cada nombre
      W = w; H = h; kBase = Math.min(W / 975, H / 600); cancelAnimationFrame(anim); cam = destino(); pintar();
    };
    new ResizeObserver(medir).observe(mapa);

    let rolando = 0; // el carrusel lo mueve el código, no el dedo
    const marcar = (o) => {
      aberta = o;
      oficinas.forEach((x) => {
        x.el.classList.toggle("aberta", x === o); x.pino.classList.toggle("ativo", x === o); x.botao.setAttribute("aria-expanded", x === o);
      });
      if (o && carrossel.matches) { rolando = Date.now(); lista.scrollTo({ left: o.el.offsetLeft - lista.offsetLeft - 2, behavior: reduzir ? "auto" : "smooth" }); }
    };
    const tracar = () => {
      if (!rota) return;
      rota.classList.remove("on");
      if (!voce || !voce.p || !aberta) return;
      const [a, b] = [voce.p, aberta.p], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      rota.setAttribute("d", `M${a} Q${(a[0] + b[0]) / 2} ${(a[1] + b[1]) / 2 - d * .22} ${b}`);
      void rota.getBoundingClientRect(); rota.classList.add("on");
    };
    const abrir = (o) => { if (estado !== "all" && estado !== o.estado) aplicarFiltro("all"); marcar(o); tracar(); voar(); };
    const fechar = () => { marcar(null); tracar(); voar(); };
    const aplicarFiltro = (e) => {
      estado = e;
      abas.forEach((b) => { const on = b.dataset.estado === e; b.classList.toggle("ativa", on); b.setAttribute("aria-selected", on); });
      let j = 0;
      oficinas.forEach((o) => {
        const mostra = e === "all" || o.estado === e;
        o.el.classList.toggle("oculto", !mostra); o.el.classList.remove("filtrado");
        if (mostra) { void o.el.offsetWidth; o.el.style.setProperty("--j", j++); o.el.classList.add("filtrado"); }
      });
      mapa.dataset.estado = e;
    };
    const filtrarEstado = (e) => { aplicarFiltro(e); marcar(null); tracar(); if (carrossel.matches) { rolando = Date.now(); lista.scrollTo({ left: 0 }); } voar(); };
    abas.forEach((b) => b.addEventListener("click", () => filtrarEstado(b.dataset.estado)));
    volta.addEventListener("click", () => filtrarEstado("all"));

    // En el celular, deslizar las tarjetas mueve el mapa
    let espera;
    lista.addEventListener("scroll", () => {
      if (!carrossel.matches) return;
      clearTimeout(espera);
      espera = setTimeout(() => {
        if (Date.now() - rolando < 900) return;
        const avanco = lista.scrollLeft / Math.max(1, lista.scrollWidth - lista.clientWidth); // así también se alcanzan la primera y la última
        const meio = lista.getBoundingClientRect().left + avanco * lista.clientWidth;
        const o = oficinas.filter((x) => x.el.offsetWidth).sort((a, b) => dist(a) - dist(b))[0];
        function dist(x) { const r = x.el.getBoundingClientRect(); return Math.max(0, r.left - meio, meio - r.right); }
        if (o && o !== aberta) { aberta = o; oficinas.forEach((x) => { x.el.classList.toggle("aberta", x === o); x.pino.classList.toggle("ativo", x === o); }); tracar(); voar(); }
      }, 140);
    }, { passive: true });

    /*  Buscador */
    let zips;
    const carregarZips = () => zips ||= fetch("assets/mapa/zips.bin").then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then((buf) => {
      const N = new DataView(buf).getUint32(0, true), d = new Uint16Array(buf, 4, N), la = new Uint16Array(buf, 4 + 2 * N, N), lo = new Uint16Array(buf, 4 + 4 * N, N);
      const num = new Uint32Array(N); let a = 0; for (let i = 0; i < N; i++) num[i] = a += d[i];
      return { num, em: (i) => ({ lat: 17 + (la[i] / 65535) * 55, lng: -180 + (lo[i] / 65535) * 116 }) };
    }).catch((e) => { zips = null; throw e; });
    const buscarZip = async (texto) => {
      const { num, em } = await carregarZips(), z = +texto;
      let a = 0, b = num.length; while (a < b) { const m = (a + b) >> 1; num[m] < z ? (a = m + 1) : (b = m); }
      if (num[a] === z) return em(a);
      // Códigos sin zona propia (apartados postales): el más próximo con el mismo prefijo
      const viz = [a - 1, a].filter((i) => num[i] !== undefined && Math.floor(num[i] / 100) === Math.floor(z / 100) && Math.abs(num[i] - z) < 60).sort((x, y) => Math.abs(num[x] - z) - Math.abs(num[y] - z));
      return viz.length ? em(viz[0]) : null;
    };
    const texto = (m) => (m < 1.5 ? "about a mile" : `about ${Math.round(m).toLocaleString("en-US")} miles`);
    const avisar = (html, erro) => { msg.innerHTML = html; form.classList.toggle("erro", !!erro); campo.setAttribute("aria-invalid", !!erro); };
    const localizar = (pos) => {
      const p = projetar(pos.lat, pos.lng);
      voce = { ...pos, p: pos.lat > 24 && pos.lat < 50 && pos.lng > -125 && pos.lng < -66 ? p : null }; // fuera del mapa: solo la distancia
      eu.hidden = !voce.p;
      oficinas.forEach((o) => { o.mi = milhas(voce, o); o.el.querySelector(".escritorio-milhas").textContent = `${Math.max(1, Math.round(o.mi)).toLocaleString("en-US")} mi`; });
      oficinas.sort((a, b) => a.mi - b.mi).forEach((o) => lista.append(o.el));
      const o = oficinas[0];
      aplicarFiltro("all"); marcar(o); tracar(); voar();
      avisar(`<b>${o.nome}</b> is your closest office, ${texto(o.mi)} away.`);
      if (carrossel.matches) { campo.blur(); mapa.scrollIntoView({ block: "center", behavior: reduzir ? "auto" : "smooth" }); }
    };
    let ultimaBusca = "";
    const buscar = async () => {
      const v = campo.value;
      if (!/^\d{5}$/.test(v)) return avisar("Enter a 5-digit ZIP code.", true);
      ultimaBusca = v;
      try {
        const pos = await buscarZip(v);
        if (campo.value !== v) return;
        pos ? localizar(pos) : avisar("We couldn't find that ZIP code. Check the digits and try again.", true);
      } catch { avisar("The search didn't load. Check your connection and try again.", true); }
    };
    campo.addEventListener("focus", () => carregarZips().catch(() => {}), { once: true });
    campo.addEventListener("input", () => {
      campo.value = campo.value.replace(/\D/g, "").slice(0, 5);
      if (form.classList.contains("erro")) avisar("");
      if (campo.value.length === 5 && campo.value !== ultimaBusca) buscar();
    });
    form.addEventListener("submit", (e) => { e.preventDefault(); buscar(); });
    if (!("geolocation" in navigator)) gps.hidden = true;
    const gpsTexto = gps.querySelector("span"), gpsFim = () => { gps.disabled = false; gps.classList.remove("buscando"); gpsTexto.textContent = "Use my current location"; };
    gps.addEventListener("click", () => {
      gps.disabled = true; gps.classList.add("buscando"); gpsTexto.textContent = "Finding your location…"; avisar("");
      navigator.geolocation.getCurrentPosition(
        (r) => { gpsFim(); campo.value = ultimaBusca = ""; localizar({ lat: r.coords.latitude, lng: r.coords.longitude }); },
        (e) => { gpsFim(); avisar(e.code === 1 ? "Location access is turned off for this site. Allow it in your browser settings, or enter your ZIP code." : "We couldn't get your location. Enter your ZIP code instead.", true); },
        { timeout: 12000, maximumAge: 600000 });
    });

    /*  Globo terráqueo: con el scroll gira hasta Estados Unidos, se acerca y deja el mapa plano.
        Termina exactamente sobre los contornos del SVG, así el relevo no se nota. */
    const oficinasEl = document.querySelector(".oficinas"), trilho = document.querySelector(".globo-trilho");
    const lona = document.querySelector(".globo"), cursoEl = document.querySelector(".globo-curso");
    let globo = null, usado = false; // usado: la persona ya tocó el mapa y no se vuelve a cerrar
    const criarGlobo = (dados) => {
      const ctx = lona.getContext("2d");
      // En el celular se dibuja más liviano: menos píxeles y sin los puntos que no se alcanzan a distinguir
      const tactil = matchMedia("(pointer: coarse)").matches, MINIMO = tactil ? .6 : .3;
      let nitidez = tactil ? 1.5 : 2, detalle = MINIMO;
      const LON = -96.6, LAT = 38.7;
      const ler = (r, q) => {
        const N = r.length / 2, v = new Float32Array(N * 3), a = new Float32Array(N * 2); let x = 0, y = 0;
        for (let i = 0; i < N; i++) {
          x += r[2 * i]; y += r[2 * i + 1];
          const lo = (x / q) * rad, la = (y / q) * rad;
          v[3 * i] = Math.cos(la) * Math.sin(lo); v[3 * i + 1] = Math.sin(la); v[3 * i + 2] = Math.cos(la) * Math.cos(lo);
          plano(x / q, y / q, a, 2 * i);
        }
        return { N, v, a };
      };
      // Albers en unidades de radio, con Estados Unidos en el centro
      const plano = (lng, lat, o, k) => { const d = ((lng + 96 + 540) % 360) - 180, [px, py] = cru(d, lat); o[k] = px - centro[0]; o[k + 1] = -(py - centro[1]); };
      const terra = dados.terra.map((r) => ler(r, 10));
      const nossos = [], outros = [];
      for (const e in dados.estados) for (const r of dados.estados[e]) (NOMES[e] ? nossos : outros).push(ler(r, 50));
      const linhas = [];
      for (let lo = -180; lo < 180; lo += 15) { const r = []; for (let la = -80; la <= 80; la += 4) r.push([lo, la]); linhas.push(r); }
      for (let la = -75; la <= 75; la += 15) { const r = []; for (let lo = -180; lo <= 180; lo += 4) r.push([lo, la]); linhas.push(r); }
      const grade = linhas.map((r) => { let x = 0, y = 0; return ler(r.flatMap(([a, b]) => { const d = [a - x, b - y]; x = a; y = b; return d; }), 1); });
      const focos = oficinas.map((o) => ler([o.lng, o.lat], 1));
      let M, m = 0, R = 1, cx = 0, cy = 0, w = 0, hh = 0, dpr = 1, fim = null, kf = 1;
      const s = new Float32Array(3);
      const girar = (lon, lat) => {
        const a = lon * rad, b = lat * rad, sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b);
        M = [ca, 0, -sa, -sb * sa, cb, -sb * ca, cb * sa, sb, cb * ca];
      };
      const ponto = (f, i) => {
        const x = f.v[3 * i], y = f.v[3 * i + 1], z = f.v[3 * i + 2];
        let X = M[0] * x + M[2] * z, Y = M[3] * x + M[4] * y + M[5] * z; const Z = M[6] * x + M[7] * y + M[8] * z;
        if (Z < 0) { // del otro lado: se apoya en el borde del globo
          const q = Math.hypot(X, Y) || 1; X /= q; Y /= q;
          s[0] = cx + R * X; s[1] = cy - R * Y; s[2] = -1; return;
        }
        s[0] = cx + R * (X + (f.a[2 * i] - X) * m); s[1] = cy + R * (-Y + (f.a[2 * i + 1] + Y) * m); s[2] = Z;
      };
      let buf = new Float32Array(8192);
      const formas = (L, minimo = detalle) => {
        ctx.beginPath();
        for (const f of L) {
          let visivel = false; for (let i = 0; i < f.N && !visivel; i += 3) visivel = M[6] * f.v[3 * i] + M[7] * f.v[3 * i + 1] + M[8] * f.v[3 * i + 2] > 0;
          if (!visivel) continue;
          let ant = null, k = 0, ux = 0, uy = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
          const por = (x, y) => {
            if (k + 2 > buf.length) { const maior = new Float32Array(buf.length * 2); maior.set(buf); buf = maior; }
            buf[k++] = ux = x; buf[k++] = uy = y;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          };
          for (let i = 0; i < f.N; i++) {
            ponto(f, i);
            const ang = s[2] < 0 ? Math.atan2(s[1] - cy, s[0] - cx) : null;
            if (k && ang === null && ant === null && Math.abs(s[0] - ux) + Math.abs(s[1] - uy) < minimo) continue;
            if (ang !== null && ant !== null) { // por detrás se avanza siguiendo el borde, nunca cruzando el globo
              let d = ang - ant; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
              for (let j = 1, n2 = Math.ceil(Math.abs(d) / .12); j < n2; j++) por(cx + R * Math.cos(ant + (d * j) / n2), cy + R * Math.sin(ant + (d * j) / n2));
            }
            por(s[0], s[1]);
            ant = ang;
          }
          if (x1 < -3 || x0 > w + 3 || y1 < -3 || y0 > hh + 3) continue; // quedó fuera de la pantalla
          ctx.moveTo(buf[0], buf[1]); for (let i = 2; i < k; i += 2) ctx.lineTo(buf[i], buf[i + 1]);
          ctx.closePath();
        }
      };
      /*  Alto de la pantalla. En el celular la barra de direcciones se esconde al deslizar y cambia innerHeight
          a mitad de la animación: se usa el alto mayor (100lvh), que no se mueve, y solo se vuelve a medir si cambia el ancho. */
      let alto = innerHeight, anchoMedido = 0, topoFixo = 0;
      const medirTela = () => {
        const ancho = document.documentElement.clientWidth;
        topoFixo = parseFloat(getComputedStyle(oficinasEl).top) || 0;
        if (!tactil) { alto = innerHeight; return; }
        if (ancho === anchoMedido) return;
        anchoMedido = ancho;
        const regla = document.createElement("div"); regla.style.cssText = "position:fixed;top:0;width:0;height:100lvh;visibility:hidden";
        document.body.append(regla); alto = Math.max(innerHeight, regla.offsetHeight); regla.remove();
      };
      const medirGlobo = () => {
        medirTela();
        w = document.documentElement.clientWidth; hh = Math.max(480, alto - (topoFixo || 110) + 20); // empieza 20 px más arriba que el bloque
        dpr = Math.min(devicePixelRatio || 1, nitidez);
        const W2 = Math.round(w * dpr), H2 = Math.round(hh * dpr);
        if (lona.width !== W2 || lona.height !== H2) { lona.width = W2; lona.height = H2; lona.style.width = w + "px"; lona.style.height = hh + "px"; }
        const a = oficinasEl.getBoundingClientRect(), b = mapa.getBoundingClientRect();
        lona.style.left = -a.left + "px";
        kf = kBase; fim = { x: b.left + W / 2, y: b.top - a.top + 20 + H / 2 + 5 * kf };
      };
      const suave = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
      const cubre = (f) => Math.hypot(Math.max(cx, w - cx), Math.max(cy, hh - cy)) < R * f; // el planeta llena la pantalla
      // La corteza: océano, meridianos y los demás países
      const corteza = () => {
        let gr = ctx.createRadialGradient(cx - R * .34, cy - R * .4, R * .08, cx, cy, R);
        gr.addColorStop(0, "#15357f"); gr.addColorStop(.5, "#0a1b47"); gr.addColorStop(1, "#040a1d");
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = "rgb(120 190 255 / .8)"; ctx.stroke();
        // Nada se asoma fuera del planeta: el recorte solo hace falta mientras se aplana y todavía se ve el borde
        const recorte = m > 0 && !cubre(1); ctx.save(); if (recorte) ctx.clip();
        ctx.beginPath();
        for (const f of grade) { let dentro = false; for (let i = 0; i < f.N; i++) { ponto(f, i); if (s[2] < 0) { dentro = false; continue; } dentro ? ctx.lineTo(s[0], s[1]) : ctx.moveTo(s[0], s[1]); dentro = true; } }
        ctx.lineWidth = .8; ctx.strokeStyle = "rgb(130 180 255 / .16)"; ctx.stroke();
        formas(terra, tactil ? 1.2 : MINIMO); ctx.fillStyle = "rgb(60 112 226 / .42)"; ctx.fill(); ctx.lineWidth = .9; ctx.strokeStyle = "rgb(132 182 255 / .6)"; ctx.stroke();
        ctx.restore();
      };
      const desenhar = (p, antes) => {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, hh);
        // Un solo acercamiento continuo: gira hasta Estados Unidos, llega, y el resto del mundo se desvanece
        const giro = suave(p / .5), zoom = suave(p / .82), ida = suave((p - .3) / .52), resto = 1 - suave((p - .56) / .28);
        const R0 = Math.min(w * .4, hh * .37), R1 = 1300 * kf;
        R = R0 * Math.pow(R1 / R0, zoom); m = suave((p - .44) / .38); // m: la curvatura se aplana sin que se note
        cx = w / 2 + (fim.x - w / 2) * ida; cy = hh * .5 + (fim.y - hh * .5) * ida;
        girar(LON + (1 - giro) * 78 + (1 - antes) * 46, LAT - (1 - giro) * 22);
        if (resto > 0) {
          ctx.globalAlpha = resto;
          if (!cubre(.86)) {
          const gr = ctx.createRadialGradient(cx, cy, R * .86, cx, cy, R * 1.26);
          gr.addColorStop(0, "rgb(52 120 255 / 0)"); gr.addColorStop(.34, "rgb(60 130 255 / .42)"); gr.addColorStop(.55, "rgb(40 100 240 / .15)"); gr.addColorStop(1, "rgb(30 80 220 / 0)");
          ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, cy, R * 1.26, 0, 7); ctx.fill();
          }
          corteza();
        }
        const us = suave((p - .1) / .28);
        detalle = tactil ? 1.3 - .7 * suave((p - .6) / .25) : MINIMO; // contornos completos justo al llegar al mapa
        ctx.globalAlpha = us; ctx.lineJoin = "round";
        if (us > .004) { formas(outros); ctx.fillStyle = "rgb(120 150 255 / .05)"; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = `rgb(160 185 255 / ${(.17 + .25 * resto).toFixed(3)})`; ctx.stroke(); }
        ctx.globalAlpha = Math.max(us, .75);
        formas(nossos); ctx.fillStyle = "rgb(52 104 232 / .34)"; ctx.fill(); ctx.lineWidth = 1.4; ctx.strokeStyle = "#5f9bff"; ctx.stroke();
        ctx.globalAlpha = 1 - suave((p - .86) / .12);
        for (const f of focos) { ponto(f, 0); if (s[2] < 0) continue; ctx.fillStyle = "rgb(32 197 232 / .28)"; ctx.beginPath(); ctx.arc(s[0], s[1], 8, 0, 7); ctx.fill(); ctx.fillStyle = "#b9f1fc"; ctx.beginPath(); ctx.arc(s[0], s[1], 2.6, 0, 7); ctx.fill(); }
        ctx.globalAlpha = 1;
      };
      // Posición en el recorrido: 0 = recién fijado, 1 = mapa listo
      let p = -1, ult = -9, antesT = 0, vivo = false;
      const alvo = () => {
        const r = trilho.getBoundingClientRect(), topo = topoFixo;
        return { p: Math.min(1, Math.max(0, (topo - r.top) / (cursoEl.offsetHeight || 1))), antes: Math.min(1, Math.max(0, 1 - (r.top - topo) / alto)) };
      };
      /*  Si el celular no alcanza a seguir el ritmo, se baja la resolución del globo una sola vez.
          Se compara con su propio ritmo en reposo: en ahorro de batería todo va a 30 por segundo y eso no es lentitud. */
      let reposo = [], carga = [], dibujo = false;
      const vigilar = (dt) => {
        if (!tactil || nitidez < 1.5) return;
        const L = dibujo ? carga : reposo; L.push(dt); if (L.length > 14) L.shift();
        if (carga.length < 14 || reposo.length < 5) return;
        const medio = (v) => [...v].sort((a, b) => a - b)[v.length >> 1], total = carga.reduce((a, b) => a + b, 0) / 14;
        if (total > Math.max(22, medio(reposo) * 1.4)) { nitidez = 1.1; medirGlobo(); ult = -9; }
      };
      const ciclo = (t) => {
        if (!vivo) return;
        const bruto = t - antesT, dt = Math.min(64, bruto || 16.7); if (antesT && bruto < 250) vigilar(bruto); antesT = t; dibujo = false;
        const q = alvo(), a = usado ? 1 : q.p;
        p = p < 0 ? a : Math.abs(a - p) < .0005 ? a : p + (a - p) * (1 - Math.exp(-dt / 95));
        const chave = p + q.antes;
        if (chave !== ult) {
          ult = chave;
          const troca = suave((p - .86) / .12);
          oficinasEl.classList.toggle("abriu", p > .85);
          svg.style.opacity = troca.toFixed(3); lona.style.opacity = (1 - suave((p - .93) / .07)).toFixed(3);
          lona.style.visibility = p >= 1 ? "hidden" : "visible";
          if (p < 1) { desenhar(p, q.antes); dibujo = true; }
        }
        requestAnimationFrame(ciclo);
      };
      medirGlobo();
      addEventListener("resize", () => { if (tactil && document.documentElement.clientWidth === anchoMedido) return; medirGlobo(); ult = -9; });
      new ResizeObserver(() => { medirGlobo(); ult = -9; }).observe(mapa);
      new IntersectionObserver(([e]) => { document.documentElement.classList.toggle("en-globo", e.isIntersecting); if (e.isIntersecting && !vivo) { vivo = true; antesT = 0; medirGlobo(); requestAnimationFrame(ciclo); } else if (!e.isIntersecting) vivo = false; }).observe(trilho);
      // Con el teclado se llega directo al buscador, sin recorrer la animación
      oficinasEl.addEventListener("focusin", () => { usado = true; });
      oficinasEl.addEventListener("click", () => { usado = true; });
    };
    if (!reduzir && trilho) trilho.classList.add("com-globo"); else oficinasEl.classList.add("abriu");
    const semGlobo = () => { trilho.classList.remove("com-globo"); oficinasEl.classList.add("abriu"); svg.style.opacity = ""; };

    // Los contornos se descargan al acercarse a la sección
    const desenharMapa = async () => {
      const r = await fetch("assets/mapa/mapa.json?v=2"); if (!r.ok) throw new Error("mapa " + r.status);
      const m = await r.json();
      const via = (d, classe) => { const p = document.createElementNS(NS, "path"); p.setAttribute("d", d); p.setAttribute("class", classe); g.append(p); return p; };
      via(m.resto, "m-resto");
      for (const e in m.nossos) {
        const p = via(m.nossos[e], "m-nosso"); p.dataset.e = e;
        p.addEventListener("click", () => { if (estado !== e || aberta) filtrarEstado(e); });
      }
      via(m.condados, "m-condados");
      rota = via("M0 0", "m-rota"); rota.setAttribute("pathLength", 1);
      medir(); pintar(); tracar(); mapaPronto = true; mapa.classList.add("pronto");
      if (trilho.classList.contains("com-globo")) {
        try { const g2 = await fetch("assets/mapa/globo.json?v=2"); if (!g2.ok) throw 0; criarGlobo(await g2.json()); } catch (e) { semGlobo(); }
      }
    };
    let tentativas = 0;
    const tentar = () => desenharMapa().catch(() => { if (++tentativas < 4) setTimeout(tentar, 700 * tentativas); else semGlobo(); });
    new IntersectionObserver((es, ob) => { if (es.some((e) => e.isIntersecting)) { ob.disconnect(); tentar(); } }, { rootMargin: "1600px" }).observe(mapa);
    new IntersectionObserver(([e]) => mapa.classList.toggle("a-la-vista", e.isIntersecting)).observe(mapa);
  }

  /*  ── "Apply for this location": elige la oficina en el formulario ──────  */
  document.querySelectorAll("[data-escritorio]").forEach((b) => b.addEventListener("click", () => {
    const sel = document.getElementById("f-local");
    if (!sel) return void (location.href = "apply.html?office=" + encodeURIComponent(b.dataset.escritorio)); // página sin formulario
    sel.value = b.dataset.escritorio;
    document.getElementById("contact").scrollIntoView({ behavior: reduzir ? "auto" : "smooth" });
    setTimeout(() => document.getElementById("f-nome")?.focus({ preventScroll: true }), 900);
  }));

  const pedida = new URLSearchParams(location.search).get("office"), selLocal = document.getElementById("f-local");
  if (pedida && selLocal) { const o = [...selLocal.options].find((x) => x.text === pedida); if (o) { o.selected = true; selLocal.closest(".campo").classList.add("elegida"); } }

  /*  ── Preguntas frecuentes ──────────────────────────────────────────────  */
  document.querySelectorAll(".faq-q").forEach((q) => q.addEventListener("click", () => {
    const item = q.closest(".faq-item"), abrir = !item.classList.contains("aberto");
    document.querySelectorAll(".faq-item.aberto").forEach((o) => { o.classList.remove("aberto"); o.querySelector(".faq-q").setAttribute("aria-expanded", "false"); });
    item.classList.toggle("aberto", abrir); q.setAttribute("aria-expanded", abrir);
  }));

  /*  ── Envío de formularios al correo de config.js (FormSubmit, o Web3Forms si hay clave) ── */
  const validar = (form) => {
    let primeiro = null;
    form.querySelectorAll("[required]").forEach((c) => {
      const v = c.value.trim();
      const ok = c.type === "email" ? /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) : c.type === "tel" ? v.replace(/\D/g, "").length >= 10 : v.length > 1;
      c.closest(".campo").classList.toggle("erro", !ok); c.setAttribute("aria-invalid", !ok);
      if (!ok && !primeiro) primeiro = c;
    });
    if (primeiro) primeiro.focus();
    return !primeiro;
  };
  /*  FormSubmit a veces tarda 20-30 s en contestar (medido el 2026-12-22, sobre todo en el permiso previo que pide el
      navegador para un envío en JSON). Por eso: 1) se manda como formulario simple, sin ese permiso previo; 2) con
      keepalive, así el envío termina aunque la persona cierre la página; 3) si a los ESPERA ms no hay respuesta, se da
      por enviado ("pendiente") y la pantalla sigue; el envío continúa por detrás. */
  const ESPERA = 8000;
  const enviarCorreo = (dados, assunto) => {
    let envio;
    if (S.contato.web3formsChave) {
      envio = fetch("https://api.web3forms.com/submit", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ access_key: S.contato.web3formsChave, subject: assunto, from_name: S.nome, ...dados }) });
    } else {
      envio = fetch(`https://formsubmit.co/ajax/${encodeURIComponent(S.contato.email)}`, { method: "POST", keepalive: true, headers: { Accept: "application/json" },
        body: new URLSearchParams({ _subject: assunto, _template: "table", _captcha: "false", ...dados }) });
    }
    const resposta = envio.then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.success === false || j.success === "false") throw new Error(j.message || r.status);
      return "ok";
    });
    resposta.catch((e) => console.warn("Form submission failed:", e));
    return Promise.race([resposta, new Promise((ok) => setTimeout(() => ok("pendiente"), ESPERA))]);
  };

  /*  ── Apply: 1) datos de la persona  2) cuatro preguntas  3) resultado. Todo en el mismo recuadro.
      La solicitud se envía al terminar las preguntas, con el resultado del test. Si es "perfect fit",
      la persona ve las felicitaciones y api/confirmacion le manda un correo automático. ── */
  const aplicar = document.getElementById("aplicar"), palco = document.getElementById("quiz-palco");
  if (aplicar && palco && S.contato) {
    const perguntas = [
      { q: "Which would you choose?", o: [["An income with no limit that grows with my results", 2], ["A fixed paycheck that stays the same no matter how hard I work", 0], ["I'd like to learn more about how commission works", 1]] },
      { q: "How much would you like to earn per month in commissions?", o: [["$4,000 – $7,000", 2], ["$7,000 – $10,000", 2], ["$10,000+", 2]] },
      { q: "How do you handle hearing “No” in sales?", o: [["It motivates me to find the next “Yes”", 2], ["It's part of the job, I move on quickly", 1], ["I'm still learning to handle it", 1]] },
      { q: "What's your ideal work environment?", o: [["Working from the office daily with a high-energy team", 2], ["A mix of office and field work with face-to-face interactions", 2], ["100% remote work from home", -10]] },
    ];
    const TOTAL = perguntas.length + 1; // datos + preguntas
    const passoTxt = document.getElementById("quiz-passo"), pctTxt = document.getElementById("quiz-pct"), barraQ = document.getElementById("quiz-barra");
    const status = aplicar.querySelector(".form-status");
    let i = 0, pontos = 0, respostas = [], dados = null;
    const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const icone = (d) => `<span class="icone"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg></span>`;
    const trocar = (html) => {
      palco.querySelectorAll(".quiz-tela:not(.sai)").forEach((velha) => { // también la pantalla de "Sending…", aunque dure poco
        if (reduzir) return velha.remove();
        velha.classList.add("sai"); setTimeout(() => velha.remove(), 340);
      });
      const nova = document.createElement("div"); nova.className = "quiz-tela"; nova.innerHTML = html;
      palco.append(nova);
      return nova;
    };
    const passo = (n, txt) => { // n: pasos ya hechos
      passoTxt.textContent = txt || `Step ${n + 1} of ${TOTAL}`;
      const p = Math.round((n / TOTAL) * 100); pctTxt.textContent = `${p}% completed`; barraQ.style.setProperty("--p", p + "%");
    };
    passo(0);
    aplicar.querySelectorAll("[required]").forEach((c) => c.addEventListener("input", () => c.closest(".campo").classList.remove("erro")));

    // Paso 1: datos
    aplicar.addEventListener("submit", (ev) => {
      ev.preventDefault();
      if (aplicar.elements._honey.value) return; // robot
      if (!validar(aplicar)) { status.textContent = "Please fill in all the fields."; status.className = "form-status campo--inteiro falha"; return; }
      dados = Object.fromEntries(new FormData(aplicar)); delete dados._honey;
      Object.keys(dados).forEach((k) => (dados[k] = dados[k].trim()));
      mostrar();
      palco.closest(".quiz").scrollIntoView({ block: "nearest", behavior: reduzir ? "auto" : "smooth" });
    });

    // Paso 2: preguntas
    const mostrar = () => {
      passo(i + 1, `Question ${i + 1} of ${perguntas.length} · Step ${i + 2} of ${TOTAL}`);
      const P = perguntas[i];
      const tela = trocar(`<h3>${P.q}</h3><div class="quiz-opcoes">${P.o.map((o, k) => `<button class="quiz-op" type="button" data-k="${k}"><b>${"ABC"[k]}</b>${o[0]}</button>`).join("")}</div>`);
      tela.querySelector(".quiz-op").focus({ preventScroll: true });
      tela.querySelectorAll(".quiz-op").forEach((b) => b.addEventListener("click", () => {
        if (tela.dataset.feito) return; tela.dataset.feito = 1;
        b.classList.add("escolhida");
        const o = P.o[+b.dataset.k]; pontos += o[1]; respostas.push(`${P.q} ${o[0]}`);
        setTimeout(() => { i++; i < perguntas.length ? mostrar() : enviar(); }, reduzir ? 0 : 420);
      }));
    };

    // Paso 3: se envía la solicitud y se muestra el resultado
    const enviar = async () => {
      passo(TOTAL, "Sending your application");
      const apto = pontos >= 4, remoto = pontos < 0;
      const resultado = apto ? "Perfect fit" : remoto ? "Not a fit: wants 100% remote" : "Possible fit";
      trocar(`<div class="quiz-resultado"><span class="quiz-enviando" aria-hidden="true"></span><h3>Sending your application…</h3></div>`);
      const nome = dados.name.split(/\s+/)[0];
      try {
        await enviarCorreo({ ...dados, fit_result: `${resultado} (score ${pontos})`, fit_answers: respostas.join(" | ") }, `${aplicar.dataset.assunto} · ${resultado}`);
      } catch (e) {
        console.warn("Application failed:", e);
        passo(TOTAL - 1, "Something went wrong");
        const t = trocar(`<div class="quiz-resultado">${icone("M12 8v5M12 16.5v.5M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z")}<h3>We couldn't send it</h3><p>Please check your connection and try again. If it keeps failing, write to <a href="mailto:${S.contato.email}">${S.contato.email}</a>.</p><div class="quiz-acoes"><button class="botao botao--brilho" type="button">Try again</button></div></div>`);
        t.querySelector("button").addEventListener("click", enviar);
        return;
      }
      // correo automático a quien salió "perfect fit"; la frase de confirmación solo aparece si de verdad salió
      let confirmado = false;
      if (apto) {
        const tope = new AbortController(); setTimeout(() => tope.abort(), 8000);
        confirmado = await fetch("api/confirmacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: dados.name, email: dados.email, office: dados.office }), signal: tope.signal })
          .then((x) => x.ok).catch(() => false);
      }
      passo(TOTAL, "Application sent");
      const r = apto
        ? { t: `Congratulations, ${esc(nome)}!`, p: `You're a great fit for our team. Someone from ABC Farigua Region will contact you very soon.${confirmado ? ` We've also sent a confirmation to <b>${esc(dados.email)}</b>.` : ""}`, d: "M5 12.5l4.2 4.2L19 7", c: "quiz-resultado--festa" }
        : remoto
        ? { t: "This isn't a remote position", p: "Thank you for applying. This role requires in-person collaboration and office presence every day, so a 100% remote job isn't something we can offer.", d: "M12 8v5M12 16.5v.5M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" }
        : { t: `Thank you, ${esc(nome)}!`, p: "We received your application. Sales isn't for everyone, but if you're ready to grow and challenge yourself, our recruiting team will review your answers and reach out if it's a match.", d: "M4 19.5h16M6 16l4-4.5 3 3 5.5-6.5" };
      const t = trocar(`<div class="quiz-resultado ${r.c || ""}">${icone(r.d)}<h3 tabindex="-1">${r.t}</h3><p>${r.p}</p><div class="quiz-acoes"><a class="link-seta" href="./">Back to home</a></div></div>`);
      t.querySelector("h3").focus({ preventScroll: true });
    };
  }

  /*  ── Proof You Can: reproductor, capítulos y lista de episodios ─────────  */
  const ep = document.getElementById("ep");
  if (ep && window.EPISODIOS) {
    const el = (tag, classe, txt) => { const e = document.createElement(tag); if (classe) e.className = classe; if (txt) e.textContent = txt; if (tag === "button") e.type = "button"; return e; };
    const capa = (id) => `https://i.ytimg.com/vi/${id}/maxresdefault.jpg`;
    const relog = (t) => { const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = String(t % 60).padStart(2, "0"); return h ? `${h}:${String(m).padStart(2, "0")}:${x}` : `${m}:${x}`; };
    const data = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
    const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z"/></svg>';
    let eps = window.EPISODIOS.slice().sort((a, b) => b.n - a.n), atualE = eps[0], tocando = false;

    const tela = el("div", "ep-tela"), texto = el("div", "ep-texto"), caps = el("div", "caixa ep-caps"), outros = el("div", "ep-lista");
    const principal = el("div", "ep-principal"); principal.append(tela, caps, texto);
    ep.replaceChildren(principal, el("h3", "ep-rotulo", "All episodes"), outros);

    const tocar = (seg = 0) => {
      tocando = true;
      const f = el("iframe"); // el video de YouTube solo se carga cuando la persona da play
      f.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(atualE.id)}?autoplay=1&rel=0&playsinline=1&start=${seg}`;
      f.title = atualE.titulo; f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.referrerPolicy = "strict-origin-when-cross-origin";
      tela.replaceChildren(f);
    };
    const mostrarEp = () => {
      tocando = false;
      const b = el("button", "ep-capa"), i = el("img"), p = el("span", "ep-play");
      b.setAttribute("aria-label", `Play episode ${atualE.n}: ${atualE.titulo}`);
      i.src = capa(atualE.id); i.alt = ""; i.width = 1280; i.height = 720; p.innerHTML = PLAY;
      b.append(i, p); b.addEventListener("click", () => tocar()); tela.replaceChildren(b);

      const meta = [`Episode ${atualE.n}`, data(atualE.data), atualE.duracao].filter(Boolean).join(" · ");
      texto.replaceChildren(el("span", "ep-meta", meta), el("h3", "", atualE.titulo), ...atualE.resumo.map((r) => el("p", "", r)));
      if (atualE.convidado) texto.append(el("p", "ep-convidado", "Guest: " + atualE.convidado));

      const ol = el("ol");
      atualE.capitulos.forEach(([seg, nome]) => {
        const li = el("li"), c = el("button"); c.append(el("b", "", relog(seg)), el("span", "", nome));
        c.addEventListener("click", () => {
          tocar(seg); ol.querySelectorAll(".ativo").forEach((x) => x.classList.remove("ativo")); c.classList.add("ativo");
          if (tela.getBoundingClientRect().top < 90) tela.scrollIntoView({ block: "center", behavior: reduzir ? "auto" : "smooth" });
        });
        li.append(c); ol.append(li);
      });
      caps.hidden = !atualE.capitulos.length;
      caps.replaceChildren(el("h3", "", "Jump to a chapter"), ol);
      [...outros.children].forEach((c) => { const on = c.dataset.id === atualE.id; c.classList.toggle("ativo", on); c.setAttribute("aria-pressed", on); });
    };
    const listar = () => outros.replaceChildren(...eps.map((e) => {
      const c = el("button", "ep-item"), q = el("span", "ep-mini"), i = el("img"); c.dataset.id = e.id;
      i.src = `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`; i.alt = ""; i.loading = "lazy"; i.width = 320; i.height = 180;
      q.append(i); if (e.duracao) q.append(el("em", "", e.duracao));
      c.append(q, el("span", "ep-meta", `Episode ${e.n}`), el("strong", "", e.titulo));
      c.addEventListener("click", () => { atualE = e; mostrarEp(); tela.scrollIntoView({ block: "center", behavior: reduzir ? "auto" : "smooth" }); });
      return c;
    }));
    const pedido = location.hash.match(/^#ep-(\d+)$/), alvoE = pedido && eps.find((e) => e.n === +pedido[1]);
    if (alvoE) atualE = alvoE;
    listar(); mostrarEp();
    if (alvoE) document.getElementById("episodes").scrollIntoView();

    // En Vercel se piden los episodios nuevos al canal; en otros servidores queda la lista de episodios.js
    if (S.podcast && S.podcast.api && !/^(localhost|127\.|.*\.github\.io$)/.test(location.hostname)) {
      fetch(S.podcast.api).then((r) => (r.ok ? r.json() : [])).then((novos) => {
        if (!Array.isArray(novos) || !novos.length) return;
        const porN = new Map(eps.map((e) => [e.n, e]));
        novos.forEach((e) => { const v = porN.get(e.n); porN.set(e.n, v ? { ...v, ...e, duracao: e.duracao || (v.id === e.id ? v.duracao : "") } : e); });
        const eraUltimo = atualE === eps[0] && !alvoE;
        eps = [...porN.values()].sort((a, b) => b.n - a.n);
        atualE = eraUltimo && !tocando ? eps[0] : eps.find((e) => e.n === atualE.n);
        listar(); if (!tocando) mostrarEp(); else [...outros.children].forEach((c) => c.classList.toggle("ativo", c.dataset.id === atualE.id));
      }).catch(() => {});
    }
  }

  /*  ── Formulario de Contact → correo electrónico ──────────────────────────  */
  const form = document.querySelector(".form:not(.form--aplicar)");
  if (form && S.contato) {
    const status = form.querySelector(".form-status");
    const botao = form.querySelector("button[type=submit]");
    const avisar = (txt, tipo) => { status.textContent = txt; status.className = `form-status campo--inteiro ${tipo || ""}`; };
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (form.elements._honey.value) return; // robot
      if (!validar(form)) return avisar("Please check the highlighted fields.", "falha");
      const dados = Object.fromEntries(new FormData(form));
      delete dados._honey;
      if (!dados.fit_assessment) delete dados.fit_assessment;
      botao.disabled = true;
      avisar("Sending…");
      try {
        await enviarCorreo(dados, form.dataset.assunto || S.contato.assunto || `New contact from the ${S.nome || ""} website`);
        form.reset();
        avisar("Thank you! We received your message and will be in touch soon.", "ok");
      } catch (e) {
        console.warn("Form submission failed:", e);
        avisar(`We couldn't send it right now. Please write to ${S.contato.email}.`, "falha");
      } finally {
        botao.disabled = false;
      }
    });
  }
})();
