  return [cen(String(D.cfg.loja || 'Rota Vestuário').toUpperCase()), cen('PEDIDO'), hr,
    'Pedido: ' + (p.numero || p.id.slice(-6).toUpperCase()), qb('Cliente: ' + String(p.cliente).toUpperCase()),
    'CPF: ' + (p.cpf || '—') + (p.nascimento ? '   Nasc.: ' + fmtData(p.nascimento) : ''),
    qb('Endereço: ' + ([p.endereco, p.bairro, p.cidade].filter(Boolean).join(' - ') || '—') + (p.referencia ? ' - Ref: ' + p.referencia : '')),
    ...(p.telefone ? ['WhatsApp: ' + p.telefone] : []),
    'Semana / ano: ' + (m ? `${+m[2]} / ${m[1]}` : (p.semanaNome || '')) + '   Tipo: ABERTURA' + (rev ? ' REVENDA' : ''),
    qb('Vendedor: ' + [p.rota, p.vendedor].filter(Boolean).join(' - ')),
    'Data pedido: ' + fmtData(p.data) + (p.hora ? ' ' + p.hora : ''), 'Data retorno: ' + fmtData(vencAtual(p)), hr,
    cen(rev ? '*** DEIXADOS PARA REVENDA ***' : '*** VENDIDOS ***'),
    ...p.itens.map(i => qb(i.nome) + '\n' + duas(`  ${i.qtd} x ${R(i.preco)}`, R(i.qtd*i.preco))), hr,
    cen('*** TOTAIS ***'), duas(`Bruto vendido (${p.itens.reduce((s,i)=>s+i.qtd,0)} itens)`, R(bruto)),
    duas(rev ? 'Comissão (30%)' : 'Desconto (30%)', '-' + R(r2(bruto - p.aReceber))), duas('LÍQUIDO A PAGAR', R(p.aReceber)),
    ...(p.entrada ? [duas('Entrada paga', R(p.entrada))] : []), hr,
    qb(`Recebi as mercadorias acima e me comprometo a ${rev ? 'acertar as vendidas e devolver as não vendidas' : 'pagar ' + R(falta(p))} na data de retorno.${rev ? '' : ' Compra para uso próprio, sem devolução das peças.'}`),
    ...(avisosDe(p) ? [hr, qb(avisosDe(p))] : [])].join('\n');
}
const ALFA_TK = (() => { let s = ''; for (let c = 97; c < 123; c++) if (c !== 108 && c !== 111) s += String.fromCharCode(c); for (let c = 65; c < 91; c++) if (c !== 73 && c !== 79) s += String.fromCharCode(c); for (let c = 50; c < 58; c++) s += String.fromCharCode(c); return s; })();
const tokenNovo = () => { const a = new Uint8Array(18); crypto.getRandomValues(a); return [...a].map(x => ALFA_TK[x % 56]).join(''); };
function linkContrato(token){ return location.origin + location.pathname.replace(/[^/]*$/, '') + 'contrato.html#t=' + token + '&u=' + encodeURIComponent(D.cfg.nuvemUrl); }
function cardContrato(p){
  const c = p.contrato, a = c && D.assin[c.token];
  return `<div class="card"><div class="secT">📄 Contrato ${a ? '<span class="bdg ok" style="margin-left:auto">Assinado</span>' : c ? '<span class="bdg" style="margin-left:auto">Aguardando assinatura</span>' : ''}</div>
    ${a ? `<div class="mut">Assinado por <b>${esc(a.nome)}</b> em ${new Date(a.assinadoEm).toLocaleString('pt-BR')}</div>${a.img ? `<img src="${esc(a.img)}" alt="Assinatura" style="display:block;max-width:100%;height:80px;object-fit:contain;background:#fff;border:1px solid var(--line);border-radius:10px;margin-top:8px">` : ''}`
      : c ? `<div class="mut">Enviado em ${new Date(c.enviadoEm).toLocaleString('pt-BR')}. Quando a cliente assinar, aparece aqui sozinho.</div>`
      : '<div class="mut">Mande o contrato pelo WhatsApp: a cliente abre o link, lê e assina com o dedo.</div>'}
    <div class="btns">${a ? '<button class="btn sec sm" id="ctVer">Ver contrato assinado</button>' : `<button class="btn sm" id="ctEnv">✍ ${c ? 'Reenviar' : 'Enviar'} contrato pelo WhatsApp</button>${c ? '<button class="btn sec sm" id="ctVer">Ver contrato</button>' : ''}`}</div></div>`;
}
function padAssinatura(cv){
  const g = cv.getContext('2d'); let desenhou = false, ult = null;
  const ajusta = () => { const r = cv.getBoundingClientRect(), k = window.devicePixelRatio || 1; cv.width = Math.round(r.width*k); cv.height = Math.round(r.height*k); g.setTransform(k,0,0,k,0,0); g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#111'; desenhou = false; };
  ajusta();
  const pt = e => { const r = cv.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top}; };
  cv.style.touchAction = 'none';
  cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); ult = pt(e); g.beginPath(); g.arc(ult.x, ult.y, 1, 0, 7); g.fill(); desenhou = true; };
  cv.onpointermove = e => { if (!ult) return; const q = pt(e); g.beginPath(); g.moveTo(ult.x, ult.y); g.lineTo(q.x, q.y); g.stroke(); ult = q; };
  cv.onpointerup = cv.onpointercancel = () => { ult = null; };
  return { limpar: ajusta, vazio: () => !desenhou, png: () => { const o = document.createElement('canvas'); o.width = 500; o.height = Math.round(500*cv.height/cv.width); const og = o.getContext('2d'); og.fillStyle = '#fff'; og.fillRect(0,0,o.width,o.height); og.drawImage(cv, 0, 0, o.width, o.height); return o.toDataURL('image/png'); } };
}
function enviarContrato(p, depois){
  if (p.contrato && D.assin[p.contrato.token]) { if (depois) return depois(''); toast('Esse contrato já foi assinado.'); return; }
  const v = D.cfg.vendedor || p.vendedor || '';
  D.cfg.assVend ||= {};
  const salva = D.cfg.assVend[v];
  abrirModal(`<h3>Assinatura do vendedor</h3><p class="mut">${esc(v)} assina primeiro. Depois o termo vai para ${esc(p.cliente)} assinar pelo WhatsApp.</p>
    ${salva ? `<div id="avS"><img src="${salva}" alt="Sua assinatura" style="display:block;width:100%;height:110px;object-fit:contain;background:#fff;border:1px solid var(--line);border-radius:12px"><div class="btns"><button class="btn ok full" id="avUsar">Usar minha assinatura</button><button class="btn sec full" id="avNova">Assinar de novo</button></div></div>` : ''}
    <div id="avD" style="${salva ? 'display:none' : ''}"><canvas id="avC" style="display:block;width:100%;height:150px;background:#fff;border:2px dashed #cfc6b5;border-radius:12px"></canvas>
      <div class="mut" style="text-align:center">Assine com o dedo no quadro</div>
      <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="avLem" checked style="width:auto"> Guardar minha assinatura neste celular</label>
      <div class="btns"><button class="btn sec" id="avLimpa">Limpar</button><button class="btn ok" id="avOk" style="flex:1">Assinar e gerar o link</button></div></div>
    <div class="btns"><button class="btn sec full" id="avX">Cancelar</button></div>`);
  let pad = null; const abrirPad = () => { $('#avD').style.display = ''; if ($('#avS')) $('#avS').style.display = 'none'; pad = padAssinatura($('#avC')); };
  if (!salva) abrirPad();
  $('#avX').onclick = fecharModal;
  if ($('#avUsar')) $('#avUsar').onclick = () => gerarContrato(p, salva, depois);
  if ($('#avNova')) $('#avNova').onclick = abrirPad;
  $('#avLimpa').onclick = () => pad && pad.limpar();
  $('#avOk').onclick = () => { if (!pad || pad.vazio()) { toast('Faça a assinatura no quadro.'); return; } const img = pad.png(); if ($('#avLem').checked) { D.cfg.assVend[v] = img; gravarLocal(); } gerarContrato(p, img, depois); };
}
async function gerarContrato(p, assVend, depois){
  if (!nuvemOk()) { toast('Ligue a sincronização da nuvem (⚙) para mandar contrato.'); return; }
  if (!navigator.onLine) { toast('Precisa de internet para gerar o link do contrato.'); return; }
  if (p.contrato && D.assin[p.contrato.token]) { toast('Esse contrato já foi assinado.'); return; }
  toast('Gerando o contrato…');
  const token = p.contrato?.token || tokenNovo(), agora = new Date().toISOString();
  const dados = {token, pedidoId: p.id, numero: p.numero || '', cliente: p.cliente, cpf: p.cpf || '', loja: D.cfg.loja || 'Rota Vestuário', titular: CONTA.titular, cnpj: CONTA.cnpj, vendedor: D.cfg.vendedor || p.vendedor || '', assVendedor: assVend || '', texto: notaTexto(p) + '\f' + textoContrato(p), criado: agora};
  try { const j = await chamarNuvem('POST', {vendedor: D.cfg.vendedor, itens: [{tipo: 'contrato', id: token, alterado: agora, dados}]}); if (!j.ok) throw new Error(j.erro || 'erro'); }
  catch(e){ toast(String(e.message) === 'senha' ? 'Senha da nuvem errada.' : 'Não consegui gerar o contrato. Tente de novo.'); return; }
  p.contrato = {token, enviadoEm: agora, texto: dados.texto, vendedor: dados.vendedor, assVendedor: assVend || ''}; p.alterado = agora; save();
  const link = linkContrato(token), n = waNum(p.telefone);
  if (depois) return depois(link);
  const msg = `Olá, ${p.cliente.split(' ')[0]}! Aqui é ${D.cfg.vendedor || p.vendedor || ''}, da ${D.cfg.loja || 'Rota Vestuário'}. Segue o termo do seu pedido${p.numero ? ' ' + p.numero : ''} para assinar. Toque no link, leia e assine com o dedo:\n${link}`;
  abrirModal(`<h3>Contrato pronto</h3><p class="mut">Mande para ${esc(p.cliente)}. Quando ela assinar, o contrato aparece assinado no pedido.</p>
    <div class="btns">${n ? `<a class="btn full" style="background:#25d366" target="_blank" rel="noopener" href="https://wa.me/${n}?text=${encodeURIComponent(msg)}" id="ctWa">Mandar no WhatsApp da cliente</a>` : ''}<button class="btn sec full" id="ctCp">Copiar link</button><button class="btn sec full" id="ctX">Fechar</button></div>`);
  $('#ctCp').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('Link copiado'); } catch(e){ prompt('Copie o link:', link); } };
  $('#ctX').onclick = () => { fecharModal(); redesenhar(p); };
  if ($('#ctWa')) $('#ctWa').addEventListener('click', () => setTimeout(() => { fecharModal(); redesenhar(p); }, 300));
}
function verContrato(p){
  const c = p.contrato, a = c && D.assin[c.token];
  abrirModal(`<h3>Contrato ${a ? 'assinado' : '(aguardando assinatura)'}</h3>
    <div style="max-height:50vh;overflow:auto">${String(c?.texto || notaTexto(p) + '\f' + textoContrato(p)).split('\f').map((t, k, l) => `<div style="white-space:pre-wrap;${l.length > 1 && k === 0 ? 'font:12px/1.35 \'Courier New\',monospace;background:#fdf9d9;overflow-x:auto' : 'font-size:13px;line-height:1.45;background:#f8f6f1'};border-radius:10px;padding:10px;margin-bottom:8px">${esc(t)}</div>`).join('')}</div>
    ${a ? `<div class="aviso ok">Assinado por <b>${esc(a.nome)}</b>${a.cpf ? ', CPF ' + esc(a.cpf) : ''}, em ${new Date(a.assinadoEm).toLocaleString('pt-BR')}.<br>Código de verificação: ${esc(String(a.hash||'').slice(0,16))}</div>
      <div class="btns">${a.pdfUrl ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(a.pdfUrl)}">Abrir PDF no Drive</a>` : ''}${a.imgUrl ? `<a class="btn sec sm" target="_blank" rel="noopener" href="${esc(a.imgUrl)}">Assinatura no Drive</a>` : ''}</div>` : ''}
    <div class="g2" style="margin-top:10px">${[['CLIENTE', a?.img, p.cliente], ['VENDEDOR(A)', c?.assVendedor, c?.vendedor || p.vendedor]].map(([t, im, nm]) => `<div style="border:1px solid var(--line);border-radius:12px;padding:8px;text-align:center"><div class="k">${t}</div>${im ? `<img src="${esc(im)}" alt="Assinatura" style="display:block;width:100%;height:70px;object-fit:contain">` : '<div class="mut" style="height:70px;display:flex;align-items:center;justify-content:center">aguardando</div>'}<div style="border-top:1px solid #333;font-size:12px;font-weight:700;padding-top:3px">${esc(String(nm||'').toUpperCase())}</div></div>`).join('')}</div>
    <div class="btns"><button class="btn sec full" id="cvcX">Fechar</button></div>`);
  $('#cvcX').onclick = fecharModal;
}

/* ---------- InfinitePay: cobrança com confirmação automática ---------- */
let ipAberto = null, ipTimer = null;
async function modalCobrancaIP(p, c){
  if (!linkIPValido(c.url)) { toast('Link bloqueado: não é da InfinitePay.'); return; }
  try { await carregarJs(QRLIB); } catch(e){}
  const img = qrDataUrl(c.url), n = waNum(p.telefone);
  const msg = `Olá, ${p.cliente.split(' ')[0]}! Segue o link para pagar ${brl(c.valor)} (pedido ${p.numero||''}) no Pix ou no cartão em até 12x. O recebedor é ${CONTA.titular}:\n${c.url}`;
  ipAberto = c.order_nsu;
  abrirModal(`<div class="mH">💠 Cobrança InfinitePay<button id="ipX">×</button></div>
    <div class="tot big"><span>${esc(p.cliente)}</span><span>${brl(c.valor)}</span></div>
    <div id="ipSt"></div>
    ${img ? `<img class="pixQr" src="${img}" alt="QR Code do pagamento">` : ''}
    <p class="mut" style="text-align:center">A cliente aponta a câmera do celular para o QR Code ou abre o link</p>
    <div class="aviso ok">🔒 Recebedor: <b>${esc(CONTA.titular)}</b> (InfinitePay). Se na tela de pagamento aparecer outro nome, não pague.</div>
    <div class="btns">${n ? `<a class="btn" style="background:#25d366" target="_blank" rel="noopener" href="https://wa.me/${n}?text=${encodeURIComponent(msg)}">Mandar link no WhatsApp</a>` : ''}<button class="btn sec" id="ipCp">Copiar link</button><a class="btn sec" target="_blank" rel="noopener" href="${esc(c.url)}">Abrir</a></div>
    <div class="btns"><button class="btn sec full" id="ipV">Já pagou? Verificar agora</button></div>`);
  const st = () => { const el = $('#ipSt'); if (!el) return; const pg = D.ipPag[c.order_nsu];
    el.innerHTML = pg ? `<div class="aviso ok" style="font-size:16px">✅ <b>Pagamento confirmado pela InfinitePay</b><br>${brl(pg.valor)} · ${pg.metodo === 'pix' ? 'Pix' : 'Cartão ' + (pg.parcelas > 1 ? pg.parcelas + 'x' : 'à vista')}</div>`
      : `<div class="aviso" style="background:#fdf3e1;color:#7a4b00">⏳ Aguardando pagamento… o app confere sozinho.</div>`; };
  st();
  $('#ipX').onclick = () => { ipAberto = null; fecharModal(); redesenhar(p); };
  $('#ipCp').onclick = async () => { try { await navigator.clipboard.writeText(c.url); toast('Link copiado'); } catch(e){ prompt('Copie o link:', c.url); } };
  $('#ipV').onclick = async () => { await sincNuvem(true); st(); };
  clearInterval(ipTimer); const ini = Date.now();
  ipTimer = setInterval(async () => {
    if (ipAberto !== c.order_nsu || !$('#modal').classList.contains('on') || Date.now() - ini > 900000) { clearInterval(ipTimer); return; }
    await sincNuvem(); st(); if (D.ipPag[c.order_nsu]) clearInterval(ipTimer);
  }, 8000);
}
// Pagamento confirmado pela nuvem (que perguntou à InfinitePay) entra sozinho no pedido. Idempotente.
function reconciliarIP(){
  let novos = 0;
  for (const nsu in D.ipPag) {
    const pg = D.ipPag[nsu], p = D.pedidos.find(x => x.id === pg.pedidoId);
    if (!p || p.historico.some(h => h.ipNsu === nsu)) continue;
    const segunda = p.status === 'Não pagou';
    if (segunda) p.recebido2 = r2((p.recebido2||0) + pg.valor); else p.recebido = r2((p.recebido||0) + pg.valor);
    p.historico.push({data: String(pg.verificadoEm||'').slice(0,10) || hoje(), valor: pg.valor, tipo: segunda ? 'Acerto (2ª cobrança)' : 'Acerto',
      forma: pg.metodo === 'pix' ? 'Pix' : 'Cartão de crédito', via: 'InfinitePay', verificado: true, ipNsu: nsu, parcelas: pg.parcelas || 1,
      por: pg.vendedor || p.vendedor, ...(pg.recibo ? {comprovante: {id: nsu, nome: 'recibo InfinitePay', url: pg.recibo}} : {})});
    marcarAcerto(p); recalcStatus(p); p.alterado = new Date().toISOString(); novos++;
    toast(`✅ Pagamento confirmado: ${p.cliente.split(' ')[0]} · ${brl(pg.valor)}`);
  }
  if (novos) { save(); if (pgAtual) telaAcerto(pgAtual); }
  return novos;
}

/* ---------- comprovantes de Pix (foto -> Google Drive) ---------- */
const idb = (() => {
  let dbp;
  const abrir = () => dbp ||= new Promise((ok, erro) => { const r = indexedDB.open('rotaComprovantes', 1); r.onupgradeneeded = () => r.result.createObjectStore('cp', {keyPath:'id'}); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
  const tx = async (modo, fn) => { const db = await abrir(); return new Promise((ok, erro) => { const t = db.transaction('cp', modo); const s = t.objectStore('cp'); const r = fn(s); t.oncomplete = () => ok(r && r.result); t.onerror = () => erro(t.error); }); };
  return { put: o => tx('readwrite', s => s.put(o)), get: id => tx('readonly', s => s.get(id)), all: () => tx('readonly', s => s.getAll()), del: id => tx('readwrite', s => s.delete(id)) };
})();
function escolherArquivo(cap){ return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; if (cap) i.setAttribute('capture', cap); i.onchange = () => ok(i.files[0] || null); i.click(); }); }
async function reduzirImagem(file, max = 1100, qual = 0.72){
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, erro) => { const im = new Image(); im.onload = () => ok(im); im.onerror = erro; im.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width*k); cv.height = Math.round(img.height*k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', qual);
  } finally { URL.revokeObjectURL(url); }
}
async function escolherComprovante(p){
  const f = await escolherArquivo(); if (!f) return null;
  try {
    const dataUrl = await reduzirImagem(f);
    const id = 'cp' + uid();
    const nome = `${(p.numero || p.id).replace(/\W/g,'')}_${p.cliente.split(' ')[0].replace(/\W/g,'')}_${hoje()}_${id}.jpg`;
    await idb.put({id, nome, dataUrl, pedido: p.id});
    toast('Comprovante anexado');
    agendarNuvem(3000);
