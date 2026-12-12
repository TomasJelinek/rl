import * as THREE from 'three';

/**
 * The see-through copies of the house's materials, for peeking at the floor
 * below (docs/design.md section 2). Each real material gets one copy the first
 * time it is needed, and the copy is kept: fading in and out only moves the
 * opacity of the copies, and never builds a material in the middle of a frame.
 */

/** How much is left of the floor on screen while the one below shows through. */
const FADED_OPACITY = 0.26;
/** How much colour the floor below loses, and how much light. */
const MUTED_GREY = 0.5;
const MUTED_LIGHT = 0.82;

export interface Variant {
  /** The see-through copy of a material. */
  of(material: THREE.Material): THREE.Material;
  /** 0: the plain view. 1: fully peeking. */
  setAmount(amount: number): void;
}

function variant(make: (copy: THREE.Material) => void, opacityAt: (amount: number) => number): Variant {
  const copies = new Map<THREE.Material, THREE.Material>();
  let current = 0;
  return {
    of(material) {
      let copy = copies.get(material);
      if (!copy) {
        copy = material.clone();
        copy.userData = { base: material.opacity };
        // Always "transparent", even at full strength: switching that on and off
        // would make the renderer build a new shader in the middle of the fade.
        copy.transparent = true;
        make(copy);
        copy.opacity = material.opacity * opacityAt(current);
        copies.set(material, copy);
      }
      return copy;
    },
    setAmount(amount) {
      if (amount === current) return;
      current = amount;
      const factor = opacityAt(amount);
      for (const copy of copies.values()) copy.opacity = (copy.userData.base as number) * factor;
    },
  };
}

/** The floor on screen, faded so the one below shows through. */
export const fadedMaterial: Variant = variant(
  (copy) => {
    // Faded things must not hide what is behind them.
    copy.depthWrite = false;
  },
  (amount) => 1 - amount * (1 - FADED_OPACITY),
);

/** The floor below: the same things in duller, dimmer colours, so it does not compete with the floor on screen. */
export const mutedMaterial: Variant = variant(
  (copy) => {
    const coloured = copy as THREE.Material & { color?: THREE.Color; map?: THREE.Texture | null };
    if (coloured.color) muteColor(coloured.color);
    if (coloured.map) coloured.map = mutedTexture(coloured.map);
  },
  (amount) => amount,
);

function muteColor(color: THREE.Color): void {
  const grey = color.r * 0.3 + color.g * 0.59 + color.b * 0.11;
  color.setRGB(mute(color.r, grey), mute(color.g, grey), mute(color.b, grey));
}

function mute(value: number, grey: number): number {
  return (value + (grey - value) * MUTED_GREY) * MUTED_LIGHT;
}

const mutedTextures = new Map<THREE.Texture, THREE.Texture>();

/** A duller copy of a painted texture. The material's colour dims it; this takes the colour out. */
function mutedTexture(texture: THREE.Texture): THREE.Texture {
  let muted = mutedTextures.get(texture);
  if (muted) return muted;
  const source = texture.image as HTMLCanvasElement;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const grey = data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
    for (let k = 0; k < 3; k++) data[i + k] = data[i + k]! + (grey - data[i + k]!) * MUTED_GREY;
  }
  ctx.putImageData(image, 0, 0);
  muted = new THREE.CanvasTexture(canvas);
  muted.wrapS = texture.wrapS;
  muted.wrapT = texture.wrapT;
  muted.colorSpace = texture.colorSpace;
  muted.anisotropy = texture.anisotropy;
  muted.repeat.copy(texture.repeat);
  mutedTextures.set(texture, muted);
  return muted;
}
