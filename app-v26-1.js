/* Rota Vestuário – app de vendas porta a porta (funciona offline) */
(() => {
'use strict';
const KEY = 'rotaVestuario.v1';
const DESC = 0.30;            // desconto no recebimento
const PRAZO = 45;             // dias até a cobrança
const FORMAS = ['Dinheiro','Pix','Cartão de débito','Cartão de crédito'];
const STATUS = ['Pendente','Pago','Pagou parcial','Não pagou','Pago na 2ª cobrança','Perda','Devolveu'];
// Conta oficial da empresa. Fixa no código: não dá para trocar pelo app.
const CONTA = {pixChave:'01a64f4f-70c6-4b67-a006-f6e2383ada67', pixNome:'ROTA VESTUARIO', pixCidade:'BONITO', titular:'67.647.767 DENNIS RICARDO SAITO', cnpj:'67.647.767/0001-88'};
const linkIPValido = u => /^https:\/\/([a-z0-9-]+\.)*infinitepay\.(io|com\.br)\//i.test(String(u||''));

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
  D.cfg.avisosRev ??= 'As peças não vendidas devem ser devolvidas no acerto, sem uso e com etiqueta.\nPeça danificada ou não devolvida é cobrada como vendida.\nNão haverá segundo prazo.\nPagamento adiantado via Pix: enviar o comprovante para o telefone da loja.\nEm caso de viagem, deixe o dinheiro e as peças com uma pessoa de confiança para o acerto na data combinada.';
  D.cfg.pixChave = CONTA.pixChave; D.cfg.pixNome = CONTA.pixNome; D.cfg.pixCidade = CONTA.pixCidade;
  D.ipCob ||= {}; D.ipPag ||= {}; D.assin ||= {};
  D.seq ||= 0;
  if (D.cfg.vendedor && !D.cfg.vendedores.includes(D.cfg.vendedor)) D.cfg.vendedores.push(D.cfg.vendedor);
  D.semanas ||= [];
  if (!D.semanas.length) D.semanas.push({id:'s1', nome:'Semana 1', cobrar:'2027-03-08'});
  if (!D.semanas.find(s => s.id === D.cfg.semana)) D.cfg.semana = D.semanas[D.semanas.length-1].id;
}
function gravarLocal(){ try { localStorage.setItem(KEY, JSON.stringify(D)); } catch(e){ toast('Não consegui salvar no celular!'); } }
function save(){ gravarLocal(); marcarPendentes(); agendarNuvem(); }
function pendentes(){ const u = D.ultimaSync || ''; return D.pedidos.filter(p => !p.teste && (p.alterado||'') > u).length + D.gastos.filter(g => !g.teste && (g.alterado||g.criado||'') > u).length + (D.depositos||[]).filter(d => (d.alterado||'') > u).length; }
function marcarPendentes(){ const b = document.getElementById('bSync'); if (!b) return; if (typeof telaAtual !== 'undefined' && telaAtual === 'inicio') setTimeout(() => renderInicio(), 0); const n = pendentes();
  if (nuvemOk()) { b.textContent = n ? (navigator.onLine ? `☁ Enviando ${n}…` : `☁ Sem sinal (${n})`) : '☁ Em dia'; b.classList.toggle('pend', n > 0 && !navigator.onLine); }
  else { b.textContent = n ? `Sincronizar (${n})` : 'Sincronizar'; b.classList.toggle('pend', n > 0); } }
// pede ao navegador para nunca apagar os dados do app sozinho
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(()=>{});
load();

// produtos da rota: o arquivo estoque.json manda; quando a versão dele muda, o app troca o catálogo e a carga sozinho
async function carregarCatalogoPadrao(){
  try {
    const r = await fetch('estoque.json', {cache:'no-cache'}); const j = await r.json();
    if (j.versao ? j.versao === D.catalogoVersao : D.catalogo.length) return;
    D.catalogo = j.produtos || []; if (j.carga) D.carga = {...j.carga}; D.catalogoVersao = j.versao || '';
    gravarLocal(); renderTudo(); if (j.versao) toast('Produtos da rota atualizados');
  } catch(e){ /* offline: fica com o catálogo que já tem */ }
}
const prod = cod => D.catalogo.find(p => p.codigo === cod);

/* ---------- utilidades de UI ---------- */
let tT;
function toast(m){ const t = $('#toast'); t.textContent = m; t.style.display='block'; clearTimeout(tT); tT = setTimeout(()=>t.style.display='none', 2600); }
function abrirModal(html){ $('#mbox').innerHTML = html; $('#modal').classList.add('on'); }
function fecharModal(){ $('#modal').classList.remove('on'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fecharModal(); });

// rodapé da nota: um texto para pedido de uso próprio (vendidos) e outro para revenda
const avisosDe = p => String((p && p.tipo === 'revenda' ? D.cfg.avisosRev : D.cfg.avisos) || '');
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
  if (s === 'pedidos') renderMeusPedidos();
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
/* ---------- cadastro da cliente ---------- */
let fotoCli = null, contatosF = [], posCli = null;
const soDig = s => String(s||'').replace(/\D/g,'');
const mascCpf = s => { const d = soDig(s).slice(0,11); return d.replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d)/,'$1.$2').replace(/(\d{3})(\d{1,2})$/,'$1-$2'); };
const mascTel = s => { const d = soDig(s).slice(0,11); if (d.length <= 2) return d; if (d.length <= 6) return `(${d.slice(0,2)}) ${d.slice(2)}`; if (d.length <= 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`; return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`; };
const CORES = ['#c0563b','#2c7fb8','#7a5195','#2e8b57','#d17a00','#0f6e6e','#b03a6e','#5a6b2f'];
const iniciais = n => { const w = String(n||'').trim().split(/\s+/).filter(Boolean); return ((w[0]||'?')[0] + (w.length>1 ? w[w.length-1][0] : '')).toUpperCase(); };
const corNome = n => CORES[[...String(n||'')].reduce((a,c)=>a+c.charCodeAt(0),0) % CORES.length];
function avatar(nome, foto, cls=''){ return `<span class="avC ${cls}" style="--c:${corNome(nome)}">${foto?.thumb ? `<img src="${foto.thumb}" alt="">` : esc(iniciais(nome))}</span>`; }
const chaveCli = p => soDig(p.cpf) || (String(p.cliente||'').trim().toLowerCase() + '|' + soDig(p.telefone));
function clientesConhecidos(){
  const m = new Map();
  for (const p of D.pedidos.slice().sort((a,b)=>(a.criado||'').localeCompare(b.criado||''))) {
    if (!p.cliente) continue;
    const k = chaveCli(p), c = m.get(k) || {pedidos:0, aberto:0, perda:0};
    c.ult = p; c.pedidos++; if (emAberto(p)) c.aberto = r2(c.aberto + falta(p)); if (p.status === 'Perda') c.perda = r2(c.perda + falta(p));
    if (p.foto && !c.foto) c.foto = p.foto; if (p.foto) c.foto = p.foto;
    m.set(k, c);
  }
  return [...m.values()];
}
function avisoCliente(c){
  if (!c) { $('#fAviso').innerHTML = ''; return; }
  const v = c.ult.vendedor ? ` · última venda com ${esc(c.ult.vendedor)}` : '';
  $('#fAviso').innerHTML = c.perda || c.aberto
    ? `<div class="aviso bad"><b>Atenção:</b> ${c.perda ? `ficou devendo ${brl(c.perda)} (perda)` : ''}${c.perda && c.aberto ? ' e ' : ''}${c.aberto ? `tem ${brl(c.aberto)} em aberto` : ''}. ${c.pedidos} pedido(s) no sistema${v}.</div>`
    : `<div class="aviso ok">Cliente conhecida: ${c.pedidos} pedido(s), tudo pago${v}.</div>`;
}
function desenharFotoCad(){
  const nome = $('#fCli').value.trim();
  $('#fNomePrev').textContent = nome || 'Nova cliente';
  $('#fFotoImg').innerHTML = fotoCli?.thumb ? `<img src="${fotoCli.thumb}" alt="">` : (nome ? esc(iniciais(nome)) : '');
}
function desenharContatos(){
  $('#fContatos').innerHTML = contatosF.map((c,k)=>`<div class="contL"><select data-cd="${k}">${['Pessoal','Filho(a)','Marido / esposa','Mãe / pai','Irmão(ã)','Vizinho(a)','Trabalho','Outro'].map(o=>`<option ${o===c.desc?'selected':''}>${o}</option>`).join('')}</select><input data-cn="${k}" inputmode="tel" placeholder="(67) 99999-9999" value="${esc(c.numero)}"><button type="button" class="btn sec sm" data-cx="${k}">✕</button></div>`).join('');
}
$('#fContatos').addEventListener('input', e => { const k = e.target.dataset.cn; if (k == null) return; e.target.value = mascTel(e.target.value); contatosF[+k].numero = e.target.value; });
$('#fContatos').addEventListener('change', e => { const k = e.target.dataset.cd; if (k != null) contatosF[+k].desc = e.target.value; });
$('#fContatos').addEventListener('click', e => { const k = e.target.dataset.cx; if (k != null) { contatosF.splice(+k,1); desenharContatos(); } });
$('#bNovoCont').addEventListener('click', () => { contatosF.push({desc:'Filho(a)', numero:''}); desenharContatos(); });
$('#fCli').addEventListener('input', desenharFotoCad);
$('#fTel').addEventListener('input', e => { e.target.value = mascTel(e.target.value); });
$('#fCep').addEventListener('input', e => { const d = soDig(e.target.value).slice(0,8); e.target.value = d.length > 5 ? d.slice(0,5)+'-'+d.slice(5) : d; if (d.length === 8) buscarCep(); });
$('#bCep').addEventListener('click', () => buscarCep(true));
async function buscarCep(manual){
  const d = soDig($('#fCep').value); if (d.length !== 8) { if (manual) toast('CEP com 8 números'); return; }
  try { const r = await fetch(`https://viacep.com.br/ws/${d}/json/`); const j = await r.json(); if (j.erro) throw 0;
    if (j.logradouro) $('#fEnd').value = j.logradouro; if (j.bairro) $('#fBai').value = j.bairro; if (j.localidade) $('#fCid').value = `${j.localidade}/${j.uf}`; $('#fNum').focus(); }
  catch(e){ if (manual) toast('Não achei esse CEP (ou está sem internet).'); }
}
$('#fAv').addEventListener('change', e => {
  const on = e.target.checked; $('#fAvF').style.display = on ? '' : 'none';
  if (on) { if (!$('#fCpf').value.trim()) $('#fCpf').value = mascCpf('00000000000'); if (!$('#fCli').value.trim()) $('#fCli').value = 'Cliente à vista'; $('#fVenc').value = hoje(); }
  else { if (soDig($('#fCpf').value) === '00000000000') $('#fCpf').value = ''; if ($('#fCli').value === 'Cliente à vista') $('#fCli').value = ''; $('#fVenc').value = semAtual().cobrar || somaDias(hoje(), PRAZO); }
  $('#fCli').dispatchEvent(new Event('input'));
});
$('#fCpf').addEventListener('input', e => {
  e.target.value = mascCpf(e.target.value);
  const d = soDig(e.target.value);
  if (d.length !== 11 || d === '00000000000') { avisoCliente(null); return; }
  const c = clientesConhecidos().find(x => soDig(x.ult.cpf) === d);
  if (c && !$('#fCli').value.trim()) { preencherCliente(c); toast('Cliente já cadastrada: dados preenchidos'); }
  else avisoCliente(c);
});
function preencherCliente(c){
  const p = c.ult;
  $('#fCpf').value = p.cpf || ''; $('#fCli').value = p.cliente || ''; $('#fNasc').value = p.nascimento || ''; $('#fInd').value = p.indicacao || '';
  $('#fEndTipo').value = p.end?.tipo || 'Casa'; $('#fCep').value = p.end?.cep || '';
  $('#fEnd').value = p.end ? p.end.rua : (p.endereco || ''); $('#fNum').value = p.end?.num || ''; $('#fComp').value = p.end?.comp || '';
  $('#fBai').value = p.bairro || ''; if (p.cidade) $('#fCid').value = p.cidade; $('#fRef').value = p.referencia || ''; $('#fTel').value = p.telefone || '';
  contatosF = (p.contatos || []).map(x => ({...x})); fotoCli = c.foto || null;
  posCli = p.lat != null ? {lat:p.lat, lng:p.lng} : null;
  desenharContatos(); desenharFotoCad(); avisoCliente(c);
}
$('#bBuscaCli').addEventListener('click', () => {
  abrirModal(`<h3>Buscar cliente</h3><input id="bcQ" placeholder="Nome, CPF ou telefone" autocomplete="off"><div id="bcL" style="margin-top:8px"></div><div class="btns"><button class="btn sec" id="bcX">Fechar</button></div>`);
  const todos = clientesConhecidos().sort((a,b)=>a.ult.cliente.localeCompare(b.ult.cliente));
  const draw = () => {
    const q = $('#bcQ').value.trim().toLowerCase(), qd = soDig(q);
    const l = todos.filter(c => !q || c.ult.cliente.toLowerCase().includes(q) || (qd && (soDig(c.ult.cpf).includes(qd) || soDig(c.ult.telefone).includes(qd)))).slice(0,40);
    $('#bcL').innerHTML = l.length ? l.map((c,k)=>`<button class="cliBox" data-k="${todos.indexOf(c)}">${avatar(c.ult.cliente, c.foto)}<span style="flex:1"><b>${esc(c.ult.cliente)}</b><small>${esc([c.ult.cpf && 'CPF '+c.ult.cpf, c.ult.bairro, c.ult.cidade].filter(Boolean).join(' · '))}</small>${c.aberto||c.perda?`<em style="color:var(--bad)">deve ${brl(r2(c.aberto+c.perda))}</em>`:''}</span></button>`).join('') : '<p class="empty">Nenhuma cliente encontrada.</p>';
  };
  $('#bcQ').oninput = draw; draw(); $('#bcQ').focus();
  $('#bcL').onclick = e => { const b = e.target.closest('[data-k]'); if (!b) return; preencherCliente(todos[+b.dataset.k]); fecharModal(); };
  $('#bcX').onclick = fecharModal;
});
$('#fFotoBtn').addEventListener('click', () => modalFoto(fotoCli, f => { fotoCli = f; desenharFotoCad(); }, $('#fCli').value.trim() || 'cliente'));
function modalFoto(atual, aoMudar, nome, voltar){
  abrirModal(`<h3>Foto da cliente</h3>${atual?.thumb ? `<img src="${atual.thumb}" style="display:block;width:140px;height:140px;object-fit:cover;border-radius:50%;margin:6px auto">` : ''}
    <div class="btns"><button class="btn acc full" id="ftCam">📷 Tirar foto</button><button class="btn sec full" id="ftGal">🖼 Escolher da galeria</button>${atual?'<button class="btn sec full" id="ftVer">Ver foto grande</button><button class="btn bad full" id="ftDel">Remover foto</button>':''}<button class="btn sec full" id="ftX">Cancelar</button></div>`);
  const pega = async cam => { const f = await novaFoto(cam, nome); if (f) { aoMudar(f); voltar ? voltar() : fecharModal(); toast('Foto salva'); } };
  $('#ftCam').onclick = () => pega(true); $('#ftGal').onclick = () => pega(false);
  $('#ftX').onclick = () => voltar ? voltar() : fecharModal();
  if ($('#ftDel')) $('#ftDel').onclick = () => { aoMudar(null); voltar ? voltar() : fecharModal(); };
  if ($('#ftVer')) $('#ftVer').onclick = () => verImagem(atual, () => modalFoto(atual, aoMudar, nome, voltar), 'Foto da cliente');
}
async function novaFoto(camera, nome){
  const f = await escolherArquivo(camera ? 'environment' : ''); if (!f) return null;
  try {
    const thumb = await reduzirImagem(f, 160, 0.7), full = await reduzirImagem(f, 1000, 0.75);
    const id = 'ft' + uid(), arq = `${String(nome).replace(/[^\wÀ-ú ]/g,'').trim().replace(/\s+/g,'_')}_${hoje()}_${id}.jpg`;
    await idb.put({id, nome: arq, dataUrl: full, pasta: 'Fotos clientes'});
    agendarNuvem(3000);
    return {id, nome: arq, thumb, url: null};
  } catch(e){ toast('Não consegui ler essa foto.'); return null; }
}
/* ---------- áudio da explicação do pedido ---------- */
let audioPed = null, gravador = null, gravChunks = [], gravIni = 0, gravTimer = null, gravStream = null;
const fmtDur = s => `${Math.floor(s/60)}:${pad(Math.floor(s%60))}`;
function roteiroHTML(){
  const venc = $('#fVenc').value || semAtual().cobrar, rev = $('#fTipo').value === 'revenda';
  return `<ol style="margin:0;padding-left:18px">
    <li>Apresente-se: "Sou ${esc(D.cfg.vendedor || '…')}, da ${esc(D.cfg.loja)}."</li>
    <li>As peças ficam com a senhora agora e o acerto é no dia <b>${fmtData(venc)}</b>.</li>
    <li>${rev ? 'Revenda: do que a senhora vender, fica com <b>30% de comissão</b>. O que não vender, devolve no acerto.' : 'Pagando no dia do acerto, a senhora tem <b>30% de desconto</b> sobre o preço da tabela.'}</li>
    <li>${rev ? 'No dia do acerto, devolve as peças que não vender.' : 'É compra para uso próprio: <b>não tem devolução</b> das peças.'}</li>
    <li>Pagamento em dinheiro ou Pix (o QR Code vem no pedido). Não trabalhamos com cheque nem boleto.</li>
    <li>Não tem segundo prazo. Se for viajar, deixe o dinheiro e as peças com alguém de confiança.</li>
    <li>Pergunte: "A senhora entendeu e concorda?" e espere ela responder.</li></ol>`;
}
$('#bRoteiro').addEventListener('click', () => { const r = $('#roteiro'), on = r.style.display === 'none'; r.innerHTML = on ? roteiroHTML() : ''; r.style.display = on ? 'block' : 'none'; });
async function desenharAudio(){
  const el = $('#audArea'); if (!el) return;
  if (gravador) el.innerHTML = `<button type="button" class="gravBtn on" id="bGrav"><i></i> Parar gravação · <span id="gravT">${fmtDur((Date.now()-gravIni)/1000)}</span></button>`;
  else if (audioPed) {
    let src = ''; try { const r = await idb.get(audioPed.id); src = r?.dataUrl || ''; } catch(e){}
    el.innerHTML = `<div class="audOk">${src ? `<audio controls preload="metadata" src="${src}"></audio>` : ''}<span class="mut">${fmtDur(audioPed.dur)}</span><button type="button" class="btn sec sm" id="bAudDel" aria-label="Apagar áudio">✕</button></div>
      <button type="button" class="btn sec sm" id="bGrav" style="margin-top:8px">🎙 Gravar de novo</button>`;
  } else el.innerHTML = `<button type="button" class="gravBtn" id="bGrav"><i></i> Gravar áudio</button>`;
  $('#bGrav').onclick = () => gravador ? pararGravacao() : iniciarGravacao();
  if ($('#bAudDel')) $('#bAudDel').onclick = () => { idb.del(audioPed.id).catch(()=>{}); audioPed = null; desenharAudio(); };
}
async function iniciarGravacao(){
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast('Este celular não deixa gravar pelo app.'); return; }
  try { gravStream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}}); }
  catch(e){ toast('Libere o microfone para o app nas configurações do celular.'); return; }
  const tipos = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'];
  const mime = tipos.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
  gravChunks = [];
  try { gravador = new MediaRecorder(gravStream, mime ? {mimeType: mime, audioBitsPerSecond: 32000} : {}); }
  catch(e){ gravador = new MediaRecorder(gravStream); }
  gravador.ondataavailable = e => { if (e.data && e.data.size) gravChunks.push(e.data); };
  gravador.onstop = salvarGravacao;
  gravador.start(1000); gravIni = Date.now();
  gravTimer = setInterval(() => { const t = $('#gravT'); if (t) t.textContent = fmtDur((Date.now()-gravIni)/1000); if (Date.now() - gravIni > 600000) pararGravacao(); }, 500);
  desenharAudio();
}
function pararGravacao(){ if (!gravador) return; clearInterval(gravTimer); try { gravador.stop(); } catch(e){ salvarGravacao(); } gravStream?.getTracks().forEach(t => t.stop()); }
async function salvarGravacao(){
  const mime = ((gravador && gravador.mimeType) || gravChunks[0]?.type || 'audio/webm').split(';')[0];
  const dur = Math.max(1, Math.round((Date.now()-gravIni)/1000)); gravador = null;
  const blob = new Blob(gravChunks, {type: mime}); gravChunks = [];
  if (!blob.size) { toast('Não gravou nada. Tente de novo.'); desenharAudio(); return; }
  const dataUrl = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
  if (audioPed) idb.del(audioPed.id).catch(()=>{});
  const id = 'au' + uid(), ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
  try { await idb.put({id, nome: `audio_${hoje()}_${id}.${ext}`, dataUrl, mime, pasta: 'Audios pedidos', rascunho: true}); }
  catch(e){ toast('Não consegui guardar o áudio no celular.'); desenharAudio(); return; }
  audioPed = {id, dur, mime, ext, url: null};
  toast('Áudio gravado'); desenharAudio();
}
async function playerAudio(a, alvo){
  const el = $(alvo); if (!el) return;
  let src = ''; try { const r = await idb.get(a.id); src = r?.dataUrl || ''; } catch(e){}
  el.innerHTML = src ? `<audio controls preload="metadata" src="${src}" style="width:100%"></audio>${a.url ? `<a class="mut" target="_blank" rel="noopener" href="${esc(a.url)}">abrir no Google Drive</a>` : ''}`
    : a.url ? `<a class="btn sec sm" target="_blank" rel="noopener" href="${esc(a.url)}">▶ Ouvir no Google Drive</a>` : '<span class="mut">O áudio está no celular de quem gravou e ainda não subiu para a nuvem.</span>';
}

