// Toca o vídeo na própria página. Sem JavaScript, o link abre o YouTube.
document.querySelectorAll("[data-yt]").forEach((a) => a.addEventListener("click", (e) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  const f = document.createElement("iframe");
  f.src = `https://www.youtube-nocookie.com/embed/${a.dataset.yt}?autoplay=1&rel=0`;
  f.title = a.getAttribute("aria-label"); f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen"; f.allowFullscreen = true; f.className = "player";
  f.referrerPolicy = "strict-origin-when-cross-origin";
  a.replaceWith(f); f.focus();
}));
const botoes = [...document.querySelectorAll("[data-filtro]")];
botoes.forEach((b) => b.addEventListener("click", () => {
  const [t, k] = b.dataset.filtro.split(":");
  botoes.forEach((x) => x.setAttribute("aria-pressed", x === b));
  document.querySelectorAll(".indice li").forEach((l) => { l.hidden = !!t && (t === "g" ? l.dataset.grupo : l.dataset.colecao) !== k; });
}));
