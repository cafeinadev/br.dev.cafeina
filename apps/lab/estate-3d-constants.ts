/** Vista inicial da maquete (#171), compartilhada pelo controle leve e pela cena Three.js. */
export interface EstateView {
  azimuth: number;
  elevation: number;
  zoom: number;
}

export const INITIAL_VIEW: EstateView = { azimuth: -25, elevation: 52, zoom: 1 };
