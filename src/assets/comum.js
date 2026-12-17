// Usado pelo gerador do site e pelo painel.
export const AT = ["Gênesis","Êxodo","Levítico","Números","Deuteronômio","Josué","Juízes","Rute","1 Samuel","2 Samuel","1 Reis","2 Reis","1 Crônicas","2 Crônicas","Esdras","Neemias","Ester","Jó","Salmos","Provérbios","Eclesiastes","Cânticos","Isaías","Jeremias","Lamentações","Ezequiel","Daniel","Oséias","Joel","Amós","Obadias","Jonas","Miquéias","Naum","Habacuque","Sofonias","Ageu","Zacarias","Malaquias"];
export const NT = ["Mateus","Marcos","Lucas","João","Atos","Romanos","1 Coríntios","2 Coríntios","Gálatas","Efésios","Filipenses","Colossenses","1 Tessalonicenses","2 Tessalonicenses","1 Timóteo","2 Timóteo","Tito","Filemom","Hebreus","Tiago","1 Pedro","2 Pedro","1 João","2 João","3 João","Judas","Apocalipse"];
export const LIVROS = [...AT, ...NT];
export const slugar = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 70);
export const https = (u) => { try { const x = new URL(u); return x.protocol === "https:" ? x.href : ""; } catch { return ""; } };
// Devolve o código do vídeo, ou "" se o link não for do YouTube.
export const video = (u) => {
  const h = https(u); if (!h) return "";
  const x = new URL(h), host = x.hostname.replace(/^(www|m|music)\./, "");
  const id = host === "youtu.be" ? x.pathname.slice(1) : host === "youtube.com" ? x.searchParams.get("v") || x.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1] : "";
  return /^[\w-]{11}$/.test(id || "") ? id : "";
};
// Ordem da Bíblia: livro, depois capítulo. Sem livro, vai para o fim.
export const posicao = (m) => {
  const i = LIVROS.indexOf(m.livro);
  if (i < 0) return 1e6;
  const r = String(m.referencia || ""), p = r.lastIndexOf(m.livro);
  return i * 1000 + (p < 0 ? 0 : Number(r.slice(p + m.livro.length).match(/^\s*(\d+)/)?.[1] || 0));
};
export const ordenar = (l) => [...l].sort((a, b) => posicao(a) - posicao(b) || a.titulo.localeCompare(b.titulo, "pt-BR"));
