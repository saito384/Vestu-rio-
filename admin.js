/* Rota Vestuário – painel do admin (lê e grava na mesma nuvem do app) */
(() => {
'use strict';
const KEY = 'rotaAdmin.v1';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = n => (Number(n)||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const r2 = n => Math.round(n*100)/100;
const num = s => { if (typeof s === 'number') return s; s = String(s||'').trim().replace(/[R$\s]/g,''); if (s.includes(',')) s = s.replace(/\./g,'').replace(',','.'); return parseFloat(s)||0; };
const pad = n => String(n).padStart(2,'0');
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const fmtData = iso => iso ? String(iso).slice(0,10).split('-').reverse().join('/') : '—';
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);
const MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const nomeMes = m => { const [y,mm] = m.split('-'); return `${MESES[+mm-1]} ${y}`; };
const ENXOVAL = ['Cama','Banho','Cozinha'];

let C = {};
try { C = JSON.parse(localStorage.getItem(KEY)) || {}; } catch(e){ C = {}; }
const salvarC = () => localStorage.setItem(KEY, JSON.stringify(C));
let DB = {pedidos:[], gastos:[], depositos:[], lancamentos:[], conferencias:{}, excl:new Set()}, catalogo = [];
let mes = hoje().slice(0,7), aba = 'resumo';

function toast(m){ const t = $('#toast'); t.textContent = m; t.style.display='block'; clearTimeout(toast.t); toast.t = setTimeout(()=>t.style.display='none', 2600); }
function abrirModal(h){ $('#mbox').innerHTML = h; $('#modal').classList.add('on'); }
function fecharModal(){ $('#modal').classList.remove('on'); }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') fecharModal(); });

async function api(metodo, dados){
  if (metodo === 'GET') {
    const r = await fetch(C.url + (C.url.includes('?')?'&':'?') + new URLSearchParams({senha:C.senha, desde:dados.desde||''}), {cache:'no-store'});
    return r.json();
  }
  const r = await fetch(C.url, {method:'POST', body: JSON.stringify({senha:C.senha, vendedor:'admin', ...dados})});
  return r.json();
}
async function gravar(itens){
  const j = await api('POST', {itens});
  if (!j.ok) throw new Error(j.erro || 'erro');
  await carregar();
}

/* ---------- login ---------- */
function linkDoApp(){ try { return (JSON.parse(localStorage.getItem('rotaVestuario.v1')) || {}).cfg?.nuvemUrl || ''; } catch(e){ return ''; } }
function telaLogin(msg, mostrarLink){
  const url = C.url || linkDoApp();
  const pedeLink = mostrarLink || !url;
  $('#app').innerHTML = `<div class="login card"><h2>Painel do admin</h2>
    ${pedeLink ? `<p class="mut">Cole o link da nuvem (o que termina em /exec). Se o app de vendas já estiver configurado neste celular, ele é preenchido sozinho.</p>
    <label>Link da nuvem</label><input id="lU" value="${esc(url)}" placeholder="https://script.google.com/macros/s/…/exec">`
    : `<p class="mut">Digite a senha de admin para entrar.</p>`}
    <label>Senha</label><input id="lS" type="password" inputmode="text" autocomplete="current-password" value="">
    ${msg?`<p style="color:var(--bad)">${esc(msg)}</p>`:''}
    <div class="btns"><button class="btn" id="lOk">Entrar</button></div>
    ${pedeLink ? '' : '<p class="mut" style="margin-top:14px"><a href="#" id="lTroca">Usar outro link da nuvem</a></p>'}</div>`;
  if ($('#lTroca')) $('#lTroca').onclick = e => { e.preventDefault(); telaLogin('', true); };
  $('#lS').focus();
  $('#lS').onkeydown = e => { if (e.key === 'Enter') $('#lOk').click(); };
  $('#lOk').onclick = async () => {
    C.url = pedeLink ? $('#lU').value.trim() : url; C.senha = $('#lS').value.trim();
    if (!C.url) return telaLogin('Cole o link da nuvem.', true);
    try { const j = await api('GET', {desde:'9999'}); if (!j.ok) return telaLogin(j.erro === 'senha' ? 'Senha errada.' : 'Erro na nuvem.', pedeLink); if (j.nivel !== 'admin') return telaLogin('Essa é a senha da equipe. Use a senha de admin.', pedeLink); salvarC(); iniciar(); }
    catch(e){ telaLogin('Não consegui conectar. Confira o link.', true); }
  };
}

/* ---------- dados ---------- */
async function carregar(){
  const j = await api('GET', {desde:''});
  if (!j.ok) { if (j.erro === 'senha') { C.senha=''; salvarC(); telaLogin('Senha mudou. Entre de novo.'); } throw new Error(j.erro); }
  const excl = new Set(j.itens.filter(i => i.tipo === 'excluido').map(i => i.id));
  const db = {pedidos:[], apagados:[], semanas:[], gastos:[], depositos:[], lancamentos:[], conferencias:{}, excl};
  for (const it of j.itens) {
    if (excl.has(it.id) && it.tipo === 'pedido' && it.dados && !it.dados.teste) { db.apagados.push(it.dados); continue; }
    if (excl.has(it.id) || !it.dados) continue;
    if (it.tipo === 'pedido' && !it.dados.teste) db.pedidos.push(it.dados);
    if (it.tipo === 'gasto' && !it.dados.teste) db.gastos.push(it.dados);
    if (it.tipo === 'semana') db.semanas.push(it.dados);
    if (it.tipo === 'deposito') db.depositos.push(it.dados);
    if (it.tipo === 'lancamento') db.lancamentos.push(it.dados);
    if (it.tipo === 'conferencia') db.conferencias[it.id] = it.dados;
  }
  DB = db; DB.atualizado = new Date();
  render();
}
async function carregarCatalogo(){ try { const r = await fetch('estoque.json', {cache:'no-cache'}); catalogo = (await r.json()).produtos || []; } catch(e){} }
const custoItem = i => { const p = catalogo.find(x => x.codigo === i.codigo); const div = p && ENXOVAL.includes(p.categoria) ? 4 : 5; return i.preco / div; };

/* ---------- cálculos ---------- */
const falta = p => r2(Math.max(0, p.aReceber - (p.recebido||0) - (p.recebido2||0)));
const vencAtual = p => (p.status === 'Não pagou' && p.venc2) ? p.venc2 : p.vencimento;
const emAberto = p => ['Pendente','Pagou parcial','Não pagou'].includes(p.status);
const vendedores = () => [...new Set([...DB.pedidos.map(p=>p.vendedor), ...DB.gastos.map(g=>g.pagoPor||g.vendedor), ...DB.depositos.map(d=>d.vendedor)].filter(Boolean))].sort();
function pagamentos(){ // todos os pagamentos com origem
  const l = [];
  for (const p of DB.pedidos) (p.historico||[]).forEach((h,k) => { if (h.valor > 0) l.push({...h, k, ped:p, quem: h.por || p.vendedor, forma: h.forma || 'Dinheiro', cid: `cf_${p.id}_${k}`}); });
  return l;
}
function caixa(v){
  const pg = pagamentos().filter(x => x.quem === v);
  const din = r2(pg.filter(x => x.forma === 'Dinheiro' && !x.via).reduce((s,x)=>s+x.valor,0));
  const cart = r2(pg.filter(x => x.forma.startsWith('Cartão') && !x.via).reduce((s,x)=>s+x.valor,0));
  const pix = r2(pg.filter(x => x.forma === 'Pix').reduce((s,x)=>s+x.valor,0));
  const gas = r2(DB.gastos.filter(g => (g.pagoPor || g.vendedor) === v).reduce((s,g)=>s+g.valor,0));
  const deps = DB.depositos.filter(d => d.vendedor === v);
  const dep = r2(deps.reduce((s,d)=>s+d.valor,0)), depOk = r2(deps.filter(d=>d.conferido).reduce((s,d)=>s+d.valor,0));
  return {din, cart, pix, gas, dep, depOk, maos: r2(din + cart - gas - dep)};
}
function resumoMes(m){
  const noMes = d => String(d||'').slice(0,7) === m;
  const ped = DB.pedidos.filter(p => noMes(p.data));
  const vendBruto = r2(ped.reduce((s,p)=>s+(p.totalTabela||0),0));
  const vendLiq = r2(ped.reduce((s,p)=>s+(p.aReceber||0),0));
  const pecas = ped.reduce((s,p)=>s+p.itens.reduce((a,i)=>a+i.qtd-(i.dev||0),0),0);
  const custo = r2(ped.reduce((s,p)=>s+p.itens.reduce((a,i)=>a+(i.qtd-(i.dev||0))*custoItem(i),0),0));
  const pg = pagamentos().filter(x => noMes(x.data));
  const porForma = {}; pg.forEach(x => porForma[x.forma] = r2((porForma[x.forma]||0) + x.valor));
  const recebido = r2(pg.reduce((s,x)=>s+x.valor,0));
  const gastos = DB.gastos.filter(g => noMes(g.data));
  const porCat = {}; gastos.forEach(g => porCat[g.categoria] = r2((porCat[g.categoria]||0) + g.valor));
  const totGastos = r2(gastos.reduce((s,g)=>s+g.valor,0));
  const lancPagos = DB.lancamentos.filter(l => l.pagoEm && noMes(l.pagoEm));
  const saidas = r2(lancPagos.filter(l => l.natureza !== 'entrada').reduce((s,l)=>s+l.valor,0));
  const entradas = r2(lancPagos.filter(l => l.natureza === 'entrada').reduce((s,l)=>s+l.valor,0));
  const aPagar = DB.lancamentos.filter(l => !l.pagoEm && l.natureza !== 'entrada' && String(l.vencimento||'').slice(0,7) <= m);
  return {ped, vendBruto, vendLiq, desc: r2(vendBruto - vendLiq), pecas, custo, porForma, recebido, porCat, totGastos, gastos, lancPagos, saidas, entradas,
    caixa: r2(recebido + entradas - totGastos - saidas), lucro: r2(vendLiq - custo - totGastos - saidas), aPagar};
}

/* ---------- telas ---------- */
const ABAS = [['resumo','Resumo do mês'],['pedidos','Pedidos'],['revisao','Revisão'],['semanas','Semanas'],['mapa','Mapa'],['produtos','Produtos e estoque'],['clientes','Clientes'],['vendedores','Vendedores'],['gastos','Gastos'],['caixa','Caixa dos vendedores'],['pix','Pix'],['contas','Contas a pagar'],['cobrancas','Cobranças'],['relatorio','Relatório']];
function iniciar(){
  $('#app').innerHTML = `<header><h1>Rota Vestuário · Admin<small id="hAt">carregando…</small></h1>
      <select id="hMes"></select><button id="hRf">↻</button><button id="hSair">Sair</button></header>
    <nav id="nav">${ABAS.map(([k,t])=>`<button data-a="${k}">${t}</button>`).join('')}</nav>
    <main>${ABAS.map(([k])=>`<section id="s-${k}"></section>`).join('')}<div id="relatorio"></div></main>`;
  const meses = []; const d = new Date(); for (let i=0;i<18;i++){ const x = new Date(d.getFullYear(), d.getMonth()-i, 1); meses.push(`${x.getFullYear()}-${pad(x.getMonth()+1)}`); }
  $('#hMes').innerHTML = meses.map(m=>`<option value="${m}" ${m===mes?'selected':''}>${nomeMes(m)}</option>`).join('');
  $('#hMes').onchange = e => { mes = e.target.value; render(); };
  $('#hRf').onclick = () => carregar().then(()=>toast('Atualizado')).catch(()=>toast('Sem conexão com a nuvem'));
  $('#hSair').onclick = () => { C.senha = ''; salvarC(); telaLogin(); };
  $('#nav').onclick = e => { const b = e.target.closest('button'); if (b) { aba = b.dataset.a; render(); } };
  carregarCatalogo().then(() => carregar()).catch(() => toast('Não consegui carregar os dados'));
  setInterval(() => carregar().catch(()=>{}), 120000);
}
function render(){
  if (!$('#nav')) return;
  $('#hAt').textContent = DB.atualizado ? `atualizado ${DB.atualizado.toLocaleTimeString('pt-BR').slice(0,5)}` : '';
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', b.dataset.a === aba));
  document.querySelectorAll('main section').forEach(s => s.classList.toggle('on', s.id === 's-'+aba));
  ({resumo:rResumo, pedidos:rPedidos, revisao:rRevisao, semanas:rSemanas, mapa:rMapa, produtos:rProdutos, clientes:rClientes, vendedores:rVendedores, gastos:rGastos, caixa:rCaixa, pix:rPix, contas:rContas, cobrancas:rCobrancas, relatorio:rRelatorio})[aba]();
}
const tabela = (cab, linhas, tot) => `<div class="scroll"><table><tr>${cab.map(c=>`<th class="${c.startsWith('$')?'n':''}">${c.replace(/^\$/,'')}</th>`).join('')}</tr>${linhas.join('')}${tot||''}</table></div>`;

function blocoResumo(m){
  const R = resumoMes(m);
  const formas = Object.entries(R.porForma).sort((a,b)=>b[1]-a[1]);
  const cats = Object.entries(R.porCat).sort((a,b)=>b[1]-a[1]);
  const maxCat = Math.max(1, ...cats.map(c=>c[1]));
  return `<div class="hero"><span>RESULTADO DE CAIXA · ${nomeMes(m).toUpperCase()}</span><b>${brl(R.caixa)}</b>
      <div style="opacity:.9">entrou ${brl(R.recebido + R.entradas)} · saiu ${brl(R.totGastos + R.saidas)}</div></div>
    <div class="kpis">
      <div class="kpi"><span>Vendido (tabela)</span><b>${brl(R.vendBruto)}</b><span>${R.ped.length} pedidos · ${R.pecas} peças</span></div>
      <div class="kpi"><span>Descontos e comissões (30%)</span><b>${brl(R.desc)}</b></div>
      <div class="kpi"><span>Vendido líquido</span><b>${brl(R.vendLiq)}</b></div>
      <div class="kpi"><span>Recebido no mês</span><b>${brl(R.recebido)}</b></div>
      <div class="kpi"><span>Gastos de rota</span><b>${brl(R.totGastos)}</b></div>
      <div class="kpi"><span>Contas pagas</span><b>${brl(R.saidas)}</b></div>
      <div class="kpi ${R.lucro>=0?'pos':'neg'}"><span>Lucro estimado*</span><b>${brl(R.lucro)}</b><span>custo das peças ~${brl(R.custo)}</span></div>
    </div>
    <div class="card"><h3 style="margin-top:0">Recebido por forma de pagamento</h3>
      ${formas.length ? tabela(['Forma','$Valor'], formas.map(([f,v])=>`<tr><td>${esc(f)}</td><td class="n">${brl(v)}</td></tr>`), `<tr class="tot"><td>Total</td><td class="n">${brl(R.recebido)}</td></tr>`) : '<p class="mut">Nenhum recebimento no mês.</p>'}</div>
    <div class="card"><h3 style="margin-top:0">Gastos de rota por categoria</h3>
      ${cats.length ? tabela(['Categoria','','$Valor'], cats.map(([c,v])=>`<tr><td>${esc(c)}</td><td style="width:40%"><div class="bar"><i style="width:${v/maxCat*100}%"></i></div></td><td class="n">${brl(v)}</td></tr>`), `<tr class="tot"><td>Total</td><td></td><td class="n">${brl(R.totGastos)}</td></tr>`) : '<p class="mut">Nenhum gasto no mês.</p>'}</div>
    <div class="card"><h3 style="margin-top:0">Gastos de rota no mês</h3>
      ${R.gastos.length ? tabela(['Data','Vendedor','Categoria','Descrição','Comprovante','$Valor'], R.gastos.slice().sort((x,y)=>(y.data||'').localeCompare(x.data||'')).map(g=>`<tr><td>${fmtData(g.data)}</td><td>${esc(g.pagoPor||g.vendedor||'')}</td><td>${esc(g.categoria||'')}</td><td>${esc(g.descricao||'')}</td><td>${g.comprovante?.url?`<a target="_blank" rel="noopener" href="${esc(g.comprovante.url)}">📎 ver</a>`:g.comprovante?'<span class="mut">enviando…</span>':'<span class="mut" style="color:#c0392b">sem</span>'}</td><td class="n">${brl(g.valor)}</td></tr>`)) : '<p class="mut">Nenhum gasto no mês.</p>'}</div>
    <div class="card"><h3 style="margin-top:0">Contas e lançamentos pagos no mês</h3>
      ${R.lancPagos.length ? tabela(['Data','Descrição','Categoria','$Valor'], R.lancPagos.map(l=>`<tr><td>${fmtData(l.pagoEm)}</td><td>${esc(l.descricao)}</td><td>${esc(l.categoria||'')}</td><td class="n">${l.natureza==='entrada'?'+':'−'}${brl(l.valor)}</td></tr>`)) : '<p class="mut">Nada lançado.</p>'}</div>
    <p class="mut">* Lucro estimado = vendido líquido − custo das peças (preço ÷ 5 na roupa, ÷ 4 no enxoval, a regra da tabela) − gastos − contas pagas. Venda no crediário: o lucro só vira dinheiro quando a cobrança é recebida.</p>`;
}
function rResumo(){ $('#s-resumo').innerHTML = `<h2>${nomeMes(mes)}</h2>` + blocoResumo(mes); }

function rCaixa(){
  const vs = vendedores();
  const linhas = vs.map(v => { const c = caixa(v); return `<tr><td><b>${esc(v)}</b></td><td class="n">${brl(c.din)}</td><td class="n">${brl(c.cart)}</td><td class="n">−${brl(c.gas)}</td><td class="n">−${brl(c.dep)}</td><td class="n"><b style="color:${c.maos>0.009?'var(--bad)':'var(--ok)'}">${brl(c.maos)}</b></td><td class="n mut">${brl(c.pix)}</td></tr>`; });
  const deps = [...DB.depositos].sort((a,b)=>String(b.data).localeCompare(a.data));
  $('#s-caixa').innerHTML = `<h2>Caixa dos vendedores</h2>
    <div class="card"><p class="mut" style="margin-top:0">Em mãos = dinheiro + cartão recebidos − gastos que ele pagou − depósitos. Pix cai direto na empresa (só informativo). Valores acumulados desde o início.</p>
    ${vs.length ? tabela(['Vendedor','$Dinheiro','$Cartão','$Gastos','$Depósitos','$Em mãos','$Pix (empresa)'], linhas) : '<p class="mut">Sem dados ainda.</p>'}</div>
    <div class="card"><h3 style="margin-top:0">Depósitos para conferir</h3>
    ${deps.length ? tabela(['Data','Vendedor','Observação','$Valor',''], deps.map(d=>`<tr><td>${fmtData(d.data)}</td><td>${esc(d.vendedor)}</td><td>${esc(d.obs||'')}</td><td class="n">${brl(d.valor)}</td>
      <td class="n">${d.conferido?'<span class="pill ok">conferido</span>':`<button class="btn okb sm" data-dep="${esc(d.id)}">Conferi no extrato</button>`}</td></tr>`)) : '<p class="mut">Nenhum depósito registrado.</p>'}</div>`;
  document.querySelectorAll('[data-dep]').forEach(b => b.onclick = async () => {
    const d = DB.depositos.find(x => x.id === b.dataset.dep); if (!d) return;
    b.disabled = true;
    try { const agora = new Date().toISOString(); await gravar([{tipo:'deposito', id:d.id, alterado:agora, dados:{...d, conferido:true, conferidoEm:agora, alterado:agora}}]); toast('Depósito conferido'); }
    catch(e){ toast('Não consegui gravar'); b.disabled = false; }
  });
}

function rPix(){
  const lista = pagamentos().filter(x => x.forma === 'Pix' && String(x.data).slice(0,7) === mes).sort((a,b)=>String(b.data).localeCompare(a.data));
  const conf = x => !!(x.verificado || (DB.conferencias[x.cid] && DB.conferencias[x.cid].conferido));
  const tot = r2(lista.reduce((s,x)=>s+x.valor,0)), totConf = r2(lista.filter(conf).reduce((s,x)=>s+x.valor,0));
  const semCp = lista.filter(x => !x.comprovante).length;
  $('#s-pix').innerHTML = `<h2>Pix · ${nomeMes(mes)}</h2>
    <div class="kpis"><div class="kpi"><span>Pix lançados no app</span><b>${brl(tot)}</b><span>${lista.length} pagamentos</span></div>
      <div class="kpi pos"><span>Conferidos no extrato</span><b>${brl(totConf)}</b></div>
      <div class="kpi ${tot-totConf>0.009?'neg':''}"><span>Falta conferir</span><b>${brl(r2(tot-totConf))}</b></div>
      <div class="kpi ${semCp?'neg':''}"><span>Sem comprovante</span><b>${semCp}</b></div></div>
    <div class="card">${lista.length ? tabela(['Data','Cliente','Vendedor','$Valor','Comprovante',''], lista.map(x=>`<tr class="${x.comprovante?'':'late'}"><td>${fmtData(x.data)}</td><td>${esc(x.ped.cliente)}<div class="mut">${esc(x.ped.numero||'')}</div></td><td>${esc(x.quem)}</td><td class="n">${brl(x.valor)}</td>
      <td>${x.comprovante ? (x.comprovante.url ? `<a target="_blank" rel="noopener" href="${esc(x.comprovante.url)}">ver</a>` : '<span class="mut">enviando…</span>') : '<span class="pill bad">sem</span>'}</td>
      <td class="n">${x.verificado?'<span class="pill ok">🔒 InfinitePay</span>':conf(x)?'<span class="pill ok">conferido</span>':`<button class="btn okb sm" data-cf="${esc(x.cid)}">Conferi</button>`}</td></tr>`)) : '<p class="mut">Nenhum Pix lançado neste mês.</p>'}</div>`;
  document.querySelectorAll('[data-cf]').forEach(b => b.onclick = async () => {
    b.disabled = true; const agora = new Date().toISOString();
    try { await gravar([{tipo:'conferencia', id:b.dataset.cf, alterado:agora, dados:{conferido:true, em:agora}}]); toast('Pix conferido'); }
    catch(e){ toast('Não consegui gravar'); b.disabled = false; }
  });
}

function rContas(){
  const h = hoje();
  const abertas = DB.lancamentos.filter(l => !l.pagoEm).sort((a,b)=>String(a.vencimento).localeCompare(b.vencimento));
  const pagas = DB.lancamentos.filter(l => l.pagoEm && String(l.pagoEm).slice(0,7) === mes).sort((a,b)=>String(b.pagoEm).localeCompare(a.pagoEm));
  const vencidas = abertas.filter(l => l.natureza !== 'entrada' && l.vencimento && l.vencimento < h);
  $('#s-contas').innerHTML = `<h2>Contas a pagar e lançamentos</h2>
    <div class="kpis"><div class="kpi"><span>A pagar (em aberto)</span><b>${brl(abertas.filter(l=>l.natureza!=='entrada').reduce((s,l)=>s+l.valor,0))}</b></div>
      <div class="kpi ${vencidas.length?'neg':''}"><span>Vencidas</span><b>${vencidas.length}</b><span>${brl(vencidas.reduce((s,l)=>s+l.valor,0))}</span></div>
      <div class="kpi"><span>Pagas em ${nomeMes(mes)}</span><b>${brl(pagas.filter(l=>l.natureza!=='entrada').reduce((s,l)=>s+l.valor,0))}</b></div></div>
    <div class="btns noprint" style="margin-bottom:10px"><button class="btn" id="cNova">+ Nova conta / lançamento</button></div>
    <div class="card"><h3 style="margin-top:0">Em aberto</h3>
    ${abertas.length ? tabela(['Vence','Descrição','Categoria','$Valor',''], abertas.map(l=>`<tr class="${l.vencimento && l.vencimento < h && l.natureza!=='entrada'?'late':''}"><td>${fmtData(l.vencimento)}</td><td>${esc(l.descricao)}${l.natureza==='entrada'?' <span class="pill ok">entrada</span>':''}</td><td>${esc(l.categoria||'')}</td><td class="n">${brl(l.valor)}</td>
      <td class="n"><button class="btn okb sm" data-pg="${esc(l.id)}">${l.natureza==='entrada'?'Recebido':'Pago'}</button> <button class="btn sec sm" data-ed="${esc(l.id)}">Editar</button></td></tr>`)) : '<p class="mut">Nada em aberto.</p>'}</div>
    <div class="card"><h3 style="margin-top:0">Pagos / recebidos em ${nomeMes(mes)}</h3>
    ${pagas.length ? tabela(['Data','Descrição','Categoria','$Valor'], pagas.map(l=>`<tr><td>${fmtData(l.pagoEm)}</td><td>${esc(l.descricao)}</td><td>${esc(l.categoria||'')}</td><td class="n">${l.natureza==='entrada'?'+':'−'}${brl(l.valor)}</td></tr>`)) : '<p class="mut">Nada neste mês.</p>'}</div>`;
  $('#cNova').onclick = () => modalLanc();
  document.querySelectorAll('[data-ed]').forEach(b => b.onclick = () => modalLanc(DB.lancamentos.find(l => l.id === b.dataset.ed)));
  document.querySelectorAll('[data-pg]').forEach(b => b.onclick = async () => {
    const l = DB.lancamentos.find(x => x.id === b.dataset.pg); if (!l) return; b.disabled = true;
    const agora = new Date().toISOString();
    try { await gravar([{tipo:'lancamento', id:l.id, alterado:agora, dados:{...l, pagoEm:hoje(), alterado:agora}}]); toast('Marcado como pago'); }
    catch(e){ toast('Não consegui gravar'); b.disabled = false; }
  });
}
function modalLanc(l){
  const CATS = ['Mercadoria / fornecedor','Reembolso a sócio','Combustível','Hospedagem','Alimentação','Comissão','Embalagem / material','Impostos e taxas','Outros'];
  abrirModal(`<h3>${l?'Editar':'Nova'} conta / lançamento</h3>
    <label>Tipo</label><select id="lN"><option value="saida" ${l?.natureza!=='entrada'?'selected':''}>Saída (conta a pagar / despesa)</option><option value="entrada" ${l?.natureza==='entrada'?'selected':''}>Entrada avulsa (aporte, outra receita)</option></select>
    <label>Descrição</label><input id="lD" value="${esc(l?.descricao||'')}" placeholder="ex.: Carla Star – 2ª parcela">
    <div class="row"><div><label>Valor (R$)</label><input id="lV" inputmode="decimal" value="${l?String(l.valor).replace('.',','):''}"></div>
      <div><label>Vencimento</label><input id="lVc" type="date" value="${esc(l?.vencimento||hoje())}"></div></div>
    <label>Categoria</label><select id="lC">${CATS.map(c=>`<option ${c===l?.categoria?'selected':''}>${c}</option>`).join('')}</select>
    <label><input type="checkbox" id="lP" style="width:auto" ${l?.pagoEm?'checked':''}> Já está pago / recebido</label>
    <div class="btns"><button class="btn" id="lOk">Salvar</button><button class="btn sec" id="lX">Cancelar</button>${l?'<button class="btn badb" id="lDel">Excluir</button>':''}</div>`);
  $('#lX').onclick = fecharModal;
  $('#lOk').onclick = async () => {
    const v = r2(num($('#lV').value)); if (!$('#lD').value.trim() || v <= 0) { toast('Preencha descrição e valor'); return; }
    const agora = new Date().toISOString();
    const d = {id: l?.id || uid(), natureza: $('#lN').value, descricao: $('#lD').value.trim(), valor: v, vencimento: $('#lVc').value, categoria: $('#lC').value,
      pagoEm: $('#lP').checked ? (l?.pagoEm || $('#lVc').value || hoje()) : '', criado: l?.criado || agora, alterado: agora};
    try { await gravar([{tipo:'lancamento', id:d.id, alterado:agora, dados:d}]); fecharModal(); toast('Salvo'); } catch(e){ toast('Não consegui gravar'); }
  };
  if ($('#lDel')) $('#lDel').onclick = async () => { if (!confirm('Excluir este lançamento?')) return; try { await gravar([{tipo:'excluido', id:l.id, alterado:new Date().toISOString()}]); fecharModal(); toast('Excluído'); } catch(e){ toast('Não consegui excluir'); } };
}

function rCobrancas(){
  const h = hoje(), vs = vendedores();
  const ab = DB.pedidos.filter(emAberto);
  const linhas = vs.map(v => { const l = ab.filter(p => p.vendedor === v), at = l.filter(p => vencAtual(p) < h), pe = DB.pedidos.filter(p => p.vendedor === v && p.status === 'Perda');
    return `<tr><td><b>${esc(v)}</b></td><td class="n">${l.length}</td><td class="n">${brl(l.reduce((s,p)=>s+falta(p),0))}</td><td class="n">${at.length}</td><td class="n" style="color:var(--bad)">${brl(at.reduce((s,p)=>s+falta(p),0))}</td><td class="n">${brl(pe.reduce((s,p)=>s+falta(p),0))}</td></tr>`; });
  const atras = ab.filter(p => vencAtual(p) < h).sort((a,b)=>vencAtual(a).localeCompare(vencAtual(b)));
  $('#s-cobrancas').innerHTML = `<h2>Cobranças</h2>
    <div class="card">${tabela(['Vendedor','$Em aberto','$A receber','$Atrasados','$Valor atrasado','$Perdas'], linhas,
      `<tr class="tot"><td>Total</td><td class="n">${ab.length}</td><td class="n">${brl(ab.reduce((s,p)=>s+falta(p),0))}</td><td class="n">${atras.length}</td><td class="n">${brl(atras.reduce((s,p)=>s+falta(p),0))}</td><td class="n">${brl(DB.pedidos.filter(p=>p.status==='Perda').reduce((s,p)=>s+falta(p),0))}</td></tr>`)}</div>
    <div class="card"><h3 style="margin-top:0">Atrasados</h3>
    ${atras.length ? tabela(['Venceu','Cliente','Vendedor','Cidade','$Falta'], atras.map(p=>`<tr class="late"><td>${fmtData(vencAtual(p))}</td><td>${esc(p.cliente)}<div class="mut">${esc(p.telefone||'')}</div></td><td>${esc(p.vendedor)}</td><td>${esc([p.bairro,p.cidade].filter(Boolean).join(' · '))}</td><td class="n">${brl(falta(p))}</td></tr>`)) : '<p class="mut">Nenhum atrasado. 👏</p>'}</div>`;
}

function rRelatorio(){
  const vs = vendedores();
  const R = resumoMes(mes);
  const corpo = `<h2>Relatório mensal · ${nomeMes(mes)}</h2><p class="mut">Gerado em ${new Date().toLocaleString('pt-BR')}</p>` + blocoResumo(mes) +
    `<div class="card"><h3 style="margin-top:0">Caixa dos vendedores (acumulado)</h3>${tabela(['Vendedor','$Dinheiro','$Cartão','$Gastos','$Depósitos','$Em mãos'], vs.map(v=>{const c=caixa(v);return `<tr><td>${esc(v)}</td><td class="n">${brl(c.din)}</td><td class="n">${brl(c.cart)}</td><td class="n">${brl(c.gas)}</td><td class="n">${brl(c.dep)}</td><td class="n"><b>${brl(c.maos)}</b></td></tr>`;}))}</div>
    <div class="card"><h3 style="margin-top:0">Contas em aberto até o fim do mês</h3>${R.aPagar.length ? tabela(['Vence','Descrição','$Valor'], R.aPagar.map(l=>`<tr><td>${fmtData(l.vencimento)}</td><td>${esc(l.descricao)}</td><td class="n">${brl(l.valor)}</td></tr>`), `<tr class="tot"><td></td><td>Total</td><td class="n">${brl(R.aPagar.reduce((s,l)=>s+l.valor,0))}</td></tr>`) : '<p class="mut">Nenhuma.</p>'}</div>`;
  $('#s-relatorio').innerHTML = `<div class="btns noprint" style="margin-bottom:10px"><button class="btn" id="rPr">Imprimir / salvar PDF</button><button class="btn sec" id="rCsv">Baixar pedidos do mês (planilha CSV)</button></div>` + corpo;
  $('#relatorio').innerHTML = corpo;
  $('#rPr').onclick = () => window.print();
  $('#rCsv').onclick = () => {
    const cab = ['Número','Data','Vendedor','Cliente','Cidade','Tipo','Status','Total tabela','A pagar','Recebido','Falta'];
    const q = v => `"${String(v??'').replace(/"/g,'""')}"`;
    const ls = R.ped.map(p => [p.numero, p.data, p.vendedor, p.cliente, p.cidade, p.tipo==='revenda'?'Revenda':'Uso', p.status, p.totalTabela, p.aReceber, (p.recebido||0)+(p.recebido2||0), falta(p)].map(v => typeof v === 'number' ? String(v).replace('.',',') : q(v)).join(';'));
    const blob = new Blob(['﻿' + [cab.map(q).join(';'), ...ls].join('\n')], {type:'text/csv;charset=utf-8'});
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `pedidos_${mes}.csv`; a.click();
  };
}


/* ---------- pedidos ---------- */
const semAc = t => String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const F = {q:'', vend:'', st:'', tipo:'', per:'mes', ap:''};
const COR = {'Pendente':'#c98a00','Pago':'#1f8a4c','Pagou parcial':'#2d6cdf','Não pagou':'#c0392b','Perda':'#555','Devolvido':'#8e44ad'};
function filtrados(){
  const q = semAc(F.q), qd = F.q.replace(/\D/g,'');
  return (F.ap ? DB.apagados : DB.pedidos).filter(p => (F.per !== 'mes' || String(p.data).slice(0,7) === mes) && (!F.vend || p.vendedor === F.vend) && (!F.st || p.status === F.st) && (!F.tipo || (p.tipo||'uso') === F.tipo)
    && (!q || semAc([p.numero,p.cliente,p.cidade,p.bairro,p.rota].join(' ')).includes(q) || (qd.length >= 3 && (String(p.cpf).replace(/\D/g,'').includes(qd) || String(p.telefone).replace(/\D/g,'').includes(qd)))))
    .sort((a,b) => String(b.criado||b.data).localeCompare(String(a.criado||a.data)));
}
function rPedidos(){
  const sts = [...new Set(DB.pedidos.map(p=>p.status))].sort();
  const sec = $('#s-pedidos');
  if (!sec.querySelector('#pQ')) sec.innerHTML = `<h2>Pedidos</h2><div class="card"><input id="pQ" placeholder="Buscar nº, cliente, CPF, telefone, cidade…">
    <div class="kpis" style="margin:8px 0 0"><select id="pV"></select><select id="pS"></select><select id="pT"><option value="">Uso e revenda</option><option value="uso">Uso próprio</option><option value="revenda">Revenda</option></select>
    <select id="pP"><option value="mes">Só o mês escolhido</option><option value="tudo">Todos os meses</option></select><select id="pA"><option value="">Pedidos ativos</option><option value="1">Pedidos apagados</option></select></div></div><div id="pRes"></div>`;
  $('#pV').innerHTML = `<option value="">Todos vendedores</option>` + vendedores().map(v=>`<option ${v===F.vend?'selected':''}>${esc(v)}</option>`).join('');
  $('#pS').innerHTML = `<option value="">Todos status</option>` + sts.map(v=>`<option ${v===F.st?'selected':''}>${esc(v)}</option>`).join('');
  $('#pQ').oninput = e => { F.q = e.target.value; lista(); };
  $('#pV').onchange = e => { F.vend = e.target.value; lista(); }; $('#pS').onchange = e => { F.st = e.target.value; lista(); };
  $('#pT').onchange = e => { F.tipo = e.target.value; lista(); }; $('#pP').onchange = e => { F.per = e.target.value; lista(); }; $('#pA').onchange = e => { F.ap = e.target.value; lista(); };
  lista();
  function lista(){
    const l = filtrados();
    const tot = r2(l.reduce((s,p)=>s+(p.aReceber||0),0)), rec = r2(l.reduce((s,p)=>s+(p.recebido||0)+(p.recebido2||0),0));
    $('#pRes').innerHTML = `<div class="kpis"><div class="kpi"><span>Pedidos</span><b>${l.length}</b></div><div class="kpi"><span>Vendido</span><b>${brl(tot)}</b></div><div class="kpi"><span>Recebido</span><b>${brl(rec)}</b></div><div class="kpi"><span>Falta receber</span><b>${brl(r2(l.reduce((s,p)=>s+falta(p),0)))}</b></div></div>
      <div class="card">${l.length ? tabela(['Nº','Data','Cliente','Vendedor','Status','$Total','$Falta'], l.slice(0,300).map(p=>`<tr data-id="${esc(p.id)}" style="cursor:pointer"><td><b>${esc(p.numero||'')}</b></td><td>${fmtData(p.data)}</td><td>${esc(p.cliente)}<div class="mut">${esc([p.bairro,p.cidade].filter(Boolean).join(' · '))}</div></td><td>${esc(p.vendedor)}</td><td><span class="pill" style="background:${COR[p.status]||'#888'}">${esc(p.status)}</span>${F.ap?' <span class="pill" style="background:#c0392b">Apagado</span>':''}${p.tipo==='revenda'?' <span class="pill" style="background:#2d6cdf">Revenda</span>':''}</td><td class="n">${brl(p.aReceber)}</td><td class="n">${brl(falta(p))}</td></tr>`)) + (l.length>300?'<p class="mut">Mostrando 300. Use a busca.</p>':'') : '<p class="mut">Nenhum pedido.</p>'}</div>`;
    $('#pRes').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) verPedido((F.ap ? DB.apagados : DB.pedidos).find(p=>p.id===tr.dataset.id)); };
  }
}
function verPedido(p){
  if (!p) return;
  const tel = String(p.telefone||'').replace(/\D/g,'');
  const mapa = p.lat ? `https://maps.google.com/?q=${p.lat},${p.lng}` : `https://maps.google.com/?q=${encodeURIComponent([p.endereco,p.bairro,p.cidade].filter(Boolean).join(', '))}`;
  abrirModal(`<h3 style="margin-top:0">Pedido ${esc(p.numero||'')} <span class="pill" style="background:${COR[p.status]||'#888'}">${esc(p.status)}</span></h3>
    <p><b>${esc(p.cliente)}</b>${p.cpf?` · CPF ${esc(p.cpf)}`:''}<br>${esc(p.telefone||'')}${(p.contatos||[]).map(c=>`<br><span class="mut">${esc(c.nome||c.tipo||'Contato')}: ${esc(c.numero)}</span>`).join('')}
    <br>${esc([p.endereco,p.bairro,p.cidade].filter(Boolean).join(' · '))}${p.referencia?`<br><span class="mut">Ref.: ${esc(p.referencia)}</span>`:''}</p>
    <p class="mut">${fmtData(p.data)} ${esc(p.hora||'')} · ${esc(p.vendedor)} · ${esc(p.rota||'')} · ${p.tipo==='revenda'?'Revenda':'Uso próprio'}${p.indicacao?` · Indicação: ${esc(p.indicacao)}`:''}</p>
    ${tabela(['Produto','$Qtd','$Dev','$Preço'], p.itens.map(i=>`<tr><td>${esc(i.nome)}<div class="mut">${esc(i.codigo||'')}</div></td><td class="n">${i.qtd}</td><td class="n">${i.dev||0}</td><td class="n">${brl(i.preco)}</td></tr>`))}
    <p>Tabela ${brl(p.totalTabela)} · <b>A pagar ${brl(p.aReceber)}</b><br>Entrada ${brl(p.entrada||0)} · Recebido ${brl((p.recebido||0)+(p.recebido2||0))} · <b>Falta ${brl(falta(p))}</b><br>Vencimento ${fmtData(p.vencimento)}${p.venc2?` · 2º venc. ${fmtData(p.venc2)}`:''}</p>
    ${(p.historico||[]).length?`<h4>Pagamentos</h4>`+tabela(['Data','Forma','Quem','$Valor'], p.historico.map(h=>`<tr><td>${fmtData(h.data)}</td><td>${esc(h.forma||'Dinheiro')}</td><td>${esc(h.por||p.vendedor)}</td><td class="n">${brl(h.valor)}</td></tr>`)):''}
    ${p.obs?`<p><b>Obs.:</b> ${esc(p.obs)}</p>`:''}${p.foto?.url?`<p><a href="${esc(p.foto.url)}" target="_blank">📷 Foto da cliente</a></p>`:''}${p.audio?.url?`<p><a href="${esc(p.audio.url)}" target="_blank">🎤 Áudio</a></p>`:''}
    <div class="btns">${tel?`<a class="btn sm" target="_blank" href="https://wa.me/55${tel.replace(/^55/,'')}">WhatsApp</a><a class="btn sec sm" href="tel:${tel}">Ligar</a>`:''}<a class="btn sec sm" target="_blank" href="${mapa}">Mapa</a><button class="btn sm" id="vpEdCli" style="background:#2d6cdf">✏️ Editar dados da cliente</button><button class="btn sec sm" onclick="document.getElementById('modal').classList.remove('on')">Fechar</button></div>`);
  $('#vpEdCli').onclick = () => editarCliente(p);
}


