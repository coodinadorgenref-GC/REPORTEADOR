/* ═══════════════════════════════════════════════════════════════════
   ventas-motos.js — pestaña Ventas › Motos del Reporteador GC
   Se carga DESPUÉS del script principal de index.html (usa sus funciones:
   fmtMoney, esc, nuevoChart, voCanon, numERP, parseFechaVenta, fgAgencias,
   voTabla, voFila, voM, voPct, MESES_ES, CLIENTES_EXCLUIDOS_VENTA, sesion, etc.).

   · Fuente: GCVEN02 - VENTAS EN GENERAL CON COSTO - TIMBRADO (el mismo archivo que se sube en Ventas).
   · Familias: 01-MOTOS/MOTOCICLETAS y 01-MOTOS/MOTOCARROS (también «Motocicletas» y «Motocarros»).
   · Filtro APLICA: el de la hoja de Excel (devoluciones, estado FA, CANCUN, exclusiones de clientes…).
     Aquí cuenta TODO lo demás: contado, crédito y financiado.
   · Solo se sube el año en curso. Todavía no hay objetivos de motos: la vista muestra ventas, sin cumplimiento.
   ═══════════════════════════════════════════════════════════════════ */

// Clientes que no cuentan como venta de motos = los de refacciones + MOTODRIVE y MOTOTRANSP.
const VM_CLIENTES_EXCLUIDOS = CLIENTES_EXCLUIDOS_VENTA.concat(['MOTODRIVE', 'MOTOTRANSP']);
const VM_FAMILIAS = {
  MOTOCICLETA: ['01-MOTOS/MOTOCICLETAS', '01-MOTOS/MOTOCICLETA', 'MOTOCICLETAS', 'MOTOCICLETA'],
  MOTOCARRO: ['01-MOTOS/MOTOCARROS', '01-MOTOS/MOTOCARRO', 'MOTOCARROS', 'MOTOCARRO']
};
const VM_ET = { MOTOCICLETA: 'Motocicletas', MOTOCARRO: 'Motocarros' };
const VM_COL = { MOTOCICLETA: '#2563eb', MOTOCARRO: '#f97316', CONT: '#16a34a', CRED: '#fbbc04' };

const vmNorm = t => String(t === null || t === undefined ? '' : t).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
// 'MOTOCICLETA' | 'MOTOCARRO' | '' (no es una unidad de motos)
function vmClase(familia) {
  const f = vmNorm(familia);
  for (const k of Object.keys(VM_FAMILIAS)) if (VM_FAMILIAS[k].indexOf(f) !== -1) return k;
  return '';
}

// Fórmula APLICA de la hoja GCVEN02 (columna BF) para motos. No usa la lista de vendedores excluidos de refacciones (v96).
function vmAplica(row) {
  const folio = row['FOLIO'];
  if (folio === null || folio === undefined || String(folio).trim() === '') return false;
  const dev = vmNorm(row['DEVOLUCION']), estado = vmNorm(row['ESTADO']), sucursal = vmNorm(row['SUCURSAL']);
  const subfamilia = vmNorm(row['SUBFAMILIA']), familia = vmNorm(row['FAMILIA']), cliente = vmNorm(row['CLIENTE']);
  const vendedor = vmNorm(row['VENDEDOR']), esquema = vmNorm(row['ESQUEMA']);
  if (dev === 'REFACTURACION' || dev === 'CANCELACION') return false;
  if (estado !== 'FA') return false;
  if (sucursal === 'CANCUN') return false;
  if (subfamilia === '02-MUEBLES/OFICINA/PILA') return false;
  if (familia === '03-SERV/ANTICIPO' || familia === '03-SERV/SERVICIOS FINANCIEROS') return false;
  if (vendedor === 'VENDEDORES VARIOS') return false;
  if (esquema === 'CLIENTES A') return false;
  if (VM_CLIENTES_EXCLUIDOS.some(c => vmNorm(c) === cliente)) return false;
  return true;
}

