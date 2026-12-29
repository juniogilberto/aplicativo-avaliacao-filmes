"use strict";
/* Aplicativo de Filmes — versão estática leve para GitHub Pages.
   Sem build, sem dependências pagas.
   Catálogo: Cinemeta v3 (grátis, sem chave).
   Banco: camada plugável — localStorage por padrão; Supabase (grátis) se configurado.
   Veja o README.md para ativar o banco compartilhado. */

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2));
const fmtNota = (n) => Number(n).toFixed(1).replace(".", ",");

/* ---------------- Questionário (28 perguntas) ----------------
   favoravel: resposta que soma na nota base.
   lacracao: se marcada "sim", tira 1 ponto da nota final.
   neutro: não entra na conta (ex.: mulher protagonista sozinha NÃO tira nota). */
const CATEGORIAS = [
  ["Técnico", [
    ["direcao", "A direção é boa?", "sim"],
    ["fotografia", "A fotografia é boa?", "sim"],
    ["montagem", "A montagem e o ritmo funcionam?", "sim"],
    ["som", "O som e a mixagem são bons?", "sim"],
  ]],
  ["Visual", [
    ["visual", "O visual do filme é bonito?", "sim"],
    ["cenario", "Figurino e cenários são convincentes?", "sim"],
    ["identidade", "O filme tem identidade visual própria?", "sim"],
  ]],
  ["Efeitos", [
    ["efeitos", "Os efeitos especiais são convincentes?", "sim"],
    ["cgi", "O CGI não parece videogame?", "sim"],
    ["acao", "As cenas de ação são bem coreografadas?", "sim"],
  ]],
  ["Dublagem", [
    ["dublagem", "A dublagem é boa?", "sim"],
    ["sincronia", "A sincronia labial é boa?", "sim"],
    ["vozes", "As vozes combinam com os personagens?", "sim"],
  ]],
  ["Roteiro", [
    ["historia", "A história prende do começo ao fim?", "sim"],
    ["furos", "O roteiro é sem furos?", "sim"],
    ["final", "O final é satisfatório?", "sim"],
    ["dialogos", "Os diálogos são bons?", "sim"],
  ]],
  ["Atuação", [
    ["protagonistas", "Os protagonistas atuam bem?", "sim"],
    ["coadjuvantes", "Os coadjuvantes atuam bem?", "sim"],
    ["vilao_convincente", "O vilão é convincente?", "sim"],
  ]],
  ["Mensagens / Lacração", [
    ["msg_lacradora", "Tem mensagem lacradora forçada?", "nao", "lacracao"],
    ["empoderamento", "Tem empoderamento feminino forçado?", "nao", "lacracao"],
    ["militancia", "A militância fica acima da história?", "nao", "lacracao"],
    ["humilha_masculino", "Personagens masculinos são humilhados para enaltecer as femininas?", "nao", "lacracao"],
  ]],
  ["Personagens", [
    ["mulher_protagonista", "Tem mulher protagonista?", "sim", "neutro"],
    ["mary_sue", "A personagem é uma Mary Sue?", "nao", "lacracao"],
    ["vilao_idiota", "O vilão é idiota?", "nao"],
    ["carisma", "Os personagens são carismáticos?", "sim"],
  ]],
];
const PERGUNTAS = CATEGORIAS.flatMap(([cat, qs]) => qs.map(([id, texto, favoravel, tipo]) => ({ id, texto, favoravel, tipo: tipo || "normal", cat })));

