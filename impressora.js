/* Rota Vestuário – impressora térmica ESC/POS (80 mm ou 58 mm)
   Imprime direto pelo Bluetooth (Web Bluetooth) ou pelo app RawBT.
   Usa o mesmo cupom que o app monta em #cupom: substitui o window.print(). */
(() => {
'use strict';
const KEY = 'rotaImpressora.v1';
let C = {};
try { C = JSON.parse(localStorage.getItem(KEY)) || {}; } catch(e){ C = {}; }
C.modo ||= 'sistema';        // sistema | bluetooth | rawbt
C.largura ||= 80;            // 80 ou 58 mm
C.acento ||= 'sem';          // sem | cp850 | cp860
C.vias ||= 2;                // 2 = loja + cliente, 1 = só cliente
C.corte ??= true;
const salvar = () => { try { localStorage.setItem(KEY, JSON.stringify(C)); } catch(e){} };
const cols = () => C.largura === 58 ? 32 : 48;
const dots = () => C.largura === 58 ? 384 : 576;
const $ = s => document.querySelector(s);
function toast(m){ const t = $('#toast'); if (!t) return; t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', 3000); }

/* ---------- texto -> bytes ---------- */
const MAPA = {'·':'-','—':'-','–':'-','→':'->','…':'...','“':'"','”':'"','‘':"'",'’':"'",'✓':'v','✅':'','🔒':'',' ':' ','×':'x','−':'-','•':'*'};
const CP850 = {'Ç':0x80,'ü':0x81,'é':0x82,'â':0x83,'ä':0x84,'à':0x85,'ç':0x87,'ê':0x88,'ë':0x89,'è':0x8A,'ï':0x8B,'î':0x8C,'ì':0x8D,'Ä':0x8E,'É':0x90,'ô':0x93,'ö':0x94,'ò':0x95,'û':0x96,'ù':0x97,'Ö':0x99,'Ü':0x9A,'á':0xA0,'í':0xA1,'ó':0xA2,'ú':0xA3,'ñ':0xA4,'Ñ':0xA5,'ª':0xA6,'º':0xA7,'Á':0xB5,'Â':0xB6,'À':0xB7,'ã':0xC6,'Ã':0xC7,'Ê':0xD2,'Í':0xD6,'Ó':0xE0,'Ô':0xE2,'õ':0xE4,'Õ':0xE5,'Ú':0xE9};
const CP860 = {'Ç':0x80,'ü':0x81,'é':0x82,'â':0x83,'ã':0x84,'à':0x85,'Á':0x86,'ç':0x87,'ê':0x88,'Ê':0x89,'è':0x8A,'Í':0x8B,'Ô':0x8C,'ì':0x8D,'Ã':0x8E,'Â':0x8F,'É':0x90,'À':0x91,'È':0x92,'ô':0x93,'õ':0x94,'ò':0x95,'Ú':0x96,'ù':0x97,'Ì':0x98,'Õ':0x99,'Ü':0x9A,'á':0xA0,'í':0xA1,'ó':0xA2,'ú':0xA3,'ñ':0xA4,'Ñ':0xA5,'ª':0xA6,'º':0xA7,'Ó':0x9F,'Ò':0xA9};
const semAcento = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/º/g,'o').replace(/ª/g,'a');
function limpa(s){ return String(s||'').replace(/[·—–→…“”‘’✓✅🔒 ×−•]/g, c => MAPA[c] ?? '').replace(/[\u{1F000}-\u{1FFFF}☀-➿️]/gu, ''); }
function bytesTexto(s, acento){
  s = limpa(s); const tab = (acento || C.acento) === 'cp860' ? CP860 : (acento || C.acento) === 'cp850' ? CP850 : null;
  const out = [];
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    if (c < 128) out.push(c);
    else if (tab && tab[ch] != null) out.push(tab[ch]);
    else { const b = semAcento(ch); for (const x of b) { const k = x.charCodeAt(0); out.push(k < 128 ? k : 63); } }
  }
  return out;
}

/* ---------- montador ESC/POS ---------- */
class Esc {
  constructor(acento){ this.b = []; this.acento = acento || C.acento; this.raw(0x1B,0x40); this.raw(0x1B,0x74, this.acento === 'cp860' ? 3 : 2); }
  raw(...x){ this.b.push(...x); return this; }
  alinha(n){ return this.raw(0x1B,0x61,n); }            // 0 esq, 1 centro, 2 dir
  negrito(on){ return this.raw(0x1B,0x45,on?1:0); }
  tamanho(l, a){ return this.raw(0x1D,0x21,((l-1)<<4)|(a-1)); }
  txt(s){ this.b.push(...bytesTexto(s, this.acento)); return this; }
  ln(s=''){ return this.txt(s).raw(0x0A); }
  avanca(n=1){ return this.raw(0x1B,0x64,n); }
  traco(ch='-'){ return this.alinha(0).ln(ch.repeat(cols())); }
  quebra(s, w){ const out = []; for (const par of String(s).split('\n')) { let l = ''; for (const p of par.split(/\s+/).filter(Boolean)) { if (!l) l = p; else if ((l+' '+p).length <= w) l += ' '+p; else { out.push(l); l = p; } while (l.length > w) { out.push(l.slice(0,w)); l = l.slice(w); } } out.push(l); } return out; }
  par(s, w = cols()){ for (const l of this.quebra(limpa(s), w)) this.ln(l); return this; }
  duas(a, b, w = cols()){ a = limpa(a).trim(); b = limpa(b).trim(); const esp = w - a.length - b.length;
    if (esp >= 1) return this.ln(a + ' '.repeat(esp) + b);
    for (const l of this.quebra(a, w)) this.ln(l); return this.ln(' '.repeat(Math.max(0, w - b.length)) + b); }
  imagem(img, largura){                          // bitmap raster GS v 0
    const sw = img.naturalWidth || img.width, alvo = Math.min(dots(), largura || sw); const w0 = sw < alvo ? sw * Math.max(1, Math.round(alvo / sw)) : alvo; const w = Math.ceil(w0/8)*8;
    const h = Math.round((img.naturalHeight || img.height) * w0 / (img.naturalWidth || img.width));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0,0,w,h); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, w0, h);
    const px = g.getImageData(0,0,w,h).data, bw = w/8;
    // manda em faixas de 24 linhas: impressora com pouca memória não trava no meio do QR
    this.alinha(1);
    for (let y0=0; y0<h; y0 += 24) { const hh = Math.min(24, h - y0);
      this.raw(0x1D,0x76,0x30,0, bw & 255, bw >> 8, hh & 255, hh >> 8);
      for (let y=y0; y<y0+hh; y++) for (let xb=0; xb<bw; xb++) { let v = 0; for (let bit=0; bit<8; bit++) { const i = (y*w + xb*8 + bit)*4; if ((px[i]+px[i+1]+px[i+2])/3 < 128 && px[i+3] > 0) v |= 0x80 >> bit; } this.b.push(v); } }
    return this.raw(0x0A).alinha(0);
  }
  fim(){ this.avanca(4); if (C.corte) this.raw(0x1D,0x56,0x42,0x00); return Uint8Array.from(this.b); }
}

