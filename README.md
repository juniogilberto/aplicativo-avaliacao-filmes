# 🎬 Aplicativo de Filmes

Avalie os filmes que você assiste com um questionário de sim ou não, receba uma
nota de 0 a 10 com selos automáticos e veja as avaliações de todo mundo num
banco compartilhado — cada pessoa no seu perfil, todos vendo a visão global.

**▶️ Usar agora:** https://juniogilberto.github.io/aplicativo-avaliacao-filmes/

![GitHub Pages](https://img.shields.io/badge/hospedagem-GitHub%20Pages-222?logo=github)
![Sem build](https://img.shields.io/badge/build-nenhum-success)
![Custo](https://img.shields.io/badge/custo-R%24%200-brightgreen)
![Banco](https://img.shields.io/badge/banco-p%C3%BAblico%20gratuito-blue)

Sem conta, sem instalação e sem custo: é só abrir o link, escolher (ou criar)
o seu perfil e avaliar.

---

## ✨ Funcionalidades

- **Busca por título em qualquer idioma** — procure por “Xamã: O Exorcista
  Pagão”, “Um Sonho de Liberdade” ou “El laberinto del fauno” e encontre o
  filme, exibido com o título localizado e o original.
- **Catálogo completo** — populares, lançamentos e gêneros, dos blockbusters
  aos filmes independentes e desconhecidos, com capas reais.
- **Cadastro manual** — filme que não está em catálogo nenhum pode ser
  cadastrado à mão, com capa e sinopse.
- **Sinopse em português brasileiro**, traduzida automaticamente quando o
  catálogo só traz o texto em inglês.
- **Avaliação adaptativa** — primeiro o veredito (amei → odiei), depois só
  **10 perguntas do núcleo**; o app aprofunda apenas onde houve sentimento
  forte (lacração, atuações, visual, história, dublagem, efeitos) e o modo
  completo com as 28 perguntas fica a um toque, sem obrigação.
- **Tags rápidas e pontos manuais** — marque “final ridículo”, “quero rever”
  etc. e adicione seus próprios pontos (ex.: “muita conveniência pra facilitar
  a vida do protagonista”), classificando como elogio, crítica ou lacração,
  com impacto transparente na nota ou só registro.
- **Selos automáticos** — 🏆 Ótimo filme, ✅ Filme aprovado e
  📣 Lacração alta, visíveis na capa, no detalhe do filme e nas estatísticas.
- **Biblioteca global** — um banco só para todo mundo. Cada avaliação fica
  gravada no perfil de quem avaliou, o mesmo filme pode ter uma nota de cada
  pessoa, e todos veem todas as avaliações juntas (com filtro por perfil).
- **Favoritos, quero-ver, resenha, data e onde assistiu** em cada filme.
- **Estatísticas e ranking** globais, por perfil e por categoria.
- **Sugestões** de sequências, filmes da mesma franquia e parecidos para
  avaliar em seguida.
- **Exportar / importar** suas avaliações em JSON (backup), escondido atrás
  da engrenagem ⚙️ junto das configurações.
- **Trailer incorporado** — quando o catálogo tem trailer, o detalhe do filme
  mostra o botão **Assistir trailer** (também no menu ⋮ do cartão). O player
  do YouTube só carrega ao clicar, então a página continua rápida.
- **Interface de cinema** — tema escuro estilo YouTube com azul, ícones flat
  minimalistas, menus dropdown, filtros inteligentes combináveis (perfil,
  selo, faixa de nota, gênero, década e status, com contadores), fundo 3D
  leve e respostas do
  questionário coloridas pelo efeito na nota, com a nota atualizando ao vivo
  enquanto você responde.
- **Responsiva de verdade** — no celular os botões abreviam para só ícone e
  nada fica cortado ou sobreposto; no desktop a grade aproveita a largura,
  a busca fica em destaque e a tecla `/` foca a busca.
- **Só aparece o que está em uso** — opção que não se aplica ao contexto fica
  oculta para não confundir: blocos do questionário só abrem quando
  disparados, contexto/tags/pontos manuais/detalhes ficam recolhidos,
  trailer sem disponibilidade não mostra botão nem aviso, filtros sem
  resultado somem dos menus e os chips mostram só os filtros ativos.

## 🧮 Como a nota é calculada

A avaliação começa pelo **veredito** (amei / gostei / tanto faz / não gostei /
odiei) e pelas **10 perguntas do núcleo** — história, direção, atuações,
visual, ritmo, final, lacração forçada, som, protagonista e recomendaria.
Com isso já dá para salvar. O restante das **28 perguntas** (8 categorias:
técnico, visual, efeitos, dublagem, roteiro, atuação, mensagens/lacração e
personagens) só aparece onde faz sentido: marcou lacração, abre empoderamento
forçado, Mary Sue e vilão idiota; assistiu dublado, abre dublagem; e o botão
“Aprofundar” abre tudo para quem quer dissecar o filme.

| Regra | Como funciona |
|---|---|
| Nota base | Percentual de respostas favoráveis, convertido para 0–10 |
| Lacração | Cada lacração marcada tira **1 ponto** da nota final |
| Mulher protagonista | Sozinha, **não tira nota** — é uma pergunta neutra |
| Não sei | Não entra na conta, nem a favor nem contra |
| Tags rápidas | Ajuste pequeno e transparente (−0,3 a +0,3), mostrado no cartão |
| Ponto manual | Elogio/crítica valem 0,3; lacração tira 1 e conta pro selo; ou só registra |

Os selos são automáticos a partir da nota final:

| Selo | Critério |
|---|---|
| 🏆 Ótimo filme | Nota 8,5 ou mais |
| ✅ Filme aprovado | Nota 6,0 ou mais |
| 📣 Lacração alta | 2 ou mais lacrações marcadas |

## 🗄️ Banco de dados público e gratuito

Não há servidor próprio nem conta paga. As avaliações ficam num **banco
público gratuito** feito com relays públicos do protocolo
[Nostr](https://nostr.com): cada avaliação é um registro assinado gravado em
vários relays ao mesmo tempo, e o aplicativo lê de todos eles ao abrir.

Isso significa, com honestidade:

- ✅ **Funciona de verdade e de graça** — qualquer pessoa com o link avalia e
  todo mundo vê, sem criar conta em lugar nenhum.
- ✅ **Cópia local e fila de sincronização** — se os relays não responderem,
  o app mostra a cópia guardada no aparelho, salva suas avaliações localmente
  e sincroniza quando a conexão voltar.
- ⚠️ **É público de verdade** — quem inspecionar o código consegue escrever
  no banco, inclusive avaliar usando o nome de outro perfil. A regra “só o
  dono edita a própria avaliação” é aplicada pela interface, não por um
  servidor. Para o uso entre conhecidos, funciona; não é um cofre.
- ⚠️ **Relays podem sair do ar** — por isso são vários, com cópia local,
  dados iniciais embutidos e exportação em JSON como backup.

Um banco com login e trava de verdade no servidor (por exemplo, Supabase
gratuito com autenticação) é o caminho natural se um dia isso deixar de ser
“por enquanto”.

## 🏗️ Arquitetura

| Parte | Tecnologia |
|---|---|
| Interface | [React](https://react.dev) 18 + [htm](https://github.com/developit/htm), sem etapa de build |
| Fundo 3D | [Three.js](https://threejs.org) — poeira azul de cinema, leve e pausável |
| Hospedagem | [GitHub Pages](https://pages.github.com) (estático, gratuito) |
| Catálogo de filmes | [Cinemeta](https://v3-cinemeta.strem.io) — gratuito, sem chave de API |
| Sinopses em PT-BR | Tradução automática gratuita com cache local |
| Banco compartilhado | Relays públicos do [Nostr](https://nostr.com) + `localStorage` |
| Dependências | Embutidas na pasta `vendor/` — o app não depende de CDN para abrir |

O projeto inteiro é HTML, CSS e JavaScript puros servidos como arquivos
estáticos. As bibliotecas ficam versionadas no próprio repositório, então a
tela inicial abre mesmo se qualquer CDN externa estiver fora do ar; catálogo
e banco carregam em segundo plano, com tempo limite e aviso discreto quando
algo não responde — nunca uma tela de “carregando” infinita.

## 🚀 Como rodar localmente

Não precisa instalar nada além de um servidor de arquivos qualquer:

```bash
git clone https://github.com/juniogilberto/aplicativo-avaliacao-filmes.git
cd aplicativo-avaliacao-filmes
python3 -m http.server 8000
```

Depois abra http://localhost:8000 no navegador. (Abrir o `index.html`
direto do disco não funciona, porque o navegador bloqueia módulos JavaScript
via `file://`.)

## 🤝 Como contribuir

1. Faça um fork do repositório e crie uma branch para a sua mudança.
2. Mantenha o espírito do projeto: gratuito, sem build, leve e em português.
3. Teste abrindo o app localmente — inclusive a biblioteca, que já vem com
   avaliações de exemplo.
4. Abra um pull request descrevendo o que mudou e por quê.

Sugestões e relatos de problema também são bem-vindos nas
[issues](https://github.com/juniogilberto/aplicativo-avaliacao-filmes/issues).

## 📄 Licença e uso

Projeto pessoal, aberto para uso e estudo. Os dados de catálogo (títulos,
capas e sinopses) pertencem às suas respectivas fontes e são exibidos apenas
para identificação dos filmes. As avaliações publicadas no banco público são
de responsabilidade de quem as escreveu.

---

Feito para quem leva filme a sério — inclusive a parte de tirar ponto. 🎬
