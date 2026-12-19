// Bar charts as SVG. GitHub shows them as images, and the website puts them in the page, where they use its font and
// theme. Bars are sized relative to the chart, so that narrow screens get shorter bars instead of smaller text.
const WIDTH = 700;
const PADDING = 20;
const HEADER = 68;
const ROW = 28;
const BAR = 12;
// Room for the labels and the values. The viewer's font isn't known, so characters are measured generously.
const CHAR_WIDTH = 7.5;
const VALUE_WIDTH = 48;

const STYLE = `
svg:root { color-scheme: light dark; }
.chart { font: 13px Inter, system-ui, sans-serif; fill: var(--color-muted, light-dark(#525252, #a6a9b4)); }
.chart .card { fill: var(--color-soft, light-dark(#fafafa, #26282e)); }
.chart .track { fill: var(--color-strong, light-dark(#efefef, #31343c)); }
.chart .bar { fill: light-dark(#b8b8b8, #6b6f7c); }
.chart .title { font-size: 15px; }
.chart .value { text-anchor: end; font-variant-numeric: tabular-nums; }
.chart :is(.title, .own) { font-weight: 600; fill: var(--color-ink, light-dark(#171717, #e6e7eb)); }
.chart .own.bar { fill: #e4572e; }
`;

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');

/** `rows` have a `label`, a `value`, and `own` for the bars to highlight. */
export function renderChart({ title, subtitle, description, rows }) {
	const max = Math.max(...rows.map(({ value }) => value));
	const start = Math.ceil(PADDING + 8 + Math.max(...rows.map(({ label }) => label.length)) * CHAR_WIDTH);
	const reserved = start + VALUE_WIDTH + PADDING;
	const bars = rows.map(({ label, value, own }, i) => {
		const y = HEADER + i * ROW;
		const text = y + ROW / 2;
		const bar = `x="${start}" y="${y + (ROW - BAR) / 2}" height="${BAR}" rx="3"`;
		const width = (share) => `style="width:calc((100% - ${reserved}px) * ${share})"`;
		const highlight = own ? ' own' : '';

		return [
			`<text class="label${highlight}" x="${PADDING}" y="${text}" dy=".35em">${escape(label)}</text>`,
			`<rect class="track" ${bar} ${width(1)}/>`,
			`<rect class="bar${highlight}" ${bar} ${width(Number((value / max).toFixed(4)))}/>`,
			`<svg x="100%" overflow="visible"><text class="value${highlight}" x="-${PADDING}" y="${text}" dy=".35em">${value}</text></svg>`,
		].join('');
	});

	return `<svg xmlns="http://www.w3.org/2000/svg" class="chart" width="${WIDTH}" height="${HEADER + rows.length * ROW + PADDING - 8}" role="img" aria-label="${escape(description)}">
<style>${STYLE}</style>
<rect class="card" width="100%" height="100%" rx="10"/>
<text class="title" x="${PADDING}" y="32">${escape(title)}</text>
<text x="${PADDING}" y="52">${escape(subtitle)}</text>
${bars.join('\n')}
</svg>
`;
}
