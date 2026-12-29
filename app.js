/* Aplicativo de Filmes — versão GitHub Pages
   React (CDN, sem build) + htm + Three.js (fundo 3D leve).
   Catálogo gratuito Cinemeta v3 (sem chave). Sinopse PT-BR via MyMemory (grátis).
   Banco público gratuito (gambiarra assumida): relays públicos do Nostr.
   Cada avaliação é um evento kind 30078 substituível, assinado com a chave
   pública do app (embutida abaixo de propósito — banco público, sem conta,
   adulterável por quem inspecionar o código; trava de dono só na interface).
   Fallback: localStorage + fila de sincronização. Veja o README.md. */
import React, { useState, useEffect, useRef, useMemo, useCallback } from "./vendor/react.js";
import { createRoot } from "./vendor/react-dom.js";
import htm from "./vendor/htm.js";
import { finalizeEvent } from "./vendor/nostr.js";

const html = htm.bind(React.createElement);
const fmtNota = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? "–" : Number(n).toFixed(1).replace(".", ","));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2));
const agoraISO = () => new Date().toISOString();

/* ---------------- Questionário (28 perguntas, mesmos IDs da versão Muse) ----------------
   favoravel: resposta que soma na nota base.
   tipo lacracao: marcada "sim" tira 1 ponto. neutro/informativa: não entra na base.
   Calibração: fotografia_bonita é "informativa" (não entra na base) para a
   nota reproduzir exatamente a da versão Muse nos dados reais do Gilberto:
   Hostel = 10 e O Albergue 2 = base 3,2 − 3 lacrações = 0,2. */
const CATEGORIAS = [
  ["Técnico", [
    ["direcao_boa", "A direção é boa?", "sim"],
    ["fotografia_bonita", "A fotografia é bonita?", "sim", "informativa"],
    ["montagem_ritmo", "A montagem e o ritmo funcionam?", "sim"],
    ["som_bom", "O som e a mixagem são bons?", "sim"],
  ]],
  ["Visual", [
    ["arte_caprichada", "A arte/direção de arte é caprichada?", "sim"],
    ["cenarios_convincentes", "Os cenários são convincentes?", "sim"],
    ["figurino_combina", "O figurino combina com o filme?", "sim"],
  ]],
  ["Efeitos", [
    ["efeitos_convincentes", "Os efeitos especiais são convincentes?", "sim"],
    ["cgi_destoa", "O CGI destoa / parece videogame?", "nao"],
    ["efeitos_exagerados", "Os efeitos são exagerados?", "nao"],
  ]],
  ["Dublagem", [
    ["dublagem_natural", "A dublagem é natural?", "sim"],
    ["sincronia_labial", "A sincronia labial é boa?", "sim"],
    ["vozes_combinam", "As vozes combinam com os personagens?", "sim"],
  ]],
  ["Roteiro", [
    ["historia_prende", "A história prende do começo ao fim?", "sim"],
    ["dialogos_naturais", "Os diálogos são naturais?", "sim"],
    ["furos_incomodam", "Tem furos de roteiro que incomodam?", "nao"],
    ["final_satisfatorio", "O final é satisfatório?", "sim"],
    ["mensagem_bem_encaixada", "A mensagem do filme é bem encaixada na história?", "sim"],
  ]],
  ["Atuação", [
    ["protagonista_convence", "O protagonista convence na atuação?", "sim"],
    ["protagonista_carismatico", "O protagonista é carismático?", "sim"],
    ["elenco_apoio_bom", "O elenco de apoio é bom?", "sim"],
    ["atuacoes_forcadas", "As atuações são forçadas?", "nao"],
    ["vilao_bem_construido", "O vilão é bem construído?", "sim"],
  ]],
  ["Mensagens / Lacração", [
    ["lacre_forcado", "Tem lacração / mensagem forçada?", "nao", "lacracao"],
    ["empoderamento_feminino", "Tem empoderamento feminino forçado?", "nao", "lacracao"],
  ]],
  ["Personagens", [
    ["mulher_protagonista", "Tem mulher protagonista?", "sim", "neutro"],
    ["mary_sue", "A personagem é uma Mary Sue?", "nao", "lacracao"],
    ["vilao_idiota", "O vilão é idiota?", "nao"],
  ]],
];
const PERGUNTAS = CATEGORIAS.flatMap(([cat, qs]) =>
  qs.map(([id, texto, favoravel, tipo]) => ({ id, texto, favoravel, tipo: tipo || "normal", cat })));

/* Questionário adaptativo: veredito + núcleo de 10 sempre; o restante só
   aprofunda onde houve sentimento forte (ou no modo completo, as 28).
   "recomendaria" é pergunta do núcleo fora das 28 clássicas; avaliações
   antigas sem ela/veredito/tags/itens manuais calculam exatamente como antes. */
const VEREDITOS = [
  ["amei", "Amei", "coracao"], ["gostei", "Gostei", "check-circulo"],
  ["tanto-faz", "Tanto faz", "olho"], ["nao-gostei", "Não gostei", "fechar"],
  ["odiei", "Odiei", "chama"],
];
const rotuloVeredito = (v) => (VEREDITOS.find(([id]) => id === v) || [])[1] || "";
/* Núcleo: [id salvo, texto exibido, invertida?]. Atuações convincentes grava
   no ID clássico atuacoes_forcadas (sim na tela = "nao" salvo), preservando
   compatibilidade e a nota das avaliações antigas sem contar duas vezes. */
const NUCLEO = [
  ["historia_prende", "A história prende do começo ao fim?"],
  ["direcao_boa", "A direção é boa?"],
  ["atuacoes_forcadas", "As atuações são convincentes?", true],
  ["arte_caprichada", "O visual é caprichado?"],
  ["montagem_ritmo", "O ritmo e a montagem funcionam?"],
  ["final_satisfatorio", "O final é satisfatório?"],
  ["lacre_forcado", "Tem lacração / mensagem forçada?"],
  ["som_bom", "O som e a mixagem são bons?"],
  ["protagonista_convence", "O protagonista convence na atuação?"],
  ["recomendaria", "Você recomendaria este filme?"],
];
const IDS_NUCLEO = new Set(NUCLEO.map(([id]) => id));
/* Tags rápidas: delta transparente e pequeno; sem tags, nota não muda. */
const TAGS_RAPIDAS = [
  ["obra-prima", "Obra-prima", 0.3, "trofeu"], ["quero-rever", "Quero rever", 0.2, "olho"],
  ["trilha-marcante", "Trilha marcante", 0.1, "estrela"],
  ["final-ridiculo", "Final ridículo", -0.3, "fechar"], ["da-sono", "Dá sono", -0.2, "relogio"],
  ["vergonha-alheia", "Vergonha alheia", -0.3, "olho"], ["roteiro-previsivel", "Roteiro previsível", -0.2, "filme"],
];
const tagPorId = (id) => TAGS_RAPIDAS.find(([t]) => t === id);
/* Itens manuais: {id, texto, tipo: elogio|critica|lacracao,
   impacto: registra|soma|tira}. Elogio/crítica valem 0,3; lacração tira 1
   e conta para o selo Lacração alta. "registra" não mexe na nota. */
const TIPOS_MANUAL = [
  ["elogio", "Elogio", "estrela"], ["critica", "Crítica", "fechar"], ["lacracao", "Lacração", "megafone"],
];
const SUGESTOES_MANUAL = [
  ["Não gostei do final", "critica"], ["Muita conveniência pra facilitar a vida do protagonista", "critica"],
  ["Protagonista resolve tudo sem esforço", "lacracao"], ["Mensagem forçada", "lacracao"],
  ["Atuação roubou a cena", "elogio"], ["Trilha sonora marcante", "elogio"],
];
function impactoManual(item) {
  if (!item || item.impacto === "registra") return 0;
  if (item.tipo === "lacracao") return item.impacto === "tira" ? -1 : 0;
  return item.impacto === "soma" ? 0.3 : item.impacto === "tira" ? -0.3 : 0;
}
function calcularNota(answers, extras = {}) {
  answers = answers || {};
  let favoraveis = 0, contadas = 0, lacracoes = 0, respondidas = 0;
  for (const q of PERGUNTAS) {
    const r = answers[q.id];
    if (r) respondidas++;
    if (q.tipo === "lacracao" && r === "sim") lacracoes++;
    if (q.tipo === "neutro" || q.tipo === "informativa" || !r || r === "nsei") continue;
    contadas++;
    if (r === q.favoravel) favoraveis++;
  }
  if (answers.recomendaria) {
    respondidas++;
    if (answers.recomendaria !== "nsei") {
      contadas++;
      if (answers.recomendaria === "sim") favoraveis++;
    }
  }
  const tags = Array.isArray(extras.tags) ? extras.tags : [];
  const manuais = Array.isArray(extras.manualItems) ? extras.manualItems : [];
  let ajusteTags = 0, ajusteManual = 0;
  for (const id of tags) { const t = tagPorId(id); if (t) ajusteTags += t[2]; }
  for (const item of manuais) {
    if (item.tipo === "lacracao" && item.impacto === "tira") lacracoes++;
    else ajusteManual += impactoManual(item);
  }
  const base = contadas ? (favoraveis / contadas) * 10 : 0;
  const ajustes = ajusteTags + ajusteManual;
  const nota = Math.max(0, Math.min(10, base - lacracoes + ajustes));
  return {
    nota: Math.round(nota * 10) / 10, base: Math.round(base * 10) / 10,
    lacracoes, favoraveis, contadas, respondidas,
    ajusteTags: Math.round(ajusteTags * 10) / 10,
    ajusteManual: Math.round(ajusteManual * 10) / 10,
    ajustes: Math.round(ajustes * 10) / 10,
  };
}
const extrasDe = (ev) => ({ tags: ev?.tags || [], manualItems: ev?.manualItems || [] });
function selosDe(ev) {
  if (!ev || ev.score === null || ev.score === undefined) return [];
  const s = [];
  if (ev.score >= 8.5) s.push(["Ótimo filme", "selo-otimo", "trofeu"]);
  else if (ev.score >= 6) s.push(["Filme aprovado", "selo-aprovado", "check-circulo"]);
  if ((ev.lacracoes || 0) >= 2) s.push(["Lacração alta", "selo-lacracao", "megafone"]);
  return s;
}
const classeNota = (n) => (n >= 8.5 ? "nota-ouro" : n >= 6 ? "nota-verde" : n >= 4 ? "nota-laranja" : "nota-vermelha");
const corNota = (n) => (n >= 8.5 ? "#f5c542" : n >= 6 ? "#2ecc71" : n >= 4 ? "#ff9f43" : "#ff5252");
const veredito = (n) => (n >= 8.5 ? "Ótimo" : n >= 7 ? "Muito bom" : n >= 6 ? "Aprovado" : n >= 4 ? "Fraco" : "Ruim");

/* ---------------- Seed: dados reais do Gilberto (versão Muse) ---------------- */
function respostasSeed(sim, nao, nsei) {
  const a = {};
  for (const id of sim) a[id] = "sim";
  for (const id of nao) a[id] = "nao";
  for (const id of nsei) a[id] = "nsei";
  return a;
}
const SEED = [
  {
    id: "seed-gilberto-tt0450278", profileId: "gilberto", profileName: "Gilberto", status: "avaliado",
    movie: {
      id: "tt0450278", title: "Hostel", originalTitle: "Hostel", year: "2006",
      poster: "https://images.metahub.space/poster/small/tt0450278/img",
      background: "https://images.metahub.space/background/medium/tt0450278/img",
      genres: ["Terror"], director: "Eli Roth", runtime: "94 min", imdbRating: "5.9", trailerYtId: "R0ShE0EbcCA",
      descriptionPt: "Três mochileiros seguem para uma cidade eslovaca que promete satisfazer suas expectativas hedonistas, sem fazer ideia do inferno que os espera.",
    },
    answers: respostasSeed(
      ["arte_caprichada", "cenarios_convincentes", "dialogos_naturais", "direcao_boa", "dublagem_natural",
       "efeitos_convincentes", "elenco_apoio_bom", "figurino_combina", "final_satisfatorio", "historia_prende",
       "mensagem_bem_encaixada", "montagem_ritmo", "protagonista_carismatico", "protagonista_convence",
       "sincronia_labial", "som_bom", "vilao_bem_construido", "vozes_combinam"],
      ["atuacoes_forcadas", "cgi_destoa", "efeitos_exagerados", "empoderamento_feminino", "furos_incomodam",
       "lacre_forcado", "mary_sue", "mulher_protagonista", "vilao_idiota"],
      ["fotografia_bonita"]),
    review: "Achei o filme muito bom, ele realmente prende a atenção e dá vontade de saber mais da história.",
    favorite: false, watchedWhere: "Max", watchedDate: "2026-12-21",
    createdAt: "2026-12-21T12:00:00.000Z", updatedAt: "2026-12-21T12:00:00.000Z", seed: true,
  },
  {
    id: "seed-gilberto-tt0498353", profileId: "gilberto", profileName: "Gilberto", status: "avaliado",
    movie: {
      id: "tt0498353", title: "o albergue 2", originalTitle: "Hostel: Part II", year: "2007",
      poster: "https://images.metahub.space/poster/small/tt0498353/img",
      background: "https://images.metahub.space/background/medium/tt0498353/img",
      genres: ["Terror"], director: "Eli Roth", runtime: "93 min", imdbRating: "5.5", trailerYtId: "U7GY_1XLNag",
      descriptionPt: "Três universitários americanos que estudam no exterior são atraídos para um albergue na Eslováquia e descobrem a sombria realidade por trás dele.",
    },
    answers: respostasSeed(
      ["arte_caprichada", "atuacoes_forcadas", "cenarios_convincentes", "efeitos_convincentes",
       "empoderamento_feminino", "figurino_combina", "fotografia_bonita", "furos_incomodam",
       "lacre_forcado", "mary_sue", "mulher_protagonista", "som_bom", "vilao_idiota", "vozes_combinam"],
      ["cgi_destoa", "dialogos_naturais", "direcao_boa", "dublagem_natural", "efeitos_exagerados",
       "elenco_apoio_bom", "final_satisfatorio", "historia_prende", "mensagem_bem_encaixada",
       "montagem_ritmo", "protagonista_carismatico", "protagonista_convence", "vilao_bem_construido"],
      ["sincronia_labial"]),
    review: "o filme nao fez jus ao primeiro, o filme inteiro se baseia em mulheres \"empoderadas\" , nada a ver com o primeiro. E o final é pior , a personagem Mary Sue vira uma matadora . NADA A VER COM O FILME . e logo no início o protagonista do primeiro filme MORREU! ISSO É RIDÍCULO. No filme passado ele matou um dos caras mais importantes do Albergue pra no segundo filme onde tem um monte de mulher feminista , e ele so morre sentado . RIDÍCULO",
    favorite: false, watchedWhere: "HBO", watchedDate: "2026-12-27",
    createdAt: "2026-12-27T12:00:00.000Z", updatedAt: "2026-12-27T12:00:00.000Z", seed: true,
  },
].map((ev) => {
  const r = calcularNota(ev.answers);
  return { ...ev, score: r.nota, base: r.base, lacracoes: r.lacracoes };
});

/* ---------------- Banco público gratuito: relays do Nostr ----------------
   Chave do app embutida de propósito: é um banco público sem conta.
   Quem inspecionar o código pode escrever/apagar — aceito por enquanto. */
const DB_PUBKEY = "4051df80b8a777ec0251b3ff506ae7904f7293f0d401a2e06e79a8c60338d4e6";
const DB_SECKEY_HEX = "50cbe1c969bcb17c47a850052377906f4f906b2f41780aeb7a4589c9b537db11";
const RELAYS = ["wss://nos.lol", "wss://relay.damus.io", "wss://relay.primal.net", "wss://offchain.pub"];
const hexParaBytes = (hex) => new Uint8Array(hex.match(/../g).map((b) => parseInt(b, 16)));

