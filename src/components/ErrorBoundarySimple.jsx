import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { COLORS } from '../constants/theme';

/** Evita pantallazo negro si un hijo revienta al renderizar. */
export default class ErrorBoundarySimple extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.warn('[ErrorBoundary]', error?.message || error);
  }

  render() {
    if (this.state.error) {
      if (this.props.fallback != null) return this.props.fallback;
      return (
        <View style={styles.box}>
          <Text style={styles.txt}>No se pudo cargar esta vista.</Text>
          <Text style={styles.sub}>Cierre y vuelva a abrir la aplicación.</Text>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  box: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: COLORS.bgScreen,
  },
  txt: { fontSize: 16, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  sub: { marginTop: 8, fontSize: 13, color: COLORS.textMuted, textAlign: 'center' },
});