function calcularNota(answers) {
  let favoraveis = 0, contadas = 0, lacracoes = 0;
  for (const q of PERGUNTAS) {
    const r = answers[q.id];
    if (q.tipo === "lacracao" && r === "sim") lacracoes++;
    if (q.tipo === "neutro" || !r || r === "nsei") continue;
    contadas++;
    if (r === q.favoravel) favoraveis++;
  }
  const base = contadas ? (favoraveis / contadas) * 10 : 0;
  const nota = Math.max(0, Math.min(10, base - lacracoes));
  return { nota: Math.round(nota * 10) / 10, base: Math.round(base * 10) / 10, lacracoes, favoraveis, contadas };
}
function selosDe(ev) {
  const s = [];
  if (ev.score >= 8.5) s.push(["🏆 Ótimo filme", "selo-otimo"]);
  else if (ev.score >= 6) s.push(["✅ Filme aprovado", "selo-aprovado"]);
  if (ev.lacracoes >= 2) s.push(["📣 Lacração alta", "selo-lacracao"]);
  return s;
}
const classeNota = (n) => (n >= 8.5 ? "nota-ouro" : n >= 6 ? "nota-verde" : n >= 4 ? "nota-laranja" : "nota-vermelha");
const veredito = (n) => (n >= 8.5 ? "Ótimo" : n >= 7 ? "Muito bom" : n >= 6 ? "Aprovado" : n >= 4 ? "Fraco" : "Ruim");

/* ---------------- Perfis (locais; o nome viaja com a avaliação) ---------------- */
const LS = { perfis: "afilmes:perfis:v1", atual: "afilmes:perfil-atual:v1", avaliacoes: "afilmes:avaliacoes:v1", supabase: "afilmes:supabase:v1", traducoes: "afilmes:traducoes:v1" };
const lerJSON = (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } };
const gravarJSON = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let perfis = lerJSON(LS.perfis, []);
if (!perfis.length) { perfis = [{ id: uid(), name: "Gilberto" }]; gravarJSON(LS.perfis, perfis); }
let perfilAtualId = localStorage.getItem(LS.atual) || perfis[0].id;
if (!perfis.some((p) => p.id === perfilAtualId)) perfilAtualId = perfis[0].id;
const perfilAtual = () => perfis.find((p) => p.id === perfilAtualId) || perfis[0];

function renderPerfis() {
  $("#perfilSelect").innerHTML = perfis.map((p) => `<option value="${esc(p.id)}" ${p.id === perfilAtualId ? "selected" : ""}>${esc(p.name)}</option>`).join("");
}

/* ---------------- Camada de dados plugável ----------------
   Padrão: localStorage (funciona já, mas só neste navegador).
   Compartilhado: Supabase gratuito — configure em ⚙️ (URL + chave anon pública).
   A chave anon é pública por desenho; a proteção vem das políticas RLS (README). */
const configSupabase = () => lerJSON(LS.supabase, null);
const usandoSupabase = () => { const c = configSupabase(); return !!(c && c.url && c.anonKey); };

const LocalDB = {
  async listar() { return lerJSON(LS.avaliacoes, []); },
  async salvar(ev) {
    const lista = lerJSON(LS.avaliacoes, []);
    const i = lista.findIndex((e) => e.id === ev.id);
    if (i >= 0) lista[i] = ev; else lista.unshift(ev);
    gravarJSON(LS.avaliacoes, lista);
  },
  async apagar(id) { gravarJSON(LS.avaliacoes, lerJSON(LS.avaliacoes, []).filter((e) => e.id !== id)); },
};

