/* Rota Vestuário – app de vendas porta a porta (funciona offline) */
(() => {
'use strict';
const KEY = 'rotaVestuario.v1';
const DESC = 0.30;            // desconto no recebimento
const PRAZO = 45;             // dias até a cobrança
const FORMAS = ['Dinheiro','Pix','Cartão de débito','Cartão de crédito'];
const STATUS = ['Pendente','Pago','Pagou parcial','Não pagou','Pago na 2ª cobrança','Perda','Devolveu'];

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = n => (Number(n)||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const num = s => { if (typeof s === 'number') return s; s = String(s||'').trim().replace(/[R$\s]/g,''); if (s.includes(',')) s = s.replace(/\./g,'').replace(',','.'); return parseFloat(s)||0; };
const pad = n => String(n).padStart(2,'0');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const somaDias = (iso, n) => { const [y,m,d] = iso.split('-').map(Number); const t = new Date(y, m-1, d+n); return `${t.getFullYear()}-${pad(t.getMonth()+1)}-${pad(t.getDate())}`; };
const fmtData = iso => iso ? iso.split('-').reverse().join('/') : '—';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const r2 = n => Math.round(n*100)/100;

/* ---------- dados ---------- */
let D;
function load(){
  try { D = JSON.parse(localStorage.getItem(KEY)) || null; } catch(e){ D = null; }
  if (!D) D = { cfg:{vendedor:'', rota:'Rota 1'}, catalogo:[], carga:{}, pedidos:[], gastos:[], ultimaSync:null };
  D.cfg ||= {vendedor:'',rota:'Rota 1'}; D.carga ||= {}; D.pedidos ||= []; D.gastos ||= []; D.catalogo ||= []; D.depositos ||= [];
  D.cfg.vendedores ||= ['Hugo','Fernando','Dennis'];
  D.cfg.loja ||= 'Rota Vestuário';
  D.cfg.avisos ??= 'Não trabalhamos com cheque, boleto ou conta para depósito.\nNão haverá segundo prazo.\nPagamento adiantado via Pix: enviar o comprovante para o telefone da loja.\nEm caso de viagem, deixe o dinheiro e os produtos com uma pessoa de confiança para o acerto na data combinada.';
  D.cfg.pixChave ??= '01a64f4f-70c6-4b67-a006-f6e2383ada67';
  D.cfg.pixNome ??= 'ROTA VESTUARIO';
  D.cfg.pixCidade ??= 'BONITO';
  D.seq ||= 0;
  if (D.cfg.vendedor && !D.cfg.vendedores.includes(D.cfg.vendedor)) D.cfg.vendedores.push(D.cfg.vendedor);
  D.semanas ||= [];
  if (!D.semanas.length) D.semanas.push({id:'s1', nome:'Semana 1', cobrar:'2027-03-08'});
  if (!D.semanas.find(s => s.id === D.cfg.semana)) D.cfg.semana = D.semanas[D.semanas.length-1].id;
}
function gravarLocal(){ try { localStorage.setItem(KEY, JSON.stringify(D)); } catch(e){ toast('Não consegui salvar no celular!'); } }
function save(){ gravarLocal(); marcarPendentes(); agendarNuvem(); }
function pendentes(){ const u = D.ultimaSync || ''; return D.pedidos.filter(p => !p.teste && (p.alterado||'') > u).length + D.gastos.filter(g => !g.teste && (g.criado||'') > u).length + (D.depositos||[]).filter(d => (d.alterado||'') > u).length; }
function marcarPendentes(){ const b = document.getElementById('bSync'); if (!b) return; if (typeof telaAtual !== 'undefined' && telaAtual === 'inicio') setTimeout(() => renderInicio(), 0); const n = pendentes();
  if (nuvemOk()) { b.textContent = n ? (navigator.onLine ? `☁ Enviando ${n}…` : `☁ Sem sinal (${n})`) : '☁ Em dia'; b.classList.toggle('pend', n > 0 && !navigator.onLine); }
  else { b.textContent = n ? `Sincronizar (${n})` : 'Sincronizar'; b.classList.toggle('pend', n > 0); } }
// pede ao navegador para nunca apagar os dados do app sozinho
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{});
load();

async function carregarCatalogoPadrao(){
  if (D.catalogo.length) return;
  try { const r = await fetch('estoque.json', {cache:'no-cache'}); const j = await r.json(); D.catalogo = j.produtos || []; save(); renderTudo(); }
  catch(e){ /* offline sem catálogo ainda */ }
}
const prod = cod => D.catalogo.find(p => p.codigo === cod);

/* ---------- utilidades de UI ---------- */
let tT;
function toast(m){ const t = $('#toast'); t.textContent = m; t.style.display='block'; clearTimeout(tT); tT = setTimeout(()=>t.style.display='none', 2600); }
function abrirModal(html){ $('#mbox').innerHTML = html; $('#modal').classList.add('on'); }
function fecharModal(){ $('#modal').classList.remove('on'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fecharModal(); });

const semAtual = () => D.semanas.find(s => s.id === D.cfg.semana) || D.semanas[0];
const nomeSem = id => (D.semanas.find(s => s.id === id) || {}).nome || '';
function hdr(){
  $('#hdr').textContent = `${D.cfg.rota || 'Sem rota'}`;
  $('#selVend').innerHTML = D.cfg.vendedores.map(v => `<option ${v===D.cfg.vendedor?'selected':''}>${esc(v)}</option>`).join('') + '<option value="__novo">+ Novo vendedor…</option>';
  if (!D.cfg.vendedor) $('#selVend').insertAdjacentHTML('afterbegin','<option value="" selected>Escolha…</option>');
  $('#selSem').innerHTML = D.semanas.map(s => `<option value="${esc(s.id)}" ${s.id===D.cfg.semana?'selected':''}>${esc(s.nome)} · cobrar ${fmtData(s.cobrar)}</option>`).join('') + '<option value="__nova">+ Nova semana…</option>';
}
$('#selVend').addEventListener('change', e => {
  if (e.target.value === '__novo') {
    abrirModal(`<h3>Novo vendedor</h3><label>Nome</label><input id="mN"><div class="btns"><button class="btn" id="mOk">Adicionar</button><button class="btn sec" id="mX">Cancelar</button></div>`);
    $('#mX').onclick = () => { fecharModal(); hdr(); };
    $('#mOk').onclick = () => { const n = $('#mN').value.trim(); if (!n) return; if (!D.cfg.vendedores.includes(n)) D.cfg.vendedores.push(n); D.cfg.vendedor = n; save(); fecharModal(); renderTudo(); };
    return;
  }
  D.cfg.vendedor = e.target.value; save(); renderTudo(); toast('Vendedor: ' + D.cfg.vendedor);
});
$('#selSem').addEventListener('change', e => {
  if (e.target.value === '__nova') { modalSemana(); return; }
  D.cfg.semana = e.target.value; save(); $('#fVenc').value = semAtual().cobrar; renderTudo();
});
function modalSemana(sem){
  const n = D.semanas.length + 1, ult = D.semanas[D.semanas.length-1];
  abrirModal(`<h3>${sem?'Editar':'Nova'} semana</h3>
    <label>Nome</label><input id="mN" value="${esc(sem?sem.nome:'Semana '+n)}">
    <label>Data de cobrança desta semana</label><input id="mD" type="date" value="${sem?sem.cobrar:(ult?somaDias(ult.cobrar,7):somaDias(hoje(),PRAZO))}">
    <p class="mut">Tudo o que for vendido nesta semana entra com essa data de cobrança.</p>
    <div class="btns"><button class="btn" id="mOk">Salvar</button><button class="btn sec" id="mX">Cancelar</button></div>`);
  $('#mX').onclick = () => { fecharModal(); hdr(); };
  $('#mOk').onclick = () => {
    const nome = $('#mN').value.trim() || 'Semana '+n, cobrar = $('#mD').value;
    if (!cobrar) { toast('Escolha a data de cobrança'); return; }
    if (sem) { sem.nome = nome; sem.cobrar = cobrar; sem.alterado = new Date().toISOString(); }
    else { const s = {id: uid(), nome, cobrar, alterado: new Date().toISOString()}; D.semanas.push(s); D.cfg.semana = s.id; }
    save(); fecharModal(); $('#fVenc').value = semAtual().cobrar; renderTudo();
  };
}

/* ---------- navegação ---------- */
let telaAtual = 'inicio';
$('#nav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  irPara(b.dataset.s);
});
function irPara(s){
  telaAtual = s;
  document.querySelectorAll('#nav button').forEach(x => x.classList.toggle('on', x.dataset.s === s));
  document.querySelectorAll('main section').forEach(x => x.classList.toggle('on', x.id === 's-'+s));
  if (s === 'inicio') renderInicio();
  if (s === 'cobranca') renderCobranca();
  if (s === 'mapa') renderMapa();
  if (s === 'gastos') renderGastos();
  if (s === 'estoque') renderEstoque();
  window.scrollTo(0,0);
}

/* ---------- GPS ---------- */
let pos = null;
function pegarGps(){
  const box = $('#gps'), txt = $('#gpsTxt');
  if (!('geolocation' in navigator)) { box.className='gps no'; txt.textContent='Este celular não tem GPS disponível.'; return; }
  box.className='gps no'; txt.textContent='Buscando localização…';
  navigator.geolocation.getCurrentPosition(p => {
    pos = {lat:r6(p.coords.latitude), lng:r6(p.coords.longitude), prec:Math.round(p.coords.accuracy)};
    box.className='gps'; txt.textContent = `Localização capturada (precisão de ${pos.prec} m)`;
  }, err => {
    pos = null; box.className='gps no';
    txt.textContent = err.code === 1 ? 'GPS bloqueado: libere a localização para este app nas configurações.' : 'Não consegui pegar o GPS. Toque em "Atualizar GPS".';
  }, {enableHighAccuracy:true, timeout:20000, maximumAge:0});
}
const r6 = n => Math.round(n*1e6)/1e6;
$('#bGps').addEventListener('click', pegarGps);

/* ---------- novo pedido ---------- */
let carrinho = [];   // {codigo,nome,qtd,preco}
function vendidoNaRota(cod){
  let q = 0;
  for (const p of D.pedidos) if (p.rota === D.cfg.rota && p.status !== 'Devolveu') for (const i of p.itens) if (i.codigo === cod) q += i.qtd - (i.dev||0);
  return q;
}
function disponivel(cod){
  const c = D.carga[cod];
  if (c == null) return null;
  return c - vendidoNaRota(cod) - carrinho.filter(i=>i.codigo===cod).reduce((a,i)=>a+i.qtd,0);
}
$('#fBusca').addEventListener('input', () => {
  const q = $('#fBusca').value.trim().toLowerCase(), box = $('#resBusca');
  if (!q) { box.style.display='none'; return; }
  const temCarga = Object.keys(D.carga).length > 0;
  const lista = D.catalogo.filter(p => (p.nome.toLowerCase().includes(q) || p.codigo.toLowerCase().includes(q)) && (!temCarga || D.carga[p.codigo] > 0)).slice(0,30);
  box.style.display='block';
  box.innerHTML = lista.length ? lista.map(p => {
    const d = disponivel(p.codigo);
    return `<div data-c="${esc(p.codigo)}"><span><b>${esc(p.nome)}</b><br><span class="mut">${esc(p.codigo)}${d!=null?` · ${d} na rota`:''}</span></span><span>${p.preco?brl(p.preco):'definir preço'}</span></div>`;
  }).join('') : `<div class="mut">Nenhum produto encontrado${temCarga?' na carga desta rota':''}.</div>`;
});
$('#resBusca').addEventListener('click', e => {
  const el = e.target.closest('[data-c]'); if (!el) return;
  const p = prod(el.dataset.c); if (!p) return;
  const d = disponivel(p.codigo);
  if (d != null && d <= 0) { toast('Esse produto acabou na carga da rota.'); return; }
  const ex = carrinho.find(i => i.codigo === p.codigo);
  if (ex) ex.qtd++; else carrinho.push({codigo:p.codigo, nome:p.nome, qtd:1, preco:p.preco||0});
  $('#fBusca').value=''; $('#resBusca').style.display='none';
  renderCarrinho();
});
function renderCarrinho(){
  $('#itens').innerHTML = carrinho.length ? carrinho.map((i,k) => `
    <div class="item">
      <div><b>${esc(i.nome)}</b><div class="mut">${esc(i.codigo)} · <span data-preco="${k}" style="text-decoration:underline">${brl(i.preco)} un.</span></div></div>
      <div class="qty"><button data-m="${k}">−</button><input data-q="${k}" value="${i.qtd}" inputmode="numeric"><button data-p="${k}">+</button></div>
    </div>`).join('') : '<p class="empty">Busque e toque nos produtos para adicionar.</p>';
  const tot = carrinho.reduce((a,i)=>a+i.qtd*i.preco,0);
  $('#totais').innerHTML = carrinho.length ? `
    <div class="tot"><span>Total (preço de tabela)</span><b>${brl(tot)}</b></div>
    <div class="tot big"><span>Pagando na cobrança (−30%)</span><span>${brl(r2(tot*(1-DESC)))}</span></div>` : '';
}
$('#itens').addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.m != null){ const i = carrinho[+t.dataset.m]; i.qtd--; if (i.qtd<=0) carrinho.splice(+t.dataset.m,1); renderCarrinho(); }
  if (t.dataset.p != null){ const i = carrinho[+t.dataset.p]; const d = disponivel(i.codigo); if (d!=null && d<=0){toast('Não tem mais desse produto na carga.');return;} i.qtd++; renderCarrinho(); }
  if (t.dataset.preco != null){
    const k = +t.dataset.preco;
    abrirModal(`<h3>Preço de ${esc(carrinho[k].nome)}</h3><label>Preço unitário (R$)</label><input id="mPreco" inputmode="decimal" value="${String(carrinho[k].preco).replace('.',',')}"><div class="btns"><button class="btn" id="mOk">Salvar</button><button class="btn sec" id="mX">Cancelar</button></div>`);
    $('#mOk').onclick = () => { carrinho[k].preco = num($('#mPreco').value); fecharModal(); renderCarrinho(); };
    $('#mX').onclick = fecharModal;
  }
});
$('#itens').addEventListener('change', e => {
  if (e.target.dataset.q == null) return;
  const k = +e.target.dataset.q, v = Math.max(0, parseInt(e.target.value)||0);
  if (!v) carrinho.splice(k,1); else carrinho[k].qtd = v;
  renderCarrinho();
});
function limparPedido(){
  ['#fCli','#fCpf','#fNasc','#fTel','#fBai','#fEnd','#fRef','#fObs','#fEnt'].forEach(s => $(s).value='');
  carrinho = []; renderCarrinho();
  $('#fVenc').value = semAtual().cobrar || somaDias(hoje(), PRAZO);
  pegarGps();
}
$('#bSalvar').addEventListener('click', () => {
  const cli = $('#fCli').value.trim();
  if (!D.cfg.vendedor) { toast('Escolha o vendedor lá em cima.'); return; }
  if (!cli) { toast('Coloque o nome da cliente.'); $('#fCli').focus(); return; }
  if (!carrinho.length) { toast('Adicione pelo menos um produto.'); return; }
  if (carrinho.some(i => !i.preco)) { toast('Tem produto sem preço. Toque no preço para definir.'); return; }
  const salvar = () => {
    const tot = r2(carrinho.reduce((a,i)=>a+i.qtd*i.preco,0));
    const ent = r2(num($('#fEnt').value));
    const p = {
      id: uid(), criado: new Date().toISOString(), hora: new Date().toTimeString().slice(0,5), data: hoje(), rota: D.cfg.rota, vendedor: D.cfg.vendedor, semana: D.cfg.semana, semanaNome: semAtual().nome,
      numero: numeroPedido(), cliente: cli, cpf: $('#fCpf').value.trim(), nascimento: $('#fNasc').value, telefone: $('#fTel').value.trim(), cidade: $('#fCid').value.trim(), bairro: $('#fBai').value.trim(),
      endereco: $('#fEnd').value.trim(), referencia: $('#fRef').value.trim(),
      lat: pos?.lat ?? null, lng: pos?.lng ?? null, precisaoGps: pos?.prec ?? null,
      itens: carrinho.map(i => ({...i})), totalTabela: tot, aReceber: r2(tot*(1-DESC)),
      entrada: ent, vencimento: $('#fVenc').value || semAtual().cobrar,
      tipo: $('#fTipo').value || 'uso',
      status: 'Pendente', recebido: ent, venc2: '', recebido2: 0, obs: $('#fObs').value.trim(),
      historico: ent ? [{data: hoje(), valor: ent, tipo: 'Entrada', forma: 'Dinheiro', por: D.cfg.vendedor}] : [], alterado: new Date().toISOString()
    };
    D.pedidos.push(p); save();
    const cid = $('#fCid').value; limparPedido(); $('#fCid').value = cid;  // mantém a cidade
    abrirModal(`<h3>Pedido ${esc(p.numero)} salvo!</h3><p class="mut">${esc(p.cliente)} · a receber ${brl(p.aReceber)} em ${fmtData(p.vencimento)}</p>
      <div class="btns"><button class="btn acc full" id="mPr">Imprimir pedido para assinar</button><button class="btn full" style="background:#25d366" id="mWa">Enviar PDF pelo WhatsApp</button><button class="btn sec full" id="mX">Fechar</button></div>`);
    $('#mPr').onclick = () => imprimir(p);
    $('#mWa').onclick = () => enviarWhats(p);
    $('#mX').onclick = fecharModal;
  };
  if (!pos) {
    abrirModal(`<h3>Salvar sem localização?</h3><p>O GPS ainda não pegou a posição. Sem ela a cliente não aparece no mapa.</p><div class="btns"><button class="btn sec" id="mT">Tentar GPS de novo</button><button class="btn acc" id="mS">Salvar assim mesmo</button></div>`);
    $('#mT').onclick = () => { fecharModal(); pegarGps(); };
    $('#mS').onclick = () => { fecharModal(); salvar(); };
  } else salvar();
});

