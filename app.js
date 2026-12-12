/* Rota Vestuário – app de vendas porta a porta (funciona offline) */
(() => {
'use strict';
const KEY = 'rotaVestuario.v1';
const DESC = 0.30;            // desconto no recebimento
const PRAZO = 45;             // dias até a cobrança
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
  D.cfg ||= {vendedor:'',rota:'Rota 1'}; D.carga ||= {}; D.pedidos ||= []; D.gastos ||= []; D.catalogo ||= [];
  D.cfg.vendedores ||= ['Hugo','Fernando','Dennis'];
  D.cfg.loja ||= 'Rota Vestuário';
  D.seq ||= 0;
  if (D.cfg.vendedor && !D.cfg.vendedores.includes(D.cfg.vendedor)) D.cfg.vendedores.push(D.cfg.vendedor);
  D.semanas ||= [];
  if (!D.semanas.length) D.semanas.push({id:'s1', nome:'Semana 1', cobrar:'2027-03-08'});
  if (!D.semanas.find(s => s.id === D.cfg.semana)) D.cfg.semana = D.semanas[D.semanas.length-1].id;
}
function save(){ try { localStorage.setItem(KEY, JSON.stringify(D)); } catch(e){ toast('Não consegui salvar no celular!'); } marcarPendentes(); }
function pendentes(){ const u = D.ultimaSync || ''; return D.pedidos.filter(p => !p.teste && (p.alterado||'') > u).length + D.gastos.filter(g => !g.teste && (g.criado||'') > u).length; }
function marcarPendentes(){ const b = document.getElementById('bSync'); if (!b) return; const n = pendentes(); b.textContent = n ? `Sincronizar (${n})` : 'Sincronizar'; b.classList.toggle('pend', n > 0); }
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
    if (sem) { sem.nome = nome; sem.cobrar = cobrar; }
    else { const s = {id: uid(), nome, cobrar}; D.semanas.push(s); D.cfg.semana = s.id; }
    save(); fecharModal(); $('#fVenc').value = semAtual().cobrar; renderTudo();
  };
}