function limparPedido(){
  ['#fCli','#fCpf','#fNasc','#fInd','#fCep','#fEnd','#fNum','#fComp','#fTel','#fBai','#fRef','#fObs','#fEnt'].forEach(s => $(s).value='');
  $('#fEndTipo').value = 'Casa'; fotoCli = null; contatosF = []; posCli = null; audioPed = null; desenharAudio(); $('#roteiro').style.display = 'none';
  desenharContatos(); desenharFotoCad(); avisoCliente(null);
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
  if (gravador) { toast('Pare a gravação do áudio antes de salvar.'); return; }
  const salvar = (local) => {
    const tot = r2(carrinho.reduce((a,i)=>a+i.qtd*i.preco,0));
    const ent = r2(num($('#fEnt').value));
    const rua = $('#fEnd').value.trim(), nEnd = $('#fNum').value.trim(), comp = $('#fComp').value.trim();
    const p = {
      id: uid(), criado: new Date().toISOString(), hora: new Date().toTimeString().slice(0,5), data: hoje(), rota: D.cfg.rota, vendedor: D.cfg.vendedor, semana: D.cfg.semana, semanaNome: semAtual().nome,
      numero: numeroPedido(), cliente: cli, cpf: $('#fCpf').value.trim(), nascimento: $('#fNasc').value, indicacao: $('#fInd').value.trim(),
      telefone: $('#fTel').value.trim(), contatos: contatosF.filter(c => soDig(c.numero)).map(c => ({...c})),
      cidade: $('#fCid').value.trim(), bairro: $('#fBai').value.trim(),
      endereco: [rua, nEnd].filter(Boolean).join(', ') + (comp ? ' - ' + comp : ''), referencia: $('#fRef').value.trim(),
      end: {tipo: $('#fEndTipo').value, cep: $('#fCep').value.trim(), rua, num: nEnd, comp},
      foto: fotoCli ? {...fotoCli} : null,
      audio: audioPed ? {...audioPed} : null,
      lat: local?.lat ?? null, lng: local?.lng ?? null, precisaoGps: local?.prec ?? null,
      itens: carrinho.map(i => ({...i})), totalTabela: tot, aReceber: r2(tot*(1-DESC)),
      entrada: ent, vencimento: $('#fVenc').value || semAtual().cobrar,
      tipo: $('#fTipo').value || 'uso',
      status: 'Pendente', recebido: ent, venc2: '', recebido2: 0, obs: $('#fObs').value.trim(),
      historico: ent ? [{data: hoje(), valor: ent, tipo: 'Entrada', forma: 'Dinheiro', por: D.cfg.vendedor}] : [], alterado: new Date().toISOString()
    };
    if (p.foto && !p.foto.url) { const nm = `${cli.replace(/[^\wÀ-ú ]/g,'').trim().replace(/\s+/g,'_')}_${soDig(p.cpf) || 'sem-cpf'}_${p.foto.id}.jpg`; p.foto.nome = nm; idb.get(p.foto.id).then(r => { if (r && !r.url) { r.nome = nm; return idb.put(r); } }).catch(()=>{}); }
    if (p.audio) { const nm = `Pedido_${p.numero.replace(/\W/g,'')}_${cli.replace(/[^\wÀ-ú ]/g,'').trim().replace(/\s+/g,'_')}_${p.audio.id}.${p.audio.ext}`; p.audio.nome = nm; idb.get(p.audio.id).then(r => { if (r) { r.nome = nm; r.rascunho = false; return idb.put(r); } }).then(() => agendarNuvem(3000)).catch(()=>{}); }
    if ($('#fAv').checked) { const f = $('#fAvF').value; p.avista = true; p.vencimento = hoje(); p.recebido = p.aReceber; p.entrada = p.aReceber; p.status = 'Pago';
      p.historico = [{data: hoje(), valor: p.aReceber, tipo: 'À vista', forma: f, por: D.cfg.vendedor}]; p.acerto = {data: hoje(), hora: p.hora, troco: 0}; }
    D.pedidos.push(p); save();
    $('#fAv').checked = false; $('#fAvF').style.display = 'none';
    const cid = $('#fCid').value; limparPedido(); $('#fCid').value = cid;  // mantém a cidade
    verNota(p, 'pedido', true);
  };
  if (!pos && posCli) { salvar(posCli); return; }
  if (!pos) {
    abrirModal(`<h3>Salvar sem localização?</h3><p>O GPS ainda não pegou a posição. Sem ela a cliente não aparece no mapa.</p><div class="btns"><button class="btn sec" id="mT">Tentar GPS de novo</button><button class="btn acc" id="mS">Salvar assim mesmo</button></div>`);
    $('#mT').onclick = () => { fecharModal(); pegarGps(); };
    $('#mS').onclick = () => { fecharModal(); salvar(null); };
  } else salvar(pos);
});


