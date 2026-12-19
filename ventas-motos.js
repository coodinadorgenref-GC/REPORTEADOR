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
const vm = { cargado: false, cargando: false, error: '', filas: [], conCosto: false, tipo: 'TODAS' };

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

function vmRender() {
  const kp = document.getElementById('vm-kpis');
  if (!kp) return;
  const aviso = document.getElementById('vm-aviso');
  document.querySelectorAll('.tab-vm').forEach(b => {
    const on = b.dataset.vm === vm.tipo;
    ['bg-blue-600', 'text-white', 'border-blue-600'].forEach(c => b.classList.toggle(c, on));
    ['bg-white', 'text-slate-600', 'border-slate-300'].forEach(c => b.classList.toggle(c, !on));
  });
  if (vm.error) { aviso.textContent = 'No se pudo armar Ventas › Motos: ' + vm.error; aviso.classList.remove('hidden'); }
  else aviso.classList.add('hidden');
  if (vm.cargando && !vm.cargado) { kp.innerHTML = '<p class="card-s"><i class="fa-solid fa-spinner fa-spin"></i> Cargando ventas de motos…</p>'; return; }
  const anio = new Date().getFullYear(), filas = vmFiltradas(), T = vmSuma(filas), cab = vm.conCosto;
  if (!filas.length) {
    kp.innerHTML = '<p class="card-s">' + (vm.cargado ? 'Sin ventas de motos para esta selección en ' + anio + '. Si ya subiste el reporte GCVEN02 (Configuración › Ventas), vuelve a subirlo para llenar esta pestaña.' : '') + '</p>';
    ['vm-tabla-mes', 'vm-tabla-suc'].forEach(id => { document.getElementById(id).innerHTML = ''; });
    ['vmChartUnid', 'vmChartVenta'].forEach(c => { if (charts[c]) { charts[c].destroy(); delete charts[c]; } });
    return;
  }
  const tarjeta = (t, v, s) => `<div class="card"><p class="card-s">${t}</p><p class="vo-big">${v}</p><p class="card-s">${s}</p></div>`;
  kp.innerHTML = '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3">'
    + tarjeta('Unidades vendidas · ' + anio, vmU(T.unidades), vmU(T.moto) + ' motocicletas · ' + vmU(T.carro) + ' motocarros')
    + tarjeta('Venta antes de IVA', voM(T.subtotal), 'Contado ' + voM(T.cont) + ' · Crédito ' + voM(T.cred))
    + tarjeta('Precio promedio por unidad', T.unidades ? voM(T.subtotal / T.unidades) : '—', 'Venta ÷ unidades')
    + (cab ? tarjeta('Margen', T.margen == null ? '—' : voPct(T.margen), 'Sobre renglones con costo') : tarjeta('A crédito', T.unidades ? voPct(T.credUn / T.unidades) : '—', 'De las unidades vendidas'))
    + '</div>';

  // Por mes
  const meses = {};
  filas.forEach(r => { const m = meses[r.mes] || (meses[r.mes] = []); m.push(r); });
  const nums = Object.keys(meses).map(Number).sort((a, b) => a - b);
  const mS = nums.map(n => ({ n, t: vmSuma(meses[n]) }));
  const colorTexto = textoGrafica(), grid = gridColor();
  const opc = (prefijo) => ({ responsive: true, maintainAspectRatio: false,
    plugins: { legend: { labels: { color: colorTexto } }, tooltip: { callbacks: { label: c => c.dataset.label + ': ' + (prefijo ? fmtMoney(c.parsed.y) : vmU(c.parsed.y)) } } },
    scales: { x: { stacked: true, ticks: { color: colorTexto }, grid: { color: grid } }, y: { stacked: true, beginAtZero: true, ticks: { color: colorTexto, callback: v => prefijo ? fmtCompacto(v) : v }, grid: { color: grid } } } });
  nuevoChart('vmChartUnid', 'vmChartUnid', { type: 'bar', data: { labels: mS.map(x => MESES_ES[x.n - 1]), datasets: [
    { label: 'Motocicletas', data: mS.map(x => x.t.moto), backgroundColor: VM_COL.MOTOCICLETA, borderRadius: 4, maxBarThickness: 36 },
    { label: 'Motocarros', data: mS.map(x => x.t.carro), backgroundColor: VM_COL.MOTOCARRO, borderRadius: 4, maxBarThickness: 36 }] }, options: opc(false) });
  nuevoChart('vmChartVenta', 'vmChartVenta', { type: 'bar', data: { labels: mS.map(x => MESES_ES[x.n - 1]), datasets: [
    { label: 'Contado / otros', data: mS.map(x => x.t.cont), backgroundColor: VM_COL.CONT, borderRadius: 4, maxBarThickness: 36 },
    { label: 'Crédito', data: mS.map(x => x.t.cred), backgroundColor: VM_COL.CRED, borderRadius: 4, maxBarThickness: 36 }] }, options: opc(true) });

  const cabMes = ['Mes', 'Unidades', 'Motocicletas', 'Motocarros', 'Venta antes de IVA', 'Contado / otros', 'Crédito'].concat(cab ? ['Margen'] : []);
  const rMes = mS.map(x => voFila([MESES_ES[x.n - 1] + ' ' + anio, vmU(x.t.unidades), vmU(x.t.moto), vmU(x.t.carro), voM(x.t.subtotal), voM(x.t.cont), voM(x.t.cred)].concat(cab ? [x.t.margen == null ? '—' : voPct(x.t.margen)] : [])));
  rMes.push(voFila(['Total ' + anio, vmU(T.unidades), vmU(T.moto), vmU(T.carro), voM(T.subtotal), voM(T.cont), voM(T.cred)].concat(cab ? [T.margen == null ? '—' : voPct(T.margen)] : []), true));
  document.getElementById('vm-tabla-mes').innerHTML = voTabla(cabMes, rMes);

  // Por sucursal
  const sucs = {};
  filas.forEach(r => { (sucs[r.sucursal] || (sucs[r.sucursal] = [])).push(r); });
  const sS = Object.keys(sucs).map(s => ({ s, t: vmSuma(sucs[s]) })).sort((a, b) => b.t.unidades - a.t.unidades || b.t.subtotal - a.t.subtotal);
  const cabSuc = ['Sucursal', 'Unidades', 'Motocicletas', 'Motocarros', 'Venta antes de IVA', '% de la venta'].concat(cab ? ['Margen'] : []);
  const rSuc = sS.map(x => voFila([esc(x.s), vmU(x.t.unidades), vmU(x.t.moto), vmU(x.t.carro), voM(x.t.subtotal), T.subtotal ? voPct(x.t.subtotal / T.subtotal) : '—'].concat(cab ? [x.t.margen == null ? '—' : voPct(x.t.margen)] : [])));
  rSuc.push(voFila(['Total', vmU(T.unidades), vmU(T.moto), vmU(T.carro), voM(T.subtotal), T.subtotal ? '100.0%' : '—'].concat(cab ? [T.margen == null ? '—' : voPct(T.margen)] : []), true));
  document.getElementById('vm-tabla-suc').innerHTML = voTabla(cabSuc, rSuc);
}
