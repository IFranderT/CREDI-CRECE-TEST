import Constants from 'expo-constants';
import { captureRef } from 'react-native-view-shot';
import { Linking, Platform, Share } from 'react-native';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';

const LIMPIEZA_MS = 120000;

/** react-native-share no está en Expo Go; solo en APK / dev build. */
function getRNShare() {
  if (Constants.appOwnership === 'expo') return null;
  try {
    return require('react-native-share').default;
  } catch {
    return null;
  }
}

export const esExpoGo = () => Constants.appOwnership === 'expo';

const normalizarFileUri = (uri) => {
  if (!uri) return uri;
  const s = String(uri);
  if (s.startsWith('file://') || s.startsWith('content://')) return s;
  if (s.startsWith('/')) return `file://${s}`;
  return `file://${s}`;
};

/** WhatsApp lee el archivo después de cerrar el share; no borrar al instante. */
export const limpiarArchivoDiferido = (path, ms = LIMPIEZA_MS) => {
  if (!path) return;
  setTimeout(() => {
    FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
  }, ms);
};

const mimePorExtension = (fileUri) => {
  if (/\.xlsx$/i.test(fileUri)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (/\.xls$/i.test(fileUri)) return 'application/vnd.ms-excel';
  if (/\.csv$/i.test(fileUri)) return 'text/csv';
  return 'application/pdf';
};

/** expo-sharing solo acepta file:// (rechaza content://). */
export const uriFileLocal = (uri) => {
  const s = String(uri || '');
  if (s.startsWith('file://')) return s;
  if (s.startsWith('content://')) return s;
  if (s.startsWith('/')) return `file://${s}`;
  return `file://${s}`;
};

/** content:// para react-native-share / WhatsApp nativo (no usar con expo-sharing). */
export const uriContentAndroid = async (fileUrl) => {
  if (Platform.OS !== 'android') return uriFileLocal(fileUrl);
  try {
    return await FileSystem.getContentUriAsync(uriFileLocal(fileUrl));
  } catch {
    return uriFileLocal(fileUrl);
  }
};

export const compartirReciboWhatsApp = async (viewRef) => {
  try {
    const uri = await captureRef(viewRef, {
      format: 'png',
      quality: 0.8,
    });
    const canShare = await Sharing.isAvailableAsync();
    if (canShare) {
      const fileUrl = uriFileLocal(uri);
      await Sharing.shareAsync(fileUrl, {
        mimeType: 'image/png',
        dialogTitle: 'Enviar Comprobante de Pago',
      });
    }
    limpiarArchivoDiferido(uri);
  } catch (error) {
    console.error('Error al generar/compartir comprobante:', error);
  }
};

export const compartirReporteWhatsApp = async (fileUri, titulo = 'Reporte Contable') => {
  try {
    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) return { success: false, message: 'Compartir no disponible' };

    const fileUrl = uriFileLocal(fileUri);
    await Sharing.shareAsync(fileUrl, {
      mimeType: mimePorExtension(fileUri),
      dialogTitle: titulo,
      UTI: 'com.microsoft.excel.xlsx',
    });

    limpiarArchivoDiferido(fileUri);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
};

export const compartirMensajeWhatsApp = async (mensaje) => {
  try {
    const url = `whatsapp://send?text=${encodeURIComponent(mensaje)}`;
    if (await Linking.canOpenURL(url)) {
      await Linking.openURL(url);
      return { success: true };
    }
    await Share.share({ message: mensaje });
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
};

export const normalizarTelefonoWhatsApp = (telefono) => {
  const digits = String(telefono || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length >= 11 && digits.startsWith('505')) return digits;
  if (digits.length === 8) return `505${digits}`;
  if (digits.length > 8) return `505${digits.slice(-8)}`;
  return null;
};

/** Copia la captura a caché con extensión .png y URI válida. */
export const prepararPngComprobante = async (imageUri) => {
  const origen = normalizarFileUri(imageUri);
  const destino = `${FileSystem.cacheDirectory}comprobante-credi-crece-${Date.now()}.png`;
  await FileSystem.copyAsync({ from: origen, to: destino });
  const fileUrl = normalizarFileUri(destino);
  return { path: destino, fileUrl };
};

/** Imagen del comprobante: menú del sistema (elige contacto manualmente). */
export const compartirComprobanteImagenManual = async (imageUri) => {
  if (!imageUri) {
    return { success: false, message: 'No se generó la imagen del comprobante.' };
  }
  let preparado = null;
  try {
    preparado = await prepararPngComprobante(imageUri);
    const res = await compartirPngPorMenu(
      preparado.fileUrl,
      'Enviar comprobante por imagen'
    );
    limpiarArchivoDiferido(preparado.path);
    limpiarArchivoDiferido(normalizarFileUri(imageUri));
    return res;
  } catch (error) {
    return { success: false, message: error?.message || 'No se pudo compartir la imagen.' };
  }
};

/** Menú de compartir (Expo Go y respaldo nativo). */
export const compartirPngPorMenu = async (fileUrl, dialogTitle = 'Comprobante — WhatsApp') => {
  if (!(await Sharing.isAvailableAsync())) {
    return { success: false, message: 'Compartir no disponible en este dispositivo.' };
  }
  const localUri = uriFileLocal(fileUrl);
  await Sharing.shareAsync(localUri, {
    mimeType: 'image/png',
    dialogTitle,
    UTI: 'public.png',
  });
  return { success: true, fallback: true };
};

/**
 * Expo Go: solo imagen. whatsapp://?text= abre chat con texto y no adjunta el PNG.
 * En Android no pasar `message` en Share.share (prioriza texto y omite la imagen).
 */
async function compartirImagenExpoGo(fileUrl) {
  const localUri = uriFileLocal(fileUrl);

  if (Platform.OS === 'android') {
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(localUri, {
        mimeType: 'image/png',
        dialogTitle: 'Enviar comprobante (imagen)',
        UTI: 'public.png',
      });
      return { success: true, expoGo: true };
    }
    try {
      const contentUri = await uriContentAndroid(localUri);
      const result = await Share.share({ url: contentUri });
      if (result.action !== Share.dismissedAction) {
        return { success: true, expoGo: true };
      }
    } catch (e) {
      console.warn('Share Android expo:', e?.message);
    }
    return { success: false, message: 'Compartir no disponible en este dispositivo.' };
  }

  try {
    const result = await Share.share({ url: fileUrl, type: 'image/png' });
    if (result.action !== Share.dismissedAction) {
      return { success: true, expoGo: true };
    }
  } catch (e) {
    console.warn('Share iOS expo:', e?.message);
  }

  const res = await compartirPngPorMenu(fileUrl, 'Enviar comprobante (imagen)');
  return { ...res, expoGo: true };
}

async function compartirPngAndroidWhatsApp(RNShare, phone, fileUrl, mensaje) {
  const localUri = uriFileLocal(fileUrl);
  const contentUri = await uriContentAndroid(localUri).catch(() => null);
  const base64 = await FileSystem.readAsStringAsync(fileUrl, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const dataUrl = `data:image/png;base64,${base64}`;

  const intentos = [
    async () => {
      if (!RNShare.open) return false;
      await RNShare.open({
        title: 'Comprobante de pago',
        message: mensaje || '',
        url: contentUri || localUri,
        type: 'image/png',
        filename: 'comprobante-credi-crece.png',
        useInternalStorage: true,
        social: RNShare.Social.WHATSAPP,
        whatsAppNumber: phone,
      });
      return true;
    },
    async () => {
      await RNShare.shareSingle({
        social: RNShare.Social.WHATSAPP,
        whatsAppNumber: phone,
        message: mensaje || '',
        url: dataUrl,
        type: 'image/png',
        filename: 'comprobante-credi-crece.png',
        useInternalStorage: true,
      });
      return true;
    },
    async () => {
      if (!contentUri) return false;
      await RNShare.shareSingle({
        social: RNShare.Social.WHATSAPP,
        whatsAppNumber: phone,
        message: mensaje || '',
        url: contentUri,
        type: 'image/png',
        filename: 'comprobante-credi-crece.png',
      });
      return true;
    },
    async () => {
      await RNShare.shareSingle({
        social: RNShare.Social.WHATSAPP,
        whatsAppNumber: phone,
        message: mensaje || '',
        url: localUri,
        type: 'image/png',
        useInternalStorage: true,
      });
      return true;
    },
  ];

  for (const intento of intentos) {
    try {
      if (await intento()) return true;
    } catch (e) {
      console.warn('WhatsApp imagen:', e?.message);
    }
  }
  return false;
}

export const compartirImagenWhatsAppCliente = async (telefono, imageUri, mensaje = '') => {
  const phone = normalizarTelefonoWhatsApp(telefono);
  if (!phone) {
    return { success: false, message: 'Teléfono del cliente no válido o no registrado.' };
  }
  if (!imageUri) {
    return { success: false, message: 'No se generó la imagen del comprobante.' };
  }

  let preparado = null;
  let capturaOrigen = null;
  try {
    capturaOrigen = normalizarFileUri(imageUri);
    preparado = await prepararPngComprobante(imageUri);

    if (esExpoGo()) {
      const res = await compartirImagenExpoGo(preparado.fileUrl);
      limpiarArchivoDiferido(preparado.path);
      limpiarArchivoDiferido(capturaOrigen);
      return res;
    }

    const RNShare = getRNShare();

    if (RNShare?.shareSingle && RNShare?.Social?.WHATSAPP) {
      if (Platform.OS === 'android') {
        const ok = await compartirPngAndroidWhatsApp(RNShare, phone, preparado.fileUrl, mensaje);
        if (ok) {
          limpiarArchivoDiferido(preparado.path);
          limpiarArchivoDiferido(capturaOrigen);
          return { success: true };
        }
      } else {
        try {
          await RNShare.shareSingle({
            social: RNShare.Social.WHATSAPP,
            whatsAppNumber: phone,
            message: mensaje || '',
            url: preparado.fileUrl,
            type: 'image/png',
            filename: 'comprobante-credi-crece.png',
          });
          limpiarArchivoDiferido(preparado.path);
          limpiarArchivoDiferido(capturaOrigen);
          return { success: true };
        } catch (shareErr) {
          console.warn('shareSingle iOS:', shareErr?.message);
        }
      }
    }

    const res = await compartirPngPorMenu(preparado.fileUrl);
    limpiarArchivoDiferido(preparado.path);
    limpiarArchivoDiferido(capturaOrigen);
    return res;
  } catch (error) {
    return { success: false, message: error?.message || 'No se pudo preparar el comprobante.' };
  }
};

export const compartirWhatsAppCliente = async (telefono, mensaje) => {
  const phone = normalizarTelefonoWhatsApp(telefono);
  if (!phone) {
    return { success: false, message: 'Teléfono del cliente no válido o no registrado.' };
  }
  try {
    const url = `whatsapp://send?phone=${phone}&text=${encodeURIComponent(mensaje)}`;
    if (await Linking.canOpenURL(url)) {
      await Linking.openURL(url);
      return { success: true };
    }
    await Share.share({ message: mensaje });
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
};

export const enviarCredencialesWhatsApp = async ({ nombre, email, password, rol }) => {
  const msg =
    `*Credi Crece* — Credenciales de acceso\n\n` +
    `Hola ${nombre},\n\n` +
    `Rol: ${rol}\n` +
    `Usuario: ${email}\n` +
    `Contraseña: ${password}\n\n` +
    `Por seguridad, cambie su contraseña al ingresar: menú → Mi cuenta.`;

  try {
    const url = `whatsapp://send?text=${encodeURIComponent(msg)}`;
    if (await Linking.canOpenURL(url)) {
      await Linking.openURL(url);
      return { success: true };
    }
    await Share.share({ message: msg });
    return { success: true };
  } catch (error) {
    return { success: false, message: error.message };
  }
};
