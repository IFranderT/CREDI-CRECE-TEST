import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { COLUMNAS } from '../utils/plantillaCargaMasiva';
import { COLUMNAS_GARANTIAS } from '../utils/plantillaCargaMasivaGarantias';

async function getXLSX() {
  const mod = await import('xlsx-js-style');
  return mod.default || mod;
}

function diasCobroPlantilla(raw) {
  if (!raw) return '';
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (t.startsWith('[')) {
      try {
        return JSON.parse(t).join(',');
      } catch {
        return t;
      }
    }
    return t;
  }
  if (Array.isArray(raw)) return raw.join(',');
  return String(raw);
}

function filaCartera(row) {
  const o = {};
  for (const k of COLUMNAS) {
    let v = row[k];
    if (k === 'dias_cobro') v = diasCobroPlantilla(row.dias_cobro ?? row.dias_de_cobro);
    if (k === 'tipo_frecuencia') {
      v = row.tipo_frecuencia || row.periodicidad || '';
      // auto si dias son números
      const raw = row.dias_cobro ?? row.dias_de_cobro;
      try {
        const arr = typeof raw === 'string' && raw.trim().startsWith('[') ? JSON.parse(raw) : raw;
        if (Array.isArray(arr) && arr.length && arr.every((x) => Number.isInteger(Number(x)))) {
          v = 'DIAS_MES';
        } else if (!v) v = 'SEMANAL';
      } catch {
        if (!v) v = 'SEMANAL';
      }
    }
    if (k === 'dias_mes') {
      const raw = row.dias_mes ?? row.dias_cobro ?? row.dias_de_cobro;
      try {
        const arr = typeof raw === 'string' && raw.trim().startsWith('[') ? JSON.parse(raw) : raw;
        if (Array.isArray(arr) && arr.every((x) => Number.isInteger(Number(x)))) {
          v = arr.join(',');
        } else if (String(row.periodicidad || row.tipo_frecuencia || '').toUpperCase() === 'DIAS_MES') {
          v = diasCobroPlantilla(raw);
        } else v = '';
      } catch {
        v = row.dias_mes || '';
      }
    }
    if (k === 'tasa_mensual' && v != null) v = Number(v);
    o[k] = v ?? '';
  }
  return o;
}

export async function exportarCarteraReimportacionExcel({ cartera = [], garantias = [] }, nombreArchivo) {
  const XLSX = await getXLSX();
  const wb = XLSX.utils.book_new();

  const carteraRows = cartera.map(filaCartera);
  const wsCartera = XLSX.utils.json_to_sheet(carteraRows, { header: COLUMNAS });
  XLSX.utils.book_append_sheet(wb, wsCartera, 'Cartera');

  const garRows = garantias.map((g) => {
    const o = {};
    for (const k of COLUMNAS_GARANTIAS) o[k] = g[k] ?? '';
    return o;
  });
  const wsGar = XLSX.utils.json_to_sheet(garRows.length ? garRows : [{}], { header: COLUMNAS_GARANTIAS });
  XLSX.utils.book_append_sheet(wb, wsGar, 'Garantias');

  const ayuda = [
    ['Uso', 'Exportación para reimportar con Carga masiva'],
    ['Orden', '1) Importar hoja Cartera  2) Importar hoja Garantias'],
    ['Nota', 'Revise saldos y semanas_pagadas antes de reimportar en ambiente vacío o con cuidado'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ayuda), 'Instrucciones');

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
  const stamp = new Date().toISOString().slice(0, 10);
  const name = (nombreArchivo || `Cartera_para_reimportacion_${stamp}.xlsx`).replace(/\.xls$/i, '.xlsx');
  const path = `${FileSystem.cacheDirectory}${name}`;
  await FileSystem.writeAsStringAsync(path, base64, { encoding: 'base64' });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(path, {
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      dialogTitle: name,
    });
  }
  return path;
}
