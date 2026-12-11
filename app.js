// Elite Coach — app genérico (PWA). Não tem nenhum dado de cliente: o plano vem do arquivo HTML que o treinador
// envia (<script id="plano" type="application/json">) e tudo fica no IndexedDB deste celular.
'use strict';

const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...filhos) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const f of filhos) if (f != null) e.append(f);
  return e;
};

// ---------- IndexedDB ----------
const banco = new Promise((ok, erro) => {
  const r = indexedDB.open('elite-coach', 1);
  r.onupgradeneeded = () => {
    const db = r.result;
    db.createObjectStore('plano');
    const s = db.createObjectStore('registros', { keyPath: 'id', autoIncrement: true });
    s.createIndex('chave', 'chave');
  };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => erro(r.error);
});
async function tx(loja, modo, fn) {
  const db = await banco;
  return new Promise((ok, erro) => {
    const t = db.transaction(loja, modo), s = t.objectStore(loja);
    const req = fn(s);
    t.oncomplete = () => ok(req && req.result);
    t.onerror = () => erro(t.error);
  });
}
const lerPlano = () => tx('plano', 'readonly', s => s.get('atual'));
const salvarPlano = p => tx('plano', 'readwrite', s => s.put(p, 'atual'));
const todosRegistros = () => tx('registros', 'readonly', s => s.getAll());
const addRegistro = r => tx('registros', 'readwrite', s => s.add(r));
const apagarRegistro = id => tx('registros', 'readwrite', s => s.delete(id));

// ---------- estado ----------
let plano = null, diaAtual = 0;
const hoje = () => new Date().toISOString().slice(0, 10);
const chaveDe = e => e.exercicio ? `${e.exercicio}/${e.variacao || ''}` : e.nome;
const nSeries = sr => { const m = String(sr || '').match(/\d+/); return m ? Math.min(+m[0], 10) : 3; };

// ---------- abrir plano ----------
async function abrirArquivo(ev) {
  const f = ev.target.files[0]; ev.target.value = '';
  if (!f) return;
  const aviso = $('#aviso');
  try {
    const html = await f.text();
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const s = doc.getElementById('plano');
    if (!s) throw new Error('Este arquivo não tem plano para o app. Peça ao treinador o HTML de biomecânica atualizado.');
    const resumo = JSON.parse(s.textContent);
    if (!String(resumo.formato || '').startsWith('elite-coach-plano/')) throw new Error('Formato de plano desconhecido.');
    await salvarPlano({ resumo, html, aberto_em: new Date().toISOString() });
    aviso.hidden = true;
    await iniciar();
  } catch (e) {
    aviso.textContent = e.message || 'Não consegui ler o arquivo.';
    aviso.hidden = false;
    mostrar('inicio');
  }
}

function mostrar(tela) {
  for (const t of document.querySelectorAll('.tela')) t.hidden = t.id !== 'tela-' + tela;
  window.scrollTo(0, 0);
}

// ---------- treino do dia ----------
async function iniciar() {
  const p = await lerPlano();
  if (!p) { mostrar('inicio'); return; }
  plano = p;
  const r = p.resumo;
  $('#quem').textContent = `${r.cliente.nome || 'Atleta'} · plano de ${r.gerado_em.split('-').reverse().join('/')}`;
  const abas = $('#abas'); abas.replaceChildren();
  r.dias.forEach((d, i) => abas.append(el('button', {
    type: 'button', 'aria-pressed': String(i === diaAtual),
    onclick: () => { diaAtual = i; iniciar(); }
  }, `Treino ${d.codigo}`)));
  await desenharDia();
  mostrar('treinos');
}

