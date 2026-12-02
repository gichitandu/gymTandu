/** Un raggio negativo (animazioni che arrivano a zero, layout non ancora misurato) farebbe lanciare un errore a canvas. */
export const safeRadius = (radius: number): number => (radius > 0 ? radius : 0);
