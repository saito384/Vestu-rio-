    return {id, nome, url: null};
  } catch(e){ toast('Não consegui ler essa imagem.'); return null; }
}
async function verComprovante(c, voltar, titulo = 'Comprovante do Pix'){
  let src = '';
  const loc = await idb.get(c.id).catch(() => null);
  if (loc) src = loc.dataUrl;
  abrirModal(`<h3>${titulo}</h3>${src ? `<img src="${src}" style="width:100%;border-radius:10px">` : c.url ? `<p><a class="btn" target="_blank" rel="noopener" href="${esc(c.url)}">Abrir no Google Drive</a></p>` : '<p class="mut">Ainda não enviado.</p>'}
    ${c.url && src ? `<p><a target="_blank" rel="noopener" href="${esc(c.url)}">Abrir no Google Drive</a></p>` : ''}
    <div class="btns"><button class="btn sec" id="cvX">Voltar</button></div>`);
  $('#cvX').onclick = () => voltar ? voltar() : fecharModal();
}
async function enviarComprovantes(){
  let lista = []; try { lista = (await idb.all()) || []; } catch(e){ return; }
  for (const c of lista) {
    if (c.url || c.rascunho) continue;
    const j = await chamarNuvem('POST', {arquivo: {nome: c.nome, mime: c.mime || 'image/jpeg', base64: c.dataUrl, pasta: c.pasta || ''}});
    if (!j.ok) throw new Error(j.erro || 'erro');
    c.url = j.url; await idb.put(c);
    for (const p of D.pedidos) { for (const h of p.historico) if (h.comprovante && h.comprovante.id === c.id && !h.comprovante.url) { h.comprovante.url = j.url; p.alterado = new Date().toISOString(); }
      if (p.foto && p.foto.id === c.id && !p.foto.url) { p.foto.url = j.url; p.alterado = new Date().toISOString(); }
      if (p.audio && p.audio.id === c.id && !p.audio.url) { p.audio.url = j.url; p.alterado = new Date().toISOString(); } }
    for (const g of D.gastos) if (g.comprovante && g.comprovante.id === c.id && !g.comprovante.url) { g.comprovante.url = j.url; g.alterado = new Date().toISOString(); }
  }
  gravarLocal();
}

/* ---------- caixa do vendedor: dinheiro em mãos e depósitos ---------- */
const EM_MAOS = ['Dinheiro','Cartão de débito','Cartão de crédito'];
function caixaVendedor(v){
  let din = 0, cart = 0;
  for (const p of D.pedidos) { if (p.teste) continue; for (const h of p.historico) if (h.valor > 0 && (h.por || p.vendedor) === v) { if (h.via) continue; if (h.forma === 'Dinheiro' || !h.forma) din += h.valor; else if (h.forma.startsWith('Cartão')) cart += h.valor; } }
  const gas = D.gastos.filter(g => !g.teste && (g.pagoPor || g.vendedor) === v).reduce((s,g)=>s+g.valor,0);
  const dep = D.depositos.filter(d => d.vendedor === v).reduce((s,d)=>s+d.valor,0);
  return {din: r2(din), cart: r2(cart), gas: r2(gas), dep: r2(dep), maos: r2(din + cart - gas - dep)};
}
function modalDeposito(){
  const v = D.cfg.vendedor; if (!v) { toast('Escolha o vendedor lá em cima.'); return; }
  const c = caixaVendedor(v);
  const meus = D.depositos.filter(d => d.vendedor === v).sort((a,b)=>b.data.localeCompare(a.data)).slice(0,6);
  abrirModal(`<h3>Depositar na conta da empresa</h3>
    <div class="tot"><span>Recebido em dinheiro</span><span>${brl(c.din)}</span></div>
    ${c.cart?`<div class="tot"><span>Recebido no cartão (maquininha própria)</span><span>${brl(c.cart)}</span></div>`:''}
    <div class="tot"><span>Gastos pagos por você</span><span>−${brl(c.gas)}</span></div>
    <div class="tot"><span>Já depositado</span><span>−${brl(c.dep)}</span></div>
    <div class="tot big"><span>Em mãos</span><span>${brl(c.maos)}</span></div>
    <div class="row"><div><label>Valor depositado (R$)</label><input id="dV" inputmode="decimal" value="${String(Math.max(0,c.maos).toFixed(2)).replace('.',',')}"></div><div><label>Data</label><input id="dD" type="date" value="${hoje()}"></div></div>
    <label>Observação</label><input id="dO" placeholder="ex.: Pix para a conta da empresa">
    <div class="btns"><button class="btn ok" id="dOk">Registrar depósito</button><button class="btn sec" id="dX">Cancelar</button></div>
    ${meus.length?'<h3>Últimos depósitos</h3>'+meus.map(d=>`<div class="tot"><span>${fmtData(d.data)} ${d.conferido?'<span class="pill p-Pago">conferido</span>':'<span class="pill p-Pendente">a conferir</span>'}</span><span>${brl(d.valor)}</span></div>`).join(''):''}`);
  $('#dX').onclick = fecharModal;
  $('#dOk').onclick = () => {
    const val = r2(num($('#dV').value)); if (val <= 0) { toast('Valor inválido'); return; }
    const agora = new Date().toISOString();
    D.depositos.push({id: uid(), data: $('#dD').value || hoje(), vendedor: v, valor: val, obs: $('#dO').value.trim(), criado: agora, alterado: agora, conferido: false});
    save(); fecharModal(); toast('Depósito registrado'); if (telaAtual === 'inicio') renderInicio();
  };
}