/* ---------- navegação ---------- */
let telaAtual = 'pedido';
$('#nav').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  irPara(b.dataset.s);
});
function irPara(s){
  telaAtual = s;
  document.querySelectorAll('#nav button').forEach(x => x.classList.toggle('on', x.dataset.s === s));
  document.querySelectorAll('main section').forEach(x => x.classList.toggle('on', x.id === 's-'+s));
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
  for (const p of D.pedidos) if (p.rota === D.cfg.rota && p.status !== 'Devolveu') for (const i of p.itens) if (i.codigo === cod) q += i.qtd;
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
  ['#fCli','#fCpf','#fTel','#fBai','#fEnd','#fRef','#fObs','#fEnt'].forEach(s => $(s).value='');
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
      id: uid(), criado: new Date().toISOString(), data: hoje(), rota: D.cfg.rota, vendedor: D.cfg.vendedor, semana: D.cfg.semana, semanaNome: semAtual().nome,
      numero: numeroPedido(), cliente: cli, cpf: $('#fCpf').value.trim(), telefone: $('#fTel').value.trim(), cidade: $('#fCid').value.trim(), bairro: $('#fBai').value.trim(),
      endereco: $('#fEnd').value.trim(), referencia: $('#fRef').value.trim(),
      lat: pos?.lat ?? null, lng: pos?.lng ?? null, precisaoGps: pos?.prec ?? null,
      itens: carrinho.map(i => ({...i})), totalTabela: tot, aReceber: r2(tot*(1-DESC)),
      entrada: ent, vencimento: $('#fVenc').value || semAtual().cobrar,
      status: 'Pendente', recebido: ent, venc2: '', recebido2: 0, obs: $('#fObs').value.trim(),
      historico: ent ? [{data: hoje(), valor: ent, tipo: 'Entrada'}] : [], alterado: new Date().toISOString()
    };
    D.pedidos.push(p); save();
    const cid = $('#fCid').value; limparPedido(); $('#fCid').value = cid;  // mantém a cidade
    abrirModal(`<h3>Pedido ${esc(p.numero)} salvo!</h3><p class="mut">${esc(p.cliente)} · a receber ${brl(p.aReceber)} em ${fmtData(p.vencimento)}</p>
      <div class="btns"><button class="btn acc full" id="mPr">Imprimir pedido para assinar</button><button class="btn sec full" id="mX">Fechar</button></div>`);
    $('#mPr').onclick = () => imprimir(p);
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
        <div><h4>${esc(p.cliente)}</h4><div class="mut">${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' · ') || 'sem endereço')}</div><div class="mut">${esc(p.vendedor||'')}${p.semana?' · '+esc(nomeSem(p.semana)||p.semanaNome||''):''}</div></div>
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
  const b = e.target.closest('button[data-a]'); if (!b) return;
  const p = D.pedidos.find(x => x.id === b.closest('[data-id]').dataset.id); if (!p) return;
  if (b.dataset.a === 'receber') modalReceber(p);
  if (b.dataset.a === 'naopagou') modalNaoPagou(p);
  if (b.dataset.a === 'detalhe') modalDetalhe(p);
});
function modalReceber(p){
  abrirModal(`<h3>Receber de ${esc(p.cliente)}</h3>
    <p class="mut">Total com desconto ${brl(p.aReceber)} · já pago ${brl((p.recebido||0)+(p.recebido2||0))}</p>
    <label>Valor recebido agora (R$)</label><input id="mV" inputmode="decimal" value="${String(falta(p).toFixed(2)).replace('.',',')}">
    <div class="btns"><button class="btn ok" id="mOk">Confirmar</button><button class="btn sec" id="mX">Cancelar</button></div>`);
  $('#mX').onclick = fecharModal;
  $('#mOk').onclick = () => {
    const v = r2(num($('#mV').value)); if (v <= 0) { toast('Valor inválido'); return; }
    const segunda = p.status === 'Não pagou';
    if (segunda) p.recebido2 = r2((p.recebido2||0)+v); else p.recebido = r2((p.recebido||0)+v);
    p.historico.push({data: hoje(), valor: v, tipo: segunda ? '2ª cobrança' : 'Cobrança'});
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
    ${p.itens.map(i=>`<div class="tot"><span>${i.qtd}× ${esc(i.nome)}</span><span>${brl(i.qtd*i.preco)}</span></div>`).join('')}
    <div class="tot big"><span>A receber (−30%)</span><span>${brl(p.aReceber)}</span></div>
    ${p.historico.length?'<h3>Histórico</h3>'+p.historico.map(h=>`<div class="tot"><span>${fmtData(h.data)} · ${esc(h.tipo)}</span><span>${h.valor?brl(h.valor):''}</span></div>`).join(''):''}
    ${p.obs?`<p>${esc(p.obs)}</p>`:''}
    <div class="btns">${botoesContato(p)}<button class="btn acc sm" id="mPr">Imprimir pedido</button></div>
    <label>Mudar status manualmente</label>
    <select id="mSt">${STATUS.map(s=>`<option ${s===p.status?'selected':''}>${s}</option>`).join('')}</select>
    <div class="btns"><button class="btn" id="mOk">Salvar</button><button class="btn sec" id="mX">Fechar</button><button class="btn bad sm" id="mDel">Excluir pedido</button></div>`);
  $('#mX').onclick = fecharModal;
  $('#mPr').onclick = () => imprimir(p);
  $('#mOk').onclick = () => { p.status = $('#mSt').value; p.alterado=new Date().toISOString(); save(); fecharModal(); renderCobranca(); };
  $('#mDel').onclick = () => {
    abrirModal(`<h3>Excluir o pedido de ${esc(p.cliente)}?</h3><p>Isso não pode ser desfeito. Se a cliente devolveu, use o status "Devolveu".</p><div class="btns"><button class="btn bad" id="mS">Excluir</button><button class="btn sec" id="mN">Cancelar</button></div>`);
    $('#mN').onclick = fecharModal;
    $('#mS').onclick = () => { D.pedidos = D.pedidos.filter(x=>x.id!==p.id); (D.excluidos ||= []).push(p.id); save(); fecharModal(); renderCobranca(); toast('Pedido excluído'); };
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
    div.innerHTML = `<b style="font-size:15px">${esc(p.cliente)}</b><div class="mut">${esc([p.endereco,p.bairro].filter(Boolean).join(' · '))}</div>
      <div style="margin:4px 0"><span class="pill p-${esc(p.status)}">${esc(p.status)}</span> ${emAberto(p)?'falta <b>'+brl(falta(p))+'</b>':''}</div>
      <div class="mut">cobrar ${fmtData(vencAtual(p))} · ${esc(p.vendedor||'')}</div>
      <div class="btns" style="margin-top:8px">${botoesContato(p)}${emAberto(p)?'<button class="btn ok sm" data-rec>Receber</button>':''}</div>`;
    const br = div.querySelector('[data-rec]'); if (br) br.onclick = () => { map.closePopup(); modalReceber(p); };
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
    <h3>Sincronização</h3>
    <p class="mut">Última: ${D.ultimaSync ? new Date(D.ultimaSync).toLocaleString('pt-BR') : 'nunca'}</p>
    <div class="btns"><button class="btn acc" id="cSync">Sincronizar agora</button></div>`);
  $('#cOk').onclick = () => { D.cfg.rota = $('#cR').value.trim() || 'Rota 1'; D.cfg.loja = $('#cLoja').value.trim() || 'Rota Vestuário'; D.cfg.fone = $('#cFone').value.trim(); save(); hdr(); fecharModal(); toast('Salvo'); renderTudo(); };
  $('#cImp').onclick = () => $('#fileIn').click();
  $('#cNovaSem').onclick = () => modalSemana();
  $('#cTeste').onclick = () => { criarTeste(); fecharModal(); irPara('cobranca'); };
  $('#cTesteX').onclick = () => { const n = D.pedidos.filter(p=>p.teste).length; D.pedidos = D.pedidos.filter(p=>!p.teste); D.gastos = D.gastos.filter(g=>!g.teste); save(); fecharModal(); renderTudo(); toast(n+' pedidos de teste apagados'); };
  document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => modalSemana(D.semanas.find(s => s.id === b.dataset.ed)));
  $('#cSync').onclick = () => { fecharModal(); sincronizar(); };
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
$('#bSync').addEventListener('click', sincronizar);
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

