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
  const db = {pedidos:[], gastos:[], depositos:[], lancamentos:[], conferencias:{}, excl};
  for (const it of j.itens) {
    if (excl.has(it.id) || !it.dados) continue;
    if (it.tipo === 'pedido' && !it.dados.teste) db.pedidos.push(it.dados);
    if (it.tipo === 'gasto' && !it.dados.teste) db.gastos.push(it.dados);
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
const ABAS = [['resumo','Resumo do mês'],['caixa','Caixa dos vendedores'],['pix','Pix'],['contas','Contas a pagar'],['cobrancas','Cobranças'],['relatorio','Relatório']];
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
  ({resumo:rResumo, caixa:rCaixa, pix:rPix, contas:rContas, cobrancas:rCobrancas, relatorio:rRelatorio})[aba]();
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

/* ---------- início ---------- */
if (C.url && C.senha) iniciar(); else telaLogin();
})();
