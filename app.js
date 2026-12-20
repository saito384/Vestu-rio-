/* Rota Vestuário – carrega o app em partes (offline pelo service worker) */
(async () => {
  const P = ["app-v28-h1.js", "app-v28-h2.js", "app-v28-h3.js", "app-v26-2c.js", "app-v28-t1.js", "app-v28-t2.js", "app-v28-t3.js"];
  try {
    const t = await Promise.all(P.map(u => fetch(u, {cache:'no-cache'}).then(r => { if (!r.ok) throw new Error(u); return r.text(); })));
    (0, eval)(t.join('') + '\n//# sourceURL=app-completo.js');
  } catch (e) { document.body.insertAdjacentHTML('afterbegin', '<div style="background:#c0392b;color:#fff;padding:12px;font:16px sans-serif">Não consegui abrir o app. Conecte na internet e abra de novo.</div>'); }
})();