// ── Subida: se llama desde la carga de GCVEN02 (ventas del mes) ──
async function subirVentasMotosObjetos(objetos) {
  const anioEnCurso = new Date().getFullYear(), porMes = {};
  let leidas = 0;
  objetos.forEach(row => {
    const f = parseFechaVenta(row['FECHA']);
    if (!f || f.getFullYear() !== anioEnCurso) return;
    const mes = f.getMonth() + 1;
    const m = porMes[mes] || (porMes[mes] = { anio: anioEnCurso, mes, acc: {} });   // todo mes presente en el archivo se reemplaza (aunque no traiga motos)
    const tipo = vmClase(row['FAMILIA']);
    if (!tipo || !vmAplica(row)) return;
    const suc = voCanon(row['SUCURSAL']);
    if (!suc) return;
    const v = vmNorm(row['VENTA']), venta = v === 'CONT' || v === 'CRED' ? v : 'OTRO';
    const k = [suc, tipo, venta].join('|');
    const a = m.acc[k] || (m.acc[k] = { sucursal: suc, tipo, venta, unidades: 0, subtotal: 0, costo: 0, ventaConCosto: 0, lineas: 0, _fol: new Set() });
    const cant = numERP(row['CANTIDAD']), sub = numERP(row['SUBTOTAL']), cu = numERP(row['COSTO']);
    a.unidades += cant; a.subtotal += sub; a.costo += cu * cant; if (cu > 0) a.ventaConCosto += sub;
    a.lineas++; a._fol.add(String(row['FOLIO']).trim()); leidas++;
  });
  const meses = Object.values(porMes);
  if (!meses.length) return '';
  let guardados = 0;
  for (const m of meses) {
    const registros = Object.values(m.acc).map(a => ({ sucursal: a.sucursal, tipo: a.tipo, venta: a.venta, unidades: a.unidades, subtotal: a.subtotal, costo: a.costo, ventaConCosto: a.ventaConCosto, lineas: a.lineas, folios: a._fol.size }));
    const resp = await fetch(CATALOGO_API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'actualizarVentasMotosMensual', token: sesion.token, correo: sesion.correo, anio: m.anio, mes: m.mes, registros }) });
    const data = await leerRespuestaJSON(resp);
    if (data.sesionInvalida) { manejarSesionExpirada(); return ''; }
    if (!data.success) throw new Error('Ventas de motos ' + m.anio + '-' + m.mes + ': ' + (data.message || 'no se pudo guardar') + (/no reconocida/i.test(data.message || '') ? ' (falta desplegar Ventas_motos.js en Apps Script)' : ''));
    guardados += registros.length;
  }
  vm.cargado = false;   // se vuelve a leer en cuanto se abra Ventas › Motos
  if (vistaActual === 'ventas' && vistaSub === 'motos') vmCargar();
  return 'Ventas de motos: ' + leidas.toLocaleString('es-MX') + ' renglones resumidos en ' + guardados.toLocaleString('es-MX') + ' registros (' + meses.length + ' mes' + (meses.length === 1 ? '' : 'es') + ').';
}

// ── Carga ──
const vm = { cargado: false, cargando: false, error: '', filas: [], conCosto: false, tipo: 'TODAS', sub: 'resumen', graf: 'unidades', agrupar: 'total', mes: 0, orden: 'unidades' };

async function vmCargar() {
  if (vm.cargando || !sesion) return;
  vm.cargando = true; vm.error = '';
  vmRender();
  try {
    const resp = await fetch(CATALOGO_API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'obtenerVentasMotos', correo: sesion.correo, token: sesion.token }) });
    const data = await leerRespuestaJSON(resp);
    if (data.sesionInvalida) { manejarSesionExpirada(); return; }
    if (!data.success) throw new Error((data.message || 'No se pudieron cargar las ventas de motos.') + (/no reconocida/i.test(data.message || '') ? ' Falta desplegar Ventas_motos.js y las dos líneas de doPost en Apps Script.' : ''));
    vm.filas = (data.filas || []).map(a => ({
      anio: Number(a[0]), mes: Number(a[1]), sucursal: voCanon(a[2]), tipo: String(a[3] || ''), venta: String(a[4] || ''),
      unidades: Number(a[5]) || 0, subtotal: Number(a[6]) || 0, costo: Number(a[7]) || 0, vcc: Number(a[8]) || 0, lineas: Number(a[9]) || 0, folios: Number(a[10]) || 0
    }));
    vm.conCosto = !!data.conCosto && puedeVerCostos();
    vm.cargado = true;
  } catch (e) { vm.error = e.message || String(e); }
  vm.cargando = false;
  vmRender();
}

