import React from 'react';
import { View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';

/** Icono de tab (el desplazamiento vertical va en tabBarIconStyle del layout). */
export default function TabBarIcon({ name, color, size = 22 }) {
  return <FontAwesome5 name={name} size={size} color={color} solid />;
}
