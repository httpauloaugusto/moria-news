// Gera o site estático em dist/. Uso: node build.mjs
// Lê o conteúdo do Firestore. Sem Firebase configurado, ou com o banco vazio, usa data/inicial.json.
import { mkdir, rm, cp, writeFile, readFile, appendFile, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { AT, NT, slugar, https, video, ordenar } from "./src/assets/comum.js";

const cfg = JSON.parse(await readFile("site.config.json", "utf8"));
const URL_SITE = (process.env.SITE_URL || cfg.url).replace(/\/?$/, "/");
const BASE = new URL(URL_SITE).pathname;
const CACHE = ".cache-midia";

/* ---------- utilidades ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const brl = (n) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);
const jsonld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const fora = 'target="_blank" rel="noopener"';

/* ---------- dados ---------- */
const valor = (v) => {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("bytesValue" in v) return Buffer.from(v.bytesValue, "base64");
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(valor);
  if ("mapValue" in v) return campos(v.mapValue.fields);
  return null;
};
const campos = (o = {}) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, valor(v)]));
const API = (process.env.FIRESTORE || "https://firestore.googleapis.com") + `/v1/projects/${cfg.firebase.projectId}/databases/(default)/documents`;
const pede = async (caminho, opc) => {
  const r = await fetch(`${API}${caminho}?key=${cfg.firebase.apiKey}`, opc);
  if (r.status === 404) return null;
  // Falhar aqui é proposital: o site no ar continua como está, em vez de perder o conteúdo.
  if (!r.ok) throw new Error(`Firestore respondeu ${r.status}: ${await r.text()}`);
  return r.json();
};
const colecao = async (nome) => {
  const l = await pede(":runQuery", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: nome }], where: { fieldFilter: { field: { fieldPath: "publicado" }, op: "EQUAL", value: { booleanValue: true } } } } }),
  });
  return (l || []).filter((x) => x.document).map((x) => ({ ...campos(x.document.fields), atualizado: x.document.updateTime }));
};

const inicial = JSON.parse(await readFile("data/inicial.json", "utf8"));
let dados = inicial, site = {};
if (cfg.firebase.projectId && !process.env.SO_INICIAL) {
  const [noticias, musicas, camisetas, banners, c] = [await colecao("noticias"), await colecao("musicas"), await colecao("camisetas"), await colecao("banners"), await pede("/config/site")];
  site = c ? campos(c.fields) : {};
  if (noticias.length || musicas.length || camisetas.length || banners.length) dados = { noticias, musicas, camisetas, banners };
}