const SupabaseDB = {
  cabecalhos() {
    const c = configSupabase();
    return { apikey: c.anonKey, Authorization: "Bearer " + c.anonKey, "Content-Type": "application/json" };
  },
  base() { return configSupabase().url.replace(/\/$/, "") + "/rest/v1/evaluations"; },
  paraLinha(ev) {
    return { id: ev.id, profile_id: ev.profileId, profile_name: ev.profileName, movie: ev.movie,
      answers: ev.answers, score: ev.score, lacracoes: ev.lacracoes, review: ev.review || "",
      extra: { favorite: !!ev.favorite, wantWatch: !!ev.wantWatch, watchedWhere: ev.watchedWhere || "", watchedDate: ev.watchedDate || "" },
      created_at: ev.createdAt, updated_at: ev.updatedAt };
  },
  daLinha(r) {
    return { id: r.id, profileId: r.profile_id, profileName: r.profile_name, movie: r.movie, answers: r.answers || {},
      score: Number(r.score), lacracoes: r.lacracoes, review: r.review || "", ...(r.extra || {}),
      createdAt: r.created_at, updatedAt: r.updated_at };
  },
  async listar() {
    const r = await fetch(this.base() + "?select=*&order=created_at.desc", { headers: this.cabecalhos() });
    if (!r.ok) throw new Error("Supabase listou com erro " + r.status);
    return (await r.json()).map((x) => this.daLinha(x));
  },
  async salvar(ev) {
    const r = await fetch(this.base(), { method: "POST",
      headers: { ...this.cabecalhos(), Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify(this.paraLinha(ev)) });
    if (!r.ok) throw new Error("Supabase salvou com erro " + r.status);
  },
  async apagar(id) {
    const r = await fetch(this.base() + "?id=eq." + encodeURIComponent(id), { method: "DELETE", headers: this.cabecalhos() });
    if (!r.ok) throw new Error("Supabase apagou com erro " + r.status);
  },
};
const DB = {
  async listar() {
    if (usandoSupabase()) {
      try { return await SupabaseDB.listar(); }
      catch (e) { toast("Banco compartilhado indisponível, usando dados locais. " + e.message); }
    }
    return LocalDB.listar();
  },
  async salvar(ev) { if (usandoSupabase()) await SupabaseDB.salvar(ev); await LocalDB.salvar(ev); },
  async apagar(id) { if (usandoSupabase()) await SupabaseDB.apagar(id); await LocalDB.apagar(id); },
};

let avaliacoes = [];
async function recarregarAvaliacoes() {
  avaliacoes = await DB.listar();
  $("#dbStatus").textContent = usandoSupabase()
    ? "Banco compartilhado ativo (Supabase): todos veem as avaliações de todos."
    : "Modo local: avaliações só neste navegador. Configure o banco compartilhado em ⚙️.";
  renderBiblioteca(); renderEstatisticas();
}
const minhaAvaliacao = (movieId) => avaliacoes.find((e) => e.movie.id === movieId && e.profileId === perfilAtualId);
const avaliacoesDoFilme = (movieId) => avaliacoes.filter((e) => e.movie.id === movieId);

/* ---------------- Catálogo Cinemeta + tradução ---------------- */
const CINEMETA = "https://v3-cinemeta.strem.io";
const CATALOGOS = "https://cinemeta-catalogs.strem.io";
async function buscarCatalogo(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("Catálogo respondeu " + r.status);
  const j = await r.json();
  return j.metas || [];
}
const populares = () => buscarCatalogo(CATALOGOS + "/top/catalog/movie/top/skip=0.json");
const buscar = (q) => buscarCatalogo(CINEMETA + "/catalog/movie/top/search=" + encodeURIComponent(q) + ".json");
async function detalheCatalogo(id) {
  const r = await fetch(CINEMETA + "/meta/movie/" + encodeURIComponent(id) + ".json");
  if (!r.ok) throw new Error("Detalhe respondeu " + r.status);
  return (await r.json()).meta;
}
function normalizarMeta(m, tituloBuscado) {
  const original = m.name || "Sem título";
  const localizado = tituloBuscado && tituloBuscado.toLowerCase() !== original.toLowerCase() ? tituloBuscado : original;
  return { id: m.imdb_id || m.id, title: localizado, originalTitle: original,
    year: (m.releaseInfo || m.year || "").toString().slice(0, 4), poster: m.poster || "",
    genres: m.genre || m.genres || [], director: Array.isArray(m.director) ? m.director.join(", ") : (m.director || ""),
    imdbRating: m.imdbRating || "", description: m.description || "" };
}
async function traduzir(texto) {
  if (!texto) return { texto: "", traduzido: false };
  const cache = lerJSON(LS.traducoes, {});
  if (cache[texto]) return { texto: cache[texto], traduzido: true };
  try {
    const partes = texto.match(/.{1,450}(?:\s|$)/g) || [texto];
    const traduzidas = [];
    for (const p of partes) {
      const r = await fetch("https://api.mymemory.translated.net/get?q=" + encodeURIComponent(p.trim()) + "&langpair=en|pt-BR");
      const j = await r.json();
      const t = j && j.responseData && j.responseData.translatedText;
      if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID/i.test(t)) throw new Error("limite de tradução");
      traduzidas.push(t);
    }
    const resultado = traduzidas.join(" ");
    cache[texto] = resultado; gravarJSON(LS.traducoes, cache);
    return { texto: resultado, traduzido: true };
  } catch { return { texto, traduzido: false }; }
}

