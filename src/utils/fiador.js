import { validarCedula, normalizarCedula } from './cedulaNic';

export const fiadorVacio = () => ({
  incluir: false,
  nombre: '',
  cedula: '',
  telefono: '',
  direccion: '',
});

export const validarFiador = (fiador) => {
  if (!fiador?.incluir) return { ok: true };
  const nombre = String(fiador.nombre || '').trim();
  const v = validarCedula(fiador.cedula, { requerido: true });
  if (!v.ok) return { ok: false, error: v.error };
  const cedula = v.cedula;
  const telefono = String(fiador.telefono || '').trim();
  if (!nombre) return { ok: false, error: 'Ingrese el nombre completo del fiador.' };
  if (!cedula) return { ok: false, error: 'Ingrese la cedula del fiador.' };
  if (!telefono) return { ok: false, error: 'Ingrese el telefono del fiador.' };
  return { ok: true };
};

export const fiadorParaGuardar = (fiador) => {
  if (!fiador?.incluir) return null;
  const v = validarCedula(fiador.cedula, { requerido: true });
  if (!v.ok || !v.cedula) return null;
  return {
    nombre: String(fiador.nombre || '').trim(),
    cedula: v.cedula,
    telefono: String(fiador.telefono || '').trim(),
    direccion: String(fiador.direccion || '').trim() || null,
  };
};
