# Moriá News

Site de notícias sobre o canal [Moriá Art](https://www.youtube.com/@moria-art), com as músicas na ordem da Bíblia e links para as camisetas da [Moriá Store](https://moriastore.com.br/).

O site já funciona sem banco de dados, com `data/inicial.json`. O Firebase é necessário para usar o painel.

## 1. Publicar no GitHub

1. Crie um repositório público chamado `moria-news`.
2. Envie todos os arquivos desta pasta, inclusive a pasta `.github`.
3. Em Settings > Pages, escolha **GitHub Actions** em Source.
4. Em Actions > Publicar site, clique em **Run workflow**.

Endereço: https://httpauloaugusto.github.io/moria-news/

## 2. Conectar o painel (Firebase, plano gratuito Spark)

1. Em console.firebase.google.com, crie um projeto novo.
2. Authentication > Método de login: ative o **Google**.
3. Authentication > Configurações > Domínios autorizados: adicione `httpauloaugusto.github.io`.
4. Firestore Database: crie o banco no modo de produção.
5. Firestore > Regras: cole o conteúdo de `firestore.rules`, troque `SEU_EMAIL` pelo seu e-mail e publique.
6. Configurações do projeto > Seus apps > Web: registre um app e copie os dados para `firebase` em `site.config.json`. Esses dados são públicos por natureza; quem protege o banco são as regras.
7. Envie o `site.config.json` alterado ao GitHub, abra `/admin/`, entre com o Google e clique em **Trazer o conteúdo inicial**.

## Como as imagens funcionam

Não há serviço externo de imagens. O painel comprime a imagem para WebP e guarda no Firestore. GIFs vão sem compressão, até 8 MB, divididos em partes. Ao publicar, o `build.mjs` transforma tudo em arquivos do site, em `/midia/`.

## Rodar no computador

    node build.mjs    # gera dist/, precisa só do Node 22

## Trocar de endereço

Mude `url` em `site.config.json` e autorize o novo domínio no Firebase.
