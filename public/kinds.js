/**
 * What makes each animal look like itself. Every camper name ends in one of these.
 *
 * fur and belly are colours. ears, snout, tail and extras pick parts from critters.js.
 */
export const KINDS = {
  Otter: { fur: "#8d6245", belly: "#ead3b2", ears: "tiny", snout: "muzzle", tail: "thick" },
  Badger: { fur: "#6d7176", belly: "#efece4", ears: "tiny", snout: "muzzle", tail: "stub", extras: ["stripes"] },
  Fox: { fur: "#e07a35", belly: "#fff1de", ears: "pointy", snout: "long", tail: "bushy", tip: "#fff1de" },
  Owl: { fur: "#96724f", belly: "#ecd7b0", ears: "tufts", snout: "beak", tail: "none", extras: ["wings", "discs"] },
  Hedgehog: { fur: "#c99f77", belly: "#f3dfc4", ears: "tiny", snout: "long", tail: "none", extras: ["spikes"] },
  Moose: { fur: "#7a553b", belly: "#a98260", ears: "side", snout: "big", tail: "stub", extras: ["antlers"] },
  Marmot: { fur: "#ab8455", belly: "#e2c593", ears: "tiny", snout: "muzzle", tail: "bushy", extras: ["teeth"] },
  Beaver: { fur: "#7d5236", belly: "#c39a70", ears: "tiny", snout: "muzzle", tail: "paddle", extras: ["teeth"] },
  Bear: { fur: "#8b5b3b", belly: "#d9b384", ears: "round", snout: "muzzle", tail: "stub" },
  Rabbit: { fur: "#ddd2c6", belly: "#fffaf2", ears: "long", snout: "nose", tail: "puff", extras: ["teeth"] },
  Squirrel: { fur: "#bb6536", belly: "#f7dfc0", ears: "tufts", snout: "nose", tail: "curl", extras: ["teeth"] },
  Deer: { fur: "#c08b5a", belly: "#f7e6cd", ears: "side", snout: "muzzle", tail: "puff", extras: ["antlers", "spots"] },
  Raccoon: { fur: "#8b9096", belly: "#d9dcdc", ears: "pointy", snout: "muzzle", tail: "ringed", extras: ["mask"] },
  Wolf: { fur: "#808b99", belly: "#e8ebec", ears: "pointy", snout: "long", tail: "bushy", tip: "#e8ebec" },
  Lynx: { fur: "#c9a273", belly: "#f7ebd6", ears: "tufts", snout: "nose", tail: "stub", extras: ["whiskers", "spots"] },
  Frog: { fur: "#74b34a", belly: "#e2efae", ears: "none", snout: "smile", tail: "none", extras: ["highEyes"] },
  Newt: { fur: "#d9683f", belly: "#ffc069", ears: "none", snout: "smile", tail: "thin", extras: ["spots"] },
  Heron: { fur: "#8fa6b8", belly: "#f2f5f4", ears: "none", snout: "spear", tail: "none", extras: ["wings", "crest"] },
  Robin: { fur: "#856548", belly: "#e5663a", ears: "none", snout: "beak", tail: "none", extras: ["wings"] },
  Sparrow: { fur: "#a5805b", belly: "#eedfc6", ears: "none", snout: "beak", tail: "none", extras: ["wings", "crest"] },
  Magpie: { fur: "#2b3344", belly: "#f7f7f2", ears: "none", snout: "beak", beak: "#4b5058", tail: "none", extras: ["wings", "face"] },
  Puffin: { fur: "#2d323b", belly: "#fafaf5", ears: "none", snout: "bill", tail: "none", extras: ["wings", "face"] },
  Penguin: { fur: "#33415a", belly: "#fafaf5", ears: "none", snout: "beak", tail: "none", extras: ["wings", "face"] },
  Panda: { fur: "#f6f2ea", belly: "#ffffff", limbs: "#2b2a2c", ears: "round", snout: "muzzle", tail: "stub", extras: ["patches"] },
  Koala: { fur: "#9ca4ad", belly: "#eceeed", ears: "wide", snout: "bigNose", tail: "none" },
  Wombat: { fur: "#8c7663", belly: "#b9a38c", ears: "tiny", snout: "bigNose", tail: "none" },
  Quokka: { fur: "#a97b51", belly: "#dfc094", ears: "round", snout: "muzzle", tail: "thin" },
  Tapir: { fur: "#767b88", belly: "#e2e2dd", ears: "round", snout: "trunk", tail: "stub" },
  Capybara: { fur: "#a9764a", belly: "#c99a6b", ears: "tiny", snout: "big", tail: "none" },
  Llama: { fur: "#efe2c9", belly: "#fff8ea", ears: "banana", snout: "muzzle", tail: "puff", extras: ["fringe"] },
  Alpaca: { fur: "#c79a6e", belly: "#ead0ae", ears: "banana", snout: "muzzle", tail: "puff", extras: ["fringe"] },
  Yak: { fur: "#5b4336", belly: "#7f604d", ears: "side", snout: "big", tail: "tassel", extras: ["horns", "fringe"] },
  Goat: { fur: "#e9e4da", belly: "#ffffff", ears: "side", snout: "muzzle", tail: "stub", extras: ["horns", "beard"] },
  Pony: { fur: "#c98a52", belly: "#e9c193", ears: "pointy", snout: "big", tail: "tassel", extras: ["mane"] },
  Donkey: { fur: "#8d8c92", belly: "#e5e1da", ears: "long", snout: "big", tail: "tassel", extras: ["mane"] },
  Gecko: { fur: "#8fcf5e", belly: "#f7f0a5", ears: "none", snout: "smile", tail: "thin", extras: ["spots", "highEyes"] },
  Turtle: { fur: "#79b27a", belly: "#ecdfa4", ears: "none", snout: "smile", tail: "stub", shell: "#3f7a58", extras: ["shell"] },
  Tortoise: { fur: "#b4a765", belly: "#e8d99a", ears: "none", snout: "smile", tail: "stub", shell: "#86643a", extras: ["shell"] },
  Walrus: { fur: "#a5705b", belly: "#c9987f", ears: "none", snout: "big", tail: "none", extras: ["tusks", "whiskers"] },
  Seal: { fur: "#8b9caa", belly: "#dde6ea", ears: "none", snout: "muzzle", tail: "fluke", extras: ["whiskers"] },
  Dolphin: { fur: "#5f95c0", belly: "#e2f0f7", ears: "none", snout: "bottle", tail: "fluke", extras: ["fin"] },
  Narwhal: { fur: "#7ba3bd", belly: "#eaf3f6", ears: "none", snout: "smile", tail: "fluke", extras: ["tusk", "spots"] },
  Octopus: { fur: "#d9698a", belly: "#f6b3bd", ears: "none", snout: "smile", tail: "none", extras: ["tentacles"] },
  Crab: { fur: "#e2553d", belly: "#ffb58d", ears: "none", snout: "smile", tail: "none", extras: ["claws", "highEyes"] },
  Snail: { fur: "#e3c08d", belly: "#f7e2bd", ears: "none", snout: "smile", tail: "none", shell: "#b8683f", extras: ["spiral", "antennae"] },
  Beetle: { fur: "#2e6f63", belly: "#79b59b", ears: "none", snout: "smile", tail: "none", shell: "#1d5650", extras: ["shell", "antennae"] },
  Moth: { fur: "#cbb69a", belly: "#f4e8d3", ears: "none", snout: "smile", tail: "none", wing: "#e2cda8", extras: ["flutter", "antennae"] },
  Firefly: { fur: "#8a5d50", belly: "#f0d870", ears: "none", snout: "smile", tail: "lamp", wing: "#cfe6ea", extras: ["flutter", "antennae"] },
  Cricket: { fur: "#6d9a43", belly: "#cfdf94", ears: "none", snout: "smile", tail: "none", wing: "#a9c77c", extras: ["flutter", "antennae"] },
  Bumblebee: { fur: "#f0b93a", belly: "#f6d57a", ears: "none", snout: "smile", tail: "none", wing: "#e3f0f3", extras: ["flutter", "antennae", "bands"] },
};

/** Agents without an animal name get one of these by seat, so the local fire has a full cast. */
const CAST = ["Fox", "Frog", "Penguin", "Panda", "Rabbit", "Raccoon", "Owl", "Bear"];

export const kindFor = (name, seat) => {
  const last = name.split(" ").at(-1);
  return Object.hasOwn(KINDS, last) ? last : CAST[seat % CAST.length];
};
