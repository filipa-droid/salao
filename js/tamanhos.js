// Tamanhos de embalagem conhecidos (ditos pela dona ou confirmados em lojas, dez. 2026). Só entram os que se vendem num único tamanho:
// os que têm vários perguntam-se; Got2Be Curlz é o creme (o gel tem 150 ml); Session e Silhouette pelo preço pago; Redken, Olaplex, Braé e Gota Dourada são os tamanhos que a dona usa. Servem de proposta: o que conta é o campo «Tamanho» do produto.
import { norm } from './util.js';
const T = [
  [/oxidante (farmavita|subrina)|dia activateur/, '1000 ml'],
  [/^farmavita \d/, '100 g'], [/^subrina permanente \d/, '100 g'], [/^subrina demi \d/, '60 ml'],
  [/^dia ?light|dia ?color \d/, '60 ml'], [/^koleston \d/, '60 ml'], [/^majirel booster/, '60 ml'],
  [/^crazy color/, '100 ml'], [/^chroma id/, '300 ml'], [/^blond studio 9/, '500 g'], [/^blond me clay/, '350 g'],
  [/osis\+? (flatliner|grip|velvet|freeze pump)/, '200 ml'], [/osis\+? (super shield|texture craft|tipsy twirl|sparkler)/, '300 ml'],
  [/oil reflections light/, '100 ml'], [/hair protein leave/, '80 g'], [/aunt jackie.?s curl.*custard/, '426 g'],
  [/^(shampoo|condicionador|mascara) (all soft|abc|amino.?mint|volume injection)/, '1 L'], [/redken volume boost/, '250 ml'],
  [/osis\+? session/, '300 ml'], [/silhouette espuma/, '200 ml'], [/honey dipp?/, '355 ml'], [/aunt jackie.?s gelatina/, '426 g'], [/^got2be curlz$/, '200 ml'],
  [/olaplex n.?4p/, '250 ml'], [/olaplex n.?4c/, '1 L'], [/divine shampoo/, '1 L'], [/^gota dourada/, '120 ml'],
];
export const tamConhecido = p => { const n = norm((p && p.nome) || '').trim(), x = T.find(([r]) => r.test(n)); return x ? x[1] : ''; };