async function desenharDia() {
  const d = plano.resumo.dias[diaAtual] || plano.resumo.dias[0];
  const regs = await todosRegistros();
  const lista = $('#lista');
  lista.replaceChildren(el('p', { class: 'info' }, [d.dia_semana, d.foco].filter(Boolean).join(' · ')));
  for (const e of d.exercicios) {
    const chave = chaveDe(e);
    const meus = regs.filter(x => x.chave === chave);
    const deHoje = meus.filter(x => x.data === hoje());
    const anteriores = meus.filter(x => x.data !== hoje());
    const ult = anteriores.length ? anteriores[anteriores.length - 1].data : null;
    const ultimas = ult ? anteriores.filter(x => x.data === ult) : [];
    const cx = el('div', { class: 'ex' },
      el('h3', {}, e.nome),
      el('p', { class: 'info' }, `${e.series_reps} · RPE ${e.rpe}` + (e.descanso_s ? ` · descanso ${e.descanso_s} s` : '')),
      ultimas.length ? el('p', { class: 'ultima' },
        `Última vez (${ult.split('-').reverse().join('/')}): ` + ultimas.map(x => `${x.carga} kg × ${x.reps}`).join(', ')) : null);
    for (let n = 1; n <= nSeries(e.series_reps); n++) {
      const feito = deHoje.find(x => x.serie === n);
      const ref = ultimas.find(x => x.serie === n) || ultimas[ultimas.length - 1];
      const carga = el('input', { type: 'number', inputmode: 'decimal', step: '0.5', min: '0', placeholder: 'kg',
        'aria-label': `Carga da série ${n}` });
      const reps = el('input', { type: 'number', inputmode: 'numeric', min: '0', placeholder: 'reps',
        'aria-label': `Repetições da série ${n}` });
      if (feito) { carga.value = feito.carga; reps.value = feito.reps; }
      else if (ref) { carga.placeholder = `${ref.carga} kg`; reps.placeholder = `${ref.reps}`; }
      const linha = el('div', { class: 'serie' + (feito ? ' feita' : '') }, el('span', {}, `${n}ª`), carga, reps);
      const ok = el('button', { type: 'button', 'aria-label': `Registrar série ${n}` }, '✓');
      ok.addEventListener('click', async () => {
        if (linha.classList.contains('feita')) {
          const id = Number(linha.dataset.id || (feito && feito.id));
          if (id) await apagarRegistro(id);
          linha.classList.remove('feita'); delete linha.dataset.id;
          return;
        }
        const c = parseFloat((carga.value || (ref ? ref.carga : '')).toString().replace(',', '.'));
        const r = parseInt(reps.value || (ref ? ref.reps : ''), 10);
        if (!(c >= 0) || !(r > 0)) { (isNaN(c) ? carga : reps).focus(); return; }
        carga.value = c; reps.value = r;
        const id = await addRegistro({ data: hoje(), dia: plano.resumo.dias[diaAtual].codigo, chave, nome: e.nome,
          serie: n, carga: c, reps: r, quando: new Date().toISOString() });
        linha.dataset.id = id; linha.classList.add('feita');
        if (e.descanso_s) cronometro(+e.descanso_s);
      });
      linha.append(ok);
      cx.append(linha);
    }
    lista.append(cx);
  }
}

// ---------- cronômetro de descanso ----------
let fimDescanso = 0, relogio = null;
function cronometro(seg) {
  fimDescanso = Date.now() + seg * 1000;
  const c = $('#cronometro'); c.hidden = false; c.classList.remove('fim');
  clearInterval(relogio);
  const tique = () => {
    const falta = Math.max(0, Math.round((fimDescanso - Date.now()) / 1000));
    $('#crono-tempo').textContent = `${Math.floor(falta / 60)}:${String(falta % 60).padStart(2, '0')}`;
    if (!falta) {
      clearInterval(relogio); c.classList.add('fim'); $('#crono-tempo').textContent = 'Próxima série';
      if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
    }
  };
  tique(); relogio = setInterval(tique, 250);
}

// ---------- histórico ----------
async function historico() {
  const regs = await todosRegistros();
  const nomes = new Map();
  for (const r of regs) nomes.set(r.chave, r.nome);
  const sel = $('#hist-ex'); const antes = sel.value; sel.replaceChildren();
  for (const [k, n] of nomes) sel.append(el('option', { value: k }, n));
  if (!nomes.size) { $('#grafico').replaceChildren(el('p', { class: 'info' }, 'Ainda não há séries registradas.')); $('#hist-lista').replaceChildren(); }
  if (antes && nomes.has(antes)) sel.value = antes;
  sel.onchange = () => desenharHistorico(regs, sel.value);
  if (nomes.size) desenharHistorico(regs, sel.value);
  mostrar('historico');
}

