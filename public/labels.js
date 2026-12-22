/** Puts each camper's name above their head, kept inside the window. */
export function drawLabels(holder, labels) {
  while (holder.children.length < labels.length) holder.append(document.createElement("div"));
  while (holder.children.length > labels.length) holder.lastChild.remove();
  labels.forEach(({ name, active, x, y, visible }, index) => {
    const label = holder.children[index];
    if (label.textContent !== name) label.textContent = name;
    label.hidden = !visible;
    label.classList.toggle("active", active);
    const half = label.offsetWidth / 2 + 8;
    const inside = Math.min(innerWidth - half, Math.max(half, x));
    label.style.transform = `translate(${inside.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  });
}