/* ---------------- UI: cartões, modal, toast ---------------- */
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.remove("oculto");
  clearTimeout(t._timer); t._timer = setTimeout(() => t.classList.add("oculto"), 3600);
}
function abrirModal(html) { $("#modalConteudo").innerHTML = html; $("#modalFundo").classList.remove("oculto"); }
function fecharModal() { $("#modalFundo").classList.add("oculto"); $("#modalConteudo").innerHTML = ""; }
$("#modalFechar").addEventListener("click", fecharModal);
$("#modalFundo").addEventListener("click", (e) => { if (e.target.id === "modalFundo") fecharModal(); });

function selosHTML(ev) {
  const s = selosDe(ev);
  return s.length ? `<div class="selos">${s.map(([t, c]) => `<span class="selo ${c}">${t}</span>`).join("")}</div>` : "";
}
function cartaoFilme(filme) {
  const evs = avaliacoesDoFilme(filme.id);
  const melhor = evs.length ? Math.max(...evs.map((e) => e.score)) : null;
  return `<article class="cartao" data-filme='${esc(JSON.stringify(filme))}' tabindex="0">
    ${filme.poster ? `<img loading="lazy" src="${esc(filme.poster)}" alt="Capa de ${esc(filme.title)}">` : `<div class="sem-capa">🎬</div>`}
    ${melhor !== null ? `<span class="nota-badge ${classeNota(melhor)}">${fmtNota(melhor)}</span>` : ""}
    <div class="info"><div class="titulo">${esc(filme.title)}</div>
    <div class="sub">${esc(filme.originalTitle !== filme.title ? filme.originalTitle + " · " : "")}${esc(filme.year || "")}${evs.length ? " · " + evs.length + " avaliação(ões)" : ""}</div></div>
  </article>`;
}
function ligarCartoes(container) {
  container.querySelectorAll(".cartao[data-filme]").forEach((el) => {
    const abrir = () => abrirDetalhe(JSON.parse(el.dataset.filme));
    el.addEventListener("click", abrir);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") abrir(); });
  });
}

/* ---------------- Explorar ---------------- */
async function mostrarPopulares() {
  $("#explorarTitulo").textContent = "Populares";
  $("#explorarStatus").textContent = "Carregando…";
  try {
    const metas = await populares();
    $("#explorarGrid").innerHTML = metas.slice(0, 36).map((m) => cartaoFilme(normalizarMeta(m))).join("");
    ligarCartoes($("#explorarGrid"));
    $("#explorarStatus").textContent = metas.length ? "" : "Catálogo não retornou filmes agora.";
  } catch (e) { $("#explorarStatus").textContent = "Não consegui carregar o catálogo: " + e.message; }
}
$("#buscaForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("#buscaInput").value.trim();
  if (!q) return mostrarPopulares();
  $("#explorarTitulo").textContent = "Resultados para “" + q + "”";
  $("#explorarStatus").textContent = "Buscando…";
  try {
    const metas = await buscar(q);
    $("#explorarGrid").innerHTML = metas.slice(0, 36).map((m, i) => cartaoFilme(normalizarMeta(m, i === 0 ? q : ""))).join("");
    ligarCartoes($("#explorarGrid"));
    $("#explorarStatus").innerHTML = metas.length ? "" :
      `Nada encontrado. <button class="btn btn-mini" onclick="document.getElementById('manualBtn').click()">Cadastrar manualmente</button>`;
  } catch (err) { $("#explorarStatus").textContent = "Busca falhou: " + err.message; }
});
$("#manualBtn").addEventListener("click", () => {
  abrirModal(`<h2>Cadastrar filme manualmente</h2>
    <div class="campo"><label>Título</label><input id="mTitulo" value="${esc($("#buscaInput").value.trim())}"></div>
    <div class="campo"><label>Ano</label><input id="mAno" inputmode="numeric" placeholder="2025"></div>
    <div class="campo"><label>URL da capa (opcional)</label><input id="mCapa" placeholder="https://…"></div>
    <div class="acoes"><button class="btn btn-primario" id="mSalvar">Continuar para avaliar</button></div>`);
  $("#mSalvar").addEventListener("click", () => {
    const titulo = $("#mTitulo").value.trim();
    if (!titulo) return toast("Informe o título.");
    abrirQuestionario({ id: "manual-" + uid(), title: titulo, originalTitle: titulo,
      year: $("#mAno").value.trim(), poster: $("#mCapa").value.trim(), genres: [], director: "" });
  });
});