/* ---------- mapa ---------- */
let MAPA = null, CAM = null; const FM = {vend:'', per:'tudo', st:''};
function leaflet(){ if (window.L) return Promise.resolve(); return new Promise((ok, erro) => {
  const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(c);
  const s = document.createElement('script'); s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'; s.onload = ok; s.onerror = erro; document.head.appendChild(s); }); }
function rMapa(){
  const sec = $('#s-mapa');
  if (!sec.querySelector('#mDiv')) {
    sec.innerHTML = `<h2>Mapa geral dos pedidos</h2><div class="card"><div class="kpis" style="margin:0"><select id="mV"></select><select id="mS"><option value="">Todos status</option><option value="aberto">Em aberto</option><option value="atrasado">Atrasados</option><option value="Pago">Pagos</option></select>
      <select id="mP"><option value="tudo">Mapa geral · todos os pedidos</option><option value="mes">Só o mês escolhido</option></select></div><p class="mut" id="mInfo" style="margin:8px 0 0"></p></div>
      <div id="mDiv" style="position:relative;z-index:0;height:65vh;border-radius:14px;overflow:hidden;background:#ddd"></div>
      <p class="mut">🟡 pendente · 🔵 parcial · 🔴 atrasado/não pagou · 🟢 pago · ⚫ perda. Toque no ponto para ver o pedido.</p>`;
    $('#mS').onchange = e => { FM.st = e.target.value; pontos(); }; $('#mP').onchange = e => { FM.per = e.target.value; pontos(); };
    $('#mV').onchange = e => { FM.vend = e.target.value; pontos(); };
  }
  $('#mV').innerHTML = `<option value="">Todos vendedores</option>` + vendedores().map(v=>`<option ${v===FM.vend?'selected':''}>${esc(v)}</option>`).join('');
  leaflet().then(() => {
    if (!MAPA) { MAPA = L.map('mDiv').setView([-20.5,-54.6], 6); L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom:19, attribution:'© OpenStreetMap'}).addTo(MAPA); CAM = L.layerGroup().addTo(MAPA); }
    setTimeout(() => MAPA.invalidateSize(), 50); pontos();
  }).catch(() => toast('Não consegui carregar o mapa'));
}
function pontos(){
  if (!CAM) return; CAM.clearLayers(); const h = hoje();
  const l = DB.pedidos.filter(p => (FM.per !== 'mes' || String(p.data).slice(0,7) === mes) && (!FM.vend || p.vendedor === FM.vend)
    && (!FM.st || (FM.st === 'aberto' ? emAberto(p) : FM.st === 'atrasado' ? emAberto(p) && vencAtual(p) < h : p.status === FM.st)));
  const com = l.filter(p => p.lat && p.lng), b = [];
  com.forEach(p => { const atr = emAberto(p) && vencAtual(p) < h;
    const cor = atr || p.status === 'Não pagou' ? '#c0392b' : ({'Pago':'#1f8a4c','Pagou parcial':'#2d6cdf','Perda':'#333'})[p.status] || '#e0a800';
    const m = L.circleMarker([p.lat, p.lng], {radius:9, color:'#fff', weight:2, fillColor:cor, fillOpacity:.95}).addTo(CAM);
    m.bindPopup(`<b>${esc(p.cliente)}</b><br>${esc(p.numero||'')} · ${esc(p.vendedor)}<br>${esc([p.bairro,p.cidade].filter(Boolean).join(' · '))}<br>Falta ${brl(falta(p))} · ${esc(p.status)}<br><a href="#" data-id="${esc(p.id)}">Ver pedido</a> · <a target="_blank" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}">Rota</a>`);
    b.push([p.lat, p.lng]); });
  $('#mInfo').textContent = `${com.length} pedidos no mapa` + (l.length - com.length ? ` · ${l.length - com.length} sem localização` : '');
  if (b.length) MAPA.fitBounds(b, {padding:[30,30], maxZoom:15});
  $('#mDiv').onclick = e => { const a = e.target.closest('a[data-id]'); if (a) { e.preventDefault(); verPedido(DB.pedidos.find(p => p.id === a.dataset.id)); } };
}


/* ---------- semanas: dias de cada semana e juntar pedidos ---------- */
function rSemanas(){
  // semanas salvas na nuvem + as que só aparecem nos pedidos (ex.: a semana padrão do app, que nunca foi salva)
  const semMap = {}; DB.semanas.forEach(x => semMap[x.id] = {...x});
  DB.pedidos.forEach(p => { if (!p.semana || semMap[p.semana]) return; const v = DB.pedidos.filter(q => q.semana === p.semana).map(q => q.vencimento).sort();
    semMap[p.semana] = {id: p.semana, nome: p.semanaNome || p.semana, cobrar: v[Math.floor(v.length/2)] || '', soNosPedidos: true}; });
  const sem = Object.values(semMap).sort((a,b) => String(a.inicio||a.cobrar).localeCompare(String(b.inicio||b.cobrar)));
  const nome = id => (sem.find(s => s.id === id) || {}).nome || id || '—';
  const grupos = {};   // semana -> data -> pedidos
  DB.pedidos.forEach(p => { ((grupos[p.semana] ||= {})[p.data] ||= []).push(p); });
  const ids = [...new Set([...sem.map(s=>s.id), ...Object.keys(grupos)])];
  const opt = sel => sem.map(s => `<option value="${esc(s.id)}" ${s.id===sel?'selected':''}>${esc(s.nome)}${s.inicio?` · ${fmtData(s.inicio)} a ${fmtData(s.fim)}`:''} · cobrar ${fmtData(s.cobrar)}</option>`).join('');
  const ultS = sem.filter(x => !x.soNosPedidos).slice(-1)[0] || sem.slice(-1)[0];
  $('#s-semanas').innerHTML = `<h2>Semanas</h2><div class="btns" style="margin:0 0 10px"><button class="btn sm" id="wNova">+ Nova semana</button></div>`
    + `<p class="mut">Cada semana mostra os pedidos por dia. Para juntar um dia em outra semana, escolha a semana e toque em <b>Mover</b>. A data de cobrança dos pedidos sem pagamento muda junto.</p>` +
    ids.map(id => { const s = sem.find(x => x.id === id) || {id, nome: nome(id)}, g = grupos[id] || {};
      return `<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div><b style="font-size:17px">${esc(s.nome)}</b><div class="mut">${s.inicio?`${fmtData(s.inicio)} a ${fmtData(s.fim)}`:'dias ainda não definidos'} · cobrar ${fmtData(s.cobrar)}</div></div>${s.cobrar?`<button class="btn sec sm" data-se="${esc(id)}">Editar dias</button>`:''}</div>
        ${Object.keys(g).sort().map(d => `<div class="item" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><div style="flex:1;min-width:140px"><b>${fmtData(d)}</b> · ${g[d].length} pedido${g[d].length>1?'s':''}<div class="mut">${esc([...new Set(g[d].map(p=>p.vendedor))].join(', '))} · ${brl(g[d].reduce((a,p)=>a+(p.aReceber||0),0))}</div></div>
          <select data-ms="${esc(id)}|${d}" style="flex:1;min-width:160px">${opt(id)}</select><button class="btn sm" data-mv="${esc(id)}|${d}">Mover</button></div>`).join('') || '<p class="mut">Sem pedidos.</p>'}</div>`; }).join('');
  $('#s-semanas').onclick = async e => {
    const mv = e.target.closest('[data-mv]'), se = e.target.closest('[data-se]'), nv = e.target.closest('#wNova');
    if (nv) { const d = (x, n) => { const t = new Date(x + 'T12:00'); t.setDate(t.getDate() + n); return t.toISOString().slice(0,10); };
      const num = +((ultS?.nome||'').match(/\d+/)||[0])[0] + 1, hj = new Date(Date.now() - 3*36e5).toISOString().slice(0,10);
      const ini = ultS?.fim ? d(ultS.fim, 1) : hj;
      abrirModal(`<h3 style="margin-top:0">Nova semana</h3>${ultS?`<p class="mut">A ${esc(ultS.nome)} vai até ${fmtData(ultS.fim||'')}. Para encerrar antes, edite os dias dela primeiro.</p>`:''}<label>Nome</label><input id="wN" value="Semana ${num||1}">
        <div class="kpis" style="margin:8px 0"><div><label>Primeiro dia</label><input id="wI" type="date" value="${ini}"></div><div><label>Último dia</label><input id="wF" type="date" value="${d(ini,6)}"></div></div>
        <label>Data de cobrança</label><input id="wC" type="date" value="${ultS?.cobrar ? d(ultS.cobrar,7) : ''}">
        <div class="btns"><button class="btn sm" id="wOk">Criar semana</button><button class="btn sec sm" onclick="document.getElementById('modal').classList.remove('on')">Cancelar</button></div>`);
      $('#wOk').onclick = async () => { const inicio = $('#wI').value, fim = $('#wF').value, cobrar = $('#wC').value, nome = $('#wN').value.trim();
        if (!nome || !inicio || !fim || fim < inicio || !cobrar) { toast('Confira o nome, os dias e a cobrança.'); return; }
        const bate = sem.find(x => x.inicio && x.fim && x.inicio <= fim && x.fim >= inicio); if (bate) { toast(`Esses dias já estão na ${bate.nome}. Edite os dias dela primeiro.`); return; }
        const agora = new Date().toISOString(), id = 'w' + Date.now().toString(36);
        try { await gravar([{tipo:'semana', id, alterado:agora, dados:{id, nome, inicio, fim, cobrar, alterado:agora}}]); $('#modal').classList.remove('on'); toast(nome + ' criada'); render(); } catch(err){ toast('Não consegui criar.'); } };
      return; }
    if (mv) { const [de, d] = mv.dataset.mv.split('|'), para = $(`[data-ms="${mv.dataset.mv}"]`).value; if (para === de) { toast('Escolha outra semana.'); return; }
      const alvo = sem.find(s => s.id === para), ps = (grupos[de]||{})[d] || [], agora = new Date().toISOString();
      if (!confirm(`Mover ${ps.length} pedido(s) de ${fmtData(d)} para a ${alvo.nome}?`)) return;
      const itens = ps.map(p => { const n = {...p, semana: alvo.id, semanaNome: alvo.nome, alterado: agora}; if (!(p.historico||[]).some(h => h.valor > 0) && alvo.cobrar) n.vencimento = alvo.cobrar; return {tipo:'pedido', id:p.id, alterado:agora, dados:n}; });
      mv.disabled = true; mv.textContent = 'Movendo…';
      try { await gravar(itens); toast(`${itens.length} pedido(s) movidos para a ${alvo.nome}`); render(); } catch(err){ toast('Não consegui mover. Tente de novo.'); mv.disabled = false; mv.textContent = 'Mover'; }
    }
    if (se) { const s = sem.find(x => x.id === se.dataset.se);
      abrirModal(`<h3 style="margin-top:0">Editar ${esc(s.nome)}</h3><label>Nome</label><input id="wN" value="${esc(s.nome)}">
        <div class="kpis" style="margin:8px 0"><div><label>Primeiro dia</label><input id="wI" type="date" value="${esc(s.inicio||'')}"></div><div><label>Último dia</label><input id="wF" type="date" value="${esc(s.fim||'')}"></div></div>
        <label>Data de cobrança</label><input id="wC" type="date" value="${esc(s.cobrar||'')}">
        <div class="btns"><button class="btn sm" id="wOk">Salvar</button><button class="btn sec sm" onclick="document.getElementById('modal').classList.remove('on')">Cancelar</button></div>`);
      $('#wOk').onclick = async () => { const inicio = $('#wI').value, fim = $('#wF').value, cobrar = $('#wC').value;
        if (!inicio || !fim || fim < inicio || !cobrar) { toast('Confira os dias e a cobrança.'); return; }
        const agora = new Date().toISOString(), d = {...s, nome: $('#wN').value.trim() || s.nome, inicio, fim, cobrar, alterado: agora};
        try { await gravar([{tipo:'semana', id:s.id, alterado:agora, dados:d}]); $('#modal').classList.remove('on'); toast('Semana salva'); render(); } catch(err){ toast('Não consegui salvar.'); } };
    }
  };
}


/* ---------- revisão: confere se os pedidos e o vendido estão certos ---------- */
function cpfOk(c){ const d = String(c||'').replace(/\D/g,''); if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += +d[i] * (n + 1 - i); const r = s * 10 % 11; return r === 10 ? 0 : r; }; return dv(9) === +d[9] && dv(10) === +d[10]; }
function revisar(){
  const P = [], nums = {}, carga = {};
  const add = (p, grav, txt) => P.push({p, grav, txt});
  DB.pedidos.forEach(p => { if (p.numero) (nums[p.numero] ||= []).push(p); });
  for (const p of DB.pedidos) {
    const its = p.itens || [];
    if (!its.length) add(p, 'erro', 'Pedido sem produtos');
    its.forEach(i => { if (!(i.preco > 0)) add(p, 'erro', `${i.nome}: sem preço`); if (!(i.qtd > 0)) add(p, 'erro', `${i.nome}: quantidade zero`); if ((i.dev||0) > i.qtd) add(p, 'erro', `${i.nome}: devolveu mais do que levou`); });
    const tab = r2(its.reduce((s,i) => s + (i.qtd - (i.dev||0)) * i.preco, 0)), tab0 = r2(its.reduce((s,i) => s + i.qtd * i.preco, 0));
    if (Math.abs(tab - (p.totalTabela||0)) > 0.02 && Math.abs(tab0 - (p.totalTabela||0)) > 0.02) add(p, 'erro', `Total da tabela ${brl(p.totalTabela)} não bate com os produtos (${brl(tab)})`);
    const esp = r2(Math.max(0, (p.totalTabela||0) * 0.7 - (p.descExtra||0)));
    if (Math.abs(esp - (p.aReceber||0)) > 0.02) add(p, 'aviso', `Valor a pagar ${brl(p.aReceber)}; com 30%${p.descExtra?' e o desconto do vendedor':''} daria ${brl(esp)}`);
    const hist = r2((p.historico||[]).filter(h => !h.excluido).reduce((s,h) => s + (h.valor||0), 0)), rec = r2((p.recebido||0) + (p.recebido2||0));
    if (Math.abs(hist - rec) > 0.02) add(p, 'erro', `Recebido ${brl(rec)}, mas os pagamentos lançados somam ${brl(hist)}`);
    if (rec - (p.aReceber||0) > 0.02) add(p, 'aviso', `Pagou ${brl(rec - p.aReceber)} a mais do que devia`);
    const f = falta(p);
    if (/^Pago( |$)/.test(p.status||'') && f > 0.02) add(p, 'erro', `Status "${p.status}" mas ainda falta ${brl(f)}`);
    if ((p.status === 'Pendente' || p.status === 'Pagou parcial') && f <= 0.009 && (p.aReceber||0) > 0) add(p, 'aviso', `Já está todo pago mas o status é "${p.status}"`);
    if (!p.vencimento) add(p, 'erro', 'Sem data de cobrança');
    if (!p.semana) add(p, 'aviso', 'Sem semana');
    if (!p.vendedor) add(p, 'erro', 'Sem vendedor');
    const cd = String(p.cpf||'').replace(/\D/g,'');
    if (!cd) add(p, 'aviso', 'Sem CPF'); else if (cd !== '00000000000' && !cpfOk(cd)) add(p, 'aviso', `CPF inválido (${p.cpf})`);
    if (!String(p.telefone||'').replace(/\D/g,'') && !p.avista) add(p, 'aviso', 'Sem telefone');
    if (p.numero && nums[p.numero].length > 1) add(p, 'erro', `Número ${p.numero} repetido em ${nums[p.numero].length} pedidos`);
    if (p.status !== 'Devolveu') its.forEach(i => { if (i.codigo) carga[i.codigo] = (carga[i.codigo]||0) + i.qtd - (i.dev||0); });
  }
  return {P, vendidoPorCod: carga};
}
function rRevisao(){
  const {P, vendidoPorCod} = revisar(), L = DB.pedidos;
  const tab = r2(L.reduce((s,p)=>s+(p.totalTabela||0),0)), liq = r2(L.reduce((s,p)=>s+(p.aReceber||0),0));
  const rec = r2(L.reduce((s,p)=>s+(p.recebido||0)+(p.recebido2||0),0)), fal = r2(L.reduce((s,p)=>s+falta(p),0));
  const porV = {}; L.forEach(p => { const v = porV[p.vendedor||'—'] ||= {n:0, tab:0, liq:0, rec:0, fal:0}; v.n++; v.tab = r2(v.tab+(p.totalTabela||0)); v.liq = r2(v.liq+(p.aReceber||0)); v.rec = r2(v.rec+(p.recebido||0)+(p.recebido2||0)); v.fal = r2(v.fal+falta(p)); });
  const erros = P.filter(x => x.grav === 'erro'), avisos = P.filter(x => x.grav === 'aviso');
  const linha = x => `<tr data-id="${esc(x.p.id)}" style="cursor:pointer"><td><b>${esc(x.p.numero||'')}</b><div class="mut">${esc(x.p.cliente||'')} · ${esc(x.p.vendedor||'')}</div></td><td>${x.grav==='erro'?'🔴':'🟡'} ${esc(x.txt)}</td></tr>`;
  $('#s-revisao').innerHTML = `<h2>Revisão dos pedidos</h2>
    <div class="kpis"><div class="kpi"><span>Pedidos</span><b>${L.length}</b></div><div class="kpi"><span>Vendido (tabela)</span><b>${brl(tab)}</b></div><div class="kpi"><span>Vendido com 30%</span><b>${brl(liq)}</b></div><div class="kpi"><span>Recebido</span><b>${brl(rec)}</b></div><div class="kpi"><span>A receber</span><b>${brl(fal)}</b></div></div>
    <div class="card"><h3 style="margin-top:0">Conferência da conta</h3><p>${Math.abs(r2(liq - rec - fal)) <= 0.05 ? '✅ Vendido com 30% = recebido + a receber' : `⚠️ Vendido com 30% (${brl(liq)}) ≠ recebido + a receber (${brl(r2(rec+fal))}): diferença de ${brl(r2(liq-rec-fal))}, de pagamentos a mais`}</p>
      ${tabela(['Vendedor','$Pedidos','$Tabela','$Com 30%','$Recebido','$A receber'], Object.entries(porV).map(([v,x])=>`<tr><td><b>${esc(v)}</b></td><td class="n">${x.n}</td><td class="n">${brl(x.tab)}</td><td class="n">${brl(x.liq)}</td><td class="n">${brl(x.rec)}</td><td class="n">${brl(x.fal)}</td></tr>`))}
      <p class="mut">Na tela inicial do app, "Vendido na semana" mostra o valor de tabela (sem os 30%).</p></div>
    <div class="card"><h3 style="margin-top:0">${erros.length ? `🔴 ${erros.length} problema(s) para corrigir` : '✅ Nenhum erro nos pedidos'}</h3>${erros.length ? tabela(['Pedido','Problema'], erros.map(linha)) : ''}</div>
    <div class="card"><h3 style="margin-top:0">${avisos.length ? `🟡 ${avisos.length} aviso(s) para conferir` : '✅ Nenhum aviso'}</h3>${avisos.length ? tabela(['Pedido','Aviso'], avisos.slice(0,300).map(linha)) : ''}</div>`;
  $('#s-revisao').onclick = e => { const tr = e.target.closest('tr[data-id]'); if (tr) verPedido(DB.pedidos.find(p => p.id === tr.dataset.id)); };
}