/* ---------- cobrança ---------- */
const falta = p => r2(Math.max(0, p.aReceber - (p.recebido||0) - (p.recebido2||0)));
const vencAtual = p => (p.status === 'Não pagou' && p.venc2) ? p.venc2 : p.vencimento;
const emAberto = p => ['Pendente','Pagou parcial','Não pagou'].includes(p.status);
let filtroCob = 'abertos';
const FILTROS = [['abertos','Em aberto'],['atrasados','Atrasados'],['hoje','Hoje'],['segunda','2ª cobrança'],['pagos','Pagos'],['perdas','Perdas'],['todos','Todos']];
$('#cFil').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; filtroCob = b.dataset.f; renderCobranca(); });
$('#cBusca').addEventListener('input', () => renderCobranca());
let fVend = '', fSem = '';
function filtrosTopo(id){
  const el = $(id); if (!el) return;
  el.innerHTML = `<select data-fv>${['<option value="">Todos os vendedores</option>'].concat(D.cfg.vendedores.map(v=>`<option ${v===fVend?'selected':''}>${esc(v)}</option>`)).join('')}</select>
    <select data-fs>${['<option value="">Todas as semanas</option>'].concat(D.semanas.map(s=>`<option value="${esc(s.id)}" ${s.id===fSem?'selected':''}>${esc(s.nome)} · ${fmtData(s.cobrar)}</option>`)).join('')}</select>`;
}
document.addEventListener('change', e => {
  if (e.target.matches('[data-fv]')) { fVend = e.target.value; telaAtual==='mapa' ? renderMapa() : renderCobranca(); }
  if (e.target.matches('[data-fs]')) { fSem = e.target.value; telaAtual==='mapa' ? renderMapa() : renderCobranca(); }
});
const base = () => D.pedidos.filter(p => (!fVend || p.vendedor === fVend) && (!fSem || p.semana === fSem));
function renderCobranca(){
  filtrosTopo('#cTopo');
  const h = hoje(), q = $('#cBusca').value.trim().toLowerCase();
  $('#cFil').innerHTML = FILTROS.map(([k,t]) => `<button data-f="${k}" class="${k===filtroCob?'on':''}">${t}</button>`).join('');
  const B = base(), abertos = B.filter(emAberto);
  $('#cobStat').innerHTML = `
    <div><b>${brl(abertos.reduce((a,p)=>a+falta(p),0))}</b><span>a receber (${abertos.length} clientes)</span></div>
    <div><b>${brl(B.reduce((a,p)=>a+(p.recebido||0)+(p.recebido2||0),0))}</b><span>já recebido</span></div>
    <div><b>${abertos.filter(p=>vencAtual(p)<h).length}</b><span>atrasados</span></div>
    <div><b>${brl(B.filter(p=>['Não pagou','Perda'].includes(p.status)).reduce((a,p)=>a+falta(p),0))}</b><span>em perda / 2ª cobrança</span></div>`;
  let l = B.slice();
  if (filtroCob==='abertos') l = l.filter(emAberto);
  if (filtroCob==='atrasados') l = l.filter(p => emAberto(p) && vencAtual(p) < h);
  if (filtroCob==='hoje') l = l.filter(p => emAberto(p) && vencAtual(p) === h);
  if (filtroCob==='segunda') l = l.filter(p => p.status === 'Não pagou');
  if (filtroCob==='pagos') l = l.filter(p => ['Pago','Pago na 2ª cobrança'].includes(p.status));
  if (filtroCob==='perdas') l = l.filter(p => p.status === 'Perda');
  if (q) l = l.filter(p => [p.cliente,p.cidade,p.bairro,p.endereco].join(' ').toLowerCase().includes(q));
  l.sort((a,b) => vencAtual(a).localeCompare(vencAtual(b)) || (a.cidade||'').localeCompare(b.cidade||'') || (a.bairro||'').localeCompare(b.bairro||''));
  $('#cLista').innerHTML = l.length ? l.map(p => {
    const v = vencAtual(p), cls = emAberto(p) ? (v < h ? 'late' : v === h ? 'today' : '') : '';
    return `<div class="card cli ${cls}" data-id="${p.id}">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:start">
        <div><h4><span class="nomeLink" data-a="acerto">${esc(p.cliente)}</span>${p.tipo==='revenda'?'<span class="tag">Revenda</span>':''}</h4><div class="mut">${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' · ') || 'sem endereço')}</div><div class="mut">${esc(p.vendedor||'')}${p.semana?' · '+esc(nomeSem(p.semana)||p.semanaNome||''):''}</div></div>
        <span class="pill p-${esc(p.status)}">${esc(p.status)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;margin-top:8px;align-items:end">
        <div class="mut">${p.venc2?'2ª cobrança em':'Cobrar em'} <b>${fmtData(p.venc2||v)}</b><br>${p.itens.reduce((a,i)=>a+i.qtd,0)} peça(s) · tabela ${brl(p.totalTabela)}</div>
        <div class="val">${emAberto(p) || p.status==='Perda' ? brl(falta(p)) : brl((p.recebido||0)+(p.recebido2||0))}<div class="mut" style="text-align:right;font-weight:400">${emAberto(p)?'falta receber':p.status==='Perda'?'perdido':p.status==='Devolveu'?'devolvido':'recebido'}</div></div>
      </div>
      <div class="btns">
        ${emAberto(p) ? `<button class="btn ok sm" data-a="receber">Receber</button><button class="btn bad sm" data-a="naopagou">Não pagou</button>` : ''}
        ${botoesContato(p)}
        <button class="btn sec sm" data-a="detalhe">Detalhes</button>
      </div></div>`;
  }).join('') : '<p class="empty">Nenhuma cliente nesse filtro.</p>';
}
$('#cLista').addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const p = D.pedidos.find(x => x.id === b.closest('[data-id]').dataset.id); if (!p) return;
  if (b.dataset.a === 'acerto') modalAcerto(p);
  if (b.dataset.a === 'receber') modalReceber(p);
  if (b.dataset.a === 'naopagou') modalNaoPagou(p);
  if (b.dataset.a === 'detalhe') modalDetalhe(p);
});
function modalReceber(p){
  abrirModal(`<h3>Receber de ${esc(p.cliente)}</h3>
    <p class="mut">Total com desconto ${brl(p.aReceber)} · já pago ${brl((p.recebido||0)+(p.recebido2||0))}</p>
    <label>Valor recebido agora (R$)</label><input id="mV" inputmode="decimal" value="${String(falta(p).toFixed(2)).replace('.',',')}">
    <label>Forma de pagamento</label><select id="mF">${FORMAS.map(f=>`<option>${f}</option>`).join('')}</select>
    <div id="mCpBox" style="display:none"><div class="btns"><button class="btn sec sm" id="mCp">📎 Anexar comprovante do Pix</button><span class="mut" id="mCpTxt"></span></div></div>
    <p class="mut">Vai devolver peças? Toque no nome da cliente para fazer o acerto completo.</p>
    <div class="btns"><button class="btn sec" id="mPix">QR Code / copia e cola Pix</button></div>
    <div class="btns"><button class="btn ok" id="mOk">Confirmar</button><button class="btn sec" id="mX">Cancelar</button></div>`);
  $('#mX').onclick = fecharModal;
  $('#mPix').onclick = () => { const v = r2(num($('#mV').value)); const back = () => modalReceber(p); modalPix(p, v).then(()=>{ const x=$('#pxX'); if (x) x.onclick = back; }); };
  let cp = null;
  const mostraCp = () => { $('#mCpBox').style.display = $('#mF').value === 'Pix' ? 'block' : 'none'; };
  $('#mF').onchange = mostraCp;
  $('#mCp').onclick = async () => { const r = await escolherComprovante(p); if (r) { cp = r; $('#mCpTxt').textContent = '✅ comprovante anexado'; } };
  $('#mOk').onclick = () => {
    const v = r2(num($('#mV').value)); if (v <= 0) { toast('Valor inválido'); return; }
    const segunda = p.status === 'Não pagou';
    if (segunda) p.recebido2 = r2((p.recebido2||0)+v); else p.recebido = r2((p.recebido||0)+v);
    p.historico.push({data: hoje(), valor: v, tipo: segunda ? '2ª cobrança' : 'Cobrança', forma: $('#mF').value, por: D.cfg.vendedor, ...($('#mF').value === 'Pix' && cp ? {comprovante: cp} : {})});
    p.status = falta(p) <= 0.009 ? (segunda ? 'Pago na 2ª cobrança' : 'Pago') : (segunda ? 'Não pagou' : 'Pagou parcial');
    p.alterado = new Date().toISOString(); save(); fecharModal(); telaAtual==='mapa' ? renderMapa() : renderCobranca(); toast('Recebimento lançado!');
  };
}
function modalNaoPagou(p){
  abrirModal(`<h3>${esc(p.cliente)} não pagou</h3>
    <p class="mut">Marque a data da 2ª cobrança. Se não for voltar, marque como perda.</p>
    <label>Data da 2ª cobrança</label><input id="mD" type="date" value="${p.venc2 || somaDias(hoje(), 30)}">
    <div class="btns"><button class="btn acc" id="m2">Agendar 2ª cobrança</button><button class="btn bad" id="mP">Marcar como perda</button><button class="btn sec" id="mX">Cancelar</button></div>`);
  $('#mX').onclick = fecharModal;
  $('#m2').onclick = () => { p.status='Não pagou'; p.venc2=$('#mD').value; p.historico.push({data:hoje(),valor:0,tipo:'Não pagou → 2ª cobrança '+fmtData(p.venc2)}); p.alterado=new Date().toISOString(); save(); fecharModal(); renderCobranca(); };
  $('#mP').onclick = () => { p.status='Perda'; p.historico.push({data:hoje(),valor:0,tipo:'Perda'}); p.alterado=new Date().toISOString(); save(); fecharModal(); renderCobranca(); };
}
function modalDetalhe(p){
  abrirModal(`<h3>${esc(p.cliente)}</h3>
    <p class="mut">${esc(p.telefone||'sem telefone')}<br>${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(', '))}${p.referencia?'<br>Ref.: '+esc(p.referencia):''}</p>
    <p class="mut">Venda em ${fmtData(p.data)} · ${esc(p.rota)} · ${esc(p.vendedor)}</p>
    ${p.itens.map(i=>`<div class="tot"><span>${i.qtd}× ${esc(i.nome)}${i.dev?` <span class="tag">devolveu ${i.dev}</span>`:''}</span><span>${brl((i.qtd-(i.dev||0))*i.preco)}</span></div>`).join('')}
    <div class="tot big"><span>A receber (−30%)</span><span>${brl(p.aReceber)}</span></div>
    ${p.historico.length?'<h3>Histórico</h3>'+p.historico.map((h,k)=>`<div class="tot"><span>${fmtData(h.data)} · ${esc(h.tipo)}${h.forma?' · '+esc(h.forma):''}${h.comprovante?` · <a href="#" data-cp="${k}">ver comprovante</a>`:''}</span><span>${h.valor?brl(h.valor):''}</span></div>`).join(''):''}
    ${p.obs?`<p>${esc(p.obs)}</p>`:''}
    <div class="btns">${botoesContato(p)}<button class="btn ok sm" id="mAc">Acerto / devolução</button>${emAberto(p)?'<button class="btn sec sm" id="mPix">Pix</button>':''}<button class="btn acc sm" id="mPr">Imprimir pedido</button><button class="btn sm" style="background:#25d366" id="mWa">PDF do pedido no WhatsApp</button>${p.acerto?'<button class="btn acc sm" id="mPrA">Imprimir acerto</button><button class="btn sm" style="background:#25d366" id="mWaA">PDF do acerto no WhatsApp</button>':''}</div>
    <label>Mudar status manualmente</label>
    <select id="mSt">${STATUS.map(s=>`<option ${s===p.status?'selected':''}>${s}</option>`).join('')}</select>
    <div class="btns"><button class="btn" id="mOk">Salvar</button><button class="btn sec" id="mX">Fechar</button><button class="btn bad sm" id="mDel">Excluir pedido</button></div>`);
  $('#mX').onclick = fecharModal;
  $('#mPr').onclick = () => imprimir(p);
  $('#mAc').onclick = () => modalAcerto(p);
  document.querySelectorAll('[data-cp]').forEach(el => el.onclick = ev => { ev.preventDefault(); verComprovante(p.historico[+el.dataset.cp].comprovante, () => modalDetalhe(p)); });
  if ($('#mPix')) $('#mPix').onclick = () => modalPix(p, falta(p));
  if ($('#mPrA')) $('#mPrA').onclick = () => imprimir(p, 'acerto');
  $('#mWa').onclick = () => enviarWhats(p);
  if ($('#mWaA')) $('#mWaA').onclick = () => enviarWhats(p, 'acerto');
  $('#mOk').onclick = () => { p.status = $('#mSt').value; p.alterado=new Date().toISOString(); save(); fecharModal(); renderCobranca(); };
  $('#mDel').onclick = () => {
    abrirModal(`<h3>Excluir o pedido de ${esc(p.cliente)}?</h3><p>Isso não pode ser desfeito. Se a cliente devolveu, use o status "Devolveu".</p><div class="btns"><button class="btn bad" id="mS">Excluir</button><button class="btn sec" id="mN">Cancelar</button></div>`);
    $('#mN').onclick = fecharModal;
    $('#mS').onclick = () => { D.pedidos = D.pedidos.filter(x=>x.id!==p.id); (D.excluidos ||= []).push(p.id); save(); fecharModal(); renderCobranca(); toast('Pedido excluído'); };
  };
}

