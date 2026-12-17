import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch, serverTimestamp, Bytes } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import cfg from "./config.js";
import { LIVROS, slugar, https, video, ordenar } from "../assets/comum.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };
const naOrdem = (l) => [...l].sort((a, b) => (a.ordem ?? 999) - (b.ordem ?? 999) || a.titulo.localeCompare(b.titulo, "pt-BR"));

/* ---------- o que cada tela tem ---------- */
const recentes = (l) => [...l].sort((a, b) => (b.data || "").localeCompare(a.data || ""));
const hoje = () => new Date().toLocaleDateString("sv-SE");
const TIPOS = {
  noticias: {
    nome: "Notícias", novo: "Nova notícia", ordenar: recentes, dica: "A notícia com a data mais nova vira a manchete.",
    midiaDica: "Aceita GIF de até 8 MB. Se o link for do YouTube, a imagem é opcional. Prefira imagens deitadas.",
    campos: [["titulo", "Título"], ["data", "Data", "data"], ["resumo", "Resumo, em uma ou duas frases", "area"], ["texto", "Texto", "area"], ["link", "Link: vídeo, camiseta ou fonte", "url"], ["botao", "Texto do botão do link", "texto", "Ouvir a música"]],
  },
  musicas: {
    nome: "Músicas", novo: "Nova música", ordenar, dica: "A lista segue a ordem da Bíblia, como no site.",
    midiaDica: "Opcional. Sem imagem, o site usa a capa do próprio vídeo. Prefira imagens deitadas.",
    campos: [["titulo", "Nome da música"], ["link", "Link do vídeo no YouTube", "url"], ["livro", "Livro da Bíblia", "livro"], ["referencia", "Referência", "texto", "Sansão, Juízes 16"], ["colecao", "Série", "texto", "Milagres"], ["data", "Data de lançamento", "data"], ["sobre", "Sobre a música", "area"]],
  },
  camisetas: {
    nome: "Camisetas", novo: "Nova camiseta", ordenar: naOrdem, dica: "Cada camiseta leva para o link dela na loja.",
    midiaDica: "Obrigatória. Prefira imagens quadradas. A primeira é a que aparece.", precisaMidia: true,
    campos: [["titulo", "Nome da camiseta"], ["link", "Link na loja", "url"], ["musica", "Música de origem", "musica"], ["preco", "Preço (R$), opcional", "numero", "189,90"], ["ordem", "Posição", "numero", "1 aparece primeiro"]],
  },
  banners: {
    nome: "Banners", novo: "Novo banner", ordenar: naOrdem, dica: "Imagens ou GIFs com link, logo abaixo da manchete. Sem banners, o espaço some.",
    midiaDica: "Obrigatória. Aceita GIF animado de até 8 MB.", precisaMidia: true,
    campos: [["titulo", "Descrição da imagem"], ["link", "Para onde leva ao clicar", "url"], ["ordem", "Posição", "numero", "1 aparece primeiro"]],
  },
};
const form = $("#form"), formConfig = $("#form-config");
const dados = { noticias: [], musicas: [], camisetas: [], banners: [] };
let db, auth, tipo = "noticias", atual = null, midia = [], site = {}, logo = null, mudou = false, ocupado = false;
let enviadas = new Set(); // imagens enviadas e ainda não salvas

let relogio;
function avisar(msg, erro = false) {
  const a = $("#aviso"); a.textContent = msg; a.className = erro ? "erro" : ""; a.hidden = false;
  clearTimeout(relogio); if (!erro) relogio = setTimeout(() => (a.hidden = true), 6000);
}
const explicar = (e) => e?.code === "permission-denied" ? "Esta conta não tem permissão para salvar." : e?.code === "unavailable" ? "Sem conexão com o banco. Confira a internet e tente de novo." : e?.code === "resource-exhausted" ? "A cota gratuita de hoje acabou. Tente amanhã." : e?.message || "Algo deu errado.";
const tentar = (fn) => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); avisar(explicar(e), true); } };

