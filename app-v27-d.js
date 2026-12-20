    `7. ACEITE. Este termo é feito de forma livre, amigável e transparente entre as partes. Ao assinar, a cliente confirma que leu, entendeu e concorda com todos os produtos, valores e condições acima. As assinaturas eletrônicas da cliente e do(a) vendedor(a) têm o mesmo valor de uma assinatura no papel (Lei 14.063/2020 e MP 2.200-2/2001, art. 10, § 2º), e este documento pode ser usado para comprovar o compromisso, inclusive para fins legais.`;
}
// notinha do pedido em texto (1ª página do contrato, igual à nota impressa). Vai junto no código de verificação.
function notaTexto(p){
  const W = 40, R = v => brl(v).replace(/\s/g,' '), cen = t => ' '.repeat(Math.max(0, Math.floor((W - t.length)/2))) + t;
  const duas = (a, b) => { a = String(a); b = String(b); const e = W - a.length - b.length; return e >= 1 ? a + ' '.repeat(e) + b : a + '\n' + ' '.repeat(Math.max(0, W - b.length)) + b; };
  const qb = t => { const out = []; for (const par of String(t).split('\n')) { let l = ''; for (const w of par.split(/\s+/).filter(Boolean)) { if (!l) l = w; else if ((l + ' ' + w).length <= W) l += ' ' + w; else { out.push(l); l = w; } } out.push(l); } return out.join('\n'); };
  const hr = '-'.repeat(W), rev = p.tipo === 'revenda', bruto = r2(p.itens.reduce((s,i)=>s+i.qtd*i.preco,0));
  const m = String(p.numero||'').match(/^\d+-(\d{2})-(\d{2})$/);