function vmAlCambiarVista(vista, sub) {
  if (vista !== 'ventas' || sub !== 'motos') return;
  if (!vm.cargado && !vm.cargando) vmCargar();
}
function vmSetTipo(t) { vm.tipo = t; vmRender(); }
function vmSet(k, v) { vm[k] = k === 'mes' ? Number(v) : v; vmRender(); }

// ── Vista ──
function vmFiltradas() {
  const anio = new Date().getFullYear(), g = (typeof fgAgencias === 'function') ? fgAgencias() : null;
  return vm.filas.filter(r => r.anio === anio && (vm.tipo === 'TODAS' || r.tipo === vm.tipo) && (!g || g.has(r.sucursal)));
}
function vmSuma(filas) {
  const t = { unidades: 0, subtotal: 0, costo: 0, vcc: 0, cred: 0, credUn: 0, cont: 0, moto: 0, carro: 0 };
  filas.forEach(r => {
    t.unidades += r.unidades; t.subtotal += r.subtotal; t.costo += r.costo; t.vcc += r.vcc;
    if (r.venta === 'CRED') { t.cred += r.subtotal; t.credUn += r.unidades; } else t.cont += r.subtotal;   // todo lo que no es crédito (CONT y otros tipos de venta) va en «Contado»
    if (r.tipo === 'MOTOCICLETA') t.moto += r.unidades; else if (r.tipo === 'MOTOCARRO') t.carro += r.unidades;
  });
  t.margen = vm.conCosto && t.vcc > 0 ? (t.vcc - t.costo) / t.vcc : null;
  return t;
}
const vmU = n => Number(n || 0).toLocaleString('es-MX', { maximumFractionDigits: 0 });

const vmBtn = (k, v, t) => `<button type="button" onclick="vmSet('${k}','${v}')" class="px-3 py-1.5 rounded-lg border text-xs font-medium ${vm[k] === v ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-300'}">${t}</button>`;
const vmCard = (titulo, cuerpo, ctl) => `<div class="card space-y-2 vs-bloque"><div class="flex flex-wrap items-center justify-between gap-2"><h3 class="card-t">${titulo}</h3><div class="flex gap-2">${ctl || ''}</div></div>${cuerpo}</div>`;
const vmZona = s => ZONA_POR_AGENCIA[s] || 'Otras';
const vmAgrupa = (filas, f) => filas.reduce((o, r) => { (o[f(r)] || (o[f(r)] = [])).push(r); return o; }, {});
// Proyección al cierre del mes con los días laborables de cada sucursal (mismo criterio que Refacciones).
function vmProy(filas, mes) {
  const A = new Date().getFullYear(), hoy = new Date(), ini = new Date(A, mes - 1, 1), fin = new Date(A, mes, 0);
  const corte = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - CORTE_DIAS_ATRAS);
  const p = { venta: 0, unidades: 0, diaria: 0 };
  Object.entries(vmAgrupa(filas, r => r.sucursal)).forEach(([su, l]) => {
    const t = vmSuma(l), dias = voDias(su, ini, fin), trans = fin <= corte ? dias : ini > corte ? 0 : voDias(su, ini, corte);
    const k = trans > 0 ? dias / trans : 1;
    p.venta += t.subtotal * k; p.unidades += t.unidades * k; p.diaria += trans > 0 ? t.subtotal / trans : 0;
  });
  return p;
}
function vmBarras(clave, etiquetas, series, dinero, horizontal) {
  const color = textoGrafica(), grid = gridColor();
  const valor = { beginAtZero: true, ticks: { color, precision: 0, callback: v => dinero ? fmtCompacto(v) : v }, grid: { color: grid } };
  const nombre = { ticks: { color }, grid: { display: false } };
  nuevoChart(clave, clave, { type: 'bar', data: { labels: etiquetas, datasets: series.map(s => Object.assign({ borderRadius: 4, maxBarThickness: 28 }, s)) },
    options: { indexAxis: horizontal ? 'y' : 'x', responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { color } }, tooltip: { callbacks: { label: c => c.dataset.label + ': ' + (dinero ? fmtMoney(c.raw) : vmU(c.raw)) } } },
      scales: horizontal ? { x: valor, y: nombre } : { x: nombre, y: valor } } });
}

