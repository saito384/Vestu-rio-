      else if ((d.alterado||'') > (D.semanas[k].alterado||'')) { D.semanas[k] = d; mudou++; }
    }
  }
  return mudou;
}
async function sincNuvem(manual){
  if (!nuvemOk() || sincronizando) return;
  if (!navigator.onLine) { marcarPendentes(); if (manual) toast('Sem internet: envio sozinho quando voltar o sinal.'); return; }
  sincronizando = true;
  try {
    try { await enviarComprovantes(); } catch(e) { /* tenta de novo depois */ }
    const marco = new Date().toISOString(), u = D.ultimaSync || '';
    const enviados = new Set(D.exclEnviados || []);
    const exclNovos = [...(D.excluidos||[]), ...(D.gastosExcluidos||[])].filter(id => !enviados.has(id));
    const itens = [
      ...D.pedidos.filter(p => !p.teste && (p.alterado||'') > u).map(p => ({tipo:'pedido', id:p.id, alterado:p.alterado, dados:p})),
      ...D.gastos.filter(g => !g.teste && (g.alterado||g.criado||'') > u).map(g => ({tipo:'gasto', id:g.id, alterado:g.alterado||g.criado, dados:g})),
      ...D.semanas.filter(s => (s.alterado||'') > u).map(s => ({tipo:'semana', id:s.id, alterado:s.alterado, dados:s})),
      ...D.depositos.filter(d => (d.alterado||'') > u).map(d => ({tipo:'deposito', id:d.id, alterado:d.alterado, dados:d})),
      ...exclNovos.map(id => ({tipo:'excluido', id, alterado:marco}))
    ];
    if (itens.length) {
      const j = await chamarNuvem('POST', {vendedor: D.cfg.vendedor, itens});
      if (!j.ok) throw new Error(j.erro || 'erro');
      D.exclEnviados = [...enviados, ...exclNovos];
    }
    D.ultimaSync = marco;
    // baixa o que os outros lançaram (com 1 minuto de folga, sem risco de duplicar)
    const desde = D.nuvemDesde ? new Date(new Date(D.nuvemDesde).getTime() - 60000).toISOString() : '';
    const j2 = await chamarNuvem('GET', {desde});
    if (!j2.ok) throw new Error(j2.erro || 'erro');
    const mudou = aplicarRemoto(j2.itens || []) + reconciliarIP();
    D.nuvemDesde = j2.agora;
    gravarLocal(); marcarPendentes();
    if (mudou) { renderTudo(); if (pgAtual && !$('#modal').classList.contains('on')) telaAcerto(pgAtual); }
    if (manual) toast(mudou ? `Sincronizado · ${mudou} novidade(s) da equipe` : 'Tudo sincronizado ☁');
  } catch(e) {
    marcarPendentes();
    if (manual) toast(String(e.message) === 'senha' ? 'Senha da nuvem errada (⚙).' : 'Não consegui falar com a nuvem. Tento de novo sozinho.');
  } finally { sincronizando = false; }
  if (pendentes()) agendarNuvem(30000);
}
// configuração por link (#nuvem=...) para os vendedores
(() => {
  const m = location.hash.match(/^#nuvem=(.+)$/); if (!m) return;
  try { const c = JSON.parse(decodeURIComponent(m[1])); if (c.u && c.s) { D.cfg.nuvemUrl = c.u; D.cfg.nuvemSenha = c.s; D.ultimaSync = ''; D.nuvemDesde = ''; gravarLocal(); setTimeout(() => toast('Nuvem configurada! Sincronizando…'), 800); } } catch(e){}
  history.replaceState(null, '', location.pathname);
})();

/* ---------- nota no estilo cupom (tela "Ver pedido" e PDF) ---------- */
(() => { const st = document.createElement('style'); st.textContent = `
.nota *{color:#111;background:none}.nota{width:100%;max-width:440px;margin:0 auto;color:#111;background:#fdf9d9;font:13px/1.4 "Courier New",Courier,monospace;padding:10px 10px 24px}
.nota .n-tt{text-align:center;margin:2px 0 4px}.nota .n-c{text-align:center}.nota .n-r{text-align:right}
.nota hr{border:0;border-top:1px solid #555;margin:4px 0}.nota .n-dot{border-top:1px dashed #999;margin:3px 0}
.nota .n-g2{display:grid;grid-template-columns:auto 1fr;gap:0 10px}.nota .n-g3{display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:0 8px}
.nota .n-k{font-weight:400}.nota .n-sec{text-align:center;margin:6px 0 2px}
.nota table{width:100%;border-collapse:collapse}.nota td,.nota th{padding:3px 2px;vertical-align:top;font-weight:400;text-align:left}
.nota th{border-bottom:1px solid #555}.nota tr+tr td{border-top:1px dashed #999}.nota td.n-n,.nota th.n-n{text-align:right;white-space:nowrap}
.nota .n-tot{display:grid;grid-template-columns:1fr auto auto;gap:0 8px}.nota .n-big{font-weight:700;font-size:15px}
.nota .n-av{white-space:pre-wrap;text-align:center;margin-top:6px}.nota .n-qr{display:block;width:160px;height:160px;margin:6px auto}
.nota .n-ass{margin:34px 20px 0;border-top:1px solid #111;text-align:center;padding-top:2px}
#notaV{position:fixed;inset:0;z-index:950;background:#fdf9d9;display:none;flex-direction:column}#notaV.on{display:flex}
#notaV .nH{display:flex;align-items:center;gap:6px;padding:10px 12px;border-bottom:1px solid #e8e1b8}
#notaV .nH button{background:none;border:0;font-size:26px;width:44px;height:44px;color:#222}#notaV .nH .sp{flex:1}
#notaV .nB{flex:1;overflow:auto;-webkit-overflow-scrolling:touch}#notaV .nT{font:700 17px system-ui,sans-serif;color:#1c7c3c}
#notaV .nF{display:grid;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));background:#fff;border-top:1px solid #e8e1b8}#notaV .nF button{min-height:54px;font-size:17px}`; document.head.appendChild(st);
  document.body.insertAdjacentHTML('beforeend', '<div id="notaV"><div class="nH"><button id="nvX" aria-label="Fechar">✕</button><span class="sp nT" id="nvT"></span></div><div class="nB" id="nvB"></div><div class="nF"><button class="btn acc" id="nvPr">🖨 Imprimir nota</button><button class="btn" style="background:#25d366" id="nvSh">📲 Enviar nota no WhatsApp</button><button class="btn" id="nvCt">✍ Enviar contrato no WhatsApp</button></div></div>'); })();
function semAnoTxt(p){
  const m = String(p.numero||'').match(/^\d+-(\d{2})-(\d{2})$/);
  if (m) return `${+m[2]} / ${m[1]}`;
  const s = D.semanas.find(x => x.id === p.semana);
  return `${esc((s && s.nome) || p.semanaNome || '')}${s && s.cobrar ? ' / ' + s.cobrar.slice(2,4) : ''}`;
}
function notaHTML(p, modo = 'pedido'){
  const acerto = modo === 'acerto', rev = p.tipo === 'revenda';
  const tab = (tit, lst, q) => lst.length ? `<div class="n-sec">*** ${tit} ***</div><table><tr><th>Produto</th><th class="n-n">Valor</th><th class="n-n">Qtd</th><th class="n-n">Total</th></tr>${lst.map(i => `<tr><td>${esc(i.nome)}</td><td class="n-n">${brl(i.preco)}</td><td class="n-n">${q(i)}</td><td class="n-n">${brl(q(i)*i.preco)}</td></tr>`).join('')}</table><hr>` : '';
  const nP = f => p.itens.reduce((s,i)=>s+f(i),0), fica = i => i.qtd - (i.dev||0);
  const bruto = r2(p.itens.reduce((s,i)=>s+fica(i)*i.preco,0)), pagos = p.historico.filter(h=>h.valor>0), saldo = falta(p);
  const T = (a, b, c, cls='') => `<div class="n-tot ${cls ? 'n-'+cls : ''}"><span>${a}</span><span>${b}</span><span class="n-r">${c}</span></div>`;
  return `<div class="nota">
    <div class="n-tt">${esc(D.cfg.loja||'Rota Vestuário')}<br>${acerto ? 'Acerto' : 'Pedido'}</div><hr>
    <div class="n-g2"><span>Pedido</span><b class="n-r">${esc(p.numero || p.id.slice(-6).toUpperCase())}</b></div>
    <div class="n-g3" style="margin-top:4px"><span>Cliente</span><span>CPF</span><span>Data Nascimento</span>
      <span>${esc(String(p.cliente).toUpperCase())}</span><span>${esc(p.cpf||'—')}</span><span>${p.nascimento?fmtData(p.nascimento):'—'}</span></div>
    <div style="margin-top:4px">Endereço</div><div>${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' - ')||'—')}${p.end?.cep?' - '+esc(p.end.cep):''}${p.referencia?' - Ref: '+esc(p.referencia):''}</div>
    ${p.telefone?`<div style="margin-top:4px">Contato</div><div>WhatsApp: ${esc(p.telefone)}</div>`:''}
    <div>Semana / ano: ${semAnoTxt(p)}</div>
    <div>Tipo: ${acerto?'ACERTO':'ABERTURA'}${rev?' · REVENDA':''}</div>
    <div class="n-g3" style="margin-top:4px"><span>Vendedor</span><span>Data Pedido</span><span>${acerto?'Data Acerto':'Data Retorno'}</span>
      <span>${esc([p.rota,p.vendedor].filter(Boolean).join(' - '))}</span><span>${fmtData(p.data)}</span><span>${acerto?fmtData(p.acerto?.data||hoje()):fmtData(vencAtual(p))}</span></div>
    ${p.hora?`<div class="n-c">Hora: ${esc(p.hora)}</div>`:''}<hr>
    ${acerto ? tab('LEVOU', p.itens, i=>i.qtd) + tab('DEVOLVIDOS', p.itens.filter(i=>i.dev), i=>i.dev) + tab('VENDIDOS', p.itens.filter(i=>fica(i)>0), fica)
      : tab(rev ? 'DEIXADOS PARA REVENDA' : 'VENDIDOS', p.itens, i=>i.qtd)}
    <div class="n-sec">*** TOTAIS ***</div>
    ${T('Bruto vendido:', `(${nP(fica)} itens)`, brl(bruto))}
    ${T(rev?'Comissão (30%):':'Desconto (30%):', '', brl(r2(bruto-p.aReceber)))}
    ${T('Líquido a pagar:', '', brl(p.aReceber), 'big')}
    ${acerto || pagos.length ? `<hr><div class="n-sec">*** PAGAMENTOS ***</div>${pagos.length ? pagos.map(h=>T(`${fmtData(h.data)} ${esc(h.forma||'')}`, '', brl(h.valor))).join('') : '<div class="n-c">nenhum pagamento</div>'}${p.acerto?.troco?T('Troco:','',brl(p.acerto.troco)):''}${T('Saldo devedor:','',brl(saldo),'big')}` : ''}
    <hr><div class="n-av">${acerto ? (saldo<=0.009 ? 'Acerto quitado. Nada mais a pagar neste pedido.' : `Fica pendente ${brl(saldo)} para ${fmtData(vencAtual(p))}.`) : `Recebi as mercadorias acima e me comprometo a ${rev?'acertar as vendidas e devolver as não vendidas':'pagar '+brl(saldo)} na data de retorno.${rev ? '' : ' Compra para uso próprio, sem devolução das peças.'}`}</div>
    ${saldo > 0.009 && typeof qrcode !== 'undefined' ? `<hr><div class="n-sec">*** PAGUE COM PIX ***</div><img class="n-qr" src="${qrDataUrl(pixCodigo(saldo, p.numero||p.id.slice(-6)))}"><div class="n-c">Valor: ${brl(saldo)}</div><div class="n-c" style="font-size:11px;word-break:break-all">Chave: ${esc(CONTA.pixChave)}<br>Recebedor: ${esc(CONTA.titular)} · CNPJ ${esc(CONTA.cnpj)}</div>` : ''}
    ${avisosDe(p)?`<hr><div class="n-av">${esc(avisosDe(p))}${D.cfg.fone?'\nTelefone '+esc(D.cfg.fone):''}</div>`:''}
    <div class="n-ass">Assinatura da cliente</div>
  </div>`;
}
// tela da notinha: ver, imprimir, mandar PDF e contrato no WhatsApp (abre sozinha ao salvar o pedido)
async function verNota(p, modo = 'pedido', novo = false){
  try { await carregarJs(QRLIB); } catch(e){}
  fecharModal();
  const ass = p.contrato && D.assin[p.contrato.token];
  $('#nvT').textContent = novo ? `✅ Pedido ${p.numero||''} salvo` : '';
  $('#nvB').innerHTML = notaHTML(p, modo); $('#nvB').scrollTop = 0; $('#notaV').classList.add('on');
  $('#nvPr').textContent = '🖨 Imprimir nota'; $('#nvSh').textContent = `📲 Enviar ${modo==='acerto'?'acerto':'nota'} no WhatsApp`;
  $('#nvCt').style.display = modo === 'acerto' ? 'none' : ''; $('#nvCt').textContent = ass ? '✍ Contrato já assinado ✓' : '✍ Enviar contrato no WhatsApp';
  const ok = id => { const b = $(id); if (!b.textContent.endsWith('✓')) b.textContent += ' ✓'; };
  $('#nvX').onclick = () => { $('#notaV').classList.remove('on'); if (pgAtual === p) telaAcerto(p); };
  $('#nvPr').onclick = () => { imprimir(p, modo); ok('#nvPr'); };
  $('#nvSh').onclick = async () => { await enviarWhats(p, modo); ok('#nvSh'); };
  $('#nvCt').onclick = () => { if (ass) { verContrato(p); return; } enviarContrato(p); setTimeout(() => { if (p.contrato) ok('#nvCt'); }, 4000); };
}
/* ---------- pedido impresso (impressora térmica 58 mm) ---------- */
// Nº do pedido = número-ano-semana, ex.: 2002-27-01. Cada vendedor tem a sua faixa de números (não repete entre celulares).
const FAIXA = {Hugo: 1000, Fernando: 2000, Dennis: 3000};
function numeroPedido(){
  const v = D.cfg.vendedor || '', i = D.cfg.vendedores.indexOf(v);
  const base = FAIXA[v] ?? (i >= 0 ? (i + 1) * 1000 : 9000);
  let n = Math.max(base, (D.seqV ||= {})[v] || 0);
  for (const p of D.pedidos) { const m = String(p.numero||'').match(/^(\d{4,})-\d{2}-\d{2}$/); if (m && +m[1] > n && +m[1] < base + 1000) n = +m[1]; }
  n++; D.seqV[v] = n;
  const s = semAtual(), aa = String(s.cobrar || hoje()).slice(2,4);
  const ss = String(+((s.nome||'').match(/\d+/) || [D.semanas.indexOf(s) + 1])[0]).padStart(2,'0');
  return `${n}-${aa}-${ss}`;
}
function semanaAno(iso){
  const [y,m,d] = iso.split('-').map(Number), t = new Date(Date.UTC(y,m-1,d)), dia = t.getUTCDay()||7;
  t.setUTCDate(t.getUTCDate()+4-dia); const ini = new Date(Date.UTC(t.getUTCFullYear(),0,1));
  return `${Math.ceil(((t-ini)/864e5+1)/7)} / ${t.getUTCFullYear()}`;
}
function viaHTML(p, via, modo){
  const L = (a,b,cls='') => `<div class="l ${cls}"><span>${a}</span><span>${b}</span></div>`;
  const K = (k,v) => `<div><div class="k">${k}</div><div>${v}</div></div>`;
  const lin = (lst, q) => lst.map(i=>`<div class="b">${esc(i.nome)}</div>${L(`&nbsp;&nbsp;${q(i)} x ${brl(i.preco)}`, brl(q(i)*i.preco))}`).join('');
  const nPecas = f => p.itens.reduce((s,i)=>s+f(i),0);
  const rev = p.tipo === 'revenda';
  const acerto = modo === 'acerto';
  const bruto = r2(p.itens.reduce((s,i)=>s+(i.qtd-(i.dev||0))*i.preco,0));
  const levou = r2(p.itens.reduce((s,i)=>s+i.qtd*i.preco,0));
  const pagos = p.historico.filter(h=>h.valor>0);
  const pago = (p.recebido||0)+(p.recebido2||0);
  return `<div class="via">
    <h1>${esc(D.cfg.loja||'Rota Vestuário')}</h1>
    <div class="t">${acerto?'ACERTO':'PEDIDO'} Nº ${esc(p.numero || p.id.slice(-6).toUpperCase())}</div>
    <hr>
    ${K('Cliente', `<b>${esc(p.cliente)}</b>`)}
    <div class="g">${K('CPF', esc(p.cpf||'—'))}${K('Nascimento', p.nascimento?fmtData(p.nascimento):'—')}</div>
    ${K('Endereço', esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' - ')||'—') + (p.referencia?`<br>Ref: ${esc(p.referencia)}`:''))}
    ${p.telefone?K('Contato', 'WhatsApp: '+esc(p.telefone)):''}
    <div class="g">${K('Semana', esc(nomeSem(p.semana)||p.semanaNome||semanaAno(p.data)))}${K('Tipo', (acerto?'ACERTO':'ABERTURA') + (rev?' · REVENDA':''))}</div>
    ${K('Vendedor', esc([p.rota,p.vendedor].filter(Boolean).join(' - ')))}
    <div class="g">${K('Data pedido', fmtData(p.data)+(p.hora?' '+p.hora:''))}${K(acerto?'Data acerto':'Data retorno', acerto?fmtData(p.acerto?.data||hoje())+(p.acerto?.hora?' '+p.acerto.hora:''):fmtData(vencAtual(p)))}</div>
    <hr>
    ${acerto ? `
      <div class="t">*** LEVOU ***</div>${lin(p.itens, i=>i.qtd)}${L(`Total levado (${nPecas(i=>i.qtd)} itens)`, brl(levou))}
      ${p.itens.some(i=>i.dev)?`<hr><div class="t">*** DEVOLVIDOS ***</div>${lin(p.itens.filter(i=>i.dev), i=>i.dev)}${L(`Devolvido (${nPecas(i=>i.dev||0)} itens)`, '-'+brl(r2(levou-bruto)))}`:''}
      <hr><div class="t">*** VENDIDOS ***</div>${lin(p.itens.filter(i=>i.qtd-(i.dev||0)>0), i=>i.qtd-(i.dev||0))}`
    : `<div class="t">*** ${rev?'DEIXADOS PARA REVENDA':'VENDIDOS'} ***</div>${lin(p.itens, i=>i.qtd)}`}
    <hr>
    <div class="t">*** TOTAIS ***</div>
    ${L(`${acerto||!rev?'Bruto vendido':'Valor de revenda'} (${nPecas(i=>i.qtd-(i.dev||0))} itens)`, brl(bruto))}
    ${L(rev?'Comissão (30%)':'Desconto (30%)', '-'+brl(r2(bruto-p.aReceber)))}
    ${L(acerto?'Valor a pagar':'Líquido a pagar', brl(p.aReceber), 'big')}
    ${acerto || pago ? `<hr><div class="t">*** PAGAMENTO ***</div>
      ${pagos.length ? pagos.map(h=>L(`${fmtData(h.data)} ${esc(h.forma||'')}`, brl(h.valor))).join('') : '<div class="c">nenhum pagamento</div>'}
      ${p.acerto?.troco?L('Troco', brl(p.acerto.troco)):''}
      ${L('Saldo devedor', brl(falta(p)), 'b')}` : ''}
    <hr>
    ${acerto ? `<div class="av">${falta(p)<=0.009?'Acerto quitado. Nada mais a pagar neste pedido.':`Fica pendente ${brl(falta(p))} para ${fmtData(vencAtual(p))}.`}</div>`
      : `<div class="av">Recebi as mercadorias acima e me comprometo a ${rev?'acertar as vendidas e devolver as não vendidas':'pagar '+brl(falta(p))} na data de retorno.${rev ? '' : ' Compra para uso próprio, sem devolução das peças.'}</div>`}
    ${temPix() && falta(p) > 0.009 && typeof qrcode !== 'undefined' ? `<hr><div class="t">*** PAGUE COM PIX ***</div><img class="qr" src="${qrDataUrl(pixCodigo(falta(p), p.numero||p.id.slice(-6)))}"><div class="c">Valor: ${brl(falta(p))}</div><div class="c" style="font-size:9px;word-break:break-all">Chave: ${esc(CONTA.pixChave)}</div><div class="c" style="font-size:9px">Recebedor: ${esc(CONTA.titular)}<br>CNPJ ${esc(CONTA.cnpj)} · confira antes de pagar</div>` : ''}
    ${avisosDe(p)?`<hr><div class="av">${esc(avisosDe(p))}${D.cfg.fone?'\nTelefone '+esc(D.cfg.fone):''}</div>`:''}
    <div class="ass">${via==='empresa'?'Assinatura da cliente':'Assinatura do vendedor'}</div>
    <div class="c" style="margin-top:4px">— via ${via==='empresa'?'da loja':'da cliente'} —</div>
  </div>`;
}
/* ---------- Pix (BR Code copia e cola + QR) ---------- */
const QRLIB = 'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
const semAcento = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9 .\-]/g,'').toUpperCase().trim();
function crc16(s){ let c = 0xFFFF; for (let i=0;i<s.length;i++){ c ^= s.charCodeAt(i) << 8; for (let j=0;j<8;j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c.toString(16).toUpperCase().padStart(4,'0'); }
function pixCodigo(valor, txid){
  const f = (id, v) => id + String(v.length).padStart(2,'0') + v;
  const conta = f('00','br.gov.bcb.pix') + f('01', CONTA.pixChave);
  const tx = (String(txid||'').replace(/[^A-Za-z0-9]/g,'').slice(0,25)) || '***';
  let s = f('00','01') + f('26',conta) + f('52','0000') + f('53','986') + (valor>0 ? f('54', valor.toFixed(2)) : '')
    + f('58','BR') + f('59', semAcento(CONTA.pixNome).slice(0,25)) + f('60', semAcento(CONTA.pixCidade).slice(0,15))
    + f('62', f('05', tx)) + '6304';
  return s + crc16(s);
}
const temPix = () => true;
function qrDataUrl(txt){ if (typeof qrcode === 'undefined') return ''; const q = qrcode(0,'M'); q.addData(txt); q.make(); return q.createDataURL(4, 2); }
async function modalPix(p, valor){
  if (!temPix()) { toast('Cadastre a chave Pix em ⚙'); return; }
  valor = r2(valor);
  const cod = pixCodigo(valor, p.numero || p.id.slice(-6));
  try { await carregarJs(QRLIB); } catch(e){}
  const img = qrDataUrl(cod);
  const n = String(p.telefone||'').replace(/\D/g,'');
  abrirModal(`<h3>Pix · ${esc(p.cliente)}</h3>
    <div class="tot big"><span>Valor</span><span>${brl(valor)}</span></div>
    ${img?`<img class="pixQr" src="${img}" alt="QR Code Pix">`:'<p class="mut">Sem internet para desenhar o QR agora. Use o copia e cola abaixo.</p>'}
    <p class="mut" style="text-align:center">A cliente abre o app do banco → Pix → Ler QR Code</p>
    <div class="aviso ok">✅ Antes de confirmar, o banco dela deve mostrar o recebedor <b>${esc(CONTA.titular)}</b>. Se aparecer outro nome, <b>não pague</b>.</div>
    <label>Pix copia e cola</label><textarea id="pxC" readonly style="font-size:12px;min-height:90px">${esc(cod)}</textarea>
    <div class="btns"><button class="btn" id="pxCp">Copiar código</button>${n?`<a class="btn" style="background:#25d366" target="_blank" rel="noopener" href="https://wa.me/${n.startsWith('55')&&n.length>=12?n:'55'+n}?text=${encodeURIComponent(`Olá, ${p.cliente.split(' ')[0]}! Segue o Pix de ${brl(valor)} (pedido ${p.numero||''}). Copie o código abaixo e cole no app do banco em Pix > Copia e cola:\n\n${cod}`)}">Mandar código no WhatsApp</a>`:''}<button class="btn sec" id="pxX">Fechar</button></div>
    <p class="mut">Depois que o Pix cair, lance o pagamento como "Pix" no Receber ou no Acerto.</p>`);
  $('#pxCp').onclick = async () => { try { await navigator.clipboard.writeText(cod); toast('Código copiado!'); } catch(e){ $('#pxC').select(); document.execCommand('copy'); toast('Código copiado!'); } };
  $('#pxX').onclick = fecharModal;
}
function carregarJs(src){ return new Promise((ok,erro)=>{ if (document.querySelector(`script[src="${src}"]`)) return ok(); const s=document.createElement('script'); s.src=src; s.onload=ok; s.onerror=erro; document.head.appendChild(s); }); }
async function gerarPdf(p, modo){
  await carregarJs('https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js');
  await carregarJs('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  if (temPix()) { try { await carregarJs(QRLIB); } catch(e){} }
  const box = document.createElement('div'); box.id='pdfBox';
  box.style.cssText = 'position:fixed;left:-10000px;top:0;width:440px';
  box.innerHTML = notaHTML(p, modo); document.body.appendChild(box);
  try {
    const cv = await html2canvas(box.firstElementChild, {scale:2.5, backgroundColor:'#fdf9d9'});
    const larg = 80, alt = larg * cv.height / cv.width;
    const pdf = new jspdf.jsPDF({unit:'mm', format:[larg, alt]});
    pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, larg, alt);
    return pdf.output('blob');
  } finally { box.remove(); }
}
async function enviarWhats(p, modo='pedido'){
  fecharModal(); toast('Gerando o PDF…');
  let blob;
  try { blob = await gerarPdf(p, modo); } catch(e){ toast('Não consegui gerar o PDF (precisa de internet na primeira vez).'); return; }
  return compartilharPdf(p, modo, blob);
}
async function compartilharPdf(p, modo, blob, extra = ''){
  const nPed = p.numero || p.id.slice(-6).toUpperCase();
  const nome = `${modo==='acerto'?'Acerto':'Pedido'}_${nPed.replace(/\W/g,'')}_${p.cliente.split(' ')[0]}.pdf`;
  const file = new File([blob], nome, {type:'application/pdf'});
  const texto = modo==='acerto'
    ? `Olá, ${p.cliente.split(' ')[0]}! Segue o comprovante do seu acerto (pedido ${nPed}). Obrigado!`
    : `Olá, ${p.cliente.split(' ')[0]}! Segue o seu pedido ${nPed}. Retorno para o acerto em ${fmtData(vencAtual(p))}. Obrigado pela compra!` + extra;
  try {
    if (navigator.canShare && navigator.canShare({files:[file]})) {
      if (p.telefone) toast('No WhatsApp, escolha a conversa de ' + p.cliente.split(' ')[0] + (p.telefone?' ('+p.telefone+')':''));
      await navigator.share({files:[file], text:texto});
      return;
    }
  } catch(e){ if (e.name === 'AbortError') return; }
  // sem compartilhamento de arquivo: baixa o PDF e abre a conversa da cliente
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  const n = String(p.telefone||'').replace(/\D/g,'');
  if (n) window.open(`https://wa.me/${n.startsWith('55')&&n.length>=12?n:'55'+n}?text=${encodeURIComponent(texto+' (PDF em anexo)')}`, '_blank');
  toast('PDF salvo em Downloads: anexe na conversa.');
}
async function imprimir(p, modo='pedido', voltar){
  if (temPix()) { try { await carregarJs(QRLIB); } catch(e){} }
  $('#cupom').innerHTML = viaHTML(p,'empresa',modo) + viaHTML(p,'cliente',modo);
  fecharModal(); if (voltar) setTimeout(voltar, 1500);
  setTimeout(() => window.print(), 150);
}

/* ---------- tela inicial ---------- */
const ICO = {
  cal:'<svg viewBox="0 0 24 24" fill="none" stroke="#e07a2f" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  box:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/></svg>',
  alert:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>',
  sync:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/></svg>',
  map:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg>',
  semana:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 14h2M14 14h2M8 18h2"/></svg>',
  gasto:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="6" width="18" height="13" rx="2"/><circle cx="12" cy="12.5" r="2.5"/><path d="M6 9.5h.01M18 15.5h.01"/></svg>',
  cifrao:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v18M16.5 7.5c0-1.7-2-3-4.5-3s-4.5 1.3-4.5 3 2 2.7 4.5 3 4.5 1.3 4.5 3-2 3-4.5 3-4.5-1.3-4.5-3"/></svg>'
};
function renderInicio(){
  const el = $('#inicio'); if (!el) return;
  const h = hoje(), agora = new Date(), vend = D.cfg.vendedor;
  const dias = ['DOMINGO','SEGUNDA','TERÇA','QUARTA','QUINTA','SEXTA','SÁBADO'], mes = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
  const meus = D.pedidos.filter(p => !vend || p.vendedor === vend);
  // semana do calendário (domingo a sábado)
  const dom = somaDias(h, -agora.getDay());
  const semDias = [...Array(7)].map((_,i) => somaDias(dom, i));
  const porDia = semDias.map(d => meus.filter(p => p.data === d && p.status !== 'Devolveu').reduce((s,p)=>s+p.totalTabela,0));
  const totSem = porDia.reduce((s,v)=>s+v,0), maxDia = Math.max(...porDia, 1);
  const pecasSem = meus.filter(p => semDias.includes(p.data) && p.status !== 'Devolveu').reduce((s,p)=>s+p.itens.reduce((a,i)=>a+i.qtd-(i.dev||0),0),0);
  const pedSem = meus.filter(p => semDias.includes(p.data)).length;
  // cobranças
  const abertos = meus.filter(emAberto);
  const hojeL = abertos.filter(p => vencAtual(p) === h);
  const atras = abertos.filter(p => vencAtual(p) < h);
  const segunda = meus.filter(p => p.status === 'Não pagou');
  // carga
  let lev = 0, ven = 0; for (const c in D.carga) { lev += D.carga[c]; ven += Math.min(D.carga[c], vendidoNaRota(c)); }
  const gastosRota = D.gastos.filter(g => g.rota === D.cfg.rota).reduce((s,g)=>s+g.valor,0);
  const recebSem = meus.reduce((s,p)=>s+p.historico.filter(x=>x.valor>0 && semDias.includes(x.data)).reduce((a,x)=>a+x.valor,0),0);
  const pend = pendentes();
  const card = (id, ic, tit, sub, cls='') => `<button class="hCard ${cls}" data-go="${id}"><span class="ic">${ic}</span><span><b>${tit}</b><small>${sub}</small></span><span class="go">›</span></button>`;
  el.innerHTML = `
    <div class="hHead"><div><div class="dt">${dias[agora.getDay()]}, ${agora.getDate()} ${mes[agora.getMonth()]}</div>
      <h2>Olá, ${esc(vend || 'vendedor')}</h2><div class="sub">${esc(D.cfg.rota||'')} · ${esc(semAtual().nome)}</div></div>
      <div class="av">${esc((vend||'?').charAt(0).toUpperCase())}</div></div>
    ${card('hoje', ICO.cal, 'Cobranças de hoje', hojeL.length ? `${hojeL.length} cliente(s) · ${brl(hojeL.reduce((s,p)=>s+falta(p),0))}` : 'Nada para cobrar hoje.')}
    <div class="hero"><div class="k">VENDIDO NA SEMANA <span>${esc(semAtual().nome.toUpperCase())}</span></div>
      <div class="v">${brl(totSem)}</div><div class="s">${pedSem} pedido(s) · ${pecasSem} peça(s)${recebSem?` · recebido ${brl(recebSem)}`:''}</div>
      <div class="bars">${porDia.map((v,i)=>`<div class="${semDias[i]===h?'hj':''}"><i style="height:${Math.max(6, Math.round(v/maxDia*64))}px"></i>${'DSTQQSS'[i]}</div>`).join('')}</div></div>
    <div class="hCard"><span class="ic">${ICO.box}</span><span><b>Carga da rota</b><small>${lev ? `${lev-ven} de ${lev} peças sobrando` : 'Nenhuma carga marcada'}</small></span><button class="btnDark" data-go="estoque">Conferir</button></div>
    ${atras.length ? card('atrasados', ICO.alert, 'Cobranças atrasadas', `${atras.length} pedido(s) · ${brl(atras.reduce((s,p)=>s+falta(p),0))} em saldo`, 'alert') : ''}
    ${segunda.length ? card('segunda', ICO.alert, 'Pedidos para 2ª cobrança', `${segunda.length} pedido(s) · ${brl(segunda.reduce((s,p)=>s+falta(p),0))} em saldo`, 'alert') : ''}
    ${vend ? (() => { const cx = caixaVendedor(vend); return `<div class="hCard"><span class="ic">${ICO.gasto}</span><span><b>Em mãos: ${brl(cx.maos)}</b><small>dinheiro${cx.cart?' + cartão':''} recebido − gastos − depósitos</small></span><button class="btnDark" data-go="deposito">Depositar</button></div>`; })() : ''}
    ${card('abertos', ICO.cifrao, 'A receber', `${abertos.length} cliente(s) · ${brl(abertos.reduce((s,p)=>s+falta(p),0))}`)}
    <div class="tiles">
      <button class="tile dark ${pend&&(!nuvemOk()||!navigator.onLine)?'pend':''}" data-go="sync"><span class="ic">${ICO.sync}</span><span><b>Sincronizar</b><small>${nuvemOk() ? (pend ? pend+' para enviar' : 'Automático · em dia') : (pend ? pend+' alteração(ões) não enviada(s)' : 'Tudo enviado')}</small></span></button>
      <button class="tile" data-go="mapa"><span class="ic">${ICO.map}</span><span><b>Rota do dia</b><small>Mapa de visitas</small></span></button>
      <button class="tile" data-go="semana"><span class="ic">${ICO.semana}</span><span><b>Configurar semana</b><small>Cobrar ${fmtData(semAtual().cobrar)}</small></span></button>
      <button class="tile" data-go="gastos"><span class="ic">${ICO.gasto}</span><span><b>Gastos da rota</b><small>${brl(gastosRota)}</small></span></button>
    </div>`;
}
$('#inicio').addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  const g = b.dataset.go;
  if (['hoje','atrasados','segunda','abertos'].includes(g)) { filtroCob = g; fVend = D.cfg.vendedor || ''; irPara('cobranca'); }
  else if (g === 'sync') (nuvemOk() ? sincNuvem(true) : sincronizar()).then(() => renderInicio());
  else if (g === 'semana') { const s = semAtual(); modalSemana(s); }
  else if (g === 'deposito') modalDeposito();
  else irPara(g);
});

