// Testa valores, faturas, parcelas e a leitura de extratos. node tools/test-extrato.mjs
import assert from 'node:assert/strict';
import * as M from '../js/money.js';
import { parseStatement } from '../js/extrato.js';
const ok = m => console.log('  ✓ ' + m), lat = s => Uint8Array.from([...s].map(c => c.charCodeAt(0))).buffer, utf = s => new TextEncoder().encode(s).buffer;

[['1.234,56', 1234.56], ['1234.56', 1234.56], ['1,234.56', 1234.56], ['38,5', 38.5], ['R$ 40', 40], ['-1.200', -1200], ['1.5', 1.5], ['−', null], ['', null], ['12.345.678,90', 12345678.9]].forEach(([s, v]) => assert.equal(M.parseMoney(s), v, s)); ok('valores nos formatos brasileiro e americano');
const a = { fecha: 3, vence: 10 }, b = { fecha: 25, vence: 5 }, c = { fecha: 31, vence: 8 };
assert.deepEqual(['2027-01-02', '2027-01-03', '2027-12-20'].map(d => M.invoiceOf(a, d)), ['2027-01', '2027-02', '2028-01']);
assert.deepEqual(['2027-01-24', '2027-01-25', '2027-11-30'].map(d => M.invoiceOf(b, d)), ['2027-02', '2027-03', '2028-01']);
assert.equal(M.invoiceOf(c, '2027-02-27'), '2027-03'); assert.equal(M.invoiceOf(c, '2027-02-28'), '2027-04'); assert.equal(M.invoiceClose(b, '2027-02'), '2027-01-25'); assert.equal(M.invoiceDue(b, '2027-02'), '2027-02-05'); ok('compra cai na fatura certa, inclusive na virada do ano e em fevereiro');
assert.deepEqual(M.split(100, 3), [33.34, 33.33, 33.33]); for (const [t, n] of [[499.9, 12], [0.1, 3], [1234.56, 7]]) assert.equal(M.r2(M.split(t, n).reduce((x, y) => x + y)), t); ok('parcelas somam exatamente o total');

const ofx = `OFXHEADER:100\nCHARSET:1252\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261228100000[-3:BRT]<TRNAMT>-38,50<FITID>A1<MEMO>Padaria S\xe3o Jo\xe3o &amp; Cia
<STMTTRN>\n<TRNTYPE>CREDIT</TRNTYPE>\n<DTPOSTED>20261205</DTPOSTED>\n<TRNAMT>6500.00</TRNAMT>\n<FITID>A2</FITID>\n<NAME>Salario</NAME>\n</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>2461.50<DTASOF>20261228</LEDGERBAL></STMTRS></OFX>`;
let r = parseStatement('x.ofx', lat(ofx));
assert.deepEqual(r.itens.map(x => [x.data, x.valor, x.descricao, x.chave]), [['2026-12-28', -38.5, 'Padaria São João & Cia', 'A1'], ['2026-12-05', 6500, 'Salario', 'A2']]); assert.deepEqual(r.saldo, { valor: 2461.5, data: '2026-12-28' }); assert.equal(r.cartao, false); ok('OFX com e sem fechamento de tags, acentos de Windows e saldo final');
r = parseStatement('n.csv', utf('Data,Valor,Identificador,Descrição\n05/12/2026,-120.00,abc-1,"Transferência enviada pelo Pix - Ana, Silva"\n06/12/2026,50.00,abc-2,Rendimento')); assert.deepEqual(r.itens.map(x => [x.data, x.valor, x.chave]), [['2026-12-05', -120, 'abc-1'], ['2026-12-06', 50, 'abc-2']]); assert.match(r.itens[0].descricao, /Ana, Silva/); ok('CSV de conta, com vírgula dentro da descrição');
r = parseStatement('f.csv', utf('date,title,amount\n2026-12-10,Uber *Trip,23.90\n2026-12-10,Uber *Trip,23.90\n2026-12-12,Pagamento recebido,-900.00')); assert.equal(r.cartao, true); assert.deepEqual(r.itens.map(x => x.valor), [-23.9, -23.9, 900]); assert.equal(new Set(r.itens.map(x => x.chave)).size, 3); ok('CSV de fatura: compra vira gasto e duas corridas iguais no mesmo dia não se confundem');
r = parseStatement('i.csv', lat('Extrato conta 123\nData;Hist\xf3rico;Cr\xe9dito;D\xe9bito\n01/12/26;SALDO ANTERIOR;1.000,00;\n02/12/26;Aluguel;;1.450,00\n03/12/26;Pix recebido;300,00;')); assert.deepEqual(r.itens.map(x => [x.data, x.valor, x.descricao]), [['2026-12-02', -1450, 'Aluguel'], ['2026-12-03', 300, 'Pix recebido']]); ok('CSV com crédito e débito separados, linhas extras e saldo ignorado');
r = parseStatement('s.txt', utf('28/12/2026;PIX QRS PADARIA;-12,00\n29/12/2026;UBER;-20,50')); assert.deepEqual(r.itens.map(x => [x.descricao, x.valor]), [['PIX QRS PADARIA', -12], ['UBER', -20.5]]); assert.equal(parseStatement('z', utf('nada aqui')).itens.length, 0); ok('arquivo sem cabeçalho e arquivo inválido');
console.log('Tudo certo.');
