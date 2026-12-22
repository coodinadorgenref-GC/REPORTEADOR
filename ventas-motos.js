/* ═══════════════════════════════════════════════════════════════════
   ventas-motos.js — Ventas › Motos del Reporteador GC
   Se carga DESPUÉS del script principal de index.html.

   Motos usa EXACTAMENTE la misma pantalla de Refacciones (Resumen · Por sucursal · Más vendidas):
   al entrar a Ventas › Motos, index.html pone vf.familia = 'MOTOS' y este archivo
     · cambia los datos que lee esa pantalla (ventas por mes y agencia, objetivos, histórico) por los de motos,
     · reemplaza «Más vendidas» por el ranking de modelos de motos.

   · Fuente: GCVEN02 - VENTAS EN GENERAL CON COSTO - TIMBRADO (el mismo archivo que se sube en Ventas).
   · Familias: 01-MOTOS/MOTOCICLETAS y 01-MOTOS/MOTOCARROS (también «Motocicletas» y «Motocarros»).
   · Filtro APLICA: el de la hoja de Excel. Aquí cuenta TODO lo demás: contado, crédito y financiado.
   · Solo se sube el año en curso. Todavía no hay objetivos de motos (OBJETIVO_MOTOS vacío).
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
    const sku = String(row['CVE_PRODUCTO'] === undefined || row['CVE_PRODUCTO'] === null ? '' : row['CVE_PRODUCTO']).trim(), k = [suc, tipo, venta, sku].join('|');
    const a = m.acc[k] || (m.acc[k] = { sucursal: suc, tipo, venta, sku, modelo: String(row['PRODUCTO'] || '').trim(), unidades: 0, subtotal: 0, costo: 0, ventaConCosto: 0, lineas: 0, _fol: new Set() });
    const cant = numERP(row['CANTIDAD']), sub = numERP(row['SUBTOTAL']), cu = numERP(row['COSTO']);
    a.unidades += cant; a.subtotal += sub; a.costo += cu * cant; if (cu > 0) a.ventaConCosto += sub;
    if (!a.modelo) a.modelo = String(row['PRODUCTO'] || '').trim();
    a.lineas++; a._fol.add(String(row['FOLIO']).trim()); leidas++;
  });
  const meses = Object.values(porMes);
  if (!meses.length) return '';
  let guardados = 0;
  for (const m of meses) {
    const registros = Object.values(m.acc).map(a => ({ sucursal: a.sucursal, tipo: a.tipo, venta: a.venta, sku: a.sku, modelo: a.modelo, unidades: a.unidades, subtotal: a.subtotal, costo: a.costo, ventaConCosto: a.ventaConCosto, lineas: a.lineas, folios: a._fol.size }));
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
  vmRepintar();
  try {
    const resp = await fetch(CATALOGO_API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ action: 'obtenerVentasMotos', correo: sesion.correo, token: sesion.token }) });
    const data = await leerRespuestaJSON(resp);
    if (data.sesionInvalida) { manejarSesionExpirada(); return; }
    if (!data.success) throw new Error((data.message || 'No se pudieron cargar las ventas de motos.') + (/no reconocida/i.test(data.message || '') ? ' Falta desplegar Ventas_motos.js y las dos líneas de doPost en Apps Script.' : ''));
    vm.filas = (data.filas || []).map(a => ({
      anio: Number(a[0]), mes: Number(a[1]), sucursal: voCanon(a[2]), tipo: String(a[3] || ''), venta: String(a[4] || ''),
      unidades: Number(a[5]) || 0, subtotal: Number(a[6]) || 0, costo: Number(a[7]) || 0, vcc: Number(a[8]) || 0, lineas: Number(a[9]) || 0, folios: Number(a[10]) || 0, sku: String(a[11] || ''), modelo: String(a[12] || '')
    }));
    vm.conCosto = !!data.conCosto && puedeVerCostos();
    vm.cargado = true;
  } catch (e) { vm.error = e.message || String(e); }
  vm.cargando = false;
  vmRepintar();
}

function vmAlCambiarVista(vista, sub) {
  if (vista !== 'ventas' || sub !== 'motos') return;
  if (!vm.cargado && !vm.cargando) vmCargar();
}

// ── Datos de motos con la misma forma que usa la pantalla de Refacciones ──
let OBJETIVO_MOTOS = {};   // { 'AGENCIA': [12 meses, pesos antes de IVA] }. Aún sin objetivos de motos.
function voAplicarObjetivosMotos(mapa) { Object.keys(mapa || {}).forEach(a => { if ((mapa[a] || []).some(v => Number(v) > 0)) OBJETIVO_MOTOS[voCanon(a)] = mapa[a].map(Number); }); if (vf.familia === 'MOTOS') vmRepintar(); }

function vmRepintar() { if (typeof _sucias !== 'undefined') _sucias.add('ventas'); if (vistaActual === 'ventas' && typeof renderSiSucia === 'function') renderSiSucia(); }

// { 'AÑO-MES': { sucursal: { venta, cantidad, costo, ventaConCosto } } } — todo lo de motos (contado, crédito y financiado)
function vmMesSuc() {
  const out = {};
  vm.filas.forEach(r => {
    const o = out[r.anio + '-' + r.mes] || (out[r.anio + '-' + r.mes] = {});
    const x = o[r.sucursal] || (o[r.sucursal] = { venta: 0, cantidad: 0, costo: 0, ventaConCosto: 0 });
    x.venta += r.subtotal; x.cantidad += r.unidades; x.costo += r.costo; x.ventaConCosto += r.vcc;
  });
  return out;
}

const _rvoBase = renderVentasObjetivo, _mvBase = renderMasVendidas;
renderVentasObjetivo = function () {
  if (vf.familia !== 'MOTOS') return _rvoBase.apply(this, arguments);
  // Se prestan a la pantalla de Refacciones los datos de motos y se devuelven los suyos al terminar.
  const bak = { o: ventasObjMesSuc, r: ventasRankObj, hr: ventasHistRank, h: ventasHistorico, sr: mesesSinRef, sc: mesesSinCred, sb: mesesSinBajo }, objBak = Object.assign({}, OBJETIVO_VENTA);
  try {
    ventasObjMesSuc = vmMesSuc(); ventasRankObj = null; ventasHistRank = null; ventasHistorico = []; mesesSinRef = []; mesesSinCred = []; mesesSinBajo = [];
    Object.keys(OBJETIVO_VENTA).forEach(k => { delete OBJETIVO_VENTA[k]; }); Object.assign(OBJETIVO_VENTA, OBJETIVO_MOTOS);
    const res = _rvoBase.apply(this, arguments);
    const av = document.getElementById('vo-aviso');
    if (av) {
      const msgs = [];
      if (vm.error) msgs.push('No se pudieron cargar las ventas de motos: ' + vm.error);
      else if (vm.cargando && !vm.cargado) msgs.push('Cargando ventas de motos…');
      else if (!vm.filas.length) msgs.push('Todavía no hay ventas de motos cargadas: sube el reporte GCVEN02 en Configuración › Ventas.');
      else if (!Object.keys(OBJETIVO_MOTOS).length) msgs.push('Todavía no hay objetivos de motos cargados: por ahora solo se muestran las ventas; el cumplimiento aparecerá cuando se carguen.');
      msgs.push('Años anteriores de motos: pendientes de cargar (por ahora solo el año en curso).');
      av.textContent = msgs.join(' '); av.classList.remove('hidden');
    }
    return res;
  } finally {
    ventasObjMesSuc = bak.o; ventasRankObj = bak.r; ventasHistRank = bak.hr; ventasHistorico = bak.h; mesesSinRef = bak.sr; mesesSinCred = bak.sc; mesesSinBajo = bak.sb;
    Object.keys(OBJETIVO_VENTA).forEach(k => { delete OBJETIVO_VENTA[k]; }); Object.assign(OBJETIVO_VENTA, objBak);
  }
};

// ── Motos más vendidas (año en curso, antes de IVA): general y por agencia ──
function vmSetTipo(t) { vm.tipo = t; renderMasVendidas(); }
renderMasVendidas = function () {
  if (vf.familia !== 'MOTOS') return _mvBase.apply(this, arguments);
  const cont = document.getElementById('vs-masvendidas');
  if (!cont) return;
  const verC = vm.conCosto && puedeVerCostos();
  if (!verC && mv.orden !== 'unidades') mv.orden = 'unidades';
  const ags = voAgs(), set = new Set(ags), campo = { venta: 'venta', unidades: 'cant', costo: 'costo' }[mv.orden] || 'cant', anio = new Date().getFullYear();
  const q = mv.q.trim().toLowerCase();
  const rows = vm.filas.filter(r => r.anio === anio && set.has(r.sucursal) && r.sku && (vm.tipo === 'TODAS' || r.tipo === vm.tipo) && (!q || [r.sku, r.modelo].some(x => String(x || '').toLowerCase().indexOf(q) !== -1)));
  const enc = (k, t, on, fn) => `<button type="button" onclick="${fn}" class="px-3 py-1 rounded-lg border text-xs font-medium ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-300'}">${t}</button>`;
  const ctl = `<div class="flex flex-wrap items-center gap-2"><span class="card-s">Ordenar por</span>${verC ? enc('venta', 'Venta', mv.orden === 'venta', "mvSet('orden','venta')") : ''}${enc('unidades', 'Unidades', mv.orden === 'unidades', "mvSet('orden','unidades')")}${verC ? enc('costo', 'Costo', mv.orden === 'costo', "mvSet('orden','costo')") : ''}`
    + `<select onchange="mvSet('n',this.value)" class="px-2 py-1 border border-slate-300 rounded-lg text-xs bg-white ml-2">${[10, 20, 50].map(n => `<option value="${n}" ${mv.n === n ? 'selected' : ''}>Top ${n}</option>`).join('')}</select></div>`;
  const filtros = `<div class="flex flex-wrap items-center gap-2"><span class="card-s">Mostrar</span>${[['TODAS', 'Todas'], ['MOTOCICLETA', 'Motocicletas'], ['MOTOCARRO', 'Motocarros']].map(([k, t]) => enc(k, t, vm.tipo === k, `vmSetTipo('${k}')`)).join('')}`
    + `<input id="mv-q" type="search" value="${esc(mv.q)}" oninput="mvBuscar(this.value)" placeholder="Buscar moto: clave o modelo" class="flex-1 min-w-[220px] px-3 py-1.5 border border-slate-300 rounded-lg text-sm bg-white">`
    + `${q ? '<button type="button" onclick="mvLimpiar()" class="px-3 py-1 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 bg-white">Limpiar búsqueda</button>' : ''}</div>`;
  const enfoque = () => { if (mv.foco) { const el = document.getElementById('mv-q'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } mv.foco = false; } };
  const titulo = vf.ag !== 'TODAS' ? vf.ag : vf.zona !== 'TODAS' ? 'Zona ' + vf.zona : 'General · todas las agencias de motos';
  if (!rows.length) {
    cont.innerHTML = `<div class="card space-y-3"><h3 class="card-t">Motos más vendidas · ${esc(titulo)}</h3>${filtros}<p class="card-s">${vm.cargando && !vm.cargado ? 'Cargando…' : vm.filas.length && !vm.filas.some(r => r.sku) ? 'Falta volver a subir el reporte GCVEN02 en Configuración: las ventas de motos ya cargadas no traen el modelo.' : 'Sin ventas de motos para esta selección en ' + anio + '.'}</p></div>`;
    if (charts.mvTop) { charts.mvTop.destroy(); delete charts.mvTop; }
    enfoque(); return;
  }
  const agrega = lista => { const m = {}; lista.forEach(r => { const a = m[r.sku] || (m[r.sku] = { sku: r.sku, producto: r.modelo, tipo: r.tipo, cant: 0, venta: 0, costo: 0, vcc: 0, ags: new Set(), porAg: {}, porMes: {} });
    if (!a.producto && r.modelo) a.producto = r.modelo;
    a.cant += r.unidades; a.venta += r.subtotal; a.costo += r.costo; a.vcc += r.vcc; a.ags.add(r.sucursal);
    const p = a.porAg[r.sucursal] || (a.porAg[r.sucursal] = { cant: 0, venta: 0, costo: 0 }); p.cant += r.unidades; p.venta += r.subtotal; p.costo += r.costo; a.porMes[r.mes] = (a.porMes[r.mes] || 0) + r.unidades; });
    return Object.values(m).sort((x, y) => (y[campo] - x[campo]) || (y.venta - x.venta)); };
  const lista = agrega(rows), top = lista.slice(0, mv.n), totV = lista.reduce((t, a) => t + a.venta, 0), totC = lista.reduce((t, a) => t + a.costo, 0), totU = lista.reduce((t, a) => t + a.cant, 0);
  mv.listaTop = top.map(a => a.sku);
  const multi = ags.length > 1, ncols = 6 + (verC ? 3 : 0) + (multi ? 1 : 0), U = n => Math.round(n).toLocaleString('es-MX');
  const mg = a => a.vcc > 0 ? ((1 - a.costo / a.vcc) * 100).toFixed(1) + '%' : '—', corto = t => { t = String(t || ''); return t.length > 34 ? t.slice(0, 33) + '…' : t; };
  const ult = new Date().getMonth() + 1;
  const fila = (a, i) => {
    const abierto = mv.agAbiertas.has(a.sku);
    const celdaAg = multi ? `<td class="r"><button type="button" onclick="event.stopPropagation(); mvAgI(${i})" title="Ver qué agencias lo venden" class="px-2 py-0.5 rounded-md border text-xs font-medium ${abierto ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-blue-700 border-blue-300 hover:bg-blue-50'}">${a.ags.size} ${abierto ? '▲' : '▼'}</button></td>` : '';
    let h = `<tr class="clic" onclick="mvMesI(${i})" title="Clic para ver las unidades por mes"><td class="r">${mv.mesAbiertas.has(a.sku) ? '▾' : '▸'} ${i + 1}</td><td>${esc(a.sku)}</td><td>${esc(a.producto)}</td><td>${esc(VM_ET[a.tipo] || a.tipo)}</td><td class="r">${U(a.cant)}</td>${verC ? `<td class="r">${fmtMoney(a.costo)}</td><td class="r font-medium">${fmtMoney(a.venta)}</td><td class="r">${mg(a)}</td>` : ''}${celdaAg}</tr>`;
    if (multi && abierto) {
      const chips = Object.keys(a.porAg).sort((x, y) => (a.porAg[y][campo] - a.porAg[x][campo]) || (a.porAg[y].venta - a.porAg[x].venta)).map(ag => { const p = a.porAg[ag];
        return `<span class="inline-flex items-center gap-1.5 bg-white border border-blue-200 rounded-full px-3 py-1 text-xs text-slate-600"><b class="font-medium text-slate-800">${esc(ag)}</b> ${U(p.cant)} uds${verC ? ' · ' + fmtMoney(p.venta) : ''}</span>`; }).join('');
      h += `<tr class="mv-ags"><td></td><td colspan="${ncols - 1}" class="td-chips"><div class="flex flex-wrap items-center gap-2 py-1"><span class="text-xs font-medium text-blue-700">Lo venden:</span>${chips}</div></td></tr>`;
    }
    if (mv.mesAbiertas.has(a.sku)) {
      const chips = Array.from({ length: ult }, (_, j) => { const c = a.porMes[j + 1] || 0; return `<span class="inline-flex items-center gap-1.5 border ${c ? 'bg-white border-blue-200 text-slate-600' : 'bg-white border-slate-200 text-slate-400'} rounded-full px-3 py-1 text-xs"><b class="font-medium ${c ? 'text-slate-800' : ''}">${MESES_ES[j]}</b> ${U(c)} uds</span>`; }).join('');
      h += `<tr class="mv-meses"><td></td><td colspan="${ncols - 1}" class="td-chips"><div class="flex flex-wrap items-center gap-2 py-1"><span class="text-xs font-medium text-blue-700">Unidades por mes ${anio}:</span>${chips}</div></td></tr>`;
    }
    return h;
  };
  const totVcc = lista.reduce((t, a) => t + a.vcc, 0), mgSel = totVcc > 0 ? ' · margen ' + ((1 - totC / totVcc) * 100).toFixed(1) + '%' : '';
  let h = `<div class="card space-y-3 vs-bloque"><div class="flex flex-wrap items-center justify-between gap-2"><h3 class="card-t">Motos más vendidas · ${esc(titulo)}</h3>${ctl}</div>${filtros}`
    + `<p class="card-s">Ventas de ${MESES_ES[0]}–${MESES_ES[ult - 1]} ${anio} (contado, crédito y financiado), antes de IVA. La gráfica y la tabla muestran los mismos ${top.length} modelos. Clic en una fila: unidades por mes.</p>`
    + `<p class="card-s">Total de la selección: ${U(totU)} unidades en ${lista.length.toLocaleString('es-MX')} modelos${verC ? ' · ' + fmtMoney(totV) + ' de venta y ' + fmtMoney(totC) + ' de costo' + mgSel : ''}.</p>`
    + `<div style="height:${Math.max(220, top.length * (mv.orden === 'unidades' ? 26 : 38) + 50)}px"><canvas id="mvChart"></canvas></div>`
    + `<div class="tw"><table class="tb"><thead><tr><th class="r">#</th><th>Clave</th><th>Modelo</th><th>Tipo</th><th class="r" onclick="mvSet('orden','unidades')" style="cursor:pointer" title="Ordenar de mayor a menor">Unidades${mv.orden === 'unidades' ? ' ▼' : ''}</th>${verC ? `<th class="r" onclick="mvSet('orden','costo')" style="cursor:pointer" title="Ordenar de mayor a menor">Costo ($)${mv.orden === 'costo' ? ' ▼' : ''}</th><th class="r" onclick="mvSet('orden','venta')" style="cursor:pointer" title="Ordenar de mayor a menor">Venta ($)${mv.orden === 'venta' ? ' ▼' : ''}</th><th class="r">Margen</th>` : ''}${multi ? '<th class="r">Agencias</th>' : ''}</tr></thead><tbody>${top.map(fila).join('')}</tbody></table></div></div>`;
  if (vf.ag === 'TODAS' && ags.length > 1) {
    const bloques = ags.map(ag => { const l = agrega(rows.filter(r => r.sucursal === ag)).slice(0, 5); if (!l.length) return '';
      return `<div class="card space-y-2"><h3 class="card-t">${esc(ag)}</h3><div class="tw"><table class="tb"><thead><tr><th>Clave · Modelo</th><th class="r">Unid.</th>${verC ? '<th class="r">Costo ($)</th><th class="r">Venta ($)</th>' : ''}</tr></thead><tbody>${l.map(a => `<tr><td>${esc(a.sku)} · ${esc(corto(a.producto))}</td><td class="r">${U(a.cant)}</td>${verC ? `<td class="r">${fmtMoney(a.costo)}</td><td class="r font-medium">${fmtMoney(a.venta)}</td>` : ''}</tr>`).join('')}</tbody></table></div></div>`; }).join('');
    h += `<div class="space-y-3"><h3 class="card-t">Top 5 por agencia (ordenado por ${mv.orden})</h3><div class="grid grid-cols-1 lg:grid-cols-2 gap-5">${bloques}</div></div>`;
  }
  cont.innerHTML = h;
  const esU = mv.orden === 'unidades';
  nuevoChart('mvTop', 'mvChart', { type: 'bar', data: { labels: top.map(a => a.sku + ' · ' + corto(a.producto)), datasets: esU ? [{ label: 'Unidades', data: top.map(a => a.cant), backgroundColor: COLOR_BASE, borderRadius: 3, maxBarThickness: 18 }] : [
      { label: 'Costo', data: top.map(a => a.costo), backgroundColor: '#cbd5e1', borderRadius: 3, maxBarThickness: 14 },
      { label: 'Venta (antes de IVA)', data: top.map(a => a.venta), backgroundColor: COLOR_BASE, borderRadius: 3, maxBarThickness: 14 }] },
    options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', axis: 'y', intersect: false },
      plugins: { legend: { display: true, position: 'bottom' }, tooltip: { callbacks: { title: it => { const a = top[it[0].dataIndex]; return a.sku + ' · ' + a.producto; }, label: c => esU ? 'Unidades: ' + U(c.raw) : c.dataset.label + ': ' + fmtMoney(c.raw) } } },
      scales: { x: { grid: { color: gridColor(), drawTicks: false }, border: { display: false }, ticks: { callback: v => esU ? U(v) : fmtCompacto(v) } }, y: { grid: { display: false }, ticks: { autoSkip: false } } } } });
  enfoque();
};
