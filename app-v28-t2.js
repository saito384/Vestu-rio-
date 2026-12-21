      for (const s of (j.semanas||[])) if (!D.semanas.find(x => x.id === s.id)) D.semanas.push(s);
      if (j.vendedor && !D.cfg.vendedores.includes(j.vendedor)) D.cfg.vendedores.push(j.vendedor);
      for (const p of (j.pedidos||[])) {
        if (p.vendedor && !D.cfg.vendedores.includes(p.vendedor)) D.cfg.vendedores.push(p.vendedor);
        const k = D.pedidos.findIndex(x => x.id === p.id);
        if (k < 0) { D.pedidos.push(p); novos++; } else if ((p.alterado||'') > (D.pedidos[k].alterado||'')) { D.pedidos[k] = p; atual++; }
      }
      for (const g of (j.gastos||[])) if (!D.gastos.find(x => x.id === g.id)) D.gastos.push(g);
      const ex = new Set(j.excluidos||[]), gex = new Set(j.gastosExcluidos||[]);
      D.pedidos = D.pedidos.filter(p => !ex.has(p.id)); D.gastos = D.gastos.filter(g => !gex.has(g.id));
      save(); renderTudo(); toast(`Importado de ${j.vendedor||'vendedor'}: ${novos} pedidos novos, ${atual} atualizados`);
    }
    else toast('Esse arquivo não é do app.');
  } catch(err){ toast('Não consegui ler o arquivo.'); }
  e.target.value = '';
});
$('#bSync').addEventListener('click', () => nuvemOk() ? sincNuvem(true) : sincronizar());
async function sincronizar(){
  if (!D.cfg.vendedor) { toast('Escolha o vendedor lá em cima antes de sincronizar.'); return; }
  const agora = new Date();
  const dados = {app:'rota-vestuario', tipo:'sincronizacao', versao:1, exportado:agora.toISOString(), vendedor:D.cfg.vendedor, rota:D.cfg.rota,
    pedidos:D.pedidos.filter(p=>!p.teste), gastos:D.gastos.filter(g=>!g.teste), semanas:D.semanas, carga:D.carga, excluidos:D.excluidos||[], gastosExcluidos:D.gastosExcluidos||[]};
  const nome = `rota_${(D.cfg.vendedor||'vendedor').replace(/\W+/g,'')}_${hoje()}_${pad(agora.getHours())}${pad(agora.getMinutes())}.json`;
  const blob = new Blob([JSON.stringify(dados)], {type:'application/json'});
  const file = new File([blob], nome, {type:'application/json'});
  try {
    if (navigator.canShare && navigator.canShare({files:[file]})) {
      await navigator.share({files:[file], title:'Sincronização da rota', text:`Sincronização ${D.cfg.rota} – ${D.cfg.vendedor}`});
      D.ultimaSync = new Date().toISOString(); save(); toast('Arquivo enviado!'); return;
    }
  } catch(err){ if (err.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  D.ultimaSync = new Date().toISOString(); save(); toast('Arquivo salvo em Downloads. Mande pelo WhatsApp.');
}

/* ---------- sincronização automática (nuvem: planilha Google + Apps Script) ---------- */
function nuvemOk(){ return !!(D.cfg.nuvemUrl && D.cfg.nuvemSenha); }
let sincronizando = false, timerNuvem = null;
function agendarNuvem(ms = 2500){ if (!nuvemOk()) return; clearTimeout(timerNuvem); timerNuvem = setTimeout(() => sincNuvem(), ms); }
async function chamarNuvem(metodo, dados){
  if (metodo === 'GET') {
    const q = new URLSearchParams({senha: D.cfg.nuvemSenha, desde: dados.desde || ''});
    const r = await fetch(D.cfg.nuvemUrl + (D.cfg.nuvemUrl.includes('?') ? '&' : '?') + q, {cache:'no-store'});
    return r.json();
  }
  const r = await fetch(D.cfg.nuvemUrl, {method:'POST', body: JSON.stringify({senha: D.cfg.nuvemSenha, ...dados})});
  return r.json();
}
function aplicarRemoto(itens){
  let mudou = 0;
  D.excluidos ||= []; D.gastosExcluidos ||= [];
  const excl = new Set([...D.excluidos, ...D.gastosExcluidos]);
  for (const it of itens) {
    if (it.tipo === 'excluido') {
      const antes = D.pedidos.length + D.gastos.length;
      D.pedidos = D.pedidos.filter(p => p.id !== it.id); D.gastos = D.gastos.filter(g => g.id !== it.id);
      if (D.pedidos.length + D.gastos.length !== antes) mudou++;
      // semana apagada no admin: some do celular e os pedidos dela vão para a semana do dia deles (ou a primeira)
      if (D.semanas.some(s => s.id === it.id) && D.semanas.length > 1) {
        D.semanas = D.semanas.filter(s => s.id !== it.id); mudou++;
        const agoraS = new Date().toISOString();
        D.pedidos.filter(p => p.semana === it.id).forEach(p => { const s = D.semanas.find(x => semDatas(x).ini <= p.data && semDatas(x).fim >= p.data) || D.semanas[0];
          p.semana = s.id; p.semanaNome = s.nome; if (!(p.historico||[]).some(h => h.valor > 0)) p.vencimento = s.cobrar; p.alterado = agoraS; });
        if (!D.semanas.some(s => s.id === D.cfg.semana)) { D.cfg.semana = D.semanas[0].id; semanaDoDia(false); }
      }
      excl.add(it.id); (D.exclEnviados ||= []).includes(it.id) || D.exclEnviados.push(it.id);
    }
  }
  for (const it of itens) {
    const d = it.dados; if (!d || excl.has(it.id)) continue;
    if (it.tipo === 'pedido') {
      if (d.vendedor && !D.cfg.vendedores.includes(d.vendedor)) D.cfg.vendedores.push(d.vendedor);
      const k = D.pedidos.findIndex(x => x.id === it.id);
      if (k < 0) { D.pedidos.push(d); mudou++; }
      else if ((d.alterado||'') > (D.pedidos[k].alterado||'')) { D.pedidos[k] = d; mudou++; }
    } else if (it.tipo === 'gasto') {
      const k = D.gastos.findIndex(x => x.id === it.id);
      if (k < 0) { D.gastos.push(d); mudou++; }
      else if ((d.alterado||d.criado||'') > (D.gastos[k].alterado||D.gastos[k].criado||'')) { D.gastos[k] = d; mudou++; }
    } else if (it.tipo === 'deposito') {
      const k = D.depositos.findIndex(x => x.id === it.id);
      if (k < 0) { D.depositos.push(d); mudou++; }
      else if ((d.alterado||'') > (D.depositos[k].alterado||'')) { D.depositos[k] = d; mudou++; }
    } else if (it.tipo === 'cobrancaip') {
      if (linkIPValido(d.url)) D.ipCob[it.id] = d;
    } else if (it.tipo === 'assinatura') {
      if (!D.assin[it.id]) { D.assin[it.id] = d; mudou++; if (D.pedidos.some(p => p.contrato?.token === it.id)) toast(`✍ Contrato assinado: ${d.cliente || d.nome}`); }
    } else if (it.tipo === 'pagamentoip') {
      if (!D.ipPag[it.id]) { D.ipPag[it.id] = d; mudou++; }
    } else if (it.tipo === 'semana') {
      const k = D.semanas.findIndex(x => x.id === it.id);
      if (k < 0) { D.semanas.push(d); mudou++; }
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
