  document.querySelectorAll('#page [data-vc]').forEach(el => el.onclick = ev => { ev.preventDefault(); verComprovante(p.historico[+el.dataset.vc].comprovante, fecharModal); });
  document.querySelectorAll('#page [data-ac]').forEach(el => el.onclick = async ev => { ev.preventDefault(); const r = await escolherComprovante(p); if (r) { p.historico[+el.dataset.ac].comprovante = r; p.alterado = new Date().toISOString(); save(); telaAcerto(p); } });
  if ($('#pgEdit')) $('#pgEdit').onclick = () => { const ed = p.historico.map((h,k)=>({h,k})).filter(x => x.h.valor > 0 && !x.h.verificado && !x.h.via);
    if (ed.length === 1) return edPg(ed[0].k);
    abrirModal(`<h3>Qual pagamento corrigir?</h3>${ed.map(({h,k}) => `<button class="btn sec full" data-epc="${k}" style="margin-bottom:8px;justify-content:space-between"><span>${ICF[h.forma]||'💵'} ${esc(h.forma||'Dinheiro')} · ${fmtData(h.data)}</span><b>${brl(h.valor)}</b></button>`).join('')}<div class="btns"><button class="btn sec full" id="epcX">Cancelar</button></div>`);
    $('#epcX').onclick = fecharModal; document.querySelectorAll('#mbox [data-epc]').forEach(b => b.onclick = () => edPg(+b.dataset.epc)); };
  document.querySelectorAll('#page [data-ep]').forEach(el => el.onclick = () => edPg(+el.dataset.ep));
  function edPg(k){ const h = p.historico[k]; if (!h || h.verificado || h.via) return;
    const formas = ['Dinheiro','Pix','Cartão de débito','Cartão de crédito'];
    abrirModal(`<h3>Editar pagamento</h3><p class="mut">${fmtData(h.data)}${h.por ? ' · ' + esc(h.por) : ''} · ${esc(h.tipo || '')}</p>
      <label for="epF">Forma de pagamento</label><select id="epF">${formas.map(f => `<option ${f === (h.forma || 'Dinheiro') ? 'selected' : ''}>${f}</option>`).join('')}</select>
      <label for="epV">Valor (R$)</label><input id="epV" inputmode="decimal" value="${String(h.valor).replace('.', ',')}">
      <div class="btns"><button class="btn sec" id="epX">Cancelar</button><button class="btn bad" id="epDel">Excluir</button><button class="btn ok" id="epOk" style="flex:1">Salvar</button></div>`);
    const aplica = novo => { const seg = /2ª/.test(h.tipo || '');
      const d = r2(novo - h.valor); if (seg) p.recebido2 = r2(Math.max(0, (p.recebido2 || 0) + d)); else p.recebido = r2(Math.max(0, (p.recebido || 0) + d));
      if (h.tipo === 'Entrada' || h.tipo === 'À vista') p.entrada = r2(Math.max(0, (p.entrada || 0) + d)); };
    $('#epX').onclick = fecharModal;
    $('#epOk').onclick = () => { const v = r2(num($('#epV').value)); if (!(v > 0)) { toast('Valor inválido.'); return; }
      aplica(v); h.valor = v; h.forma = $('#epF').value; if (h.forma !== 'Pix') delete h.comprovante; h.editado = new Date().toISOString();
      recalcStatus(p); p.alterado = new Date().toISOString(); save(); fecharModal(); telaAcerto(p); toast('Pagamento corrigido'); };
    $('#epDel').onclick = () => { if (!confirm('Excluir este pagamento?')) return; aplica(0); h.valor = 0; h.excluido = true; h.editado = new Date().toISOString();
      recalcStatus(p); p.alterado = new Date().toISOString(); save(); fecharModal(); telaAcerto(p); toast('Pagamento excluído'); };
  }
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
