/** Ordenação das manchas fora da thread da página, para o WebGL2 (#210). */
import { depthOrder } from './splat-camera';

type Message =
  { positions: Float32Array<ArrayBuffer>; radius: number } | { view: Float32Array<ArrayBuffer> };

let cloud: { positions: Float32Array<ArrayBuffer>; radius: number };

self.onmessage = ({ data }: MessageEvent<Message>) => {
  if ('positions' in data) {
    cloud = data;
    return;
  }
  const order = depthOrder(cloud.positions, data.view, cloud.radius);
  self.postMessage(order, { transfer: [order.buffer] });
};
