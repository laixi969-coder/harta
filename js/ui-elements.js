export const esc = (v) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export function toast(t) {
  const el = document.getElementById("toast");
  el.textContent = t;
  el.classList.remove("hidden");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add("hidden"), 3200);
}

export function chip(text, tone = "") {
  return `<span class="chip${tone ? ` ${tone}` : ""}">${esc(text)}</span>`;
}

export function rowCard({ title, meta, chips = "", actions = "" }) {
  return `<div class="row">
      <div class="row-main">
        <div class="row-head"><strong>${esc(title)}</strong>${chips}</div>
        ${meta ? `<div class="meta">${meta}</div>` : ""}
      </div>
      <div class="row-acts">${actions}</div>
    </div>`;
}