/* ---------- lê o cupom HTML do app e converte ---------- */
async function carregaImg(src){ return new Promise(ok => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; }); }
const texto = el => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('br').forEach(x => x.replaceWith('\n')); return (c.textContent || '').replace(/ /g,' ').replace(/[ \t]+/g,' ').trim(); };
async function viaParaEsc(via, e){
  const W = cols();
  for (const el of via.children) {
    const cl = el.classList, tag = el.tagName;
    if (tag === 'H1') { e.alinha(1).negrito(true).tamanho(2,2).par(texto(el), Math.floor(W/2)).tamanho(1,1).negrito(false).alinha(0); }
    else if (tag === 'HR') e.traco();
    else if (tag === 'IMG' && cl.contains('qr')) { if (C.qr !== 'nao') { const im = await carregaImg(el.src); if (im) e.imagem(im, Math.round(dots()*0.45)); } }
    else if (cl.contains('t')) e.alinha(1).negrito(true).par(texto(el)).negrito(false).alinha(0);
    else if (cl.contains('c')) e.alinha(1).par(texto(el)).alinha(0);
    else if (cl.contains('l')) { const [a,b] = el.children; const big = cl.contains('big'), bold = big || cl.contains('b');
      if (bold) e.negrito(true); if (big) e.tamanho(1,2); e.duas(texto(a), texto(b)); if (big) e.tamanho(1,1); if (bold) e.negrito(false); }
    else if (cl.contains('b') && !el.children.length) e.negrito(true).par(texto(el)).negrito(false);
    else if (cl.contains('av')) e.par(texto(el));
    else if (cl.contains('ass')) { e.avanca(3).alinha(1).ln('_'.repeat(Math.min(W, 34))).ln(texto(el)).alinha(0); }
    else if (cl.contains('g')) { for (const k of el.children) campo(k, e); }
    else if (el.querySelector && el.querySelector(':scope > .k')) campo(el, e);
    else { const t = texto(el); if (t) e.par(t); }
  }
}
function campo(el, e){ const k = el.querySelector('.k'), v = k && k.nextElementSibling; if (!k) return; const vt = texto(v);
  if ((texto(k).length + vt.length + 2) <= cols() && !vt.includes('\n')) { e.negrito(true).txt(texto(k) + ': ').negrito(false).ln(vt); }
  else { e.negrito(true).ln(texto(k)).negrito(false).par(vt); } }