/* ---------- produtos ---------- */
function rProdutos(){
  const ped = DB.pedidos.filter(p => String(p.data).slice(0,7) === mes), vend = {}, todos = {};
  const soma = (o, i) => { const k = i.codigo || i.nome; o[k] = o[k] || {nome:i.nome, q:0, v:0}; const q = i.qtd-(i.dev||0); o[k].q += q; o[k].v = r2(o[k].v + q*i.preco); };
  ped.forEach(p => p.itens.forEach(i => soma(vend, i))); DB.pedidos.forEach(p => p.itens.forEach(i => soma(todos, i)));
  const linhas = catalogo.map(c => { const t = todos[c.codigo]||{q:0}, m = vend[c.codigo]||{q:0,v:0}, carga = c.qtd ?? c.estoque ?? '';
    return {c, t, m, carga}; });
  let carga = {}; try { carga = JSON.parse(localStorage.getItem('rotaVestuario.v1'))?.carga || {}; } catch(e){}
  fetch('estoque.json',{cache:'no-cache'}).then(r=>r.json()).then(j=>{ if (j.carga) { carga = j.carga; desenha(); } }).catch(()=>{});
  const top = Object.values(vend).sort((a,b)=>b.q-a.q).slice(0,10);
  function desenha(){
    $('#s-produtos').innerHTML = `<h2>Produtos · ${nomeMes(mes)}</h2>
      <div class="card"><h3 style="margin-top:0">Mais vendidos no mês</h3>${top.length?tabela(['Produto','$Peças','$Valor'], top.map(t=>`<tr><td>${esc(t.nome)}</td><td class="n">${t.q}</td><td class="n">${brl(t.v)}</td></tr>`)):'<p class="mut">Sem vendas no mês.</p>'}</div>
      <div class="card"><h3 style="margin-top:0">Estoque da rota (carga − vendido em todos os pedidos)</h3>${tabela(['Cód.','Produto','$Preço','$Carga','$Vendido','$Sobra'], linhas.map(({c,t})=>{ const cg = carga[c.codigo]; const sob = cg==null?'':cg - t.q;
        return `<tr${sob!==''&&sob<=0?' class="late"':''}><td>${esc(c.codigo)}</td><td>${esc(c.nome)}</td><td class="n">${brl(c.preco)}</td><td class="n">${cg??'–'}</td><td class="n">${t.q}</td><td class="n"><b>${sob===''?'–':sob}</b></td></tr>`; }))}
      <p class="mut">"Vendido" soma todos os pedidos já enviados à nuvem, já descontando devoluções.</p></div>`;
  }
  desenha();
}