/* ---------- imagens guardadas no banco viram arquivos do site ---------- */
await rm("dist", { recursive: true, force: true });
await mkdir("dist/midia", { recursive: true });
await mkdir(CACHE, { recursive: true });
let novas = false;
const TIPOS = { webp: 1, gif: 1 };
async function resolver(m) {
  if (m?.url) { const u = https(m.url); return u && { src: u, alt: m.alt || "" }; }
  if (!/^[\w-]{6,60}$/.test(m?.id || "") || !TIPOS[m.ext] || !(m.partes > 0 && m.partes <= 20)) return null;
  const nome = `${m.id}.${m.ext}`, guardado = join(CACHE, nome);
  if (!(await access(guardado).then(() => true, () => false))) {
    const partes = [];
    for (let i = 0; i < m.partes; i++) {
      const d = await pede(`/midia/${m.id}-${i}`);
      if (!d) { console.warn(`Imagem ${nome} incompleta no banco, ignorada`); return null; }
      partes.push(campos(d.fields).dados);
    }
    await writeFile(guardado, Buffer.concat(partes));
    novas = true;
  }
  await cp(guardado, join("dist/midia", nome));
  return { src: `${BASE}midia/${nome}`, abs: `${URL_SITE}midia/${nome}`, alt: m.alt || "", w: m.largura, h: m.altura };
}
const usados = { noticias: new Set(), musicas: new Set(), camisetas: new Set(), banners: new Set() };
async function preparar(tipo) {
  const saida = [];
  for (const x of dados[tipo] || []) {
    if (!x.titulo || x.publicado === false) continue;
    let slug = slugar(x.slug || x.titulo) || "item";
    for (let i = 2, b = slug; usados[tipo].has(slug); i++) slug = `${b}-${i}`;
    usados[tipo].add(slug);
    const midia = [];
    for (const m of x.midia || []) { const r = await resolver(m); if (r) midia.push(r); }
    saida.push({ ...x, slug, midia, link: https(x.link), yt: /^(musicas|noticias)$/.test(tipo) ? video(x.link) : "" });
  }
  return saida;
}
const naOrdem = (l) => l.sort((a, b) => (a.ordem ?? 999) - (b.ordem ?? 999) || a.titulo.localeCompare(b.titulo, "pt-BR"));
const musicas = ordenar((await preparar("musicas")).filter((m) => m.yt));
const camisetas = naOrdem((await preparar("camisetas")).filter((c) => c.link && c.midia.length));
const banners = naOrdem((await preparar("banners")).filter((b) => b.midia.length));
const dia = (x) => (/^\d{4}-\d\d-\d\d$/.test(x.data || "") ? x.data : "");
const recentes = (l) => [...l].sort((a, b) => dia(b).localeCompare(dia(a)));
const noticias = recentes((await preparar("noticias")).filter(dia));
const ultimas = recentes(musicas.filter(dia)).slice(0, 4);
const manchete = noticias[0];
const logo = site.logo ? await resolver(site.logo) : null;

const INDEXAR = !!site.indexar, OFICIAL = !!site.oficial;
const rede = (k) => https(site[k] || cfg.redes[k]);
const yt = rede("youtube"), insta = rede("instagram"), tiktok = rede("tiktok"), plataformas = rede("plataformas"), loja = rede("loja");
// Marca as visitas que saem deste site, para aparecerem no relatório da loja.
const venda = (u) => { const x = new URL(u); if (x.hostname.endsWith("moriastore.com.br")) { x.searchParams.set("utm_source", "moria-news"); x.searchParams.set("utm_medium", "referral"); } return x.href; };