/* ---------------- Detalhe do filme ---------------- */
async function abrirDetalhe(filme) {
  const evs = avaliacoesDoFilme(filme.id);
  const minha = minhaAvaliacao(filme.id);
  abrirModal(`<div class="detalhe-topo">
      ${filme.poster ? `<img src="${esc(filme.poster)}" alt="">` : `<div class="sem-capa" style="width:160px">🎬</div>`}
      <div class="detalhe-info">
        <h2>${esc(filme.title)}</h2>
        <p class="sub">${esc(filme.originalTitle !== filme.title ? filme.originalTitle + " · " : "")}${esc(filme.year || "")}
        ${filme.genres && filme.genres.length ? " · " + esc(filme.genres.join(", ")) : ""}
        ${filme.director ? "<br>Direção: " + esc(filme.director) : ""}
        ${filme.imdbRating ? "<br>IMDb: " + esc(filme.imdbRating) : ""}</p>
        <p class="sinopse" id="sinopse">Carregando sinopse…</p>
        <div class="acoes">
          <button class="btn btn-primario" id="avaliarBtn">${minha ? "Editar minha avaliação" : "Avaliar filme"}</button>
          ${minha ? `<button class="btn btn-perigo" id="apagarBtn">Apagar minha avaliação</button>` : ""}
        </div>
      </div>
    </div>
    <h3>Avaliações de todos (${evs.length})</h3>
    ${evs.length ? evs.map((ev) => `<div class="pergunta"><span class="texto"><strong>${esc(ev.profileName)}</strong>
      ${ev.profileId === perfilAtualId ? "(você)" : ""}${ev.review ? "<br><span class='sinopse'>" + esc(ev.review) + "</span>" : ""}
      ${selosHTML(ev)}</span>
      <span class="nota-grande ${classeNota(ev.score)}" style="font-size:1.5rem">${fmtNota(ev.score)}</span></div>`).join("")
      : `<p class="status">Ninguém avaliou ainda. Seja o primeiro!</p>`}`);
  $("#avaliarBtn").addEventListener("click", () => abrirQuestionario(filme, minha));
  const apagar = $("#apagarBtn");
  if (apagar) apagar.addEventListener("click", async () => {
    if (!confirm("Apagar sua avaliação deste filme?")) return;
    await DB.apagar(minha.id); fecharModal(); await recarregarAvaliacoes(); toast("Avaliação apagada.");
  });
  // Sinopse em PT-BR quando possível
  try {
    let descricao = filme.description || "";
    if (!descricao && !filme.id.startsWith("manual-")) {
      const meta = await detalheCatalogo(filme.id);
      descricao = meta.description || "";
      filme.genres = meta.genre || filme.genres;
      filme.director = Array.isArray(meta.director) ? meta.director.join(", ") : filme.director;
    }
    const el = $("#sinopse"); if (!el) return;
    if (!descricao) { el.textContent = "Sem sinopse no catálogo."; return; }
    const t = await traduzir(descricao);
    el.innerHTML = esc(t.texto) + (t.traduzido ? "" : `<br><span class="aviso">Sinopse no idioma original (tradução gratuita indisponível agora).</span>`);
  } catch { const el = $("#sinopse"); if (el) el.textContent = "Não consegui carregar a sinopse."; }
}

