/**
 * Onde cada móvel fica na maquete de /lab/real-estate/ (#171), em metros a partir do canto
 * superior esquerdo do cômodo. side encosta o fundo do móvel numa parede (n é o alto da planta) e
 * along é a posição do centro ao longo dela; sem side, valem x, z e o giro.
 */
export interface Placement {
  piece: string;
  side?: 'n' | 's' | 'w' | 'e';
  along?: number;
  gap?: number;
  x?: number;
  z?: number;
  turn?: number;
}

export function FURNITURE(id: string, w: number, h: number): Placement[] {
  switch (id) {
    case 'suite':
    case 'suite2':
      return [
        { piece: 'tapete', x: 1.7, z: h / 2, turn: Math.PI / 2 },
        { piece: 'cama-casal', side: 'w', along: h / 2 },
        { piece: 'criado', side: 'w', along: h / 2 - 1.08 },
        { piece: 'criado', side: 'w', along: h / 2 + 1.08 },
        { piece: 'guarda-roupa', side: 'n', along: w - 0.9 },
      ];
    case 'quarto2':
    case 'quarto3':
      return [
        { piece: 'cama-solteiro', side: 'n', along: 0.58 },
        { piece: 'criado', side: 'n', along: 1.32 },
        // O armário vai na parede do fundo da vista inicial, para não esconder o quarto.
        { piece: 'guarda-roupa', side: 'e', along: 0.92 },
        { piece: 'escrivaninha', side: 's', along: 0.72 },
      ];
    case 'banho-suite':
      return [
        { piece: 'box', x: w - 0.53, z: 0.53 },
        { piece: 'vaso', side: 'n', along: 0.3 },
        { piece: 'pia', side: 's', along: w - 0.42 },
      ];
    case 'banho-social':
      return [
        { piece: 'box', x: w - 0.53, z: 0.53 },
        { piece: 'vaso', side: 'n', along: 0.28 },
        { piece: 'pia', side: 'w', along: h - 0.32 },
      ];
    case 'banho2':
      return [
        { piece: 'box', x: w - 0.53, z: 0.53 },
        { piece: 'vaso', side: 'e', along: 2.15 },
        { piece: 'pia', side: 's', along: w / 2 },
      ];
    case 'circulacao':
      return [{ piece: 'planta', x: 0.42, z: h / 2 }];
    case 'sala':
      return [
        { piece: 'tapete', x: 1.75, z: h / 2, turn: Math.PI / 2 },
        { piece: 'rack', side: 'w', along: h / 2 },
        { piece: 'mesa-centro', x: 1.65, z: h / 2, turn: Math.PI / 2 },
        { piece: 'sofa', x: 2.85, z: h / 2, turn: -Math.PI / 2 },
        { piece: 'jantar', x: w - 1.15, z: h / 2 + 0.1, turn: Math.PI / 2 },
      ];
    case 'cozinha':
      return [
        { piece: 'bancada', side: 's', along: w / 2 },
        { piece: 'geladeira', side: 'e', along: 0.5 },
      ];
    case 'servico':
      return [
        { piece: 'lavadora', side: 's', along: 0.5 },
        { piece: 'tanque', side: 's', along: 1.2 },
        { piece: 'guarda-roupa', side: 'n', along: w / 2 },
      ];
    case 'varanda':
      return [
        { piece: 'varanda-mesa', x: w * 0.36, z: h / 2 },
        { piece: 'planta', x: w - 0.45, z: h - 0.45 },
        { piece: 'planta', x: 0.42, z: h - 0.45 },
      ];
    default:
      return [];
  }
}
