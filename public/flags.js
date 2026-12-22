import * as THREE from "three";

const cache = new Map();

/** A country's flag as a texture, drawn once and shared. Blank until it has loaded. */
export function flagTexture(code) {
  let texture = cache.get(code);
  if (texture) return texture;
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const context = canvas.getContext("2d");
  context.fillStyle = "#d8cdb8";
  context.fillRect(0, 0, 256, 192);
  texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  cache.set(code, texture);
  const image = new Image();
  image.onload = () => {
    context.drawImage(image, 0, 0, 256, 192);
    texture.needsUpdate = true;
  };
  image.src = `/flags/${code.toLowerCase()}.svg`;
  return texture;
}