/* ---------- meus pedidos (aba do vendedor) ---------- */
let lpW = 'sem';
function renderMeusPedidos(){
  const q = (($('#lpQ').value)||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(), qd = soDig($('#lpQ').value);
  const meu = p => !D.cfg.vendedor || p.vendedor === D.cfg.vendedor;
  const l = D.pedidos.filter(p => meu(p) && (lpW === 'todos' || p.semana === D.cfg.semana)
    && (!q || [p.numero,p.cliente,p.cidade,p.bairro].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(q) || (qd.length >= 3 && (soDig(p.cpf).includes(qd) || soDig(p.telefone).includes(qd)))))
    .sort((a,b) => String(b.criado||b.data).localeCompare(String(a.criado||a.data)));
  const tot = r2(l.reduce((s,p)=>s+(p.totalTabela||0),0)), pc = l.reduce((s,p)=>s+p.itens.reduce((a,i)=>a+i.qtd,0),0);
  $('#lpStat').innerHTML = `<div class="kpi"><span>Pedidos</span><b>${l.length}</b></div><div class="kpi"><span>Peças</span><b>${pc}</b></div><div class="kpi"><span>Vendido</span><b>${brl(tot)}</b></div><div class="kpi"><span>À vista</span><b>${l.filter(p=>p.avista).length}</b></div>`;
  const COR = {'Pendente':['#e0a800','#fff8e1'], 'Pagou parcial':['#2d6cdf','#eaf1fd'], 'Pago':['#1f8a4c','#e8f4ec'], 'Pago na 2ª cobrança':['#1f8a4c','#e8f4ec'], 'Não pagou':['#c0392b','#fdecea'], 'Perda':['#555','#eee'], 'Devolveu':['#8e44ad','#f3eafa']};
  const ini = n => String(n||'?').trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
  const dias = {}; l.forEach(p => (dias[p.data] ||= []).push(p));
  $('#lpLista').innerHTML = l.length ? Object.keys(dias).sort().reverse().map(dt => `<div style="font-weight:700;color:var(--mut);margin:14px 4px 6px;font-size:13px;text-transform:uppercase">${dt === hoje() ? 'Hoje' : fmtData(dt)} · ${dias[dt].length} pedido${dias[dt].length>1?'s':''}</div>` + dias[dt].map(p => { const [c, bg] = COR[p.status] || ['#888','#f4f4f4'], pc = p.itens.reduce((a,i)=>a+i.qtd,0);
    return `<div data-id="${esc(p.id)}" style="cursor:pointer;display:flex;gap:12px;align-items:center;background:${bg};border-left:6px solid ${c};border-radius:14px;padding:12px;margin-bottom:10px;box-shadow:0 1px 2px rgba(0,0,0,.06)">
      <div style="flex:none;width:44px;height:44px;border-radius:50%;background:${c};color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800">${esc(ini(p.cliente))}</div>
      <div style="flex:1;min-width:0"><div style="font-weight:800;font-size:16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.cliente)}</div>
        <div class="mut" style="font-size:13px">Nº ${esc(p.numero||'')} · ${pc} peça${pc>1?'s':''}${p.hora?' · '+esc(p.hora):''}</div>
        <div style="margin-top:4px"><span style="background:${c};color:#fff;border-radius:99px;padding:2px 9px;font-size:12px;font-weight:700">${esc(p.status)}</span>${p.avista?' <span style="background:#1f8a4c;color:#fff;border-radius:99px;padding:2px 9px;font-size:12px;font-weight:700">À vista</span>':''}${p.tipo==='revenda'?' <span style="background:#6c5ce7;color:#fff;border-radius:99px;padding:2px 9px;font-size:12px;font-weight:700">Revenda</span>':''}</div></div>
      <div style="text-align:right;flex:none"><div style="font-weight:800;font-size:17px">${brl(p.aReceber)}</div>${falta(p)>0.009&&falta(p)<p.aReceber-0.009?`<div class="mut" style="font-size:12px">falta ${brl(falta(p))}</div>`:''}<div style="color:#2d6cdf;font-size:13px;font-weight:700;margin-top:4px">✏️ Editar</div></div></div>`; }).join('')).join('')
    : '<div class="card"><p class="mut">Nenhum pedido ' + (lpW === 'sem' ? 'nesta semana.' : 'encontrado.') + '</p></div>';
}
$('#lpQ').addEventListener('input', renderMeusPedidos);
$('#lpSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; lpW = b.dataset.w; $('#lpSeg').querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); renderMeusPedidos(); });
$('#lpLista').addEventListener('click', e => { const it = e.target.closest('[data-id]'); if (it) editarPedido(D.pedidos.find(p => p.id === it.dataset.id)); });

function editarPedido(p){
  if (!p) return;
  let its = p.itens.map(i => ({...i}));
  const campo = (id, rot, v, t='text') => `<label for="${id}">${rot}</label><input id="${id}" type="${t}" value="${esc(v||'')}">`;
  const pago = r2((p.recebido||0)+(p.recebido2||0));
  abrirModal(`<h3>Editar pedido ${esc(p.numero||'')}</h3>
    ${p.contrato && D.assin && D.assin[p.contrato.token] ? '<p class="mut" style="color:var(--bad)">O contrato deste pedido já foi assinado. A edição muda o pedido, mas não o contrato assinado.</p>' : ''}
    ${campo('eCli','Nome',p.cliente)}${campo('eCpf','CPF',p.cpf)}${campo('eTel','Telefone',p.telefone)}
    <div class="g2"><div>${campo('eCid','Cidade',p.cidade)}</div><div>${campo('eBai','Bairro',p.bairro)}</div></div>
    ${campo('eEnd','Endereço',p.endereco)}${campo('eRef','Referência',p.referencia)}
    <div class="g2"><div>${campo('eVenc','Data da cobrança',p.vencimento,'date')}</div><div><label for="eTipo">Tipo</label><select id="eTipo"><option value="uso" ${p.tipo!=='revenda'?'selected':''}>Uso próprio</option><option value="revenda" ${p.tipo==='revenda'?'selected':''}>Revenda</option></select></div></div>
    <h4 style="margin:14px 0 4px">Produtos</h4><div id="eIts"></div>
    <input id="eBusca" placeholder="+ Adicionar produto (buscar)"><div class="results" id="eRes"></div>
    <div class="tot"><span>Total tabela</span><b id="eTot"></b></div><div class="tot"><span>Valor a pagar (−30%)</span><b id="ePag"></b></div>
    ${pago ? `<p class="mut">Já pago: ${brl(pago)}</p>` : ''}
    ${campo('eObs','Observação',p.obs)}
    <div class="btns"><button class="btn sec" id="eX">Cancelar</button><button class="btn acc" id="eOk">Salvar alterações</button></div>`);
  const desenha = () => {
    $('#eIts').innerHTML = its.map((i,k) => `<div class="item"><div><b>${esc(i.nome)}</b><div class="mut">${esc(i.codigo||'')}</div></div><div style="display:flex;gap:6px;align-items:center">
      <input data-q="${k}" inputmode="numeric" value="${i.qtd}" style="width:52px;text-align:center"> × <input data-p="${k}" inputmode="decimal" value="${String(i.preco).replace('.',',')}" style="width:82px"><button class="btn sec sm" data-r="${k}">🗑</button></div></div>`).join('') || '<p class="mut">Sem produtos.</p>';
    const t = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0)); $('#eTot').textContent = brl(t); $('#ePag').textContent = brl(r2(t*(1-DESC)));
  };
  desenha();
  $('#eIts').oninput = e => { const q = e.target.dataset.q, pr = e.target.dataset.p;
    if (q != null) its[+q].qtd = Math.max(0, parseInt(e.target.value) || 0); if (pr != null) its[+pr].preco = num(e.target.value);
    const t = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0)); $('#eTot').textContent = brl(t); $('#ePag').textContent = brl(r2(t*(1-DESC))); };
  $('#eIts').onclick = e => { const r = e.target.closest('[data-r]'); if (r) { its.splice(+r.dataset.r, 1); desenha(); } };
  $('#eBusca').oninput = e => { const q = e.target.value.toLowerCase().trim();
    $('#eRes').innerHTML = q ? D.catalogo.filter(c => c.nome.toLowerCase().includes(q) || c.codigo.toLowerCase().includes(q)).slice(0,8).map(c => `<div data-c="${esc(c.codigo)}"><span>${esc(c.nome)}</span><b>${brl(c.preco)}</b></div>`).join('') : ''; };
  $('#eRes').onclick = e => { const d = e.target.closest('[data-c]'); if (!d) return; const c = D.catalogo.find(x => x.codigo === d.dataset.c);
    const j = its.find(i => i.codigo === c.codigo); if (j) j.qtd++; else its.push({codigo:c.codigo, nome:c.nome, qtd:1, preco:c.preco});
    $('#eBusca').value = ''; $('#eRes').innerHTML = ''; desenha(); };
  $('#eX').onclick = fecharModal;
  $('#eOk').onclick = () => {
    its = its.filter(i => i.qtd > 0);
    if (!$('#eCli').value.trim()) { toast('Coloque o nome da cliente.'); return; }
    if (!its.length) { toast('O pedido precisa de pelo menos um produto.'); return; }
    if (its.some(i => !i.preco)) { toast('Tem produto sem preço.'); return; }
    Object.assign(p, {cliente: $('#eCli').value.trim(), cpf: $('#eCpf').value.trim(), telefone: $('#eTel').value.trim(), cidade: $('#eCid').value.trim(), bairro: $('#eBai').value.trim(),
      endereco: $('#eEnd').value.trim(), referencia: $('#eRef').value.trim(), vencimento: $('#eVenc').value || p.vencimento, tipo: $('#eTipo').value, obs: $('#eObs').value.trim()});
    p.itens = its.map(i => ({...i, dev: Math.min(i.dev||0, i.qtd)}));
    p.totalTabela = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0)); p.aReceber = r2(p.totalTabela*(1-DESC));
    if (p.avista && falta(p) > 0.009) p.status = 'Pagou parcial';
    recalcStatus(p); p.alterado = new Date().toISOString(); save(); fecharModal(); renderMeusPedidos(); toast('Pedido atualizado');
  };
}