async function cupomParaBytes(){
  let vias = [...document.querySelectorAll('#cupom .via')];
  if (C.vias === 1 && vias.length > 1) vias = vias.slice(-1);       // só a via da cliente
  const e = new Esc();
  for (let i=0; i<vias.length; i++) { await viaParaEsc(vias[i], e); if (i < vias.length-1) { e.avanca(4); if (C.corte) e.raw(0x1D,0x56,0x42,0x00); } }
  return e.fim();
}
function bytesTeste(){
  const e = new Esc('sem'); const W = cols();
  e.alinha(1).negrito(true).tamanho(2,2).ln('TESTE').tamanho(1,1).negrito(false).ln(`Impressora ${C.largura} mm - ${W} colunas`).alinha(0).traco();
  e.duas('Produto exemplo', 'R$ 99,90').negrito(true).tamanho(1,2).duas('TOTAL', 'R$ 99,90').tamanho(1,1).negrito(false).traco();
  e.ln('Acentos - veja qual saiu certo:');
  e.ln('1) Sem acento: acao, cobranca');
  e.raw(0x1B,0x74,2); e.b.push(...bytesTexto('2) PC850: ação, cobrança, Ç Ã É Ô\n', 'cp850'));
  e.raw(0x1B,0x74,3); e.b.push(...bytesTexto('3) PC860: ação, cobrança, Ç Ã É Ô\n', 'cp860'));
  e.raw(0x1B,0x74,2).traco('=');
  return e.fim();
}

