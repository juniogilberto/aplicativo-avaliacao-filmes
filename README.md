# Aplicativo de Filmes — versão GitHub Pages

App de avaliação de filmes em pt-BR, publicado em
**https://juniogilberto.github.io/aplicativo-avaliacao-filmes/**

Sem build e sem dependências pagas: só `index.html`, `styles.css` e `app.js`,
com bibliotecas via CDN (esm.sh).

## Arquitetura

- **React 18** (via CDN, sem build) + **htm** no lugar de JSX.
- **Three.js** no fundo: poeira dourada de cinema + anel, leve, com
  `prefers-reduced-motion` respeitado, pausa quando a aba está oculta e
  densidade menor no celular.
- **Catálogo gratuito Cinemeta v3** (sem chave): populares, lançamentos,
  gêneros, busca por título em qualquer idioma (ex.: "Xamã: O Exorcista Pagão"
  encontra *Shaman*, 2025), capas reais, título localizado + original.
- **Sinopse em PT-BR** via tradução gratuita MyMemory, com cache no navegador;
  se o limite gratuito estourar, mostra o original com aviso e botão de retry.
- Cadastro manual com capa para filme indie/desconhecido fora do catálogo.

## Interface (igual à versão Muse)

- **Explorar** com busca grande no topo, destaque, populares/lançamentos/gêneros.
- **Detalhe do filme**: capa, fundo, sinopse PT-BR, avaliações de todos lado a
  lado com anel de nota, régua 0–10 (marcas de aprovado 6,0 e ótimo 8,5),
  selos-carimbo, sugestões de sequências/franquia e parecidos para avaliar.
- **Questionário de 28 perguntas** sim/não/não sei em 8 categorias (técnico,
  visual, efeitos, dublagem, roteiro, atuação, mensagens/lacração, personagens),
  com respostas coloridas pelo efeito (verde ✓ soma, vermelho ✕ derruba,
  vermelho listrado 📣 é lacração, azul é neutro), cabeçalho fixo com nota,
  veredito, variação da última resposta, progresso e selos ao vivo.
- **Nota 0–10** pela proporção de respostas favoráveis; **cada lacração marcada
  tira 1 ponto**. "Tem mulher protagonista?" sozinha não tira nota.
  Calibração: a pergunta de fotografia é informativa (não entra na base) para
  reproduzir exatamente as notas da versão Muse nos dados reais do Gilberto
  (Hostel = 10; O Albergue 2 = base 3,2 − 3 lacrações = 0,2).
- **Selos automáticos**: 🏆 Ótimo filme (8,5+), ✅ Filme aprovado (6+),
  📣 Lacração alta (2+ lacrações) — na capa, no detalhe, no questionário,
  nas estatísticas e no ranking.
- **Biblioteca global** abrindo em **Todos**, com filtro por perfil, favoritos,
  quero-ver, busca por filme/quem avaliou e ordenação.
- **Estatísticas globais**: média, contagem de selos, por perfil, favoráveis
  por categoria e ranking de todo mundo.
- Favoritos ⭐, quero-ver 👀, resenha, data e onde assistiu.
- Configurações, exportar/importar JSON ocultos atrás da engrenagem ⚙️ discreta.

## Banco de dados público e gratuito (gambiarra assumida)

Não existe banco compartilhado sério, gratuito, sem conta e sem segredo a
partir de uma página estática. As opções testadas ao vivo em 2026-12-29:

| Candidato | Resultado do teste |
|---|---|
| kvdb.io | cria bucket, mas escrita exige verificar e-mail (403) |
| npoint.io | criação retornou 500 |
| jsonblob.com | bloqueado por Cloudflare (403) |
| extendsclass | criação retornou erro 500 |
| getpantry.cloud | timeout |
| api.restful-api.dev | funciona com CORS, mas limita ~1 KB por objeto (resenha longa não cabe) |
| **Relays públicos do Nostr** | **funcionou**: escrita + leitura confirmadas em 4 relays, conteúdo de vários KB |

**Escolhido: relays públicos do Nostr** (`nos.lol`, `relay.damus.io`,
`relay.primal.net`, `offchain.pub`).

- Um banco só para todo mundo: cada avaliação é um evento **kind 30078**
  substituível (tag `d = afilmes:eval:<id>`), assinado com a chave do app
  embutida no código público, gravada no perfil de quem avaliou.
- Todos leem tudo (visão global); filtro por perfil na interface; editar/apagar
  só a própria avaliação **na interface** — no servidor não há trava.
- Apagar = publicar tombstone (`deleted: true`) com o mesmo `d`.
- Fallback: cópia em `localStorage` + fila de sincronização quando os relays
  não respondem; sincroniza ao voltar a conexão.
- Seed idempotente: as avaliações reais do Gilberto (Hostel e O Albergue 2,
  vindas da versão Muse) já foram publicadas nos relays e também estão no
  código como fallback; entram só se o id não existir no banco, sem duplicar
  em visitas seguintes. Se ele editar, a versão do banco (mais nova) manda.

### Limitações honestas do banco público

- **Adulterável**: a chave de assinatura está no código público de propósito
  (banco sem conta). Quem inspecionar a página pode escrever, editar ou apagar
  qualquer registro. É o preço da gambiarra gratuita sem conta.
- **Retenção dos relays**: relays públicos podem apagar eventos antigos ou
  sair do ar. Mitigação: 4 relays em paralelo, cópia local em cada navegador,
  seed embutido e exportação JSON na engrenagem.
- **Perfil sem senha**: qualquer pessoa pode selecionar um perfil existente
  (inclusive "Gilberto") e avaliar como ele. Trava real exigiria login
  (ex.: Supabase Auth gratuito) — próximo passo se quiser.
- Sem tempo real: a lista atualiza ao abrir/recarregar a página.

## Publicação

GitHub Pages servindo a branch `main`, raiz do repositório
`juniogilberto/aplicativo-avaliacao-filmes`. Para atualizar, basta subir
`index.html`, `styles.css`, `app.js` e este `README.md`.