/* ---------- acerto do pedido: devolução de peças + pagamento ---------- */
function modalAcerto(p, st){
  const it = st?.it || p.itens.map(i => ({...i, dev: i.dev||0}));
  let tipo = st?.tipo || p.tipo || 'uso', valorEditado = st?.valorEditado || false;
  const pg = st?.pg || [{forma:'Dinheiro', valor:0}];
  let cp = st?.cp || null;
  const pagoAntes = (p.recebido||0) + (p.recebido2||0);
  abrirModal(`<h3>Acerto · ${esc(p.cliente)}</h3>
    <p class="mut">Pedido ${esc(p.numero||'')} · ${fmtData(p.data)} · ${esc(p.vendedor||'')}</p>
    <label>Tipo do pedido</label>
    <select id="aTipo"><option value="uso" ${tipo==='uso'?'selected':''}>Uso próprio – 30% de desconto</option><option value="revenda" ${tipo==='revenda'?'selected':''}>Revenda – 30% de comissão</option></select>
    <h3>Peças devolvidas</h3>
    <div id="aItens"></div>
    <div class="btns"><button class="btn sec sm" id="aNada">Não devolveu nada</button><button class="btn sec sm" id="aTudo">Devolveu tudo</button></div>
    <div id="aRes" style="margin-top:10px"></div>
    <h3>Pagamento</h3>
    <div id="aPg"></div>
    <div class="btns"><button class="btn sec sm" id="aMais">+ Outra forma de pagamento</button><button class="btn sec sm" id="aPix">QR Code Pix</button></div>
    <div id="aSaldo" class="tot" style="margin-top:6px"></div>
    <div id="aCpBox" style="display:none"><div class="btns"><button class="btn sec sm" id="aCp">📎 Anexar comprovante do Pix</button><span class="mut" id="aCpTxt"></span></div></div>
    <div class="btns"><button class="btn ok" id="aOk">Confirmar acerto</button><button class="btn sec" id="aX">Cancelar</button></div>`);
  const conta = () => {
    const vend = r2(it.reduce((s,i)=>s+(i.qtd-i.dev)*i.preco,0));
    const pagar = r2(vend*(1-DESC));
    const falt = r2(Math.max(0, pagar - pagoAntes));
    return {vend, pagar, falt, devolvidas: it.reduce((s,i)=>s+i.dev,0), ficou: it.reduce((s,i)=>s+i.qtd-i.dev,0)};
  };
  const draw = () => {
    $('#aItens').innerHTML = it.map((i,k)=>`<div class="acI"><div><b>${esc(i.nome)}</b><div class="mut">levou ${i.qtd} · ${brl(i.preco)} cada · ficou ${i.qtd-i.dev}</div></div>
      <div><div class="qty"><button data-dm="${k}">−</button><input data-dq="${k}" value="${i.dev}" inputmode="numeric"><button data-dp="${k}">+</button></div><div class="dv">devolveu</div></div></div>`).join('');
    const c = conta();
    $('#aRes').innerHTML = `<div class="tot"><span>Ficou com ${c.ficou} peça(s) · valor cheio</span><b>${brl(c.vend)}</b></div>
      <div class="tot"><span>${tipo==='revenda'?'Comissão dela (30%)':'Desconto (30%)'}</span><span>−${brl(r2(c.vend-c.pagar))}</span></div>
      <div class="tot big"><span>Total a pagar</span><span>${brl(c.pagar)}</span></div>
      ${pagoAntes?`<div class="tot"><span>Já pago antes</span><span>${brl(pagoAntes)}</span></div>`:''}
      <div class="tot big"><span>Falta</span><span>${brl(c.falt)}</span></div>
      ${pagoAntes>c.pagar?`<p class="mut" style="color:var(--bad)">Ela já pagou ${brl(r2(pagoAntes-c.pagar))} a mais: devolver em dinheiro.</p>`:''}`;
    if (!valorEditado) { pg.splice(1); pg[0].valor = c.falt; }
    drawPg();
  };
  $('#aItens').addEventListener('click', e => {
    const t = e.target;
    if (t.dataset.dm!=null){ const i=it[+t.dataset.dm]; i.dev=Math.max(0,i.dev-1); draw(); }
    if (t.dataset.dp!=null){ const i=it[+t.dataset.dp]; i.dev=Math.min(i.qtd,i.dev+1); draw(); }
  });
  $('#aItens').addEventListener('change', e => { if (e.target.dataset.dq==null) return; const i=it[+e.target.dataset.dq]; i.dev=Math.min(i.qtd,Math.max(0,parseInt(e.target.value)||0)); draw(); });
  $('#aTipo').onchange = e => { tipo = e.target.value; draw(); };
  const totPg = () => r2(pg.reduce((s,x)=>s+(x.valor||0),0));
  const drawPg = () => {
    $('#aPg').innerHTML = pg.map((x,k)=>`<div class="pgL"><select data-pf="${k}">${FORMAS.map(f=>`<option ${f===x.forma?'selected':''}>${f}</option>`).join('')}</select>
      <input data-pv="${k}" inputmode="decimal" value="${String((x.valor||0).toFixed(2)).replace('.',',')}">${k?`<button class="btn sec sm" data-px="${k}">✕</button>`:'<span></span>'}</div>`).join('');
    const c = conta(), rest = r2(c.falt - totPg());
    $('#aCpBox').style.display = pg.some(x => x.forma === 'Pix' && x.valor > 0) ? 'block' : 'none';
    $('#aCpTxt').textContent = cp ? '✅ comprovante anexado' : '';
    $('#aSaldo').innerHTML = rest > 0.009 ? `<span>Fica faltando</span><b style="color:var(--bad)">${brl(rest)}</b>` : rest < -0.009 ? `<span>Troco</span><b>${brl(-rest)}</b>` : `<span>Pagamento</span><b style="color:var(--ok)">quitado</b>`;
  };
  $('#aPg').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.pf!=null) pg[+t.dataset.pf].forma = t.value;
    if (t.dataset.pv!=null) { pg[+t.dataset.pv].valor = r2(num(t.value)); valorEditado = true; }
    drawPg();
  });
  $('#aPg').addEventListener('click', e => { if (e.target.dataset.px!=null){ pg.splice(+e.target.dataset.px,1); valorEditado = true; drawPg(); } });
  $('#aMais').onclick = () => { const c = conta(); pg.push({forma:'Pix', valor: Math.max(0, r2(c.falt - totPg()))}); valorEditado = true; drawPg(); };
  $('#aPix').onclick = () => {
    document.querySelectorAll('[data-pv]').forEach(el => { pg[+el.dataset.pv].valor = r2(num(el.value)); });
    const c = conta(), vPix = r2(pg.filter(x=>x.forma==='Pix').reduce((s,x)=>s+(x.valor||0),0));
    modalPix(p, vPix || c.falt).then(() => { const x = $('#pxX'); if (x) { x.textContent = 'Voltar ao acerto'; x.onclick = () => { fecharModal(); modalAcerto(p, {it, pg, tipo, valorEditado, cp}); }; } });
  };
  $('#aCp').onclick = async () => { const r = await escolherComprovante(p); if (r) { cp = r; drawPg(); } };
  $('#aNada').onclick = () => { it.forEach(i=>i.dev=0); draw(); };
  $('#aTudo').onclick = () => { it.forEach(i=>i.dev=i.qtd); draw(); };
  $('#aX').onclick = fecharModal;
  $('#aOk').onclick = () => {
    document.querySelectorAll('[data-pv]').forEach(el => { pg[+el.dataset.pv].valor = r2(num(el.value)); });
    const c = conta(), troco = Math.max(0, r2(totPg() - c.falt)), v = r2(totPg() - troco);
    const devAntes = p.itens.reduce((s,i)=>s+(i.dev||0),0);
    p.totalLevado ??= p.totalTabela;
    p.itens = it; p.tipo = tipo; p.totalTabela = c.vend; p.aReceber = c.pagar;
    if (c.devolvidas !== devAntes) p.historico.push({data:hoje(), valor:0, tipo:`Devolução: ${c.devolvidas} peça(s) · ficou ${c.ficou}`});
    const segunda = p.status === 'Não pagou';
    if (v > 0) {
      if (segunda) p.recebido2 = r2((p.recebido2||0)+v); else p.recebido = r2((p.recebido||0)+v);
      let resto = v;
      for (const x of pg) { const val = r2(Math.min(x.valor||0, resto)); if (val <= 0) continue; resto = r2(resto - val);
        p.historico.push({data:hoje(), valor:val, tipo: segunda ? 'Acerto (2ª cobrança)' : 'Acerto', forma:x.forma, por: D.cfg.vendedor, ...(x.forma === 'Pix' && cp ? {comprovante: cp} : {})}); }
    }
    p.acerto = {data: hoje(), hora: new Date().toTimeString().slice(0,5), troco};
    if (c.ficou === 0 && pagoAntes + v <= 0.009) p.status = 'Devolveu';
    else if (falta(p) <= 0.009) p.status = segunda ? 'Pago na 2ª cobrança' : 'Pago';
    else if (v > 0 && !segunda) p.status = 'Pagou parcial';
    else if (p.status === 'Devolveu') p.status = 'Pendente';
    p.alterado = new Date().toISOString(); save();
    abrirModal(`<h3>Acerto salvo</h3><p class="mut">${esc(p.cliente)} · ${esc(p.status)}${falta(p)>0?` · falta ${brl(falta(p))}`:''}</p>
      <div class="btns"><button class="btn acc full" id="mPr">Imprimir acerto para assinar</button><button class="btn full" style="background:#25d366" id="mWa">Enviar PDF pelo WhatsApp</button><button class="btn sec full" id="mX">Fechar</button></div>`);
    $('#mPr').onclick = () => imprimir(p, 'acerto');
    $('#mWa').onclick = () => enviarWhats(p, 'acerto');
    $('#mX').onclick = fecharModal;
    telaAtual==='mapa' ? renderMapa() : renderCobranca();
  };
  draw();
}

