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
$('#fCpf').addEventListener('input', e => {
  e.target.value = mascCpf(e.target.value);
  const d = soDig(e.target.value);
  if (d.length !== 11) { avisoCliente(null); return; }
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
    D.pedidos.push(p); save();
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
      ${pgs.length ? pgs.map(({h,k})=>`<div class="pgItem"><span style="font-size:20px">${ICF[h.forma]||'💵'}</span><span><b>${esc(h.forma||'Dinheiro')}</b> <span class="mut">${fmtData(h.data)}${h.por?' · '+esc(h.por):''}</span>${h.verificado?`<br><span class="chipBtn" style="background:#e3f2e8;color:var(--ok)">🔒 confirmado InfinitePay${h.parcelas>1?' · '+h.parcelas+'x':''}</span>${h.comprovante?.url?` <a class="mut" target="_blank" rel="noopener" href="${esc(h.comprovante.url)}">recibo</a>`:''}`:h.forma==='Pix'?`<br>${h.comprovante?`<a href="#" class="chipBtn" style="background:#e3f2e8;color:var(--ok)" data-vc="${k}">✓ Comprovante</a>`:`<a href="#" class="chipBtn" data-ac="${k}">📎 Anexar comprovante</a>`}`:''}</span><b>${brl(h.valor)}</b></div>`).join('') : '<p class="mut" style="margin:6px 0">Nenhum pagamento ainda.</p>'}
      ${Object.values(D.ipCob).filter(c => c.pedidoId === p.id && !D.ipPag[c.order_nsu]).map(c => `<div class="pgItem"><span style="font-size:20px">💠</span><span><b>InfinitePay</b> <span class="mut">aguardando pagamento</span></span><button class="btn sec sm" data-ipc="${esc(c.order_nsu)}">${brl(c.valor)} ›</button></div>`).join('')}
      ${falta(p)>0.009?'<div class="btns"><button class="btn ok full" id="pgAdd2">Lançar pagamento</button></div>':''}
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
  document.querySelectorAll('#page [data-vc]').forEach(el => el.onclick = ev => { ev.preventDefault(); verComprovante(p.historico[+el.dataset.vc].comprovante, fecharModal); });
  document.querySelectorAll('#page [data-ac]').forEach(el => el.onclick = async ev => { ev.preventDefault(); const r = await escolherComprovante(p); if (r) { p.historico[+el.dataset.ac].comprovante = r; p.alterado = new Date().toISOString(); save(); telaAcerto(p); } });
  $('#pgObs').onchange = e => { p.obs = e.target.value.trim(); p.alterado = new Date().toISOString(); save(); };
  $('#pgPrA').onclick = () => imprimir(p, 'acerto'); $('#pgWaA').onclick = () => enviarWhats(p, 'acerto'); $('#pgPr').onclick = () => imprimir(p); $('#pgVer').onclick = () => verNota(p); $('#pgWaP').onclick = () => enviarWhats(p, 'pedido');
  if ($('#pgNao')) $('#pgNao').onclick = () => modalNaoPagou(p);
  $('#pgMais').onclick = () => modalDetalhe(p);
  if (p.audio) playerAudio(p.audio, '#aAud');
  if ($('#ctEnv')) $('#ctEnv').onclick = () => enviarContrato(p);
  if ($('#ctVer')) $('#ctVer').onclick = () => verContrato(p);
  document.querySelectorAll('#page [data-ipc]').forEach(b => b.onclick = () => modalCobrancaIP(p, D.ipCob[b.dataset.ipc]));
  if (p.lat != null && typeof L !== 'undefined') setTimeout(() => {
    if (pgAtual !== p || !$('#aMap')) return;
    miniMap = L.map('aMap', {zoomControl:false, attributionControl:false}).setView([p.lat,p.lng], 16);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19}).addTo(miniMap);
    L.marker([p.lat,p.lng], {icon: L.divIcon({className:'', iconSize:null, iconAnchor:[0,0], html:`<div class="balao" style="--c:${corPedido(p)}">${esc(p.cliente.split(/\s+/).slice(0,2).join(' '))}</div>`})}).addTo(miniMap);
  }, 30);
}
function concluirAcerto(p){
  marcarAcerto(p); recalcStatus(p); p.alterado = new Date().toISOString(); save();
  abrirModal(`<h3>Acerto salvo</h3><p class="mut">${esc(p.cliente)} · ${esc(p.status)}${falta(p)>0.009?` · falta ${brl(falta(p))}`:' · quitado'}</p>
    <div class="btns"><button class="btn acc full" id="mPr">Imprimir acerto para assinar</button><button class="btn full" style="background:#25d366" id="mWa">Enviar PDF pelo WhatsApp</button><button class="btn sec full" id="mX">Fechar</button></div>`);
  $('#mPr').onclick = () => imprimir(p, 'acerto');
  $('#mWa').onclick = () => enviarWhats(p, 'acerto');
  $('#mX').onclick = () => { fecharModal(); fecharPagina(); };
}
function modalCliente(p){
  const cts = [{desc:'WhatsApp da cliente', numero:p.telefone}, ...(p.contatos||[])].filter(c => soDig(c.numero));
  const msg = `Olá! Aqui é ${D.cfg.vendedor || p.vendedor || ''}, da venda das roupas e enxoval.`;
  abrirModal(`<h3>Dados da cliente</h3>
    <div style="display:flex;gap:12px;align-items:center"><button class="fotoCli" id="dcFoto" style="width:76px;height:76px;margin:0"><span>${p.foto?.thumb?`<img src="${p.foto.thumb}" alt="">`:esc(iniciais(p.cliente))}</span><i style="width:28px;height:28px;font-size:13px">📷</i></button>
      <div><b style="font-size:17px">${esc(p.cliente)}</b><div class="mut">${p.cpf?'CPF '+esc(p.cpf):'sem CPF'}${p.nascimento?' · nasc. '+fmtData(p.nascimento):''}</div>${p.indicacao?`<div class="mut">Indicação: ${esc(p.indicacao)}</div>`:''}</div></div>
    <h3>Endereço</h3>
    <div class="card" style="background:#f8f6f1"><b>${esc(p.end?.tipo || 'Endereço')}</b><div class="mut">${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' · ') || 'sem endereço')}${p.end?.cep?' · CEP '+esc(p.end.cep):''}${p.referencia?'<br>Ref.: '+esc(p.referencia):''}</div>
      ${p.lat!=null?`<div class="btns"><a class="btn sec sm" target="_blank" rel="noopener" href="${mapsLink(p)}">➤ Mapa</a><a class="btn sec sm" target="_blank" rel="noopener" href="${wazeLink(p)}">Waze</a></div>`:''}</div>
    <h3>Contatos (${cts.length})</h3>
    ${cts.length ? cts.map(c=>`<div class="pgItem" style="grid-template-columns:1fr auto"><span><b>${esc(c.desc)}</b><br><span class="mut">${esc(c.numero)}</span></span><a class="btn sm" style="background:#25d366" target="_blank" rel="noopener" href="https://wa.me/${waNum(c.numero)}?text=${encodeURIComponent(msg)}">WhatsApp</a></div>`).join('') : '<p class="mut">Nenhum telefone cadastrado.</p>'}
    <div class="btns"><button class="btn sec full" id="dcX">Fechar</button></div>`);
  $('#dcX').onclick = fecharModal;
  $('#dcFoto').onclick = () => modalFoto(p.foto, f => {
    // a foto vale para todos os pedidos dessa cliente
    const k = chaveCli(p), agora = new Date().toISOString();
    for (const x of D.pedidos) if (chaveCli(x) === k) { x.foto = f ? {...f} : null; x.alterado = agora; }
    save(); telaAcerto(p);
  }, p.cliente, () => modalCliente(p));
}
function verImagem(f, voltar, titulo){ verComprovante(f, voltar, titulo); }
function modalDevolucao(p){
  const it = p.itens.map(i => ({...i, dev: i.dev||0}));
  const pago = r2((p.recebido||0)+(p.recebido2||0));
  abrirModal(`<div class="mH">↩ Produtos para devolução<button id="dvX">×</button></div>
    <div id="dvI"></div>
    <div class="btns"><button class="btn sec sm" id="dvN">Não devolveu nada</button><button class="btn sec sm" id="dvT">Devolveu tudo</button></div>
    <div id="dvR" style="margin-top:10px"></div>
    <div class="btns"><button class="btn ok full" id="dvOk">Salvar devolução</button></div>`);
  const draw = () => {
    $('#dvI').innerHTML = it.map((i,k)=>`<div class="acI"><div><b>${esc(i.nome)}</b><div class="mut">${esc(i.codigo)} · levou ${i.qtd} · ${brl(i.preco)} cada</div></div>
      <div><div class="qty"><button data-dm="${k}">−</button><input data-dq="${k}" value="${i.dev}" inputmode="numeric"><button data-dp="${k}">+</button></div><div class="dv">devolveu</div></div></div>`).join('');
    const vend = r2(it.reduce((s,i)=>s+(i.qtd-i.dev)*i.preco,0)), pagar = r2(vend*(1-DESC));
    $('#dvR').innerHTML = `<div class="tot"><span>Ficou com ${it.reduce((s,i)=>s+i.qtd-i.dev,0)} peça(s)</span><b>${brl(vend)}</b></div>
      <div class="tot big"><span>Novo valor a pagar</span><span>${brl(pagar)}</span></div>
      ${pago>pagar+0.009?`<p class="mut" style="color:var(--bad)">Ela já pagou ${brl(r2(pago-pagar))} a mais: devolver em dinheiro.</p>`:''}`;
  };
  $('#dvI').onclick = e => { const t = e.target;
    if (t.dataset.dm!=null){ const i=it[+t.dataset.dm]; i.dev=Math.max(0,i.dev-1); draw(); }
    if (t.dataset.dp!=null){ const i=it[+t.dataset.dp]; i.dev=Math.min(i.qtd,i.dev+1); draw(); } };
  $('#dvI').onchange = e => { if (e.target.dataset.dq==null) return; const i=it[+e.target.dataset.dq]; i.dev=Math.min(i.qtd,Math.max(0,parseInt(e.target.value)||0)); draw(); };
  $('#dvN').onclick = () => { it.forEach(i=>i.dev=0); draw(); };
  $('#dvT').onclick = () => { it.forEach(i=>i.dev=i.qtd); draw(); };
  $('#dvX').onclick = fecharModal;
  $('#dvOk').onclick = () => {
    const antes = p.itens.reduce((s,i)=>s+(i.dev||0),0), depois = it.reduce((s,i)=>s+i.dev,0);
    p.totalLevado ??= r2(p.itens.reduce((s,i)=>s+i.qtd*i.preco,0));
    p.itens = it; p.totalTabela = vendidoP(p); p.aReceber = r2(p.totalTabela*(1-DESC));
    if (antes !== depois) p.historico.push({data:hoje(), valor:0, tipo:`Devolução: ${depois} peça(s) · ficou ${pecas(p)}`});
    marcarAcerto(p); recalcStatus(p); p.alterado = new Date().toISOString(); save(); fecharModal(); telaAcerto(p); toast('Devolução salva');
  };
  draw();
}
function modalPagamento(p, st){
  const saldo = falta(p);
  if (saldo <= 0.009) { toast('Esse pedido já está quitado.'); return; }
  let aberto = st?.aberto || 'Dinheiro', cp = st?.cp || null;
  const v0 = st?.valor ?? saldo, fmt = v => String(r2(v).toFixed(2)).replace('.',',');
  abrirModal(`<div class="mH">💳 Lançar pagamento<button id="lpX">×</button></div>
    <b>${esc(p.cliente)}</b><div class="mut">Saldo sugerido: ${brl(saldo)}</div>
    <div class="opt" data-o="Dinheiro"><button><span class="ic">💵</span><span><b>Dinheiro</b><small>Recebido na hora, em mãos</small></span></button>
      <div class="bd"><label>Valor recebido (R$)</label><input id="lpVD" inputmode="decimal" value="${fmt(v0)}"><div class="tot" id="lpTroco"></div><button class="btn ok full" data-ok="Dinheiro">Confirmar dinheiro</button></div></div>
    <div class="opt" data-o="IP"><button><span class="ic">💳</span><span><b>Cartão de crédito · até 12x</b><small>Pela InfinitePay. Confirma sozinho quando o pagamento passar</small></span></button>
      <div class="bd"><label>Valor a cobrar (R$)</label><input id="lpVI" inputmode="decimal" value="${fmt(v0)}"><div class="mut">No parcelado, os juros são pagos pela cliente.</div><button class="btn ok full" id="lpIP" style="margin-top:10px">Gerar cobrança no cartão</button></div></div>
    <div class="opt" data-o="Pix"><button><span class="ic">▦</span><span><b>Pix</b><small>Cai na conta da empresa (InfinitePay)</small></span></button>
      <div class="bd"><label>Valor do Pix (R$)</label><input id="lpVP" inputmode="decimal" value="${fmt(v0)}">
        <button class="btn ok full" id="lpPixAuto" style="margin-top:10px">Gerar Pix com confirmação automática</button>
        <div class="mut" style="margin-top:12px">Sem internet ou se preferir, use a chave Pix direto e anexe o comprovante:</div>
        <div class="btns"><button class="btn sec sm" id="lpQr">▦ QR da chave Pix</button><button class="btn sec sm" id="lpCp">📎 ${cp?'✅ Comprovante anexado':'Anexar comprovante'}</button></div>
        <div class="btns"><button class="btn sec full" data-ok="Pix">Confirmar Pix (chave direta)</button></div></div></div>`);
  const abrir = o => { aberto = o; document.querySelectorAll('#mbox .opt').forEach(x => x.classList.toggle('on', x.dataset.o === o)); };
  document.querySelectorAll('#mbox .opt>button').forEach(b => b.onclick = () => abrir(b.parentElement.dataset.o));
  abrir(aberto);
  const troco = () => { const v = r2(num($('#lpVD').value)); $('#lpTroco').innerHTML = v > saldo + 0.009 ? `<span>Troco</span><b>${brl(r2(v - saldo))}</b>` : v < saldo - 0.009 && v > 0 ? `<span>Fica faltando</span><b style="color:var(--bad)">${brl(r2(saldo - v))}</b>` : ''; };
  $('#lpVD').oninput = troco; troco();
  $('#lpX').onclick = fecharModal;
  $('#lpQr').onclick = () => { const v = r2(num($('#lpVP').value)); modalPix(p, v).then(() => { const x = $('#pxX'); if (x) { x.textContent = 'Voltar ao pagamento'; x.onclick = () => modalPagamento(p, {aberto:'Pix', cp, valor:v}); } }); };
  $('#lpCp').onclick = async () => { const r = await escolherComprovante(p); if (r) { cp = r; $('#lpCp').textContent = '📎 ✅ Comprovante anexado'; } };
  const gerarIP = async (v, b, rotulo) => {
    if (v < 1) { toast('Valor mínimo R$ 1,00'); return; }
    if (v > saldo + 0.009) { toast('Valor maior que o saldo.'); return; }
    if (!nuvemOk()) { toast('Ligue a sincronização da nuvem (⚙) para usar a InfinitePay.'); return; }
    if (!navigator.onLine) { toast('Precisa de internet para gerar a cobrança.'); return; }
    b.disabled = true; b.textContent = 'Gerando…';
    try {
      const j = await chamarNuvem('POST', {vendedor: D.cfg.vendedor, cobrarIP: {pedidoId: p.id, numero: p.numero, cliente: p.cliente, valor: v}});
      if (!j.ok) throw new Error(j.erro || 'erro');
      if (!linkIPValido(j.cobranca?.url)) throw new Error('Link bloqueado: não é da InfinitePay.');
      D.ipCob[j.cobranca.order_nsu] = j.cobranca; gravarLocal();
      modalCobrancaIP(p, j.cobranca);
    } catch(e){ b.disabled = false; b.textContent = rotulo; toast(String(e.message) === 'senha' ? 'Senha da nuvem errada.' : String(e.message || 'Não consegui gerar.')); }
  };
  $('#lpIP').onclick = () => gerarIP(r2(num($('#lpVI').value)), $('#lpIP'), 'Gerar cobrança no cartão');
  $('#lpPixAuto').onclick = () => gerarIP(r2(num($('#lpVP').value)), $('#lpPixAuto'), 'Gerar Pix com confirmação automática');
  document.querySelectorAll('#mbox [data-ok]').forEach(b => b.onclick = () => {
    const o = b.dataset.ok;
    const forma = o;
    let v = r2(num($(o === 'Dinheiro' ? '#lpVD' : '#lpVP').value));
    if (v <= 0) { toast('Valor inválido'); return; }
    let tr = 0; if (v > saldo) { if (o !== 'Dinheiro') { toast('Valor maior que o saldo.'); return; } tr = r2(v - saldo); v = saldo; }
    const segunda = p.status === 'Não pagou';
    if (segunda) p.recebido2 = r2((p.recebido2||0)+v); else p.recebido = r2((p.recebido||0)+v);
    p.historico.push({data: hoje(), valor: v, tipo: segunda ? 'Acerto (2ª cobrança)' : 'Acerto', forma, por: D.cfg.vendedor, ...(o === 'Pix' && cp ? {comprovante: cp} : {})});
    marcarAcerto(p, tr); recalcStatus(p); p.alterado = new Date().toISOString(); save();
    fecharModal(); redesenhar(p);
    if (tr) toast(`Pagamento lançado · troco ${brl(tr)}`); else toast(falta(p) <= 0.009 ? 'Quitado! Toque em ✓ para imprimir' : `Pagamento lançado · falta ${brl(falta(p))}`);
  });
}

