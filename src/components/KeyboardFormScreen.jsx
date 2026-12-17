import React, { createContext, useCallback, useContext, useRef } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Espacio inferior para que el ultimo input quede visible sobre el teclado. */
export const KEYBOARD_SCROLL_PADDING = 300;

const KeyboardScrollContext = createContext(null);

/** Desplaza el formulario al enfocar un campo (evita que el teclado lo tape). */
export function useScrollToField() {
  return useContext(KeyboardScrollContext);
}

/**
 * Pantalla con formulario: ScrollView + teclado (reutilizable en toda la app).
 */
export function KeyboardFormScreen({
  children,
  style,
  contentContainerStyle,
  extraScrollPadding = KEYBOARD_SCROLL_PADDING,
  keyboardVerticalOffset,
  ...scrollProps
}) {
  const insets = useSafeAreaInsets();
  const scrollRef = useRef(null);
  const contentRef = useRef(null);

  const scrollToField = useCallback((fieldRef) => {
    const field = fieldRef?.current;
    const content = contentRef.current;
    const scroll = scrollRef.current;
    if (!field || !content || !scroll) return;

    try {
      field.measureLayout(
        content,
        (_x, y) => {
          scroll.scrollTo({ y: Math.max(0, y - 72), animated: true });
        },
        () => {}
      );
    } catch {
      /* omitir */
    }
  }, []);

  const offset = keyboardVerticalOffset ?? (Platform.OS === 'ios' ? insets.top + 8 : 0);

  return (
    <KeyboardScrollContext.Provider value={scrollToField}>
      <KeyboardAvoidingView
        style={[{ flex: 1 }, style]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={offset}
      >
        <ScrollView
          ref={scrollRef}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={[{ flexGrow: 1, paddingBottom: extraScrollPadding }, contentContainerStyle]}
          {...scrollProps}
        >
          <View ref={contentRef} collapsable={false}>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </KeyboardScrollContext.Provider>
  );
}

/** Modal con formulario y teclado (editar usuario, etc.). */
export function KeyboardFormModal({ visible, onClose, children, boxStyle }) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={modalStyles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={insets.top}
      >
        <View style={[modalStyles.box, boxStyle]}>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{ paddingBottom: KEYBOARD_SCROLL_PADDING }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  box: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '92%',
    padding: 20,
  },
});
