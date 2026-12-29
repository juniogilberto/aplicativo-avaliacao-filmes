# Aplicativo de Filmes — versão estática (GitHub Pages)

App leve de avaliação de filmes em pt-BR, sem build e sem dependências pagas:
só `index.html`, `styles.css` e `app.js`.

## O que ele faz

- **Explorar**: populares e busca por título em qualquer idioma (ex.: "Xamã: O Exorcista Pagão")
  usando o catálogo gratuito **Cinemeta v3** (sem chave), com título localizado + original.
- **Sinopse em PT-BR** quando possível (tradução gratuita MyMemory, com cache no navegador;
  se o limite gratuito estourar, mostra o original com aviso).
- **Avaliação por questionário** sim/não/não sei em 8 categorias (técnico, visual, efeitos,
  dublagem, roteiro, atuação, mensagens/lacração, personagens), incluindo empoderamento
  feminino forçado, mulher protagonista (**sozinha não tira nota**), Mary Sue e vilão idiota.
- **Nota 0–10** pelas respostas favoráveis; **cada lacração marcada tira 1 ponto**.
- **Selos automáticos**: 🏆 Ótimo filme (8,5+), ✅ Filme aprovado (6+), 📣 Lacração alta (2+ lacrações).
- **Perfis**: cada pessoa avalia pelo seu perfil; a **Biblioteca abre na visão global "Todos"**,
  com filtro por perfil, e ninguém edita a avaliação do outro pela interface.
- Cadastro manual, resenha, onde assistiu, estatísticas/ranking global, exportar/importar JSON.

## Banco de dados: como ficou (leia isto)

Não existe banco compartilhado sério, gratuito e sem conta que funcione a partir de uma
página estática sem expor segredo. As opções "sem conta" (JSON público, gist, planilha
aberta) permitem que qualquer pessoa apague ou adultere as avaliações de todos.

Por isso o app tem uma **camada de dados plugável**:

1. **Padrão (funciona já)**: `localStorage` — as avaliações ficam só naquele navegador.
   Serve para testar, mas **não compartilha** entre pessoas/aparelhos.
2. **Compartilhado (recomendado)**: adaptador pronto para o **Supabase** (plano gratuito).
   Com ele, todos os perfis gravam no mesmo banco e veem as avaliações de forma global.
   A chave `anon` do Supabase é **pública por desenho** (pode ir no código); quem protege
   os dados são as políticas RLS. Mesmo assim, o app guarda a configuração só no
   navegador de cada um (⚙️), para nada sensível ir ao repositório público.

### Ativar o banco compartilhado (uma vez, ~5 minutos)

1. Crie uma conta gratuita em <https://supabase.com> e um projeto novo (plano Free).
2. No projeto, abra **SQL Editor** e rode:

```sql
create table public.evaluations (
  id text primary key,
  profile_id text not null,
  profile_name text not null,
  movie jsonb not null,
  answers jsonb not null default '{}'::jsonb,
  score numeric not null,
  lacracoes int not null default 0,
  review text default '',
  extra jsonb default '{}'::jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.evaluations enable row level security;

-- Leitura global: todos veem as avaliações de todos.
create policy "leitura global" on public.evaluations
  for select using (true);

-- Escrita aberta para a chave anon (uso entre conhecidos).
-- A interface só deixa cada perfil editar as próprias avaliações,
-- mas, sem login, isto é uma trava de interface, não de servidor.
create policy "inserir" on public.evaluations
  for insert with check (true);
create policy "atualizar" on public.evaluations
  for update using (true) with check (true);
create policy "apagar" on public.evaluations
  for delete using (true);
```

3. Em **Project Settings → API**, copie a **Project URL** e a chave **anon public**.
4. Abra o app, toque em ⚙️, cole URL e chave, e salve. Repita no navegador da outra pessoa
   (ou, se preferir, fixe os valores em `app.js` — a chave anon é pública; só não publique
   a chave `service_role`, essa sim é secreta).

> **Limitação honesta**: sem login, "ninguém edita a avaliação do outro" é garantido pela
> interface, não pelo servidor — quem tiver a chave anon e conhecimento técnico consegue
> escrever direto na API. Para trava de verdade no servidor, o próximo passo é ativar o
> **Supabase Auth** (login por e-mail/magic link, também gratuito) e trocar as políticas
> de escrita por `using (auth.uid()::text = profile_id)`. O plano Free do Supabase também
> pausa o projeto após ~1 semana sem uso (basta reativar no painel) e tem limites de
> tamanho/banda generosos para este uso.

## Publicar no GitHub Pages (tudo grátis)

1. Crie um repositório **público** no GitHub (ex.: `aplicativo-de-filmes`).
2. Suba estes arquivos na raiz do repositório: `index.html`, `styles.css`, `app.js`, `README.md`.
3. No repositório: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   branch `main`, pasta `/ (root)`, e salve.
4. Em 1–2 minutos o app fica em `https://SEU-USUARIO.github.io/aplicativo-de-filmes/`.
5. Compartilhe esse link com quem vai avaliar junto; cada um cria o próprio perfil no app
   e configura o mesmo banco em ⚙️ (passo acima) para verem tudo de forma global.

## Rodar localmente

```bash
python3 -m http.server 8000
# abra http://localhost:8000
```

(Abrir o `index.html` direto pelo arquivo também funciona na maior parte, mas servir por
HTTP evita bloqueios do navegador.)