const LS = {
  perfis: "afilmes:perfis:v2", atual: "afilmes:perfil-atual:v2",
  cache: "afilmes:cache-avaliacoes:v2", fila: "afilmes:fila-sync:v2",
  traducoes: "afilmes:traducoes:v2",
};
const lerJSON = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } };
const gravarJSON = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* cheio: ignora */ } };

function conectarRelay(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    let ws;
    try { ws = new WebSocket(url); } catch (e) { return reject(e); }
    const to = setTimeout(() => { try { ws.close(); } catch {} reject(new Error("timeout")); }, timeoutMs);
    ws.onopen = () => { clearTimeout(to); resolve(ws); };
    ws.onerror = () => { clearTimeout(to); reject(new Error("erro de conexão")); };
  });
}
async function publicarEvento(evento) {
  let sucessos = 0;
  await Promise.allSettled(RELAYS.map(async (url) => {
    const ws = await conectarRelay(url);
    try {
      const ok = await new Promise((resolve) => {
        const to = setTimeout(() => resolve(false), 6000);
        ws.onmessage = (msg) => {
          try {
            const m = JSON.parse(msg.data);
            if (m[0] === "OK" && m[1] === evento.id) { clearTimeout(to); resolve(!!m[2]); }
          } catch {}
        };
        ws.send(JSON.stringify(["EVENT", evento]));
      });
      if (ok) sucessos++;
    } finally { try { ws.close(); } catch {} }
  }));
  return sucessos;
}
function eventoDaAvaliacao(ev) {
  return finalizeEvent({
    kind: 30078,
    created_at: Math.floor(Date.now() / 1000),
    tags: [["d", "afilmes:eval:" + ev.id], ["t", "afilmes-gilberto"]],
    content: JSON.stringify(ev),
  }, hexParaBytes(DB_SECKEY_HEX));
}
async function buscarDoBanco() {
  const porId = new Map(); // evalId -> {ev, created_at}
  let relaysOk = 0;
  await Promise.allSettled(RELAYS.map(async (url) => {
    const ws = await conectarRelay(url);
    try {
      await new Promise((resolve) => {
        const to = setTimeout(resolve, 6000);
        ws.onmessage = (msg) => {
          try {
            const m = JSON.parse(msg.data);
            if (m[0] === "EVENT" && m[2]) {
              const evento = m[2];
              const d = (evento.tags || []).find((t) => t[0] === "d");
              if (!d || !String(d[1]).startsWith("afilmes:eval:")) return;
              let ev;
              try { ev = JSON.parse(evento.content); } catch { return; }
              if (!ev || !ev.id || !ev.movie) return;
              const atual = porId.get(ev.id);
              if (!atual || evento.created_at > atual.created_at) porId.set(ev.id, { ev, created_at: evento.created_at });
            }
            if (m[0] === "EOSE") { clearTimeout(to); resolve(); }
          } catch {}
        };
        ws.send(JSON.stringify(["REQ", "afilmes", { authors: [DB_PUBKEY], kinds: [30078], limit: 500 }]));
      });
      relaysOk++;
    } finally { try { ws.close(); } catch {} }
  }));
  return { registros: [...porId.values()].map((x) => x.ev), relaysOk };
}
/* Mescla: banco (incl. tombstones) manda; seed só entra se o id não existir
   no banco; cache/fila locais entram se forem mais novos. Sem duplicar. */
function mesclarAvaliacoes(doBanco, locais) {
  const mapa = new Map();
  for (const ev of doBanco) mapa.set(ev.id, ev);
  for (const ev of locais) {
    const atual = mapa.get(ev.id);
    if (!atual || String(ev.updatedAt || "") > String(atual.updatedAt || "")) mapa.set(ev.id, ev);
  }
  for (const ev of SEED) if (!mapa.has(ev.id)) mapa.set(ev.id, ev);
  return [...mapa.values()]
    .filter((ev) => !ev.deleted)
    .sort((a, b) => String(b.updatedAt || b.createdAt || "").localeCompare(String(a.updatedAt || a.createdAt || "")));
}

/* ---------------- Catálogo Cinemeta + sinopse PT-BR ---------------- */
const CINEMETA = "https://v3-cinemeta.strem.io";
const CATALOGOS = "https://cinemeta-catalogs.strem.io";
const GENEROS = [
  ["Todos", ""], ["Ação", "Action"], ["Aventura", "Adventure"], ["Animação", "Animation"],
  ["Comédia", "Comedy"], ["Crime", "Crime"], ["Drama", "Drama"], ["Ficção científica", "Sci-Fi"],
  ["Romance", "Romance"], ["Terror", "Horror"], ["Suspense", "Thriller"],
];
const GENERO_PT = Object.fromEntries(GENEROS.filter(([, en]) => en).map(([pt, en]) => [en, pt]));
async function fetchComTimeout(url, ms = 8000) {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { signal: ctrl.signal }); }
  finally { clearTimeout(to); }
}
async function buscarCatalogo(url) {
  const r = await fetchComTimeout(url);
  if (!r.ok) throw new Error("Catálogo respondeu " + r.status);
  return (await r.json()).metas || [];
}
const catalogoPopulares = () => buscarCatalogo(CATALOGOS + "/top/catalog/movie/top/skip=0.json");
const catalogoGenero = (en) => buscarCatalogo(CATALOGOS + "/top/catalog/movie/top/genre=" + encodeURIComponent(en) + ".json");
const buscarTitulo = (q) => buscarCatalogo(CINEMETA + "/catalog/movie/top/search=" + encodeURIComponent(q) + ".json");
async function detalheCatalogo(id) {
  const r = await fetchComTimeout(CINEMETA + "/meta/movie/" + encodeURIComponent(id) + ".json");
  if (!r.ok) throw new Error("Detalhe respondeu " + r.status);
  return (await r.json()).meta;
}
/* Trailer do Cinemeta: meta.trailers = [{ source: "<id do YouTube>", type: "Trailer" }]
   (formatos antigos usam trailerStreams com ytId). Só aceita ID válido do YouTube. */
function extrairTrailerYtId(m) {
  const valido = (v) => (typeof v === "string" && /^[\w-]{6,20}$/.test(v) ? v : "");
  if (!m) return "";
  if (valido(m.trailerYtId)) return m.trailerYtId;
  const lista = [...(Array.isArray(m.trailers) ? m.trailers : []),
                 ...(Array.isArray(m.trailerStreams) ? m.trailerStreams : [])];
  const preferido = lista.find((t) => t && /trailer/i.test(t.type || t.title || "")) || lista[0];
  if (preferido) {
    const id = valido(preferido.source) || valido(preferido.ytId) || valido(preferido.youtubeId);
    if (id) return id;
    const url = String(preferido.url || preferido.externalUrl || "");
    const achado = url.match(/(?:youtube\.com\/(?:watch\?v=|embed\/)|youtu\.be\/)([\w-]{6,20})/);
    if (achado) return achado[1];
  }
  return "";
}
function normalizarMeta(m, tituloBuscado) {
  const original = m.name || "Sem título";
  const localizado = tituloBuscado && tituloBuscado.toLowerCase() !== original.toLowerCase() ? tituloBuscado : original;
  return {
    id: m.imdb_id || m.id, title: localizado, originalTitle: original,
    year: String(m.releaseInfo || m.year || "").slice(0, 4),
    poster: m.poster || "", background: m.background || "",
    genres: (m.genre || m.genres || []).map((g) => GENERO_PT[g] || g),
    genresEn: m.genre || m.genres || [],
    director: Array.isArray(m.director) ? m.director.join(", ") : (m.director || ""),
    runtime: m.runtime || "", imdbRating: m.imdbRating || "", description: m.description || "",
    trailerYtId: extrairTrailerYtId(m),
  };
}
async function traduzir(texto) {
  if (!texto) return { texto: "", traduzido: false };
  const cache = lerJSON(LS.traducoes, {});
  if (cache[texto]) return { texto: cache[texto], traduzido: true };
  try {
    const partes = texto.match(/.{1,450}(?:\s|$)/g) || [texto];
    const traduzidas = [];
    for (const p of partes) {
      const r = await fetchComTimeout("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(p.trim()) + "&langpair=en|pt-BR");
      const j = await r.json();
      const t = j && j.responseData && j.responseData.translatedText;
      if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(t)) throw new Error("limite");
      traduzidas.push(t);
    }
    const resultado = traduzidas.join(" ");
    cache[texto] = resultado; gravarJSON(LS.traducoes, cache);
    return { texto: resultado, traduzido: true };
  } catch { return { texto, traduzido: false }; }
}

/* ---------------- Fundo 3D leve (Three.js): poeira azul de cinema ---------------- */
async function iniciarFundo3D() {
  const canvas = document.getElementById("bg3d");
  if (!canvas) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let THREE;
  try { THREE = await import("./vendor/three.js"); } catch { return; }
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" });
  } catch { return; /* sem WebGL: interface segue sem o fundo 3D */ }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 100);
  camera.position.z = 14;
  const N = innerWidth < 700 ? 350 : 700;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 36;
    pos[i * 3 + 1] = (Math.random() - 0.5) * 22;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 14;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const pontos = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0x3ea6ff, size: 0.07, transparent: true, opacity: 0.75,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  scene.add(pontos);
  const anel = new THREE.Mesh(
    new THREE.TorusGeometry(7.5, 0.035, 8, 90),
    new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.28 }));
  anel.position.set(8.5, 3.5, -4);
  scene.add(anel);
  let mx = 0, my = 0, rodando = true, raf = 0;
  addEventListener("pointermove", (e) => {
    mx = (e.clientX / innerWidth - 0.5) * 2;
    my = (e.clientY / innerHeight - 0.5) * 2;
  }, { passive: true });
  const redimensionar = () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  redimensionar();
  addEventListener("resize", redimensionar);
  document.addEventListener("visibilitychange", () => {
    rodando = !document.hidden;
    if (rodando) animar(); else cancelAnimationFrame(raf);
  });
  const relogio = new THREE.Clock();
  function animar() {
    if (!rodando) return;
    raf = requestAnimationFrame(animar);
    const t = relogio.getElapsedTime();
    pontos.rotation.y = t * 0.016;
    pontos.rotation.x = Math.sin(t * 0.05) * 0.05;
    anel.rotation.x = t * 0.12; anel.rotation.y = t * 0.09;
    camera.position.x += (mx * 1.1 - camera.position.x) * 0.03;
    camera.position.y += (-my * 0.7 - camera.position.y) * 0.03;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  animar();
}

