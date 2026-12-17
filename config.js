window.SITE = {
  nome: "ABC Farigua Region",

  whatsapp: {
    numero: "10000000000", // EJEMPLO: poner aquí el número real, solo dígitos y con código de país
    mensagem: "Hi! I'd like to learn more about joining ABC Farigua Region.",
  },

  contato: {
    email: "johan@abcfariguadivision.com",
    // Optional: Web3Forms access key (https://web3forms.com). If empty, FormSubmit is used.
    web3formsChave: "",
    assunto: "New application from the ABC Farigua Region website",
  },

  // Podcast Proof You Can: api/episodes.js trae solo los episodios nuevos del canal (funciona en Vercel)
  podcast: { canal: "https://www.youtube.com/@ProofYouCanPodcast", api: "api/episodes" },

  // Respaldo para navegadores antiguos
  frames: {
    total: 240,
    desktop: "assets/frames/desktop/f_{n}.webp",     // 1920 px
    desktopHD: "assets/frames/desktop-hd/f_{n}.webp", // 2560 px, pantallas Retina
    mobile: "assets/frames/mobile/f_{n}.webp",       // recorte central 900x1200
  },

  // Apertura comprimida (se genera con fonte/pelicula/empacar.py)
  pelicula: {
    total: 332,
    desktop: "assets/pelicula/abertura-desktop-v1.bin",
    mobile: "assets/pelicula/abertura-mobile-v1.bin",
    capa: "assets/pelicula/poster-desktop.webp",
    capaMobile: "assets/pelicula/poster-mobile.webp",
  },
};