function desenharHistorico(regs, chave) {
  const meus = regs.filter(r => r.chave === chave);
  const porDia = new Map();
  for (const r of meus) {
    const d = porDia.get(r.data) || { max: 0, series: [] };
    d.max = Math.max(d.max, r.carga); d.series.push(`${r.carga} kg × ${r.reps}`); porDia.set(r.data, d);
  }
  const dias = [...porDia.keys()].sort();
  const W = 600, H = 220, m = 34;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Carga máxima por dia');
  const vals = dias.map(d => porDia.get(d).max), lo = Math.min(...vals), hi = Math.max(...vals);
  const y = v => hi === lo ? H / 2 : H - m - (v - lo) / (hi - lo) * (H - 2 * m);
  const x = i => dias.length < 2 ? W / 2 : m + i * (W - 2 * m) / (dias.length - 1);
  const add = (tag, a) => { const e = document.createElementNS(ns, tag); for (const k in a) e.setAttribute(k, a[k]); svg.append(e); return e; };
  if (dias.length > 1) add('polyline', { points: dias.map((d, i) => `${x(i)},${y(vals[i])}`).join(' '), fill: 'none',
    stroke: '#7B3FE4', 'stroke-width': 3, 'stroke-linejoin': 'round' });
  dias.forEach((d, i) => {
    add('circle', { cx: x(i), cy: y(vals[i]), r: 5, fill: '#E8E4DC' });
    const t = add('text', { x: x(i), y: y(vals[i]) - 10, 'text-anchor': 'middle', fill: '#E8E4DC', 'font-size': 13 });
    t.textContent = `${vals[i]}`;
  });
  const leg = add('text', { x: m, y: H - 8, fill: '#9a96a8', 'font-size': 12 });
  leg.textContent = 'Carga máxima (kg) por dia de treino';
  $('#grafico').replaceChildren(svg);
  $('#hist-lista').replaceChildren(...dias.slice().reverse().map(d =>
    el('li', {}, `${d.split('-').reverse().join('/')}: ${porDia.get(d).series.join(', ')}`)));
}

// ---------- enviar ao treinador ----------
async function enviar() {
  const regs = await todosRegistros();
  const r = plano.resumo;
  const dados = { formato: 'elite-coach-historico/1', cliente: r.cliente.nome, plano_gerado_em: r.gerado_em,
    exportado_em: new Date().toISOString(),
    registros: regs.map(({ data, dia, chave, nome, serie, carga, reps }) => ({ data, dia, chave, nome, serie, carga, reps })) };
  const nome = `EliteCoach_Historico_${(r.cliente.nome || 'Atleta').replace(/[^\p{L}\p{N}]+/gu, '_')}_${hoje()}.json`;
  const arq = new File([JSON.stringify(dados, null, 1)], nome, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [arq] })) {
    try { await navigator.share({ files: [arq], title: 'Histórico de treino' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = el('a', { href: URL.createObjectURL(arq), download: nome }); document.body.append(a); a.click(); a.remove();
}

// ---------- ver execução (o próprio HTML enviado, guardado no celular) ----------
function verExecucao() {
  const url = URL.createObjectURL(new Blob([plano.html], { type: 'text/html' }));
  const capa = el('div', { class: 'capa-exec', style: 'position:fixed;inset:0;z-index:20;background:#0d0d16;display:flex;flex-direction:column' },
    el('button', { type: 'button', class: 'voltar', style: 'padding:12px 16px;text-align:left',
      onclick: () => { capa.remove(); URL.revokeObjectURL(url); } }, '← Voltar ao treino'),
    el('iframe', { src: url, title: 'Execução dos exercícios', style: 'flex:1;border:0;width:100%;background:#fff' }));
  document.body.append(capa);
}

// ---------- ligações ----------
$('#arquivo').addEventListener('change', abrirArquivo);
$('#arquivo2').addEventListener('change', abrirArquivo);
$('#ir-historico').addEventListener('click', historico);
$('#enviar').addEventListener('click', enviar);
$('#ver-execucao').addEventListener('click', verExecucao);
document.querySelectorAll('[data-ir]').forEach(b => b.addEventListener('click', () => mostrar(b.dataset.ir)));
$('#crono-mais').addEventListener('click', () => { fimDescanso += 15000; });
$('#crono-parar').addEventListener('click', () => { clearInterval(relogio); $('#cronometro').hidden = true; });
document.addEventListener('visibilitychange', () => { if (!document.hidden && plano && !$('#tela-treinos').hidden) desenharDia(); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
iniciar();