function vmRender() {
  const kp = document.getElementById('vm-kpis'), cu = document.getElementById('vm-cuerpo');
  if (!kp || !cu) return;
  const aviso = document.getElementById('vm-aviso');
  [['.tab-vm', 'vm', vm.tipo], ['.tab-vms', 'vms', vm.sub]].forEach(([sel, d, val]) => document.querySelectorAll(sel).forEach(b => {
    const on = b.dataset[d] === val;
    ['bg-blue-600', 'text-white', 'border-blue-600'].forEach(c => b.classList.toggle(c, on));
    ['bg-white', 'text-slate-600', 'border-slate-300'].forEach(c => b.classList.toggle(c, !on));
  }));
  aviso.textContent = vm.error ? 'No se pudo armar Ventas › Motos: ' + vm.error : '';
  aviso.classList.toggle('hidden', !vm.error);
  ['vmMes', 'vmRank'].forEach(c => { if (charts[c]) { charts[c].destroy(); delete charts[c]; } });
  cu.innerHTML = '';
  if (vm.cargando && !vm.cargado) { kp.innerHTML = '<p class="card-s"><i class="fa-solid fa-spinner fa-spin"></i> Cargando ventas de motos…</p>'; return; }
  const anio = new Date().getFullYear(), filas = vmFiltradas(), T = vmSuma(filas), cab = vm.conCosto;
  if (!filas.length) {
    kp.innerHTML = '<p class="card-s">' + (vm.cargado ? 'Sin ventas de motos para esta selección en ' + anio + '. Vuelve a subir el reporte GCVEN02 (Configuración › Ventas).' : '') + '</p>';
    return;
  }
  kp.innerHTML = '';
  const porMes = vmAgrupa(filas, r => r.mes), nums = Object.keys(porMes).map(Number).sort((a, b) => a - b);
  const mes = porMes[vm.mes] ? vm.mes : nums[nums.length - 1], mN = MESES_ES[mes - 1];
  const delMes = porMes[mes], M = vmSuma(delMes), P = vmProy(delMes, mes);
  const selMes = `<select onchange="vmSet('mes',this.value)" class="px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white">${nums.map(n => `<option value="${n}" ${n === mes ? 'selected' : ''}>${MESES_ES[n - 1]} ${anio}</option>`).join('')}</select>`;
  const mg = t => t.margen == null ? '—' : voPct(t.margen);
  const extra = t => cab ? [mg(t)] : [];

  if (vm.sub === 'resumen') {
    const stat = (ic, col, t, v) => `<div class="vo-stat"><span class="vo-stat-i" style="--c:${col}"><i class="fa-solid ${ic}" aria-hidden="true"></i></span><div class="min-w-0"><p class="vo-stat-t">${t}</p><p class="vo-stat-v">${v}</p></div></div>`;
    const C = 2 * Math.PI * 48;
    const aro = (t, v, col, sub) => `<div class="vo-aro"><div class="aro"><svg viewBox="0 0 120 120" aria-hidden="true"><circle class="aro-pista" cx="60" cy="60" r="48"/><circle class="aro-avance" cx="60" cy="60" r="48" style="stroke:${col}" stroke-dasharray="${(Math.max(0, Math.min(1, v || 0)) * C).toFixed(1)} ${C.toFixed(1)}"/></svg><span class="aro-v text-slate-900">${v == null ? '—' : voPct(v)}</span></div><p class="vo-aro-t">${t}</p><p class="card-s">${sub}</p></div>`;
    kp.innerHTML = `<div class="vo-resumen"><div class="card kpi vo-main" style="--c:#d97706">
      <div class="vo-main-top"><div class="min-w-0"><p class="card-s">Vendido (antes de IVA) · ${mN}</p><p class="vo-big">${voM(M.subtotal)}</p><p class="card-s"><b>${vmU(M.unidades)}</b> unidades · ${vmU(M.moto)} motocicletas · ${vmU(M.carro)} motocarros</p></div></div>
      <div class="vo-stats">${stat('fa-calendar-day', '#0891b2', 'Venta diaria promedio', voM(P.diaria)) + stat('fa-chart-line', '#7c3aed', 'Venta proyectada', voM(P.venta)) + stat('fa-motorcycle', '#f97316', 'Unidades proyectadas', vmU(P.unidades))}</div></div>
      <div class="card kpi vo-aros" style="--c:#d97706"><p class="card-s">Composición · ${mN}</p><div class="vo-aros-fila vo-aros-3">${aro('Contado', M.subtotal ? M.cont / M.subtotal : null, VM_COL.CONT, 'Contado y otros')}${aro('Crédito', M.subtotal ? M.cred / M.subtotal : null, VM_COL.CRED, 'Sobre la venta')}${cab ? aro('Margen', M.margen, '#6366f1', 'Utilidad ÷ venta') : ''}</div></div></div>`;
    const din = vm.graf === 'venta', zonas = vm.agrupar === 'zona';
    cu.innerHTML = `<div class="flex flex-wrap gap-2">${vmBtn('graf', 'unidades', 'Unidades por mes')}${vmBtn('graf', 'venta', 'Venta por mes')}</div>`
      + vmCard('Historial de ventas ' + anio, '<div style="height:320px"><canvas id="vmMes"></canvas></div><div id="vm-tabla-mes" class="overflow-x-auto"></div>', vmBtn('agrupar', 'total', 'Total') + vmBtn('agrupar', 'zona', 'Por zona'));
    const grupos = zonas ? [...new Set(filas.map(r => vmZona(r.sucursal)))] : ['Total'];
    vmBarras('vmMes', nums.map(n => MESES_ES[n - 1]), grupos.map((g, i) => ({ label: g, backgroundColor: PALETA[i],
      data: nums.map(n => { const t = vmSuma(porMes[n].filter(r => !zonas || vmZona(r.sucursal) === g)); return din ? t.subtotal : t.unidades; }) })), din);
    const enc = ['Mes', 'Unidades', 'Motocicletas', 'Motocarros', 'Venta antes de IVA', 'Contado / otros', 'Crédito'].concat(cab ? ['Margen'] : []);
    const celdas = (n, t) => [n, vmU(t.unidades), vmU(t.moto), vmU(t.carro), voM(t.subtotal), voM(t.cont), voM(t.cred)].concat(extra(t));
    const tr = [];
    [0, 1, 2, 3].forEach(q => {
      const ms = nums.filter(n => Math.ceil(n / 3) === q + 1);
      if (!ms.length) return;
      tr.push(`<tr class="vt-tri"><td colspan="${enc.length}">Trimestre ${q + 1} · ${voTrim[q]}</td></tr>`);
      ms.forEach(n => tr.push(voFila(celdas(MESES_ES[n - 1], vmSuma(porMes[n])))));
      tr.push(voFila(celdas('Subtotal T' + (q + 1), vmSuma([].concat(...ms.map(n => porMes[n])))), true));
    });
    tr.push(voFila(celdas('Acumulado del año', T), true));
    document.getElementById('vm-tabla-mes').innerHTML = voTabla(enc, tr);
    return;
  }

  const porSuc = vmAgrupa(delMes, r => r.sucursal);
  const campo = vm.orden === 'venta' ? 'subtotal' : 'unidades';
  const rank = Object.keys(porSuc).map(s => ({ s, t: vmSuma(porSuc[s]), p: vmProy(porSuc[s], mes) })).sort((a, b) => b.t[campo] - a.t[campo]);
  const orden = vmBtn('orden', 'unidades', 'Unidades') + vmBtn('orden', 'venta', 'Venta') + selMes;
  const lienzo = `<div style="height:${Math.max(160, rank.length * 38 + 60)}px"><canvas id="vmRank"></canvas></div>`;
  const grafRank = () => vmBarras('vmRank', rank.map(x => x.s), [{ label: campo === 'subtotal' ? 'Venta antes de IVA' : 'Unidades', data: rank.map(x => x.t[campo]), backgroundColor: COLOR_BASE }], campo === 'subtotal', true);

  if (vm.sub === 'sucursal') {
    cu.innerHTML = vmCard('Ranking de ventas por agencia · ' + mN + ' ' + anio, lienzo + '<div id="vm-tabla-suc" class="overflow-x-auto"></div>', orden)
      + vmCard('Venta por sucursal y trimestre', '<div id="vm-tabla-trim" class="overflow-x-auto"></div>')
      + vmCard('Venta por agencia · meses del año en curso', '<div id="vm-tabla-ag" class="overflow-x-auto"></div>');
    grafRank();
    const celdas = (n, z, t, p) => [n, z, vmU(t.unidades), vmU(t.moto), vmU(t.carro), voM(t.subtotal), voM(p.diaria), voM(p.venta)].concat(extra(t));
    const rows = [];
    [...new Set(rank.map(x => vmZona(x.s)))].forEach(z => {
      rank.filter(x => vmZona(x.s) === z).forEach(x => rows.push(voFila(celdas(esc(x.s), z, x.t, x.p))));
      const l = delMes.filter(r => vmZona(r.sucursal) === z);
      rows.push(voFila(celdas('Zona ' + z, '', vmSuma(l), vmProy(l, mes)), true));
    });
    rows.push(voFila(celdas('Total', '', M, P), true));
    document.getElementById('vm-tabla-suc').innerHTML = voTabla(['Agencia', 'Zona', 'Unidades', 'Motocicletas', 'Motocarros', 'Venta antes de IVA', 'Venta diaria', 'Proyectada'].concat(cab ? ['Margen'] : []), rows);
    const todas = vmAgrupa(filas, r => r.sucursal), sucs = Object.keys(todas).sort();
    const celda = l => { const t = vmSuma(l); return l.length ? voM(t.subtotal) + '<div class="text-slate-400">' + vmU(t.unidades) + ' uds</div>' : '—'; };
    const trim = (n, l, total) => voFila([n].concat([1, 2, 3, 4].map(q => celda(l.filter(r => Math.ceil(r.mes / 3) === q))), [celda(l)]), total);
    document.getElementById('vm-tabla-trim').innerHTML = voTabla(['Agencia'].concat(voTrim.map((t, k) => 'T' + (k + 1) + ' ' + t), ['Año']), sucs.map(s => trim(esc(s), todas[s])).concat(trim('Total', filas, true)));
    const fm = (n, l, total) => voFila([n].concat(sucs.map(s => celda(l.filter(r => r.sucursal === s))), [celda(l)]), total);
    document.getElementById('vm-tabla-ag').innerHTML = voTabla(['Mes'].concat(sucs.map(esc), ['Total']), nums.map(n => fm(MESES_ES[n - 1], porMes[n])).concat(fm('Total', filas, true)));
    return;
  }

  // Más vendidas: el resumen guardado solo trae tipo y sucursal, todavía no el modelo.
  cu.innerHTML = '<p class="card-s text-amber-700">El ranking por modelo aún no está disponible: hoy solo se guarda el tipo de unidad y la sucursal.</p>'
    + vmCard('Más vendidas por agencia · ' + mN + ' ' + anio, lienzo, orden)
    + vmCard('Más vendidas por tipo de unidad', '<div id="vm-tabla-tipo" class="overflow-x-auto"></div>');
  grafRank();
  const tipos = Object.entries(vmAgrupa(delMes, r => r.tipo)).map(([k, l]) => ({ k, t: vmSuma(l) })).sort((a, b) => b.t[campo] - a.t[campo]);
  document.getElementById('vm-tabla-tipo').innerHTML = voTabla(['Tipo', 'Unidades', 'Venta antes de IVA'].concat(cab ? ['Margen'] : []), tipos.map(x => voFila([VM_ET[x.k] || esc(x.k), vmU(x.t.unidades), voM(x.t.subtotal)].concat(extra(x.t)))));
}