/* ---------- envio: Bluetooth (BLE) ---------- */
const SERVICOS = ['000018f0-0000-1000-8000-00805f9b34fb','e7810a71-73ae-499d-8c15-faa9aef0c3f2','49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb','0000ffe0-0000-1000-8000-00805f9b34fb','0000fee7-0000-1000-8000-00805f9b34fb','0000ae30-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb','0000ffb0-0000-1000-8000-00805f9b34fb'];
let dev = null, car = null;
async function acharCaracteristica(server){
  const svs = await server.getPrimaryServices();
  for (const s of svs) { let cs = []; try { cs = await s.getCharacteristics(); } catch(e){ continue; }
    for (const c of cs) if (c.properties.write || c.properties.writeWithoutResponse) return c; }
  throw new Error('A impressora não aceitou dados por Bluetooth.');
}
async function conectar(escolher){
  if (!navigator.bluetooth) throw new Error('Este navegador não tem Bluetooth. Use o Chrome no Android, ou o modo RawBT.');
  if (!escolher && dev && dev.gatt.connected && car) return car;
  if (!escolher && !dev && navigator.bluetooth.getDevices) { try { const l = await navigator.bluetooth.getDevices(); dev = l.find(d => d.id === C.btId) || null; } catch(e){} }
  if (escolher || !dev) {
    dev = await navigator.bluetooth.requestDevice({acceptAllDevices: true, optionalServices: SERVICOS});
    C.btId = dev.id; C.btNome = dev.name || 'Impressora'; salvar();
  }
  const server = dev.gatt.connected ? dev.gatt : await dev.gatt.connect();
  car = await acharCaracteristica(server);
  return car;
}
async function enviarBle(bytes){
  const c = await conectar(false);
  const comResp = !c.properties.writeWithoutResponse;
  const pedaco = 180;
  for (let i=0; i<bytes.length; i += pedaco) {
    const parte = bytes.slice(i, i+pedaco);
    if (comResp) await c.writeValue(parte); else { await c.writeValueWithoutResponse(parte); await new Promise(r => setTimeout(r, 40)); }
  }
}
/* ---------- envio: app RawBT ---------- */
function enviarRawbt(bytes){
  let s = ''; for (let i=0; i<bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i+8192));
  location.href = 'intent:base64,' + btoa(s) + '#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;';
}
async function enviar(bytes){ if (C.modo === 'rawbt') return enviarRawbt(bytes); return enviarBle(bytes); }

/* ---------- modo Android com papel 80 mm: ajusta a página ---------- */
const est = document.createElement('style'); document.head.appendChild(est);
function cssPapel(){ est.textContent = C.largura === 80 ? '@media print{@page{size:80mm auto;margin:0}html,body{width:80mm!important}.cup{width:74mm!important;font-size:13px!important}.cup .qr{width:42mm!important;height:42mm!important}}' : ''; }
cssPapel();
/* ---------- substitui o window.print() quando o cupom está pronto ---------- */
const printOriginal = window.print.bind(window);
let ocupado = false;
window.print = async function(){
  const temCupom = document.querySelector('#cupom .via');
  if (C.modo === 'sistema' || !temCupom) return printOriginal();
  if (ocupado) return; ocupado = true;
  try { toast('Imprimindo…'); await enviar(await cupomParaBytes()); if (C.modo !== 'rawbt') toast('Impresso ✓'); }
  catch(e){
    if (e && e.name === 'NotFoundError') toast('Nenhuma impressora escolhida.');
    else { toast('Falhou: ' + (e && e.message || e)); car = null; if (confirm('Não consegui imprimir pela impressora térmica.\n\nImprimir pelo Android (modo antigo)?')) printOriginal(); }
  } finally { ocupado = false; }
};