/* ---------------- Componentes visuais ---------------- */
/* ---------------- Ícones flat minimalistas (SVG inline, traço consistente) ---------------- */
const ICONES = {
  filme: ["M4 5h16v14H4z", "M4 9h16", "M4 15h16", "M8 5v14", "M16 5v14"],
  play: ["M9 6l9 6-9 6z"],
  bussola: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16", "M15.5 8.5l-2 5-5 2 2-5z"],
  biblioteca: ["M5 4v16", "M9.5 4v16", "M14 5l4.2-1L21 19l-4.2 1z"],
  grafico: ["M5 20V11", "M12 20V5", "M19 20v-6", "M3.5 20h17"],
  busca: ["M11 5a6 6 0 1 0 0 12 6 6 0 0 0 0-12", "M16 16l4.5 4.5"],
  usuario: ["M12 5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7", "M5 20c1.4-3.2 4-4.5 7-4.5s5.6 1.3 7 4.5"],
  usuarios: ["M9 6a3.2 3.2 0 1 0 0 6.4A3.2 3.2 0 0 0 9 6", "M3.5 19.5c1.2-2.8 3.2-4 5.5-4s4.3 1.2 5.5 4", "M15.5 6.6a3.2 3.2 0 0 1 0 5.8", "M17.8 15.8c1.3.6 2.3 1.8 2.9 3.7"],
  mais: ["M12 5v14", "M5 12h14"],
  engrenagem: ["M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6", "M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"],
  chevron: ["M6 9.5l6 6 6-6"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  "check-circulo": ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16", "M8.5 12.5l2.5 2.5 4.5-5.5"],
  fechar: ["M6 6l12 12M18 6L6 18"],
  estrela: ["M12 4l2.3 4.9 5.4.7-3.9 3.7 1 5.3L12 16.1l-4.8 2.5 1-5.3-3.9-3.7 5.4-.7z"],
  marcador: ["M7 4h10v16l-5-3.6L7 20z"],
  olho: ["M3 12c2.4-3.8 5.4-5.7 9-5.7S18.6 8.2 21 12c-2.4 3.8-5.4 5.7-9 5.7S5.4 15.8 3 12", "M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6"],
  trofeu: ["M8 4h8v5a4 4 0 0 1-8 0z", "M8 5H5a3 3 0 0 0 3.2 4M16 5h3a3 3 0 0 1-3.2 4", "M12 13v3", "M8.5 20h7M10 16h4l.7 4H9.3z"],
  megafone: ["M4 10v4h3l7 4V6l-7 4z", "M14 9.5a4 4 0 0 1 0 5M16.8 7.5a7 7 0 0 1 0 9", "M7 14l1.2 5h2.6L9.8 14.6"],
  filtro: ["M4 5h16l-6.2 7.2V19l-3.6-1.8v-5z"],
  ordenar: ["M8 5v13M5.5 15.5L8 18l2.5-2.5", "M16 19V6M13.5 8.5L16 6l2.5 2.5"],
  chama: ["M12 3.5c.8 3-1.2 4.4-2.4 5.8C8.4 10.7 7.5 12 7.5 14a4.5 4.5 0 0 0 9 0c0-1.2-.5-2.3-1.2-3.3-.5 1-1.2 1.6-2.2 2 .4-3-.1-6.2-1.1-9.2z"],
  novidade: ["M12 4l1.6 4.6L18 10l-4.4 1.4L12 16l-1.6-4.6L6 10l4.4-1.4z", "M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"],
  menu: ["M4.5 7h15M4.5 12h15M4.5 17h15"],
  pontos: ["M12 6h.01M12 12h.01M12 18h.01"],
  baixar: ["M12 4v10M7.5 10.5L12 15l4.5-4.5", "M5 19h14"],
  enviar: ["M12 14V4M7.5 8.5L12 4l4.5 4.5", "M5 19h14"],
  lixeira: ["M5 6.5h14M10 6V4h4v2M7 6.5l.8 13h8.4l.8-13M10.5 10v6M13.5 10v6"],
  lapis: ["M5 19l.9-3.8L16.5 4.6a2.1 2.1 0 0 1 3 3L8.8 18.1z", "M14.8 6.3l2.9 2.9"],
  calendario: ["M5 6h14v13H5z", "M5 10h14M9 4v4M15 4v4"],
  banco: ["M12 4c4.4 0 7 1 7 2.2S16.4 8.4 12 8.4 5 7.4 5 6.2 7.6 4 12 4", "M5 6.2v11.6c0 1.2 3.1 2.2 7 2.2s7-1 7-2.2V6.2", "M5 12c0 1.2 3.1 2.2 7 2.2s7-1 7-2.2"],
  relogio: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16", "M12 8v4.5l3 2"],
  coracao: ["M12 19.5S5 15.5 5 10a3.8 3.8 0 0 1 7-2.2A3.8 3.8 0 0 1 19 10c0 5.5-7 9.5-7 9.5z"],
  globo: ["M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16", "M4.5 9.5h15M4.5 14.5h15M12 4c2.2 2.2 3.3 4.9 3.3 8S14.2 17.8 12 20c-2.2-2.2-3.3-4.9-3.3-8S9.8 6.2 12 4"],
};
function Icone({ nome, tamanho }) {
  const caminhos = ICONES[nome] || ICONES.filme;
  return html`<svg class="icone" width=${tamanho || 20} height=${tamanho || 20} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    ${caminhos.map((d, i) => html`<path key=${i} d=${d} />`)}
  </svg>`;
}
function Avatar({ nome, tamanho }) {
  const inicial = (nome || "?").trim().charAt(0).toUpperCase() || "?";
  return html`<span class="avatar" style=${tamanho ? { width: tamanho + "px", height: tamanho + "px", fontSize: Math.round(tamanho * 0.44) + "px" } : null} aria-hidden="true">${inicial}</span>`;
}

/* Menu dropdown acessível: clique fora e Esc fecham, setas navegam, foco volta ao botão. */
function Dropdown({ rotulo, icone, children, itens, alinhamento, classeBotao, titulo }) {
  const [aberto, setAberto] = useState(false);
  const [ajuste, setAjuste] = useState(null);
  const caixaRef = useRef(null);
  const botaoRef = useRef(null);
  const menuRef = useRef(null);
  /* Reposiciona o menu para nunca sair da tela (flip horizontal/vertical). */
  useEffect(() => {
    if (!aberto) { setAjuste(null); return; }
    const medir = () => {
      const menu = menuRef.current, botao = botaoRef.current;
      if (!menu || !botao) return;
      menu.style.transform = "";
      const r = menu.getBoundingClientRect();
      const b = botao.getBoundingClientRect();
      let dx = 0;
      if (r.right > innerWidth - 8) dx = innerWidth - 8 - r.right;
      if (r.left + dx < 8) dx = 8 - r.left;
      const paraCima = r.bottom > innerHeight - 8 && b.top > r.height + 16;
      setAjuste({ dx, paraCima });
    };
    medir();
    addEventListener("resize", medir);
    return () => removeEventListener("resize", medir);
  }, [aberto]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e) => { if (caixaRef.current && !caixaRef.current.contains(e.target)) setAberto(false); };
    const tecla = (e) => {
      if (e.key === "Escape") { setAberto(false); botaoRef.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const opcoes = [...caixaRef.current.querySelectorAll("[role=menuitem]:not([disabled])")];
        if (!opcoes.length) return;
        e.preventDefault();
        const atual = opcoes.indexOf(document.activeElement);
        const proxima = e.key === "ArrowDown"
          ? opcoes[(atual + 1) % opcoes.length]
          : opcoes[(atual - 1 + opcoes.length) % opcoes.length];
        proxima.focus();
      }
    };
    document.addEventListener("pointerdown", fora);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("pointerdown", fora); document.removeEventListener("keydown", tecla); };
  }, [aberto]);
  /* Opção que não se aplica não aparece: desabilitadas somem e
     separadores/cabeçalhos sem itens depois deles também. */
  const itensVisiveis = (itens || []).filter((item) => item && !item.desabilitado)
    .filter((item, i, lista) => {
      if (item.separador) return i > 0 && i < lista.length - 1 && !lista[i - 1].separador && !lista[i - 1].cabecalho;
      if (item.cabecalho) return lista.slice(i + 1).some((x) => !x.cabecalho && !x.separador) &&
        !(lista[i + 1] && lista[i + 1].separador);
      return true;
    });
  if (!itensVisiveis.some((item) => !item.cabecalho && !item.separador)) return null;
  return html`<span class="dropdown" ref=${caixaRef}>
    <button ref=${botaoRef} type="button" class=${classeBotao || "btn btn-mini btn-dropdown"}
      aria-haspopup="menu" aria-expanded=${aberto} title=${titulo || rotulo}
      onClick=${(e) => { e.stopPropagation(); setAberto(!aberto); }}>
      ${children || html`<span class="dd-rotulo">${icone ? html`<${Icone} nome=${icone} tamanho=${18} />` : null}<span class="dd-texto-rotulo">${rotulo}</span></span>`}
      <${Icone} nome="chevron" tamanho=${16} />
    </button>
    ${aberto ? html`<span ref=${menuRef} class=${"dropdown-menu" + (alinhamento === "direita" ? " direita" : "") + (ajuste?.paraCima ? " para-cima" : "")}
      style=${ajuste?.dx ? { transform: "translateX(" + ajuste.dx + "px)" } : null} role="menu">
      ${itensVisiveis.map((item, i) => item.separador
        ? html`<span key=${"s" + i} class="dropdown-separador" role="separator"></span>`
        : item.cabecalho
          ? html`<span key=${"h" + i} class="dropdown-cabecalho">${item.cabecalho}</span>`
          : html`<button key=${item.rotulo + i} type="button" role="menuitem"
              class=${"dropdown-item" + (item.perigo ? " perigo" : "") + (item.marcado ? " marcado" : "")}
              onClick=${(e) => { e.stopPropagation(); setAberto(false); item.acao && item.acao(); }}>
              ${item.avatar ? html`<${Avatar} nome=${item.avatar} tamanho=${28} />`
                : item.icone ? html`<${Icone} nome=${item.icone} tamanho=${18} />`
                : html`<span class="dropdown-espaco"></span>`}
              <span class="dropdown-texto">${item.rotulo}${item.detalhe ? html`<small>${item.detalhe}</small>` : null}</span>
              ${item.marcado ? html`<${Icone} nome="check" tamanho=${17} />` : null}
              ${item.contador !== undefined ? html`<span class="contador">${item.contador}</span>` : null}
            </button>`)}
    </span>` : null}
  </span>`;
}

function Selos({ ev, capa }) {
  const s = selosDe(ev);
  if (!s.length) return null;
  return html`<div class=${"selos" + (capa ? " selos-capa" : "")}>
    ${s.map(([t, c, ic]) => html`<span key=${c} class=${"selo " + c}><${Icone} nome=${ic} tamanho=${14} />${t}</span>`)}
  </div>`;
}
function TagsAvaliacao({ ev, compacto }) {
  const tags = (ev.tags || []).map(tagPorId).filter(Boolean);
  const manuais = ev.manualItems || [];
  if (!tags.length && !manuais.length) return null;
  if (compacto) {
    return html`<div class="tags-avaliacao compacto">
      ${tags.slice(0, 2).map(([id, rotulo, delta, icone]) => html`<span key=${id} class=${"tag-chip " + (delta >= 0 ? "tag-boa" : "tag-ruim")}>
        <${Icone} nome=${icone} tamanho=${13} />${rotulo}</span>`)}
      ${manuais.length ? html`<span class="tag-chip tag-manual"><${Icone} nome="lapis" tamanho=${13} />${manuais.length} ponto(s) manual(is)</span>` : null}
    </div>`;
  }
  return html`<div class="tags-avaliacao">
    ${tags.map(([id, rotulo, delta, icone]) => html`<span key=${id} class=${"tag-chip " + (delta >= 0 ? "tag-boa" : "tag-ruim")}>
      <${Icone} nome=${icone} tamanho=${14} />${rotulo} <small>${delta > 0 ? "+" : ""}${fmtNota(delta)}</small></span>`)}
    ${manuais.map((item) => {
      const tipo = TIPOS_MANUAL.find(([t]) => t === item.tipo) || TIPOS_MANUAL[1];
      const imp = impactoManual(item);
      return html`<span key=${item.id} class=${"tag-chip manual-" + item.tipo}>
        <${Icone} nome=${tipo[2]} tamanho=${14} /><span>${item.texto}</span>
        <small>${tipo[1]}${imp ? " · " + (imp > 0 ? "+" : "") + fmtNota(imp) : " · só registra"}</small></span>`;
    })}
  </div>`;
}
function Anel({ nota, mini }) {
  const p = nota === null || nota === undefined ? 0 : Math.max(0, Math.min(100, nota * 10));
  return html`<div class=${"anel" + (mini ? " mini" : "")}
    style=${{ "--p": p, "--cor-anel": corNota(nota || 0) }} aria-label=${"Nota " + fmtNota(nota)}>
    <div>${fmtNota(nota)}</div>
  </div>`;
}
function CartaoFilme({ filme, avaliacoes, onAbrir, onAvaliar, onQueroVer }) {
  const evs = avaliacoes.filter((e) => e.movie.id === filme.id && e.status !== "quero-ver");
  const melhor = evs.length ? Math.max(...evs.map((e) => e.score)) : null;
  const melhorEv = evs.find((e) => e.score === melhor);
  return html`<article class="cartao" tabIndex="0" onClick=${() => onAbrir(filme)}
      onKeyDown=${(e) => { if (e.key === "Enter") onAbrir(filme); }}>
    ${filme.poster
      ? html`<img loading="lazy" src=${filme.poster} alt=${"Capa de " + filme.title} />`
      : html`<div class="sem-capa"><${Icone} nome="filme" tamanho=${52} /></div>`}
    <span class="cartao-menu" onClick=${(e) => e.stopPropagation()}>
      <${Dropdown} alinhamento="direita" classeBotao="btn-icone btn-icone-capa" titulo="Ações do filme" itens=${[
        { rotulo: "Ver detalhes", icone: "olho", acao: () => onAbrir(filme) },
        ...(filme.trailerYtId ? [{ rotulo: "Assistir trailer", icone: "play", acao: () => onAbrir({ ...filme, abrirTrailer: true }) }] : []),
        ...(onAvaliar ? [{ rotulo: "Avaliar filme", icone: "lapis", acao: () => onAvaliar(filme) }] : []),
        ...(onQueroVer ? [{ rotulo: "Quero ver", icone: "marcador", acao: () => onQueroVer(filme) }] : []),
      ]}><${Icone} nome="pontos" tamanho=${20} /><//>
    </span>
    ${melhor !== null ? html`<span class=${"nota-badge " + classeNota(melhor)}>${fmtNota(melhor)}</span>` : null}
    ${melhorEv ? html`<${Selos} ev=${melhorEv} capa=${true} />` : null}
    <div class="info">
      <div class="titulo">${filme.title}</div>
      <div class="sub">${filme.originalTitle !== filme.title ? filme.originalTitle + " · " : ""}${filme.year || ""}${evs.length ? " · " + evs.length + " avaliação(ões)" : ""}</div>
      ${melhor !== null ? html`<div class=${"veredito " + classeNota(melhor)} style=${{ background: "none" }}>${veredito(melhor)}</div>` : null}
    </div>
  </article>`;
}
function CartaoAvaliacao({ ev, perfil, onAbrir, onAvaliar, onApagar }) {
  const queroVer = ev.status === "quero-ver";
  return html`<article class="cartao" tabIndex="0" onClick=${() => onAbrir(ev.movie)}
      onKeyDown=${(e) => { if (e.key === "Enter") onAbrir(ev.movie); }}>
    ${ev.movie.poster
      ? html`<img loading="lazy" src=${ev.movie.poster} alt=${"Capa de " + ev.movie.title} />`
      : html`<div class="sem-capa"><${Icone} nome="filme" tamanho=${52} /></div>`}
    <span class="cartao-menu" onClick=${(e) => e.stopPropagation()}>
      <${Dropdown} alinhamento="direita" classeBotao="btn-icone btn-icone-capa" titulo="Ações da avaliação" itens=${[
        { rotulo: "Ver detalhes", icone: "olho", acao: () => onAbrir(ev.movie) },
        ...(ev.movie.trailerYtId ? [{ rotulo: "Assistir trailer", icone: "play", acao: () => onAbrir({ ...ev.movie, abrirTrailer: true }) }] : []),
        ...(ev.profileId === perfil.id && onAvaliar && !queroVer
          ? [{ rotulo: "Editar minha avaliação", icone: "lapis", acao: () => onAvaliar(ev.movie, ev) }] : []),
        ...(ev.profileId === perfil.id && onApagar
          ? [{ separador: true }, { rotulo: queroVer ? "Remover do quero-ver" : "Apagar minha avaliação", icone: "lixeira", perigo: true, acao: () => onApagar(ev) }] : []),
      ]}><${Icone} nome="pontos" tamanho=${20} /><//>
    </span>
    ${queroVer
      ? html`<span class="nota-badge nota-quero-ver"><${Icone} nome="marcador" tamanho=${18} /></span>`
      : html`<span class=${"nota-badge " + classeNota(ev.score)}>${fmtNota(ev.score)}</span>`}
    ${!queroVer ? html`<${Selos} ev=${ev} capa=${true} />` : null}
    <div class="info">
      <div class="titulo">${ev.favorite ? html`<span class="fav-icone"><${Icone} nome="estrela" tamanho=${16} /></span>` : null}${ev.movie.title}</div>
      <div class="sub sub-perfil"><${Avatar} nome=${ev.profileName} tamanho=${20} /><span>${queroVer ? "Quero ver · " : ""}${ev.profileName}${ev.profileId === perfil.id ? " (você)" : ""}${!queroVer ? " · " + veredito(ev.score) : ""}</span></div>
      ${!queroVer ? html`<${TagsAvaliacao} ev=${ev} compacto=${true} />` : null}
    </div>
  </article>`;
}
function Modal({ onFechar, children }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === "Escape") onFechar(); };
    addEventListener("keydown", esc);
    document.body.style.overflow = "hidden";
    return () => { removeEventListener("keydown", esc); document.body.style.overflow = ""; };
  }, [onFechar]);
  return html`<div class="modal-fundo" onClick=${(e) => { if (e.target.classList.contains("modal-fundo")) onFechar(); }}>
    <div class="modal" role="dialog" aria-modal="true">
      <button class="modal-fechar" type="button" aria-label="Fechar" onClick=${onFechar}><${Icone} nome="fechar" tamanho=${19} /></button>
      ${children}
    </div>
  </div>`;
}

/* Trailer incorporado: fachada leve (thumbnail + play) e o iframe do YouTube
   (youtube-nocookie) só carrega ao clicar — desempenho preservado.
   Fechar desmonta o iframe e para o vídeo. */
function Trailer({ ytId, titulo, abertoInicial }) {
  const [aberto, setAberto] = useState(!!abertoInicial);
  const [tocando, setTocando] = useState(false);
  if (!ytId) return null;
  if (!aberto) {
    return html`<button class="btn btn-trailer" type="button" aria-label=${"Assistir trailer de " + titulo}
      onClick=${() => setAberto(true)}>
      <${Icone} nome="play" tamanho=${18} /><span class="texto-botao">Assistir trailer</span></button>`;
  }
  return html`<div class="trailer">
    <div class="trailer-cabecalho">
      <strong class="titulo-icone"><${Icone} nome="play" tamanho=${18} />Trailer</strong>
      <button class="btn btn-mini" type="button" aria-label="Fechar trailer"
        onClick=${() => { setAberto(false); setTocando(false); }}>
        <${Icone} nome="fechar" tamanho=${16} /><span class="texto-botao">Fechar</span></button>
    </div>
    <div class="trailer-palco">
      ${tocando
        ? html`<iframe src=${"https://www.youtube-nocookie.com/embed/" + ytId + "?autoplay=1&rel=0"}
            title=${"Trailer de " + titulo} loading="lazy" allowFullScreen
            allow="accelerometer; autoplay; encrypted-media; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"></iframe>`
        : html`<button class="trailer-fachada" type="button" aria-label=${"Reproduzir trailer de " + titulo}
            onClick=${() => setTocando(true)}>
            <img loading="lazy" src=${"https://i.ytimg.com/vi/" + ytId + "/hqdefault.jpg"}
              alt=${"Miniatura do trailer de " + titulo}
              onError=${(e) => { e.target.style.display = "none"; }} />
            <span class="trailer-play"><${Icone} nome="play" tamanho=${30} /></span>
            <span class="trailer-dica">Toque para assistir no YouTube</span>
          </button>`}
    </div>
  </div>`;
}