/* ---------- clientes ---------- */
function rClientes(){
  const m = {};
  DB.pedidos.forEach(p => { const k = String(p.cpf||'').replace(/\D/g,'') || semAc(p.cliente); const c = m[k] = m[k] || {k, p, nome:p.cliente, tel:p.telefone, cid:p.cidade, n:0, tot:0, falta:0, atr:0, ult:''};
    c.n++; c.tot = r2(c.tot + (p.aReceber||0)); c.falta = r2(c.falta + (emAberto(p)?falta(p):0)); if (emAberto(p) && vencAtual(p) < hoje()) c.atr++; if (p.data > c.ult) c.ult = p.data; });
  const l = Object.values(m).sort((a,b)=>b.falta-a.falta || b.tot-a.tot);
  $('#s-clientes').innerHTML = `<h2>Clientes (${l.length})</h2><div class="card"><input id="cQ" placeholder="Buscar cliente…"><div id="cRes"></div></div>`;
  const d = q => $('#cRes').innerHTML = tabela(['Cliente','Cidade','$Pedidos','$Comprou','$Deve','Última'], l.filter(c=>!q||semAc(c.nome+' '+c.cid).includes(semAc(q))).slice(0,300).map(c=>`<tr data-ck="${esc(c.k)}" style="cursor:pointer"${c.atr?' class="late"':''}><td><b>${esc(c.nome)}</b> <span style="color:#2d6cdf">✏️</span><div class="mut">${esc(c.tel||'')}</div></td><td>${esc(c.cid||'')}</td><td class="n">${c.n}</td><td class="n">${brl(c.tot)}</td><td class="n">${brl(c.falta)}</td><td>${fmtData(c.ult)}</td></tr>`));
  d(''); $('#cQ').oninput = e => d(e.target.value);
  $('#cRes').onclick = e => { const tr = e.target.closest('tr[data-ck]'); if (!tr) return; const c = l.find(x => x.k === tr.dataset.ck); if (c) editarCliente(c.p); };
}

