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
const DIAS_SEM = ['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const diaIni = () => D.cfg.diaIni ?? 1;   // padrão: semana de segunda a domingo
const iniPadrao = d => { const w = new Date(d + 'T12:00:00').getDay(); return somaDias(d, -((w - diaIni() + 7) % 7)); };
// dias de cada semana: os que foram salvos nela; se é uma semana antiga sem dias, conta para trás a partir da última, no padrão
function semDatas(s){
  if (s.inicio && s.fim) return {ini: s.inicio, fim: s.fim};
  const ord = [...D.semanas], k = ord.indexOf(s); let fimProx = null;
  for (let i = k + 1; i < ord.length; i++) if (ord[i].inicio) { fimProx = somaDias(ord[i].inicio, -1 - 7*(i - k - 1)); break; }
  const fim = fimProx || somaDias(iniPadrao('2026-12-20'), 6 - 7*(ord.length - 1 - k));   // semanas antigas: a última termina em 20/12/2026 (domingo)
  return {ini: somaDias(fim, -6), fim};
}
// o app escolhe sozinho a semana pelo dia de hoje
function semanaDoDia(avisar){
  const h = hoje(), s = D.semanas.find(x => semDatas(x).ini <= h && semDatas(x).fim >= h);
  if (!s && D.semanas.length && h > semDatas(D.semanas[D.semanas.length-1]).fim && avisar !== false && D.cfg.avisoSem !== h) { D.cfg.avisoSem = h; gravarLocal(); toast('A semana acabou. Crie a semana nova em "Semana" lá em cima.'); }
  if (s && s.id !== D.cfg.semana) { D.cfg.semana = s.id; save(); if ($('#fVenc') && !carrinho.length) $('#fVenc').value = s.cobrar; if (avisar !== false) toast('Semana de hoje: ' + s.nome); return true; }
  return false;
}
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
  const n = D.semanas.length + 1, ult = D.semanas[D.semanas.length-1], dU = ult && semDatas(ult);
  const ini0 = sem ? semDatas(sem).ini : (dU ? somaDias(dU.fim, 1) : iniPadrao(hoje())), fim0 = sem ? semDatas(sem).fim : somaDias(ini0, 6);
  abrirModal(`<h3>${sem?'Editar':'Nova'} semana</h3>
    <label>Nome</label><input id="mN" value="${esc(sem?sem.nome:'Semana '+n)}">
    <div class="g2"><div><label>Primeiro dia</label><input id="mI" type="date" value="${ini0}"></div><div><label>Último dia</label><input id="mF" type="date" value="${fim0}"></div></div>
    <label>Data de cobrança desta semana</label><input id="mD" type="date" value="${sem?sem.cobrar:(ult?somaDias(ult.cobrar,7):somaDias(hoje(),PRAZO))}">
    <p class="mut">O que for vendido entre o primeiro e o último dia entra nesta semana, com essa data de cobrança. O app troca de semana sozinho pelo dia.</p>
    <div class="btns"><button class="btn" id="mOk">Salvar</button><button class="btn sec" id="mX">Cancelar</button></div>`);
  $('#mX').onclick = () => { fecharModal(); hdr(); };
  $('#mOk').onclick = () => {
    const nome = $('#mN').value.trim() || 'Semana '+n, cobrar = $('#mD').value;
    const inicio = $('#mI').value, fim = $('#mF').value;
    if (!cobrar) { toast('Escolha a data de cobrança'); return; }
    if (!inicio || !fim || fim < inicio) { toast('Confira o primeiro e o último dia da semana'); return; }
    const choca = D.semanas.find(x => x !== sem && semDatas(x).ini <= fim && semDatas(x).fim >= inicio);
    if (choca) { toast(`Esses dias já estão na ${choca.nome} (${fmtData(semDatas(choca).ini)} a ${fmtData(semDatas(choca).fim)}). Ajuste ela primeiro.`); return; }
    if (sem) { Object.assign(sem, {nome, cobrar, inicio, fim, alterado: new Date().toISOString()}); }
    else { const s = {id: uid(), nome, cobrar, inicio, fim, alterado: new Date().toISOString()}; D.semanas.push(s); D.cfg.semana = s.id; }
    semanaDoDia(true);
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
const LIM_DESC = 0.10;   // vendedor pode tirar até 10% do valor da cobrança
let descExtra = 0;   // arredondamento/desconto do vendedor, em R$, sobre o valor da cobrança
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
  if (!carrinho.length || descExtra > r2(tot*(1-DESC)*LIM_DESC)) descExtra = carrinho.length ? r2(tot*(1-DESC)*LIM_DESC) : 0;
  $('#totais').innerHTML = carrinho.length ? `
    <div class="tot"><span>Total (preço de tabela)</span><b>${brl(tot)}</b></div>
    ${descExtra ? `<div class="tot"><span>Pagando na cobrança (−30%)</span><b>${brl(r2(tot*(1-DESC)))}</b></div><div class="tot" style="color:var(--bad)"><span>Desconto do vendedor</span><b>−${brl(descExtra)}</b></div>` : ''}
    <div class="tot big"><span>${descExtra ? 'Valor final a pagar' : 'Pagando na cobrança (−30%)'}</span><span>${brl(r2(tot*(1-DESC) - descExtra))}</span></div>
    <div class="btns"><button class="btn sec full" id="bAjVal" type="button">✏️ Arredondar / dar desconto</button></div>` : '';
  if ($('#bAjVal')) $('#bAjVal').onclick = () => ajustarValor(r2(tot*(1-DESC)));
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