/* ---------- dados de teste ---------- */
function criarTeste(){
  const sem = semAtual(), h = hoje();
  const ex = [
    ['Ana Teste Souza','Centro','Rua Cel. Pilad Rebuá, 1200',-21.1268,-56.4827,'Fernando',0,[['FE01',1]]],
    ['Bia Teste Lima','Vila Donária','Rua 29 de Maio, 45',-21.1221,-56.4795,'Fernando',0,[['TB02',2],['PP01',3]]],
    ['Carla Teste Rocha','Jardim Bonito','Rua Bolívia, 300',-21.1302,-56.4871,'Hugo',0,[['LC07',1]]],
    ['Dora Teste Alves','Marambaia','Rua Santa Catarina, 80',-21.1341,-56.4801,'Hugo',-5,[['HG20',1]]],
    ['Eva Teste Martins','Centro','Rua Nossa Sra. da Penha, 10',-21.1251,-56.4902,'Fernando',-10,[['FE07',1],['CR01',1]]],
    ['Fátima Teste Dias','Vila Donária','Rua Monte Castelo, 222',-21.1205,-56.4850,'Hugo',3,[['MT01',1]]],
    ['Gil Teste Prado','Jardim Bonito','Rua Paraguai, 15',-21.1288,-56.4760,'Fernando',7,[['RP02',2]]],
    ['Helena Teste Reis','Centro','Rua Luís da Costa Leite, 501',-21.1235,-56.4880,'Hugo',0,[['LK03',1],['TB05',2]]]];
  for (const [cli,bai,end,lat,lng,vend,dv,its] of ex) {
    const itens = its.map(([c,q]) => { const p = prod(c) || {codigo:c,nome:c,preco:100}; return {codigo:p.codigo,nome:p.nome,qtd:q,preco:p.preco||100}; });
    const tot = r2(itens.reduce((a,i)=>a+i.qtd*i.preco,0));
    D.pedidos.push({id:uid(), teste:true, criado:new Date().toISOString(), data:somaDias(h,-45), rota:D.cfg.rota, vendedor:vend, semana:sem.id, semanaNome:sem.nome,
      cliente:cli, telefone:'67999990000', cidade:'Bonito/MS', bairro:bai, endereco:end, referencia:'(cliente de teste)', lat, lng, precisaoGps:10,
      itens, totalTabela:tot, aReceber:r2(tot*(1-DESC)), entrada:0, vencimento:somaDias(h,dv), status:'Pendente', recebido:0, venc2:'', recebido2:0,
      obs:'TESTE – pode apagar em ⚙', historico:[], alterado:new Date().toISOString()});
  }
  save(); renderTudo(); toast('8 cobranças de teste criadas');
}