/* ---------------- Questionário ---------------- */
function abrirQuestionario(filme, existente) {
  const answers = { ...(existente ? existente.answers : {}) };
  const cats = CATEGORIAS.map(([cat, qs]) => `<div class="cat-titulo">${esc(cat)}</div>` + qs.map(([id, texto]) => `
    <div class="pergunta" data-pergunta="${id}">
      <span class="texto">${esc(texto)}</span>
      <span class="opcoes">
        ${[["sim", "Sim"], ["nao", "Não"], ["nsei", "Não sei"]].map(([v, rotulo]) =>
          `<button type="button" class="opcao ${answers[id] === v ? "sel-" + v : ""}" data-q="${id}" data-v="${v}">${rotulo}</button>`).join("")}
      </span>
    </div>`).join("")).join("");
  abrirModal(`<h2>${existente ? "Editar avaliação" : "Avaliar"}: ${esc(filme.title)}</h2>
    <p class="sinopse">Responda sim, não ou não sei. A nota sai das respostas favoráveis e <strong>cada lacração marcada tira 1 ponto</strong>. Mulher protagonista sozinha não tira nota.</p>
    ${cats}
    <div class="campo"><label>Resenha (opcional)</label><textarea id="qResenha" rows="3">${esc(existente?.review || "")}</textarea></div>
    <div class="campo"><label>Onde assistiu (opcional)</label><input id="qOnde" value="${esc(existente?.watchedWhere || "")}"></div>
    <div class="resumo-nota">
      <span class="nota-grande" id="qNota">–</span>
      <span id="qResumo" class="sinopse"></span>
      <span id="qSelos"></span>
      <button class="btn btn-primario" id="qSalvar" style="margin-left:auto">Salvar avaliação</button>
    </div>`);
  const atualizar = () => {
    const r = calcularNota(answers);
    const notaEl = $("#qNota");
    notaEl.textContent = r.contadas ? fmtNota(r.nota) : "–";
    notaEl.className = "nota-grande " + classeNota(r.nota);
    $("#qResumo").textContent = r.contadas
      ? `${veredito(r.nota)} · base ${fmtNota(r.base)} (${r.favoraveis}/${r.contadas} favoráveis) − ${r.lacracoes} lacração(ões)`
      : "Responda para ver a nota.";
    $("#qSelos").innerHTML = selosHTML({ score: r.nota, lacracoes: r.lacracoes });
    $$(".pergunta[data-pergunta]").forEach((el) => {
      const q = PERGUNTAS.find((p) => p.id === el.dataset.pergunta);
      el.classList.toggle("lacracao-marcada", q.tipo === "lacracao" && answers[q.id] === "sim");
    });
  };
  $$(".opcao").forEach((btn) => btn.addEventListener("click", () => {
    answers[btn.dataset.q] = answers[btn.dataset.q] === btn.dataset.v ? undefined : btn.dataset.v;
    $$(`.opcao[data-q="${btn.dataset.q}"]`).forEach((b) => b.className = "opcao" + (answers[btn.dataset.q] === b.dataset.v ? " sel-" + b.dataset.v : ""));
    atualizar();
  }));
  atualizar();
  $("#qSalvar").addEventListener("click", async () => {
    const r = calcularNota(answers);
    if (!r.contadas) return toast("Responda pelo menos uma pergunta.");
    const agora = new Date().toISOString();
    const ev = { id: existente ? existente.id : uid(), profileId: perfilAtualId, profileName: perfilAtual().name,
      movie: { id: filme.id, title: filme.title, originalTitle: filme.originalTitle, year: filme.year, poster: filme.poster, genres: filme.genres || [], director: filme.director || "" },
      answers, score: r.nota, lacracoes: r.lacracoes, review: $("#qResenha").value.trim(),
      watchedWhere: $("#qOnde").value.trim(), watchedDate: existente?.watchedDate || agora.slice(0, 10),
      favorite: existente?.favorite || false, wantWatch: false,
      createdAt: existente?.createdAt || agora, updatedAt: agora };
    try {
      await DB.salvar(ev);
      fecharModal(); await recarregarAvaliacoes();
      toast(`Avaliação salva: ${fmtNota(r.nota)} (${veredito(r.nota)})`);
      trocarAba("biblioteca");
    } catch (e) { toast("Erro ao salvar: " + e.message); }
  });
}