/* ---------- imagens: comprimidas aqui e guardadas em partes no Firestore ---------- */
const PARTE = 900 * 1024, MAX_GIF = 8 * 1048576;
const novoId = () => Date.now().toString(36) + "-" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
async function comprimir(arq) {
  let bmp; try { bmp = await createImageBitmap(arq); } catch { throw new Error("O navegador não conseguiu abrir este arquivo. Use JPG, PNG, WebP ou GIF."); }
  const medidas = { largura: bmp.width, altura: bmp.height };
  if (arq.type === "image/gif") {
    if (arq.size > MAX_GIF) throw new Error(`Este GIF tem ${(arq.size / 1048576).toFixed(1)} MB. O limite é 8 MB.`);
    return { bytes: new Uint8Array(await arq.arrayBuffer()), ext: "gif", ...medidas };
  }
  for (const [lado, q] of [[1600, 0.82], [1400, 0.72], [1200, 0.6], [900, 0.5]]) {
    const f = Math.min(1, lado / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * f)); c.height = Math.max(1, Math.round(bmp.height * f));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const b = await new Promise((r) => c.toBlob(r, "image/webp", q));
    if (b?.type !== "image/webp") throw new Error("Este navegador não gera WebP. Use o Chrome, o Edge ou o Firefox.");
    if (b.size <= PARTE) return { bytes: new Uint8Array(await b.arrayBuffer()), ext: "webp", largura: c.width, altura: c.height };
  }
  throw new Error("A imagem ficou grande demais mesmo comprimida. Envie uma menor.");
}
const previas = new Map();
async function enviar(arq) {
  const { bytes, ...info } = await comprimir(arq);
  const m = { id: novoId(), partes: Math.ceil(bytes.length / PARTE), alt: "", ...info };
  try { for (let i = 0; i < m.partes; i++) { avisar(m.partes > 1 ? `Enviando parte ${i + 1} de ${m.partes}…` : "Enviando…"); await setDoc(doc(db, "midia", `${m.id}-${i}`), { dados: Bytes.fromUint8Array(bytes.slice(i * PARTE, (i + 1) * PARTE)) }); } }
  catch (e) { await apagarMidia([m]); throw e; }
  previas.set(m.id, URL.createObjectURL(new Blob([bytes], { type: `image/${m.ext}` })));
  return m;
}
async function apagarMidia(lista) {
  for (const m of lista) if (m?.id) for (let i = 0; i < m.partes; i++) await deleteDoc(doc(db, "midia", `${m.id}-${i}`)).catch((e) => console.warn("Imagem não apagada", e));
}
async function previa(m) {
  if (m.url) return m.url;
  if (!previas.has(m.id)) {
    const p = [];
    for (let i = 0; i < m.partes; i++) { const d = await getDoc(doc(db, "midia", `${m.id}-${i}`)); if (!d.exists()) return ""; p.push(d.data().dados.toUint8Array()); }
    previas.set(m.id, URL.createObjectURL(new Blob(p, { type: `image/${m.ext}` })));
  }
  return previas.get(m.id);
}
const mostrar = (img, m) => previa(m).then((u) => { if (u) img.src = u; }).catch(() => {});

