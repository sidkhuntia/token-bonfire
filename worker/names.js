const FIRST = "Toasty Smoky Cozy Sleepy Sparky Mossy Drowsy Merry Crispy Fuzzy Gentle Glowing Happy Humble Jolly Lucky Marmalade Mellow Midnight Misty Nutty Peppery Plucky Quiet Rosy Rustic Silly Snowy Snug Soft Starry Sunny Tiny Toffee Velvet Wandering Warm Whistling Woolly Zesty".split(" ");
export const LAST = "Otter Badger Fox Owl Hedgehog Moose Marmot Beaver Bear Rabbit Squirrel Deer Raccoon Wolf Lynx Frog Newt Heron Robin Sparrow Magpie Puffin Penguin Panda Koala Wombat Quokka Tapir Capybara Llama Alpaca Yak Goat Pony Donkey Gecko Turtle Tortoise Walrus Seal Dolphin Narwhal Octopus Crab Snail Beetle Moth Firefly Cricket Bumblebee".split(" ");

/** A made-up name that stays the same for one camper: 2,000 of them, all harmless. */
export function nameFor(hash) {
  const number = parseInt(hash.slice(0, 8), 16);
  return `${FIRST[number % FIRST.length]} ${LAST[Math.floor(number / FIRST.length) % LAST.length]}`;
}