/* ---------- fechamento do pedido: nota impressa + PDF e contrato no WhatsApp ---------- */
function modalFechamento(p, feito = {}){
  const ok = k => feito[k] ? ' ✓' : '';
  abrirModal(`<div class="mH">✅ Pedido ${esc(p.numero||'')} salvo<button id="fcX">×</button></div>
    <b>${esc(p.cliente)}</b><div class="mut">A receber ${brl(p.aReceber)} no acerto de ${fmtData(p.vencimento)}</div>
    <div class="btns" style="flex-direction:column">
      <button class="btn sec full" id="fcVer">👁 Ver pedido</button>
      <button class="btn acc full" id="fcPr" style="min-height:56px">🖨 Imprimir nota (2 vias)${ok('pr')}</button>
      <button class="btn full" id="fcTudo" style="min-height:56px;background:#25d366">📲 Enviar nota em PDF + contrato no WhatsApp${ok('tudo')}</button>
      <div class="row"><button class="btn sec" id="fcPdf">Só o PDF${ok('pdf')}</button><button class="btn sec" id="fcCt">Só o contrato${ok('ct')}</button></div>
      <button class="btn sec full" id="fcFim">Concluir</button></div>`);
  const volta = k => () => modalFechamento(p, {...feito, [k]: 1});
  $('#fcX').onclick = $('#fcFim').onclick = fecharModal;
  $('#fcVer').onclick = () => { verNota(p); $('#nvX').onclick = () => { $('#notaV').classList.remove('on'); modalFechamento(p, feito); }; };
  $('#fcPr').onclick = () => imprimir(p, 'pedido', volta('pr'));
  $('#fcPdf').onclick = () => enviarWhats(p).then(volta('pdf'));
  $('#fcCt').onclick = () => enviarContrato(p);
  $('#fcTudo').onclick = () => enviarTudo(p, volta('tudo'));
}
function enviarTudo(p, fim){
  if (!nuvemOk() || !navigator.onLine) { toast('Sem nuvem/internet: vou mandar só o PDF.'); enviarWhats(p).then(fim); return; }
  enviarContrato(p, async link => {
    abrirModal('<h3>Preparando…</h3><p class="mut">Gerando a nota em PDF.</p>');
    let blob; try { blob = await gerarPdf(p, 'pedido'); } catch(e){ toast('Não consegui gerar o PDF (precisa de internet).'); fecharModal(); return; }
    const extra = link ? `\n\nPara assinar o termo do pedido, toque no link e assine com o dedo:\n${link}` : '';
    abrirModal(`<h3>Tudo pronto</h3><p class="mut">Nota em PDF${link ? ' e link do contrato' : ''} para ${esc(p.cliente)}${p.telefone ? ' (' + esc(p.telefone) + ')' : ''}. No WhatsApp, escolha a conversa dela.</p>
      <div class="btns"><button class="btn full" style="background:#25d366;min-height:56px" id="tdOk">📲 Abrir WhatsApp</button><button class="btn sec full" id="tdX">Cancelar</button></div>`);
    $('#tdX').onclick = fecharModal;
    $('#tdOk').onclick = async () => { fecharModal(); await compartilharPdf(p, 'pedido', blob, extra); if (fim) fim(); };
  });
}