/* ---------- editar dados da cliente (cadastro errado do vendedor) ---------- */
function editarCliente(p){
  const cpfD = String(p.cpf||'').replace(/\D/g,'');
  const mesma = q => cpfD && cpfD !== '00000000000' ? String(q.cpf||'').replace(/\D/g,'') === cpfD : q.id === p.id;
  const outros = DB.pedidos.filter(q => mesma(q));
  const C = [['cliente','Nome'],['cpf','CPF'],['nascimento','Nascimento','date'],['telefone','WhatsApp / telefone'],['cidade','Cidade'],['bairro','Bairro'],['endereco','Endereço'],['referencia','Referência']];
  abrirModal(`<h3 style="margin-top:0">Editar dados da cliente</h3>
    ${C.map(([k,r,t]) => `<label for="ec_${k}">${r}</label><input id="ec_${k}" ${t?`type="${t}"`:''} value="${esc(p[k]||'')}">`).join('')}
    ${outros.length > 1 ? `<label style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="ecTodos" checked style="width:auto"> Corrigir nos ${outros.length} pedidos desta cliente (mesmo CPF)</label>` : ''}
    <div class="btns"><button class="btn sm" id="ecOk">Salvar</button><button class="btn sec sm" onclick="document.getElementById('modal').classList.remove('on')">Cancelar</button></div>`);
  $('#ecOk').onclick = async () => {
    const novo = {}; C.forEach(([k]) => novo[k] = $('#ec_' + k).value.trim());
    if (!novo.cliente) { toast('Coloque o nome da cliente.'); return; }
    const alvo = $('#ecTodos')?.checked ? outros : [p], agora = new Date().toISOString();
    const itens = alvo.map(q => ({tipo:'pedido', id:q.id, alterado:agora, dados:{...q, ...novo, alterado:agora, editadoAdmin:agora}}));
    $('#ecOk').disabled = true; $('#ecOk').textContent = 'Salvando…';
    try { await gravar(itens); $('#modal').classList.remove('on'); toast(itens.length > 1 ? `Dados corrigidos em ${itens.length} pedidos` : 'Dados da cliente corrigidos'); render(); }
    catch(e){ toast('Não consegui salvar. Tente de novo.'); $('#ecOk').disabled = false; $('#ecOk').textContent = 'Salvar'; }
  };
}

