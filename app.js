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

function calcularNota(answers) {
  let favoraveis = 0, contadas = 0, lacracoes = 0, respondidas = 0;
  for (const q of PERGUNTAS) {
    const r = answers[q.id];
    if (r) respondidas++;
    if (q.tipo === "lacracao" && r === "sim") lacracoes++;
    if (q.tipo === "neutro" || q.tipo === "informativa" || !r || r === "nsei") continue;
    contadas++;
    if (r === q.favoravel) favoraveis++;
  }
  const base = contadas ? (favoraveis / contadas) * 10 : 0;
  const nota = Math.max(0, Math.min(10, base - lacracoes));
  return {
    nota: Math.round(nota * 10) / 10, base: Math.round(base * 10) / 10,
    lacracoes, favoraveis, contadas, respondidas,
  };
}
function selosDe(ev) {
  if (!ev || ev.score === null || ev.score === undefined) return [];
  const s = [];
  if (ev.score >= 8.5) s.push(["🏆 Ótimo filme", "selo-otimo"]);
  else if (ev.score >= 6) s.push(["✅ Filme aprovado", "selo-aprovado"]);
  if ((ev.lacracoes || 0) >= 2) s.push(["📣 Lacração alta", "selo-lacracao"]);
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
      genres: ["Terror"], director: "Eli Roth", runtime: "94 min", imdbRating: "5.9",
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
      genres: ["Terror"], director: "Eli Roth", runtime: "93 min", imdbRating: "5.5",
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

/* ---------------- Fundo 3D leve (Three.js): poeira dourada de cinema ---------------- */
async function iniciarFundo3D() {
  const canvas = document.getElementById("bg3d");
  if (!canvas) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let THREE;
  try { THREE = await import("./vendor/three.js"); } catch { return; }
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "low-power" });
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
    color: 0xf5c542, size: 0.07, transparent: true, opacity: 0.75,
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
function Selos({ ev, capa }) {
  const s = selosDe(ev);
  if (!s.length) return null;
  return html`<div class=${"selos" + (capa ? " selos-capa" : "")}>
    ${s.map(([t, c]) => html`<span key=${c} class=${"selo " + c}>${t}</span>`)}
  </div>`;
}
function Anel({ nota, mini }) {
  const p = nota === null || nota === undefined ? 0 : Math.max(0, Math.min(100, nota * 10));
  return html`<div class=${"anel" + (mini ? " mini" : "")}
    style=${{ "--p": p, "--cor-anel": corNota(nota || 0) }} aria-label=${"Nota " + fmtNota(nota)}>
    <div>${fmtNota(nota)}</div>
  </div>`;
}
function CartaoFilme({ filme, avaliacoes, onAbrir }) {
  const evs = avaliacoes.filter((e) => e.movie.id === filme.id && e.status !== "quero-ver");
  const melhor = evs.length ? Math.max(...evs.map((e) => e.score)) : null;
  const melhorEv = evs.find((e) => e.score === melhor);
  return html`<article class="cartao" tabIndex="0" onClick=${() => onAbrir(filme)}
      onKeyDown=${(e) => { if (e.key === "Enter") onAbrir(filme); }}>
    ${filme.poster
      ? html`<img loading="lazy" src=${filme.poster} alt=${"Capa de " + filme.title} />`
      : html`<div class="sem-capa">🎬</div>`}
    ${melhor !== null ? html`<span class=${"nota-badge " + classeNota(melhor)}>${fmtNota(melhor)}</span>` : null}
    ${melhorEv ? html`<${Selos} ev=${melhorEv} capa=${true} />` : null}
    <div class="info">
      <div class="titulo">${filme.title}</div>
      <div class="sub">${filme.originalTitle !== filme.title ? filme.originalTitle + " · " : ""}${filme.year || ""}${evs.length ? " · " + evs.length + " avaliação(ões)" : ""}</div>
      ${melhor !== null ? html`<div class=${"veredito " + classeNota(melhor)} style=${{ background: "none" }}>${veredito(melhor)}</div>` : null}
    </div>
  </article>`;
}
function CartaoAvaliacao({ ev, perfil, onAbrir }) {
  const queroVer = ev.status === "quero-ver";
  return html`<article class="cartao" tabIndex="0" onClick=${() => onAbrir(ev.movie)}
      onKeyDown=${(e) => { if (e.key === "Enter") onAbrir(ev.movie); }}>
    ${ev.movie.poster
      ? html`<img loading="lazy" src=${ev.movie.poster} alt=${"Capa de " + ev.movie.title} />`
      : html`<div class="sem-capa">🎬</div>`}
    ${queroVer
      ? html`<span class="nota-badge" style=${{ background: "#4da3ff", color: "#06263f" }}>👀</span>`
      : html`<span class=${"nota-badge " + classeNota(ev.score)}>${fmtNota(ev.score)}</span>`}
    ${!queroVer ? html`<${Selos} ev=${ev} capa=${true} />` : null}
    <div class="info">
      <div class="titulo">${ev.favorite ? "⭐ " : ""}${ev.movie.title}</div>
      <div class="sub">${queroVer ? "Quero ver · " : ""}Avaliação de ${ev.profileName}${ev.profileId === perfil.id ? " (você)" : ""}${!queroVer ? " · " + veredito(ev.score) : ""}</div>
      ${!queroVer ? html`<${Selos} ev=${ev} />` : null}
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
      <button class="modal-fechar" type="button" aria-label="Fechar" onClick=${onFechar}>✕</button>
      ${children}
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
      if (!String(filme.id).startsWith("manual-") && (!filme.description || !filme.director)) {
        try {
          const bruto = await detalheCatalogo(filme.id);
          if (!vivo) return;
          m = { ...normalizarMeta(bruto, filme.title !== filme.originalTitle ? filme.title : ""), descriptionPt: filme.descriptionPt };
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
      ${meta.poster ? html`<img src=${meta.poster} alt=${"Capa de " + meta.title} />` : html`<div class="sem-capa" style=${{ width: "190px" }}>🎬</div>`}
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
            : html`<p class="sinopse">Sem sinopse no catálogo.</p>`}
        <div class="acoes">
          <button class="btn btn-primario" type="button" onClick=${() => onAvaliar(meta, minha && minha.status !== "quero-ver" ? minha : null)}>
            ${minha && minha.status !== "quero-ver" ? "Editar minha avaliação" : "Avaliar filme"}</button>
          ${!minha || minha.status !== "quero-ver"
            ? html`<button class="btn" type="button" onClick=${() => onQueroVer(meta, minha)}>👀 Quero ver</button>` : null}
          ${minha ? html`<button class="btn btn-perigo" type="button" onClick=${() => onApagar(minha)}>Apagar ${minha.status === "quero-ver" ? "do quero-ver" : "minha avaliação"}</button>` : null}
        </div>
      </div>
    </div>

    <h3>Avaliações de todos (${avaliadas.length})</h3>
    ${avaliadas.length ? avaliadas.map((ev) => html`<div key=${ev.id} class="avaliacao-card">
      <div class="avaliacao-topo">
        <div>
          <strong>${ev.favorite ? "⭐ " : ""}${ev.profileName}</strong>${ev.profileId === perfil.id ? " (você)" : ""}
          <span class="sub"> · ${veredito(ev.score)} · base ${fmtNota(ev.base)} − ${ev.lacracoes} lacração(ões)</span>
          <${Selos} ev=${ev} />
          ${ev.review ? html`<p class="sinopse">${ev.review}</p>` : null}
          <p class="sub">${ev.watchedDate ? "Assistido em " + ev.watchedDate.split("-").reverse().join("/") : ""}${ev.watchedWhere ? " · onde: " + ev.watchedWhere : ""}</p>
        </div>
        <${Anel} nota=${ev.score} mini=${true} />
      </div>
      <div class="regua"><div class="marcador" style=${{ left: (ev.score * 10) + "%" }}></div></div>
      <div class="regua-legenda"><span>0</span><span>aprovado 6,0</span><span>ótimo 8,5</span><span>10</span></div>
    </div>`) : html`<p class="status">Ninguém avaliou ainda. Seja o primeiro!</p>`}
    ${evs.some((e) => e.status === "quero-ver")
      ? html`<p class="sub">👀 Querem ver: ${evs.filter((e) => e.status === "quero-ver").map((e) => e.profileName).join(", ")}</p>` : null}

    ${sugestoes.sequencias.length ? html`<h3>Sequências / franquia para avaliar</h3>
      <div class="grid-mini">${sugestoes.sequencias.map((f) => html`<${CartaoFilme} key=${f.id} filme=${f} avaliacoes=${avaliacoes} onAbrir=${onAbrirFilme} />`)}</div>` : null}
    ${sugestoes.parecidos.length ? html`<h3>Parecidos para avaliar</h3>
      <div class="grid-mini">${sugestoes.parecidos.map((f) => html`<${CartaoFilme} key=${f.id} filme=${f} avaliacoes=${avaliacoes} onAbrir=${onAbrirFilme} />`)}</div>` : null}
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
function Questionario({ filme, existente, perfil, onSalvar, onFechar }) {
  const [answers, setAnswers] = useState({ ...(existente ? existente.answers : {}) });
  const [review, setReview] = useState(existente?.review || "");
  const [onde, setOnde] = useState(existente?.watchedWhere || "");
  const [data, setData] = useState(existente?.watchedDate || new Date().toISOString().slice(0, 10));
  const [favorito, setFavorito] = useState(!!existente?.favorite);
  const [delta, setDelta] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const r = calcularNota(answers);
  const evPrevia = { score: r.nota, lacracoes: r.lacracoes };

  const responder = (q, valor) => {
    const antes = calcularNota(answers).nota;
    const novo = { ...answers };
    if (novo[q.id] === valor) delete novo[q.id]; else novo[q.id] = valor;
    const depois = calcularNota(novo).nota;
    setDelta(Math.round((depois - antes) * 10) / 10);
    setAnswers(novo);
  };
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
        imdbRating: filme.imdbRating || "", descriptionPt: filme.descriptionPt || "",
      },
      answers, score: r.nota, base: r.base, lacracoes: r.lacracoes,
      review: review.trim(), favorite: favorito,
      watchedWhere: onde.trim(), watchedDate: data,
      createdAt: existente?.createdAt || agoraISO(), updatedAt: agoraISO(),
    };
    await onSalvar(ev);
    setSalvando(false);
  };

  return html`<${Modal} onFechar=${onFechar}>
    <h2>${existente ? "Editar avaliação" : "Avaliar"}: ${filme.title}</h2>
    <div class="q-cabecalho">
      <${Anel} nota=${r.contadas ? r.nota : null} mini=${true} />
      <div class="q-info">
        <strong>${r.contadas ? veredito(r.nota) : "Responda para ver a nota"}</strong>
        ${delta !== null && delta !== 0
          ? html` <span class=${"delta " + (delta > 0 ? "sobe" : "desce")}>${delta > 0 ? "+" : ""}${fmtNota(delta)}</span>` : null}
        <div class="sub">base ${fmtNota(r.base)} (${r.favoraveis}/${r.contadas} favoráveis) − ${r.lacracoes} lacração(ões) · ${r.respondidas}/28 respondidas</div>
        <div class="progresso"><div style=${{ width: (r.respondidas / 28 * 100) + "%" }}></div></div>
      </div>
      <${Selos} ev=${evPrevia} />
    </div>
    <p class="sinopse">Responda sim, não ou não sei. A nota sai das respostas favoráveis e <strong>cada lacração marcada tira 1 ponto</strong>.
      Mulher protagonista sozinha não tira nota. Verde soma, vermelho derruba, listrado é lacração.</p>
    ${CATEGORIAS.map(([cat, qs]) => {
      const respondidasCat = qs.filter(([id]) => answers[id]).length;
      return html`<div key=${cat}>
        <div class="cat-titulo"><span>${cat}</span>
          <span class=${"cat-prog" + (respondidasCat === qs.length ? " completa" : "")}>
            ${respondidasCat}/${qs.length}${respondidasCat === qs.length ? " ✓ completa" : ""}</span>
        </div>
        ${qs.map(([id, texto]) => {
          const q = PERGUNTAS.find((p) => p.id === id);
          const valor = answers[id];
          const icone = !valor || valor === "nsei" ? "" :
            q.tipo === "lacracao" && valor === "sim" ? " 📣" :
            q.tipo === "neutro" || q.tipo === "informativa" ? " •" :
            valor === q.favoravel ? " ✓" : " ✕";
          return html`<div key=${id} class=${"pergunta " + classePergunta(q, valor)}>
            <span class="texto">${texto}${icone}</span>
            <span class="opcoes">
              ${[["sim", "Sim"], ["nao", "Não"], ["nsei", "Não sei"]].map(([v, rotulo]) => html`
                <button key=${v} type="button"
                  class=${"opcao " + (valor === v ? classeResposta(q, v) : "")}
                  onClick=${() => responder(q, v)}>${rotulo}</button>`)}
            </span>
          </div>`;
        })}
      </div>`;
    })}
    <div class="campo"><label>Resenha (opcional)</label>
      <textarea rows="4" value=${review} onInput=${(e) => setReview(e.target.value)} placeholder="O que você achou do filme?"></textarea></div>
    <div class="campo-linha">
      <div class="campo"><label>Onde assistiu</label>
        <input value=${onde} onInput=${(e) => setOnde(e.target.value)} placeholder="Max, HBO, cinema…" /></div>
      <div class="campo"><label>Data em que assistiu</label>
        <input type="date" value=${data} onInput=${(e) => setData(e.target.value)} /></div>
    </div>
    <label class="sub" style=${{ display: "flex", gap: ".5rem", alignItems: "center", cursor: "pointer" }}>
      <input type="checkbox" checked=${favorito} onChange=${(e) => setFavorito(e.target.checked)} /> ⭐ Marcar como favorito
    </label>
    <div class="resumo-nota">
      <span class=${"nota-grande " + classeNota(r.nota)}>${r.contadas ? fmtNota(r.nota) : "–"}</span>
      <span class="sub">${r.contadas ? veredito(r.nota) + " · avaliando como " + perfil.name : "Responda pelo menos uma pergunta que conta para a nota."}</span>
      <${Selos} ev=${evPrevia} />
      <button class="btn btn-primario" type="button" disabled=${!r.contadas || salvando}
        style=${{ marginLeft: "auto" }} onClick=${salvar}>${salvando ? "Salvando…" : "Salvar avaliação"}</button>
    </div>
  <//>`;
}