/* ---------------- Biblioteca global ---------------- */
let filtroPerfil = "todos";
function renderBiblioteca() {
  const perfisComAvaliacao = [...new Map(avaliacoes.map((e) => [e.profileId, e.profileName])).entries()];
  $("#bibFiltros").innerHTML =
    `<button class="chip ${filtroPerfil === "todos" ? "ativo" : ""}" data-f="todos">Todos (${avaliacoes.length})</button>` +
    perfisComAvaliacao.map(([id, nome]) =>
      `<button class="chip ${filtroPerfil === id ? "ativo" : ""}" data-f="${esc(id)}">${esc(nome)}${id === perfilAtualId ? " (você)" : ""} (${avaliacoes.filter((e) => e.profileId === id).length})</button>`).join("");
  $$("#bibFiltros .chip").forEach((c) => c.addEventListener("click", () => { filtroPerfil = c.dataset.f; renderBiblioteca(); }));
  const termo = ($("#bibBusca").value || "").toLowerCase();
  const lista = avaliacoes.filter((e) =>
    (filtroPerfil === "todos" || e.profileId === filtroPerfil) &&
    (!termo || e.movie.title.toLowerCase().includes(termo) || e.profileName.toLowerCase().includes(termo)));
  $("#bibGrid").innerHTML = lista.map((ev) => `<article class="cartao" data-ev="${esc(ev.id)}" tabindex="0">
      ${ev.movie.poster ? `<img loading="lazy" src="${esc(ev.movie.poster)}" alt="">` : `<div class="sem-capa">🎬</div>`}
      <span class="nota-badge ${classeNota(ev.score)}">${fmtNota(ev.score)}</span>
      <div class="info"><div class="titulo">${esc(ev.movie.title)}</div>
      <div class="sub">Avaliação de ${esc(ev.profileName)}${ev.profileId === perfilAtualId ? " (você)" : ""} · ${veredito(ev.score)}</div>
      ${selosHTML(ev)}</div></article>`).join("");
  $$("#bibGrid .cartao").forEach((el) => el.addEventListener("click", () => {
    const ev = avaliacoes.find((e) => e.id === el.dataset.ev);
    if (ev) abrirDetalhe(ev.movie);
  }));
  $("#bibStatus").textContent = lista.length ? "" : "Nenhuma avaliação aqui ainda. Avalie um filme na aba Explorar.";
}
$("#bibBusca").addEventListener("input", renderBiblioteca);

/* ---------------- Estatísticas ---------------- */
function renderEstatisticas() {
  const box = $("#statsBox");
  if (!avaliacoes.length) { box.innerHTML = `<p class="status">Sem avaliações ainda.</p>`; return; }
  const media = avaliacoes.reduce((s, e) => s + e.score, 0) / avaliacoes.length;
  const otimos = avaliacoes.filter((e) => e.score >= 8.5).length;
  const aprovados = avaliacoes.filter((e) => e.score >= 6).length;
  const lacracaoAlta = avaliacoes.filter((e) => e.lacracoes >= 2).length;
  const ranking = [...avaliacoes].sort((a, b) => b.score - a.score).slice(0, 20);
  box.innerHTML = `<div class="stats-grid">
      <div class="stat"><div class="valor">${avaliacoes.length}</div><div class="rotulo">avaliações (todos os perfis)</div></div>
      <div class="stat"><div class="valor ${classeNota(media)}">${fmtNota(media)}</div><div class="rotulo">nota média global</div></div>
      <div class="stat"><div class="valor">🏆 ${otimos}</div><div class="rotulo">Ótimo filme (8,5+)</div></div>
      <div class="stat"><div class="valor">✅ ${aprovados}</div><div class="rotulo">Filme aprovado (6+)</div></div>
      <div class="stat"><div class="valor">📣 ${lacracaoAlta}</div><div class="rotulo">Lacração alta (2+)</div></div>
    </div>
    <h3>Ranking global</h3>
    <table class="ranking"><tr><th>#</th><th>Filme</th><th>Quem avaliou</th><th>Nota</th></tr>
    ${ranking.map((ev, i) => `<tr><td>${i + 1}</td><td>${esc(ev.movie.title)}</td><td>${esc(ev.profileName)}</td>
      <td class="${classeNota(ev.score)}"><strong>${fmtNota(ev.score)}</strong></td></tr>`).join("")}
    </table>`;
}