/* ---------- vendedores ---------- */
function rVendedores(){
  const noMes = x => String(x||'').slice(0,7) === mes;
  const l = vendedores().map(v => { const ped = DB.pedidos.filter(p => p.vendedor === v && noMes(p.data)); const pg = pagamentos().filter(x => x.quem === v && noMes(x.data));
    return {v, n:ped.length, pecas: ped.reduce((s,p)=>s+p.itens.reduce((a,i)=>a+i.qtd-(i.dev||0),0),0), vend: r2(ped.reduce((s,p)=>s+(p.aReceber||0),0)), rec: r2(pg.reduce((s,x)=>s+x.valor,0)),
      gas: r2(DB.gastos.filter(g => (g.pagoPor||g.vendedor) === v && noMes(g.data)).reduce((s,g)=>s+g.valor,0)), rev: ped.filter(p=>p.tipo==='revenda').length}; }).sort((a,b)=>b.vend-a.vend);
  $('#s-vendedores').innerHTML = `<h2>Vendedores · ${nomeMes(mes)}</h2><div class="card">${tabela(['Vendedor','$Pedidos','$Revenda','$Peças','$Vendido','$Ticket médio','$Recebido','$Gastos'], l.map(x=>`<tr><td><b>${esc(x.v)}</b></td><td class="n">${x.n}</td><td class="n">${x.rev}</td><td class="n">${x.pecas}</td><td class="n">${brl(x.vend)}</td><td class="n">${brl(x.n?x.vend/x.n:0)}</td><td class="n">${brl(x.rec)}</td><td class="n">${brl(x.gas)}</td></tr>`),
    `<tr class="tot"><td>Total</td><td class="n">${l.reduce((s,x)=>s+x.n,0)}</td><td class="n">${l.reduce((s,x)=>s+x.rev,0)}</td><td class="n">${l.reduce((s,x)=>s+x.pecas,0)}</td><td class="n">${brl(l.reduce((s,x)=>s+x.vend,0))}</td><td></td><td class="n">${brl(l.reduce((s,x)=>s+x.rec,0))}</td><td class="n">${brl(l.reduce((s,x)=>s+x.gas,0))}</td></tr>`)}</div>`;
}