/* ---------- links de navegação / WhatsApp ---------- */
function waLink(p){
  let n = String(p.telefone||'').replace(/\D/g,'');
  if (!n) return '';
  if (!(n.startsWith('55') && n.length >= 12)) n = '55' + n;
  const msg = emAberto(p)
    ? `Olá, ${p.cliente.split(' ')[0]}! Aqui é ${D.cfg.vendedor || p.vendedor || ''}, da venda das roupas e enxoval. Estou passando para fazer a cobrança de ${brl(falta(p))}. Posso passar aí?`
    : `Olá, ${p.cliente.split(' ')[0]}! Aqui é ${D.cfg.vendedor || p.vendedor || ''}, da venda das roupas e enxoval.`;
  return `https://wa.me/${n}?text=${encodeURIComponent(msg)}`;
}
const mapsLink = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
const wazeLink = p => `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`;
function botoesContato(p){
  return (p.lat!=null ? `<a class="btn sec sm" target="_blank" rel="noopener" href="${mapsLink(p)}">Google Maps</a><a class="btn sec sm" target="_blank" rel="noopener" href="${wazeLink(p)}">Waze</a>` : '<span class="mut">sem localização</span>')
    + (p.telefone ? `<a class="btn sm" style="background:#25d366" target="_blank" rel="noopener" href="${esc(waLink(p))}">WhatsApp</a>` : '');
}