/* ---------- início ---------- */
function renderTudo(){ hdr(); renderCarrinho(); if (telaAtual!=='pedido') irPara(telaAtual); }
window.addEventListener('focus', () => { if (telaAtual==='inicio') renderInicio(); });
$('#fVenc').value = semAtual().cobrar || somaDias(hoje(), PRAZO);
$('#gData').value = hoje();
renderTudo(); marcarPendentes(); pegarGps(); carregarCatalogoPadrao(); desenharAudio();
if (temPix()) carregarJs(QRLIB).catch(()=>{});
if (nuvemOk()) setTimeout(() => sincNuvem(), 1200);
setInterval(() => sincNuvem(), 180000);
window.addEventListener('online', () => { marcarPendentes(); sincNuvem(); });
window.addEventListener('offline', () => marcarPendentes());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincNuvem(); });
if (!D.cfg.vendedor) setTimeout(() => toast('Escolha o vendedor e a semana lá em cima.'), 600);
// a barra "Salvar pedido" fica sempre acima do menu de baixo, em qualquer celular ou tamanho de letra
(() => { const nav = $('#nav'); if (!nav) return; const med = () => document.documentElement.style.setProperty('--navH', nav.getBoundingClientRect().height + 'px');
  med(); if (window.ResizeObserver) new ResizeObserver(med).observe(nav); addEventListener('resize', med); setTimeout(med, 800); })();