/* ---------------- Estatísticas globais ---------------- */
function Estatisticas({ avaliacoes }) {
  const avaliadas = avaliacoes.filter((e) => e.status !== "quero-ver" && e.score !== null && e.score !== undefined);
  if (!avaliadas.length) return html`<p class="status">Sem avaliações ainda.</p>`;
  const media = avaliadas.reduce((s, e) => s + e.score, 0) / avaliadas.length;
  const otimos = avaliadas.filter((e) => e.score >= 8.5).length;
  const aprovados = avaliadas.filter((e) => e.score >= 6).length;
  const lacracaoAlta = avaliadas.filter((e) => (e.lacracoes || 0) >= 2).length;
  const pct = (n) => Math.round(n / avaliadas.length * 100) + "%";
  const ranking = [...avaliadas].sort((a, b) => b.score - a.score).slice(0, 20);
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
      <div class="stat"><div class="valor">🏆 ${otimos}</div><div class="rotulo">Ótimo filme 8,5+ (${pct(otimos)})</div></div>
      <div class="stat"><div class="valor">✅ ${aprovados}</div><div class="rotulo">Filme aprovado 6+ (${pct(aprovados)})</div></div>
      <div class="stat"><div class="valor">📣 ${lacracaoAlta}</div><div class="rotulo">Lacração alta 2+ (${pct(lacracaoAlta)})</div></div>
    </div>
    <h3>Por perfil</h3>
    <table class="ranking"><thead><tr><th>Perfil</th><th>Avaliações</th><th>Média</th></tr></thead>
      <tbody>${porPerfil.map((p) => html`<tr key=${p.id}><td>${p.nome}</td><td>${p.qtd}</td>
        <td class=${classeNota(p.media)}><strong>${fmtNota(p.media)}</strong></td></tr>`)}</tbody></table>
    <h3>Respostas favoráveis por categoria</h3>
    ${porCategoria.map(({ cat, pct: p }) => html`<div key=${cat} class="barra-cat">
      <span>${cat}</span>
      <span class="progresso"><div style=${{ width: (p || 0) + "%" }}></div></span>
      <span class="sub">${p === null ? "–" : p + "%"}</span>
    </div>`)}
    <h3>Ranking global</h3>
    <table class="ranking"><thead><tr><th>#</th><th>Filme</th><th>Quem avaliou</th><th>Nota</th><th>Selos</th></tr></thead>
      <tbody>${ranking.map((ev, i) => html`<tr key=${ev.id}><td>${i + 1}</td><td>${ev.movie.title}</td>
        <td>${ev.profileName}</td><td class=${classeNota(ev.score)}><strong>${fmtNota(ev.score)}</strong></td>
        <td><${Selos} ev=${ev} /></td></tr>`)}</tbody></table>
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
    <h2>⚙️ Configurações</h2>
    <details class="config-secao" open>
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
        sozinha não tira nota. Selos: 🏆 Ótimo filme (8,5+), ✅ Filme aprovado (6+), 📣 Lacração alta (2+ lacrações).</p>
    </details>
    <details class="config-secao">
      <summary>Exportar / importar</summary>
      <div class="acoes">
        <button class="btn" type="button" onClick=${exportar}>Exportar avaliações (JSON)</button>
        <label class="btn" htmlFor="impInput">Importar JSON</label>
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
        imdbRating: filme.imdbRating || "", descriptionPt: filme.descriptionPt || "",
      },
      answers: {}, score: null, base: null, lacracoes: 0, review: "", favorite: false,
      watchedWhere: "", watchedDate: "",
      createdAt: existente?.createdAt || agoraISO(), updatedAt: agoraISO(),
    };
    setDetalhe(null);
    await salvarAvaliacao(ev, true);
    toast("“" + filme.title + "” entrou no seu quero-ver 👀");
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

  /* Biblioteca */
  const [filtroBib, setFiltroBib] = useState("todos");
  const [buscaBib, setBuscaBib] = useState("");
  const [ordemBib, setOrdemBib] = useState("recentes");
  const listaBib = useMemo(() => {
    const termo = buscaBib.trim().toLowerCase();
    let lista = avaliacoes.filter((ev) => {
      if (filtroBib === "favoritos" && !ev.favorite) return false;
      if (filtroBib === "quero-ver" && ev.status !== "quero-ver") return false;
      if (filtroBib !== "todos" && filtroBib !== "favoritos" && filtroBib !== "quero-ver" && ev.profileId !== filtroBib) return false;
      if (termo && !ev.movie.title.toLowerCase().includes(termo) &&
          !(ev.movie.originalTitle || "").toLowerCase().includes(termo) &&
          !ev.profileName.toLowerCase().includes(termo)) return false;
      return true;
    });
    if (ordemBib === "nota-maior") lista = [...lista].sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    if (ordemBib === "nota-menor") lista = [...lista].sort((a, b) => (a.score ?? 99) - (b.score ?? 99));
    if (ordemBib === "titulo") lista = [...lista].sort((a, b) => a.movie.title.localeCompare(b.movie.title));
    return lista;
  }, [avaliacoes, filtroBib, buscaBib, ordemBib]);

  return html`<div>
    <header class="topo">
      <div class="marca">🎬 <strong>Aplicativo de Filmes</strong></div>
      <div class="perfil-box">
        <span class="db-status" title=${dbInfo.texto}>
          <span class=${"db-ponto " + (dbInfo.estado === "ok" ? "ok" : dbInfo.estado === "erro" ? "erro" : "")}></span>
          <span class="sub">${dbInfo.estado === "ok" ? "banco público ativo" : dbInfo.estado === "erro" ? "modo local" : "conectando…"}</span>
        </span>
        <label htmlFor="perfilSelect">Perfil:</label>
        <select id="perfilSelect" value=${perfil.id} onChange=${(e) => trocarPerfil(e.target.value)}>
          ${perfisConhecidos.map((p) => html`<option key=${p.id} value=${p.id}>${p.name}</option>`)}
        </select>
        <button class="btn btn-mini" type="button" onClick=${novoPerfil}>+ Perfil</button>
        <button class="btn btn-mini btn-fantasma" type="button" title="Configurações" aria-label="Configurações"
          onClick=${() => setConfigAberta(true)}>⚙️</button>
      </div>
    </header>

    <nav class="abas" role="tablist">
      ${[["explorar", "Explorar"], ["biblioteca", "Biblioteca"], ["estatisticas", "Estatísticas"]].map(([id, rotulo]) => html`
        <button key=${id} type="button" role="tab" aria-selected=${aba === id}
          class=${"aba" + (aba === id ? " ativa" : "")} onClick=${() => setAba(id)}>${rotulo}</button>`)}
    </nav>

    <main>
      ${aba === "explorar" ? html`<section>
        <form class="busca" onSubmit=${submeterBusca}>
          <input type="search" value=${busca} onInput=${(e) => setBusca(e.target.value)}
            placeholder="Buscar filme pelo título em qualquer idioma…" autoComplete="off" aria-label="Buscar filme pelo título" />
          <button class="btn btn-primario" type="submit">Buscar</button>
        </form>
        <p class="dica">Ex.: “Xamã: O Exorcista Pagão”, “Um Sonho de Liberdade”, “El laberinto del fauno”.</p>
        <div class="chips chips-rolagem">
          <button type="button" class=${"chip" + (modoExplorar === "populares" ? " ativo" : "")}
            onClick=${() => escolherGenero("", "Populares")}>🔥 Populares</button>
          <button type="button" class=${"chip" + (modoExplorar === "lancamentos" ? " ativo" : "")}
            onClick=${verLancamentos}>🆕 Lançamentos</button>
          ${GENEROS.filter(([, en]) => en).map(([pt, en]) => html`
            <button key=${en} type="button" class=${"chip" + (genero === en && modoExplorar === "genero" ? " ativo" : "")}
              onClick=${() => escolherGenero(en, pt)}>${pt}</button>`)}
        </div>
        ${destaque ? html`<div class="hero" onClick=${() => setDetalhe(destaque)}>
          ${destaque.background ? html`<img class="fundo" src=${destaque.background} alt="" />` : null}
          <div class="veu"></div>
          <div class="hero-info">
            <div class="rotulo">Destaque</div>
            <h2>${destaque.title}</h2>
            <div class="sub">${destaque.year || ""}${destaque.genres.length ? " · " + destaque.genres.join(", ") : ""}${destaque.imdbRating ? " · IMDb " + destaque.imdbRating : ""}</div>
          </div>
        </div>` : null}
        <div class="linha-titulo">
          <h2>${tituloExplorar}</h2>
          <button class="btn btn-mini" type="button" onClick=${() => setManualAberto(true)}>+ Cadastrar manualmente</button>
        </div>
        ${statusExplorar === "Carregando…"
          ? html`<div class="grid">${Array.from({ length: 12 }).map((_, i) => html`<div key=${i} class="skeleton"></div>`)}</div>`
          : html`<div class="grid">${filmesExplorar.map((f) => html`
              <${CartaoFilme} key=${f.id} filme=${f} avaliacoes=${avaliacoes} onAbrir=${setDetalhe} />`)}</div>`}
        ${statusExplorar && statusExplorar !== "Carregando…" ? html`<p class="status">${statusExplorar}
          ${modoExplorar === "busca" ? html` <button class="btn btn-mini" type="button" onClick=${() => setManualAberto(true)}>Cadastrar manualmente</button>` : null}
        </p>` : null}
      </section>` : null}

      ${aba === "biblioteca" ? html`<section>
        <div class="linha-titulo">
          <h2>Biblioteca global</h2>
          <input type="search" value=${buscaBib} onInput=${(e) => setBuscaBib(e.target.value)}
            placeholder="Filtrar por filme ou quem avaliou…" aria-label="Filtrar biblioteca" />
        </div>
        <p class="sub">Um banco só para todo mundo: cada avaliação fica no perfil de quem avaliou e todos veem tudo.</p>
        <div class="chips">
          <button type="button" class=${"chip" + (filtroBib === "todos" ? " ativo" : "")}
            onClick=${() => setFiltroBib("todos")}>Todos (${avaliacoes.length})</button>
          ${perfisConhecidos.map((p) => {
            const qtd = avaliacoes.filter((e) => e.profileId === p.id).length;
            if (!qtd) return null;
            return html`<button key=${p.id} type="button" class=${"chip" + (filtroBib === p.id ? " ativo" : "")}
              onClick=${() => setFiltroBib(p.id)}>${p.name}${p.id === perfil.id ? " (você)" : ""} (${qtd})</button>`;
          })}
          <button type="button" class=${"chip" + (filtroBib === "favoritos" ? " ativo" : "")}
            onClick=${() => setFiltroBib("favoritos")}>⭐ Favoritos</button>
          <button type="button" class=${"chip" + (filtroBib === "quero-ver" ? " ativo" : "")}
            onClick=${() => setFiltroBib("quero-ver")}>👀 Quero ver</button>
          <select value=${ordemBib} onChange=${(e) => setOrdemBib(e.target.value)} aria-label="Ordenar biblioteca">
            <option value="recentes">Mais recentes</option>
            <option value="nota-maior">Nota maior</option>
            <option value="nota-menor">Nota menor</option>
            <option value="titulo">Título A–Z</option>
          </select>
        </div>
        <div class="grid">${listaBib.map((ev) => html`
          <${CartaoAvaliacao} key=${ev.id} ev=${ev} perfil=${perfil} onAbrir=${setDetalhe} />`)}</div>
        ${!listaBib.length ? html`<p class="status">Nenhuma avaliação aqui ainda. Avalie um filme na aba Explorar.</p>` : null}
      </section>` : null}

      ${aba === "estatisticas" ? html`<section>
        <h2>Estatísticas globais</h2>
        <${Estatisticas} avaliacoes=${avaliacoes} />
      </section>` : null}
    </main>

    <footer>
      Catálogo gratuito Cinemeta · Sinopses em PT-BR quando possível · Banco público gratuito via relays do Nostr ·
      ${" "}${dbInfo.texto}
    </footer>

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
      <button class="btn btn-primario" type="button" disabled=${!titulo.trim()}
        onClick=${() => onContinuar({
          id: "manual-" + uid(), title: titulo.trim(), originalTitle: original.trim() || titulo.trim(),
          year: ano.trim(), poster: capa.trim(), background: "", genres: [], genresEn: [],
          director: "", runtime: "", imdbRating: "", descriptionPt: sinopse.trim(),
        })}>Continuar para avaliar</button>
    </div>
  <//>`;
}

try {
  createRoot(document.getElementById("root")).render(html`<${App} />`);
  window.__afilmesMontado = true;
} catch (e) {
  document.getElementById("root").innerHTML =
    '<div class="boot"><div class="boot-logo">🎬</div>' +
    '<p>Algo falhou ao abrir o aplicativo.</p>' +
    '<button class="btn btn-primario" onclick="location.reload()">Recarregar</button></div>';
  console.error(e);
}
// Fundo 3D é enfeite: carrega depois, nunca bloqueia a interface.
setTimeout(() => { iniciarFundo3D(); }, 600);