/* ---------- telas ---------- */
function tela(nome) {
  for (const t of ["lista", "editar", "config"]) $(`#tela-${t}`).hidden = t !== nome;
  document.querySelectorAll("[data-tela]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.tela === (nome === "config" ? "config" : tipo)));
  scrollTo(0, 0);
}
function podeSair() {
  if (ocupado) { avisar("Espere o envio terminar.", true); return false; }
  if (mudou) { avisar("Há mudanças não salvas. Salve, ou clique de novo para descartar.", true); mudou = false; return false; }
  const sobras = [...enviadas]; enviadas = new Set(); apagarMidia(sobras);
  $("#aviso").hidden = true;
  return true;
}
function listar() {
  const T = TIPOS[tipo];
  $("#lista-titulo").textContent = T.nome; $("#novo").textContent = T.novo; $("#lista-dica").textContent = T.dica + " As mudanças entram no site em até uma hora. Para não esperar, use “Atualizar o site agora” e clique em “Run workflow” no GitHub.";
  $("#vazio").hidden = Object.values(dados).some((l) => l.length);
  $("#lista").replaceChildren(...dados[tipo].map((x) => {
    const capa = el("img", { alt: "", loading: "lazy" });
    if (x.midia?.[0]) mostrar(capa, x.midia[0]); else if (video(x.link)) capa.src = `https://i.ytimg.com/vi/${video(x.link)}/mqdefault.jpg`;
    const b = el("button", { type: "button" }, capa, el("span", {}, el("strong", {}, x.titulo), el("small", {}, (tipo === "noticias" && x.data?.split("-").reverse().join("/")) || x.referencia || x.colecao || x.link || "")), el("span", {}, x.publicado ? "No site" : "Oculto"));
    b.onclick = () => editar(x);
    return el("li", {}, b);
  }));
  tela("lista");
}
async function carregar() {
  for (const t of Object.keys(TIPOS)) dados[t] = TIPOS[t].ordenar((await getDocs(collection(db, t))).docs.map((d) => ({ ...d.data(), id: d.id })));
}

/* ---------- edição ---------- */
const numero = (s) => { s = String(s).trim().replace(/^R\$\s*/, ""); if (!s) return null; if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN; };
function campo([nome, rotulo, t = "texto", dica = ""], x) {
  const v = x[nome];
  if (t === "marca") return el("label", { className: "marcar" }, el("input", { type: "checkbox", name: nome, checked: !!v }), rotulo);
  let c;
  if (t === "area") c = el("textarea", { name: nome, rows: 5, value: v || "" });
  else if (t === "livro" || t === "musica") {
    const ops = t === "livro" ? LIVROS.map((l) => [l, l]) : dados.musicas.map((m) => [m.slug, m.titulo]);
    c = el("select", { name: nome }, el("option", { value: "" }, "Nenhum"), ...ops.map(([value, n]) => el("option", { value }, n))); c.value = v || "";
  } else c = el("input", { name: nome, type: t === "url" ? "url" : t === "data" ? "date" : "text", inputMode: t === "numero" ? "decimal" : "", placeholder: dica, value: v == null ? "" : t === "numero" ? String(v).replace(".", ",") : v });
  return el("label", {}, rotulo, c);
}
function editar(x) {
  const T = TIPOS[tipo]; atual = x; mudou = false;
  const d = x || { publicado: true, data: tipo === "noticias" ? hoje() : "" };
  midia = (d.midia || []).map((m) => ({ ...m }));
  $("#editar-titulo").textContent = x ? x.titulo : T.novo; $("#midia-dica").textContent = T.midiaDica; $("#excluir").hidden = !x;
  $("#campos").replaceChildren(el("legend", {}, "Informações"), ...T.campos.map((c) => campo(c, d)), campo(["publicado", "Mostrar no site", "marca"], d));
  desenharMidia(); tela("editar");
}
function desenharMidia() {
  $("#midia").replaceChildren(...midia.map((m, i) => {
    const img = el("img", { alt: "" }); mostrar(img, m);
    const alt = el("input", { value: m.alt || "", placeholder: "O que aparece na imagem", ariaLabel: "Descrição da imagem" }); alt.oninput = () => { m.alt = alt.value; };
    const tirar = el("button", { type: "button", className: "link" }, "Remover"); tirar.onclick = () => { midia.splice(i, 1); mudou = true; desenharMidia(); };
    const acoes = el("div", { className: "acoes" }, tirar);
    if (i) { const c = el("button", { type: "button", className: "link" }, "Usar como principal"); c.onclick = () => { midia.unshift(...midia.splice(i, 1)); mudou = true; desenharMidia(); }; acoes.prepend(c); }
    return el("div", { className: "foto" }, img, alt, acoes);
  }));
}
const aoEscolher = (input, botao, fn) => (input.onchange = async () => {
  const a = input.files[0]; input.value = ""; if (!a || ocupado) return;
  ocupado = true; botao.disabled = true;
  try { const m = await enviar(a); enviadas.add(m); fn(m); mudou = true; avisar("Imagem enviada. Salve para guardar."); } catch (e) { console.error(e); avisar(explicar(e), true); }
  ocupado = false; botao.disabled = false;
});
aoEscolher($("#arquivo"), $("#salvar"), (m) => { midia.unshift(m); desenharMidia(); });
form.oninput = () => { mudou = true; };
form.onsubmit = tentar(async (ev) => {
  ev.preventDefault(); if (ocupado) return;
  const T = TIPOS[tipo], d = {};
  const parar = (c, msg) => { avisar(msg, true); form.elements[c]?.focus(); };
  for (const [n, r, t] of [...T.campos, ["publicado", "", "marca"]]) {
    const c = form.elements[n]; d[n] = t === "marca" ? c.checked : t === "numero" ? numero(c.value) : c.value.trim();
    if (Number.isNaN(d[n])) return parar(n, `Use só números em “${r}”.`);
  }
  if (!d.titulo) return parar("titulo", "Preencha o nome.");
  if (tipo === "noticias" && !d.data) return parar("data", "Escolha a data da notícia.");
  if (tipo === "musicas" && !video(d.link)) return parar("link", "Cole o link de um vídeo do YouTube.");
  if (tipo === "camisetas" && !https(d.link)) return parar("link", "Cole o link da camiseta na loja, começando com https://");
  if (d.link && !https(d.link)) return parar("link", "O link precisa começar com https://");
  if (T.precisaMidia && !midia.length) return avisar("Adicione uma imagem ou um GIF antes de salvar.", true);
  // O endereço da página é definido uma vez, para links antigos não quebrarem.
  let slug = atual?.slug || slugar(d.titulo) || "item";
  if (!atual) for (let i = 2, b = slug; dados[tipo].some((x) => x.id === slug || x.slug === slug); i++) slug = `${b}-${i}`;
  ocupado = true; $("#salvar").disabled = true;
  try {
    const lote = writeBatch(db);
    lote.set(doc(db, tipo, atual?.id || slug), { ...d, slug, midia, atualizadoEm: serverTimestamp() });
    await lote.commit();
    const ficam = new Set(midia.map((m) => m.id));
    await apagarMidia([...(atual?.midia || []), ...enviadas].filter((m) => m.id && !ficam.has(m.id)));
    enviadas = new Set(); mudou = false;
  } finally { ocupado = false; $("#salvar").disabled = false; }
  await carregar(); listar(); avisar("Salvo. Entra no site na próxima atualização.");
});
$("#excluir").onclick = () => { $("#confirma-nome").textContent = atual.titulo; $("#confirma").returnValue = ""; $("#confirma").showModal(); };
$("#confirma").onclose = tentar(async () => {
  if ($("#confirma").returnValue !== "sim") return;
  await deleteDoc(doc(db, tipo, atual.id));
  await apagarMidia([...(atual.midia || []), ...enviadas]); enviadas = new Set(); mudou = false;
  await carregar(); listar(); avisar("Excluído.");
});

/* ---------- configurações ---------- */
const LINKS = ["youtube", "loja", "instagram", "tiktok", "plataformas"];
function desenharLogo() {
  $("#logo").replaceChildren(); if (!logo) return;
  const img = el("img", { alt: "Logo atual" }); mostrar(img, logo);
  const r = el("button", { type: "button", className: "link" }, "Remover logo"); r.onclick = () => { logo = null; mudou = true; desenharLogo(); };
  $("#logo").append(img, r);
}
function abrirConfig() {
  for (const k of LINKS) formConfig.elements[k].value = site[k] || cfg.redes[k] || "";
  for (const k of ["indexar", "oficial"]) formConfig.elements[k].checked = !!site[k];
  logo = site.logo || null; mudou = false; desenharLogo(); tela("config");
}
aoEscolher($("#arquivo-logo"), $("#salvar-config"), (m) => { logo = m; desenharLogo(); });
formConfig.oninput = () => { mudou = true; };
formConfig.onsubmit = tentar(async (ev) => {
  ev.preventDefault(); if (ocupado) return;
  const d = { logo };
  for (const k of LINKS) { d[k] = formConfig.elements[k].value.trim(); if (d[k] && !https(d[k])) return avisar("Os links precisam começar com https://", true); }
  for (const k of ["indexar", "oficial"]) d[k] = formConfig.elements[k].checked;
  await setDoc(doc(db, "config", "site"), d);
  await apagarMidia([site.logo, ...enviadas].filter((m) => m?.id && m.id !== logo?.id));
  enviadas = new Set(); site = d; mudou = false; avisar("Configurações salvas.");
});

/* ---------- navegação e acesso ---------- */
document.querySelectorAll("[data-tela]").forEach((b) => (b.onclick = () => { if (!podeSair()) return; if (b.dataset.tela === "config") return abrirConfig(); tipo = b.dataset.tela; listar(); }));
$("#voltar").onclick = () => podeSair() && listar();
$("#novo").onclick = () => editar(null);
$("#atualizar").href = `${cfg.repositorio}/actions/workflows/publicar.yml`;
$("#importar").onclick = tentar(async () => {
  const ini = await (await fetch("inicial.json")).json(), lote = writeBatch(db);
  for (const t of Object.keys(TIPOS)) for (const x of ini[t]) lote.set(doc(db, t, x.slug), { ...x, atualizadoEm: serverTimestamp() });
  await lote.commit(); await carregar(); listar(); avisar("Conteúdo trazido. Abra um item para editar.");
});
addEventListener("beforeunload", (e) => (mudou || ocupado) && e.preventDefault());

if (!cfg.firebase.projectId) {
  $("#carregando").hidden = true; $("#entrar").hidden = false; $("#btn-entrar").hidden = true;
  $("#entrar-msg").textContent = "Falta conectar o Firebase. Preencha a parte “firebase” do arquivo site.config.json, como explica o README.";
} else {
  const app = initializeApp(cfg.firebase); auth = getAuth(app); db = getFirestore(app);
  $("#btn-entrar").onclick = async () => {
    try { await signInWithPopup(auth, new GoogleAuthProvider()); }
    catch (e) {
      if (/popup-closed|cancelled-popup/.test(e.code)) return;
      $("#entrar-msg").textContent = e.code === "auth/popup-blocked" ? "O navegador bloqueou a janela do Google. Libere os pop-ups deste site e tente de novo." : e.code === "auth/unauthorized-domain" ? "Este endereço ainda não está autorizado no Firebase." : `Não foi possível entrar (${e.code}).`;
    }
  };
  $("#sair").onclick = () => podeSair() && signOut(auth);
  onAuthStateChanged(auth, async (u) => {
    $("#carregando").hidden = true;
    if (!u) { $("#menu").hidden = true; tela(""); $("#entrar").hidden = false; return; }
    try { await getDoc(doc(db, "privado", "acesso")); } // só o administrador lê "privado"
    catch (e) {
      $("#entrar").hidden = false;
      if (e.code === "permission-denied") { $("#entrar-msg").textContent = `${u.email} não tem acesso a este painel. Entre com a conta autorizada.`; await signOut(auth); } else $("#entrar-msg").textContent = explicar(e);
      return;
    }
    $("#entrar").hidden = true; $("#menu").hidden = false;
    await tentar(async () => { const s = await getDoc(doc(db, "config", "site")); site = s.exists() ? s.data() : {}; await carregar(); listar(); })();
  });
}