$('#fObs').closest('.card').insertAdjacentHTML('afterend', '<div class="btns" style="margin:4px 0 16px"><button class="btn acc full" id="bSalvar2" style="min-height:56px;font-size:18px">✅ Salvar pedido</button></div>');
$('#bSalvar2').onclick = () => $('#bSalvar').click();

/* ---------- WhatsApp da cliente e conferência de CPF no pedido ---------- */
function cpfValido(c){ const d = soDig(c); if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = s * 10 % 11; return r === 10 ? 0 : r; };
  return dv(9) === +d[9] && dv(10) === +d[10]; }
(() => {
  const tel = $('#fTel'), cpf = $('#fCpf');
  tel.insertAdjacentHTML('afterend', '<div class="btns" style="margin-top:6px"><a class="btn sm" id="fWa" target="_blank" rel="noopener" style="background:#25d366;display:none">💬 Mandar mensagem no WhatsApp</a></div>');
  cpf.insertAdjacentHTML('afterend', '<div id="fCpfOk" style="font-size:14px;font-weight:700;margin-top:4px"></div>');
  const atuWa = () => { const n = waNum(tel.value), a = $('#fWa'); if (soDig(tel.value).length < 10 || !n) { a.style.display = 'none'; return; }
    const nome = ($('#fCli').value.trim().split(' ')[0]) || '';
    const msg = `Olá${nome ? ', ' + nome : ''}! Aqui é ${D.cfg.vendedor || ''}, da ${D.cfg.loja || 'Rota Vestuário'}. Estou fazendo o seu pedido agora. Pode me confirmar se este é o seu WhatsApp?`;
    a.href = `https://wa.me/${n}?text=${encodeURIComponent(msg)}`; a.style.display = ''; };
  const atuCpf = () => { const d = soDig(cpf.value), el = $('#fCpfOk');
    if (d.length < 11 || d === '00000000000') { el.textContent = ''; return; }
    el.innerHTML = cpfValido(d) ? '<span style="color:var(--ok)">✅ CPF válido</span>' : '<span style="color:var(--bad)">❌ CPF inválido: confira os números</span>'; };
  tel.addEventListener('input', atuWa); $('#fCli').addEventListener('input', atuWa);
  cpf.addEventListener('input', atuCpf); cpf.addEventListener('change', atuCpf);
  document.addEventListener('click', e => { if (!e.target.closest('#bSalvar')) return; const d = soDig(cpf.value);
    if (d && d !== '00000000000' && !cpfValido(d)) { e.stopImmediatePropagation(); e.preventDefault(); toast('CPF inválido. Confira os números antes de salvar.'); cpf.focus(); } }, true);
  setInterval(() => { atuWa(); atuCpf(); }, 1500);
})();

/* ---------- nas notinhas impressas o vendedor aparece só pelo número ---------- */
const VEND_NOTA = {'hugo': 'Vendedor 01'};
const vendNota = v => VEND_NOTA[String(v||'').trim().toLowerCase()] || v;
{ const nt = notaTexto, nh = notaHTML, vh = viaHTML;
  viaHTML = (p, ...r) => vh({...p, vendedor: vendNota(p.vendedor)}, ...r);
  notaTexto = p => nt({...p, vendedor: vendNota(p.vendedor)});
  notaHTML = (p, ...r) => nh({...p, vendedor: vendNota(p.vendedor)}, ...r); }
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
