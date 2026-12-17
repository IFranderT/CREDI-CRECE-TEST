const RADIO_M = 200;

function coordsOk(lat, lng) {
  const la = Number(lat);
  const lo = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(lo)) return false;
  if (Math.abs(la) < 0.0001 && Math.abs(lo) < 0.0001) return false;
  return true;
}

/** Referencias del cliente: punto de cobro y domicilio (pueden ser distintos). */
export function refsClienteVisita(v = {}) {
  const refs = [];
  if (coordsOk(v?.latitud_cobro, v?.longitud_cobro)) {
    const lat = Number(v.latitud_cobro);
    const lng = Number(v.longitud_cobro);
    if (!refs.some((r) => r.lat === lat && r.lng === lng)) {
      refs.push({ lat, lng, tipo: 'cobro' });
    }
  }
  if (coordsOk(v?.latitud, v?.longitud)) {
    const lat = Number(v.latitud);
    const lng = Number(v.longitud);
    if (!refs.some((r) => r.lat === lat && r.lng === lng)) {
      refs.push({ lat, lng, tipo: 'domicilio' });
    }
  }
  if (coordsOk(v?.ref_lat, v?.ref_lng)) {
    const lat = Number(v.ref_lat);
    const lng = Number(v.ref_lng);
    if (!refs.some((r) => r.lat === lat && r.lng === lng)) {
      refs.unshift({ lat, lng, tipo: v.ref_gps_tipo || 'ref' });
    }
  }
  return refs;
}

export function refCoordsVisita(v) {
  const refs = refsClienteVisita(v);
  return refs[0] || null;
}

export function visitaCoords(v) {
  if (coordsOk(v?.visita_lat, v?.visita_lng)) {
    return { lat: Number(v.visita_lat), lng: Number(v.visita_lng) };
  }
  return null;
}

export function staticOsmMapUrl(refsOrRef, visit, opts = {}) {
  const { width = 480, height = 260, zoom = 16 } = opts;
  const refs = Array.isArray(refsOrRef)
    ? refsOrRef
    : refsOrRef
      ? [refsOrRef]
      : [];
  const visitPt = visit && coordsOk(visit.lat, visit.lng) ? visit : null;
  const pts = [...refs, ...(visitPt ? [visitPt] : [])];
  if (!pts.length) return null;

  const center =
    pts.length === 1
      ? pts[0]
      : {
          lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length,
          lng: pts.reduce((s, p) => s + p.lng, 0) / pts.length,
        };

  const markers = [];
  for (const r of refs) {
    const color = r.tipo === 'domicilio' ? 'yellow' : 'green';
    markers.push(`${r.lat},${r.lng},${color}`);
  }
  if (visitPt) {
    const color = visit.enRango === false ? 'red' : visit.enRango === true ? 'blue' : 'orange';
    markers.push(`${visitPt.lat},${visitPt.lng},${color}`);
  }

  return `https://staticmap.openstreetmap.de/staticmap.php?center=${center.lat},${center.lng}&zoom=${zoom}&size=${width}x${height}&markers=${markers.join('|')}`;
}

export function googleMapsCompararUrl(ref, visit) {
  if (ref && visit) {
    return `https://www.google.com/maps/dir/${ref.lat},${ref.lng}/${visit.lat},${visit.lng}`;
  }
  const p = visit || ref;
  if (!p) return null;
  return `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;
}

export { RADIO_M, coordsOk };