/* ---------- cobrança ---------- */
const falta = p => r2(Math.max(0, p.aReceber - (p.recebido||0) - (p.recebido2||0)));
const vencAtual = p => (p.status === 'Não pagou' && p.venc2) ? p.venc2 : p.vencimento;
const emAberto = p => ['Pendente','Pagou parcial','Não pagou'].includes(p.status);
let filtroCob = 'abertos';
const FILTROS = [['abertos','Em aberto'],['atrasados','Atrasados'],['hoje','Hoje'],['segunda','2ª cobrança'],['pagos','Pagos'],['perdas','Perdas'],['todos','Todos']];
$('#cFil').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; filtroCob = b.dataset.f; renderCobranca(); });
$('#cBusca').placeholder = 'Buscar: nº do pedido, nome, CPF ou telefone';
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
function badge(p){
  const h = hoje();
  if (emAberto(p)) { if (p.status === 'Não pagou') return '<span class="bdg late">2ª cobrança</span>'; return vencAtual(p) < h ? '<span class="bdg late">Atrasado</span>' : '<span class="bdg">Falta cobrar</span>'; }
  if (p.status === 'Perda') return '<span class="bdg late">Perda</span>';
  if (p.status === 'Devolveu') return '<span class="bdg gray">Devolveu</span>';
  return '<span class="bdg ok">Pago</span>';
}
const pecas = p => p.itens.reduce((a,i)=>a+i.qtd-(i.dev||0),0);
const vendidoP = p => r2(p.itens.reduce((s,i)=>s+(i.qtd-(i.dev||0))*i.preco,0));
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
  if (q) {} // buscando: procura em todos os pedidos, pagos ou não
  else if (filtroCob==='abertos') l = l.filter(emAberto);
  if (filtroCob==='atrasados') l = l.filter(p => emAberto(p) && vencAtual(p) < h);
  if (filtroCob==='hoje') l = l.filter(p => emAberto(p) && vencAtual(p) === h);
  if (filtroCob==='segunda') l = l.filter(p => p.status === 'Não pagou');
  if (filtroCob==='pagos') l = l.filter(p => ['Pago','Pago na 2ª cobrança'].includes(p.status));
  if (filtroCob==='perdas') l = l.filter(p => p.status === 'Perda');
  if (q) { const qd = soDig(q), sa = x => String(x||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase(), qs = sa(q);
    l = l.filter(p => sa([p.cliente,p.cidade,p.bairro,p.endereco,p.numero].join(' ')).includes(qs) || (qd && soDig(p.numero) && +soDig(p.numero) === +qd) || (qd.length > 3 && (soDig(p.cpf)+' '+soDig(p.telefone)).includes(qd))); }
  l.sort((a,b) => vencAtual(a).localeCompare(vencAtual(b)) || (a.cidade||'').localeCompare(b.cidade||'') || (a.bairro||'').localeCompare(b.bairro||''));
  $('#cLista').innerHTML = l.length ? l.map(p => {
    const v = vencAtual(p), cls = emAberto(p) ? (v < h ? 'late' : v === h ? 'today' : '') : '';
    const deve = emAberto(p) || p.status === 'Perda';
    return `<div class="acCard ${cls}" data-id="${p.id}">
      ${avatar(p.cliente, p.foto)}
      <div class="mid"><div class="nm">${esc(p.cliente)}${p.tipo==='revenda'?'<span class="tag">Revenda</span>':''}</div>
        <div class="mut">Pedido ${esc(p.numero||'')} · ${pecas(p)} peça(s)${p.vendedor?' · '+esc(p.vendedor):''}</div>
        <div class="mut">Vendido <b>${brl(vendidoP(p))}</b> · ${deve ? 'cobrar '+fmtData(v) : esc([p.bairro,p.cidade].filter(Boolean).join(', '))}</div></div>
      <div class="rt"><div class="sv ${deve?'':'ok'}">${brl(deve ? falta(p) : (p.recebido||0)+(p.recebido2||0))}</div>${badge(p)}</div>
      <button class="acMenu" data-a="menu" aria-label="Mais opções">⋮</button></div>`;
  }).join('') : '<p class="empty">Nenhuma cliente nesse filtro.</p>';
}
$('#cLista').addEventListener('click', e => {
  const c = e.target.closest('[data-id]'); if (!c) return;
  const p = D.pedidos.find(x => x.id === c.dataset.id); if (!p) return;
  if (e.target.closest('[data-a="menu"]')) menuAcerto(p); else telaAcerto(p);
});
function menuAcerto(p){
  const n = waNum(p.telefone);
  abrirModal(`<h3>${esc(p.cliente)}</h3><div class="btns" style="flex-direction:column">
    <button class="btn full" data-m="abrir">Abrir acerto</button>
    ${emAberto(p)?'<button class="btn ok full" data-m="pagar">Lançar pagamento</button><button class="btn bad full" data-m="nao">Não pagou / remarcar</button>':''}
    <button class="btn sec full" data-m="ver">👁 Ver pedido</button>
    <button class="btn sec full" data-m="ped">Imprimir pedido (abertura)</button>
    <button class="btn sec full" data-m="ac">Imprimir acerto</button>
    <button class="btn full" style="background:#25d366" data-m="wap">📲 Reenviar pedido em PDF</button>
    ${n?`<a class="btn full" style="background:#25d366" target="_blank" rel="noopener" href="${esc(waLink(p))}">WhatsApp</a>`:''}
    ${p.lat!=null?`<a class="btn sec full" target="_blank" rel="noopener" href="${mapsLink(p)}">Abrir no Google Maps</a><a class="btn sec full" target="_blank" rel="noopener" href="${wazeLink(p)}">Abrir no Waze</a>`:''}
    <button class="btn sec full" data-m="det">Status / excluir pedido</button>
    <button class="btn sec full" data-m="x">Cancelar</button></div>`);
  $('#mbox').onclick = e => { const m = e.target.dataset.m; if (!m) return; $('#mbox').onclick = null;
    if (m==='abrir') { fecharModal(); telaAcerto(p); } if (m==='pagar') { fecharModal(); telaAcerto(p); modalPagamento(p); }
    if (m==='nao') modalNaoPagou(p); if (m==='ped') imprimir(p); if (m==='ac') imprimir(p,'acerto'); if (m==='wap') enviarWhats(p,'pedido'); if (m==='ver') verNota(p); if (m==='det') modalDetalhe(p); if (m==='x') fecharModal(); };
}
function waNum(t){ let n = soDig(t); if (!n) return ''; if (!(n.startsWith('55') && n.length >= 12)) n = '55' + n; return n; }
function modalNaoPagou(p){
  abrirModal(`<h3>${esc(p.cliente)} não pagou</h3>
    <p class="mut">Marque a data da 2ª cobrança. Se não for voltar, marque como perda.</p>
    <label>Data da 2ª cobrança</label><input id="mD" type="date" value="${p.venc2 || somaDias(hoje(), 30)}">
    <div class="btns"><button class="btn acc" id="m2">Agendar 2ª cobrança</button><button class="btn bad" id="mP">Marcar como perda</button><button class="btn sec" id="mX">Cancelar</button></div>`);
  const fim = () => { p.alterado = new Date().toISOString(); save(); fecharModal(); redesenhar(p); };
  $('#mX').onclick = fecharModal;
  $('#m2').onclick = () => { p.status='Não pagou'; p.venc2=$('#mD').value; p.historico.push({data:hoje(),valor:0,tipo:'Não pagou → 2ª cobrança '+fmtData(p.venc2)}); fim(); };
  $('#mP').onclick = () => { p.status='Perda'; p.historico.push({data:hoje(),valor:0,tipo:'Perda'}); fim(); };
}
function modalDetalhe(p){
  abrirModal(`<h3>${esc(p.cliente)} · pedido ${esc(p.numero||'')}</h3>
    <p class="mut">Venda em ${fmtData(p.data)} · ${esc(p.rota)} · ${esc(p.vendedor)}</p>
    <label>Mudar status manualmente</label>
    <select id="mSt">${STATUS.map(s=>`<option ${s===p.status?'selected':''}>${s}</option>`).join('')}</select>
    <div class="btns"><button class="btn" id="mOk">Salvar</button><button class="btn sec" id="mX">Fechar</button><button class="btn bad sm" id="mDel">Excluir pedido</button></div>`);
  $('#mX').onclick = fecharModal;
  $('#mOk').onclick = () => { p.status = $('#mSt').value; p.alterado=new Date().toISOString(); save(); fecharModal(); redesenhar(p); };
  $('#mDel').onclick = () => {
    abrirModal(`<h3>Excluir o pedido de ${esc(p.cliente)}?</h3><p>Isso não pode ser desfeito. Se a cliente devolveu, use a devolução no acerto.</p><div class="btns"><button class="btn bad" id="mS">Excluir</button><button class="btn sec" id="mN">Cancelar</button></div>`);
    $('#mN').onclick = fecharModal;
    $('#mS').onclick = () => { D.pedidos = D.pedidos.filter(x=>x.id!==p.id); (D.excluidos ||= []).push(p.id); save(); fecharModal(); if (pgAtual === p) fecharPagina(); else renderCobranca(); toast('Pedido excluído'); };
  };
}