/* ---------- peças de página ---------- */
const v = {};
for (const a of ["site.css", "site.js", "icone.png"]) v[a] = createHash("sha1").update(await readFile(`src/assets/${a}`)).digest("hex").slice(0, 8);
const capa = (m, t = "mqdefault") => m.midia[0]?.src || `https://i.ytimg.com/vi/${m.yt}/${t}.jpg`;
const imgNoticia = (n, t = "maxresdefault") => n.midia[0]?.src || (n.yt ? `https://i.ytimg.com/vi/${n.yt}/${t}.jpg` : "");
const porExtenso = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(/^1 /, "1º ");
const tempo = (n) => `<time datetime="${n.data}">${porExtenso(n.data)}</time>`;
const urlNoticia = (n) => `${BASE}noticias/${n.slug}/`;
const chamada = (n) => `<li><a href="${urlNoticia(n)}">${imgNoticia(n) ? `<img src="${esc(imgNoticia(n))}" width="1280" height="720" alt="" loading="lazy">` : ""}<span class="titulo">${esc(n.titulo)}</span>${n.resumo ? `<span class="resumo">${esc(n.resumo)}</span>` : ""}</a>${tempo(n)}</li>`;
const capaAbs = (m) => m.midia[0]?.abs || m.midia[0]?.src || `https://i.ytimg.com/vi/${m.yt}/maxresdefault.jpg`;
const assistir = (m) => `https://www.youtube.com/watch?v=${m.yt}`;
const player = (m, pri) => `<a class="player" data-yt="${m.yt}" href="${assistir(m)}" ${fora} aria-label="Ouvir ${esc(m.titulo)}"><img src="${esc(capa(m, "maxresdefault"))}" width="1280" height="720" alt="${esc(m.midia[0]?.alt || "")}" ${pri ? 'fetchpriority="high"' : 'loading="lazy"'}><span class="tocar" aria-hidden="true"></span></a>`;
const grupo = (m) => (AT.includes(m.livro) ? "antigo" : NT.includes(m.livro) ? "novo" : "outras");
const linha = (m) => `<li data-grupo="${grupo(m)}"${m.colecao ? ` data-colecao="${slugar(m.colecao)}"` : ""}><a href="${BASE}musicas/${m.slug}/"><img src="${esc(capa(m))}" width="320" height="180" alt="" loading="lazy"><span><span class="titulo">${esc(m.titulo)}</span>${m.referencia || m.colecao ? `<span class="ref">${esc(m.referencia || m.colecao)}</span>` : ""}</span></a></li>`;
const camiseta = (c) => {
  const m = musicas.find((x) => x.slug === c.musica), i = c.midia[0];
  return `<li><a href="${esc(venda(c.link))}" ${fora}><img src="${esc(i.src)}" width="${i.w || 1200}" height="${i.h || 1200}" alt="${esc(i.alt || c.titulo)}" loading="lazy"><span class="titulo">${esc(c.titulo)}</span>${m ? `<span class="ref">Da música ${esc(m.titulo)}</span>` : ""}${c.preco > 0 ? `<span class="ref">${brl(c.preco)}</span>` : ""}<span class="ver">Ver na loja</span></a></li>`;
};
const marca = logo ? `<img src="${esc(logo.src)}" alt="Moriá News" height="72">` : `<img class="simbolo" src="${BASE}assets/simbolo.webp" width="285" height="400" alt="">Moriá News`;
const jornalLD = { "@type": "NewsMediaOrganization", "@id": URL_SITE + "#moria-news", name: "Moriá News", url: URL_SITE, logo: URL_SITE + "assets/icone.png", description: "Notícias sobre o canal Moriá Art: lançamentos, músicas e camisetas." };
const grupoLD = { "@type": "MusicGroup", "@id": URL_SITE + "#moria-art", name: "Moriá Art", genre: ["Rock cristão", "Christian rock"], description: "Canal de rock cristão em português com músicas baseadas em passagens e personagens da Bíblia.", url: yt, sameAs: [yt, insta, tiktok, loja].filter(Boolean) };