/* ---------- contrato com assinatura eletrônica (link pelo WhatsApp) ---------- */
function textoContrato(p){
  const rev = p.tipo === 'revenda';
  const itens = p.itens.map(i => `- ${i.qtd} x ${i.nome} (${i.codigo}) - ${brl(i.preco)} cada = ${brl(i.qtd*i.preco)}`).join('\n');
  const tot = r2(p.itens.reduce((s,i)=>s+i.qtd*i.preco,0));
  const cab = `TERMO DE COMPROMISSO\n${rev ? 'Consignação para revenda' : 'Compra com pagamento no acerto'} · Pedido ${p.numero || p.id} - ${fmtData(p.data)}\n\n` +
    `LOJA: ${D.cfg.loja || 'Rota Vestuário'}, de ${CONTA.titular}, CNPJ ${CONTA.cnpj}. Vendedor(a): ${D.cfg.vendedor || p.vendedor || ''}.\n` +
    `CLIENTE: ${p.cliente}${p.cpf ? ', CPF ' + p.cpf : ''}${p.nascimento ? ', nascida em ' + fmtData(p.nascimento) : ''}, endereço: ${[p.endereco, p.bairro, p.cidade].filter(Boolean).join(' - ') || 'não informado'}${p.telefone ? ', WhatsApp ' + p.telefone : ''}.\n\n` +
    `1. PRODUTOS RECEBIDOS\n${itens}\nTotal pelo preço de tabela: ${brl(tot)}.\n\n`;
  const corpo = rev
    ? `2. REVENDA. A cliente recebe os produtos acima em consignação para revender. No dia do acerto, ${fmtData(p.vencimento)}, ela paga o valor das peças vendidas pelo preço de tabela, descontada a sua comissão de 30%, e devolve as peças que não vendeu.\n\n` +
      `3. PAGAMENTO. O pagamento é feito no acerto, em dinheiro, Pix ou cartão (link da InfinitePay em nome de ${CONTA.titular}). Não aceitamos cheque nem boleto. Se vender tudo, o valor a pagar é ${brl(p.aReceber)}.${p.entrada ? ` Já foi paga uma entrada de ${brl(p.entrada)}.` : ''}\n\n` +
      `4. RESPONSABILIDADE. As peças ficam sob a guarda e a responsabilidade da cliente até o acerto. Peça danificada, perdida ou não devolvida é considerada vendida e cobrada pelo preço de tabela, menos a comissão.\n\n`
    : `2. PAGAMENTO. A cliente paga no dia do acerto, ${fmtData(p.vencimento)}, com 30% de desconto sobre o preço de tabela: ${brl(p.aReceber)}.${p.entrada ? ` Já foi paga uma entrada de ${brl(p.entrada)}.` : ''} O pagamento é em dinheiro, Pix ou cartão (link da InfinitePay em nome de ${CONTA.titular}). Não aceitamos cheque nem boleto.\n\n` +
      `3. SEM DEVOLUÇÃO. Esta é uma compra para uso próprio: as peças não podem ser devolvidas no acerto. A cliente paga o valor deste pedido.\n\n` +
      `4. RESPONSABILIDADE. Até o acerto, as peças ficam sob a responsabilidade da cliente. Peça danificada ou não devolvida é cobrada pelo valor deste contrato.\n\n`;
  return cab + corpo +
    `5. PRAZO. Não há segundo prazo. Em caso de viagem, a cliente deve deixar o pagamento e as peças com uma pessoa de confiança para o acerto na data combinada.\n\n` +
    `6. DECLARAÇÕES DA CLIENTE. A cliente declara que: os dados informados são verdadeiros e de sua responsabilidade; recebeu os produtos acima em perfeito estado; vai fazer o acerto na data combinada; e sabe que, se não cumprir o combinado, a loja pode tomar as medidas administrativas e legais cabíveis para receber o valor.\n\n` +
    `7. ACEITE. Este termo é feito de forma livre, amigável e transparente entre as partes. Ao assinar, a cliente confirma que leu, entendeu e concorda com todos os produtos, valores e condições acima. As assinaturas eletrônicas da cliente e do(a) vendedor(a) têm o mesmo valor de uma assinatura no papel (Lei 14.063/2020 e MP 2.200-2/2001, art. 10, § 2º), e este documento pode ser usado para comprovar o compromisso, inclusive para fins legais.`;
}
// notinha do pedido em texto (1ª página do contrato, igual à nota impressa). Vai junto no código de verificação.
function notaTexto(p){
  const W = 40, R = v => brl(v).replace(/\s/g,' '), cen = t => ' '.repeat(Math.max(0, Math.floor((W - t.length)/2))) + t;
  const duas = (a, b) => { a = String(a); b = String(b); const e = W - a.length - b.length; return e >= 1 ? a + ' '.repeat(e) + b : a + '\n' + ' '.repeat(Math.max(0, W - b.length)) + b; };
  const qb = t => { const out = []; for (const par of String(t).split('\n')) { let l = ''; for (const w of par.split(/\s+/).filter(Boolean)) { if (!l) l = w; else if ((l + ' ' + w).length <= W) l += ' ' + w; else { out.push(l); l = w; } } out.push(l); } return out.join('\n'); };
  const hr = '-'.repeat(W), rev = p.tipo === 'revenda', bruto = r2(p.itens.reduce((s,i)=>s+i.qtd*i.preco,0));
  const m = String(p.numero||'').match(/^\d+-(\d{2})-(\d{2})$/);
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
const tokenNovo = () => { const a = new Uint8Array(18); crypto.getRandomValues(a); return [...a].map(x => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 56]).join(''); };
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
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(()=>{});
})();