/* ---------- mapa ---------- */
let map, camada;
function corPedido(p){
  if (['Pago','Pago na 2ª cobrança'].includes(p.status)) return '#2e8b57';
  if (p.status === 'Perda' || p.status === 'Devolveu') return '#777';
  if (p.status === 'Não pagou') return '#e07a2f';
  return vencAtual(p) < hoje() ? '#c0392b' : '#d9a400';
}
(() => { const st = document.createElement('style'); st.textContent = `
.balao{position:absolute;left:0;top:0;transform:translate(-50%,calc(-100% - 9px));background:var(--c);color:#fff;font:600 13px/1.2 system-ui,sans-serif;padding:5px 9px;border-radius:12px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.35);border:2px solid #fff}
.balao::after{content:'';position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);border:7px solid transparent;border-top-color:var(--c);border-bottom:0}
.leaflet-popup-content a.btn{color:#fff}.leaflet-popup-content a.btn.sec{color:#1c2423}.leaflet-popup-content{margin:12px 14px}
.balao::before{content:'';position:absolute;left:50%;bottom:-12px;transform:translateX(-50%);border:8px solid transparent;border-top-color:#fff;border-bottom:0}`; document.head.appendChild(st); })();
function renderMapa(){
  if (typeof L === 'undefined') { $('#map').innerHTML = '<p class="empty">O mapa precisa de internet na primeira vez que abre.</p>'; return; }
  if (!map) {
    map = L.map('map', {zoomControl:true}).setView([-20.47,-54.62], 7);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'© OpenStreetMap'}).addTo(map);
    camada = L.layerGroup().addTo(map);
  }
  setTimeout(() => map.invalidateSize(), 60);
  filtrosTopo('#mTopo');
  camada.clearLayers();
  const B = base(), comGps = B.filter(p => p.lat != null);
  const pts = [];
  for (const p of comGps) {
    const nomeCurto = p.cliente.split(/\s+/).slice(0,2).join(' ');
    const ic = L.divIcon({className:'', iconSize:null, iconAnchor:[0,0],
      html:`<div class="balao" style="--c:${corPedido(p)}">${esc(nomeCurto)}</div>`});
    const m = L.marker([p.lat,p.lng], {icon:ic}).addTo(camada);
    const div = document.createElement('div');
    div.style.minWidth = '220px';
    div.innerHTML = `<b style="font-size:15px" class="nomeLink" data-ac>${esc(p.cliente)}</b>${p.tipo==='revenda'?'<span class="tag">Revenda</span>':''}<div class="mut">${esc([p.endereco,p.bairro].filter(Boolean).join(' · '))}</div>
      <div style="margin:4px 0"><span class="pill p-${esc(p.status)}">${esc(p.status)}</span> ${emAberto(p)?'falta <b>'+brl(falta(p))+'</b>':''}</div>
      <div class="mut">cobrar ${fmtData(vencAtual(p))} · ${esc(p.vendedor||'')}</div>
      <div class="btns" style="margin-top:8px">${botoesContato(p)}${emAberto(p)?'<button class="btn ok sm" data-rec>Lançar pagamento</button>':''}</div>`;
    const br = div.querySelector('[data-rec]'); if (br) br.onclick = () => { map.closePopup(); telaAcerto(p); modalPagamento(p); };
    div.querySelector('[data-ac]').onclick = () => { map.closePopup(); telaAcerto(p); };
    m.bindPopup(div); pts.push([p.lat,p.lng]);
  }
  if (pts.length) map.fitBounds(pts, {padding:[30,30], maxZoom:16});
  $('#mapInfo').textContent = `${comGps.length} cliente(s) no mapa` + (B.length-comGps.length ? ` · ${B.length-comGps.length} sem localização` : '');
}