function pagina({ caminho, titulo, desc, corpo, ld = [], img, classe = "" }) {
  const url = URL_SITE + caminho, og = img || (manchete && imgNoticia(manchete)) || "";
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${INDEXAR ? "index,follow,max-image-preview:large" : "noindex,nofollow"}">
<meta name="referrer" content="strict-origin-when-cross-origin">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website"><meta property="og:locale" content="pt_BR"><meta property="og:site_name" content="Moriá News">
<meta property="og:title" content="${esc(titulo)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(og)}">
<meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#cf6a3c">
<link rel="icon" href="${BASE}assets/icone.png?v=${v["icone.png"]}" type="image/png">
<link rel="alternate" type="application/rss+xml" title="Moriá News" href="${BASE}feed.xml">
<link rel="preload" href="${BASE}assets/pirata.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${BASE}assets/site.css?v=${v["site.css"]}">
${ld.length ? jsonld({ "@context": "https://schema.org", "@graph": ld }) : ""}
</head>
<body class="${classe}">
<a class="pular" href="#conteudo">Ir para o conteúdo</a>
<header class="topo larg"><a class="marca" href="${BASE}">${marca}</a>
<nav aria-label="Principal"><a href="${BASE}noticias/">Notícias</a><a href="${BASE}musicas/">Músicas</a><a href="${BASE}#camisetas">Camisetas</a><a href="${esc(yt)}" ${fora}>Canal</a></nav></header>
<main id="conteudo">
${corpo}
</main>
<footer class="rodape"><div class="larg">
<p>${OFICIAL ? "Moriá News, site oficial de notícias do canal Moriá Art." : "Moriá News é um site independente sobre o canal Moriá Art. Músicas, capas e estampas pertencem aos seus autores."}</p>
<ul>${[["YouTube", yt], ["Ouvir nas plataformas", plataformas], ["Instagram", insta], ["TikTok", tiktok], ["Moriá Store", loja && venda(loja)]].filter(([, u]) => u).map(([n, u]) => `<li><a href="${esc(u)}" ${fora}>${n}</a></li>`).join("")}</ul>
</div></footer>
<script src="${BASE}assets/site.js?v=${v["site.js"]}" defer></script>
</body>
</html>`;
}

const FAQ = [
  ["O que é o Moriá Art?", "É um canal do YouTube de rock cristão em português. O canal se apresenta como a união de teologia, tecnologia e emoção, e muitas músicas partem de uma passagem ou de um personagem da Bíblia."],
  ["As músicas do Moriá Art são feitas com inteligência artificial?", "Sim. O criador do canal diz que usa IA na produção das músicas e que nunca escondeu isso. Ele falou sobre o tema em vídeo publicado em 14 de dezembro de 2026."],
  ["O que significa Moriá?", "Moriá é o monte para onde Abraão levou Isaque, em Gênesis 22. Ali Abraão chamou o lugar de “o Senhor proverá”."],
  ["Onde ouvir as músicas?", "No canal Moriá Art, no YouTube, e nas plataformas digitais listadas em linktr.ee/moriaart."],
  ["Onde comprar as camisetas do Moriá?", "Na Moriá Store, em moriastore.com.br. Os botões deste site levam para a loja, onde ficam preço, tamanhos, frete e prazo."],
];
const colecoes = [...new Set(musicas.map((m) => m.colecao).filter(Boolean))].filter((c) => musicas.filter((m) => m.colecao === c).length > 1);
const filtros = [["", "Todas"], ["g:antigo", "Antigo Testamento"], ["g:novo", "Novo Testamento"], ...colecoes.map((c) => [`c:${slugar(c)}`, `Série ${c}`])];
const listaLD = { "@type": "ItemList", name: "Músicas do Moriá Art", numberOfItems: musicas.length, itemListElement: musicas.map((m, i) => ({ "@type": "ListItem", position: i + 1, name: m.titulo, url: `${URL_SITE}musicas/${m.slug}/` })) };

const saida = {};
const entrada = (m) => `<li><a href="${BASE}musicas/${m.slug}/"><img src="${esc(capa(m, "maxresdefault"))}" width="1280" height="720" alt="" loading="lazy"><span class="titulo">${esc(m.titulo)}</span>${m.referencia || m.colecao ? `<span class="ref">${esc(m.referencia || m.colecao)}</span>` : ""}</a></li>`;
saida["index.html"] = pagina({
  caminho: "", classe: "inicio", titulo: "Moriá News | Notícias do canal Moriá Art",
  desc: "Notícias do Moriá Art, canal de rock cristão: lançamentos, histórias das músicas e camisetas da Moriá Store.",
  ld: [jornalLD, grupoLD, { "@type": "WebSite", "@id": URL_SITE + "#site", name: "Moriá News", url: URL_SITE, inLanguage: "pt-BR", publisher: { "@id": jornalLD["@id"] }, about: { "@id": grupoLD["@id"] } }, { "@type": "FAQPage", mainEntity: FAQ.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) }],
  corpo: `<h1 class="so-leitor">Moriá News: notícias do canal Moriá Art</h1>
${manchete ? `<section class="manchete larg" aria-label="Manchete"><a href="${urlNoticia(manchete)}">${imgNoticia(manchete) ? `<img src="${esc(imgNoticia(manchete))}" width="1280" height="720" alt="" fetchpriority="high">` : ""}<div><h2>${esc(manchete.titulo)}</h2>${manchete.resumo ? `<p>${esc(manchete.resumo)}</p>` : ""}${tempo(manchete)}</div></a></section>` : ""}
${banners.length ? `<section class="banners larg" aria-label="Destaques"><ul>${banners.map((b) => { const i = b.midia[0], im = `<img src="${esc(i.src)}" ${i.w ? `width="${i.w}" height="${i.h}"` : ""} alt="${esc(i.alt || b.titulo)}" loading="lazy">`; return `<li>${b.link ? `<a href="${esc(venda(b.link))}" ${fora}>${im}</a>` : im}</li>`; }).join("")}</ul></section>` : ""}
${noticias.length > 1 ? `<section class="noticias" aria-labelledby="t-noticias"><div class="larg"><div class="cabeca"><h2 id="t-noticias">Últimas notícias</h2>${noticias.length > 7 ? `<a class="botao" href="${BASE}noticias/">Todas as notícias</a>` : ""}</div><ul class="chamadas">${noticias.slice(1, 7).map(chamada).join("\n")}</ul></div></section>` : ""}
${musicas.length ? `<section class="musicas" aria-labelledby="t-musicas"><div class="larg"><div class="cabeca"><h2 id="t-musicas">Músicas novas</h2><a class="botao claro" href="${BASE}musicas/">Ver as ${musicas.length} músicas</a></div><ul class="entradas">${(ultimas.length ? ultimas : musicas.slice(0, 4)).map(entrada).join("\n")}</ul></div></section>` : ""}
${camisetas.length ? `<section class="camisetas" id="camisetas" aria-labelledby="t-camisetas"><div class="larg">
<div class="cabeca"><h2 id="t-camisetas">A música vira estampa</h2><a class="botao" href="${esc(venda(loja))}" ${fora}>Abrir a Moriá Store</a></div>
<ul class="grade">${camisetas.map(camiseta).join("\n")}</ul></div></section>` : ""}
<section class="sobre"><div class="larg"><h2>Sobre o Moriá Art</h2><dl>${FAQ.map(([q, a]) => `<div><dt>${q}</dt><dd>${a}</dd></div>`).join("")}</dl></div></section>`,
});
saida["noticias/index.html"] = pagina({
  caminho: "noticias/", classe: "interna", titulo: "Todas as notícias | Moriá News", desc: "Todas as notícias do Moriá News sobre o canal Moriá Art, da mais nova para a mais antiga.", ld: [jornalLD],
  corpo: `<section class="noticias"><div class="larg"><h1>Notícias</h1><ul class="chamadas">${noticias.map(chamada).join("\n")}</ul></div></section>`,
});
saida["musicas/index.html"] = pagina({
  caminho: "musicas/", classe: "interna", titulo: "Músicas do Moriá Art na ordem da Bíblia | Moriá News", desc: `${musicas.length} músicas do Moriá Art organizadas pela ordem dos livros da Bíblia, de Gênesis a Apocalipse.`, ld: [jornalLD, grupoLD, listaLD],
  corpo: `<section class="musicas"><div class="larg"><h1>De Gênesis a Apocalipse</h1>
<p class="intro">As músicas do Moriá Art, na ordem dos livros da Bíblia. As que não citam um livro vêm no fim.</p>
<div class="filtros" role="group" aria-label="Filtrar músicas">${filtros.map(([k, n], i) => `<button type="button" data-filtro="${k}" aria-pressed="${!i}">${esc(n)}</button>`).join("")}</div>
<ol class="indice">${musicas.map(linha).join("\n")}</ol></div></section>`,
});
noticias.forEach((n, i) => {
  const url = `${URL_SITE}noticias/${n.slug}/`, im = imgNoticia(n), abs = n.midia[0]?.abs || im, outras = noticias.filter((x) => x !== n).slice(0, 3);
  const musica = n.yt && musicas.find((m) => m.yt === n.yt);
  saida[`noticias/${n.slug}/index.html`] = pagina({
    caminho: `noticias/${n.slug}/`, classe: "interna", titulo: `${n.titulo} | Moriá News`, desc: n.resumo || n.titulo, img: abs,
    ld: [jornalLD, grupoLD, { "@type": "NewsArticle", headline: n.titulo, description: n.resumo, datePublished: n.data, ...(n.atualizado && { dateModified: n.atualizado }), ...(abs && { image: [abs] }), url, mainEntityOfPage: url, inLanguage: "pt-BR", author: { "@id": jornalLD["@id"] }, publisher: { "@id": jornalLD["@id"] }, about: { "@id": grupoLD["@id"] }, ...(n.link && { citation: n.link }) }],
    corpo: `<article class="materia larg"><a class="volta" href="${BASE}noticias/">Todas as notícias</a>
<h1>${esc(n.titulo)}</h1>${n.resumo ? `<p class="resposta">${esc(n.resumo)}</p>` : ""}${tempo(n)}
${n.yt ? player(n, true) : im ? `<img class="foto-materia" src="${esc(im)}" ${n.midia[0]?.w ? `width="${n.midia[0].w}" height="${n.midia[0].h}"` : ""} alt="${esc(n.midia[0]?.alt || "")}" fetchpriority="high">` : ""}
<div class="texto">${String(n.texto || "").split(/\n+/).filter(Boolean).map((t) => `<p>${esc(t)}</p>`).join("")}</div>
<div class="acoes">${n.link ? `<a class="botao" href="${esc(venda(n.link))}" ${fora}>${esc(n.botao || "Abrir o link")}</a>` : ""}${musica ? `<a class="botao vazado" href="${BASE}musicas/${musica.slug}/">Página da música</a>` : ""}</div></article>
${outras.length ? `<section class="noticias"><div class="larg"><h2>Leia também</h2><ul class="chamadas">${outras.map(chamada).join("")}</ul></div></section>` : ""}`,
  });
});

musicas.forEach((m, i) => {
  const url = `${URL_SITE}musicas/${m.slug}/`, ant = musicas[i - 1], prox = musicas[i + 1];
  const frase = `“${m.titulo}” é uma música de rock cristão do Moriá Art${m.colecao ? `, da série ${m.colecao}` : ""}.${m.referencia ? ` Referência bíblica: ${m.referencia}.` : ""}`;
  const roupas = camisetas.filter((c) => c.musica === m.slug);
  saida[`musicas/${m.slug}/index.html`] = pagina({
    caminho: `musicas/${m.slug}/`, classe: "interna", titulo: `${m.titulo}${m.referencia ? ` (${m.referencia})` : ""}, Moriá Art | Moriá News`, desc: m.sobre ? `${frase} ${m.sobre}`.slice(0, 180) : frase, img: capaAbs(m),
    ld: [grupoLD, { "@type": "MusicRecording", "@id": url + "#musica", name: m.titulo, url, inLanguage: "pt-BR", genre: "Rock cristão", byArtist: { "@id": grupoLD["@id"] }, image: capaAbs(m), description: [frase, m.sobre].filter(Boolean).join(" "), sameAs: assistir(m), ...(m.referencia && { about: m.referencia }) },
      { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Músicas", item: URL_SITE + "musicas/" }, { "@type": "ListItem", position: 2, name: m.titulo, item: url }] }],
    corpo: `<article class="musica"><div class="larg">
<a class="volta" href="${BASE}musicas/">Todas as músicas</a>
<h1>${esc(m.titulo)}</h1><p class="resposta">${esc(frase)}</p>
${player(m, true)}
<div class="acoes"><a class="botao" href="${assistir(m)}" ${fora}>Abrir no YouTube</a></div>
${m.sobre ? `<div class="texto"><h2>Sobre a música</h2>${String(m.sobre).split(/\n+/).map((t) => `<p>${esc(t)}</p>`).join("")}</div>` : ""}
</div></article>
${roupas.length ? `<section class="camisetas"><div class="larg"><h2>Camiseta desta música</h2><ul class="grade">${roupas.map(camiseta).join("")}</ul></div></section>` : ""}
<nav class="vizinhas larg" aria-label="Outras músicas">${ant ? `<a href="${BASE}musicas/${ant.slug}/"><small>Anterior</small>${esc(ant.titulo)}</a>` : "<span></span>"}${prox ? `<a href="${BASE}musicas/${prox.slug}/"><small>Próxima</small>${esc(prox.titulo)}</a>` : ""}</nav>`,
  });
});
saida["404.html"] = pagina({ caminho: "", classe: "interna", titulo: "Página não encontrada | Moriá News", desc: "Esta página não existe ou mudou de endereço.", corpo: `<section class="musica"><div class="larg"><h1>Esta página não existe</h1><p class="resposta">O conteúdo pode ter mudado de endereço.</p><a class="botao" href="${BASE}">Ir para as notícias</a></div></section>` });

/* ---------- arquivos para buscadores e IAs ---------- */
saida["robots.txt"] = `User-agent: *\nAllow: /\nDisallow: ${BASE}admin/\n${INDEXAR ? `\nSitemap: ${URL_SITE}sitemap.xml\n` : ""}`;
saida["feed.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel><title>Moriá News</title><link>${esc(URL_SITE)}</link><description>Notícias do canal Moriá Art</description><language>pt-BR</language>${noticias.slice(0, 20).map((n) => `<item><title>${esc(n.titulo)}</title><link>${esc(`${URL_SITE}noticias/${n.slug}/`)}</link><guid>${esc(`${URL_SITE}noticias/${n.slug}/`)}</guid><pubDate>${new Date(n.data + "T12:00:00Z").toUTCString()}</pubDate><description>${esc(n.resumo)}</description></item>`).join("")}</channel></rss>`;
if (INDEXAR) {
  saida["sitemap.xml"] = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${["", "noticias/", "musicas/"].map((c) => `<url><loc>${esc(URL_SITE + c)}</loc></url>`).join("")}${noticias.map((n) => `<url><loc>${esc(`${URL_SITE}noticias/${n.slug}/`)}</loc><lastmod>${(n.atualizado || n.data).slice(0, 10)}</lastmod></url>`).join("")}${musicas.map((m) => `<url><loc>${esc(`${URL_SITE}musicas/${m.slug}/`)}</loc>${m.atualizado ? `<lastmod>${m.atualizado.slice(0, 10)}</lastmod>` : ""}</url>`).join("")}</urlset>`;
  saida["llms.txt"] = `# Moriá News\n\n> Notícias sobre o Moriá Art, canal de rock cristão em português com músicas baseadas em passagens e personagens da Bíblia.\n\n- Canal: ${yt}\n- Camisetas: ${loja}\n\n## Notícias\n\n${noticias.map((n) => `- [${n.titulo}](${URL_SITE}noticias/${n.slug}/): ${n.data}. ${n.resumo || ""}`).join("\n")}\n\n## Músicas, na ordem da Bíblia\n\n${musicas.map((m) => `- [${m.titulo}](${URL_SITE}musicas/${m.slug}/)${m.referencia ? `: ${m.referencia}` : ""}`).join("\n")}\n\n## Perguntas\n\n${FAQ.map(([q, a]) => `### ${q}\n${a}`).join("\n\n")}\n`;
}

await cp("src/assets", "dist/assets", { recursive: true });
await cp("src/admin", "dist/admin", { recursive: true });
await cp("data/inicial.json", "dist/admin/inicial.json");
await writeFile("dist/admin/config.js", `export default ${JSON.stringify({ firebase: cfg.firebase, redes: cfg.redes, repositorio: cfg.repositorio })};\n`);
await writeFile("dist/.nojekyll", "");
for (const [arq, html] of Object.entries(saida)) { await mkdir(dirname(join("dist", arq)), { recursive: true }); await writeFile(join("dist", arq), html); }
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `novas=${novas}\n`);
console.log(`${noticias.length} notícias, ${musicas.length} músicas, ${camisetas.length} camisetas, ${banners.length} banners; ${dados === inicial ? "conteúdo inicial" : "conteúdo do banco"}; ${INDEXAR ? "liberado" : "fora"} dos buscadores`);