/* ---------- tela Detalhes do acerto ---------- */
let pgAtual = null, miniMap = null;
function abrirPagina(){ if (!$('#page').classList.contains('on')) history.pushState({pg:1}, ''); $('#page').classList.add('on'); }
function fecharPagina(deHistorico){
  if (miniMap) { miniMap.remove(); miniMap = null; }
  $('#page').classList.remove('on'); $('#page').innerHTML = ''; pgAtual = null;
  if (!deHistorico && history.state && history.state.pg) history.back();
  if (telaAtual === 'mapa') renderMapa(); else if (telaAtual === 'inicio') renderInicio(); else renderCobranca();
}
window.addEventListener('popstate', () => { if ($('#notaV') && $('#notaV').classList.contains('on')) { $('#notaV').classList.remove('on'); if (pgAtual) history.pushState({pg:1}, ''); return; } if ($('#modal').classList.contains('on')) { fecharModal(); if (pgAtual) history.pushState({pg:1}, ''); return; } if (pgAtual) fecharPagina(true); });
function redesenhar(p){ if (pgAtual === p) telaAcerto(p); else if (telaAtual === 'mapa') renderMapa(); else renderCobranca(); }
function recalcStatus(p){
  const pago = (p.recebido||0) + (p.recebido2||0);
  const seg = p.status === 'Não pagou' || p.status === 'Pago na 2ª cobrança' || (p.recebido2||0) > 0;
  if (pecas(p) === 0 && pago <= 0.009) p.status = 'Devolveu';
  else if (falta(p) <= 0.009) p.status = seg ? 'Pago na 2ª cobrança' : 'Pago';
  else if (p.status === 'Perda' || p.status === 'Não pagou') {}
  else p.status = pago > 0 ? 'Pagou parcial' : 'Pendente';
}
function marcarAcerto(p, troco){ p.acerto = {...(p.acerto||{}), data: hoje(), hora: new Date().toTimeString().slice(0,5), troco: troco ?? (p.acerto?.troco || 0)}; }
const ICF = {Dinheiro:'💵', Pix:'▦', 'Cartão de débito':'💳', 'Cartão de crédito':'💳'};
function telaAcerto(p){
  const scroll = pgAtual === p ? $('#page').scrollTop : 0;
  if (miniMap) { miniMap.remove(); miniMap = null; }
  pgAtual = p;
  const rev = p.tipo === 'revenda', vend = vendidoP(p), pago = r2((p.recebido||0)+(p.recebido2||0));
  const levou = p.itens.reduce((s,i)=>s+i.qtd,0), dev = p.itens.reduce((s,i)=>s+(i.dev||0),0);
  const pgs = p.historico.map((h,k)=>({h,k})).filter(x=>x.h.valor>0);
  $('#page').innerHTML = `<div class="pgH"><button id="pgV" aria-label="Voltar">‹</button><h2><u>Detalhes do acerto</u></h2><button class="ok" id="pgOk" aria-label="Concluir">✓</button></div>
  <div class="pgB">
    <button class="cliBox" id="pgCli">${avatar(p.cliente, p.foto)}<span style="flex:1"><b>${esc(p.cliente)}</b><small>${esc(p.cpf || p.telefone || '')}</small><em>Toque para endereço e contatos</em></span><span class="go">›</span></button>
    <div class="card">
      <div class="g2"><div><div class="k">Pedido ${esc(p.numero||'')}</div><b>${fmtData(p.data)}</b></div><div><div class="k">${p.venc2?'2ª cobrança':'Acerto'}</div><b>${fmtData(p.acerto?.data || vencAtual(p))}</b></div>
      <div><div class="k">Vendido</div><div class="vv">${brl(vend)}</div></div><div><div class="k">Saldo</div><div class="vv ${falta(p)>0.009?'bad':'ok'}">${brl(falta(p))}</div></div></div>
      <div style="margin-top:8px">${badge(p)} <span class="mut">${esc(p.status)}${p.vendedor?' · '+esc(p.vendedor):''}</span></div>
      <div class="seg" id="pgTipo"><button data-t="uso" class="${rev?'':'on'}">Uso próprio</button><button data-t="revenda" class="${rev?'on':''}">Revenda</button></div>
    </div>
    <div class="card">
      <div class="secT">⭐ ${rev?'Comissão':'Desconto'} <span class="bdg ${rev?'ok':''}" style="margin-left:auto">${rev?'Dinheiro':'Desconto'}</span></div>
      <div class="mut">${rev?'Comissão da revendedora':'Desconto de uso próprio'} · 30% sobre o valor vendido</div>
      <div class="tot"><span>${rev?'Comissão (desc. do saldo)':'Desconto'}</span><b>${brl(r2(vend - p.aReceber))}</b></div>
      <div class="tot"><span>Valor a pagar</span><b>${brl(p.aReceber)}</b></div>
      ${pago?`<div class="tot"><span>Já pago</span><b>${brl(pago)}</b></div>`:''}
    </div>
    <button class="lnk" id="pgDev"><span class="avC" style="--c:#8a6fd1;width:40px;height:40px">↩</span><span><b>Devolução</b><small>${dev ? `${dev} de ${levou} peça(s) devolvida(s)` : `Nenhum produto devolvido · levou ${levou} peça(s)`}</small></span><span class="go">›</span></button>
    <div class="card">
      <div class="secT">💰 Pagamentos ${pgs.length?`<span class="mut">${pgs.length}</span>`:''}${falta(p)>0.009?'<button class="plus" id="pgAdd" aria-label="Lançar pagamento">+</button>':''}</div>
      ${pgs.length ? pgs.map(({h,k})=>`<div class="pgItem"><span style="font-size:20px">${ICF[h.forma]||'💵'}</span><span><b>${esc(h.forma||'Dinheiro')}</b> <span class="mut">${fmtData(h.data)}${h.por?' · '+esc(h.por):''}</span>${h.verificado?`<br><span class="chipBtn" style="background:#e3f2e8;color:var(--ok)">🔒 confirmado InfinitePay${h.parcelas>1?' · '+h.parcelas+'x':''}</span>${h.comprovante?.url?` <a class="mut" target="_blank" rel="noopener" href="${esc(h.comprovante.url)}">recibo</a>`:''}`:h.forma==='Pix'?`<br>${h.comprovante?`<a href="#" class="chipBtn" style="background:#e3f2e8;color:var(--ok)" data-vc="${k}">✓ Comprovante</a>`:`<a href="#" class="chipBtn" data-ac="${k}">📎 Anexar comprovante</a>`}`:''}</span><b>${brl(h.valor)}</b>${h.verificado||h.via?'':`<button class="btn sm" data-ep="${k}" style="margin-left:8px;background:#2d6cdf">✏️ Editar</button>`}</div>`).join('') : '<p class="mut" style="margin:6px 0">Nenhum pagamento ainda.</p>'}
      ${Object.values(D.ipCob).filter(c => c.pedidoId === p.id && !D.ipPag[c.order_nsu]).map(c => `<div class="pgItem"><span style="font-size:20px">💠</span><span><b>InfinitePay</b> <span class="mut">aguardando pagamento</span></span><button class="btn sec sm" data-ipc="${esc(c.order_nsu)}">${brl(c.valor)} ›</button></div>`).join('')}
      ${falta(p)>0.009?'<div class="btns"><button class="btn ok full" id="pgAdd2">Lançar pagamento</button></div>':''}
      ${pgs.some(x => !x.h.verificado && !x.h.via) ? '<div class="btns"><button class="btn full" id="pgEdit" style="background:#2d6cdf">✏️ Corrigir pagamento (forma ou valor)</button></div>' : ''}
    </div>
    <div class="card">
      <div class="secT">📍 Localização</div>
      <div class="mut" style="margin-bottom:6px">${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' · ') || 'sem endereço')}${p.referencia?'<br>Ref.: '+esc(p.referencia):''}</div>
      ${p.lat!=null?'<div class="miniMap" id="aMap"></div>':''}
      <div class="btns">${botoesContato(p)}</div>
    </div>
    ${cardContrato(p)}
    ${p.audio ? `<div class="card"><div class="secT">🎙 Áudio da explicação <span class="mut" style="margin-left:auto">${fmtDur(p.audio.dur||0)}</span></div><div id="aAud" class="mut">carregando…</div></div>` : ''}
    <div class="card"><div class="secT">📝 Observação</div><textarea id="pgObs" placeholder="Anotação sobre este pedido…">${esc(p.obs||'')}</textarea></div>
    <div class="btns">
      <button class="btn acc" id="pgPrA">Imprimir acerto</button><button class="btn" style="background:#25d366" id="pgWaA">PDF do acerto no WhatsApp</button>
      <button class="btn sec" id="pgVer">👁 Ver pedido</button><button class="btn sec" id="pgPr">Imprimir pedido</button><button class="btn" style="background:#25d366" id="pgWaP">📲 Reenviar pedido em PDF</button>
      ${emAberto(p)?'<button class="btn bad" id="pgNao">Não pagou / remarcar</button>':''}
      <button class="btn sec" id="pgMais">Status / excluir</button>
    </div>
  </div>`;
  abrirPagina(); $('#page').scrollTop = scroll;
  $('#pgV').onclick = () => fecharPagina();
  $('#pgOk').onclick = () => concluirAcerto(p);
  $('#pgCli').onclick = () => modalCliente(p);
  $('#pgTipo').onclick = e => { const t = e.target.dataset.t; if (!t || t === p.tipo) return; p.tipo = t; p.alterado = new Date().toISOString(); save(); telaAcerto(p); };
  $('#pgDev').onclick = () => modalDevolucao(p); if (!rev && !dev) $('#pgDev').style.display = 'none';  // uso próprio não tem devolução
  [$('#pgAdd'), $('#pgAdd2')].forEach(b => b && (b.onclick = () => modalPagamento(p)));