/* ---------- gastos ---------- */
let cpGasto = null;
$('#bGasto').parentElement.insertAdjacentHTML('beforebegin', '<div class="btns"><button type="button" class="btn sec full" id="gCp">📎 Anexar comprovante (foto da nota/recibo)</button></div><div id="gCpPrev" class="mut"></div>');
function desenharCpGasto(){ $('#gCp').textContent = cpGasto ? '📎 ✅ Comprovante anexado (trocar)' : '📎 Anexar comprovante (foto da nota/recibo)'; $('#gCpPrev').innerHTML = cpGasto?.thumb ? `<img src="${cpGasto.thumb}" style="height:70px;border-radius:8px;margin-top:6px">` : ''; }
async function novoCpGasto(){
  const f = await escolherArquivo(); if (!f) return null;
  try {
    const dataUrl = await reduzirImagem(f), thumb = await reduzirImagem(f, 160, 0.6);
    const id = 'cg' + uid(), nome = `Gasto_${hoje()}_${(D.cfg.vendedor||'vendedor').replace(/\W/g,'')}_${id}.jpg`;
    await idb.put({id, nome, dataUrl, pasta: 'Comprovantes gastos'});
    agendarNuvem(3000);
    return {id, nome, url: null, thumb};
  } catch(e){ toast('Não consegui ler essa imagem.'); return null; }
}
$('#gCp').addEventListener('click', async () => { const r = await novoCpGasto(); if (r) { cpGasto = r; desenharCpGasto(); toast('Comprovante anexado'); } });
$('#bGasto').addEventListener('click', () => {
  const v = r2(num($('#gVal').value)); if (v <= 0) { toast('Coloque o valor do gasto.'); return; }
  const agora = new Date().toISOString();
  D.gastos.push({id:uid(), data:$('#gData').value||hoje(), rota:D.cfg.rota, vendedor:D.cfg.vendedor, categoria:$('#gCat').value, descricao:$('#gDesc').value.trim(), valor:v, pagoPor:$('#gPor').value.trim()||D.cfg.vendedor, criado:agora, alterado:agora, comprovante: cpGasto ? {id:cpGasto.id, nome:cpGasto.nome, url:null} : null});
  save(); $('#gVal').value=''; $('#gDesc').value=''; cpGasto = null; desenharCpGasto(); toast('Gasto lançado!'); renderGastos();
});
function renderGastos(){
  $('#gData').value ||= hoje(); $('#gPor').value ||= D.cfg.vendedor;
  const l = D.gastos.filter(g => g.rota === D.cfg.rota).sort((a,b)=>b.data.localeCompare(a.data));
  const tot = l.reduce((a,g)=>a+g.valor,0);
  $('#gLista').innerHTML = `<div class="card"><div class="tot big"><span>Total de gastos · ${esc(D.cfg.rota)}</span><span>${brl(tot)}</span></div>` +
    (l.length ? l.map(g => `<div class="item"><div><b>${esc(g.categoria)}</b> <span class="mut">${fmtData(g.data)}</span><div class="mut">${esc(g.descricao)}${g.pagoPor?' · pago por '+esc(g.pagoPor):''}</div>${g.comprovante?`<a href="#" class="chipBtn" style="background:#e3f2e8;color:var(--ok)" data-gv="${g.id}">✓ Comprovante</a>`:`<a href="#" class="chipBtn" data-ga="${g.id}">📎 Anexar comprovante</a>`}</div><div style="text-align:right">${brl(g.valor)}<br><button class="btn sec sm" data-g="${g.id}">Excluir</button></div></div>`).join('') : '<p class="empty">Nenhum gasto lançado nesta rota.</p>') + '</div>';
}
$('#gLista').addEventListener('click', async e => {
  const gv = e.target.closest('[data-gv]'), ga = e.target.closest('[data-ga]');
  if (gv) { e.preventDefault(); const g = D.gastos.find(x => x.id === gv.dataset.gv); if (g) verComprovante(g.comprovante, fecharModal, 'Comprovante do gasto'); return; }
  if (ga) { e.preventDefault(); const g = D.gastos.find(x => x.id === ga.dataset.ga); const r = g && await novoCpGasto(); if (r) { g.comprovante = {id:r.id, nome:r.nome, url:null}; g.alterado = new Date().toISOString(); save(); renderGastos(); toast('Comprovante anexado'); } return; }
  const id = e.target.dataset.g; if (!id) return;
  abrirModal(`<h3>Excluir este gasto?</h3><div class="btns"><button class="btn bad" id="mS">Excluir</button><button class="btn sec" id="mN">Cancelar</button></div>`);
  $('#mN').onclick = fecharModal;
  $('#mS').onclick = () => { D.gastos = D.gastos.filter(g=>g.id!==id); (D.gastosExcluidos ||= []).push(id); save(); fecharModal(); renderGastos(); };
});