/* ---------- comprovantes de Pix (foto -> Google Drive) ---------- */
const idb = (() => {
  let dbp;
  const abrir = () => dbp ||= new Promise((ok, erro) => { const r = indexedDB.open('rotaComprovantes', 1); r.onupgradeneeded = () => r.result.createObjectStore('cp', {keyPath:'id'}); r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error); });
  const tx = async (modo, fn) => { const db = await abrir(); return new Promise((ok, erro) => { const t = db.transaction('cp', modo); const s = t.objectStore('cp'); const r = fn(s); t.oncomplete = () => ok(r && r.result); t.onerror = () => erro(t.error); }); };
  return { put: o => tx('readwrite', s => s.put(o)), get: id => tx('readonly', s => s.get(id)), all: () => tx('readonly', s => s.getAll()), del: id => tx('readwrite', s => s.delete(id)) };
})();
function escolherArquivo(){ return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = () => ok(i.files[0] || null); i.click(); }); }
async function reduzirImagem(file, max = 1100){
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, erro) => { const im = new Image(); im.onload = () => ok(im); im.onerror = erro; im.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width*k); cv.height = Math.round(img.height*k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.72);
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
    return {id, nome, url: null};
  } catch(e){ toast('Não consegui ler essa imagem.'); return null; }
}
async function verComprovante(c, voltar){
  let src = c.url ? '' : '';
  const loc = await idb.get(c.id).catch(() => null);
  if (loc) src = loc.dataUrl;
  abrirModal(`<h3>Comprovante do Pix</h3>${src ? `<img src="${src}" style="width:100%;border-radius:10px">` : c.url ? `<p><a class="btn" target="_blank" rel="noopener" href="${esc(c.url)}">Abrir no Google Drive</a></p>` : '<p class="mut">Ainda não enviado.</p>'}
    ${c.url && src ? `<p><a target="_blank" rel="noopener" href="${esc(c.url)}">Abrir no Google Drive</a></p>` : ''}
    <div class="btns"><button class="btn sec" id="cvX">Voltar</button></div>`);
  $('#cvX').onclick = () => voltar ? voltar() : fecharModal();
}
async function enviarComprovantes(){
  let lista = []; try { lista = (await idb.all()) || []; } catch(e){ return; }
  for (const c of lista) {
    if (c.url) continue;
    const j = await chamarNuvem('POST', {arquivo: {nome: c.nome, mime: 'image/jpeg', base64: c.dataUrl}});
    if (!j.ok) throw new Error(j.erro || 'erro');
    c.url = j.url; await idb.put(c);
    for (const p of D.pedidos) for (const h of p.historico) if (h.comprovante && h.comprovante.id === c.id && !h.comprovante.url) { h.comprovante.url = j.url; p.alterado = new Date().toISOString(); }
  }
  gravarLocal();
}

