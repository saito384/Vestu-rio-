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
  carrinho = []; descExtra = 0; renderCarrinho();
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
      itens: carrinho.map(i => ({...i})), totalTabela: tot, aReceber: r2(tot*(1-DESC) - descExtra), descExtra: descExtra || 0,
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


/* ---------- arredondar / desconto do vendedor no pedido ---------- */
function ajustarValor(base){
  const min = r2(base*(1-LIM_DESC));
  abrirModal(`<h3>Arredondar valor</h3><p class="mut">Valor com 30%: <b>${brl(base)}</b>. Digite quanto a cliente vai pagar (mínimo ${brl(min)}).</p>
    <label for="avF">Valor final (R$)</label><input id="avF" inputmode="decimal" value="${String(r2(base - descExtra)).replace('.',',')}">
    <div class="btns">${[Math.floor(base/10)*10, Math.floor(base/5)*5, Math.floor(base)].filter((v,i,a)=>v>=min&&v<base&&a.indexOf(v)===i).map(v=>`<button class="btn sec sm" data-av="${v}">${brl(v)}</button>`).join('')}</div>
    <div class="btns"><button class="btn sec" id="avZ">Sem desconto</button><button class="btn ok" id="avOkV" style="flex:1">Aplicar</button></div>`);
  document.querySelectorAll('#mbox [data-av]').forEach(b => b.onclick = () => { $('#avF').value = String(b.dataset.av).replace('.',','); });
  $('#avZ').onclick = () => { descExtra = 0; fecharModal(); renderCarrinho(); };
  $('#avOkV').onclick = () => { const v = r2(num($('#avF').value)); if (!(v >= min && v <= base)) { toast(`O valor tem que ficar entre ${brl(min)} e ${brl(base)}.`); return; }
    descExtra = r2(base - v); fecharModal(); renderCarrinho(); toast(descExtra ? `Desconto de ${brl(descExtra)} aplicado` : 'Sem desconto'); };
}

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
    <label for="eSem">Semana</label><select id="eSem">${D.semanas.map(s=>`<option value="${esc(s.id)}" ${s.id===p.semana?'selected':''}>${esc(s.nome)} · ${fmtData(semDatas(s).ini)} a ${fmtData(semDatas(s).fim)}</option>`).join('')}</select>
    <div class="g2"><div>${campo('eVenc','Data da cobrança',p.vencimento,'date')}</div><div><label for="eTipo">Tipo</label><select id="eTipo"><option value="uso" ${p.tipo!=='revenda'?'selected':''}>Uso próprio</option><option value="revenda" ${p.tipo==='revenda'?'selected':''}>Revenda</option></select></div></div>
    <h4 style="margin:14px 0 4px">Produtos</h4><div id="eIts"></div>
    <input id="edBusca" placeholder="+ Adicionar produto (buscar)"><div class="results" id="edRes"></div>
    <div class="tot"><span>Total tabela</span><b id="eTot"></b></div>
    <label for="eDesc">Desconto do vendedor (R$)</label><input id="eDesc" inputmode="decimal" value="${p.descExtra ? String(p.descExtra).replace('.',',') : ''}" placeholder="0,00">
    <div class="tot"><span>Valor a pagar</span><b id="ePag"></b></div>
    ${pago ? `<p class="mut">Já pago: ${brl(pago)}</p>` : ''}
    ${campo('eObs','Observação',p.obs)}
    <div class="btns"><button class="btn sec" id="eX">Cancelar</button><button class="btn acc" id="eOk">Salvar alterações</button></div>`);
  const desenha = () => {
    $('#eIts').innerHTML = its.map((i,k) => `<div class="item"><div><b>${esc(i.nome)}</b><div class="mut">${esc(i.codigo||'')}</div></div><div style="display:flex;gap:6px;align-items:center">
      <input data-q="${k}" inputmode="numeric" value="${i.qtd}" style="width:52px;text-align:center"> × <input data-p="${k}" inputmode="decimal" value="${String(i.preco).replace('.',',')}" style="width:82px"><button class="btn sec sm" data-r="${k}">🗑</button></div></div>`).join('') || '<p class="mut">Sem produtos.</p>';
    const t = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0)); $('#eTot').textContent = brl(t); $('#ePag').textContent = brl(r2(t*(1-DESC) - num($('#eDesc')?.value || '0')));
  };
  desenha();
  $('#eIts').oninput = e => { const q = e.target.dataset.q, pr = e.target.dataset.p;
    if (q != null) its[+q].qtd = Math.max(0, parseInt(e.target.value) || 0); if (pr != null) its[+pr].preco = num(e.target.value);
    const t = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0)); $('#eTot').textContent = brl(t); $('#ePag').textContent = brl(r2(t*(1-DESC) - num($('#eDesc')?.value || '0'))); };
  $('#eIts').onclick = e => { const r = e.target.closest('[data-r]'); if (r) { its.splice(+r.dataset.r, 1); desenha(); } };
  const semAcE = t => String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  $('#edBusca').oninput = e => { const q = semAcE(e.target.value).trim();
    $('#edRes').innerHTML = q ? D.catalogo.filter(c => semAcE(c.nome).includes(q) || semAcE(c.codigo).includes(q)).slice(0,8).map(c => `<div data-c="${esc(c.codigo)}"><span>${esc(c.nome)}</span><b>${brl(c.preco)}</b></div>`).join('') : ''; };
  $('#edRes').onclick = e => { const d = e.target.closest('[data-c]'); if (!d) return; const c = D.catalogo.find(x => x.codigo === d.dataset.c);
    const j = its.find(i => i.codigo === c.codigo); if (j) j.qtd++; else its.push({codigo:c.codigo, nome:c.nome, qtd:1, preco:c.preco});
    $('#edBusca').value = ''; $('#edRes').innerHTML = ''; desenha(); };
  $('#eDesc').oninput = () => { const t = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0)); $('#ePag').textContent = brl(r2(t*(1-DESC) - num($('#eDesc').value || '0'))); };
  $('#eSem').onchange = e => { const s = D.semanas.find(x => x.id === e.target.value); if (s && !p.historico.some(h=>h.valor>0)) $('#eVenc').value = s.cobrar; };
  $('#eX').onclick = fecharModal;
  $('#eOk').onclick = () => {
    its = its.filter(i => i.qtd > 0);
    if (!$('#eCli').value.trim()) { toast('Coloque o nome da cliente.'); return; }
    if (!its.length) { toast('O pedido precisa de pelo menos um produto.'); return; }
    if (its.some(i => !i.preco)) { toast('Tem produto sem preço.'); return; }
    Object.assign(p, {cliente: $('#eCli').value.trim(), cpf: $('#eCpf').value.trim(), telefone: $('#eTel').value.trim(), cidade: $('#eCid').value.trim(), bairro: $('#eBai').value.trim(),
      endereco: $('#eEnd').value.trim(), referencia: $('#eRef').value.trim(), vencimento: $('#eVenc').value || p.vencimento, semana: $('#eSem').value || p.semana, semanaNome: nomeSem($('#eSem').value || p.semana) || p.semanaNome, tipo: $('#eTipo').value, obs: $('#eObs').value.trim()});
    p.itens = its.map(i => ({...i, dev: Math.min(i.dev||0, i.qtd)}));
    p.totalTabela = r2(its.reduce((s,i)=>s+i.qtd*i.preco,0));
    const dsc = r2(num($('#eDesc').value || '0')), base = r2(p.totalTabela*(1-DESC));
    if (dsc < 0 || dsc > r2(base*LIM_DESC)) { toast(`Desconto máximo: ${brl(r2(base*LIM_DESC))}`); return; }
    p.descExtra = dsc; p.aReceber = r2(base - dsc);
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