/* ---------- estoque da rota ---------- */
$('#eBusca').addEventListener('input', renderEstoque);
function renderEstoque(){
  const q = $('#eBusca').value.trim().toLowerCase();
  let lev=0, ven=0;
  for (const c in D.carga) { lev += D.carga[c]; ven += Math.min(D.carga[c], vendidoNaRota(c)); }
  const vendRota = D.pedidos.filter(p=>p.rota===D.cfg.rota && p.status!=='Devolveu');
  $('#eStat').innerHTML = `<div><b>${lev}</b><span>peças levadas</span></div><div><b>${ven}</b><span>vendidas</span></div><div><b>${lev-ven}</b><span>sobrando</span></div><div><b>${brl(vendRota.reduce((a,p)=>a+p.totalTabela,0))}</b><span>vendido (tabela)</span></div>`;
  const l = D.catalogo.filter(p => !q || p.nome.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q));
  $('#eLista').innerHTML = l.length ? l.map(p => {
    const c = D.carga[p.codigo] ?? 0, v = vendidoNaRota(p.codigo);
    return `<div class="item"><div><b>${esc(p.nome)}</b><div class="mut">${esc(p.codigo)} · estoque ${p.estoque} · vendido ${v} · sobra ${Math.max(0,c-v)}</div></div>
      <div class="qty"><input data-e="${esc(p.codigo)}" value="${c}" inputmode="numeric" aria-label="Levou"></div></div>`;
  }).join('') : '<p class="empty">Nenhum produto. Importe o estoque em ⚙.</p>';
}
$('#eLista').addEventListener('change', e => {
  const c = e.target.dataset.e; if (!c) return;
  const v = Math.max(0, parseInt(e.target.value)||0);
  if (v) D.carga[c] = v; else delete D.carga[c];
  save(); renderEstoque();
});
$('#bLevarTudo').addEventListener('click', () => { D.catalogo.forEach(p => { if (p.estoque>0) D.carga[p.codigo]=p.estoque; }); save(); renderEstoque(); toast('Carga = estoque completo'); });
$('#bZerar').addEventListener('click', () => {
  abrirModal(`<h3>Zerar a carga da rota?</h3><p class="mut">Os pedidos não são apagados.</p><div class="btns"><button class="btn bad" id="mS">Zerar</button><button class="btn sec" id="mN">Cancelar</button></div>`);
  $('#mN').onclick = fecharModal; $('#mS').onclick = () => { D.carga = {}; save(); fecharModal(); renderEstoque(); };
});