/* ---------- caixa do vendedor: dinheiro em mãos e depósitos ---------- */
const EM_MAOS = ['Dinheiro','Cartão de débito','Cartão de crédito'];
function caixaVendedor(v){
  let din = 0, cart = 0;
  for (const p of D.pedidos) { if (p.teste) continue; for (const h of p.historico) if (h.valor > 0 && (h.por || p.vendedor) === v) { if (h.forma === 'Dinheiro' || !h.forma) din += h.valor; else if (h.forma.startsWith('Cartão')) cart += h.valor; } }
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
      <div class="btns" style="margin-top:8px">${botoesContato(p)}${emAberto(p)?'<button class="btn ok sm" data-rec>Receber</button>':''}</div>`;
    const br = div.querySelector('[data-rec]'); if (br) br.onclick = () => { map.closePopup(); modalReceber(p); };
    div.querySelector('[data-ac]').onclick = () => { map.closePopup(); modalAcerto(p); };
    m.bindPopup(div); pts.push([p.lat,p.lng]);
  }
  if (pts.length) map.fitBounds(pts, {padding:[30,30], maxZoom:16});
  $('#mapInfo').textContent = `${comGps.length} cliente(s) no mapa` + (B.length-comGps.length ? ` · ${B.length-comGps.length} sem localização` : '');
}

/* ---------- gastos ---------- */
$('#bGasto').addEventListener('click', () => {
  const v = r2(num($('#gVal').value)); if (v <= 0) { toast('Coloque o valor do gasto.'); return; }
  D.gastos.push({id:uid(), data:$('#gData').value||hoje(), rota:D.cfg.rota, vendedor:D.cfg.vendedor, categoria:$('#gCat').value, descricao:$('#gDesc').value.trim(), valor:v, pagoPor:$('#gPor').value.trim()||D.cfg.vendedor, criado:new Date().toISOString()});
  save(); $('#gVal').value=''; $('#gDesc').value=''; toast('Gasto lançado!'); renderGastos();
});
function renderGastos(){
  $('#gData').value ||= hoje(); $('#gPor').value ||= D.cfg.vendedor;
  const l = D.gastos.filter(g => g.rota === D.cfg.rota).sort((a,b)=>b.data.localeCompare(a.data));
  const tot = l.reduce((a,g)=>a+g.valor,0);
  $('#gLista').innerHTML = `<div class="card"><div class="tot big"><span>Total de gastos · ${esc(D.cfg.rota)}</span><span>${brl(tot)}</span></div>` +
    (l.length ? l.map(g => `<div class="item"><div><b>${esc(g.categoria)}</b> <span class="mut">${fmtData(g.data)}</span><div class="mut">${esc(g.descricao)}${g.pagoPor?' · pago por '+esc(g.pagoPor):''}</div></div><div style="text-align:right">${brl(g.valor)}<br><button class="btn sec sm" data-g="${g.id}">Excluir</button></div></div>`).join('') : '<p class="empty">Nenhum gasto lançado nesta rota.</p>') + '</div>';
}
$('#gLista').addEventListener('click', e => {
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
    <label>Avisos no rodapé do pedido</label><textarea id="cAv" style="min-height:110px">${esc(D.cfg.avisos||'')}</textarea>
    <h3>Pix</h3>
    <label>Chave Pix</label><input id="cPix" value="${esc(D.cfg.pixChave||'')}">
    <div class="row"><div><label>Nome do recebedor</label><input id="cPixN" maxlength="25" value="${esc(D.cfg.pixNome||'')}"></div><div><label>Cidade</label><input id="cPixC" maxlength="15" value="${esc(D.cfg.pixCidade||'')}"></div></div>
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
  $('#cOk').onclick = () => { D.cfg.rota = $('#cR').value.trim() || 'Rota 1'; D.cfg.loja = $('#cLoja').value.trim() || 'Rota Vestuário'; D.cfg.fone = $('#cFone').value.trim(); D.cfg.avisos = $('#cAv').value.trim(); D.cfg.pixChave = $('#cPix').value.trim(); D.cfg.pixNome = $('#cPixN').value.trim(); D.cfg.pixCidade = $('#cPixC').value.trim(); save(); hdr(); fecharModal(); toast('Salvo'); renderTudo(); };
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
      if (!D.gastos.find(x => x.id === it.id)) { D.gastos.push(d); mudou++; }
    } else if (it.tipo === 'deposito') {
      const k = D.depositos.findIndex(x => x.id === it.id);
      if (k < 0) { D.depositos.push(d); mudou++; }
      else if ((d.alterado||'') > (D.depositos[k].alterado||'')) { D.depositos[k] = d; mudou++; }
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
      ...D.gastos.filter(g => !g.teste && (g.criado||'') > u).map(g => ({tipo:'gasto', id:g.id, alterado:g.criado, dados:g})),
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
    const mudou = aplicarRemoto(j2.itens || []);
    D.nuvemDesde = j2.agora;
    gravarLocal(); marcarPendentes();
    if (mudou) renderTudo();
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

/* ---------- pedido impresso (impressora térmica 58 mm) ---------- */
function numeroPedido(){
  D.seq = (D.seq||0) + 1;
  const ini = (D.cfg.vendedor||'X').trim().charAt(0).toUpperCase();
  return ini + '-' + String(D.seq).padStart(4,'0');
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
      : `<div class="av">Recebi as mercadorias acima e me comprometo a ${rev?'acertar as vendidas e devolver as não vendidas':'pagar '+brl(falta(p))} na data de retorno.</div>`}
    ${temPix() && falta(p) > 0.009 && typeof qrcode !== 'undefined' ? `<hr><div class="t">*** PAGUE COM PIX ***</div><img class="qr" src="${qrDataUrl(pixCodigo(falta(p), p.numero||p.id.slice(-6)))}"><div class="c">Valor: ${brl(falta(p))}</div><div class="c" style="font-size:9px;word-break:break-all">Chave: ${esc(D.cfg.pixChave)}</div>` : ''}
    ${D.cfg.avisos?`<hr><div class="av">${esc(D.cfg.avisos)}${D.cfg.fone?'\nTelefone '+esc(D.cfg.fone):''}</div>`:''}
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
  const conta = f('00','br.gov.bcb.pix') + f('01', D.cfg.pixChave.trim());
  const tx = (String(txid||'').replace(/[^A-Za-z0-9]/g,'').slice(0,25)) || '***';
  let s = f('00','01') + f('26',conta) + f('52','0000') + f('53','986') + (valor>0 ? f('54', valor.toFixed(2)) : '')
    + f('58','BR') + f('59', (semAcento(D.cfg.pixNome)||'RECEBEDOR').slice(0,25)) + f('60', (semAcento(D.cfg.pixCidade)||'BRASIL').slice(0,15))
    + f('62', f('05', tx)) + '6304';
  return s + crc16(s);
}
const temPix = () => !!(D.cfg.pixChave && D.cfg.pixChave.trim());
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
  const box = document.createElement('div'); box.id='pdfBox'; box.className='cup';
  box.innerHTML = viaHTML(p,'cliente',modo); document.body.appendChild(box);
  try {
    const cv = await html2canvas(box, {scale:3, backgroundColor:'#fff'});
    const larg = 58, alt = larg * cv.height / cv.width;
    const pdf = new jspdf.jsPDF({unit:'mm', format:[larg, alt]});
    pdf.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, larg, alt);
    return pdf.output('blob');
  } finally { box.remove(); }
}
async function enviarWhats(p, modo='pedido'){
  fecharModal(); toast('Gerando o PDF…');
  let blob;
  try { blob = await gerarPdf(p, modo); } catch(e){ toast('Não consegui gerar o PDF (precisa de internet na primeira vez).'); return; }
  const nPed = p.numero || p.id.slice(-6).toUpperCase();
  const nome = `${modo==='acerto'?'Acerto':'Pedido'}_${nPed.replace(/\W/g,'')}_${p.cliente.split(' ')[0]}.pdf`;
  const file = new File([blob], nome, {type:'application/pdf'});
  const texto = modo==='acerto'
    ? `Olá, ${p.cliente.split(' ')[0]}! Segue o comprovante do seu acerto (pedido ${nPed}). Obrigado!`
    : `Olá, ${p.cliente.split(' ')[0]}! Segue o seu pedido ${nPed}. Retorno para o acerto em ${fmtData(vencAtual(p))}. Obrigado pela compra!`;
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
async function imprimir(p, modo='pedido'){
  if (temPix()) { try { await carregarJs(QRLIB); } catch(e){} }
  $('#cupom').innerHTML = viaHTML(p,'empresa',modo) + viaHTML(p,'cliente',modo);
  fecharModal();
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
renderTudo(); marcarPendentes(); pegarGps(); carregarCatalogoPadrao();
if (temPix()) carregarJs(QRLIB).catch(()=>{});
if (nuvemOk()) setTimeout(() => sincNuvem(), 1200);
setInterval(() => sincNuvem(), 180000);
window.addEventListener('online', () => { marcarPendentes(); sincNuvem(); });
window.addEventListener('offline', () => marcarPendentes());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincNuvem(); });
if (!D.cfg.vendedor) setTimeout(() => toast('Escolha o vendedor e a semana lá em cima.'), 600);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