/* ---------- pedido impresso (impressora térmica 58 mm) ---------- */
function numeroPedido(){
  D.seq = (D.seq||0) + 1;
  const ini = (D.cfg.vendedor||'X').trim().charAt(0).toUpperCase();
  return ini + '-' + String(D.seq).padStart(4,'0');
}
function viaHTML(p, via){
  const L = (a,b,cls='') => `<div class="l ${cls}"><span>${a}</span><span>${b}</span></div>`;
  const pago = (p.recebido||0)+(p.recebido2||0);
  return `<div class="via">
    <h1>${esc(D.cfg.loja||'Rota Vestuário')}</h1>
    ${D.cfg.fone?`<div class="c">${esc(D.cfg.fone)}</div>`:''}
    <div class="c b">PEDIDO ${esc(p.numero || p.id.slice(-6).toUpperCase())}</div>
    <div class="c">${fmtData(p.data)} · ${esc(p.vendedor||'')}</div>
    <hr>
    <div class="b">${esc(p.cliente)}</div>
    ${p.cpf?`<div>CPF: ${esc(p.cpf)}</div>`:''}
    ${p.telefone?`<div>Tel: ${esc(p.telefone)}</div>`:''}
    <div>${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(', '))}</div>
    ${p.referencia?`<div>Ref: ${esc(p.referencia)}</div>`:''}
    <hr>
    ${p.itens.map(i=>`<div>${i.qtd}x ${esc(i.nome)}</div>${L(`&nbsp;&nbsp;${i.qtd} x ${brl(i.preco)}`, brl(i.qtd*i.preco))}`).join('')}
    <hr>
    ${L('Total', brl(p.totalTabela))}
    ${L('Desc. 30% no pgto', '-'+brl(r2(p.totalTabela-p.aReceber)))}
    ${L('A PAGAR', brl(p.aReceber), 'big')}
    ${pago?L('Já pago', brl(pago)):''}
    ${pago?L('Falta', brl(falta(p)), 'b'):''}
    <div class="c b" style="margin-top:4px">COBRANÇA: ${fmtData(vencAtual(p))}</div>
    <hr>
    <div style="font-size:10px">Recebi as mercadorias acima em perfeito estado e me comprometo a pagar ${brl(falta(p))} na data da cobrança. O desconto de 30% vale para pagamento na data combinada.</div>
    ${via==='empresa'?`<div class="ass">Assinatura da cliente</div>`:`<div class="ass">Assinatura do vendedor</div>`}
    <div class="c" style="margin-top:4px">— via ${via==='empresa'?'da loja':'da cliente'} —</div>
  </div>`;
}
function imprimir(p){
  $('#cupom').innerHTML = viaHTML(p,'empresa') + viaHTML(p,'cliente');
  fecharModal();
  setTimeout(() => window.print(), 150);
}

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
$('#fVenc').value = semAtual().cobrar || somaDias(hoje(), PRAZO);
$('#gData').value = hoje();
renderTudo(); marcarPendentes(); pegarGps(); carregarCatalogoPadrao();
if (!D.cfg.vendedor) setTimeout(() => toast('Escolha o vendedor e a semana lá em cima.'), 600);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