/* ---------- configurações / sincronização ---------- */
$('#bCfg').addEventListener('click', () => {
  abrirModal(`<h3>Configurações</h3>
    <label>Rota atual (ex.: Rota 1 – Dourados)</label><input id="cR" value="${esc(D.cfg.rota)}">
    <p class="mut">Use o mesmo nome de rota da planilha. Ao começar uma rota nova, troque aqui.</p>
    <label>Nome da loja no pedido impresso</label><input id="cLoja" value="${esc(D.cfg.loja)}">
    <label>Telefone da loja no pedido (opcional)</label><input id="cFone" inputmode="tel" value="${esc(D.cfg.fone||'')}">
    <label>Fechamento da nota · produtos vendidos (uso próprio)</label><textarea id="cAv" style="min-height:110px">${esc(D.cfg.avisos||'')}</textarea>
    <label>Fechamento da nota · revenda</label><textarea id="cAvR" style="min-height:110px">${esc(D.cfg.avisosRev||'')}</textarea>
    <p class="mut">Cada pedido sai com o texto do seu tipo, na nota impressa, no PDF e no contrato.</p>
    <h3>Pix</h3>
    <div class="aviso ok">🔒 Chave Pix da empresa (fixa, não dá para trocar pelo app)<br><b>${esc(CONTA.pixChave)}</b><br>Recebedor: ${esc(CONTA.titular)} · CNPJ ${esc(CONTA.cnpj)}</div>
    <div class="btns"><button class="btn" id="cOk">Salvar</button></div>
    <h3>Semanas de cobrança</h3>
    ${D.semanas.map(s=>`<div class="item"><div><b>${esc(s.nome)}</b><div class="mut">cobrar em ${fmtData(s.cobrar)}</div></div><button class="btn sec sm" data-ed="${esc(s.id)}">Editar</button></div>`).join('')}
    <div class="btns"><button class="btn sec sm" id="cNovaSem">+ Nova semana</button></div>
    <h3>Estoque</h3>
    <p class="mut">${D.catalogo.length} produtos carregados.</p>
    <div class="btns"><button class="btn sec" id="cImp">Importar arquivo (estoque ou sincronização de outro vendedor)</button></div>
    <h3>Teste</h3>
    <p class="mut">Cria 8 clientes de exemplo em Bonito para treinar a cobrança. Eles não vão para a sincronização.</p>
    <div class="btns"><button class="btn sec sm" id="cTeste">Criar cobranças de teste</button><button class="btn bad sm" id="cTesteX">Apagar dados de teste</button></div>
    <h3>Sincronização automática (nuvem)</h3>
    <label>Link da nuvem (Apps Script)</label><input id="cNu" placeholder="https://script.google.com/macros/s/…/exec" value="${esc(D.cfg.nuvemUrl||'')}">
    <label>Senha da equipe</label><input id="cNs" value="${esc(D.cfg.nuvemSenha||'')}">
    <p class="mut">${nuvemOk() ? `Ligada · última sincronização ${D.ultimaSync ? new Date(D.ultimaSync).toLocaleString('pt-BR') : 'nunca'}` : 'Desligada: os dados ficam só neste celular.'}</p>
    <div class="btns"><button class="btn ok" id="cNt">Salvar e testar</button>${nuvemOk()?'<button class="btn sec" id="cNl">Copiar link de configuração para a equipe</button>':''}</div>
    <h3>Backup em arquivo</h3>
    <p class="mut">Gera um arquivo com tudo deste celular (para mandar pelo WhatsApp).</p>
    <div class="btns"><button class="btn sec" id="cSync">Exportar arquivo</button></div>`);
  $('#cOk').onclick = () => { D.cfg.rota = $('#cR').value.trim() || 'Rota 1'; D.cfg.loja = $('#cLoja').value.trim() || 'Rota Vestuário'; D.cfg.fone = $('#cFone').value.trim(); D.cfg.avisos = $('#cAv').value.trim(); D.cfg.avisosRev = $('#cAvR').value.trim(); save(); hdr(); fecharModal(); toast('Salvo'); renderTudo(); };
  $('#cImp').onclick = () => $('#fileIn').click();
  $('#cNovaSem').onclick = () => modalSemana();
  $('#cTeste').onclick = () => { criarTeste(); fecharModal(); irPara('cobranca'); };
  $('#cTesteX').onclick = () => { const n = D.pedidos.filter(p=>p.teste).length; D.pedidos = D.pedidos.filter(p=>!p.teste); D.gastos = D.gastos.filter(g=>!g.teste); save(); fecharModal(); renderTudo(); toast(n+' pedidos de teste apagados'); };
  document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => modalSemana(D.semanas.find(s => s.id === b.dataset.ed)));
  $('#cSync').onclick = () => { fecharModal(); sincronizar(); };
  $('#cNt').onclick = async () => {
    D.cfg.nuvemUrl = $('#cNu').value.trim(); D.cfg.nuvemSenha = $('#cNs').value.trim(); gravarLocal();
    if (!nuvemOk()) { toast('Preencha o link e a senha.'); return; }
    toast('Testando…');
    try { const j = await chamarNuvem('GET', {desde:'9999'}); if (!j.ok) throw new Error(j.erro); fecharModal(); toast('Nuvem conectada! Sincronizando…'); D.ultimaSync = ''; D.nuvemDesde = ''; gravarLocal(); sincNuvem(true); }
    catch(e){ toast(String(e.message) === 'senha' ? 'Senha errada.' : 'Não consegui conectar. Confira o link.'); }
  };
  if ($('#cNl')) $('#cNl').onclick = async () => {
    const link = location.origin + location.pathname + '#nuvem=' + encodeURIComponent(JSON.stringify({u:D.cfg.nuvemUrl, s:D.cfg.nuvemSenha}));
    try { await navigator.clipboard.writeText(link); toast('Link copiado! Mande para os vendedores abrirem.'); } catch(e){ prompt('Copie o link:', link); }
  };
});
$('#fileIn').addEventListener('change', async e => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.tipo === 'estoque' && Array.isArray(j.produtos)) { D.catalogo = j.produtos; save(); toast(`Estoque atualizado: ${j.produtos.length} produtos`); renderTudo(); }
    else if (j.tipo === 'sincronizacao') {
      let novos = 0, atual = 0;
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