/* ---------------- Detalhe do filme ---------------- */
function Detalhe({ filme, avaliacoes, perfil, onAvaliar, onQueroVer, onApagar, onFechar, onAbrirFilme }) {
  const [meta, setMeta] = useState(filme);
  const [sinopse, setSinopse] = useState(filme.descriptionPt ? { texto: filme.descriptionPt, traduzido: true } : null);
  const [sugestoes, setSugestoes] = useState({ sequencias: [], parecidos: [] });
  const evs = avaliacoes.filter((e) => e.movie.id === filme.id);
  const avaliadas = evs.filter((e) => e.status !== "quero-ver");
  const minha = evs.find((e) => e.profileId === perfil.id);

  const carregarSinopse = useCallback(async (m) => {
    if (m.descriptionPt) { setSinopse({ texto: m.descriptionPt, traduzido: true }); return; }
    if (!m.description) { setSinopse({ texto: "", traduzido: false }); return; }
    setSinopse(null);
    setSinopse(await traduzir(m.description));
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      let m = filme;
      if (!String(filme.id).startsWith("manual-") && (!filme.description || !filme.director || !filme.trailerYtId)) {
        try {
          const bruto = await detalheCatalogo(filme.id);
          if (!vivo) return;
          m = { ...normalizarMeta(bruto, filme.title !== filme.originalTitle ? filme.title : ""),
                descriptionPt: filme.descriptionPt,
                trailerYtId: filme.trailerYtId || extrairTrailerYtId(bruto) || "" };
          setMeta(m);
        } catch { /* mantém o que já tem */ }
      }
      if (vivo) carregarSinopse(m);
      // Sugestões: sequências/franquia + parecidos por gênero
      try {
        const base = (m.originalTitle || m.title).split(":")[0].trim();
        const [franquia, genero] = await Promise.allSettled([
          base.length >= 3 ? buscarTitulo(base) : Promise.resolve([]),
          (m.genresEn && m.genresEn[0]) ? catalogoGenero(m.genresEn[0]) : Promise.resolve([]),
        ]);
        if (!vivo) return;
        const seq = franquia.status === "fulfilled"
          ? franquia.value.map((x) => normalizarMeta(x)).filter((x) => x.id !== filme.id &&
              x.originalTitle.toLowerCase().startsWith(base.toLowerCase().slice(0, Math.min(6, base.length))))
              .sort((a, b) => String(a.year).localeCompare(String(b.year))).slice(0, 6)
          : [];
        const idsSeq = new Set(seq.map((x) => x.id));
        const par = genero.status === "fulfilled"
          ? genero.value.map((x) => normalizarMeta(x))
              .filter((x) => x.id !== filme.id && !idsSeq.has(x.id) &&
                !avaliacoes.some((e) => e.movie.id === x.id))
              .slice(0, 6)
          : [];
        setSugestoes({ sequencias: seq, parecidos: par });
      } catch { /* sugestões são opcionais */ }
    })();
    return () => { vivo = false; };
  }, [filme.id]);

  return html`<${Modal} onFechar=${onFechar}>
    ${meta.background ? html`<div class="detalhe-fundo">
      <img src=${meta.background} alt="" /><div class="veu"></div><h2>${meta.title}</h2>
    </div>` : html`<h2>${meta.title}</h2>`}
    <div class="detalhe-topo">
      ${meta.poster ? html`<img src=${meta.poster} alt=${"Capa de " + meta.title} />` : html`<div class="sem-capa" style=${{ width: "190px" }}><${Icone} nome="filme" tamanho=${56} /></div>`}
      <div class="detalhe-info">
        <p class="sub">
          ${meta.originalTitle !== meta.title ? html`Título original: <strong>${meta.originalTitle}</strong><br />` : null}
          ${meta.year || ""}${meta.genres && meta.genres.length ? " · " + meta.genres.join(", ") : ""}
          ${meta.runtime ? " · " + meta.runtime : ""}
          ${meta.director ? html`<br />Direção: ${meta.director}` : null}
          ${meta.imdbRating ? html`<br />IMDb: ${meta.imdbRating}` : null}
        </p>
        ${sinopse === null
          ? html`<p class="sinopse">Carregando sinopse…</p>`
          : sinopse.texto
            ? html`<p class="sinopse">${sinopse.texto}
                ${!sinopse.traduzido ? html`<br /><span class="aviso">Sinopse no idioma original (tradução gratuita indisponível agora).</span>
                  <button class="btn btn-mini" type="button" onClick=${() => carregarSinopse(meta)}>Tentar traduzir de novo</button>` : null}
              </p>`
            : null}
        <div class="acoes">
          <button class="btn btn-primario" type="button" onClick=${() => onAvaliar(meta, minha && minha.status !== "quero-ver" ? minha : null)}>
            <${Icone} nome="lapis" tamanho=${18} />${minha && minha.status !== "quero-ver" ? "Editar minha avaliação" : "Avaliar filme"}</button>
          ${!minha
            ? html`<button class="btn" type="button" onClick=${() => onQueroVer(meta, minha)}><${Icone} nome="marcador" tamanho=${18} />Quero ver</button>` : null}
          ${minha ? html`<${Dropdown} rotulo="Mais ações" icone="pontos" itens=${[
            { rotulo: minha.status === "quero-ver" ? "Remover do quero-ver" : "Apagar minha avaliação", icone: "lixeira", perigo: true, acao: () => onApagar(minha) },
          ]} />` : null}
        </div>
      </div>
    </div>

    ${meta.trailerYtId
      ? html`<${Trailer} key=${meta.trailerYtId} ytId=${meta.trailerYtId} titulo=${meta.title} abertoInicial=${!!filme.abrirTrailer} />`
      : null}

    ${avaliadas.length ? html`<h3>Avaliações de todos (${avaliadas.length})</h3>` : null}
    ${avaliadas.length ? avaliadas.map((ev) => html`<div key=${ev.id} class="avaliacao-card">
      <div class="avaliacao-topo">
        <div>
          <strong class="nome-perfil"><${Avatar} nome=${ev.profileName} tamanho=${26} />${ev.profileName}${ev.favorite ? html`<span class="fav-icone"><${Icone} nome="estrela" tamanho=${15} /></span>` : null}</strong>${ev.profileId === perfil.id ? " (você)" : ""}
          <span class="sub"> · ${veredito(ev.score)}${ev.verdict ? " · veredito: " + rotuloVeredito(ev.verdict) : ""} · base ${fmtNota(ev.base)} − ${ev.lacracoes} lacração(ões)${ev.ajustes ? " " + (ev.ajustes > 0 ? "+" : "−") + " " + fmtNota(Math.abs(ev.ajustes)) + " de tags/itens manuais" : ""}</span>
          <${Selos} ev=${ev} />
          <${TagsAvaliacao} ev=${ev} />
          ${ev.review ? html`<p class="sinopse">${ev.review}</p>` : null}
          ${ev.watchedDate || ev.watchedWhere ? html`<p class="sub">${ev.watchedDate ? "Assistido em " + ev.watchedDate.split("-").reverse().join("/") : ""}${ev.watchedWhere ? (ev.watchedDate ? " · onde: " : "Onde: ") + ev.watchedWhere : ""}</p>` : null}
        </div>
        <${Anel} nota=${ev.score} mini=${true} />
      </div>
      <div class="regua"><div class="marcador" style=${{ left: (ev.score * 10) + "%" }}></div></div>
      <div class="regua-legenda"><span>0</span><span>aprovado 6,0</span><span>ótimo 8,5</span><span>10</span></div>
    </div>`) : null}
    ${evs.some((e) => e.status === "quero-ver")
      ? html`<p class="sub sub-perfil"><${Icone} nome="marcador" tamanho=${16} /><span>Querem ver: ${evs.filter((e) => e.status === "quero-ver").map((e) => e.profileName).join(", ")}</span></p>` : null}

    ${sugestoes.sequencias.length ? html`<h3>Sequências / franquia para avaliar</h3>
      <div class="grid-mini">${sugestoes.sequencias.map((f) => html`<${CartaoFilme} key=${f.id} filme=${f} avaliacoes=${avaliacoes} onAbrir=${onAbrirFilme} onAvaliar=${(filme) => onAvaliar(filme, null)} onQueroVer=${(filme) => onQueroVer(filme, null)} />`)}</div>` : null}
    ${sugestoes.parecidos.length ? html`<h3>Parecidos para avaliar</h3>
      <div class="grid-mini">${sugestoes.parecidos.map((f) => html`<${CartaoFilme} key=${f.id} filme=${f} avaliacoes=${avaliacoes} onAbrir=${onAbrirFilme} onAvaliar=${(filme) => onAvaliar(filme, null)} onQueroVer=${(filme) => onQueroVer(filme, null)} />`)}</div>` : null}
  <//>`;
}

/* ---------------- Questionário ---------------- */
function classeResposta(q, valor) {
  if (!valor) return "";
  if (valor === "nsei") return "sel-nsei";
  if (q.tipo === "lacracao" && valor === "sim") return "sel-lacracao";
  if (q.tipo === "neutro" || q.tipo === "informativa") return "sel-neutro";
  return valor === q.favoravel ? "sel-boa" : "sel-ruim";
}
function classePergunta(q, valor) {
  if (!valor || valor === "nsei") return "";
  if (q.tipo === "lacracao" && valor === "sim") return "lacracao-marcada";
  if (q.tipo === "neutro" || q.tipo === "informativa") return "neutra-respondida";
  return valor === q.favoravel ? "boa" : "ruim";
}
function PerguntaLinha({ q, texto, valor, onResponder }) {
  const icone = !valor || valor === "nsei" ? "" :
    q.tipo === "lacracao" && valor === "sim" ? "megafone" :
    q.tipo === "neutro" || q.tipo === "informativa" ? "check" :
    valor === q.favoravel ? "check" : "fechar";
  return html`<div class=${"pergunta " + classePergunta(q, valor)}>
    <span class="texto">${texto}${icone ? html`<span class="resp-icone"><${Icone} nome=${icone} tamanho=${16} /></span>` : null}</span>
    <span class="opcoes">
      ${[["sim", "Sim"], ["nao", "Não"], ["nsei", "Não sei"]].map(([v, rotulo]) => html`
        <button key=${v} type="button" aria-pressed=${valor === v}
          class=${"opcao " + (valor === v ? classeResposta(q, v) : "")}
          onClick=${() => onResponder(v)}>${rotulo}</button>`)}
    </span>
  </div>`;
}

