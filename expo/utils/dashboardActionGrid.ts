/** Compact dashboard actions reflow to the available viewport without horizontal scrolling. */
export function dashboardActionGrid(contentWidth: number, fontScale = 1, gap = 8) {
  const available = Math.max(1, contentWidth);
  const minCardWidth = 96 * Math.max(1, fontScale);
  const preferred = available >= 1280 ? 9 : available >= 600 ? 5 : 3;
  const columns = Math.max(1, Math.min(preferred, Math.floor((available + gap) / (minCardWidth + gap))));
  const cardWidth = Math.max(1, Math.floor((available - (columns - 1) * gap) / columns));
  return { columns, cardWidth, gap };
}