/* ---------------- Perfis e configurações ---------------- */
$("#perfilSelect").addEventListener("change", (e) => {
  perfilAtualId = e.target.value; localStorage.setItem(LS.atual, perfilAtualId);
  renderBiblioteca(); toast("Perfil atual: " + perfilAtual().name);
});
$("#novoPerfilBtn").addEventListener("click", () => {
  const nome = prompt("Nome do novo perfil:");
  if (!nome || !nome.trim()) return;
  const p = { id: uid(), name: nome.trim() };
  perfis.push(p); gravarJSON(LS.perfis, perfis);
  perfilAtualId = p.id; localStorage.setItem(LS.atual, perfilAtualId);
  renderPerfis(); renderBiblioteca(); toast("Perfil criado: " + p.name);
});
$("#configBtn").addEventListener("click", () => {
  const c = configSupabase() || { url: "", anonKey: "" };
  abrirModal(`<h2>Configurações</h2>
    <h3>Banco de dados compartilhado (grátis)</h3>
    <p class="sinopse">Sem configurar nada, as avaliações ficam só neste navegador (localStorage).
    Para todo mundo ver as avaliações de todos, crie um projeto gratuito no Supabase e cole aqui a
    <strong>URL do projeto</strong> e a <strong>chave anon</strong> (pública por desenho — a proteção vem das políticas RLS).
    O passo a passo completo, com o SQL da tabela, está no <code>README.md</code> do repositório.
    As credenciais ficam salvas só neste navegador, nunca no código público.</p>
    <div class="campo"><label>URL do projeto Supabase</label><input id="cfgUrl" placeholder="https://xxxx.supabase.co" value="${esc(c.url)}"></div>
    <div class="campo"><label>Chave anon (pública)</label><input id="cfgKey" placeholder="eyJ…" value="${esc(c.anonKey)}"></div>
    <div class="acoes">
      <button class="btn btn-primario" id="cfgSalvar">Salvar e testar</button>
      <button class="btn" id="cfgLimpar">Voltar ao modo local</button>
    </div>
    <h3>Backup</h3>
    <div class="acoes">
      <button class="btn" id="expBtn">Exportar avaliações (JSON)</button>
      <label class="btn" for="impInput">Importar JSON</label>
      <input id="impInput" type="file" accept="application/json" class="oculto">
    </div>`);
  $("#cfgSalvar").addEventListener("click", async () => {
    const url = $("#cfgUrl").value.trim(), anonKey = $("#cfgKey").value.trim();
    if (!url || !anonKey) return toast("Preencha URL e chave anon.");
    gravarJSON(LS.supabase, { url, anonKey });
    try { await SupabaseDB.listar(); toast("Banco compartilhado conectado!"); fecharModal(); await recarregarAvaliacoes(); }
    catch (e) { toast("Não conectou: " + e.message + " — confira o SQL do README."); }
  });
  $("#cfgLimpar").addEventListener("click", async () => {
    localStorage.removeItem(LS.supabase); fecharModal(); await recarregarAvaliacoes(); toast("Modo local ativado.");
  });
  $("#expBtn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(avaliacoes, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "avaliacoes-filmes.json"; a.click(); URL.revokeObjectURL(a.href);
  });
  $("#impInput").addEventListener("change", async (e) => {
    const arquivo = e.target.files[0]; if (!arquivo) return;
    try {
      const lista = JSON.parse(await arquivo.text());
      for (const ev of lista) await DB.salvar(ev);
      fecharModal(); await recarregarAvaliacoes(); toast("Importação concluída.");
    } catch (err) { toast("Importação falhou: " + err.message); }
  });
});

/* ---------------- Abas e início ---------------- */
function trocarAba(nome) {
  $$(".aba").forEach((a) => a.classList.toggle("ativa", a.dataset.aba === nome));
  $$(".painel").forEach((p) => p.classList.toggle("ativo", p.id === "aba-" + nome));
}
$$(".aba").forEach((a) => a.addEventListener("click", () => trocarAba(a.dataset.aba)));

renderPerfis();
mostrarPopulares();
recarregarAvaliacoes();