function Questionario({ filme, existente, perfil, onSalvar, onFechar }) {
  const [answers, setAnswers] = useState({ ...(existente ? existente.answers : {}) });
  const [verdict, setVerdict] = useState(existente?.verdict || "");
  const [tags, setTags] = useState([...(existente?.tags || [])]);
  const [manualItems, setManualItems] = useState([...(existente?.manualItems || [])]);
  const [audioMode, setAudioMode] = useState(existente?.audioMode ||
    (existente && ["dublagem_natural", "sincronia_labial", "vozes_combinam"].some((id) => existente.answers?.[id]) ? "dublado" : ""));
  const [efeitosAplicavel, setEfeitosAplicavel] = useState(
    existente?.efeitosAplicavel ?? !!(existente && ["efeitos_convincentes", "cgi_destoa", "efeitos_exagerados"].some((id) => existente.answers?.[id])));
  const [completo, setCompleto] = useState(!!existente && Object.keys(existente.answers || {}).length > 14);
  const [review, setReview] = useState(existente?.review || "");
  const [onde, setOnde] = useState(existente?.watchedWhere || "");
  const [data, setData] = useState(existente?.watchedDate || new Date().toISOString().slice(0, 10));
  const [favorito, setFavorito] = useState(!!existente?.favorite);
  const [delta, setDelta] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [manualTexto, setManualTexto] = useState("");
  const [manualTipo, setManualTipo] = useState("critica");
  const [manualImpacto, setManualImpacto] = useState("tira");

  const r = calcularNota(answers, { tags, manualItems });
  const evPrevia = { score: r.nota, lacracoes: r.lacracoes };
  const nucleoRespondidas = NUCLEO.filter(([id]) => answers[id]).length;
  const progresso = Math.round(((verdict ? 1 : 0) + nucleoRespondidas) / 11 * 100);

  const aplicar = (novoAnswers, novasTags = tags, novosManuais = manualItems) => {
    const antes = calcularNota(answers, { tags, manualItems }).nota;
    const depois = calcularNota(novoAnswers, { tags: novasTags, manualItems: novosManuais }).nota;
    setDelta(Math.round((depois - antes) * 10) / 10);
    setAnswers(novoAnswers); setTags(novasTags); setManualItems(novosManuais);
  };
  const responder = (id, valorExibido, invertida) => {
    const valor = invertida && valorExibido !== "nsei" ? (valorExibido === "sim" ? "nao" : "sim") : valorExibido;
    const novo = { ...answers };
    if (novo[id] === valor) delete novo[id]; else novo[id] = valor;
    aplicar(novo);
  };
  const valorExibido = (id, invertida) => {
    const v = answers[id];
    if (!v || !invertida || v === "nsei") return v;
    return v === "sim" ? "nao" : "sim";
  };
  const qDe = (id) => id === "recomendaria"
    ? { id, texto: "Você recomendaria este filme?", favoravel: "sim", tipo: "normal", cat: "Núcleo" }
    : PERGUNTAS.find((p) => p.id === id);

  /* Aprofundamento condicional: só onde houve sentimento forte. */
  const blocos = [];
  if (answers.lacre_forcado === "sim") blocos.push({
    titulo: "Você marcou lacração — onde ela aparece?",
    ids: ["empoderamento_feminino", "mary_sue", "vilao_idiota", "mensagem_bem_encaixada", "mulher_protagonista"],
  });
  if (answers.atuacoes_forcadas === "sim") blocos.push({
    titulo: "Atuações não convenceram — o que pesou?",
    ids: ["elenco_apoio_bom", "protagonista_carismatico", "vilao_bem_construido"],
  });
  if (answers.arte_caprichada === "sim" && ["amei", "gostei"].includes(verdict)) blocos.push({
    titulo: "Visual elogiado — o que brilhou?",
    ids: ["fotografia_bonita", "cenarios_convincentes", "figurino_combina", "efeitos_convincentes"],
  });
  if (answers.historia_prende === "nao") blocos.push({
    titulo: "A história não prendeu — por quê?",
    ids: ["furos_incomodam", "dialogos_naturais"],
  });
  if (audioMode === "dublado") blocos.push({
    titulo: "Assistiu dublado",
    ids: ["dublagem_natural", "sincronia_labial", "vozes_combinam"],
  });
  if (efeitosAplicavel) blocos.push({
    titulo: "Efeitos e CGI",
    ids: ["efeitos_convincentes", "cgi_destoa", "efeitos_exagerados"],
  });
  /* Uma pergunta nunca aparece duas vezes, mesmo se dois blocos a pedirem. */
  const idsJaMostrados = new Set();
  for (const bloco of blocos) {
    bloco.ids = bloco.ids.filter((id) => !idsJaMostrados.has(id) && idsJaMostrados.add(id));
  }
  const blocosVisiveis = blocos.filter((b) => b.ids.length);
  const idsCondicionais = new Set(blocosVisiveis.flatMap((b) => b.ids));
  const restantes = PERGUNTAS.filter((q) => !IDS_NUCLEO.has(q.id) && !idsCondicionais.has(q.id));

  const alternarTag = (id) => aplicar(answers, tags.includes(id) ? tags.filter((t) => t !== id) : [...tags, id]);
  const adicionarManual = (texto, tipo, impacto) => {
    const limpo = String(texto || "").trim().slice(0, 140);
    if (!limpo || manualItems.some((i) => i.texto.toLowerCase() === limpo.toLowerCase())) return;
    aplicar(answers, tags, [...manualItems, { id: uid(), texto: limpo, tipo, impacto }]);
    setManualTexto("");
  };
  const impactoPadrao = (tipo) => (tipo === "elogio" ? "soma" : "tira");

  const salvar = async () => {
    if (!r.contadas) return;
    setSalvando(true);
    const ev = {
      id: existente ? existente.id : uid(),
      profileId: perfil.id, profileName: perfil.name, status: "avaliado",
      movie: {
        id: filme.id, title: filme.title, originalTitle: filme.originalTitle, year: filme.year,
        poster: filme.poster, background: filme.background || "", genres: filme.genres || [],
        genresEn: filme.genresEn || [], director: filme.director || "", runtime: filme.runtime || "",
        imdbRating: filme.imdbRating || "", descriptionPt: filme.descriptionPt || "", trailerYtId: filme.trailerYtId || "",
      },
      answers, verdict, tags, manualItems, audioMode, efeitosAplicavel,
      score: r.nota, base: r.base, lacracoes: r.lacracoes,
      ajustes: r.ajustes, ajusteTags: r.ajusteTags, ajusteManual: r.ajusteManual,
      review: review.trim(), favorite: favorito,
      watchedWhere: onde.trim(), watchedDate: data,
      createdAt: existente?.createdAt || agoraISO(), updatedAt: agoraISO(),
    };
    await onSalvar(ev);
    setSalvando(false);
  };

  const linhaDeep = (id) => {
    const q = qDe(id);
    return html`<${PerguntaLinha} key=${id} q=${q} texto=${q.texto} valor=${answers[id]}
      onResponder=${(v) => responder(id, v, false)} />`;
  };

  return html`<${Modal} onFechar=${onFechar}>
    <h2>${existente ? "Editar avaliação" : "Avaliar"}: ${filme.title}</h2>
    <div class="q-cabecalho">
      <${Anel} nota=${r.contadas ? r.nota : null} mini=${true} />
      <div class="q-info">
        <strong>${r.contadas ? veredito(r.nota) : "Responda para ver a nota"}</strong>
        ${verdict ? html` <span class="sub">· seu veredito: ${rotuloVeredito(verdict)}</span>` : null}
        ${delta !== null && delta !== 0
          ? html` <span class=${"delta " + (delta > 0 ? "sobe" : "desce")}>${delta > 0 ? "+" : ""}${fmtNota(delta)}</span>` : null}
        <div class="sub">base ${fmtNota(r.base)} (${r.favoraveis}/${r.contadas} favoráveis) − ${r.lacracoes} lacração(ões)${r.ajustes ? " " + (r.ajustes > 0 ? "+" : "−") + " " + fmtNota(Math.abs(r.ajustes)) + " tags/manuais" : ""} · núcleo ${nucleoRespondidas}/10</div>
        <div class="progresso"><div style=${{ width: progresso + "%" }}></div></div>
      </div>
      <${Selos} ev=${evPrevia} />
    </div>

    <div class="cat-titulo"><span>1 · No geral, o que você achou?</span></div>
    <div class="vereditos" role="group" aria-label="Veredito geral">
      ${VEREDITOS.map(([id, rotulo, icone]) => html`<button key=${id} type="button" aria-pressed=${verdict === id}
        class=${"veredito-btn" + (verdict === id ? " ativo v-" + id : "")}
        onClick=${() => setVerdict(verdict === id ? "" : id)}>
        <${Icone} nome=${icone} tamanho=${19} /><span>${rotulo}</span></button>`)}
    </div>

    <div class="cat-titulo"><span>2 · As 10 perguntas do núcleo</span>
      <span class=${"cat-prog" + (nucleoRespondidas === 10 ? " completa" : "")}>${nucleoRespondidas}/10</span></div>
    <p class="sinopse">Sim, não ou não sei. Com o veredito + o núcleo você já pode salvar —
      o app só aprofunda onde você demonstrou sentimento forte. Cada lacração marcada tira 1 ponto;
      mulher protagonista sozinha não tira nota.</p>
    ${NUCLEO.map(([id, texto, invertida]) => {
      const q = invertida ? { ...qDe(id), favoravel: "sim", tipo: "normal" } : qDe(id);
      return html`<${PerguntaLinha} key=${id} q=${q} texto=${texto}
        valor=${valorExibido(id, invertida)} onResponder=${(v) => responder(id, v, invertida)} />`;
    })}

    <details class="secao-recolhivel" open=${!!audioMode || efeitosAplicavel}>
      <summary><span>Contexto</span><small>opcional — abre só o que se aplica</small></summary>
    <div class="contexto-linha">
      <span class="contexto-rotulo">Como assistiu?</span>
      <span class="chips">
        ${[["dublado", "Dublado"], ["legendado", "Legendado"], ["original", "Original"]].map(([v, rotulo]) => html`
          <button key=${v} type="button" aria-pressed=${audioMode === v}
            class=${"chip" + (audioMode === v ? " ativo" : "")}
            onClick=${() => setAudioMode(audioMode === v ? "" : v)}>${rotulo}</button>`)}
      </span>
    </div>
    <div class="contexto-linha">
      <span class="contexto-rotulo">Tem efeitos/CGI relevantes?</span>
      <span class="chips">
        ${[[true, "Sim"], [false, "Não"]].map(([v, rotulo]) => html`
          <button key=${rotulo} type="button" aria-pressed=${efeitosAplicavel === v}
            class=${"chip" + (efeitosAplicavel === v ? " ativo" : "")}
            onClick=${() => setEfeitosAplicavel(v)}>${rotulo}</button>`)}
      </span>
    </div>

    </details>

    ${blocosVisiveis.map((bloco) => html`<div key=${bloco.titulo} class="bloco-condicional">
      <div class="cat-titulo"><span>${bloco.titulo}</span></div>
      ${bloco.ids.map(linhaDeep)}
    </div>`)}

    <div class="aprofundar-linha">
      <button class="btn" type="button" aria-expanded=${completo} onClick=${() => setCompleto(!completo)}>
        <${Icone} nome=${completo ? "fechar" : "mais"} tamanho=${17} />
        ${completo ? "Fechar modo completo" : "Aprofundar: responder as 28 perguntas"}</button>
      <span class="sub">Pra dissecar o filme inteiro, sem obrigação.</span>
    </div>
    ${completo ? CATEGORIAS.map(([cat, qs]) => {
      const visiveis = qs.filter(([id]) => restantes.some((q) => q.id === id));
      if (!visiveis.length) return null;
      return html`<div key=${cat}>
        <div class="cat-titulo"><span>${cat}</span></div>
        ${visiveis.map(([id]) => linhaDeep(id))}
      </div>`;
    }) : null}

    <details class="secao-recolhivel" open=${tags.length > 0}>
      <summary><span>3 · Tags rápidas</span><small>${tags.length ? tags.length + " selecionada(s)" : "opcional"}</small></summary>
    <div class="chips tags-selecao">
      ${TAGS_RAPIDAS.map(([id, rotulo, deltaTag, icone]) => html`<button key=${id} type="button"
        aria-pressed=${tags.includes(id)} class=${"chip tag-selecionavel" + (tags.includes(id) ? " ativo" : "")}
        onClick=${() => alternarTag(id)}>
        <${Icone} nome=${icone} tamanho=${15} />${rotulo} <small>${deltaTag > 0 ? "+" : ""}${fmtNota(deltaTag)}</small></button>`)}
    </div>

    </details>

    <details class="secao-recolhivel" open=${manualItems.length > 0}>
      <summary><span>4 · Seus pontos manuais</span><small>${manualItems.length ? manualItems.length + " ponto(s)" : "opcional"}</small></summary>
    <p class="sinopse">Adicione o que o questionário não pegou — ex.: “não gostou do final”,
      “muita conveniência pra facilitar a vida do protagonista”. Classifique e escolha o impacto:
      elogio/crítica valem 0,3 ponto, lacração tira 1 e conta pro selo.</p>
    <div class="chips">
      ${SUGESTOES_MANUAL.filter(([texto]) => !manualItems.some((i) => i.texto.toLowerCase() === texto.toLowerCase()))
        .map(([texto, tipo]) => html`<button key=${texto} type="button" class="chip sugestao-manual"
        onClick=${() => adicionarManual(texto, tipo, impactoPadrao(tipo))}>
        <${Icone} nome="mais" tamanho=${14} />${texto}</button>`)}
    </div>
    <div class="manual-form">
      <input value=${manualTexto} maxLength="140" placeholder="Escreva seu ponto…"
        aria-label="Texto do ponto manual"
        onInput=${(e) => setManualTexto(e.target.value)}
        onKeyDown=${(e) => { if (e.key === "Enter") { e.preventDefault(); adicionarManual(manualTexto, manualTipo, manualImpacto); } }} />
      <div class="manual-opcoes" role="group" aria-label="Tipo do ponto">
        ${TIPOS_MANUAL.map(([id, rotulo, icone]) => html`<button key=${id} type="button" aria-pressed=${manualTipo === id}
          class=${"chip" + (manualTipo === id ? " ativo" : "")}
          onClick=${() => { setManualTipo(id); setManualImpacto(impactoPadrao(id)); }}>
          <${Icone} nome=${icone} tamanho=${15} />${rotulo}</button>`)}
      </div>
      <div class="manual-opcoes" role="group" aria-label="Impacto na nota">
        ${[["registra", "Só registra"], ["soma", "Soma ponto"], ["tira", "Tira ponto"]]
          .filter(([id]) => !(manualTipo === "lacracao" && id === "soma"))
          .map(([id, rotulo]) => html`
          <button key=${id} type="button" aria-pressed=${manualImpacto === id}
            class=${"chip" + (manualImpacto === id ? " ativo" : "")}
            onClick=${() => setManualImpacto(id)}>${rotulo}${id !== "registra" ? " (" + (manualTipo === "lacracao" ? "−1,0" : (id === "soma" ? "+" : "−") + "0,3") + ")" : ""}</button>`)}
      </div>
      ${manualTexto.trim() ? html`<button class="btn btn-primario" type="button"
        onClick=${() => adicionarManual(manualTexto, manualTipo, manualImpacto)}>
        <${Icone} nome="mais" tamanho=${17} />Adicionar ponto</button>` : null}
    </div>
    ${manualItems.length ? html`<div class="manual-lista">
      ${manualItems.map((item) => {
        const tipo = TIPOS_MANUAL.find(([t]) => t === item.tipo) || TIPOS_MANUAL[1];
        const imp = impactoManual(item);
        return html`<div key=${item.id} class=${"manual-item manual-" + item.tipo}>
          <${Icone} nome=${tipo[2]} tamanho=${17} />
          <span class="manual-texto">${item.texto}<small>${tipo[1]} · ${imp ? (imp > 0 ? "+" : "") + fmtNota(imp) + " na nota" : "só registra"}</small></span>
          <button class="btn-icone" type="button" aria-label=${"Remover ponto: " + item.texto}
            onClick=${() => aplicar(answers, tags, manualItems.filter((i) => i.id !== item.id))}>
            <${Icone} nome="lixeira" tamanho=${17} /></button>
        </div>`;
      })}
    </div>` : null}

    </details>

    <details class="secao-recolhivel" open=${!!(review || onde || favorito)}>
      <summary><span>Detalhes da avaliação</span><small>resenha, onde e quando — opcional</small></summary>
    <div class="campo"><label>Resenha (opcional)</label>
      <textarea rows="4" value=${review} onInput=${(e) => setReview(e.target.value)} placeholder="O que você achou do filme?"></textarea></div>
    <div class="campo-linha">
      <div class="campo"><label>Onde assistiu</label>
        <input value=${onde} onInput=${(e) => setOnde(e.target.value)} placeholder="Max, HBO, cinema…" /></div>
      <div class="campo"><label>Data em que assistiu</label>
        <input type="date" value=${data} onInput=${(e) => setData(e.target.value)} /></div>
    </div>
    <label class="sub" style=${{ display: "flex", gap: ".5rem", alignItems: "center", cursor: "pointer" }}>
      <input type="checkbox" checked=${favorito} onChange=${(e) => setFavorito(e.target.checked)} /><${Icone} nome="estrela" tamanho=${17} /> Marcar como favorito
    </label>
    </details>
    <div class="resumo-nota">
      <span class=${"nota-grande " + classeNota(r.nota)}>${r.contadas ? fmtNota(r.nota) : "–"}</span>
      <span class="sub">${r.contadas ? veredito(r.nota) + " · avaliando como " + perfil.name : "Responda pelo menos uma pergunta do núcleo para salvar."}</span>
      <${Selos} ev=${evPrevia} />
      ${r.contadas ? html`<button class="btn btn-primario" type="button" disabled=${salvando}
        style=${{ marginLeft: "auto" }} onClick=${salvar}>${salvando ? "Salvando…" : "Salvar avaliação"}</button>` : null}
    </div>
  <//>`;
}

/* ---------------- Estatísticas globais ---------------- */
function Estatisticas({ avaliacoes, onExplorar }) {
  const avaliadas = avaliacoes.filter((e) => e.status !== "quero-ver" && e.score !== null && e.score !== undefined);
  if (!avaliadas.length) return html`<div class="vazio">
    <${Icone} nome="grafico" tamanho=${40} />
    <p>Sem avaliações ainda — as estatísticas aparecem depois da primeira.</p>
    ${onExplorar ? html`<button class="btn btn-primario" type="button" onClick=${onExplorar}>
      <${Icone} nome="bussola" tamanho=${17} />Explorar filmes para avaliar</button>` : null}
  </div>`;
  const media = avaliadas.reduce((s, e) => s + e.score, 0) / avaliadas.length;
  const otimos = avaliadas.filter((e) => e.score >= 8.5).length;
  const aprovados = avaliadas.filter((e) => e.score >= 6).length;
  const lacracaoAlta = avaliadas.filter((e) => (e.lacracoes || 0) >= 2).length;
  const pct = (n) => Math.round(n / avaliadas.length * 100) + "%";
  const ranking = [...avaliadas].sort((a, b) => b.score - a.score).slice(0, 20);
  const temSelos = ranking.some((ev) => selosDe(ev).length);
  const porPerfil = [...new Map(avaliadas.map((e) => [e.profileId, e.profileName])).entries()].map(([id, nome]) => {
    const lista = avaliadas.filter((e) => e.profileId === id);
    return { id, nome, qtd: lista.length, media: lista.reduce((s, e) => s + e.score, 0) / lista.length };
  }).sort((a, b) => b.media - a.media);
  const porCategoria = CATEGORIAS.map(([cat, qs]) => {
    let fav = 0, contadas = 0;
    for (const ev of avaliadas) for (const [id] of qs) {
      const q = PERGUNTAS.find((p) => p.id === id);
      const r = ev.answers?.[id];
      if (q.tipo === "neutro" || q.tipo === "informativa" || !r || r === "nsei") continue;
      contadas++; if (r === q.favoravel) fav++;
    }
    return { cat, pct: contadas ? Math.round(fav / contadas * 100) : null };
  });
  return html`<div>
    <p class="sub">De todas as avaliações, de todos os perfis.</p>
    <div class="stats-grid">
      <div class="stat"><div class="valor">${avaliadas.length}</div><div class="rotulo">avaliações globais</div></div>
      <div class="stat"><div class=${"valor " + classeNota(media)}>${fmtNota(media)}</div><div class="rotulo">nota média global</div></div>
      ${otimos ? html`<div class="stat"><div class="valor valor-icone ouro"><${Icone} nome="trofeu" tamanho=${30} />${otimos}</div><div class="rotulo">Ótimo filme 8,5+ (${pct(otimos)})</div></div>` : null}
      ${aprovados ? html`<div class="stat"><div class="valor valor-icone verde"><${Icone} nome="check-circulo" tamanho=${30} />${aprovados}</div><div class="rotulo">Filme aprovado 6+ (${pct(aprovados)})</div></div>` : null}
      ${lacracaoAlta ? html`<div class="stat"><div class="valor valor-icone vermelho"><${Icone} nome="megafone" tamanho=${30} />${lacracaoAlta}</div><div class="rotulo">Lacração alta 2+ (${pct(lacracaoAlta)})</div></div>` : null}
    </div>
    ${porPerfil.length > 1 ? html`<h3>Por perfil</h3>
    <div class="tabela-rolagem"><table class="ranking"><thead><tr><th>Perfil</th><th>Avaliações</th><th>Média</th></tr></thead>
      <tbody>${porPerfil.map((p) => html`<tr key=${p.id}><td><span class="nome-perfil"><${Avatar} nome=${p.nome} tamanho=${24} />${p.nome}</span></td><td>${p.qtd}</td>
        <td class=${classeNota(p.media)}><strong>${fmtNota(p.media)}</strong></td></tr>`)}</tbody></table></div>` : null}
    ${porCategoria.some(({ pct: p }) => p !== null) ? html`<h3>Respostas favoráveis por categoria</h3>
    ${porCategoria.filter(({ pct: p }) => p !== null).map(({ cat, pct: p }) => html`<div key=${cat} class="barra-cat">
      <span>${cat}</span>
      <span class="progresso"><div style=${{ width: p + "%" }}></div></span>
      <span class="sub">${p + "%"}</span>
    </div>`)}` : null}
    <h3>Ranking global</h3>
    <div class="tabela-rolagem"><table class="ranking"><thead><tr><th>#</th><th>Filme</th><th>Quem avaliou</th><th>Nota</th>${temSelos ? html`<th>Selos</th>` : null}</tr></thead>
      <tbody>${ranking.map((ev, i) => html`<tr key=${ev.id}><td>${i + 1}</td><td>${ev.movie.title}</td>
        <td><span class="nome-perfil"><${Avatar} nome=${ev.profileName} tamanho=${24} />${ev.profileName}</span></td><td class=${classeNota(ev.score)}><strong>${fmtNota(ev.score)}</strong></td>
        ${temSelos ? html`<td><${Selos} ev=${ev} /></td>` : null}</tr>`)}</tbody></table></div>
  </div>`;
}