/* ---------- configurações (entra na tela ⚙ do app) ---------- */
function htmlCfg(){
  return `<div id="impCfg"><h3>Impressora térmica</h3>
    <label>Como imprimir</label><select id="impModo">
      <option value="bluetooth" ${C.modo==='bluetooth'?'selected':''}>Bluetooth direto (impressora BLE)</option>
      <option value="rawbt" ${C.modo==='rawbt'?'selected':''}>App RawBT (Bluetooth comum, USB ou Wi-Fi)</option>
      <option value="sistema" ${C.modo==='sistema'?'selected':''}>Impressão do Android (PDF / serviço de impressão)</option></select>
    <div class="row"><div><label>Largura do papel</label><select id="impLarg"><option value="80" ${C.largura===80?'selected':''}>80 mm (48 colunas)</option><option value="58" ${C.largura===58?'selected':''}>58 mm (32 colunas)</option></select></div>
      <div><label>Vias</label><select id="impVias"><option value="2" ${C.vias===2?'selected':''}>2 (loja + cliente)</option><option value="1" ${C.vias===1?'selected':''}>1 (só cliente)</option></select></div></div>
    <div class="row"><div><label>Acentos</label><select id="impAc"><option value="sem" ${C.acento==='sem'?'selected':''}>Sem acento (funciona sempre)</option><option value="cp850" ${C.acento==='cp850'?'selected':''}>Com acento – PC850</option><option value="cp860" ${C.acento==='cp860'?'selected':''}>Com acento – PC860</option></select></div>
      <div><label>Cortar papel</label><select id="impCorte"><option value="1" ${C.corte?'selected':''}>Sim (guilhotina)</option><option value="0" ${!C.corte?'selected':''}>Não</option></select></div></div>
    <label>QR Code do Pix na nota</label><select id="impQr"><option value="sim" ${C.qr!=='nao'?'selected':''}>Imprimir</option><option value="nao" ${C.qr==='nao'?'selected':''}>Não imprimir (só chave Pix escrita)</option></select>
    <p class="mut" id="impSt">${C.modo==='bluetooth' ? (C.btNome ? 'Impressora: <b>'+C.btNome.replace(/[<>&]/g,'')+'</b>' : 'Nenhuma impressora pareada ainda.') : C.modo==='rawbt' ? 'Instale o app <b>RawBT</b> na Play Store e escolha a impressora nele.' : 'Usa a tela de impressão do Android.'}</p>
    <div class="btns">${C.modo==='bluetooth'?'<button class="btn sec" id="impCon">🔗 Conectar impressora</button>':''}${C.modo!=='sistema'?'<button class="btn sec" id="impTeste">🖨 Imprimir teste</button>':''}</div></div>`;
}
function ligarCfg(){
  const box = $('#impCfg'); if (!box) return;
  const muda = () => { C.modo = $('#impModo').value; C.largura = +$('#impLarg').value; C.vias = +$('#impVias').value; C.acento = $('#impAc').value; C.corte = $('#impCorte').value === '1'; C.qr = $('#impQr').value; salvar(); cssPapel(); };
  box.querySelectorAll('select').forEach(s => s.onchange = () => { const m = C.modo; muda(); if (m !== C.modo) { box.outerHTML = htmlCfg(); ligarCfg(); } });
  if ($('#impCon')) $('#impCon').onclick = async () => { try { await conectar(true); toast('Conectado: ' + C.btNome); $('#impSt').innerHTML = 'Impressora: <b>' + C.btNome.replace(/[<>&]/g,'') + '</b>'; } catch(e){ toast(e.name === 'NotFoundError' ? 'Nenhuma escolhida.' : 'Não conectou: ' + e.message); } };
  if ($('#impTeste')) $('#impTeste').onclick = async () => { try { toast('Imprimindo teste…'); await enviar(bytesTeste()); } catch(e){ toast(e.name === 'NotFoundError' ? 'Nenhuma impressora escolhida.' : 'Falhou: ' + e.message); car = null; } };
}
const mbox = $('#mbox');
if (mbox) new MutationObserver(() => {
  const h = mbox.querySelector('h3'); if (!h || h.textContent.trim() !== 'Configurações' || $('#impCfg')) return;
  const alvo = [...mbox.querySelectorAll('h3')].find(x => x.textContent.trim() === 'Semanas de cobrança');
  if (alvo) alvo.insertAdjacentHTML('beforebegin', htmlCfg()); else mbox.insertAdjacentHTML('beforeend', htmlCfg());
  ligarCfg();
}).observe(mbox, {childList: true});
window.ImpressoraRota = {config: C, cupomParaBytes, bytesTeste};
})();