/* ---------- gastos ---------- */
function rGastos(){
  const l = DB.gastos.filter(g => String(g.data).slice(0,7) === mes).sort((a,b)=>String(b.data).localeCompare(String(a.data)));
  const fid = u => (String(u||'').match(/[-\w]{25,}/) || [''])[0];
  const thumb = (u, w) => fid(u) ? `https://drive.google.com/thumbnail?id=${fid(u)}&sz=w${w}` : u;
  const comFoto = l.filter(g => g.comprovante?.url).length, semEnvio = l.filter(g => g.comprovante && !g.comprovante.url).length;
  $('#s-gastos').innerHTML = `<h2>Gastos da rota · ${nomeMes(mes)}</h2>
    <div class="kpis"><div class="kpi"><span>Gastos</span><b>${l.length}</b></div><div class="kpi"><span>Total</span><b>${brl(l.reduce((s,g)=>s+g.valor,0))}</b></div><div class="kpi"><span>Com foto</span><b>${comFoto}</b></div>${semEnvio?`<div class="kpi"><span>Foto enviando</span><b>${semEnvio}</b></div>`:''}</div>
    ${l.length ? l.map(g => { const u = g.comprovante?.url;
      return `<div class="card" style="display:flex;gap:12px;align-items:center;padding:12px">
        ${u ? `<img src="${esc(thumb(u,200))}" data-gf="${esc(g.id)}" alt="Foto do gasto" style="width:72px;height:72px;object-fit:cover;border-radius:10px;cursor:pointer;flex:none;background:#eee" onerror="this.outerHTML='<a href=&quot;${esc(u)}&quot; target=&quot;_blank&quot; style=&quot;flex:none;width:72px;text-align:center&quot;>📷 Ver foto</a>'">`
          : `<div style="width:72px;height:72px;border-radius:10px;background:#f1efe9;display:flex;align-items:center;justify-content:center;flex:none;font-size:11px;text-align:center;color:#888">${g.comprovante ? '⏳ foto enviando' : 'sem foto'}</div>`}
        <div style="flex:1;min-width:0"><b>${esc(g.categoria||'Gasto')}</b> <span class="mut">${fmtData(g.data)}</span><div class="mut">${esc(g.descricao||g.obs||'')}</div><div class="mut">${esc(g.pagoPor||g.vendedor||'')}${g.rota?' · '+esc(g.rota):''}</div></div>
        <b style="flex:none">${brl(g.valor)}</b></div>`; }).join('') : '<div class="card"><p class="mut">Nenhum gasto no mês.</p></div>'}`;
  $('#s-gastos').onclick = e => { const im = e.target.closest('[data-gf]'); if (!im) return; const g = DB.gastos.find(x => x.id === im.dataset.gf), u = g.comprovante.url;
    abrirModal(`<h3 style="margin-top:0">${esc(g.categoria||'Gasto')} · ${brl(g.valor)}</h3><p class="mut">${fmtData(g.data)} · ${esc(g.pagoPor||g.vendedor||'')}${g.descricao?' · '+esc(g.descricao):''}</p>
      <img src="${esc(thumb(u,1200))}" alt="Foto do gasto" style="width:100%;border-radius:12px;background:#eee">
      <div class="btns"><a class="btn sm" target="_blank" href="${esc(u)}">Abrir no Drive</a><button class="btn sec sm" onclick="document.getElementById('modal').classList.remove('on')">Fechar</button></div>`); };
}

/* ---------- início ---------- */
if (C.url && C.senha) iniciar(); else telaLogin();
})();