/* ---------------- Configurações (ocultas atrás da engrenagem) ---------------- */
function Configuracoes({ dbInfo, avaliacoes, onFechar, onImportar, toast }) {
  const exportar = () => {
    const blob = new Blob([JSON.stringify(avaliacoes, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "avaliacoes-filmes.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importar = async (e) => {
    const arquivo = e.target.files[0];
    if (!arquivo) return;
    try {
      const lista = JSON.parse(await arquivo.text());
      if (!Array.isArray(lista)) throw new Error("formato inválido");
      await onImportar(lista);
      toast("Importação concluída: " + lista.length + " registro(s).");
      onFechar();
    } catch (err) { toast("Importação falhou: " + err.message); }
  };
  return html`<${Modal} onFechar=${onFechar}>
    <h2 class="titulo-icone"><${Icone} nome="engrenagem" tamanho=${24} />Configurações</h2>
    <details class="config-secao">
      <summary>Banco de dados público e gratuito</summary>
      <p class="sinopse">As avaliações ficam num banco público gratuito feito com <strong>relays públicos do Nostr</strong>:
        um banco só para todo mundo, cada avaliação gravada no perfil de quem avaliou, e todos veem a visão global.
        Não precisa de conta nem de chave.</p>
      <p class="sinopse"><span class="db-status"><span class=${"db-ponto " + (dbInfo.estado === "ok" ? "ok" : dbInfo.estado === "erro" ? "erro" : "")}></span>${dbInfo.texto}</span></p>
      <p class="aviso">Por enquanto o banco é público de verdade: quem inspecionar o código da página consegue
        escrever ou apagar registros. A trava “só o dono edita” vale na interface, não no servidor.
        Se os relays caírem, o app usa a cópia local e sincroniza depois.</p>
    </details>
    <details class="config-secao">
      <summary>Regras da nota e selos</summary>
      <p class="sinopse">Questionário de 28 perguntas sim/não/não sei. A nota base (0–10) sai da proporção de
        respostas favoráveis; <strong>cada lacração marcada tira 1 ponto</strong>. “Tem mulher protagonista?”
        sozinha não tira nota. Selos: Ótimo filme (8,5+), Filme aprovado (6+) e Lacração alta (2+ lacrações).</p>
    </details>
    <details class="config-secao">
      <summary>Exportar / importar</summary>
      <div class="acoes">
        <button class="btn" type="button" onClick=${exportar}><${Icone} nome="baixar" tamanho=${18} />Exportar avaliações (JSON)</button>
        <label class="btn" htmlFor="impInput"><${Icone} nome="enviar" tamanho=${18} />Importar JSON</label>
        <input id="impInput" type="file" accept="application/json" className="oculto" onChange=${importar} />
      </div>
    </details>
  <//>`;
}

/* ---------------- App principal ---------------- */
function App() {
  const [aba, setAba] = useState("explorar");
  const [perfisLocais, setPerfisLocais] = useState(() => {
    const salvos = lerJSON(LS.perfis, []);
    return salvos.length ? salvos : [{ id: "gilberto", name: "Gilberto" }];
  });
  const [perfilId, setPerfilId] = useState(() => localStorage.getItem(LS.atual) || "gilberto");
  const [avaliacoes, setAvaliacoes] = useState(() => mesclarAvaliacoes([], lerJSON(LS.cache, [])));
  const [dbInfo, setDbInfo] = useState({ estado: "carregando", texto: "Conectando ao banco público…" });
  const [toastMsg, setToastMsg] = useState("");
  const toastTimer = useRef(null);
  const toast = useCallback((msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(""), 4200);
  }, []);

  const [detalhe, setDetalhe] = useState(null);
  const [questionario, setQuestionario] = useState(null);
  const [configAberta, setConfigAberta] = useState(false);
  const [manualAberto, setManualAberto] = useState(false);

  const perfisConhecidos = useMemo(() => {
    const mapa = new Map();
    for (const p of perfisLocais) mapa.set(p.id, p);
    for (const ev of avaliacoes) if (!mapa.has(ev.profileId)) mapa.set(ev.profileId, { id: ev.profileId, name: ev.profileName });
    if (!mapa.has("gilberto")) mapa.set("gilberto", { id: "gilberto", name: "Gilberto" });
    return [...mapa.values()];
  }, [perfisLocais, avaliacoes]);
  const perfil = perfisConhecidos.find((p) => p.id === perfilId) || perfisConhecidos[0];

  const persistirCache = useCallback((lista) => gravarJSON(LS.cache, lista), []);
  const enfileirar = useCallback((ev) => {
    const fila = lerJSON(LS.fila, []).filter((e) => e.id !== ev.id);
    fila.push(ev);
    gravarJSON(LS.fila, fila);
  }, []);

  const publicar = useCallback(async (ev, silencioso) => {
    try {
      const sucessos = await publicarEvento(eventoDaAvaliacao(ev));
      if (sucessos > 0) {
        gravarJSON(LS.fila, lerJSON(LS.fila, []).filter((e) => e.id !== ev.id));
        setDbInfo({ estado: "ok", texto: "Banco público ativo (" + sucessos + "/" + RELAYS.length + " relays confirmaram a última gravação)." });
        return true;
      }
      throw new Error("nenhum relay confirmou");
    } catch {
      enfileirar(ev);
      setDbInfo({ estado: "erro", texto: "Banco público indisponível agora — salvando local e sincronizando depois." });
      if (!silencioso) toast("Sem conexão com o banco público: salvo neste aparelho e entra na fila de sincronização.");
      return false;
    }
  }, [enfileirar, toast]);

  const salvarAvaliacao = useCallback(async (ev, silencioso) => {
    setAvaliacoes((antes) => {
      const lista = mesclarAvaliacoes([], [...antes.filter((e) => e.id !== ev.id), ev]);
      persistirCache(lista);
      return lista;
    });
    const ok = await publicar(ev, silencioso);
    if (ok && !silencioso) toast("Avaliação salva no banco público: " + fmtNota(ev.score) + " (" + veredito(ev.score) + ")");
    return ok;
  }, [persistirCache, publicar, toast]);

  /* Carga inicial: banco público + seed idempotente + fila pendente */
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const { registros, relaysOk } = await buscarDoBanco();
        if (!vivo) return;
        const locais = [...lerJSON(LS.cache, []), ...lerJSON(LS.fila, [])];
        const lista = mesclarAvaliacoes(registros, locais);
        setAvaliacoes(lista);
        persistirCache(lista);
        if (relaysOk > 0) {
          setDbInfo({ estado: "ok", texto: "Banco público ativo (" + relaysOk + "/" + RELAYS.length + " relays responderam). Todos veem as avaliações de todos." });
          const idsNoBanco = new Set(registros.map((e) => e.id));
          for (const seed of SEED) if (!idsNoBanco.has(seed.id)) publicar(seed, true);
          for (const pendente of lerJSON(LS.fila, [])) publicar(pendente, true);
        } else {
          setDbInfo({ estado: "erro", texto: "Banco público não respondeu — mostrando cópia local + dados do Gilberto." });
        }
      } catch {
        if (vivo) setDbInfo({ estado: "erro", texto: "Banco público indisponível — mostrando cópia local + dados do Gilberto." });
      }
    })();
    const aoVoltarOnline = () => { for (const pendente of lerJSON(LS.fila, [])) publicar(pendente, true); };
    addEventListener("online", aoVoltarOnline);
    return () => { vivo = false; removeEventListener("online", aoVoltarOnline); };
  }, []);

  const trocarPerfil = (id) => {
    setPerfilId(id);
    localStorage.setItem(LS.atual, id);
    const p = perfisConhecidos.find((x) => x.id === id);
    if (p && !perfisLocais.some((x) => x.id === id)) {
      const novos = [...perfisLocais, p];
      setPerfisLocais(novos);
      gravarJSON(LS.perfis, novos);
    }
    toast("Perfil atual: " + (p ? p.name : id));
  };
  const novoPerfil = () => {
    const nome = prompt("Nome do novo perfil:");
    if (!nome || !nome.trim()) return;
    const p = { id: uid(), name: nome.trim() };
    const novos = [...perfisLocais, p];
    setPerfisLocais(novos);
    gravarJSON(LS.perfis, novos);
    setPerfilId(p.id);
    localStorage.setItem(LS.atual, p.id);
    toast("Perfil criado: " + p.name);
  };
  const apagarAvaliacao = async (ev) => {
    if (ev.profileId !== perfil.id) { toast("Você só pode apagar a sua própria avaliação."); return; }
    if (!confirm("Apagar " + (ev.status === "quero-ver" ? "este filme do quero-ver" : "sua avaliação") + " de “" + ev.movie.title + "”?")) return;
    const tumba = { ...ev, deleted: true, updatedAt: agoraISO() };
    setAvaliacoes((antes) => {
      const lista = antes.filter((e) => e.id !== ev.id);
      persistirCache(lista);
      return lista;
    });
    setDetalhe(null);
    await publicar(tumba, true);
    toast("Apagado.");
  };
  const queroVer = async (filme, existente) => {
    const ev = {
      id: existente ? existente.id : uid(),
      profileId: perfil.id, profileName: perfil.name, status: "quero-ver",
      movie: {
        id: filme.id, title: filme.title, originalTitle: filme.originalTitle, year: filme.year,
        poster: filme.poster, background: filme.background || "", genres: filme.genres || [],
        genresEn: filme.genresEn || [], director: filme.director || "", runtime: filme.runtime || "",
        imdbRating: filme.imdbRating || "", descriptionPt: filme.descriptionPt || "", trailerYtId: filme.trailerYtId || "",
      },
      answers: {}, score: null, base: null, lacracoes: 0, review: "", favorite: false,
      watchedWhere: "", watchedDate: "",
      createdAt: existente?.createdAt || agoraISO(), updatedAt: agoraISO(),
    };
    setDetalhe(null);
    await salvarAvaliacao(ev, true);
    toast("“" + filme.title + "” entrou no seu quero-ver.");
    setAba("biblioteca");
  };

  /* Explorar */
  const [filmesExplorar, setFilmesExplorar] = useState([]);
  const [tituloExplorar, setTituloExplorar] = useState("Populares");
  const [statusExplorar, setStatusExplorar] = useState("Carregando…");
  const [genero, setGenero] = useState("");
  const [busca, setBusca] = useState("");
  const [modoExplorar, setModoExplorar] = useState("populares");
  const carregarExplorar = useCallback(async (modo, generoEn, termo) => {
    setStatusExplorar("Carregando…");
    try {
      let metas;
      if (modo === "busca") metas = await buscarTitulo(termo);
      else if (generoEn) metas = await catalogoGenero(generoEn);
      else metas = await catalogoPopulares();
      let filmes = metas.map((m, i) => normalizarMeta(m, modo === "busca" && i === 0 ? termo : ""));
      if (modo === "lancamentos") filmes = [...filmes].sort((a, b) => String(b.year).localeCompare(String(a.year)));
      setFilmesExplorar(filmes.slice(0, 36));
      setStatusExplorar(filmes.length ? "" : "Nada encontrado por aqui.");
    } catch (e) {
      setFilmesExplorar([]);
      setStatusExplorar("Não consegui carregar o catálogo: " + e.message);
    }
  }, []);
  useEffect(() => { carregarExplorar("populares", "", ""); }, [carregarExplorar]);
  useEffect(() => {
    const tecla = (e) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable)) return;
      const campo = document.querySelector(".busca input");
      if (campo) { e.preventDefault(); campo.focus(); campo.select(); }
    };
    addEventListener("keydown", tecla);
    return () => removeEventListener("keydown", tecla);
  }, []);
  const submeterBusca = (e) => {
    e.preventDefault();
    const termo = busca.trim();
    if (!termo) {
      setModoExplorar("populares"); setGenero(""); setTituloExplorar("Populares");
      carregarExplorar("populares", "", "");
      return;
    }
    setModoExplorar("busca");
    setTituloExplorar("Resultados para “" + termo + "”");
    carregarExplorar("busca", "", termo);
  };
  const escolherGenero = (en, pt) => {
    setGenero(en); setModoExplorar("genero");
    setTituloExplorar(en ? pt : "Populares");
    carregarExplorar("genero", en, "");
  };
  const verLancamentos = () => {
    setModoExplorar("lancamentos"); setGenero(""); setTituloExplorar("Lançamentos");
    carregarExplorar("lancamentos", "", "");
  };
  const destaque = modoExplorar === "populares" && filmesExplorar.length
    ? filmesExplorar.find((f) => f.background) || filmesExplorar[0] : null;
  const [filtrosExp, setFiltrosExp] = useState({ decada: "todas", imdb: "todos", avaliacao: "todas" });
  const decadasExp = useMemo(() => {
    const mapa = new Map();
    for (const f of filmesExplorar) {
      const ano = parseInt(f.year, 10);
      if (!ano) continue;
      const d = String(Math.floor(ano / 10) * 10);
      mapa.set(d, (mapa.get(d) || 0) + 1);
    }
    return [...mapa.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [filmesExplorar]);
  const filmesVisiveis = useMemo(() => filmesExplorar.filter((f) => {
    if (filtrosExp.decada !== "todas") {
      const ano = parseInt(f.year, 10);
      if (!ano || String(Math.floor(ano / 10) * 10) !== filtrosExp.decada) return false;
    }
    if (filtrosExp.imdb !== "todos" && !(parseFloat(f.imdbRating) >= parseFloat(filtrosExp.imdb))) return false;
    const avaliado = avaliacoes.some((e) => e.movie.id === f.id && e.status !== "quero-ver");
    if (filtrosExp.avaliacao === "avaliados" && !avaliado) return false;
    if (filtrosExp.avaliacao === "nao-avaliados" && avaliado) return false;
    return true;
  }), [filmesExplorar, filtrosExp, avaliacoes]);
  const filtrosExpAtivos = Object.values(filtrosExp).filter((v) => v !== "todas" && v !== "todos").length;

  /* Biblioteca: filtros inteligentes combináveis */
  const [filtrosBib, setFiltrosBib] = useState({
    perfil: "todos", selo: "todos", faixa: "todas", genero: "todos", decada: "todas", status: "todos",
  });
  const [buscaBib, setBuscaBib] = useState("");
  const [ordemBib, setOrdemBib] = useState("recentes");
  const generosBib = useMemo(() => {
    const mapa = new Map();
    for (const ev of avaliacoes) for (const g of ev.movie.genres || []) mapa.set(g, (mapa.get(g) || 0) + 1);
    return [...mapa.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [avaliacoes]);
  const decadasBib = useMemo(() => {
    const mapa = new Map();
    for (const ev of avaliacoes) {
      const ano = parseInt(ev.movie.year, 10);
      if (!ano) continue;
      const d = String(Math.floor(ano / 10) * 10);
      mapa.set(d, (mapa.get(d) || 0) + 1);
    }
    return [...mapa.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [avaliacoes]);
  const contarBib = useCallback((teste) => avaliacoes.filter(teste).length, [avaliacoes]);
  const listaBib = useMemo(() => {
    const termo = buscaBib.trim().toLowerCase();
    let lista = avaliacoes.filter((ev) => {
      if (filtrosBib.perfil !== "todos" && ev.profileId !== filtrosBib.perfil) return false;
      if (filtrosBib.status === "favoritos" && !ev.favorite) return false;
      if (filtrosBib.status === "quero-ver" && ev.status !== "quero-ver") return false;
      if (filtrosBib.status === "avaliados" && ev.status === "quero-ver") return false;
      if (filtrosBib.selo === "otimo" && !(ev.score >= 8.5)) return false;
      if (filtrosBib.selo === "aprovado" && !(ev.score >= 6 && ev.score < 8.5)) return false;
      if (filtrosBib.selo === "lacracao" && !((ev.lacracoes || 0) >= 2)) return false;
      if (filtrosBib.faixa !== "todas") {
        if (ev.score === null || ev.score === undefined) return false;
        const [min, max] = filtrosBib.faixa.split("-").map(Number);
        if (ev.score < min || ev.score > max) return false;
      }
      if (filtrosBib.genero !== "todos" && !(ev.movie.genres || []).includes(filtrosBib.genero)) return false;
      if (filtrosBib.decada !== "todas") {
        const ano = parseInt(ev.movie.year, 10);
        if (!ano || String(Math.floor(ano / 10) * 10) !== filtrosBib.decada) return false;
      }
      if (termo && !ev.movie.title.toLowerCase().includes(termo) &&
          !(ev.movie.originalTitle || "").toLowerCase().includes(termo) &&
          !ev.profileName.toLowerCase().includes(termo) &&
          !(ev.movie.genres || []).join(" ").toLowerCase().includes(termo)) return false;
      return true;
    });
    if (ordemBib === "nota-maior") lista = [...lista].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    if (ordemBib === "nota-menor") lista = [...lista].sort((a, b) => (a.score ?? 99) - (b.score ?? 99));
    if (ordemBib === "titulo") lista = [...lista].sort((a, b) => a.movie.title.localeCompare(b.movie.title));
    if (ordemBib === "ano-novo") lista = [...lista].sort((a, b) => String(b.movie.year).localeCompare(String(a.movie.year)));
    if (ordemBib === "ano-velho") lista = [...lista].sort((a, b) => String(a.movie.year).localeCompare(String(b.movie.year)));
    return lista;
  }, [avaliacoes, filtrosBib, buscaBib, ordemBib]);
  const filtrosBibAtivos = Object.values(filtrosBib).filter((v) => v !== "todos" && v !== "todas").length;
  const limparFiltrosBib = () => {
    setFiltrosBib({ perfil: "todos", selo: "todos", faixa: "todas", genero: "todos", decada: "todas", status: "todos" });
    setBuscaBib("");
  };
  const itemFiltro = (campo, valor, rotulo, icone, contador) =>
    (contador === 0 && filtrosBib[campo] !== valor) ? null : ({
      rotulo, icone, contador, marcado: filtrosBib[campo] === valor,
      acao: () => setFiltrosBib((f) => ({ ...f, [campo]: valor })),
    });
  /* Chips só dos filtros ativos, cada um removível num toque. */
  const rotuloSelo = { otimo: "Ótimo filme", aprovado: "Filme aprovado", lacracao: "Lacração alta" };
  const rotuloStatus = { avaliados: "Só avaliados", favoritos: "Só favoritos", "quero-ver": "Só quero-ver" };
  const chipsAtivosBib = [
    ...(filtrosBib.perfil !== "todos" ? [{ rotulo: "Perfil: " + (perfisConhecidos.find((x) => x.id === filtrosBib.perfil)?.name || filtrosBib.perfil),
      limpar: () => setFiltrosBib((f) => ({ ...f, perfil: "todos" })) }] : []),
    ...(filtrosBib.selo !== "todos" ? [{ rotulo: rotuloSelo[filtrosBib.selo],
      limpar: () => setFiltrosBib((f) => ({ ...f, selo: "todos" })) }] : []),
    ...(filtrosBib.faixa !== "todas" ? [{ rotulo: "Nota " + filtrosBib.faixa.replace("-", " a ").replace(".", ","),
      limpar: () => setFiltrosBib((f) => ({ ...f, faixa: "todas" })) }] : []),
    ...(filtrosBib.genero !== "todos" ? [{ rotulo: filtrosBib.genero,
      limpar: () => setFiltrosBib((f) => ({ ...f, genero: "todos" })) }] : []),
    ...(filtrosBib.decada !== "todas" ? [{ rotulo: "Anos " + filtrosBib.decada,
      limpar: () => setFiltrosBib((f) => ({ ...f, decada: "todas" })) }] : []),
    ...(filtrosBib.status !== "todos" ? [{ rotulo: rotuloStatus[filtrosBib.status],
      limpar: () => setFiltrosBib((f) => ({ ...f, status: "todos" })) }] : []),
    ...(buscaBib.trim() ? [{ rotulo: "“" + buscaBib.trim() + "”", limpar: () => setBuscaBib("") }] : []),
  ];

  return html`<div>
    <header class="topo">
      <div class="topo-esquerda">
        <${Dropdown} alinhamento="esquerda" classeBotao="btn-icone" titulo="Menu principal" itens=${[
          { cabecalho: "Navegar" },
          { rotulo: "Explorar", icone: "bussola", marcado: aba === "explorar", acao: () => setAba("explorar") },
          { rotulo: "Biblioteca global", icone: "biblioteca", marcado: aba === "biblioteca", contador: avaliacoes.length, acao: () => setAba("biblioteca") },
          { rotulo: "Estatísticas", icone: "grafico", marcado: aba === "estatisticas", acao: () => setAba("estatisticas") },
          { separador: true },
          { rotulo: "Cadastrar filme manualmente", icone: "mais", acao: () => setManualAberto(true) },
          { rotulo: "Configurações", icone: "engrenagem", acao: () => setConfigAberta(true) },
        ]}><${Icone} nome="menu" tamanho=${22} /><//>
        <button type="button" class="marca" onClick=${() => setAba("explorar")} aria-label="Aplicativo de Filmes — ir para Explorar">
          <span class="marca-icone"><${Icone} nome="play" tamanho=${17} /></span>
          <span class="marca-texto"><strong>Aplicativo de Filmes</strong><small>avaliações por perfil</small></span>
        </button>
      </div>
      <div class="perfil-box">
        <span class="db-status" title=${dbInfo.texto}>
          <span class=${"db-ponto " + (dbInfo.estado === "ok" ? "ok" : dbInfo.estado === "erro" ? "erro" : "")}></span>
          <span class="sub db-rotulo">${dbInfo.estado === "ok" ? "banco público ativo" : dbInfo.estado === "erro" ? "modo local" : "conectando…"}</span>
        </span>
        <${Dropdown} alinhamento="direita" classeBotao="btn-perfil" titulo="Perfil atual e troca de perfil" itens=${[
          { cabecalho: "Avaliando como" },
          ...perfisConhecidos.map((p) => ({
            rotulo: p.name, avatar: p.name, marcado: p.id === perfil.id,
            detalhe: avaliacoes.filter((e) => e.profileId === p.id).length + " registro(s)",
            acao: () => trocarPerfil(p.id),
          })),
          { separador: true },
          { rotulo: "Criar novo perfil", icone: "mais", acao: novoPerfil },
        ]}>
          <${Avatar} nome=${perfil.name} tamanho=${34} />
          <span class="perfil-nome">${perfil.name}</span>
        <//>
      </div>
    </header>

    <nav class="abas" role="tablist" aria-label="Seções do aplicativo">
      ${[["explorar", "Explorar", "bussola"], ["biblioteca", "Biblioteca", "biblioteca"],
          ...(avaliacoes.some((e) => e.status !== "quero-ver") ? [["estatisticas", "Estatísticas", "grafico"]] : [])]
        .map(([id, rotulo, icone]) => html`
        <button key=${id} type="button" role="tab" aria-selected=${aba === id} aria-label=${rotulo} title=${rotulo}
          class=${"aba" + (aba === id ? " ativa" : "")} onClick=${() => setAba(id)}>
          <${Icone} nome=${icone} tamanho=${19} /><span class="texto-aba">${rotulo}</span>
          ${id === "biblioteca" && avaliacoes.length ? html`<span class="contador">${avaliacoes.length}</span>` : null}
        </button>`)}
    </nav>

    <main>
      ${aba === "explorar" ? html`<section>
        <form class="busca" onSubmit=${submeterBusca}>
          <input type="search" value=${busca} onInput=${(e) => setBusca(e.target.value)}
            placeholder="Buscar filme pelo título em qualquer idioma…" autoComplete="off" aria-label="Buscar filme pelo título" />
          <button class="btn btn-primario btn-busca" type="submit" aria-label="Buscar"><${Icone} nome="busca" tamanho=${20} /><span>Buscar</span></button>
        </form>
        ${modoExplorar === "populares" && !busca ? html`<p class="dica">Ex.: “Xamã: O Exorcista Pagão”, “Um Sonho de Liberdade”, “El laberinto del fauno”.<span class="dica-teclado"> Aperte <kbd>/</kbd> para buscar.</span></p>` : null}
        <div class="barra-filtros">
          <div class="chips chips-rolagem">
            <button type="button" class=${"chip" + (modoExplorar === "populares" ? " ativo" : "")}
              onClick=${() => escolherGenero("", "Populares")}><${Icone} nome="chama" tamanho=${17} />Populares</button>
            <button type="button" class=${"chip" + (modoExplorar === "lancamentos" ? " ativo" : "")}
              onClick=${verLancamentos}><${Icone} nome="novidade" tamanho=${17} />Lançamentos</button>
            <${Dropdown} rotulo=${genero && modoExplorar === "genero" ? (GENEROS.find(([, en]) => en === genero)?.[0] || "Gêneros") : "Gêneros"}
              icone="filme" classeBotao=${"chip chip-dropdown" + (modoExplorar === "genero" && genero ? " ativo" : "")} itens=${[
              { cabecalho: "Filtrar por gênero" },
              { rotulo: "Todos os gêneros", icone: "globo", marcado: modoExplorar !== "genero" || !genero, acao: () => escolherGenero("", "Populares") },
              ...GENEROS.filter(([, en]) => en).map(([pt, en]) => ({
                rotulo: pt, marcado: genero === en && modoExplorar === "genero", acao: () => escolherGenero(en, pt),
              })),
            ]} />
          </div>
          <div class="filtros-acoes">
            ${filmesExplorar.length ? html`<${Dropdown} rotulo=${"Filtros" + (filtrosExpAtivos ? " (" + filtrosExpAtivos + ")" : "")} icone="filtro"
              alinhamento="direita" classeBotao=${"btn btn-mini btn-dropdown" + (filtrosExpAtivos ? " com-filtro" : "")} itens=${[
              { cabecalho: "Década" },
              ...(filtrosExp.decada !== "todas" ? [{ rotulo: "Todas as décadas", contador: filmesExplorar.length,
                acao: () => setFiltrosExp((f) => ({ ...f, decada: "todas" })) }] : []),
              ...decadasExp.map(([d, qtd]) => ({
                rotulo: "Anos " + d, marcado: filtrosExp.decada === d, contador: qtd,
                acao: () => setFiltrosExp((f) => ({ ...f, decada: d })),
              })),
              { separador: true },
              { cabecalho: "Nota IMDb mínima" },
              ...[["todos", "Qualquer nota"], ["6", "6,0 ou mais"], ["7", "7,0 ou mais"], ["8", "8,0 ou mais"]]
                .map(([v, r]) => ({ v, r, qtd: v === "todos" ? filmesExplorar.length
                  : filmesExplorar.filter((f) => parseFloat(f.imdbRating) >= parseFloat(v)).length }))
                .filter(({ v, qtd }) => (v === "todos" ? filtrosExp.imdb !== "todos" : qtd > 0 || filtrosExp.imdb === v))
                .map(({ v, r, qtd }) => ({
                  rotulo: r, marcado: filtrosExp.imdb === v, contador: qtd,
                  acao: () => setFiltrosExp((f) => ({ ...f, imdb: v })),
                })),
              { separador: true },
              { cabecalho: "Avaliações" },
              ...[["todas", "Todos"], ["avaliados", "Já avaliados"], ["nao-avaliados", "Ainda não avaliados"]]
                .map(([v, r]) => ({ v, r, qtd: filmesExplorar.filter((f) => {
                  const av = avaliacoes.some((e) => e.movie.id === f.id && e.status !== "quero-ver");
                  return v === "todas" ? true : v === "avaliados" ? av : !av;
                }).length }))
                .filter(({ v, qtd }) => (v === "todas" ? filtrosExp.avaliacao !== "todas" : qtd > 0 || filtrosExp.avaliacao === v))
                .map(({ v, r, qtd }) => ({
                  rotulo: r, marcado: filtrosExp.avaliacao === v, contador: qtd,
                  acao: () => setFiltrosExp((f) => ({ ...f, avaliacao: v })),
                })),
              ...(filtrosExpAtivos ? [{ separador: true },
                { rotulo: "Limpar filtros", icone: "fechar", acao: () => setFiltrosExp({ decada: "todas", imdb: "todos", avaliacao: "todas" }) }] : []),
            ]} />` : null}
          </div>
        </div>
        ${filtrosExpAtivos ? html`<div class="chips chips-ativos">
          ${filtrosExp.decada !== "todas" ? html`<button type="button" class="chip ativo" aria-label="Remover filtro de década"
            onClick=${() => setFiltrosExp((f) => ({ ...f, decada: "todas" }))}>Anos ${filtrosExp.decada}<${Icone} nome="fechar" tamanho=${14} /></button>` : null}
          ${filtrosExp.imdb !== "todos" ? html`<button type="button" class="chip ativo" aria-label="Remover filtro de nota IMDb"
            onClick=${() => setFiltrosExp((f) => ({ ...f, imdb: "todos" }))}>IMDb ${filtrosExp.imdb.replace(".", ",")}+<${Icone} nome="fechar" tamanho=${14} /></button>` : null}
          ${filtrosExp.avaliacao !== "todas" ? html`<button type="button" class="chip ativo" aria-label="Remover filtro de avaliações"
            onClick=${() => setFiltrosExp((f) => ({ ...f, avaliacao: "todas" }))}>${filtrosExp.avaliacao === "avaliados" ? "Já avaliados" : "Ainda não avaliados"}<${Icone} nome="fechar" tamanho=${14} /></button>` : null}
        </div>` : null}
        ${destaque ? html`<div class="hero" onClick=${() => setDetalhe(destaque)}>
          ${destaque.background ? html`<img class="fundo" src=${destaque.background} alt="" />` : null}
          <div class="veu"></div>
          <div class="hero-info">
            <div class="rotulo"><${Icone} nome="chama" tamanho=${15} />Destaque</div>
            <h2>${destaque.title}</h2>
            <div class="sub">${destaque.year || ""}${destaque.genres.length ? " · " + destaque.genres.join(", ") : ""}${destaque.imdbRating ? " · IMDb " + destaque.imdbRating : ""}</div>
          </div>
        </div>` : null}
        <div class="linha-titulo">
          <h2>${tituloExplorar}</h2>
          <button class="btn btn-mini" type="button" title="Cadastrar filme manualmente" aria-label="Cadastrar filme manualmente" onClick=${() => setManualAberto(true)}><${Icone} nome="mais" tamanho=${17} /><span class="texto-botao">Cadastrar manualmente</span></button>
        </div>
        ${statusExplorar === "Carregando…"
          ? html`<div class="grid">${Array.from({ length: 12 }).map((_, i) => html`<div key=${i} class="skeleton"></div>`)}</div>`
          : filmesVisiveis.length ? html`<div>
              <p class="sub resultado-contagem">${filmesVisiveis.length} filme(s)${filtrosExpAtivos ? " com os filtros atuais" : ""}</p>
              <div class="grid">${filmesVisiveis.map((f) => html`
                <${CartaoFilme} key=${f.id} filme=${f} avaliacoes=${avaliacoes} onAbrir=${setDetalhe}
                  onAvaliar=${(filme) => setQuestionario({ filme, existente: avaliacoes.find((e) => e.movie.id === filme.id && e.profileId === perfil.id && e.status !== "quero-ver") || null })}
                  onQueroVer=${(filme) => queroVer(filme, avaliacoes.find((e) => e.movie.id === filme.id && e.profileId === perfil.id))} />`)}</div>
            </div>`
          : filmesExplorar.length ? html`<div class="vazio">
              <${Icone} nome="filtro" tamanho=${40} />
              <p>Nenhum filme passa nos filtros atuais.</p>
              <button class="btn btn-mini" type="button" onClick=${() => setFiltrosExp({ decada: "todas", imdb: "todos", avaliacao: "todas" })}>Limpar filtros</button>
            </div>` : null}
        ${statusExplorar && statusExplorar !== "Carregando…" ? html`<p class="status">${statusExplorar}
          ${modoExplorar === "busca" ? html` <button class="btn btn-mini" type="button" onClick=${() => setManualAberto(true)}>Cadastrar manualmente</button>` : null}
        </p>` : null}
      </section>` : null}

      ${aba === "biblioteca" ? html`<section>
        <div class="linha-titulo">
          <h2 class="titulo-icone"><${Icone} nome="biblioteca" tamanho=${24} />Biblioteca global</h2>
          ${avaliacoes.length ? html`<span class="busca-mini">
            <${Icone} nome="busca" tamanho=${18} />
            <input type="search" value=${buscaBib} onInput=${(e) => setBuscaBib(e.target.value)}
              placeholder="Filme, gênero ou quem avaliou…" aria-label="Filtrar biblioteca" />
          </span>` : null}
        </div>
        ${avaliacoes.length ? html`<p class="sub">Um banco só para todo mundo: cada avaliação fica no perfil de quem avaliou e todos veem tudo.
          Mostrando <strong>${listaBib.length}</strong> de ${avaliacoes.length} registro(s).</p>` : null}
        ${avaliacoes.length ? html`<div class="barra-filtros">
          <div class="chips chips-rolagem">
            <button type="button" class=${"chip" + (!filtrosBibAtivos && !buscaBib ? " ativo" : "")}
              onClick=${limparFiltrosBib}><${Icone} nome="globo" tamanho=${17} />Todos (${avaliacoes.length})</button>
            ${contarBib((e) => e.profileId === perfil.id) || filtrosBib.perfil === perfil.id ? html`<button type="button" class=${"chip" + (filtrosBib.perfil === perfil.id ? " ativo" : "")}
              onClick=${() => setFiltrosBib((f) => ({ ...f, perfil: f.perfil === perfil.id ? "todos" : perfil.id }))}>
              <${Avatar} nome=${perfil.name} tamanho=${20} />Meu perfil (${contarBib((e) => e.profileId === perfil.id)})</button>` : null}
            ${contarBib((e) => e.favorite) || filtrosBib.status === "favoritos" ? html`<button type="button" class=${"chip" + (filtrosBib.status === "favoritos" ? " ativo" : "")}
              onClick=${() => setFiltrosBib((f) => ({ ...f, status: f.status === "favoritos" ? "todos" : "favoritos" }))}>
              <${Icone} nome="estrela" tamanho=${17} />Favoritos (${contarBib((e) => e.favorite)})</button>` : null}
            ${contarBib((e) => e.status === "quero-ver") || filtrosBib.status === "quero-ver" ? html`<button type="button" class=${"chip" + (filtrosBib.status === "quero-ver" ? " ativo" : "")}
              onClick=${() => setFiltrosBib((f) => ({ ...f, status: f.status === "quero-ver" ? "todos" : "quero-ver" }))}>
              <${Icone} nome="marcador" tamanho=${17} />Quero ver (${contarBib((e) => e.status === "quero-ver")})</button>` : null}
          </div>
          <div class="filtros-acoes">
            <${Dropdown} rotulo=${"Filtros" + (filtrosBibAtivos ? " (" + filtrosBibAtivos + ")" : "")} icone="filtro"
              alinhamento="direita" classeBotao=${"btn btn-mini btn-dropdown" + (filtrosBibAtivos ? " com-filtro" : "")} itens=${[
              { cabecalho: "Perfil" },
              ...(filtrosBib.perfil !== "todos" ? [itemFiltro("perfil", "todos", "Todos os perfis", "usuarios", avaliacoes.length)] : []),
              ...perfisConhecidos.filter((p) => contarBib((e) => e.profileId === p.id)).map((p) =>
                ({ ...itemFiltro("perfil", p.id, p.name + (p.id === perfil.id ? " (você)" : ""), null, contarBib((e) => e.profileId === p.id)), avatar: p.name })),
              { separador: true },
              { cabecalho: "Selo" },
              ...(filtrosBib.selo !== "todos" ? [itemFiltro("selo", "todos", "Qualquer selo", "filme", avaliacoes.length)] : []),
              itemFiltro("selo", "otimo", "Ótimo filme (8,5+)", "trofeu", contarBib((e) => e.score >= 8.5)),
              itemFiltro("selo", "aprovado", "Filme aprovado (6–8,4)", "check-circulo", contarBib((e) => e.score >= 6 && e.score < 8.5)),
              itemFiltro("selo", "lacracao", "Lacração alta (2+)", "megafone", contarBib((e) => (e.lacracoes || 0) >= 2)),
              { separador: true },
              { cabecalho: "Faixa de nota" },
              ...(filtrosBib.faixa !== "todas" ? [itemFiltro("faixa", "todas", "Todas as notas", "grafico", contarBib((e) => e.score !== null && e.score !== undefined))] : []),
              itemFiltro("faixa", "8.5-10", "8,5 a 10", null, contarBib((e) => e.score >= 8.5)),
              itemFiltro("faixa", "6-8.4", "6,0 a 8,4", null, contarBib((e) => e.score >= 6 && e.score < 8.5)),
              itemFiltro("faixa", "4-5.9", "4,0 a 5,9", null, contarBib((e) => e.score >= 4 && e.score < 6)),
              itemFiltro("faixa", "0-3.9", "0 a 3,9", null, contarBib((e) => e.score !== null && e.score !== undefined && e.score < 4)),
              ...(generosBib.length ? [{ separador: true }, { cabecalho: "Gênero" },
                ...(filtrosBib.genero !== "todos" ? [itemFiltro("genero", "todos", "Todos os gêneros", "globo", avaliacoes.length)] : []),
                ...generosBib.map(([g, qtd]) => itemFiltro("genero", g, g, null, qtd))] : []),
              ...(decadasBib.length ? [{ separador: true }, { cabecalho: "Década" },
                ...(filtrosBib.decada !== "todas" ? [itemFiltro("decada", "todas", "Todas as décadas", "calendario", avaliacoes.length)] : []),
                ...decadasBib.map(([d, qtd]) => itemFiltro("decada", d, "Anos " + d, null, qtd))] : []),
              { separador: true },
              { cabecalho: "Status" },
              ...(filtrosBib.status !== "todos" ? [itemFiltro("status", "todos", "Avaliados e quero-ver", "olho", avaliacoes.length)] : []),
              itemFiltro("status", "avaliados", "Só avaliados", "check", contarBib((e) => e.status !== "quero-ver")),
              itemFiltro("status", "favoritos", "Só favoritos", "estrela", contarBib((e) => e.favorite)),
              itemFiltro("status", "quero-ver", "Só quero-ver", "marcador", contarBib((e) => e.status === "quero-ver")),
              ...(filtrosBibAtivos ? [{ separador: true },
                { rotulo: "Limpar todos os filtros", icone: "fechar", acao: limparFiltrosBib }] : []),
            ]} />
            ${listaBib.length > 1 ? html`<${Dropdown} icone="ordenar" alinhamento="direita" classeBotao="btn btn-mini btn-dropdown"
              rotulo=${{ recentes: "Mais recentes", "nota-maior": "Nota maior", "nota-menor": "Nota menor", titulo: "Título A–Z", "ano-novo": "Ano: mais novo", "ano-velho": "Ano: mais antigo" }[ordemBib]}
              itens=${[
                { cabecalho: "Ordenar por" },
                ...[["recentes", "Mais recentes", "relogio"], ["nota-maior", "Nota maior", "grafico"],
                    ["nota-menor", "Nota menor", "grafico"], ["titulo", "Título A–Z", "filme"],
                    ["ano-novo", "Ano: mais novo", "calendario"], ["ano-velho", "Ano: mais antigo", "calendario"]]
                  .map(([v, r, ic]) => ({ rotulo: r, icone: ic, marcado: ordemBib === v, acao: () => setOrdemBib(v) })),
              ]} />` : null}
          </div>
        </div>` : null}
        ${chipsAtivosBib.length ? html`<div class="chips chips-ativos">
          ${chipsAtivosBib.map((chip) => html`<button key=${chip.rotulo} type="button" class="chip ativo"
            aria-label=${"Remover filtro " + chip.rotulo} onClick=${chip.limpar}>
            ${chip.rotulo}<${Icone} nome="fechar" tamanho=${14} /></button>`)}
        </div>` : null}
        <div class="grid">${listaBib.map((ev) => html`
          <${CartaoAvaliacao} key=${ev.id} ev=${ev} perfil=${perfil} onAbrir=${setDetalhe}
            onAvaliar=${(filme, existente) => setQuestionario({ filme, existente })}
            onApagar=${apagarAvaliacao} />`)}</div>
        ${!listaBib.length ? html`<div class="vazio">
          <${Icone} nome=${avaliacoes.length ? "filtro" : "biblioteca"} tamanho=${40} />
          <p>${avaliacoes.length ? "Nenhuma avaliação passa nos filtros atuais." : "Nenhuma avaliação ainda."}</p>
          ${avaliacoes.length
            ? html`<button class="btn btn-mini" type="button" onClick=${limparFiltrosBib}>Limpar filtros</button>`
            : html`<button class="btn btn-primario" type="button" onClick=${() => setAba("explorar")}>
                <${Icone} nome="bussola" tamanho=${17} />Explorar filmes para avaliar</button>`}
        </div>` : null}
      </section>` : null}

      ${aba === "estatisticas" ? html`<section>
        <h2 class="titulo-icone"><${Icone} nome="grafico" tamanho=${24} />Estatísticas globais</h2>
        <${Estatisticas} avaliacoes=${avaliacoes} onExplorar=${() => setAba("explorar")} />
      </section>` : null}
    </main>

    <footer>Catálogo gratuito Cinemeta · Sinopses em PT-BR quando possível</footer>

    ${detalhe ? html`<${Detalhe} filme=${detalhe} avaliacoes=${avaliacoes} perfil=${perfil}
      onFechar=${() => setDetalhe(null)}
      onAbrirFilme=${(f) => setDetalhe(f)}
      onAvaliar=${(filme, existente) => { setDetalhe(null); setQuestionario({ filme, existente }); }}
      onQueroVer=${queroVer}
      onApagar=${apagarAvaliacao} />` : null}

    ${questionario ? html`<${Questionario} filme=${questionario.filme} existente=${questionario.existente} perfil=${perfil}
      onFechar=${() => setQuestionario(null)}
      onSalvar=${async (ev) => { setQuestionario(null); setAba("biblioteca"); await salvarAvaliacao(ev); }} />` : null}

    ${manualAberto ? html`<${CadastroManual} tituloInicial=${busca.trim()}
      onFechar=${() => setManualAberto(false)}
      onContinuar=${(filme) => { setManualAberto(false); setQuestionario({ filme, existente: null }); }} />` : null}

    ${configAberta ? html`<${Configuracoes} dbInfo=${dbInfo} avaliacoes=${avaliacoes}
      onFechar=${() => setConfigAberta(false)} toast=${toast}
      onImportar=${async (lista) => { for (const ev of lista) if (ev && ev.id && ev.movie) await salvarAvaliacao(ev, true); }} />` : null}

    ${toastMsg ? html`<div class="toast" role="status">${toastMsg}</div>` : null}
  </div>`;
}

function CadastroManual({ tituloInicial, onFechar, onContinuar }) {
  const [titulo, setTitulo] = useState(tituloInicial || "");
  const [original, setOriginal] = useState("");
  const [ano, setAno] = useState("");
  const [capa, setCapa] = useState("");
  const [sinopse, setSinopse] = useState("");
  return html`<${Modal} onFechar=${onFechar}>
    <h2>Cadastrar filme manualmente</h2>
    <p class="sub">Para filme indie ou desconhecido que não está no catálogo.</p>
    <div class="campo"><label>Título</label>
      <input value=${titulo} onInput=${(e) => setTitulo(e.target.value)} placeholder="Título do filme" /></div>
    <div class="campo"><label>Título original (opcional)</label>
      <input value=${original} onInput=${(e) => setOriginal(e.target.value)} /></div>
    <div class="campo-linha">
      <div class="campo"><label>Ano</label>
        <input value=${ano} onInput=${(e) => setAno(e.target.value)} inputMode="numeric" placeholder="2025" /></div>
      <div class="campo"><label>URL da capa (opcional)</label>
        <input value=${capa} onInput=${(e) => setCapa(e.target.value)} placeholder="https://…" /></div>
    </div>
    <div class="campo"><label>Sinopse em PT-BR (opcional)</label>
      <textarea rows="3" value=${sinopse} onInput=${(e) => setSinopse(e.target.value)}></textarea></div>
    <div class="acoes">
      ${titulo.trim() ? html`<button class="btn btn-primario" type="button"
        onClick=${() => onContinuar({
          id: "manual-" + uid(), title: titulo.trim(), originalTitle: original.trim() || titulo.trim(),
          year: ano.trim(), poster: capa.trim(), background: "", genres: [], genresEn: [],
          director: "", runtime: "", imdbRating: "", descriptionPt: sinopse.trim(),
        })}>Continuar para avaliar</button>` : null}
    </div>
  <//>`;
}

try {
  createRoot(document.getElementById("root")).render(html`<${App} />`);
  window.__afilmesMontado = true;
} catch (e) {
  document.getElementById("root").innerHTML =
    '<div class="boot"><div class="boot-logo boot-logo-erro">!</div>' +
    '<p>Algo falhou ao abrir o aplicativo.</p>' +
    '<button class="btn btn-primario" onclick="location.reload()">Recarregar</button></div>';
  console.error(e);
}
// Fundo 3D é enfeite: carrega depois, nunca bloqueia a interface.
setTimeout(() => { iniciarFundo3D(); }, 600);
